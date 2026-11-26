'use strict';
// ===== 描画（横から見た世界） =====

const R = {
  cv: null, ctx: null, w: 0, h: 0, dpr: 1,
  cam: { x: WORLD_W / 2, y: 18, z: 12 },
  solid: null, liquid: null, marksCv: null, tv: -1, mv: -1,
  brush: null,
};

function initRender(cv) {
  R.cv = cv; R.ctx = cv.getContext('2d');
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  R.solid = mk(GW, GH); R.liquid = mk(GW, GH); R.marksCv = mk(MW, MH);
  resize();
  addEventListener('resize', resize);
}
function resize() {
  R.dpr = Math.min(devicePixelRatio || 1, 2);
  R.w = R.cv.clientWidth; R.h = R.cv.clientHeight;
  R.cv.width = Math.round(R.w * R.dpr); R.cv.height = Math.round(R.h * R.dpr);
}
const sx = (x) => (x - R.cam.x) * R.cam.z + R.w / 2;
const sy = (y) => R.h / 2 - (y - R.cam.y) * R.cam.z;
function toWorld(px, py) { return { x: (px - R.w / 2) / R.cam.z + R.cam.x, y: (R.h / 2 - py) / R.cam.z + R.cam.y }; }
function zoomAt(px, py, f) {
  const a = toWorld(px, py);
  R.cam.z = clamp(R.cam.z * f, 3, 120);
  const b = toWorld(px, py);
  R.cam.x += a.x - b.x; R.cam.y += a.y - b.y;
  clampCam();
}
function clampCam() { R.cam.x = clamp(R.cam.x, 0, WORLD_W); R.cam.y = clamp(R.cam.y, 0, WORLD_H); }
function fitCamera() { R.cam.z = Math.max(3, R.w / WORLD_W); R.cam.x = WORLD_W / 2; R.cam.y = Math.min(WORLD_H / 2, R.h / 2 / R.cam.z + 2); clampCam(); }

function updateTerrain() {
  const s = R.solid.getContext('2d'), l = R.liquid.getContext('2d');
  const si = s.createImageData(GW, GH), li = l.createImageData(GW, GH);
  for (let cy = 0; cy < GH; cy++) for (let cx = 0; cx < GW; cx++) {
    const k = W.cells[cy * GW + cx], j = ((GH - 1 - cy) * GW + cx) * 4, C = CELLS[k];
    const f = 0.88 + W.shade[cy * GW + cx] / 1100;
    if (C.solid) { si.data[j] = C.rgb[0] * f; si.data[j + 1] = C.rgb[1] * f; si.data[j + 2] = C.rgb[2] * f; si.data[j + 3] = 255; }
    else if (C.liquid) { li.data[j] = C.rgb[0]; li.data[j + 1] = C.rgb[1]; li.data[j + 2] = C.rgb[2]; li.data[j + 3] = k === C_LAVA ? 235 : 140; }
  }
  s.putImageData(si, 0, 0); l.putImageData(li, 0, 0);
  R.tv = W.terrVer;
}
function updateMarks() {
  const m = R.marksCv.getContext('2d'), im = m.createImageData(MW, MH);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const v = W.marks[y * MW + x];
    if (!v) continue;
    const j = ((MH - 1 - y) * MW + x) * 4;
    im.data[j] = 20; im.data[j + 1] = 12; im.data[j + 2] = 8; im.data[j + 3] = Math.min(230, v * 1.2);
  }
  m.putImageData(im, 0, 0);
  R.mv = W.marksVer;
}

function drawFixture(ctx, b, f, fill, stroke) {
  const sh = f.getShape(), t = sh.getType();
  ctx.beginPath();
  if (t === 'circle') {
    const p = b.getWorldPoint(sh.m_p);
    ctx.arc(sx(p.x), sy(p.y), Math.max(1, sh.m_radius * R.cam.z), 0, Math.PI * 2);
  } else if (t === 'polygon') {
    const vs = sh.m_vertices;
    for (let i = 0; i < vs.length; i++) { const p = b.getWorldPoint(vs[i]); i ? ctx.lineTo(sx(p.x), sy(p.y)) : ctx.moveTo(sx(p.x), sy(p.y)); }
    ctx.closePath();
  } else return;
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
}

