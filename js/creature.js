'use strict';
// ===== 生き物：体（物理）・感覚・臓器・脳（強化学習） =====
// 行動は一切決めていない。脳は筋肉・口・声帯・爪を動かすだけ。
// 何が快・不快かは「体の状態の変化」から決まり、その感じ方の強さは遺伝する。

const JN = ['首', '脚1の付け根', '脚1のひざ', '脚2の付け根', '脚2のひざ', '尾1', '尾2', '尾3'];
const METAB = 0.35;         // 代謝の速さ（全体の調整用）
const WORK_COST = 0.002;  // 筋肉の仕事1Jあたりに使うエネルギー

function newGenes(base) { const g = {}; for (const G of GENES) g[G.k] = base[G.k] !== undefined ? base[G.k] : (G.min + G.max) / 2; return g; }
function mixGenes(a, b, mut) {
  const g = {};
  for (const G of GENES) {
    let v = (b && Math.random() < 0.5 ? b : a)[G.k];
    if (mut > 0) v += gauss() * mut * (G.max - G.min) * 0.15;
    v = clamp(v, G.min, G.max);
    if (G.step) v = Math.round(v);
    g[G.k] = v;
  }
  return g;
}

// ---- 生まれる ----
function makeCreature(sp, x, y, opt) {
  opt = opt || {};
  const g = opt.genes || newGenes(sp.genes);
  const c = {
    id: W.nextId++, sp: sp.id, genes: g, sex: opt.sex || (Math.random() < 0.5 ? 1 : 2),
    age: opt.age || 0, scale: opt.scale || 1, gen: opt.gen || 1, momId: opt.momId || 0, kids: 0,
    dir: Math.random() < 0.5 ? 1 : -1,
    parts: [], joints: new Array(N_JOINT_MAX).fill(null), head: null, torso: null, mouthFix: null,
    touch: { feetA: 0, feetB: 0, mouth: new Map(), others: new Map() },
    grab: null, biteCool: 0, voiceCool: 0, mateCool: 0,
    lastSay: '', said: [], heard: [],
    dead: false, deathT: 0, cause: '',
    workAcc: 0, dmgRate: 0,
  };
  const M0 = 50; // 仮の体重（体を作ったあと正しく計算し直す）
  c.ph = {
    st: { sugar: 0, protein: 0, fat: 0, fiber: 0, water: 0, toxin: 0 },  // 胃の中（kg）
    glu: 0, fat: 0, hyd: 0.9, o2: 1, tox: 0, temp: 37, air: 1,
    dmg: 0, brain: 1, heart: 1, fatigue: 0, pain: 0, prot: 0,
    preg: 0, embryo: null,
  };
  buildBody(c, x, y);
  const M = c.mass;
  c.ph.glu = gluMax(c) * 0.6; c.ph.fat = fatMax(c) * 0.6;
  // 脳：本能（遺伝した重み）から始まる。学んだことは子に伝わらない
  c.instinct = opt.instinct || sp.instinct;
  c.brain = makeBrain(c);
  c.drives = drives(c);
  W.creatures.push(c);
  return c;
}

