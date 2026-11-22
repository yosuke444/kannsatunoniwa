'use strict';
// ===== 生命のシミュレーション（DOMに依存しない） =====
// 植物と動物の区別はなく、すべて同じ「生命」として同じ規則で動く。

const S = {
  tick: 0,
  orgs: [],
  species: [],
  nextId: 1,
  terrain: new Uint8Array(WORLD_W * WORLD_H),
  shade: new Uint8Array(WORLD_W * WORLD_H),
  terrainVer: 0,
  fav: new Set(),        // お気に入りの個体ID
  favInfo: new Map(),    // id -> { name, sp, gen, dead, cause }
  snaps: [],             // 巻き戻し用の記録
  hist: [],              // 個体数の推移
  rewoundTo: -1,         // 巻き戻し中の記録番号（-1 = 最新）
  events: [],            // UIへの通知（お気に入りの死亡など）
  bodies: [],            // 死骸
  fert: null,            // 土の栄養（区画ごと）
  env: { day: 1, season: 0, sun: 1, light: 1, night: false },
};

const GW = Math.ceil(WORLD_W / CELL), GH = Math.ceil(WORLD_H / CELL);
const gridHead = new Int32Array(GW * GH);
const cellMass = new Float32Array(GW * GH); // 動かない生命の混み具合（光の奪い合い）
const cellCount = new Uint16Array(GW * GH);   // 区画ごとの個体数（病気の発生に使う）
const bodyHead = new Int32Array(GW * GH);
let gridNext = new Int32Array(MAX_ORG * 2);
let bodyNext = new Int32Array(4096);
let born = [];
const EAT_EFF = 0.7;            // 食べた量のうち自分のエネルギーになる割合
const PHOTO_K = 0.12;           // 光合成の強さ
const MASS_CAP = 1.6;           // 1区画に動かない生命が育てる量（サイズ²の合計）

function rnd(m) { return (Math.random() * 2 - 1) * m; }

// ---- 種 ----
function speciesFromTemplate(tpl) {
  const sp = Object.assign({}, BASE_SPECIES, tpl || {});
  // テンプレートの diet（キー）を実在する種のIDに対応づける
  const keys = (tpl && tpl.diet) || [];
  sp.diet = S.species.filter(s => !s.removed && keys.includes(s.tpl)).map(s => s.id);
  sp.tpl = (tpl && tpl.tpl) || '';
  return sp;
}
function addSpecies(sp) {
  sp.id = S.species.length;
  sp.removed = false;
  S.species.push(sp);
  refreshDiet();
  return sp;
}
function refreshDiet() {
  for (const s of S.species) s.dietSet = new Set(s.diet.filter(id => S.species[id] && !S.species[id].removed));
}
function removeSpecies(id) {
  const s = S.species[id];
  s.removed = true;
  for (const o of S.orgs) if (o.sp === id) kill(o, '種ごと消された');
  for (const t of S.species) t.diet = t.diet.filter(d => d !== id);
  refreshDiet();
}

// ---- 個体 ----
// mg = 母（または親）の遺伝、fg = 父の遺伝。どちらもなければ種の設定から作る
function makeOrg(spId, x, y, mg, fg, gen) {
  const s = S.species[spId];
  const m = mg ? s.mut / 100 : 0;
  const g = {};
  for (const G of GENES) {
    let v = (fg && Math.random() < 0.5 ? fg : (mg || s))[G.k];
    if (v !== 0 && m) v *= 1 + rnd(m);   // 0の能力は0のまま（動かない種が急に動き出さない）
    g[G.k] = clamp(v, G.min, G.max);
  }
  const sex = s.sex === 1 ? (Math.random() * 100 < s.maleRatio ? 1 : 2) : s.sex === 2 ? 3 : s.sex === 3 ? 2 : 0;
  const o = {
    id: S.nextId++, sp: spId, x, y, hx: 1, hy: 0, g,
    size: 0, maxE: 0, maxHp: 0, energy: 0, hp: 0,
    age: 0, maxAge: s.life * TPS * (0.8 + Math.random() * 0.4), gen: gen || 1,
    cool: TPS * 2, think: (Math.random() * 6) | 0, slow: (Math.random() * 30) | 0,
    stam: 1, tired: false, pain: 0, poison: 0, ill: 0, immune: 0, vigor: 1,
    sex, preg: 0, fg: null, fgen: 0, momId: 0, mom: null, kidsN: 0, mem: [],
    tgt: null, mate: null, foe: null, lastHit: null, hitT: -9999,
    hunting: false, seeking: false, fast: false, fleeing: false, resting: false,
    cell: 0, dead: false,
  };
  const a = Math.random() * Math.PI * 2;
  o.hx = Math.cos(a); o.hy = Math.sin(a);
  grow(o);
  o.hp = o.maxHp;
  o.energy = o.maxE * 0.5;
  return o;
}

// 年齢に応じた体の大きさ（子は小さく生まれて育つ）と老い
function grow(o) {
  const mat = o.maxAge * 0.2;
  const k = o.age >= mat ? 1 : 0.4 + 0.6 * o.age / mat;
  const old = o.age / o.maxAge;
  o.vigor = old > 0.8 ? 1 - (old - 0.8) * 2.5 : 1;
  const r = o.maxHp > 0 ? o.hp / o.maxHp : 1;
  o.size = o.g.size * k;
  o.maxE = 100 * o.size * o.size;
  o.maxHp = o.maxE;
  o.hp = r * o.maxHp;
}

