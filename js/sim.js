'use strict';
// ===== 世界の進行：接触・1刻み・種・初期の世界・巻き戻しの記録 =====

// 生き物のひな形（体と臓器と感じ方だけ。行動は決めていない）
const FEEL_STD = { fHunger: 1, fThirst: 1, fBreath: 1.2, fPain: 1, fTemp: 0.6, fFull: 0.5, fTired: 0.4, fMate: 0.8, fTouch: 0.2 };
const CREATURE_TPL = [
  { tpl: 'grazer', body: 'quad', name: '草食獣', color: '#f2c14e', genes: Object.assign({ torso: 0.8, legs: 2, leg: 0.5, head: 0.14, neck: 0.3, tail: 1, tailLen: 0.25, density: 1000, muscle: 1.2, skin: 0.3, teeth: 0.25, eye: 0.7, ear: 0.6, stomach: 0.12, cellulase: 0.9, protease: 0.2, liver: 0.5, lung: 0.7, gill: 0, warm: 1, fatCap: 0.15, voice: 0.5, photo: 0, intel: 0.45, explore: 0.3, life: 900, gestation: 60, litter: 1, mut: 0.05 }, FEEL_STD) },
  { tpl: 'hunter', body: 'quad', name: '肉食獣', color: '#e5484d', genes: Object.assign({ torso: 0.9, legs: 2, leg: 0.55, head: 0.17, neck: 0.15, tail: 1, tailLen: 0.4, density: 1000, muscle: 1.6, skin: 0.3, teeth: 0.9, eye: 0.85, ear: 0.7, stomach: 0.1, cellulase: 0.1, protease: 0.9, liver: 0.5, lung: 0.8, gill: 0, warm: 1, fatCap: 0.2, voice: 0.5, photo: 0, intel: 0.6, explore: 0.3, life: 1200, gestation: 80, litter: 2, mut: 0.05 }, FEEL_STD) },
  { tpl: 'ape', body: 'biped', name: '猿人', color: '#c8a27a', genes: Object.assign({ torso: 0.55, legs: 1, leg: 0.7, head: 0.16, neck: 0.1, tail: 0, tailLen: 0.1, density: 1000, muscle: 1.3, skin: 0.1, teeth: 0.4, eye: 0.8, ear: 0.9, stomach: 0.1, cellulase: 0.4, protease: 0.6, liver: 0.6, lung: 0.8, gill: 0, warm: 1, fatCap: 0.15, voice: 1, photo: 0, intel: 0.95, explore: 0.4, life: 1800, gestation: 120, litter: 1, mut: 0.05 }, FEEL_STD, { fTouch: 0.5 }) },
  { tpl: 'fish', body: 'swim', name: '魚', color: '#ff9f43', genes: Object.assign({ torso: 0.45, legs: 0, leg: 0.1, head: 0.1, neck: 0, tail: 2, tailLen: 0.4, density: 1000, muscle: 1, skin: 0.2, teeth: 0.3, eye: 0.6, ear: 0.4, stomach: 0.1, cellulase: 0.8, protease: 0.4, liver: 0.4, lung: 0, gill: 0.9, warm: 0, fatCap: 0.1, voice: 0, photo: 0, intel: 0.3, explore: 0.3, life: 600, gestation: 20, litter: 3, mut: 0.05 }, FEEL_STD) },
];

function hexRgb(h) { return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]; }
function addSpecies(def) {
  const sp = { id: W.species.length, name: def.name, color: def.color, rgb: hexRgb(def.color), genes: Object.assign({}, def.genes), tpl: def.tpl, body: def.body, removed: false };
  sp.instinct = instinctFor(def.body);
  W.species.push(sp);
  return sp;
}
// 最初の世代の本能（事前の訓練で作った重み）。なければ白紙の脳
function instinctFor(body) {
  if (typeof INSTINCTS !== 'undefined' && INSTINCTS[body]) return NN.fromB64(INSTINCTS[body]);
  return NN.init();
}