function draw(selId, favs) {
  const ctx = R.ctx, z = R.cam.z;
  if (R.tv !== W.terrVer) updateTerrain();
  if (R.mv !== W.marksVer && W.tick % 10 === 0) updateMarks();
  ctx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
  // 空
  const sun = W.env.sun;
  const top = `rgb(${20 + 90 * sun},${30 + 140 * sun},${60 + 170 * sun})`, bot = `rgb(${40 + 150 * sun},${50 + 160 * sun},${80 + 150 * sun})`;
  const gr = ctx.createLinearGradient(0, 0, 0, R.h); gr.addColorStop(0, top); gr.addColorStop(1, bot);
  ctx.fillStyle = gr; ctx.fillRect(0, 0, R.w, R.h);
  ctx.imageSmoothingEnabled = false;
  const X0 = sx(0), Y0 = sy(WORLD_H), WW = WORLD_W * z, HH = WORLD_H * z;
  ctx.drawImage(R.solid, X0, Y0, WW, HH);
  ctx.drawImage(R.marksCv, X0, Y0, WW, HH);
  const vx0 = toWorld(0, 0).x - 3, vx1 = toWorld(R.w, 0).x + 3;
  ctx.lineWidth = 1;
  // 植物
  for (const pl of W.plants) {
    if (pl.x < vx0 || pl.x > vx1) continue;
    if (pl.trunk) drawFixture(ctx, pl.body, pl.trunk, '#6b4a2b');
    for (const l of pl.leaves) {
      const g = Math.round(120 + 80 * (l.mass / PLANTS[pl.kind].leafMass));
      drawFixture(ctx, pl.body, l.fix, pl.kind === 'algae' ? `rgba(70,${g},120,0.9)` : `rgba(60,${g},50,0.92)`);
    }
  }
  // 物
  for (const it of W.items) {
    const p = it.body.getPosition();
    if (p.x < vx0 || p.x > vx1) continue;
    const col = FOODS[it.kind] ? `rgb(${FOODS[it.kind].color.join(',')})` : it.kind === 'stone' ? '#8c8c94' : '#8a5a2b';
    for (let f = it.body.getFixtureList(); f; f = f.getNext()) drawFixture(ctx, it.body, f, col, z > 15 ? 'rgba(0,0,0,.35)' : null);
  }
  // 生き物
  let sel = null;
  for (const c of W.creatures) {
    if (c.gone || !c.torso) continue;
    const p = c.torso.body.getPosition();
    if (p.x < vx0 || p.x > vx1) continue;
    const sp = W.species[c.sp];
    const col = c.dead ? 'rgba(120,100,90,0.85)' : sp.color;
    for (const pt of c.parts) for (let f = pt.body.getFixtureList(); f; f = f.getNext()) {
      const u = f.getUserData();
      if (u && u.part === 'mouth') { if (z > 18) drawFixture(ctx, pt.body, f, 'rgba(60,20,20,0.5)'); continue; }
      drawFixture(ctx, pt.body, f, col, z > 10 ? 'rgba(0,0,0,0.45)' : null);
    }
    // 目
    if (!c.dead && z > 8) {
      const hb = c.head.body, e = hb.getWorldPoint(PL.Vec2(c.dir * c.head.shape.r * 0.35, c.head.shape.r * 0.3));
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(sx(e.x), sy(e.y), Math.max(1, c.head.shape.r * z * 0.2), 0, Math.PI * 2); ctx.fill();
    }
    if (c.id === selId) sel = c;
    if (favs.has(c.id)) { ctx.strokeStyle = '#ffd43b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), Math.max(10, c.genes.torso * c.scale * z * 0.8), 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; }
  }
  // 水と溶岩（生き物の上に重ねる）
  ctx.drawImage(R.liquid, X0, Y0, WW, HH);
  // 夜
  if (sun < 0.6) { ctx.fillStyle = `rgba(5,10,35,${(0.6 - sun) * 0.8})`; ctx.fillRect(0, 0, R.w, R.h); }
  // 声（仮名で表示。意味は生き物が決める）
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const c of W.creatures) {
    if (c.dead || !c.said.length || W.tick - c.said[c.said.length - 1].t > PHYS_HZ * 1.5) continue;
    const hp = headPos(c);
    if (hp.x < vx0 || hp.x > vx1) continue;
    const txt = c.said.filter(s => W.tick - s.t < PHYS_HZ * 3).map(s => s.syl).slice(-5).join('');
    const X = sx(hp.x), Y = sy(hp.y) - Math.max(14, c.head.shape.r * z) - 10;
    const tw = ctx.measureText(txt).width + 12;
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillRect(X - tw / 2, Y - 14, tw, 20);
    ctx.fillStyle = '#111'; ctx.fillText(txt, X, Y + 1);
  }
  // 選んだ個体：視線
  if (sel && !sel.dead) {
    const hp = headPos(sel), range = 2 + 18 * sel.genes.eye;
    const base = sel.head.body.getAngle() + (sel.dir > 0 ? 0 : Math.PI);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    for (let r = 0; r < N_RAYS; r += N_RAYS - 1) {
      const a = base + (r / (N_RAYS - 1) - 0.5) * Math.PI * 0.75;
      ctx.moveTo(sx(hp.x), sy(hp.y)); ctx.lineTo(sx(hp.x + Math.cos(a) * range), sy(hp.y + Math.sin(a) * range));
    }
    ctx.stroke(); ctx.setLineDash([]);
    const p = sel.torso.body.getPosition();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), Math.max(14, sel.genes.torso * sel.scale * z * 0.9), 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1;
  }
  if (R.brush) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx(R.brush.x), sy(R.brush.y), Math.max(4, R.brush.r * z), 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1;
  }
}

function drawGraph(cv) {
  const ctx = cv.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const H = W.hist, n = H.length;
  if (n < 2) return;
  let max = 4;
  for (const e of H) for (let i = 0; i < W.species.length; i++) max = Math.max(max, e.c[i]);
  ctx.lineWidth = 2;
  for (const s of W.species) {
    if (s.removed) continue;
    ctx.strokeStyle = s.color; ctx.beginPath();
    for (let i = 0; i < n; i++) { const x = i / (Math.max(n, 60) - 1) * w, y = h - 4 - (H[i].c[s.id] || 0) / max * (h - 8); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
  }
}