function spawnAt(spId, x, y) {
  if (S.orgs.length >= MAX_ORG) return null;
  if (!habitatFits(S.species[spId].habitat, tileAt(x, y))) return null;
  const o = makeOrg(spId, x, y);
  o.age = o.maxAge * 0.2;   // 放つ生命は大人から
  grow(o);
  o.hp = o.maxHp; o.energy = o.maxE * 0.6;
  S.orgs.push(o);
  return o;
}

const NO_BODY = new Set(['溶岩', '山に埋もれた', '消された', '種ごと消された', '食べられた']);
function kill(o, cause) {
  if (o.dead) return null;
  o.dead = true;
  if (S.fav.has(o.id)) {
    const f = S.favInfo.get(o.id);
    if (f && !f.dead) { f.dead = true; f.cause = cause; S.events.push({ type: 'favDeath', id: o.id, cause }); }
  }
  if (NO_BODY.has(cause)) return null;
  // 死骸を残す（食べられたり、腐って土の栄養になる）
  const s = S.species[o.sp];
  const b = { body: true, id: o.id, sp: o.sp, x: o.x, y: o.y, size: o.size, energy: Math.max(0, o.energy) + o.maxE * 0.8, age: 0, tox: s.toxMode !== 1 ? o.g.toxin : 0, dead: false };
  S.bodies.push(b);
  return b;
}

function orgName(o) {
  const f = S.favInfo.get(o.id);
  if (f && f.name) return f.name;
  return S.species[o.sp].name + ' #' + o.id;
}

// ---- 近傍探索グリッド ----
function cellIdx(x, y) {
  return Math.min(GH - 1, Math.max(0, (y / CELL) | 0)) * GW + Math.min(GW - 1, Math.max(0, (x / CELL) | 0));
}
function buildGrid() {
  gridHead.fill(-1);
  cellMass.fill(0);
  cellCount.fill(0);
  const os = S.orgs;
  if (gridNext.length < os.length) gridNext = new Int32Array(os.length * 2);
  for (let i = 0; i < os.length; i++) {
    const a = os[i];
    const c = cellIdx(a.x, a.y);
    a.cell = c;
    gridNext[i] = gridHead[c];
    gridHead[c] = i;
    cellCount[c]++;
    if (a.g.speed === 0 && a.g.photo > 0) cellMass[c] += a.size * a.size; // 光を奪い合う量
  }
  bodyHead.fill(-1);
  const bs = S.bodies;
  if (bodyNext.length < bs.length) bodyNext = new Int32Array(bs.length * 2);
  for (let i = 0; i < bs.length; i++) {
    const c = cellIdx(bs[i].x, bs[i].y);
    bodyNext[i] = bodyHead[c];
    bodyHead[c] = i;
  }
}
function forNearBody(x, y, r, fn) {
  const bs = S.bodies, r2 = r * r;
  const x0 = Math.max(0, ((x - r) / CELL) | 0), x1 = Math.min(GW - 1, ((x + r) / CELL) | 0);
  const y0 = Math.max(0, ((y - r) / CELL) | 0), y1 = Math.min(GH - 1, ((y + r) / CELL) | 0);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      for (let i = bodyHead[cy * GW + cx]; i !== -1; i = bodyNext[i]) {
        const b = bs[i];
        if (b.dead) continue;
        const dx = b.x - x, dy = b.y - y, d2 = dx * dx + dy * dy;
        if (d2 <= r2) fn(b, d2);
      }
    }
  }
}
function forNear(x, y, r, fn) {
  const os = S.orgs, r2 = r * r;
  const x0 = Math.max(0, ((x - r) / CELL) | 0), x1 = Math.min(GW - 1, ((x + r) / CELL) | 0);
  const y0 = Math.max(0, ((y - r) / CELL) | 0), y1 = Math.min(GH - 1, ((y + r) / CELL) | 0);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      for (let i = gridHead[cy * GW + cx]; i !== -1; i = gridNext[i]) {
        const b = os[i];
        if (b.dead) continue;
        const dx = b.x - x, dy = b.y - y, d2 = dx * dx + dy * dy;
        if (d2 <= r2) fn(b, d2);
      }
    }
  }
}

// ---- 1刻み ----
function step() {
  if (S.rewoundTo >= 0) { S.snaps.length = S.rewoundTo + 1; S.rewoundTo = -1; }
  updateEnv();
  buildGrid();
  born = [];
  const os = S.orgs;
  for (let i = 0; i < os.length; i++) if (!os[i].dead) updateOrg(os[i]);
  updateBodies();
  // 死んだ個体を取り除き、生まれた個体を加える
  let w = 0;
  for (let i = 0; i < os.length; i++) if (!os[i].dead) os[w++] = os[i];
  os.length = w;
  for (const b of born) os.push(b);
  S.tick++;
  if (S.tick % TPS === 0) { recordHist(); updateSoil(); }
  if (S.tick % SNAP_EVERY === 0) takeSnap();
}