// ---- 体を物理で組み立てる ----
function buildBody(c, x, y, keep) {
  const g = c.genes, s = c.scale;
  const old = keep ? snapshotPose(c) : null;
  destroyBody(c);
  const grp = -((c.id % 30000) + 1);
  const dens = g.density * DEPTH * (1 + 0.3 * g.skin);
  const L = Math.max(0.12, g.torso * s), H = Math.max(0.06, L * 0.35);
  const hr = Math.max(0.04, g.head * s), nl = g.neck * s;
  const leg = g.leg * s, lw = Math.max(0.03, 0.06 * s + 0.04 * L);
  const nLeg = g.legs;
  const lift = nLeg ? leg : 0;
  const pw = W.pw;
  const mk = (pos, ang) => pw.createBody({ type: 'dynamic', position: PL.Vec2(pos[0], pos[1]), angle: ang || 0, angularDamping: 0.3 });
  const part = (b, name, area, shape) => { const p = { body: b, name, area, shape }; c.parts.push(p); return p; };
  const fix = (b, shape, ud, sensor) => {
    const f = b.createFixture(shape, Object.assign({ density: sensor ? 0 : dens, friction: 0.8, filterGroupIndex: grp, isSensor: !!sensor }, filt(ud.part === 'mouth' ? 'mouth' : 'body')));
    f.setUserData(Object.assign({ kind: K_CREATURE, cr: c }, ud));
    return f;
  };
  const d = c.dir;
  const ty = y + lift + H / 2 + 0.02;
  // 胴
  const torso = mk([x, ty]);
  fix(torso, PL.Box(L / 2, H / 2), { part: 'torso' });
  c.torso = part(torso, 'torso', L * H, { w: L, h: H });
  const rev = (slot, a, b, anchor, lo, hi) => {
    const j = pw.createJoint(PL.RevoluteJoint({ enableMotor: true, maxMotorTorque: 0, motorSpeed: 0, enableLimit: true, lowerAngle: lo, upperAngle: hi }, a, b, anchor));
    c.joints[slot] = j;
    return j;
  };
  // 首と頭
  const fx = x + d * L / 2, fy = ty + H * 0.25;
  let headBody;
  if (nl > 0.03) {
    const nx = fx + d * nl * 0.45, ny = fy + nl * 0.45;
    const neck = mk([nx, ny], d * Math.PI / 4);
    fix(neck, PL.Box(nl / 2, Math.max(0.025, lw * 0.6)), { part: 'neck' });
    part(neck, 'neck', nl * lw, { w: nl, h: lw * 1.2 });
    rev(0, torso, neck, PL.Vec2(fx, fy), -1.0, 1.0);
    headBody = mk([fx + d * nl * 0.9, fy + nl * 0.9]);
    fix(headBody, PL.Circle(hr), { part: 'head' });
    pw.createJoint(PL.WeldJoint({}, neck, headBody, PL.Vec2(fx + d * nl * 0.9, fy + nl * 0.9)));
  } else {
    headBody = mk([fx + d * hr * 0.8, fy]);
    fix(headBody, PL.Circle(hr), { part: 'head' });
    rev(0, torso, headBody, PL.Vec2(fx, fy), -0.7, 0.7);
  }
  c.head = part(headBody, 'head', Math.PI * hr * hr, { r: hr });
  c.mouthFix = fix(headBody, PL.Circle(PL.Vec2(d * hr * 0.9, -hr * 0.2), hr * 0.45), { part: 'mouth' });
  // 脚
  const legAt = (slot, hx, foot) => {
    const by = ty - H / 2;
    const th = mk([hx, by - leg / 4]);
    fix(th, PL.Box(lw / 2, leg / 4), { part: 'leg' });
    part(th, 'thigh', lw * leg / 2, { w: lw, h: leg / 2 });
    rev(slot, torso, th, PL.Vec2(hx, by), -1.3, 1.3);
    const sh = mk([hx, by - leg * 3 / 4]);
    fix(sh, PL.Box(lw * 0.4, leg / 4), { part: foot });
    part(sh, foot, lw * 0.8 * leg / 2, { w: lw * 0.8, h: leg / 2 });
    rev(slot + 1, th, sh, PL.Vec2(hx, by - leg / 2), -2.4, 0.2);
  };
  if (nLeg === 1) legAt(1, x, 'footA');
  if (nLeg === 2) { legAt(1, x + d * L * 0.38, 'footA'); legAt(3, x - d * L * 0.38, 'footB'); }
  // 尾
  let prev = torso, px = x - d * L / 2;
  const tn = g.tail, tl = g.tailLen * s / Math.max(1, tn);
  for (let i = 0; i < tn; i++) {
    const tb = mk([px - d * tl / 2, ty]);
    const tw = Math.max(0.02, H * 0.4 * (1 - i * 0.25));
    fix(tb, PL.Box(tl / 2, tw / 2), { part: 'tail' });
    part(tb, 'tail', tl * tw, { w: tl, h: tw });
    rev(5 + i, prev, tb, PL.Vec2(px, ty), -0.9, 0.9);
    prev = tb; px -= d * tl;
  }
  let m = 0;
  for (const p of c.parts) m += p.body.getMass();
  c.mass = m;
  if (old) restorePose(c, old);
}
function destroyBody(c) {
  if (c.grab) { W.pw.destroyJoint(c.grab.joint); c.grab = null; }
  for (const p of c.parts) W.pw.destroyBody(p.body);
  c.parts = []; c.joints.fill(null);
  c.touch.feetA = 0; c.touch.feetB = 0; c.touch.mouth.clear(); c.touch.others.clear();
}
function snapshotPose(c) { const t = c.torso.body; return { x: t.getPosition().x, y: t.getPosition().y }; }
function restorePose() {}

function gluMax(c) { return 0.5 * Math.pow(c.mass, 0.75); }
function fatMax(c) { return c.genes.fatCap * c.mass * 10; }
function bmr(c) { return 0.02 * Math.pow(c.mass, 0.75) * METAB * (0.4 + 0.6 * c.genes.warm); } // 恒温の体ほど燃費が悪い
function headPos(c) { return c.head.body.getPosition(); }

// ---- 感じ方：体の状態から「つらさ」を測る ----
function drives(c) {
  const p = c.ph, g = c.genes;
  const fill = stomachFill(c);
  return {
    hunger: clamp(1 - p.glu / (gluMax(c) * 0.6), 0, 1) * 0.6 + clamp(1 - p.fat / (fatMax(c) * 0.5 + 1e-6), 0, 1) * 0.4,
    thirst: clamp(1 - p.hyd, 0, 1),
    breath: clamp(1 - p.o2, 0, 1),
    pain: p.pain,
    temp: g.warm >= 0.5 ? clamp(Math.abs(p.temp - 37) / 6, 0, 1) : clamp(Math.max(4 - p.temp, p.temp - 32, 0) / 6, 0, 1),
    full: clamp((fill - 0.85) / 0.15, 0, 1),
    tired: p.fatigue,
  };
}
const DRIVE_FEEL = { hunger: 'fHunger', thirst: 'fThirst', breath: 'fBreath', pain: 'fPain', temp: 'fTemp', full: 'fFull', tired: 'fTired' };
function stomachFill(c) { const s = c.ph.st; return (s.sugar + s.protein + s.fat + s.fiber + s.water + s.toxin) / (c.genes.stomach * c.mass); }

