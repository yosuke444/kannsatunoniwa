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
};

const GW = Math.ceil(WORLD_W / CELL), GH = Math.ceil(WORLD_H / CELL);
const gridHead = new Int32Array(GW * GH);
const cellMass = new Float32Array(GW * GH); // 動かない生命の混み具合（光の奪い合い）
let gridNext = new Int32Array(MAX_ORG * 2);
let born = [];
const EAT_EFF = 0.7;            // 食べた量のうち自分のエネルギーになる割合
const PHOTO_K = 0.07;           // 光合成の強さ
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
function makeOrg(spId, x, y, genes, gen) {
  const s = S.species[spId];
  const g = genes || s, m = genes ? s.mut / 100 : 0;
  const size = clamp(g.size * (1 + rnd(m)), 0.2, 4);
  const o = {
    id: S.nextId++, sp: spId, x, y,
    hx: 1, hy: 0,
    size,
    speed: g.speed === 0 ? 0 : clamp(g.speed * (1 + rnd(m)), 0.1, 10),
    vision: clamp(g.vision * (1 + rnd(m)), 0, 25),
    photo: g.photo === 0 ? 0 : clamp(g.photo * (1 + rnd(m)), 0, 3),
    maxE: 100 * size * size,
    energy: 0,
    age: 0,
    maxAge: s.life * TPS * (0.8 + Math.random() * 0.4),
    gen: gen || 1,
    cool: TPS * 2,
    think: (Math.random() * 6) | 0,
    tgt: null, mate: null, hunting: false, seeking: false, fast: false, fleeing: false,
    cell: 0, dead: false,
  };
  const a = Math.random() * Math.PI * 2;
  o.hx = Math.cos(a); o.hy = Math.sin(a);
  o.energy = o.maxE * 0.5;
  return o;
}

function spawnAt(spId, x, y) {
  if (S.orgs.length >= MAX_ORG) return null;
  if (!habitatFits(S.species[spId].habitat, tileAt(x, y))) return null;
  const o = makeOrg(spId, x, y);
  S.orgs.push(o);
  return o;
}

function kill(o, cause) {
  if (o.dead) return;
  o.dead = true;
  if (S.fav.has(o.id)) {
    const f = S.favInfo.get(o.id);
    if (f && !f.dead) { f.dead = true; f.cause = cause; S.events.push({ type: 'favDeath', id: o.id, cause }); }
  }
}

function orgName(o) {
  const f = S.favInfo.get(o.id);
  if (f && f.name) return f.name;
  return S.species[o.sp].name + ' #' + o.id;
}