// 昼夜と季節
function updateEnv() {
  const E = S.env, ph = (S.tick % DAY_TICKS) / DAY_TICKS;
  E.day = Math.floor(S.tick / DAY_TICKS) + 1;
  E.season = Math.floor((E.day - 1) / SEASON_DAYS) % 4;
  E.sun = clamp(0.35 + 0.85 * Math.sin(ph * Math.PI * 2), 0, 1); // 0 = 朝
  E.night = E.sun < 0.15;
  E.light = E.sun * SEASON_LIGHT[E.season];
}
function isActive(s) { return s.active === 2 || (s.active === 1) === S.env.night; }

// 土の栄養は少しずつ元の量に戻る
function updateSoil() {
  const f = S.fert;
  for (let i = 0; i < f.length; i++) f[i] += (0.5 - f[i]) * 0.02;
}

// 死骸は腐って土の栄養になる
function updateBodies() {
  const bs = S.bodies;
  let w = 0;
  for (const b of bs) {
    if (b.dead) continue;
    b.age++;
    const d = Math.min(b.energy, (1 + 0.05 * b.energy) / TPS);
    b.energy -= d;
    const c = cellIdx(b.x, b.y);
    S.fert[c] = Math.min(1.5, S.fert[c] + d * 0.003);
    if (b.energy <= 0.2 || b.age > TPS * 90) { b.dead = true; continue; }
    bs[w++] = b;
  }
  bs.length = w;
}

function edible(s, b) { return !s.bite || b.energy > b.maxE * 0.3; }
function painThr(a) { return 0.2 + 0.7 * a.g.painTol / 100; }
function compat(a, b) { return a.sex === 3 ? b.sex === 3 : a.sex + b.sex === 3; }

function ready(a, s) {
  if (a.cool > 0 || a.preg > 0 || a.age < a.maxAge * 0.2 || a.hp < a.maxHp * 0.5) return false;
  const th = a.sex === 1 ? 0.6 - 0.3 * s.lust / 100 : 0.95 - 0.4 * s.lust / 100; // オスは身軽
  return a.energy >= a.maxE * th;
}

// ---- 記憶（嫌な目にあった種を覚える） ----
function memGet(a, sp) {
  const m = a.mem;
  for (let i = 0; i < m.length; i += 2) if (m[i] === sp) return m[i + 1];
  return 0;
}
function memAdd(a, sp, v) {
  const m = a.mem;
  for (let i = 0; i < m.length; i += 2) if (m[i] === sp) { m[i + 1] = Math.min(2, m[i + 1] + v); return; }
  if (m.length < 6) { m.push(sp, Math.min(2, v)); return; }
  let w = 1;
  for (let i = 3; i < 6; i += 2) if (m[i] < m[w]) w = i;
  if (m[w] < v) { m[w - 1] = sp; m[w] = Math.min(2, v); }
}

// ---- ダメージ ----
function dmgOf(a, t) { return (0.5 + a.g.attack) * a.size * 8 * a.vigor * 10 / (10 + t.g.defense * 2) / TPS; }
function hurt(t, d, by) {
  t.hp -= d;
  t.pain = Math.min(1, t.pain + d / t.maxHp * 6);
  t.lastHit = by; t.hitT = S.tick;
  if (t.think > 1) t.think = 1; // すぐに反応する
}
// トゲ：動かない生命に攻撃力があると、触れた相手が傷つく
function thorns(a, t) { if (t.g.speed === 0 && t.g.attack > 0) hurt(a, dmgOf(t, a), t); }
function takeToxin(a, tox, sp) {
  if (tox <= 0) return;
  a.poison += tox * 0.015 / TPS * (1 - a.g.immunity / 200);
  memAdd(a, sp, tox * 0.004);
}
function strike(a, t, forFood) {
  const s = S.species[a.sp];
  hurt(t, dmgOf(a, t), a);
  if (a.g.toxin > 0 && s.toxMode !== 0) t.poison += a.g.toxin * 0.01 / TPS * (1 - t.g.immunity / 200);
  thorns(a, t);
  // 同じ種どうしの争いは、片方が弱ったら決着（殺し合いにはなりにくい）
  if (!forFood && t.sp === a.sp && t.hp < t.maxHp * 0.6) { a.foe = null; t.pain = 1; t.foe = null; return; }
  if (t.hp <= 0) {
    const b = kill(t, forFood ? '狩られた' : '戦い');
    if (forFood) a.tgt = b; else a.foe = null;
  }
}
function graze(a, t, s) {
  const take = Math.min(a.maxE / TPS * 10 / (10 + t.g.defense * 2), t.energy - t.maxE * 0.15);
  if (take <= 0) { a.tgt = null; return; }
  t.energy -= take;
  a.energy += take * EAT_EFF;
  if (S.species[t.sp].toxMode !== 1) takeToxin(a, t.g.toxin, t.sp);
  thorns(a, t);
}
function eatBody(a, b) {
  const take = Math.min(a.maxE / TPS, b.energy);
  b.energy -= take;
  a.energy += take * EAT_EFF;
  takeToxin(a, b.tox, b.sp);
  if (b.energy <= 0) { b.dead = true; a.tgt = null; }
}
function reach(a, t) {
  const dx = t.x - a.x, dy = t.y - a.y;
  let r = (a.size + t.size) * 0.5 + 0.3;
  if (a.g.speed === 0) r = Math.max(r, a.g.vision); // 動かない生命は根・菌糸の届く範囲
  return dx * dx + dy * dy <= r * r;
}