// ---- 脳 ----
function makeBrain(c) {
  const I = c.genes.intel;
  return {
    p: Float32Array.from(c.instinct),
    trace: new Float32Array(NN.SIZE),
    ws: NN.workspace(),
    a: new Float32Array(N_OUT), mem: new Float32Array(N_MEM),
    lastV: null, rew: 0, rewAvg: 0, tdAvg: 0, steps: 0,
    lr: 0.004 * I * I,                                 // 学ぶ速さ
    plastic: Math.round(HID * (0.1 + 0.9 * I)),        // 変われる神経細胞の数
    gamma: 0.8 + 0.19 * I,                             // どれだけ先まで見越すか
    keep: 0.5 + 0.49 * I,                              // 記憶の持ち
    tom: I >= 0.4 ? { w: new Float32Array(4 * 7), f: null, tgt: 0 } : null, // 他者の予測
    pending: 0,                                        // 次に感じる快・不快（出来事）
  };
}

// 感覚を集めて脳への入力を作る
function sense(c) {
  const x = c.brain.ws.x;
  x.fill(0);
  let k = 0;
  for (let i = 0; i < N_JOINT_MAX; i++) {
    const j = c.joints[i];
    if (j) { x[k] = j.getJointAngle() * c.dir; x[k + 1] = clamp(j.getJointSpeed() * c.dir / 8, -1, 1); }
    k += 2;
  }
  x[k++] = c.touch.feetA > 0 ? 1 : 0;
  x[k++] = c.touch.feetB > 0 ? 1 : 0;
  x[k++] = c.touch.mouth.size > 0 ? 1 : 0;
  x[k++] = c.touch.others.size > 0 ? 1 : 0;
  k = see(c, x, k);
  k = hear(c, x, k);
  // 体の中の感覚
  const p = c.ph, hp = headPos(c);
  x[k++] = p.glu / gluMax(c); x[k++] = p.hyd; x[k++] = p.o2; x[k++] = clamp((p.temp - 37) / 6, -1, 1);
  x[k++] = p.pain; x[k++] = p.fatigue; x[k++] = Math.min(1.5, stomachFill(c)); x[k++] = p.fat / (fatMax(c) + 1e-6);
  x[k++] = p.preg > 0 ? 1 : 0; x[k++] = p.air; x[k++] = lightAt(hp.x, hp.y); x[k++] = liquidAt(hp.x, hp.y) ? 1 : 0;
  for (let i = 0; i < N_MEM; i++) x[k++] = c.brain.mem[i];
  k = predictOthers(c, x, k);
  return x;
}

// 視覚：頭から扇形に視線を伸ばし、当たった物の近さと色を見る
function see(c, x, k) {
  const hp = headPos(c), g = c.genes;
  const range = 2 + 18 * g.eye;
  const base = c.head.body.getAngle() + (c.dir > 0 ? 0 : Math.PI);
  for (let r = 0; r < N_RAYS; r++) {
    const ang = base + (r / (N_RAYS - 1) - 0.5) * Math.PI * 0.75;
    const ex = hp.x + Math.cos(ang) * range, ey = hp.y + Math.sin(ang) * range;
    let best = 1, col = null;
    if (g.eye > 0) {
      W.pw.rayCast(PL.Vec2(hp.x, hp.y), PL.Vec2(ex, ey), (f, pt, n, fr) => {
        const u = f.getUserData();
        if (!u || u.kind === K_TERRAIN || u.cr === c) return -1;
        if (fr < best) { best = fr; col = colorOf(u); }
        return fr;
      });
      // 地形と水面（マス目をたどる）
      const startLiq = liquidAt(hp.x, hp.y);
      const steps = Math.ceil(range / CELL);
      for (let s = 1; s <= steps; s++) {
        const fr = s / steps;
        if (fr >= best) break;
        const px = hp.x + (ex - hp.x) * fr, py = hp.y + (ey - hp.y) * fr;
        const cc = cellAtPos(px, py);
        if (isSolid(cc)) {
          const m = markAt(px, py);
          const rgb = CELLS[cc].rgb;
          best = fr; col = [rgb[0] / 255 * (1 - m * 0.8), rgb[1] / 255 * (1 - m * 0.8), rgb[2] / 255 * (1 - m * 0.8)];
          break;
        }
        const lq = CELLS[cc].liquid ? cc : 0;
        if (lq !== startLiq) { best = fr; const rgb = CELLS[lq || C_AIR].rgb; col = lq ? [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255] : [0.6, 0.8, 1]; break; }
      }
    }
    x[k++] = col ? 1 - best : 0;
    x[k++] = col ? col[0] : 0; x[k++] = col ? col[1] : 0; x[k++] = col ? col[2] : 0;
  }
  return k;
}
function colorOf(u) {
  if (u.kind === K_CREATURE) { const s = W.species[u.cr.sp]; return s.rgb; }
  if (u.kind === K_PLANT) return u.leaf ? [0.35, 0.67, 0.24] : [0.45, 0.3, 0.18];
  if (u.kind === K_FOOD) { const f = FOODS[u.item.kind].color; return [f[0] / 255, f[1] / 255, f[2] / 255]; }
  if (u.kind === K_STONE) return [0.55, 0.55, 0.58];
  return [0.5, 0.36, 0.2];
}