// ---- 接触の受け取り ----
function onContact(ct, d) {
  const fa = ct.getFixtureA(), fb = ct.getFixtureB();
  side(fa, fb, d); side(fb, fa, d);
}
function side(f, o, d) {
  const u = f.getUserData();
  if (!u || u.kind !== K_CREATURE) return;
  const c = u.cr, uo = o.getUserData();
  if (!uo) return;
  if (uo.kind === K_CREATURE && uo.cr === c) return;
  const T = c.touch;
  if (u.part === 'mouth') bump(T.mouth, o, d);
  if (u.part === 'footA' && !o.isSensor()) T.feetA = Math.max(0, T.feetA + d);
  if (u.part === 'footB' && !o.isSensor()) T.feetB = Math.max(0, T.feetB + d);
  if (uo.kind === K_CREATURE && !o.isSensor() && !f.isSensor()) bump(T.others, uo.cr, d);
}
function bump(map, k, d) { const n = (map.get(k) || 0) + d; if (n > 0) map.set(k, n); else map.delete(k); }
// 強くぶつかるとケガをする（落ちる・踏まれる）
function onImpact(ct, imp) {
  const n = imp.normalImpulses[0] || 0;
  if (n < 1) return;
  for (const f of [ct.getFixtureA(), ct.getFixtureB()]) {
    const u = f.getUserData();
    if (!u || u.kind !== K_CREATURE || u.cr.dead) continue;
    const dv = n / f.getBody().getMass();
    if (dv > 7) { hurt(u.cr, (dv - 7) * 0.015); if (u.part === 'head') u.cr.ph.brain -= (dv - 7) * 0.01; }
  }
}

function newPhysics() {
  W.pw = PL.World({ gravity: PL.Vec2(0, GRAVITY) });
  W.ground = null; W.rowFix = [];
  W.pw.on('begin-contact', ct => onContact(ct, 1));
  W.pw.on('end-contact', ct => onContact(ct, -1));
  W.pw.on('post-solve', onImpact);
}

// ---- 1刻み ----
function step() {
  if (W.rewoundTo >= 0) { W.snaps.length = W.rewoundTo + 1; W.rewoundTo = -1; }
  W.tick++;
  updateEnv();
  const cs = W.creatures;
  for (const c of cs) {
    if (c.gone) continue;
    if (!c.dead && (W.tick + c.id) % THINK_EVERY === 0) think(c);
    fluidForces(c);
  }
  for (const it of W.items) if (!it.dead) applyFluid(it.body, itemArea(it));
  W.pw.step(DT, 4, 2);
  for (const c of cs) if (!c.dead && !c.gone) muscleWork(c);
  if (W.tick % BODY_EVERY === 0) {
    const dt = BODY_EVERY * DT;
    for (const c of cs) {
      if (c.gone) continue;
      if (c.dead) { if ((W.tick - c.deathT) * DT > 150 || c.gone || (c.meat !== undefined && c.meat <= 0)) { removeCreature(c); const cx = clamp(Math.floor(c.torso.body.getPosition().x / CELL), 0, GW - 1); } continue; }
      c.age += dt;
      bodyTick(c, dt);
    }
  }
  if (W.tick % 15 === 0) {
    const dt = 15 * DT;
    for (const pl of W.plants) if (!pl.dead) plantTick(pl, dt);
    for (const it of W.items) if (!it.dead) itemTick(it, dt);
    W.plants = W.plants.filter(p => !p.dead);
    W.items = W.items.filter(i => !i.dead);
    W.creatures = W.creatures.filter(c => !c.gone);
    for (let i = 0; i < GW; i++) W.fert[i] += (0.5 - W.fert[i]) * 0.002;
  }
  if (W.sounds.length && W.tick % 10 === 0) W.sounds = W.sounds.filter(s => W.tick - s.t < PHYS_HZ * 2);
  if (W.tick % PHYS_HZ === 0) recordHist();
  if (typeof coordTick === 'function' && W.tick % (PHYS_HZ * 5) === 0) coordTick();
  if (W.tick % SNAP_EVERY === 0) takeSnap();
  if (W.log.length > 500) W.log.splice(0, W.log.length - 500);
}