function updateOrg(a) {
  const s = S.species[a.sp], E = S.env;
  a.age++;
  if (a.age > a.maxAge) { kill(a, '寿命'); return; }
  if (--a.slow <= 0) { a.slow = TPS; slowUpdate(a, s); }
  const k = tileAt(a.x, a.y), T = TERRAIN[k];
  if (T.lava) { kill(a, '溶岩'); return; }
  if (T.block) { kill(a, '山に埋もれた'); return; }
  const fits = habitatFits(s.habitat, k);
  const act = isActive(s);

  let burn = 0.02 * s.metab * (act ? 1 : 0.7) + SEASON_COLD[E.season] * 0.02; // 最大エネルギー比/秒
  if (!fits) burn += 0.05;                       // 合わない場所（溺れる・干上がる）
  if (a.ill > 0) burn += a.ill * 0.02;
  if (a.preg > 0) { burn += 0.015; if (--a.preg <= 0) bear(a, a.fg, a.fgen, s); }
  if (a.g.photo > 0 && fits && E.light > 0) {
    const shade = cellMass[a.cell] - (a.g.speed === 0 ? a.size * a.size : 0); // 自分以外の混み具合
    const light = clamp(1.1 - shade / MASS_CAP * 0.8, 0.1, 1);
    const f = S.fert[a.cell];
    const gain = a.maxE * PHOTO_K * a.g.photo * light * T.grow * E.light * (0.6 + 0.8 * Math.min(f, 1)) / TPS;
    a.energy += gain;
    S.fert[a.cell] = Math.max(0, f - gain * 0.0004);
  }

  // 毒・病気による傷
  let dmg = 0;
  if (a.poison > 0) {
    dmg += a.poison * a.maxHp / TPS;
    a.poison *= 1 - (0.3 + 0.5 * a.g.immunity / 100) / TPS;
    if (a.poison < 0.002) a.poison = 0;
  }
  if (a.ill > 0) dmg += a.ill * a.maxHp * 0.03 / TPS;
  if (dmg) { a.hp -= dmg; a.pain = Math.min(1, a.pain + dmg / a.maxHp * 2); }
  if (a.hp <= 0) { kill(a, a.poison > 0.01 ? '毒' : a.ill > 0 ? '病気' : 'ケガ'); return; }
  if (a.pain > 0) a.pain = Math.max(0, a.pain - 0.15 / TPS);           // 痛みは少しずつ引く
  if (a.hp < a.maxHp && a.energy > a.maxE * 0.3) {                      // 傷はエネルギーを使って治る
    const h = a.maxHp * 0.02 / TPS;
    a.hp = Math.min(a.maxHp, a.hp + h); a.energy -= h * 0.5;
  }

  // 食べ物を探す状態の切り替え
  const canEat = s.dietSet.size > 0 || s.scav;
  if (canEat) {
    if (a.energy < a.maxE * (0.3 + 0.6 * s.appetite / 100)) a.hunting = true;
    else if (a.energy > a.maxE * 0.95) { a.hunting = false; a.tgt = null; }
  }

  if (a.g.speed > 0) {
    if (--a.think <= 0) { think(a, s, fits, act); a.think = 6; }
    // 狙っている相手には毎刻まっすぐ向かう
    const g = a.fleeing ? null : (a.foe || a.tgt || a.mate);
    if (g && !g.dead) {
      const dx = g.x - a.x, dy = g.y - a.y, l = Math.hypot(dx, dy);
      if (l > 0.05) { a.hx = dx / l; a.hy = dy / l; }
    }
    const v = curSpeed(a, s);
    move(a, s, v / TPS, fits);
    burn += 0.012 * v / 3;
    // 持久力
    if (a.fast) { a.stam -= (0.35 - 0.3 * a.g.stamina / 100) / TPS; if (a.stam <= 0) { a.stam = 0; a.tired = true; } }
    else { a.stam = Math.min(1, a.stam + 0.15 / TPS); if (a.tired && a.stam > 0.5) a.tired = false; }
    // 子育て：そばにいる子に食べ物を分ける
    const m = a.mom;
    if (m) {
      if (m.dead || a.age >= a.maxAge * 0.2) a.mom = null;
      else if (m.energy > m.maxE * 0.5 && a.energy < a.maxE * 0.7) {
        const dx = m.x - a.x, dy = m.y - a.y;
        if (dx * dx + dy * dy < 2.5) { const x = a.maxE * 0.3 * s.care / 100 / TPS; m.energy -= x; a.energy += x * 0.8; }
      }
    }
  } else if (canEat && a.hunting && --a.think <= 0) {
    a.think = 6;
    sessileFind(a, s);
  }

  // 食べる・戦う
  const t = a.tgt;
  if (t) {
    if (t.dead || !a.hunting) a.tgt = null;
    else if (reach(a, t)) {
      if (t.body) eatBody(a, t);
      else if (s.bite) graze(a, t, s);
      else strike(a, t, true);
    }
  }
  const f = a.foe;
  if (f) { if (f.dead) a.foe = null; else if (reach(a, f)) strike(a, f, false); }

  a.energy -= a.maxE * burn / TPS;
  if (a.energy > a.maxE) a.energy = a.maxE;
  if (a.energy <= 0) { kill(a, fits ? '飢え' : '住めない場所'); return; }

  if (a.cool > 0) a.cool--;
  else if (fits && ready(a, s)) tryRepro(a, s);
}