// 聴覚：いちばん大きく聞こえた音の、子音・母音・高さ・大きさ・方向
function hear(c, x, k) {
  const hp = headPos(c), ear = c.genes.ear;
  let best = null, bi = 0;
  if (ear > 0) for (const s of W.sounds) {
    if (s.src === c.id || W.tick - s.t > THINK_EVERY * 2) continue;
    const dx = s.x - hp.x, dy = s.y - hp.y, d = Math.hypot(dx, dy);
    const reach = SOUND_RANGE * s.loud * (0.3 + 0.7 * ear);
    if (d > reach) continue;
    const it = (1 - d / reach) * s.loud;
    if (it > bi) { bi = it; best = s; }
  }
  if (best) {
    x[k + best.ci] = 1; x[k + 7 + best.vi] = 1;
    x[k + 12] = best.pitch; x[k + 13] = bi;
    const dx = best.x - hp.x, dy = best.y - hp.y, d = Math.hypot(dx, dy) + 1e-6;
    x[k + 14] = dx / d * c.dir; x[k + 15] = dy / d;
    if (c.heard.length > 20) c.heard.shift();
    if (!c.heard.length || c.heard[c.heard.length - 1].t !== best.t) c.heard.push({ t: best.t, syl: best.syl, src: best.src });
  }
  return k + 16;
}

// 他者の予測（知能が高い個体だけ）：近くの相手が次にどう動くか・声を出すかを予想する
function predictOthers(c, x, k) {
  const T = c.brain.tom;
  if (!T) return k + 4;
  const hp = headPos(c);
  let o = null, od = 64;
  for (const d of W.creatures) {
    if (d === c || d.dead) continue;
    const q = d.torso.body.getPosition(), dd = (q.x - hp.x) ** 2 + (q.y - hp.y) ** 2;
    if (dd < od) { od = dd; o = d; }
  }
  // 前回の予想を、実際の結果で直す
  if (T.f && T.tgt && !T.tgt.dead) {
    const v = T.tgt.torso.body.getLinearVelocity();
    const y = [clamp(v.x / 3, -1, 1), clamp(v.y / 3, -1, 1), T.tgt.brain.a[10] > 0.3 ? 1 : 0, T.tgt.brain.a[8] > 0.3 ? 1 : 0];
    const lr = 0.05 * c.genes.intel;
    for (let i = 0; i < 4; i++) {
      let pr = 0;
      for (let j = 0; j < 7; j++) pr += T.w[i * 7 + j] * T.f[j];
      const e = y[i] - pr;
      for (let j = 0; j < 7; j++) T.w[i * 7 + j] += lr * e * T.f[j];
    }
  }
  if (!o) { T.f = null; T.tgt = null; return k + 4; }
  const q = o.torso.body.getPosition(), v = o.torso.body.getLinearVelocity();
  const f = [(q.x - hp.x) / 8, (q.y - hp.y) / 8, v.x / 3, v.y / 3, o.brain.a[10], o.sp === c.sp ? 1 : 0, 1];
  for (let i = 0; i < 4; i++) { let pr = 0; for (let j = 0; j < 7; j++) pr += T.w[i * 7 + j] * f[j]; x[k + i] = clamp(pr, -1, 1); }
  T.f = f; T.tgt = o;
  return k + 4;
}

// ---- 考える：感覚 → 快・不快から学ぶ → 次の動きを決める ----
function think(c) {
  const B = c.brain, g = c.genes;
  sense(c);
  NN.forward(B.p, B.ws);
  // 快・不快（報酬）：つらさが減れば快、増えれば不快。感じ方の強さは遺伝子
  const d = drives(c);
  let r = B.pending;
  for (const k in d) {
    const w = g[DRIVE_FEEL[k]];
    r += w * ((c.drives[k] - d[k]) * 5 - d[k] * 0.05);
  }
  // 仲間（同じ種）とふれあっている心地よさ
  for (const o of c.touch.others.keys()) if (o.sp === c.sp && !o.dead) { r += g.fTouch * 0.02; break; }
  c.drives = d; B.pending = 0;
  B.rew = r; B.rewAvg += (r - B.rewAvg) * 0.01;
  // 学習（生きている間に変わる。知能が0なら変わらない）
  if (B.lastV !== null && B.lr > 0) {
    const delta = clamp(r + B.gamma * B.ws.v - B.lastV, -2, 2);
    B.tdAvg += (Math.abs(delta) - B.tdAvg) * 0.01;
    const lr = B.lr * delta, p = B.p, e = B.trace;
    for (let i = 0; i < p.length; i++) { if (e[i] !== 0) p[i] += lr * e[i]; }
  }
  B.lastV = B.ws.v;
  // 行動を選ぶ（平均＋ゆらぎ）
  const sig = 0.05 + 0.4 * g.explore;
  const gMu = new Float32Array(N_OUT);
  for (let i = 0; i < N_OUT; i++) {
    const mu = B.ws.mu[i];
    if (i < N_ACT) {
      const a = clamp(mu + gauss() * sig, -1, 1);
      B.a[i] = a;
      gMu[i] = clamp((a - mu) / (sig * sig), -5, 5) * 0.1;
    } else B.a[i] = mu;
  }
  // 記憶：出力の一部を次の瞬間に持ち越す（知能が高いほど長く残る）
  for (let i = 0; i < N_MEM; i++) B.mem[i] = B.mem[i] * B.keep + B.a[N_ACT + i] * (1 - B.keep);
  // 適格度の痕跡（どの重みが今の行動に関わったか）
  if (B.lr > 0) {
    const decay = B.gamma * 0.8, e = B.trace;
    for (let i = 0; i < e.length; i++) e[i] *= decay;
    NN.backward(B.p, B.ws, gMu, 0.5, e, B.plastic);
  }
  B.steps++;
  act(c);
}

