'use strict';
// ===== 世界：地形（横から見た断面）・物理・水・跡・物 =====

const MRES = 4;                         // 跡（引っかいた跡など）の細かさ：1マスを4×4に
const MW = GW * MRES, MH = GH * MRES;

const W = {
  pw: null,                             // 物理の世界（planck）
  cells: new Uint8Array(GW * GH),
  shade: new Uint8Array(GW * GH),
  marks: new Uint8Array(MW * MH),       // 地面に残った跡の濃さ
  fert: new Float32Array(GW),           // 列ごとの土の栄養
  terrVer: 0, marksVer: 0,
  ground: null, rowFix: [],
  items: [], plants: [], creatures: [], sounds: [],
  species: [],
  tick: 0, nextId: 1,
  env: { day: 1, season: 0, sun: 1, temp: 20 },
  log: [],                              // 出来事の記録
};

function cellAt(cx, cy) {
  if (cx < 0 || cx >= GW || cy < 0) return C_ROCK;
  if (cy >= GH) return C_AIR;
  return W.cells[cy * GW + cx];
}
function cellAtPos(x, y) { return cellAt(Math.floor(x / CELL), Math.floor(y / CELL)); }
function isSolid(c) { return !!CELLS[c].solid; }

// ---- 地形を作る ----
function hash2(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function noise1(x, s) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return hash2(i, 0, s) * (1 - u) + hash2(i + 1, 0, s) * u;
}
function genTerrain(seed) {
  const c = W.cells;
  c.fill(C_AIR);
  const sea = 34;                                       // 海面の高さ（マス）
  for (let x = 0; x < GW; x++) {
    let h = 36 + (noise1(x / 40, seed) - 0.5) * 22 + (noise1(x / 12, seed + 7) - 0.5) * 6;
    if (x < 50) h -= (50 - x) * 0.45;                   // 左は海
    if (x > 200 && x < 235) h -= Math.sin((x - 200) / 35 * Math.PI) * 9; // 湖
    h = Math.floor(clamp(h, 8, GH - 20));
    for (let y = 0; y < h; y++) {
      let k = y < h - 5 ? C_ROCK : C_SOIL;
      if (h <= sea + 1 && y >= h - 3) k = C_SAND;
      if (y < 14 && hash2(x >> 3, y >> 2, seed + 3) > 0.93) k = C_LAVA; // 地下の溶岩だまり
      c[y * GW + x] = k;
    }
    for (let y = h; y <= sea; y++) c[y * GW + x] = C_WATER;
    if (x > 200 && x < 235) for (let y = h; y < 34 + 1; y++) if (c[y * GW + x] === C_AIR) c[y * GW + x] = C_WATER;
  }
  for (let i = 0; i < c.length; i++) W.shade[i] = (hash2(i % GW, (i / GW) | 0, seed + 11) * 255) | 0;
  W.fert.fill(0.5);
  W.marks.fill(0);
  W.terrVer++; W.marksVer++;
}

// ---- 地形を物理に入れる（行ごとに、続いた固い地面を1つの箱にまとめる） ----
function buildRow(y) {
  const g = W.ground;
  for (const f of W.rowFix[y] || []) g.destroyFixture(f);
  const list = [];
  // 中に埋もれた地面は物に触れないので作らない（外に面したマスだけ）
  const exposed = (x) => { const k = W.cells[y * GW + x]; return isSolid(k) && (!isSolid(cellAt(x - 1, y)) || !isSolid(cellAt(x + 1, y)) || !isSolid(cellAt(x, y - 1)) || !isSolid(cellAt(x, y + 1))); };
  let x = 0;
  while (x < GW) {
    const k = W.cells[y * GW + x];
    if (!exposed(x)) { x++; continue; }
    let e = x;
    while (e + 1 < GW && W.cells[y * GW + e + 1] === k && exposed(e + 1)) e++;
    const hw = (e - x + 1) * CELL / 2;
    const f = g.createFixture(PL.Box(hw, CELL / 2, PL.Vec2(x * CELL + hw, y * CELL + CELL / 2), 0), Object.assign({ friction: CELLS[k].friction, density: 0 }, filt('terrain')));
    f.setUserData({ kind: K_TERRAIN, cell: k });
    list.push(f);
    x = e + 1;
  }
  W.rowFix[y] = list;
}
function buildGround() {
  if (W.ground) W.pw.destroyBody(W.ground);
  W.ground = W.pw.createBody({ type: 'static' });
  W.rowFix = [];
  // 周りの壁
  W.ground.createFixture(PL.Edge(PL.Vec2(0, 0), PL.Vec2(0, WORLD_H * 2)), { friction: 0.5 }).setUserData({ kind: K_TERRAIN, cell: C_ROCK });
  W.ground.createFixture(PL.Edge(PL.Vec2(WORLD_W, 0), PL.Vec2(WORLD_W, WORLD_H * 2)), { friction: 0.5 }).setUserData({ kind: K_TERRAIN, cell: C_ROCK });
  for (let y = 0; y < GH; y++) buildRow(y);
}