function curSpeed(a, s) {
  const v = a.g.speed * a.vigor * (0.6 + 0.4 * a.size / a.g.size) * (1 - 0.5 * a.pain);
  if (a.fast) return a.tired ? v * 0.5 : v;
  if (a.resting) return v * 0.1;
  return v * (a.hunting || a.seeking ? 0.7 : 0.2 + 0.5 * s.curious / 100);
}

// 1秒に1回の処理：成長・性転換・記憶・病気
function slowUpdate(a, s) {
  grow(a);
  if (s.sex === 3 && a.sex === 2 && a.age > a.maxAge * 0.5) a.sex = 1;
  const mm = a.mem;
  for (let i = 1; i < mm.length; i += 2) mm[i] *= 0.97;
  if (a.immune > 0) a.immune -= TPS;
  const imm = a.g.immunity / 100;
  if (a.ill > 0) {
    a.ill = clamp(a.ill + 0.05 * (1 - imm) - 0.04 - 0.03 * imm, 0, 1);
    if (a.ill === 0) a.immune = TPS * 60;
    else forNear(a.x, a.y, a.size + 1.5, b => {
      if (b !== a && b.sp === a.sp && b.ill === 0 && b.immune <= 0 && Math.random() < a.ill * 0.3 * (1 - b.g.immunity / 100)) b.ill = 0.1;
    });
  } else if (a.immune <= 0 && cellCount[a.cell] > 10 && Math.random() < 0.004 * (1 - imm) && sameInCell(a) > 10) {
    a.ill = 0.1; // 同じ種が混み合うと病気が生まれる
  }
}

function foodNear(a, s) {
  const r = Math.max(a.size * 0.6, a.g.vision) + 1;
  let ok = false;
  forNearBody(a.x, a.y, r, (b) => { if (s.scav || s.dietSet.has(b.sp)) ok = true; });
  if (!ok && s.dietSet.size) forNear(a.x, a.y, r, (b) => { if (s.dietSet.has(b.sp)) ok = true; });
  return ok;
}

function sameInCell(a) {
  let n = 0;
  for (let i = gridHead[a.cell]; i !== -1; i = gridNext[i]) if (S.orgs[i].sp === a.sp) n++;
  return n;
}

function sessileFind(a, s) {
  const r = Math.max(a.size * 0.6, a.g.vision) + 1;
  let best = null, bd = Infinity;
  forNear(a.x, a.y, r, (b, d2) => { if (b !== a && d2 < bd && s.dietSet.has(b.sp) && edible(s, b) && memGet(a, b.sp) < 0.8) { best = b; bd = d2; } });
  forNearBody(a.x, a.y, r, (b, d2) => { if (d2 < bd && (s.scav || s.dietSet.has(b.sp))) { best = b; bd = d2; } });
  a.tgt = best;
}