// ---- 動く：脳の出力を、筋肉・口・声・爪に伝える ----
function act(c) {
  const a = c.brain.a, g = c.genes, p = c.ph;
  const tq = g.muscle * c.mass * 9.8 * Math.max(g.leg, g.torso * 0.5) * c.scale * 0.6 * (1 - 0.6 * p.fatigue) * (c.ph.brain > 0.2 ? 1 : 0.2) * Math.min(1, 0.2 + p.glu / (gluMax(c) * 0.15)); // 筋肉は血糖がないと力が出ない
  for (let i = 0; i < N_JOINT_MAX; i++) {
    const j = c.joints[i];
    if (!j) continue;
    j.setMaxMotorTorque(tq * (i === 0 ? 0.4 : i >= 5 ? 0.5 : 1));
    j.setMotorSpeed(a[i] * 8 * c.dir);
  }
  // 口
  if (c.biteCool > 0) c.biteCool -= THINK_EVERY * DT;
  if (a[8] > 0.3 && c.biteCool <= 0) bite(c);
  if (a[9] > 0.3 && !c.grab) grab(c);
  else if (a[9] < -0.3 && c.grab) release(c);
  // 声
  if (c.voiceCool > 0) c.voiceCool -= THINK_EVERY * DT;
  if (a[10] > 0.3 && c.voiceCool <= 0 && g.voice > 0 && g.lung > 0 && p.air > 0.1 && !liquidAt(headPos(c).x, headPos(c).y)) speak(c);
  // 爪：地面に足がついているときに引っかくと、跡が残る
  if (a[14] > 0.3) for (const pt of c.parts) {
    if (pt.name !== 'footA' && pt.name !== 'footB') continue;
    if ((pt.name === 'footA' ? c.touch.feetA : c.touch.feetB) <= 0) continue;
    const b = pt.body, tip = b.getWorldPoint(PL.Vec2(0, -pt.shape.h / 2 - 0.02));
    const v = b.getLinearVelocity();
    addMark(tip.x, tip.y - 0.03, Math.hypot(v.x, v.y) > 0.2 ? 40 : 12);
    c.workAcc += 2;
  }
  // 交尾
  if (c.mateCool > 0) c.mateCool -= THINK_EVERY * DT;
  if (a[15] > 0.3 && c.mateCool <= 0) tryMate(c);
}

