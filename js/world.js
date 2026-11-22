'use strict';
// ===== 地形の生成と編集（DOMに依存しない） =====

function hash2(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(x, y, seed) {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let o = 0; o < 5; o++) { s += vnoise(x * f, y * f, seed + o * 17) * amp; n += amp; amp *= 0.5; f *= 2; }
  return s / n;
}

// 島型の地形を作る
function genTerrain(seed) {
  const t = S.terrain, sh = S.shade;
  for (let y = 0; y < WORLD_H; y++) {
    for (let x = 0; x < WORLD_W; x++) {
      const nx = x / WORLD_W - 0.5, ny = y / WORLD_H - 0.5;
      const d = Math.sqrt(nx * nx + ny * ny) * 2; // 中心0〜角1.4
      const h = fbm(x / 36, y / 36, seed) + 0.32 - d * 0.55;
      const i = y * WORLD_W + x;
      let k;
      if (h < 0.36) k = T_WATER;
      else if (h < 0.40) k = T_SAND;
      else if (h < 0.66) k = T_GRASS;
      else if (h < 0.74) k = T_MOUNT;
      else k = T_LAVA;
      t[i] = k;
      sh[i] = (vnoise(x / 3, y / 3, seed + 99) * 255) | 0;
    }
  }
  S.terrainVer++;
}

function tileAt(x, y) {
  const tx = x | 0, ty = y | 0;
  if (tx < 0 || ty < 0 || tx >= WORLD_W || ty >= WORLD_H) return T_MOUNT;
  return S.terrain[ty * WORLD_W + tx];
}

// 円形ブラシで地形を塗る
function paintTerrain(cx, cy, r, k) {
  const r2 = r * r;
  let changed = false;
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    if (y < 0 || y >= WORLD_H) continue;
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (x < 0 || x >= WORLD_W) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r2) continue;
      const i = y * WORLD_W + x;
      if (S.terrain[i] !== k) { S.terrain[i] = k; changed = true; }
    }
  }
  if (changed) S.terrainVer++;
}

function habitatFits(hab, k) {
  const T = TERRAIN[k];
  if (T.block) return false;
  if (hab === 2) return true;
  return hab === 0 ? !!T.land : !!T.water;
}