function think(a, s, fits, act) {
  const E = S.env;
  const vis = a.g.vision * (act ? 1 : 0.5) * (E.night && s.active !== 1 ? 0.6 : 1);
  let dx = 0, dy = 0;
  let food = null, fd = Infinity, mate = null, ms = -Infinity, rival = null, rd = Infinity, threat = null, td = Infinity;
  let fx = 0, fy = 0, fn = 0, cx = 0, cy = 0, cn = 0, sx = 0, sy = 0, ax = 0, ay = 0, kids = 0;
  const wantMate = s.sex > 0 && ready(a, s);
  const picky = a.sex !== 1; // メス・雌雄同体は、大きく強い相手を選ぶ
  const alert2 = (vis * (0.4 + 0.4 * s.fear / 100)) ** 2; // 天敵に気づく距離（臆病なほど遠くで気づく）
  if (vis > 0) {
    forNear(a.x, a.y, vis, (b, d2) => {
      if (b === a) return;
      if (b.sp === a.sp) {
        cx += b.x; cy += b.y; cn++; ax += b.hx; ay += b.hy;
        if (b.mom === a) kids++;
        // 仲間が逃げていたら、一緒に逃げる（群れの警戒）
        if (b.fleeing && s.fear > 0 && d2 < alert2 * 0.25) { fx += b.hx * 0.3; fy += b.hy * 0.3; fn++; }
        const sep = a.size + b.size;
        if (d2 < sep * sep * 0.5) { sx += a.x - b.x; sy += a.y - b.y; }
        if (wantMate && compat(a, b) && ready(b, s)) {
          const sc = picky ? b.size * (1 + b.g.attack * 0.1) * b.vigor - d2 * 0.002 : -d2;
          if (sc > ms) { ms = sc; mate = b; }
        } else if (wantMate && a.sex === 1 && b.sex === 1 && d2 < 9 && d2 < rd && b.age >= b.maxAge * 0.2 && b.hp > b.maxHp * 0.8) { rival = b; rd = d2; }
      }
      if (a.hunting && d2 < fd && s.dietSet.has(b.sp) && edible(s, b) && memGet(a, b.sp) < 0.8) { food = b; fd = d2; }
      if (b.sp !== a.sp && b.g.speed > 0 && d2 < alert2 && !(a.hunting && s.dietSet.has(b.sp))) {
        let danger = S.species[b.sp].dietSet.has(a.sp) ? 1 : 0;
        const m = memGet(a, b.sp);
        if (m > 0.6 && m > danger) danger = m;
        if (danger > 0) {
          const d = d2 + 0.5;
          fx -= (b.x - a.x) / d * danger; fy -= (b.y - a.y) / d * danger; fn++;
          if (d2 < td) { td = d2; threat = b; }
        }
      }
    });
    if (a.hunting) forNearBody(a.x, a.y, vis, (b, d2) => {
      if (d2 < fd && (s.scav || s.dietSet.has(b.sp)) && memGet(a, b.sp) < 0.8) { food = b; fd = d2; }
    });
  }
  const W = (x, y, w) => { const l = Math.hypot(x, y); if (l > 1e-6) { dx += x / l * w; dy += y / l * w; } };

  // 痛み・襲われたときの判断：戦うか逃げるか
  const hurtNow = a.pain > painThr(a);
  let foe = a.foe && !a.foe.dead ? a.foe : null;
  const hitBy = a.lastHit && !a.lastHit.dead && S.tick - a.hitT < TPS * 3 ? a.lastHit : null;
  const brave = (s.aggr - s.fear) / 100;
  if (hurtNow) {
    const src = hitBy || foe;
    if (src) {
      memAdd(a, src.sp, 0.15);                  // 痛い目にあった相手を覚える
      if (src.g.speed > 0 || a.tgt === src) { fx -= src.x - a.x; fy -= src.y - a.y; fn++; }
      if (a.tgt === src) a.tgt = null;
    }
    foe = null;
  } else if (hitBy && !foe && hitBy.g.speed > 0) {
    if (a.g.attack > 0 && brave + a.size / hitBy.size - 1 + rnd(0.2) > 0) foe = hitBy; // 反撃
    else { fx -= (hitBy.x - a.x) * 3; fy -= (hitBy.y - a.y) * 3; fn++; memAdd(a, hitBy.sp, 0.05); }
  }
  if (!foe && !hurtNow && rival && Math.random() < s.aggr / 100) foe = rival;                    // 恋敵と争う
  if (!foe && !hurtNow && threat && kids && a.g.attack > 0 && s.care / 100 + brave > 0.5) foe = threat; // 子を守る
  if (foe && foe.fleeing) foe = null;                                                          // 逃げた相手は追わない
  if (foe && (foe.x - a.x) ** 2 + (foe.y - a.y) ** 2 > (vis + 2) ** 2) foe = null;              // 見失った
  a.foe = foe;
  a.fleeing = fn > 0 && !foe && (s.fear > 0 || hurtNow);
  a.seeking = wantMate && !mate;
  if (a.fleeing) W(fx, fy, s.fear / 25 + (hurtNow ? 3 : 0) + 0.5);
  if (foe) { W(foe.x - a.x, foe.y - a.y, 4); a.tgt = null; a.mate = null; }
  else {
    if (hurtNow) food = null;
    if (food) W(food.x - a.x, food.y - a.y, 1 + s.appetite / 50);
    a.tgt = food;
    if (mate) W(mate.x - a.x, mate.y - a.y, 1 + s.lust / 50);
    a.mate = mate;
  }
  // 子は親についていく
  const m = a.mom;
  if (m && !m.dead) { const ex = m.x - a.x, ey = m.y - a.y; if (ex * ex + ey * ey > 2.25) W(ex, ey, s.care / 30); }
  if (cn && s.school > 0) {
    const ws = s.school / (a.hunting && !food ? 120 : 60);
    W(cx / cn - a.x, cy / cn - a.y, ws);
    W(ax, ay, ws);                                   // 仲間と同じ向きに進む
  }
  if (sx || sy) W(sx, sy, 0.8);
  if (!fits) {
    // 住める場所へ逃げる
    for (let i = 0; i < 8; i++) {
      const ang = Math.random() * Math.PI * 2;
      const ex = a.x + Math.cos(ang) * 3, ey = a.y + Math.sin(ang) * 3;
      if (habitatFits(s.habitat, tileAt(ex, ey))) { W(ex - a.x, ey - a.y, 4); break; }
    }
  }
  // 端に近づいたら内側へ
  if (a.x < 3) W(1, 0, 2); else if (a.x > WORLD_W - 3) W(-1, 0, 2);
  if (a.y < 3) W(0, 1, 2); else if (a.y > WORLD_H - 3) W(0, -1, 2);
  const ang = Math.atan2(a.hy, a.hx) + rnd(a.hunting && !food ? 0.15 : 0.2 + s.curious / 150);
  W(Math.cos(ang), Math.sin(ang), 0.6 + s.curious / 100 + ((a.hunting && !food) || a.seeking ? 0.6 : 0));
  const l = Math.hypot(dx, dy);
  if (l > 0) { a.hx = dx / l; a.hy = dy / l; }
  a.fast = a.fleeing || !!foe || !!food || !!mate || !fits;
  a.resting = !act && !a.fast && !a.hunting;       // 活動時間の外は休む
}