// ---- 近傍探索グリッド ----
function buildGrid() {
  gridHead.fill(-1);
  cellMass.fill(0);
  const os = S.orgs;
  if (gridNext.length < os.length) gridNext = new Int32Array(os.length * 2);
  for (let i = 0; i < os.length; i++) {
    const a = os[i];
    const c = ((a.y / CELL) | 0) * GW + ((a.x / CELL) | 0);
    a.cell = c;
    gridNext[i] = gridHead[c];
    gridHead[c] = i;
    if (a.speed === 0) cellMass[c] += a.size * a.size;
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
  buildGrid();
  born = [];
  const os = S.orgs;
  for (let i = 0; i < os.length; i++) if (!os[i].dead) updateOrg(os[i]);
  // 死んだ個体を取り除き、生まれた個体を加える
  let w = 0;
  for (let i = 0; i < os.length; i++) if (!os[i].dead) os[w++] = os[i];
  os.length = w;
  for (const b of born) os.push(b);
  S.tick++;
  if (S.tick % TPS === 0) recordHist();
  if (S.tick % SNAP_EVERY === 0) takeSnap();
}

function edible(s, b) { return !s.bite || b.energy > b.maxE * 0.3; }

function ready(a, s) {
  return a.cool <= 0 && a.age >= a.maxAge * 0.2 && a.energy >= a.maxE * (0.95 - 0.4 * s.lust / 100);
}

function updateOrg(a) {
  const s = S.species[a.sp];
  a.age++;
  if (a.age > a.maxAge) { kill(a, '寿命'); return; }
  const k = tileAt(a.x, a.y), T = TERRAIN[k];
  if (T.lava) { kill(a, '溶岩'); return; }
  if (T.block) { kill(a, '山に埋もれた'); return; }
  const fits = habitatFits(s.habitat, k);

  let burn = 0.02 * s.metab;                       // 生きているだけの消費（最大エネルギー比/秒）
  if (!fits) burn += 0.05;                          // 合わない場所（溺れる・干上がる）
  if (a.photo > 0 && fits) {
    const shade = cellMass[a.cell] - (a.speed === 0 ? a.size * a.size : 0); // 自分以外の混み具合
    const light = clamp(1.1 - shade / MASS_CAP * 0.8, 0.1, 1);
    a.energy += a.maxE * PHOTO_K * a.photo * light * T.grow / TPS;
  }

  // 食べ物を探す状態の切り替え
  if (s.dietSet.size) {
    if (a.energy < a.maxE * (0.3 + 0.6 * s.appetite / 100)) a.hunting = true;
    else if (a.energy > a.maxE * 0.95) { a.hunting = false; a.tgt = null; }
  }

  if (a.speed > 0) {
    if (--a.think <= 0) { think(a, s, fits); a.think = 6; }
    // 狙っている相手には毎刻まっすぐ向かう
    const g = a.fleeing ? null : (a.tgt || a.mate);
    if (g && !g.dead) {
      const dx = g.x - a.x, dy = g.y - a.y, l = Math.hypot(dx, dy);
      if (l > 0.05) { a.hx = dx / l; a.hy = dy / l; }
    }
    const v = a.fast ? a.speed : a.speed * (a.hunting || a.seeking ? 0.7 : 0.2 + 0.5 * s.curious / 100);
    move(a, s, v / TPS, fits);
    burn += 0.012 * v / 3;
  } else if (a.hunting && --a.think <= 0) {
    // 動かない捕食者：触れた獲物を食べる
    a.think = 6;
    a.tgt = null;
    forNear(a.x, a.y, a.size, (b) => { if (b !== a && s.dietSet.has(b.sp) && edible(s, b)) a.tgt = b; });
  }

  // 食べる
  const t = a.tgt;
  if (t) {
    if (t.dead || !a.hunting) a.tgt = null;
    else {
      const dx = t.x - a.x, dy = t.y - a.y, r = (a.size + t.size) * 0.5 + 0.3;
      if (dx * dx + dy * dy <= r * r) {
        // かじる種は相手を食べ尽くさない
        const take = Math.min(a.maxE / TPS, s.bite ? t.energy - t.maxE * 0.15 : t.energy);
        if (take <= 0) a.tgt = null;
        else {
          t.energy -= take;
          a.energy += take * EAT_EFF;
          if (t.energy <= 0) { kill(t, '食べられた'); a.tgt = null; }
        }
      }
    }
  }

  a.energy -= a.maxE * burn / TPS;
  if (a.energy > a.maxE) a.energy = a.maxE;
  if (a.energy <= 0) { kill(a, fits ? '飢え' : '住めない場所'); return; }

  if (a.cool > 0) a.cool--;
  else if (fits && ready(a, s)) tryRepro(a, s);
}

function think(a, s, fits) {
  let dx = 0, dy = 0;
  let food = null, fd = Infinity, mate = null, md = Infinity;
  let fx = 0, fy = 0, fn = 0, cx = 0, cy = 0, cn = 0, sx = 0, sy = 0, ax = 0, ay = 0;
  const wantMate = s.repro === 2 && ready(a, s);
  const look = s.fear > 0 || a.hunting || wantMate || s.school > 0;
  if (a.vision > 0 && look) {
    forNear(a.x, a.y, a.vision, (b, d2) => {
      if (b === a) return;
      if (a.hunting && d2 < fd && s.dietSet.has(b.sp) && edible(s, b)) { food = b; fd = d2; }
      if (b.sp === a.sp) {
        cx += b.x; cy += b.y; cn++; ax += b.hx; ay += b.hy;
        const sep = a.size + b.size;
        if (d2 < sep * sep * 0.5) { sx += a.x - b.x; sy += a.y - b.y; }
        if (wantMate && d2 < md && ready(b, s)) { mate = b; md = d2; }
      } else if (s.fear > 0 && b.speed > 0 && S.species[b.sp].dietSet.has(a.sp)) {
        const d = d2 + 0.5;
        fx -= (b.x - a.x) / d; fy -= (b.y - a.y) / d; fn++;
      }
    });
  }
  const W = (x, y, w) => { const l = Math.hypot(x, y); if (l > 1e-6) { dx += x / l * w; dy += y / l * w; } };
  a.fleeing = fn > 0;
  a.seeking = wantMate && !mate;
  if (fn) W(fx, fy, s.fear / 25);
  if (food) W(food.x - a.x, food.y - a.y, 1 + s.appetite / 50);
  a.tgt = food;
  if (mate) W(mate.x - a.x, mate.y - a.y, 1 + s.lust / 50);
  a.mate = mate;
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
  a.fast = fn > 0 || !!food || !!mate || !fits;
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

function tryRepro(a, s) {
  if (S.orgs.length + born.length >= MAX_ORG) return;
  let b = null;
  if (s.repro === 2) {
    if (a.speed > 0) {
      const m = a.mate;
      if (!m || m.dead || !ready(m, s)) return;
      const dx = m.x - a.x, dy = m.y - a.y, r = (a.size + m.size) * 0.5 + 0.5;
      if (dx * dx + dy * dy > r * r) return;
      b = m;
    } else {
      forNear(a.x, a.y, s.spread, (o) => { if (!b && o !== a && o.sp === a.sp && ready(o, s)) b = o; });
      if (!b) return;
    }
  }
  let pool, genes, gen;
  if (b) {
    const ca = a.maxE * 0.3, cb = b.maxE * 0.3;
    a.energy -= ca; b.energy -= cb; pool = (ca + cb) * 0.85;
    genes = { size: (a.size + b.size) / 2, speed: (a.speed + b.speed) / 2, vision: (a.vision + b.vision) / 2, photo: (a.photo + b.photo) / 2 };
    gen = Math.max(a.gen, b.gen) + 1;
    b.cool = s.life * TPS * 0.1; b.mate = null;
  } else {
    const c = a.maxE * 0.5;
    a.energy -= c; pool = c * 0.85;
    genes = a; gen = a.gen + 1;
  }
  a.cool = s.life * TPS * 0.1; a.mate = null;
  const n = s.kids, give = pool / n;
  for (let i = 0; i < n; i++) {
    let x, y;
    if (s.repro === 1) {
      const ang = Math.random() * Math.PI * 2, d = 0.5 + Math.random() * s.spread;
      x = a.x + Math.cos(ang) * d; y = a.y + Math.sin(ang) * d;
    } else {
      const ang = Math.random() * Math.PI * 2;
      x = a.x + Math.cos(ang) * a.size * 0.8; y = a.y + Math.sin(ang) * a.size * 0.8;
    }
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) continue;
    if (!habitatFits(s.habitat, tileAt(x, y))) continue;
    const c = Math.min(GH - 1, (y / CELL) | 0) * GW + Math.min(GW - 1, (x / CELL) | 0);
    const ch = makeOrg(a.sp, x, y, genes, gen);
    if (ch.speed === 0) {
      if (cellMass[c] > MASS_CAP || S.orgs.length + born.length > MAX_ORG * 0.8) continue; // 混みすぎて芽が出ない
      cellMass[c] += ch.size * ch.size;
    }
    ch.energy = Math.min(give, ch.maxE);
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

const SNAP_F = 15;
function takeSnap() {
  const os = S.orgs, d = new Float32Array(os.length * SNAP_F);
  let j = 0;
  for (const o of os) {
    d[j++] = o.id; d[j++] = o.sp; d[j++] = o.x; d[j++] = o.y; d[j++] = o.hx; d[j++] = o.hy;
    d[j++] = o.size; d[j++] = o.speed; d[j++] = o.vision; d[j++] = o.photo; d[j++] = o.energy;
    d[j++] = o.age; d[j++] = o.maxAge; d[j++] = o.gen; d[j++] = o.cool;
  }
  // 地形は変わったときだけ複製する
  const last = S.snaps[S.snaps.length - 1];
  const terrain = last && last.tv === S.terrainVer ? last.terrain : S.terrain.slice();
  S.snaps.push({ tick: S.tick, nextId: S.nextId, data: d, terrain, tv: S.terrainVer });
  if (S.snaps.length > SNAP_MAX) S.snaps.shift();
}

function restoreSnap(i) {
  const sn = S.snaps[i];
  if (!sn) return;
  S.tick = sn.tick;
  S.nextId = Math.max(S.nextId, sn.nextId);
  S.terrain.set(sn.terrain);
  S.terrainVer++;
  const d = sn.data, os = [];
  for (let j = 0; j < d.length; j += SNAP_F) {
    const o = {
      id: d[j], sp: d[j + 1], x: d[j + 2], y: d[j + 3], hx: d[j + 4], hy: d[j + 5],
      size: d[j + 6], speed: d[j + 7], vision: d[j + 8], photo: d[j + 9], energy: d[j + 10],
      age: d[j + 11], maxAge: d[j + 12], gen: d[j + 13], cool: d[j + 14],
      maxE: 0, think: (Math.random() * 6) | 0,
      tgt: null, mate: null, hunting: false, seeking: false, fast: false, fleeing: false, cell: 0, dead: false,
    };
    o.maxE = 100 * o.size * o.size;
    if (S.species[o.sp].removed) S.species[o.sp].removed = false;
    os.push(o);
  }
  S.orgs = os;
  refreshDiet();
  // お気に入りの生死を戻す
  const alive = new Set(os.map(o => o.id));
  for (const [id, f] of S.favInfo) if (f.dead && alive.has(id)) { f.dead = false; f.cause = ''; }
  S.hist = S.hist.filter(h => h.t <= S.tick);
  S.rewoundTo = i;
}

// 新しい世界
function resetWorld(seed, withLife) {
  S.tick = 0; S.orgs = []; S.snaps = []; S.hist = []; S.rewoundTo = -1;
  S.species = []; S.fav.clear(); S.favInfo.clear(); S.events = [];
  genTerrain(seed);
  if (!withLife) return;
  const plan = [['grass', 500], ['tree', 40], ['algae', 250], ['herb', 120], ['carn', 10], ['fish', 50]];
  for (const [key, n] of plan) {
    const sp = addSpecies(speciesFromTemplate(TEMPLATES.find(t => t.tpl === key)));
    let placed = 0;
    let gx = 0, gy = 0;
    for (let tries = 0; placed < n && tries < n * 40; tries++) {
      // 動く生命は数匹ずつの群れで置く
      if (sp.speed === 0 || placed % 4 === 0) { gx = Math.random() * WORLD_W; gy = Math.random() * WORLD_H; }
      const o = spawnAt(sp.id, sp.speed === 0 ? gx : gx + rnd(3), sp.speed === 0 ? gy : gy + rnd(3));
      if (o) { o.age = Math.random() * o.maxAge * 0.5; placed++; }
    }
  }
}