// ---- 個体数の推移 ----
W.hist = [];
function recordHist() {
  const c = new Uint16Array(W.species.length + 1);
  for (const o of W.creatures) if (!o.dead) c[o.sp]++;
  c[W.species.length] = W.plants.length;
  W.hist.push({ t: W.tick, c });
  if (W.hist.length > 600) W.hist.shift();
}

// ---- 初期の世界 ----
function surfaceY(x) {
  const cx = Math.floor(x / CELL);
  for (let cy = GH - 1; cy >= 0; cy--) if (isSolid(cellAt(cx, cy)) || CELLS[cellAt(cx, cy)].liquid) return (cy + 1) * CELL;
  return 0;
}
function spawnCreature(sp, x, opt) {
  let y = surfaceY(x) + 0.1;
  // 水の中に住む体（えらがあって肺がない）は、水の中に置く
  const sg = (opt && opt.genes) || sp.genes;
  if (sg.gill > 0 && sg.lung === 0 && cellAtPos(x, y - 0.2) === C_WATER) {
    let b = y - 0.2;
    while (cellAtPos(x, b - CELL) === C_WATER) b -= CELL;
    y = (y + b) / 2 - 0.3;
  }
  return makeCreature(sp, x, y, opt);
}
function resetWorld(seed, withLife) {
  if (W.pw) { /* 古い世界は捨てる */ }
  newPhysics();
  W.items = []; W.plants = []; W.creatures = []; W.sounds = []; W.log = []; W.hist = [];
  W.species = []; W.tick = 0; W.snaps = []; W.rewoundTo = -1;
  genTerrain(seed);
  buildGround();
  updateEnv();
  for (const t of CREATURE_TPL) addSpecies(t);
  if (!withLife) return;
  // 植物
  for (let x = 2; x < WORLD_W - 2; x += 0.6) {
    const cx = Math.floor(x / CELL);
    if (rootY(cx, 0) && Math.random() < 0.5) makePlant('grass', x + rnd(0.2), 0.6 + Math.random() * 0.4);
    if (rootY(cx, 1) && Math.random() < 0.3) makePlant('algae', x, 0.6 + Math.random() * 0.4);
  }
  for (let x = 30; x < WORLD_W - 4; x += 7 + Math.random() * 8) makePlant('tree', x, 1);
  for (const pl of W.plants) { pl.energy = 0.1; for (let i = 0; i < 4; i++) if (pl.leaves.length < PLANTS[pl.kind].leafMax * pl.scale) addLeaf(pl); for (const l of pl.leaves) l.mass = PLANTS[pl.kind].leafMass; }
  // 石と枝
  for (let i = 0; i < 25; i++) { const x = 30 + Math.random() * (WORLD_W - 40); makeItem(Math.random() < 0.5 ? 'stone' : 'stick', x, surfaceY(x) + 0.3, Math.random() < 0.5 ? 0.3 + Math.random() : 0.2 + Math.random() * 0.3); }
  // 生き物
  const plan = [['grazer', 14], ['hunter', 3], ['ape', 8], ['fish', 10]];
  for (const [tpl, n] of plan) {
    const sp = W.species.find(s => s.tpl === tpl);
    for (let i = 0; i < n; i++) {
      let x;
      for (let k = 0; k < 50; k++) {
        x = 4 + Math.random() * (WORLD_W - 8);
        const top = surfaceY(x), liq = CELLS[cellAtPos(x, top - 0.1)].liquid;
        if (tpl === 'fish' ? liq === 1 && cellAtPos(x, top - 0.1) === C_WATER : !liq) break;
      }
      spawnCreature(sp, x, { age: sp.genes.life * Math.random() * 0.3 });
    }
  }
}

