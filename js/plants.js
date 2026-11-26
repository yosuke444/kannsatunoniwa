'use strict';
// ===== 植物：脳はない。光・水・土の栄養で育ち、葉と実をつける =====
// 葉は噛まれると減り、実は熟すと落ちる（物理で転がる）。落ちた実は芽を出すことがある。

const PLANTS = {
  grass: { name: '草', leafMax: 3, leafMass: 0.05, height: 0.35, life: 300, spread: 3, water: 0 },
  tree: { name: '樹木', leafMax: 10, leafMass: 0.12, height: 3.2, life: 1500, fruit: 0.25, water: 0 },
  algae: { name: '藻', leafMax: 4, leafMass: 0.04, height: 1.2, life: 400, spread: 3, water: 1 },
};

// その列で植物が根を張れる高さ（固い地面の上。陸の植物は上が空気、藻は上が水）
function rootY(cx, water) {
  for (let cy = GH - 2; cy >= 0; cy--) {
    if (isSolid(cellAt(cx, cy))) {
      const above = cellAt(cx, cy + 1);
      if (water ? above === C_WATER : above === C_AIR) return { y: (cy + 1) * CELL, ground: cellAt(cx, cy) };
      return null;
    }
  }
  return null;
}
function waterNear(cx, y) {
  const cy = Math.floor(y / CELL);
  for (let dx = -10; dx <= 10; dx++) for (let dy = -4; dy <= 2; dy++) if (cellAt(cx + dx, cy + dy) === C_WATER) return 1;
  return 0.35;
}

function makePlant(kind, x, scale) {
  const P = PLANTS[kind], cx = Math.floor(x / CELL);
  const r = rootY(cx, P.water);
  if (!r || CELLS[r.ground].grow === 0) return null;
  for (const o of W.plants) if (!o.dead && Math.abs(o.x - x) < (kind === 'tree' ? 2 : 0.4) && o.kind === kind) return null;
  const pl = { id: W.nextId++, kind, x, y: r.y, scale: scale || 0.3, leaves: [], energy: 0.05, age: 0, fruitT: 0, toxin: 0, dead: false, moist: waterNear(cx, r.y) };
  pl.body = W.pw.createBody({ type: 'static', position: PL.Vec2(x, r.y) });
  if (kind === 'tree') {
    const h = P.height * pl.scale;
    pl.trunk = pl.body.createFixture(PL.Box(0.08 + 0.1 * pl.scale, h / 2, PL.Vec2(0, h / 2), 0), Object.assign({ friction: 0.8 }, filt('trunk')));
    pl.trunk.setUserData({ kind: K_PLANT, plant: pl });
  }
  addLeaf(pl);
  W.plants.push(pl);
  return pl;
}
function leafPos(pl) {
  const P = PLANTS[pl.kind], h = P.height * pl.scale;
  if (pl.kind === 'tree') return PL.Vec2(rnd(1.1 * pl.scale + 0.3), h * (0.75 + Math.random() * 0.35));
  if (pl.kind === 'algae') return PL.Vec2(rnd(0.15), Math.random() * h + 0.1);
  return PL.Vec2(rnd(0.2), Math.random() * h + 0.05);
}
function addLeaf(pl) {
  const P = PLANTS[pl.kind];
  const leaf = { mass: P.leafMass * 0.3, dead: false };
  const r = 0.08 + Math.sqrt(P.leafMass) * 0.5;
  leaf.fix = pl.body.createFixture(PL.Circle(leafPos(pl), r), Object.assign({ isSensor: true }, filt('leaf')));
  leaf.fix.setUserData({ kind: K_PLANT, plant: pl, leaf });
  pl.leaves.push(leaf);
}
function removeLeaf(pl, leaf) {
  if (leaf.dead) return;
  leaf.dead = true;
  pl.body.destroyFixture(leaf.fix);
  pl.leaves = pl.leaves.filter(l => l !== leaf);
}
function killPlant(pl) {
  if (pl.dead) return;
  pl.dead = true;
  W.pw.destroyBody(pl.body);
  const cx = clamp(Math.floor(pl.x / CELL), 0, GW - 1);
  W.fert[cx] = Math.min(1.5, W.fert[cx] + 0.05);
}

