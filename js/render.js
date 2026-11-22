'use strict';
// ===== 描画 =====

const R = {
  cv: null, ctx: null, w: 0, h: 0, dpr: 1,
  cam: { x: WORLD_W / 2, y: WORLD_H / 2, z: 6 },
  terrCv: null, terrCtx: null, terrImg: null, terrVer: -1,
  brush: null,   // { x, y, r } ブラシの表示
};

function initRender(cv) {
  R.cv = cv;
  R.ctx = cv.getContext('2d');
  R.terrCv = document.createElement('canvas');
  R.terrCv.width = WORLD_W; R.terrCv.height = WORLD_H;
  R.terrCtx = R.terrCv.getContext('2d');
  R.terrImg = R.terrCtx.createImageData(WORLD_W, WORLD_H);
  resize();
  addEventListener('resize', resize);
}

function resize() {
  R.dpr = Math.min(devicePixelRatio || 1, 2);
  R.w = R.cv.clientWidth; R.h = R.cv.clientHeight;
  R.cv.width = Math.round(R.w * R.dpr); R.cv.height = Math.round(R.h * R.dpr);
}

function fitCamera() {
  R.cam.x = WORLD_W / 2; R.cam.y = WORLD_H / 2;
  R.cam.z = Math.max(2, Math.min(R.w / WORLD_W, R.h / WORLD_H) * 0.95);
}

function toWorld(sx, sy) {
  const c = R.cam;
  return { x: (sx - R.w / 2) / c.z + c.x, y: (sy - R.h / 2) / c.z + c.y };
}

function zoomAt(sx, sy, f) {
  const before = toWorld(sx, sy);
  R.cam.z = clamp(R.cam.z * f, 1.5, 60);
  const after = toWorld(sx, sy);
  R.cam.x += before.x - after.x; R.cam.y += before.y - after.y;
  clampCam();
}
function clampCam() {
  R.cam.x = clamp(R.cam.x, 0, WORLD_W); R.cam.y = clamp(R.cam.y, 0, WORLD_H);
}

function updateTerrainImage() {
  const d = R.terrImg.data, t = S.terrain, sh = S.shade;
  for (let i = 0, j = 0; i < t.length; i++, j += 4) {
    const c = TERRAIN[t[i]].rgb, f = 0.9 + sh[i] / 1275; // 0.9〜1.1 の陰影
    d[j] = c[0] * f; d[j + 1] = c[1] * f; d[j + 2] = c[2] * f; d[j + 3] = 255;
  }
  R.terrCtx.putImageData(R.terrImg, 0, 0);
  R.terrVer = S.terrainVer;
}