// ---- 巻き戻しの記録 ----
const SNAP_EVERY = PHYS_HZ * 15;
const SNAP_BYTES = 96e6;
W.snaps = []; W.rewoundTo = -1;
function takeSnap() {
  const last = W.snaps[W.snaps.length - 1];
  const sn = {
    tick: W.tick, nextId: W.nextId,
    cells: last && last.tv === W.terrVer ? last.cells : W.cells.slice(), tv: W.terrVer,
    marks: last && last.mv === W.marksVer ? last.marks : W.marks.slice(), mv: W.marksVer,
    fert: W.fert.slice(),
    plants: W.plants.map(p => ({ id: p.id, kind: p.kind, x: p.x, scale: p.scale, energy: p.energy, age: p.age, leaves: p.leaves.map(l => l.mass) })),
    items: W.items.map(i => { const p = i.body.getPosition(); return { kind: i.kind, x: p.x, y: p.y, a: i.body.getAngle(), mass: i.mass, age: i.age, food: i.food && Object.assign({}, i.food) }; }),
    creatures: W.creatures.filter(c => !c.dead).map(c => {
      const t = c.torso.body.getPosition();
      return { id: c.id, sp: c.sp, genes: Object.assign({}, c.genes), sex: c.sex, age: c.age, scale: c.scale, gen: c.gen, momId: c.momId, kids: c.kids, dir: c.dir,
        x: t.x, y: t.y - c.genes.leg * c.scale, ph: JSON.parse(JSON.stringify(c.ph)), p: c.brain.p.slice(), inst: c.instinct, mem: c.brain.mem.slice(), said: c.said.slice(), name: c.name };
    }),
    log: W.log.length,
  };
  let bytes = sn.fert.byteLength + sn.creatures.length * (NN.SIZE * 4 + 2000) + sn.items.length * 100 + sn.plants.length * 100;
  if (!last || sn.cells !== last.cells) bytes += sn.cells.byteLength;
  if (!last || sn.marks !== last.marks) bytes += sn.marks.byteLength;
  sn.bytes = bytes;
  W.snaps.push(sn);
  let total = 0;
  for (const s of W.snaps) total += s.bytes;
  while (W.snaps.length > 1 && total > SNAP_BYTES) total -= W.snaps.shift().bytes;
}
function restoreSnap(i) {
  const sn = W.snaps[i];
  if (!sn) return;
  newPhysics();
  W.tick = sn.tick; W.nextId = Math.max(W.nextId, sn.nextId);
  W.cells.set(sn.cells); W.terrVer++;
  W.marks.set(sn.marks); W.marksVer++;
  W.fert.set(sn.fert);
  buildGround();
  W.plants = []; W.items = []; W.creatures = []; W.sounds = [];
  for (const q of sn.plants) {
    const pl = makePlant(q.kind, q.x, q.scale);
    if (!pl) continue;
    pl.id = q.id; pl.energy = q.energy; pl.age = q.age;
    for (const l of pl.leaves) removeLeaf(pl, l);
    for (const m of q.leaves) { addLeaf(pl); pl.leaves[pl.leaves.length - 1].mass = m; }
  }
  for (const q of sn.items) { const it = makeItem(q.kind, q.x, q.y, q.mass); it.age = q.age; if (q.food) it.food = Object.assign({}, q.food); it.body.setAngle(q.a); }
  for (const q of sn.creatures) {
    const sp = W.species[q.sp];
    const c = makeCreature(sp, q.x, q.y, { genes: q.genes, sex: q.sex, age: q.age, scale: q.scale, gen: q.gen, momId: q.momId, instinct: q.inst });
    W.nextId--; c.id = q.id;
    c.kids = q.kids; c.ph = JSON.parse(JSON.stringify(q.ph)); c.brain.p.set(q.p); c.brain.mem.set(q.mem); c.said = q.said; c.name = q.name;
    c.dir = q.dir;
  }
  W.log.length = Math.min(W.log.length, sn.log);
  W.hist = W.hist.filter(h => h.t <= W.tick);
  W.rewoundTo = i;
  updateEnv();
}
