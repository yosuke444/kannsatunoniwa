'use strict';
// ===== 最初の世代の「本能」を作る事前訓練（Node.jsで実行） =====
// 使い方: node tools/train.js <quad|biped|swim> <更新回数> [出力ファイル]
// 進化の代わりに、強化学習（PPO）で「生き延びやすい脳の初期状態」を探す。
// ゲームの中の生き物は、この重みから生まれ、そこから先は自分の経験だけで学ぶ。

const fs = require('fs'), vm = require('vm'), path = require('path');
globalThis.planck = require(process.env.PLANCK || 'planck');
const R = path.join(__dirname, '..', 'js') + '/';
let code = ['config.js', 'nn.js', 'world.js', 'creature.js', 'plants.js', 'sim.js'].map(f => fs.readFileSync(R + f, 'utf8')).join('\n');
const names = [...code.matchAll(/^(?:function|const|let) ([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
code += '\n;' + [...new Set(names)].map(n => `try{globalThis.${n}=${n}}catch(e){}`).join(';');
vm.runInThisContext(code, { filename: 'game.js' });

const BODY = process.argv[2] || 'quad';
const UPDATES = +process.argv[3] || 100;
const OUT = process.argv[4] || path.join(__dirname, 'out_' + BODY + '.json');
const TPL = { quad: 'grazer', biped: 'ape', swim: 'fish' }[BODY];
const N_AGENTS = 8, BATCH = 2048, EPOCHS = 4, MB = 256, CLIP = 0.2, LR = 3e-4, GAMMA = 0.97, LAM = 0.95;
let SIG = 0.35, CUR = 0;

// ---- 訓練場：平らな土地と池。食べ物が多い ----
function arena() {
  newPhysics();
  W.items = []; W.plants = []; W.creatures = []; W.sounds = []; W.log = []; W.species = []; W.tick = Math.floor(DAY_SEC * PHYS_HZ * 0.25);
  W.cells.fill(C_AIR);
  const swim = BODY === 'swim';
  for (let x = 0; x < GW; x++) {
    const h = swim ? 6 : 14 + Math.round(Math.sin(x / 9) * 1.5);
    for (let y = 0; y < h; y++) W.cells[y * GW + x] = y < h - 3 ? C_ROCK : C_SOIL;
    if (swim) for (let y = h; y < 22; y++) W.cells[y * GW + x] = C_WATER;
    if (!swim && x > 150 && x < 170) for (let y = h - 3; y < h; y++) W.cells[y * GW + x] = C_WATER;
  }
  W.terrVer++;
  buildGround();
  updateEnv();
  W.env.sun = 1;
  for (const t of CREATURE_TPL) addSpecies(t);
  for (let x = 2; x < WORLD_W - 2; x += 0.7) makePlant(swim ? 'algae' : 'grass', x, 1);
  for (const pl of W.plants) { for (let i = 0; i < 3; i++) addLeaf(pl); for (const l of pl.leaves) l.mass = PLANTS[pl.kind].leafMass; }
}
function sp() { return W.species.find(s => s.tpl === TPL); }
function spawn(params) {
  const x = 8 + Math.random() * (WORLD_W - 16);
  const c = spawnCreature(sp(), x, { age: 100 });
  c.brain.lr = 0;
  // 空腹・のどの渇きのばらつき（いろいろな状態で学ぶ）
  c.ph.glu = gluMax(c) * (0.2 + Math.random() * 0.5);
  c.ph.fat = fatMax(c) * (0.1 + Math.random() * 0.5);
  c.ph.hyd = 0.4 + Math.random() * 0.5;
  c.drives = drives(c);
  c.ep = { x: [], a: [], mu: [], v: [], r: [], done: [] , lastFood: null, t: 0 };
  return c;
}
function nearestFood(c) {
  const m = c.mouthFix.getBody().getWorldPoint(PL.Vec2(c.dir * c.head.shape.r, 0));
  let best = 30;
  for (const pl of W.plants) for (const l of pl.leaves) {
    const p = pl.body.getWorldPoint(l.fix.getShape().m_p);
    const d = Math.hypot(p.x - m.x, p.y - m.y);
    if (d < best) best = d;
  }
  for (const it of W.items) if (it.food) { const p = it.body.getPosition(); const d = Math.hypot(p.x - m.x, p.y - m.y); if (d < best) best = d; }
  return best;
}

// ---- 方策（脳）と学習 ----
let params = NN.init();
if (fs.existsSync(OUT)) { try { params = NN.fromB64(JSON.parse(fs.readFileSync(OUT, 'utf8')).w); console.log('続きから'); } catch (e) {} }
const mAdam = new Float32Array(NN.SIZE), vAdam = new Float32Array(NN.SIZE);
let adamT = 0;
const ws = NN.workspace();

function collect(agents) {
  const buf = [];
  while (buf.length < BATCH) {
    // 物理を3刻み進めて、全員が1回考える
    for (const c of agents) {
      sense(c);
      ws.x.set(c.brain.ws.x);
      NN.forward(params, ws);
      const a = new Float32Array(N_OUT), mu = Float32Array.from(ws.mu);
      for (let i = 0; i < N_OUT; i++) a[i] = i < N_ACT ? clamp(mu[i] + gauss() * SIG, -1, 1) : mu[i];
      c.brain.a.set(a);
      for (let i = 0; i < N_MEM; i++) c.brain.mem[i] = c.brain.mem[i] * c.brain.keep + a[N_ACT + i] * (1 - c.brain.keep);
      c.cur = { x: Float32Array.from(ws.x), a, mu, v: ws.v, d0: nearestFood(c) };
      act(c);
    }
    for (let k = 0; k < THINK_EVERY; k++) {
      W.tick++;
      for (const c of agents) fluidForces(c);
      for (const it of W.items) if (!it.dead) applyFluid(it.body, itemArea(it));
      W.pw.step(DT, 4, 2);
      for (const c of agents) muscleWork(c);
      if (W.tick % BODY_EVERY === 0) for (const c of agents) { c.age += BODY_EVERY * DT; bodyTick(c, BODY_EVERY * DT); }
      if (W.tick % 15 === 0) { for (const pl of W.plants) if (!pl.dead) plantTick(pl, 0.5); W.plants = W.plants.filter(p => !p.dead); W.items = W.items.filter(i => !i.dead); }
    }
    W.env.sun = 1;
    // 報酬：ゲームと同じ「体の状態の変化」＋訓練だけの手がかり（食べ物に近づく）
    for (let i = 0; i < agents.length; i++) {
      const c = agents[i], g = c.genes;
      const d = drives(c);
      let r = c.brain.pending; c.brain.pending = 0;
      for (const k in d) r += g[DRIVE_FEEL[k]] * ((c.drives[k] - d[k]) * 5 - d[k] * 0.05);
      c.drives = d;
      const d1 = nearestFood(c);
      if (c.cur.d0 < 12) r += clamp(c.cur.d0 - d1, -0.5, 0.5) * 0.5;
      // 段階的な訓練：ときどき、目の前（だんだん遠く）に食べ物を置く
      if (Math.random() < 0.01) {
        const hp = headPos(c), dist = 0.3 + Math.min(4, CUR * 4);
        const x = clamp(hp.x + c.dir * dist * Math.random(), 1, WORLD_W - 1);
        makeItem(BODY === 'swim' ? 'leaf' : 'fruit', x, BODY === 'swim' ? hp.y : surfaceY(x) + 0.15, 0.25);
      }
      c.ep.t += THINK_EVERY * DT;
      const done = c.dead || c.ep.t > 240;
      if (c.dead) r -= 5;
      buf.push({ x: c.cur.x, a: c.cur.a, mu: c.cur.mu, v: c.cur.v, r, done, agent: i });
      if (done) {
        W.stats.eps++; W.stats.len += c.ep.t; W.stats.eat += (c.eaten || 0) / c.mass; if (c.dead) { W.stats.deaths++; W.stats.cause[c.cause] = (W.stats.cause[c.cause] || 0) + 1; }
        removeCreature(c);
        W.creatures = W.creatures.filter(o => o !== c);
        agents[i] = spawn();
      }
    }
    W.stats.r += buf.slice(-agents.length).reduce((s, b) => s + b.r, 0);
    W.stats.n += agents.length;
    // 食べ物を補う
    if (W.tick % (PHYS_HZ * 5) < THINK_EVERY && BODY !== 'swim') for (let i = 0; i < 4; i++) { const x = 4 + Math.random() * (WORLD_W - 8); makeItem('fruit', x, surfaceY(x) + 0.3, 0.25); }
    if (W.items.length > 120) { removeItem(W.items[0]); W.items.shift(); }
  }
  return buf;
}

function update(buf) {
  // 各個体の流れごとに、利得（GAE）を計算する
  const n = buf.length, adv = new Float32Array(n), ret = new Float32Array(n);
  const nextV = new Map();
  for (let i = n - 1; i >= 0; i--) {
    const b = buf[i];
    const nv = b.done ? 0 : (nextV.has(b.agent) ? nextV.get(b.agent).v : b.v);
    const na = b.done ? 0 : (nextV.has(b.agent) ? nextV.get(b.agent).adv : 0);
    const delta = b.r + GAMMA * nv - b.v;
    adv[i] = delta + GAMMA * LAM * na;
    ret[i] = adv[i] + b.v;
    nextV.set(b.agent, { v: b.v, adv: adv[i] });
  }
  let mean = 0, sd = 0;
  for (const a of adv) mean += a; mean /= n;
  for (const a of adv) sd += (a - mean) ** 2; sd = Math.sqrt(sd / n) + 1e-6;
  for (let i = 0; i < n; i++) adv[i] = (adv[i] - mean) / sd;
  const idx = [...Array(n).keys()];
  const g = new Float32Array(NN.SIZE), gMu = new Float32Array(N_OUT);
  const s2 = SIG * SIG;
  for (let ep = 0; ep < EPOCHS; ep++) {
    for (let i = n - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [idx[i], idx[j]] = [idx[j], idx[i]]; }
    for (let s = 0; s < n; s += MB) {
      g.fill(0);
      const end = Math.min(n, s + MB);
      for (let q = s; q < end; q++) {
        const b = buf[idx[q]];
        ws.x.set(b.x);
        NN.forward(params, ws);
        let lr = 0;
        for (let i = 0; i < N_ACT; i++) lr += ((b.a[i] - b.mu[i]) ** 2 - (b.a[i] - ws.mu[i]) ** 2) / (2 * s2);
        const ratio = Math.exp(clamp(lr, -10, 10)), A = adv[idx[q]];
        const clipped = (A > 0 && ratio > 1 + CLIP) || (A < 0 && ratio < 1 - CLIP);
        gMu.fill(0);
        if (!clipped) for (let i = 0; i < N_ACT; i++) gMu[i] = -A * ratio * (b.a[i] - ws.mu[i]) / s2; // 損失の勾配（小さくしたい向き）
        const gV = (ws.v - ret[idx[q]]) * 0.5 * 2;
        NN.backward(params, ws, gMu, gV, g);
      }
      // Adam
      adamT++;
      const m = end - s, b1 = 0.9, b2 = 0.999;
      let norm = 0;
      for (let i = 0; i < g.length; i++) { g[i] /= m; norm += g[i] * g[i]; }
      norm = Math.sqrt(norm);
      const scale = norm > 0.5 ? 0.5 / norm : 1;
      for (let i = 0; i < g.length; i++) {
        const gi = g[i] * scale;
        mAdam[i] = b1 * mAdam[i] + (1 - b1) * gi;
        vAdam[i] = b2 * vAdam[i] + (1 - b2) * gi * gi;
        params[i] -= LR * (mAdam[i] / (1 - b1 ** adamT)) / (Math.sqrt(vAdam[i] / (1 - b2 ** adamT)) + 1e-8);
      }
    }
  }
}

arena();
W.stats = { r: 0, n: 0, eps: 0, len: 0, deaths: 0, cause: {}, eat: 0 };
let agents = [];
for (let i = 0; i < N_AGENTS; i++) agents.push(spawn());
const t0 = Date.now();
for (let u = 1; u <= UPDATES; u++) {
  sp().instinct = params;
  const buf = collect(agents);
  update(buf);
  SIG = Math.max(0.15, SIG * 0.997);
  CUR = Math.min(1, u / UPDATES * 1.5);
  if (u % 5 === 0) {
    const S = W.stats;
    console.log(`更新${u} 平均報酬${(S.r / S.n).toFixed(3)} 一生の平均${(S.len / Math.max(1, S.eps)).toFixed(1)}秒 死亡${S.deaths}/${S.eps} 食べた量${(S.eat / Math.max(1, S.eps) * 100).toFixed(2)}%体重 σ${SIG.toFixed(2)} ${((Date.now() - t0) / 1000).toFixed(0)}秒 ${JSON.stringify(S.cause)}`);
    W.stats = { r: 0, n: 0, eps: 0, len: 0, deaths: 0, cause: {}, eat: 0 };
    fs.writeFileSync(OUT, JSON.stringify({ body: BODY, w: NN.toB64(params), updates: u }));
  }
  if (u % 50 === 0) { for (const c of agents) { removeCreature(c); } arena(); agents = []; for (let i = 0; i < N_AGENTS; i++) agents.push(spawn()); }
}
fs.writeFileSync(OUT, JSON.stringify({ body: BODY, w: NN.toB64(params), updates: UPDATES }));