function paintCells(x, y, r, k) {
  const rows = new Set();
  const cx0 = Math.floor((x - r) / CELL), cx1 = Math.floor((x + r) / CELL);
  const cy0 = Math.floor((y - r) / CELL), cy1 = Math.floor((y + r) / CELL);
  for (let cy = Math.max(0, cy0); cy <= Math.min(GH - 1, cy1); cy++) {
    for (let cx = Math.max(0, cx0); cx <= Math.min(GW - 1, cx1); cx++) {
      const dx = (cx + 0.5) * CELL - x, dy = (cy + 0.5) * CELL - y;
      if (dx * dx + dy * dy > r * r) continue;
      const i = cy * GW + cx;
      if (W.cells[i] !== k) { W.cells[i] = k; rows.add(cy); }
    }
  }
  const all = new Set();
  for (const r2 of rows) for (let d = -1; d <= 1; d++) if (r2 + d >= 0 && r2 + d < GH) all.add(r2 + d);
  for (const r2 of all) buildRow(r2);
  if (rows.size) W.terrVer++;
}

// ---- 跡（地面を引っかくと残る。見ることができる） ----
function addMark(x, y, amt) {
  const mx = Math.floor(x / CELL * MRES), my = Math.floor(y / CELL * MRES);
  if (mx < 0 || my < 0 || mx >= MW || my >= MH) return;
  const i = my * MW + mx;
  W.marks[i] = Math.min(255, W.marks[i] + amt);
  W.marksVer++;
}
function markAt(x, y) {
  const mx = Math.floor(x / CELL * MRES), my = Math.floor(y / CELL * MRES);
  if (mx < 0 || my < 0 || mx >= MW || my >= MH) return 0;
  return W.marks[my * MW + mx] / 255;
}

// ---- 光と温度 ----
function updateEnv() {
  const E = W.env, t = W.tick * DT;
  const ph = (t % DAY_SEC) / DAY_SEC;
  E.day = Math.floor(t / DAY_SEC) + 1;
  E.season = Math.floor((E.day - 1) / SEASON_DAYS) % 4;
  E.sun = clamp(0.35 + 0.85 * Math.sin(ph * Math.PI * 2), 0, 1);
  const seasonT = [16, 27, 15, 2][E.season];
  E.temp = seasonT + (E.sun - 0.5) * 8 + (E.bias || 0);
}
// その列の空からの光（上に固い地面や水があると弱まる）
function lightAt(x, y) {
  const cx = Math.floor(x / CELL);
  let l = W.env.sun * [1, 1.15, 0.8, 0.5][W.env.season];
  for (let cy = Math.floor(y / CELL) + 1; cy < GH; cy++) {
    const k = cellAt(cx, cy);
    if (isSolid(k)) return 0;
    if (k === C_WATER) l *= 0.93;
  }
  return l;
}
function liquidAt(x, y) { const k = cellAtPos(x, y); return CELLS[k].liquid ? k : 0; }

// ---- 物（石・枝・食べ物） ----
function makeItem(kind, x, y, mass) {
  const id = W.nextId++;
  const b = W.pw.createBody({ type: 'dynamic', position: PL.Vec2(x, y), angularDamping: 0.5, linearDamping: 0.05 });
  let dens = 700, color = [150, 150, 150];
  const it = { id, kind, body: b, food: null, age: 0, mass };
  if (FOODS[kind]) { it.food = {}; for (const k of ['sugar', 'protein', 'fat', 'fiber', 'water', 'toxin']) it.food[k] = FOODS[kind][k] * mass; dens = FOODS[kind].density; }
  if (kind === 'stone') dens = 2600;
  if (kind === 'stick') dens = 500;
  const area = mass / (dens * DEPTH);
  if (kind === 'stick') {
    const len = Math.sqrt(area * 12), w = area / len;
    b.createFixture(PL.Box(len / 2, w / 2), Object.assign({ density: dens * DEPTH, friction: 0.6 }, filt('item')));
  } else {
    b.createFixture(PL.Circle(Math.sqrt(area / Math.PI)), Object.assign({ density: dens * DEPTH, friction: 0.7, restitution: 0.1 }, filt('item')));
  }
  b.setUserData({ kind: it.food ? K_FOOD : kind === 'stone' ? K_STONE : K_STICK, item: it });
  W.items.push(it);
  return it;
}
function itemRadius(it) { const f = it.body.getFixtureList(); return f.getShape().m_radius || 0.1; }
function removeItem(it) {
  if (it.dead) return;
  it.dead = true;
  W.pw.destroyBody(it.body);
}

// 水と溶岩：浮力と抵抗（体の各部分ごと）
function applyFluid(body, area) {
  const p = body.getPosition();
  const k = liquidAt(p.x, p.y);
  if (!k) return 0;
  const L = CELLS[k];
  body.applyForceToCenter(PL.Vec2(0, L.density * DEPTH * area * -GRAVITY), true);
  const v = body.getLinearVelocity();
  body.applyForceToCenter(PL.Vec2(-v.x * L.drag * body.getMass(), -v.y * L.drag * body.getMass()), true);
  body.setAngularVelocity(body.getAngularVelocity() * 0.95);
  return k;
}