function touchedList(c) {
  const out = [];
  for (const f of c.touch.mouth.keys()) out.push(f);
  return out;
}
function bite(c) {
  const g = c.genes, hp = headPos(c);
  c.biteCool = 0.35;
  c.workAcc += 5;
  const size = 0.004 * c.mass * (0.4 + g.teeth) * c.scale;
  for (const f of touchedList(c)) {
    const u = f.getUserData();
    if (!u) continue;
    if (u.kind === K_FOOD && !u.item.dead) { swallow(c, u.item.food, u.item.kind, Math.min(size, u.item.mass) / u.item.mass, u.item); return; }
    if (u.kind === K_PLANT && u.leaf && !u.leaf.dead && !u.plant.dead) { eatLeaf(c, u.plant, u.leaf, size); return; }
    if (u.kind === K_CREATURE && u.cr !== c) { biteCreature(c, u.cr, size); return; }
  }
  // 口に何もなく、水の中なら、水を飲む
  if (liquidAt(hp.x, hp.y) === C_WATER) { const room = c.genes.stomach * c.mass * (1.2 - stomachFill(c)); if (room > 0) c.ph.st.water += Math.min(room, 0.01 * c.mass); }
}
function swallow(c, comp, kind, frac, item) {
  const room = c.genes.stomach * c.mass * 1.2 - (stomachFill(c) * c.genes.stomach * c.mass);
  let take = 0;
  for (const k in comp) take += comp[k] * frac;
  if (take <= 0 || room <= 0) return;
  const f = Math.min(frac, frac * room / take);
  let sugar = 0, toxin = 0;
  for (const k in comp) { const q = comp[k] * f; c.ph.st[k] += q; comp[k] -= q; if (k === 'sugar') sugar = q; if (k === 'toxin') toxin = q; }
  c.eaten = (c.eaten || 0) + take * f;
  // 味：甘さはお腹が空いているほどおいしく、毒は苦い（どちらも感じ方の遺伝子しだい）
  const B = c.brain, g = c.genes;
  B.pending += g.fHunger * (0.3 + c.drives.hunger) * sugar * 40 / (bmr(c) * 4) - g.fPain * toxin * 200 / c.mass;
  if (item) { item.mass *= 1 - f; if (item.mass < 0.005) removeItem(item); }
}
function eatLeaf(c, pl, leaf, size) {
  const m = Math.min(size, leaf.mass);
  leaf.mass -= m;
  const comp = {};
  for (const k of ['sugar', 'protein', 'fat', 'fiber', 'water', 'toxin']) comp[k] = FOODS.leaf[k] * m;
  comp.toxin += (pl.toxin || 0) * m;
  swallow(c, comp, 'leaf', 1);
  if (leaf.mass < 0.003) removeLeaf(pl, leaf);
}
function biteCreature(c, v, size) {
  // 生きた相手でも死んだ相手でも、噛めば肉を切り取る（相手は傷つく）
  const force = c.genes.teeth * c.genes.muscle * c.scale;
  const harm = force * 0.04 / (1 + v.genes.skin * 2);
  if (!v.dead) hurt(v, harm, c);
  const m = Math.min(size, v.mass * 0.02) * (0.3 + c.genes.teeth);
  if (v.dead) { v.meat = (v.meat === undefined ? v.mass * 0.6 : v.meat) - m; if (v.meat <= 0) v.gone = true; }
  const comp = {};
  for (const k of ['sugar', 'protein', 'fat', 'fiber', 'water', 'toxin']) comp[k] = FOODS.meat[k] * m;
  swallow(c, comp, 'meat', 1);
}
function hurt(v, amt, by) {
  v.ph.dmg += amt;
  v.dmgRate += amt;
  if (by) v.lastHitBy = by.id;
}
function grab(c) {
  for (const f of touchedList(c)) {
    const u = f.getUserData();
    if (!u || !(u.kind === K_FOOD || u.kind === K_STONE || u.kind === K_STICK) || u.item.dead) continue;
    const hb = c.head.body;
    const j = W.pw.createJoint(PL.WeldJoint({}, hb, u.item.body, hb.getWorldPoint(PL.Vec2(c.dir * c.head.shape.r, 0))));
    c.grab = { joint: j, item: u.item };
    return;
  }
}
function release(c) { if (c.grab) { if (!c.grab.item.dead) W.pw.destroyJoint(c.grab.joint); c.grab = null; } }

function speak(c) {
  const a = c.brain.a, g = c.genes, hp = headPos(c);
  const nC = 1 + Math.round(g.voice * 6), nV = 2 + Math.round(g.voice * 3);  // 声帯がよいほど出せる音が多い
  const ci = Math.min(nC - 1, Math.floor((a[13] + 1) / 2 * nC));
  const vi = Math.min(nV - 1, Math.floor((a[12] + 1) / 2 * nV));
  const loud = clamp(a[10], 0, 1) * (0.3 + 0.7 * g.lung) * c.ph.air;
  const syl = KANA[CONS[ci]][vi];
  W.sounds.push({ x: hp.x, y: hp.y, ci, vi, syl, pitch: a[11], loud, src: c.id, t: W.tick });
  c.ph.air -= 0.08;
  c.voiceCool = 0.25;
  c.workAcc += 3;
  c.lastSay = syl; c.sayT = W.tick;
  if (c.said.length > 20) c.said.shift();
  c.said.push({ t: W.tick, syl });
}

function tryMate(c) {
  c.mateCool = 1;
  if (c.scale < 0.95 || c.ph.preg > 0) return;
  for (const o of c.touch.others.keys()) {
    if (o.dead || o.sp !== c.sp || o.sex === c.sex || o.scale < 0.95) continue;
    if (o.brain.a[15] <= 0.3) continue;                // 相手も望んでいるとき
    const f = c.sex === 2 ? c : o, m = c.sex === 2 ? o : c;
    c.brain.pending += c.genes.fMate; o.brain.pending += o.genes.fMate;
    if (f.ph.preg > 0 || f.ph.glu < gluMax(f) * 0.3) return;
    const sp = W.species[c.sp];
    const luck = sp.luckMate > 0;                       // 調整者の「運」
    if (luck || Math.random() < 0.3) {
      if (luck) sp.luckMate--;
      f.ph.preg = 1e-6;
      f.ph.embryo = { genes: mixGenes(f.genes, m.genes, f.genes.mut), dad: m.id, inst: Math.random() < 0.5 ? f.instinct : m.instinct, gen: Math.max(f.gen, m.gen) + 1 };
    }
    return;
  }
}