function draw(selId, favSet) {
  const ctx = R.ctx, c = R.cam, z = c.z;
  if (R.terrVer !== S.terrainVer) updateTerrainImage();
  ctx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
  ctx.fillStyle = '#0d1117';
  ctx.fillRect(0, 0, R.w, R.h);
  const ox = R.w / 2 - c.x * z, oy = R.h / 2 - c.y * z;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(R.terrCv, ox, oy, WORLD_W * z, WORLD_H * z);

  // 画面内の範囲
  const x0 = -ox / z - 2, x1 = (R.w - ox) / z + 2, y0 = -oy / z - 2, y1 = (R.h - oy) / z + 2;

  // 死骸
  if (S.bodies.length) {
    ctx.fillStyle = 'rgba(70,52,40,0.75)';
    ctx.beginPath();
    for (const b of S.bodies) {
      if (b.x < x0 || b.x > x1 || b.y < y0 || b.y > y1) continue;
      const r = Math.max(1.2, b.size * 0.4 * z);
      ctx.rect(ox + b.x * z - r, oy + b.y * z - r * 0.6, r * 2, r * 1.2);
    }
    ctx.fill();
  }

  // 種ごとにまとめて描く（描画命令を減らす）
  const nsp = S.species.length;
  const buckets = [];
  for (let i = 0; i < nsp; i++) buckets.push([]);
  let sel = null;
  const favs = [];
  for (const o of S.orgs) {
    if (o.x < x0 || o.x > x1 || o.y < y0 || o.y > y1) continue;
    buckets[o.sp].push(o);
    if (o.id === selId) sel = o;
    if (favSet.has(o.id)) favs.push(o);
  }
  // 動かない生命 → 動く生命 の順に描く（大きい植物の下に動物が隠れないように）
  const order = S.species.map(s => s.id).sort((a, b) => (S.species[a].speed > 0) - (S.species[b].speed > 0));
  const outline = z >= 8;
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  for (const id of order) {
    const list = buckets[id];
    if (!list.length) continue;
    const s = S.species[id];
    ctx.fillStyle = s.color;
    ctx.beginPath();
    for (const o of list) {
      const px = ox + o.x * z, py = oy + o.y * z;
      const r = Math.max(1.6, o.size * 0.5 * z);
      shapePath(ctx, s.shape, px, py, r, o);
    }
    ctx.fill();
    if (outline) ctx.stroke();
  }

  // 夜は暗く
  const dark = (1 - S.env.sun) * 0.5;
  if (dark > 0.01) {
    ctx.fillStyle = 'rgba(8,14,40,' + dark.toFixed(3) + ')';
    ctx.fillRect(0, 0, R.w, R.h);
  }

  // お気に入り
  if (favs.length) {
    ctx.strokeStyle = '#ffd43b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (const o of favs) {
      const px = ox + o.x * z, py = oy + o.y * z, r = Math.max(5, o.size * 0.5 * z + 4);
      ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, Math.PI * 2);
    }
    ctx.stroke();
  }

  // 選択中の個体：視界と狙っている相手
  if (sel) {
    const px = ox + sel.x * z, py = oy + sel.y * z;
    if (sel.g.vision > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(px, py, sel.g.vision * z, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    const g = sel.foe || sel.tgt || sel.mate;
    if (g && !g.dead) {
      ctx.strokeStyle = sel.foe ? '#ffa94d' : sel.tgt ? '#ff6b6b' : '#f783ac';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ox + g.x * z, oy + g.y * z); ctx.stroke();
    }
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    const r = Math.max(7, sel.size * 0.5 * z + 6);
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.stroke();
  }

  // ブラシ
  if (R.brush) {
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ox + R.brush.x * z, oy + R.brush.y * z, Math.max(4, R.brush.r * z), 0, Math.PI * 2);
    ctx.stroke();
  }
}

function shapePath(ctx, shape, x, y, r, o) {
  if (r < 2 || shape === 1) { ctx.rect(x - r, y - r, r * 2, r * 2); return; }
  if (shape === 0) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); return; }
  if (shape === 2) {
    // 進行方向を向いた三角
    const hx = o.g.speed > 0 ? o.hx : 0, hy = o.g.speed > 0 ? o.hy : -1, k = r * 1.2;
    ctx.moveTo(x + hx * k, y + hy * k);
    ctx.lineTo(x - hx * k * 0.7 - hy * k * 0.8, y - hy * k * 0.7 + hx * k * 0.8);
    ctx.lineTo(x - hx * k * 0.7 + hy * k * 0.8, y - hy * k * 0.7 - hx * k * 0.8);
    ctx.closePath();
    return;
  }
  ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.2); ctx.lineTo(x - r, y); ctx.closePath();
}

// 個体数グラフ（縦軸は対数）
function drawGraph(cv) {
  const ctx = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const hist = S.hist, n = hist.length;
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const v of [10, 100, 1000]) {
    const y = h - 4 - Math.log10(1 + v) / Math.log10(1 + MAX_ORG) * (h - 8);
    ctx.moveTo(0, y); ctx.lineTo(w, y);
  }
  ctx.stroke();
  if (n < 2) return;
  const lmax = Math.log10(1 + MAX_ORG);
  ctx.lineWidth = 2;
  for (const s of S.species) {
    if (s.removed) continue;
    ctx.strokeStyle = s.color;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const v = hist[i].c[s.id] || 0;
      const x = i / (Math.max(n, 60) - 1) * w, y = h - 4 - Math.log10(1 + v) / lmax * (h - 8);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
}