// 0.5秒ごと
function plantTick(pl, dt) {
  const P = PLANTS[pl.kind];
  pl.age += dt;
  if (pl.age > P.life * (0.8 + (pl.id % 10) / 25)) { killPlant(pl); return; }
  const cx = clamp(Math.floor(pl.x / CELL), 0, GW - 1);
  // 足元が変わったら（埋まった・流された）枯れる
  const r = rootY(cx, P.water);
  if (!r || Math.abs(r.y - pl.y) > 0.3) { killPlant(pl); return; }
  let leafMass = 0;
  for (const l of pl.leaves) leafMass += l.mass;
  const light = lightAt(pl.x, pl.y + P.height * pl.scale);
  const grow = CELLS[cellAt(cx, Math.floor(pl.y / CELL) - 1)].grow || 1;
  const crowd = crowding(pl);
  pl.energy += (leafMass + 0.01) * light * 0.25 * pl.moist * (0.5 + W.fert[cx]) * grow * crowd * dt;
  pl.energy -= leafMass * 0.015 * dt;
  W.fert[cx] = Math.max(0.05, W.fert[cx] - 0.0005 * dt);
  if (pl.energy < -0.05) { if (pl.leaves.length) removeLeaf(pl, pl.leaves[0]); else { killPlant(pl); return; } pl.energy = 0; }
  // 葉を育てる
  for (const l of pl.leaves) if (l.mass < P.leafMass && pl.energy > 0.005) { const q = Math.min(0.004 * dt * 4, P.leafMass - l.mass); l.mass += q; pl.energy -= q; }
  if (pl.leaves.length < P.leafMax * pl.scale + 1 && pl.energy > P.leafMass * 0.5) { pl.energy -= P.leafMass * 0.3; addLeaf(pl); }
  // 体を大きくする（木は幹を作り直す）
  if (pl.scale < 1 && pl.energy > 0.1) {
    pl.scale = Math.min(1, pl.scale + 0.05); pl.energy -= 0.05;
    if (pl.trunk) { pl.body.destroyFixture(pl.trunk); const h = P.height * pl.scale; pl.trunk = pl.body.createFixture(PL.Box(0.08 + 0.1 * pl.scale, h / 2, PL.Vec2(0, h / 2), 0), Object.assign({ friction: 0.8 }, filt('trunk'))); pl.trunk.setUserData({ kind: K_PLANT, plant: pl }); }
  }
  // 実：木は実をつけて落とす
  if (P.fruit && pl.scale >= 1 && pl.energy > P.fruit * 1.5) {
    pl.energy -= P.fruit;
    const lp = leafPos(pl);
    makeItem('fruit', pl.x + lp.x, pl.y + lp.y, P.fruit);
  }
  // 広がる：草と藻は近くに子を出す
  if (P.spread && pl.scale >= 0.8 && pl.energy > 0.08 && Math.random() < 0.15 * dt) {
    pl.energy -= 0.04;
    makePlant(pl.kind, clamp(pl.x + rnd(P.spread), 0.5, WORLD_W - 0.5), 0.3);
  }
}
// 近くに同じ植物が多いと、光と水を取り合う
function crowding(pl) {
  let n = 0;
  for (const o of W.plants) if (!o.dead && o !== pl && Math.abs(o.x - pl.x) < 1.2) n++;
  return 1 / (1 + n * 0.3);
}

// 落ちた実：腐るか、土の上なら芽を出す
function itemTick(it, dt) {
  it.age += dt;
  if (it.kind === 'meat') { if (it.food) it.food.toxin += it.mass * 0.0005 * dt; if (it.age > 120) removeItem(it); }   // 肉は腐ると毒になる
  if (it.kind === 'fruit' && it.age > 40) {
    const p = it.body.getPosition();
    if (it.body.getLinearVelocity().length() < 0.05 && Math.random() < 0.02 * dt) {
      const pl = makePlant('tree', p.x, 0.25);
      removeItem(it);
      if (pl) return;
    }
    if (it.age > 160) removeItem(it);
  }
  if (it.kind === 'leaf' && it.age > 90) removeItem(it);
  if (it.body.getPosition().y < -5) removeItem(it);
}
function itemArea(it) { return it.mass / ((FOODS[it.kind] ? FOODS[it.kind].density : it.kind === 'stone' ? 2600 : 500) * DEPTH); }