function move(a, s, st, fits) {
  const nx = a.x + a.hx * st, ny = a.y + a.hy * st;
  if (nx < 0 || ny < 0 || nx >= WORLD_W || ny >= WORLD_H) { a.hx = -a.hx; a.hy = -a.hy; return; }
  const k = tileAt(nx, ny);
  if (!TERRAIN[k].block && (!fits || habitatFits(s.habitat, k))) { a.x = nx; a.y = ny; return; }
  // 進めない：向きを変える
  const ang = Math.random() * Math.PI * 2;
  a.hx = Math.cos(ang); a.hy = Math.sin(ang);
}

// ---- 繁殖 ----
function tryRepro(a, s) {
  if (S.orgs.length + born.length >= MAX_ORG) return;
  if (s.sex === 0) { conceive(a, null, s); return; }
  let b = null;
  if (a.g.speed > 0) {
    const m = a.mate;
    if (!m || m.dead || !compat(a, m) || !ready(m, s)) return;
    const dx = m.x - a.x, dy = m.y - a.y, r = (a.size + m.size) * 0.5 + 0.5;
    if (dx * dx + dy * dy > r * r) return;
    b = m;
  } else {
    // 動かない生命は「ばらまく距離」内の相手と（花粉）
    forNear(a.x, a.y, s.spread, (o) => { if (!b && o !== a && o.sp === a.sp && compat(a, o) && ready(o, s)) b = o; });
    if (!b) return;
  }
  // 産むのはメス（雌雄同体なら声をかけた側）
  if (a.sex === 1) conceive(b, a, s); else conceive(a, b, s);
}

function conceive(mo, fa, s) {
  if (fa) { fa.energy -= fa.maxE * 0.05; fa.cool = s.life * TPS * 0.08; fa.mate = null; }
  mo.cool = s.life * TPS * 0.15; mo.mate = null;
  if (s.repro === 2) { mo.preg = Math.max(1, s.gestation * TPS); mo.fg = fa ? Object.assign({}, fa.g) : null; mo.fgen = fa ? fa.gen : 0; }
  else bear(mo, fa ? fa.g : null, fa ? fa.gen : 0, s);
}

function bear(m, fg, fgen, s) {
  m.fg = null; m.preg = 0;
  const n = s.kids;
  const childMax = 100 * (m.g.size * 0.4) ** 2;          // 子は小さく生まれる
  const cost = Math.min(childMax * n / 0.85, m.energy - m.maxE * 0.1, m.maxE * 0.6);
  if (cost <= 0) return;                                  // 栄養が足りず産めない
  m.energy -= cost;
  const give = cost * 0.85 / n, gen = Math.max(m.gen, fgen) + 1;
  for (let i = 0; i < n; i++) {
    let x, y;
    const ang = Math.random() * Math.PI * 2;
    if (s.repro === 1) { const d = 0.5 + Math.random() * s.spread; x = m.x + Math.cos(ang) * d; y = m.y + Math.sin(ang) * d; }
    else { x = m.x + Math.cos(ang) * m.size * 0.8; y = m.y + Math.sin(ang) * m.size * 0.8; }
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) continue;
    if (!habitatFits(s.habitat, tileAt(x, y))) continue;
    const ch = makeOrg(m.sp, x, y, m.g, fg, gen);
    if (ch.g.speed === 0) {
      const c = cellIdx(x, y);
      if (S.orgs.length + born.length > MAX_ORG * 0.8) continue;
      if (ch.g.photo > 0) {
        if (Math.random() * MASS_CAP * 0.8 < cellMass[c]) continue; // 日陰ほど芽が出にくい
        cellMass[c] += ch.size * ch.size;
      } else if (cellCount[c] > 12 || !foodNear(ch, s)) continue;  // 食べ物のそばでしか育たない（菌など）
      else cellCount[c]++;
    }
    ch.energy = Math.min(give, ch.maxE);
    ch.momId = m.id;
    if (s.care > 0 && ch.g.speed > 0) ch.mom = m;
    m.kidsN++;
    born.push(ch);
  }
}

// ---- 記録（グラフ・巻き戻し） ----
function recordHist() {
  const c = new Uint16Array(S.species.length);
  for (const o of S.orgs) c[o.sp]++;
  S.hist.push({ t: S.tick, c });
  if (S.hist.length > HIST_MAX) S.hist.shift();
}