// ---- 体の中：消化・血糖・肝臓・肺・体温・ケガ・成長・老い ----
function bodyTick(c, dt) {
  const p = c.ph, g = c.genes, s = p.st, M = c.mass;
  const hp = headPos(c);
  const headLiq = liquidAt(hp.x, hp.y);
  const E = W.env;
  // 消費：基礎代謝＋脳＋筋肉＋妊娠
  let cost = bmr(c) * (1 + 0.3 * g.intel) * dt;
  cost += c.workAcc * WORK_COST; c.workAcc = 0;
  if (p.preg > 0) cost += bmr(c) * 0.4 * dt;
  // 消化：胃 → 血へ
  const rate = (k, r) => { const q = Math.min(s[k], s[k] * r * dt + 1e-5); s[k] -= q; return q; };
  // 1kgあたりのエネルギー（糖160・繊維60・たんぱく質80・脂肪360。単位はゲーム内のE）
  p.glu += rate('sugar', 0.4) * 160;
  p.glu += rate('fiber', 0.08) * 60 * g.cellulase;
  const pr = rate('protein', 0.15) * (0.3 + 0.7 * g.protease);
  p.prot += pr * 0.5; p.glu += pr * 0.5 * 80;
  p.fat = Math.min(fatMax(c), p.fat + rate('fat', 0.08) * 360);
  p.hyd = Math.min(1.1, p.hyd + rate('water', 0.5) / (0.06 * M));
  p.tox += rate('toxin', 0.3) / (0.002 * M);
  // 消化できない残りは、ゆっくり外へ
  if (g.cellulase < 0.3) s.fiber *= 1 - 0.03 * dt;
  if (g.protease < 0.3) s.protein *= 1 - 0.03 * dt;
  // 光合成
  if (g.photo > 0) p.glu += g.photo * lightAt(hp.x, hp.y) * bmr(c) * 1.5 * dt;
  p.glu -= cost;
  // 肝臓：余った糖は脂肪に、足りなければ脂肪から出す
  const gm = gluMax(c);
  if (p.glu > gm * 0.8) { const q = (p.glu - gm * 0.8) * 0.5 * dt * 5; p.glu -= q; p.fat = Math.min(fatMax(c), p.fat + q * 0.8); }
  else if (p.glu < gm * 0.5 && p.fat > 0) { const q = Math.min(p.fat, bmr(c) * 4 * dt); p.fat -= q; p.glu += q; }
  p.glu = Math.min(p.glu, gm);
  p.tox = Math.max(0, p.tox - (0.02 + 0.2 * g.liver) * dt);
  // 水分
  p.hyd -= (0.003 + 0.004 * Math.max(0, p.temp - 38)) * dt;
  // 息
  const consume = (0.03 + 0.05 * p.fatigue) / (0.3 + g.lung);
  if (!headLiq) {
    if (g.lung > 0) { p.o2 = Math.min(1, p.o2 + 0.6 * dt); p.air = Math.min(1, p.air + 0.4 * dt); }
    else p.o2 -= (g.gill > 0 ? 0.15 : 0.03) * dt;                         // えらだけでは陸で息ができない
  } else {
    p.o2 += (g.gill * 0.5 - consume) * dt;
    p.air = Math.max(0, p.air - 0.05 * dt);
  }
  p.o2 = clamp(p.o2, 0, 1);
  // 体温：作った熱と、まわりに逃げる熱
  const tEnv = headLiq === C_LAVA ? 400 : headLiq === C_WATER ? Math.min(E.temp, 18) : E.temp;
  const loss = (headLiq ? 0.06 : 0.02) / (1 + 2 * p.fat / (M * 10 + 1e-6));
  if (g.warm >= 0.5) {
    let heat = 0.34 * Math.sqrt(cost / (bmr(c) * dt + 1e-6));
    // 暑いと汗・あえぎで冷やす（水を使う）、寒いと震えて温める（糖を使う）
    if (p.temp > 37.5) { const cool = 0.15 * (p.temp - 37.5); heat -= cool; p.hyd -= cool * 0.01 * dt; }
    else if (p.temp < 36.5) { const sh = 0.1 * (36.5 - p.temp); heat += sh; p.glu -= sh * bmr(c) * dt; }
    p.temp += (heat - loss * (p.temp - tEnv)) * dt;
  } else p.temp += (tEnv - p.temp) * 0.2 * dt;          // 変温：まわりの温度になる
  for (const pt of c.parts) if (liquidAt(pt.body.getPosition().x, pt.body.getPosition().y) === C_LAVA) { hurt(c, 0.3 * dt); p.temp += 3 * dt; }
  // 疲れ
  p.fatigue = clamp(p.fatigue + (cost / (bmr(c) * dt + 1e-6) - 2.5) * 0.05 * dt, 0, 1);
  // 傷み：飢え・渇き・息苦しさ・毒・体温
  if (p.glu <= 0) { p.glu = 0; p.brain -= 0.03 * dt; }
  if (p.hyd < 0.2) hurt(c, 0.02 * dt);
  if (p.o2 < 0.15) { p.brain -= 0.08 * dt; p.heart -= 0.03 * dt; }
  if (p.tox > 0.3) hurt(c, (p.tox - 0.3) * 0.05 * dt);
  const dev = g.warm >= 0.5 ? Math.abs(p.temp - 37) : Math.max(2 - p.temp, p.temp - 35, 0) + 5;
  if (dev > 5) hurt(c, (dev - 5) * 0.01 * dt);
  if (dev > 8) p.brain -= (dev - 8) * 0.02 * dt;
  // 痛み：いま傷ついている速さ＋残っている傷
  p.pain = clamp(c.dmgRate * 15 + p.dmg * 0.6, 0, 1);
  c.dmgRate *= Math.pow(0.3, dt);
  // 治る（たんぱく質と糖を使う）
  if (p.glu > gm * 0.3 && p.dmg > 0) { const h = Math.min(p.dmg, (0.004 + p.prot * 0.5) * dt); p.dmg -= h; p.prot = Math.max(0, p.prot - h * 0.1); p.glu -= h * bmr(c) * 3; }
  if (p.glu > gm * 0.3) { p.brain = Math.min(1, p.brain + 0.002 * dt); p.heart = Math.min(1, p.heart + 0.002 * dt); }
  // 老い：寿命に近づくと心臓が弱る
  const life = g.life;
  if (c.age > life * 0.75) p.heart -= 0.4 / life * dt * (1 + (c.age - life * 0.75) / life * 4);
  // 成長：子どもは余った栄養で大きくなる
  if (c.scale < 1 && p.glu > gm * 0.4) {
    c.growAcc = (c.growAcc || 0) + 0.006 * dt;
    if (c.growAcc > 0.15) { c.scale = Math.min(1, c.scale + c.growAcc); c.growAcc = 0; const pos = c.torso.body.getPosition(); buildBody(c, pos.x, pos.y - c.genes.leg * c.scale); }
  }
  // 妊娠
  if (p.preg > 0) {
    p.preg += dt;
    if (p.preg >= g.gestation) birth(c);
  }
  // 死
  if (p.brain <= 0) die(c, p.o2 < 0.15 ? '窒息' : p.glu <= 0 ? '飢え' : '脳の損傷');
  else if (p.heart <= 0) die(c, c.age > life * 0.75 ? '老衰' : '心臓の停止');
  else if (p.dmg >= 1) die(c, c.lastHitBy ? 'ケガ（噛まれた）' : p.hyd < 0.2 ? '脱水' : 'ケガ');
}