// 1体ぶんの記録：基本の値 + 遺伝 + 父の遺伝（妊娠中） + 記憶
const SNAP_KEYS = ['id', 'sp', 'x', 'y', 'hx', 'hy', 'energy', 'hp', 'age', 'maxAge', 'gen', 'cool', 'stam', 'pain', 'poison', 'ill', 'immune', 'sex', 'preg', 'momId', 'kidsN', 'fgen'];
const NG = GENES.length;
const SNAP_F = SNAP_KEYS.length + NG * 2 + 1 + 6;
const BODY_KEYS = ['id', 'sp', 'x', 'y', 'size', 'energy', 'age', 'tox'];
function takeSnap() {
  const os = S.orgs, d = new Float32Array(os.length * SNAP_F);
  let j = 0;
  for (const o of os) {
    for (const k of SNAP_KEYS) d[j++] = o[k];
    for (const G of GENES) d[j++] = o.g[G.k];
    d[j++] = o.fg ? 1 : 0;
    for (const G of GENES) d[j++] = o.fg ? o.fg[G.k] : 0;
    for (let i = 0; i < 6; i++) d[j++] = i < o.mem.length ? o.mem[i] : -1;
  }
  const bs = S.bodies, bd = new Float32Array(bs.length * BODY_KEYS.length);
  j = 0;
  for (const b of bs) for (const k of BODY_KEYS) bd[j++] = b[k];
  // 地形は変わったときだけ複製する
  const last = S.snaps[S.snaps.length - 1];
  const terrain = last && last.tv === S.terrainVer ? last.terrain : S.terrain.slice();
  const bytes = d.byteLength + bd.byteLength + S.fert.byteLength + (terrain === (last && last.terrain) ? 0 : terrain.byteLength);
  S.snaps.push({ tick: S.tick, nextId: S.nextId, data: d, bodies: bd, fert: S.fert.slice(), terrain, tv: S.terrainVer, bytes });
  // 古い記録から捨てる（数とメモリの上限）
  let total = 0;
  for (const sn of S.snaps) total += sn.bytes;
  while (S.snaps.length > 1 && (S.snaps.length > SNAP_MAX || total > SNAP_BYTES)) total -= S.snaps.shift().bytes;
}

function restoreSnap(i) {
  const sn = S.snaps[i];
  if (!sn) return;
  S.tick = sn.tick;
  S.nextId = Math.max(S.nextId, sn.nextId);
  S.terrain.set(sn.terrain);
  S.terrainVer++;
  S.fert.set(sn.fert);
  const d = sn.data, os = [], byId = new Map();
  for (let j = 0; j < d.length;) {
    const o = {
      g: {}, fg: null, mem: [], size: 0, maxE: 0, maxHp: 0, vigor: 1,
      think: (Math.random() * 6) | 0, slow: (Math.random() * TPS) | 0, tired: false, mom: null,
      tgt: null, mate: null, foe: null, lastHit: null, hitT: -9999,
      hunting: false, seeking: false, fast: false, fleeing: false, resting: false, cell: 0, dead: false,
    };
    for (const k of SNAP_KEYS) o[k] = d[j++];
    for (const G of GENES) o.g[G.k] = d[j++];
    const hasF = d[j++];
    if (hasF) { o.fg = {}; for (const G of GENES) o.fg[G.k] = d[j++]; } else j += NG;
    for (let k = 0; k < 6; k += 2) { const sp = d[j++], v = d[j++]; if (sp >= 0) o.mem.push(sp, v); }
    const hp = o.hp;
    grow(o);
    o.hp = hp;
    if (S.species[o.sp].removed) S.species[o.sp].removed = false;
    os.push(o);
    byId.set(o.id, o);
  }
  // 親子のつながりを戻す
  for (const o of os) {
    const m = byId.get(o.momId);
    if (m && S.species[o.sp].care > 0 && o.g.speed > 0 && o.age < o.maxAge * 0.2) o.mom = m;
  }
  S.orgs = os;
  const bd = sn.bodies, bs = [];
  for (let j = 0; j < bd.length;) {
    const b = { body: true, dead: false };
    for (const k of BODY_KEYS) b[k] = bd[j++];
    bs.push(b);
  }
  S.bodies = bs;
  refreshDiet();
  // お気に入りの生死を戻す
  for (const [id, f] of S.favInfo) if (f.dead && byId.has(id)) { f.dead = false; f.cause = ''; }
  S.hist = S.hist.filter(h => h.t <= S.tick);
  S.rewoundTo = i;
  updateEnv();
}

// 新しい世界
function resetWorld(seed, withLife) {
  S.tick = 0; S.orgs = []; S.bodies = []; S.snaps = []; S.hist = []; S.rewoundTo = -1;
  S.species = []; S.fav.clear(); S.favInfo.clear(); S.events = [];
  S.fert = new Float32Array(GW * GH).fill(0.5);
  genTerrain(seed);
  updateEnv();
  if (!withLife) return;
  const plan = [['grass', 500], ['tree', 40], ['algae', 250], ['mush', 40], ['herb', 120], ['carn', 12], ['fish', 60]];
  for (const [key, n] of plan) {
    const sp = addSpecies(speciesFromTemplate(TEMPLATES.find(t => t.tpl === key)));
    let placed = 0;
    let gx = 0, gy = 0;
    for (let tries = 0; placed < n && tries < n * 40; tries++) {
      // 動く生命は数匹ずつの群れで置く
      if (sp.speed === 0 || placed % 4 === 0) { gx = Math.random() * WORLD_W; gy = Math.random() * WORLD_H; }
      const o = spawnAt(sp.id, sp.speed === 0 ? gx : gx + rnd(3), sp.speed === 0 ? gy : gy + rnd(3));
      if (o) { o.age = Math.random() * o.maxAge * 0.5; grow(o); o.hp = o.maxHp; o.energy = o.maxE * 0.6; placed++; }
    }
  }
}