function birth(m) {
  const e = m.ph.embryo, sp = W.species[m.sp];
  m.ph.preg = 0; m.ph.embryo = null;
  if (!e) return;
  const n = m.genes.litter;
  for (let i = 0; i < n; i++) {
    if (m.ph.glu < gluMax(m) * 0.15) break;           // 栄養が足りないと産めない
    const pos = m.torso.body.getPosition();
    const B = sp.mutBias;                               // 調整者の「突然変異の向き」
    if (B && B.n > 0) { const G = GENE[B.gene]; e.genes[B.gene] = clamp(e.genes[B.gene] + B.dir * 0.08 * (G.max - G.min), G.min, G.max); B.n--; }
    const ch = makeCreature(sp, pos.x - m.dir * 0.3 * (i + 1), pos.y + 0.3, { genes: i ? mixGenes(e.genes, null, 0.02) : e.genes, scale: 0.4, gen: e.gen, momId: m.id, instinct: mutateInstinct(e.inst, m.genes.mut) });
    m.ph.glu -= gluMax(ch) * 0.6;
    m.kids++;
    W.log.push({ t: W.tick, type: 'birth', text: sp.name + ' #' + ch.id + ' が生まれた' });
  }
}
// 本能（遺伝する脳の初期状態）もわずかに変異する
function mutateInstinct(src, mut) {
  const p = Float32Array.from(src);
  const s = mut * 0.03;
  if (s > 0) for (let i = 0; i < p.length; i++) if (Math.random() < 0.05) p[i] += gauss() * s;
  return p;
}

function die(c, cause) {
  if (c.dead) return;
  c.dead = true; c.cause = cause; c.deathT = W.tick;
  release(c);
  for (const j of c.joints) if (j) { j.setMaxMotorTorque(0.05); j.setMotorSpeed(0); }
  c.meat = c.mass * 0.6;
  W.log.push({ t: W.tick, type: 'death', id: c.id, text: W.species[c.sp].name + ' #' + c.id + ' が死んだ（' + cause + '）' });
}
function removeCreature(c) {
  destroyBody(c);
  c.gone = true;
}

// ---- 毎刻：水の中の力（浮力と、体の向きで違う抵抗＝泳ぐ力になる） ----
function fluidForces(c) {
  for (const pt of c.parts) {
    const b = pt.body, pos = b.getPosition(), k = liquidAt(pos.x, pos.y);
    if (!k) continue;
    const L = CELLS[k], m = b.getMass();
    b.applyForceToCenter(PL.Vec2(0, L.density * DEPTH * pt.area * -GRAVITY), true);
    const v = b.getLinearVelocity(), ang = b.getAngle();
    const tx = Math.cos(ang), ty = Math.sin(ang);
    const vt = v.x * tx + v.y * ty, vn = -v.x * ty + v.y * tx;
    const kn = L.drag * 2.5, kt = L.drag * 0.25;
    b.applyForceToCenter(PL.Vec2((-vt * kt * tx + vn * kn * ty) * m, (-vt * kt * ty - vn * kn * tx) * m), true);
    b.setAngularVelocity(b.getAngularVelocity() * 0.97);
  }
}
// 筋肉の仕事を測る（エネルギーと疲れに使う）
function muscleWork(c) {
  let w = 0;
  for (const j of c.joints) if (j) w += Math.abs(j.getMotorTorque(PHYS_HZ) * j.getJointSpeed()) * DT;
  c.workAcc += w;
}
