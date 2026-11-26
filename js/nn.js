'use strict';
// ===== 脳の神経回路（小さなニューラルネット） =====
// 入力 → 中間層1(64) → 中間層2(64) → 行動の平均(N_OUT) と 価値の見積もり(1)
// 行動は「平均＋ゆらぎ」で選ぶ（ゆらぎ＝試してみる動き）。強化学習で重みが変わる。

const NN = (() => {
  const L1 = N_IN * HID + HID, L2 = HID * HID + HID, LO = HID * N_OUT + N_OUT, LV = HID + 1;
  const SIZE = L1 + L2 + LO + LV;
  const O1 = 0, O2 = L1, OO = L1 + L2, OV = L1 + L2 + LO;

  function init() {
    const p = new Float32Array(SIZE);
    const fill = (off, nIn, nOut, scale) => {
      const s = scale / Math.sqrt(nIn);
      for (let i = 0; i < nIn * nOut; i++) p[off + i] = gauss() * s;
    };
    fill(O1, N_IN, HID, 1); fill(O2, HID, HID, 1); fill(OO, HID, N_OUT, 0.1); fill(OV, HID, 1, 0.1);
    return p;
  }

  // 順に計算する。ws に途中の値を残す（学習で使う）
  function workspace() {
    return { x: new Float32Array(N_IN), h1: new Float32Array(HID), h2: new Float32Array(HID), mu: new Float32Array(N_OUT), v: 0 };
  }
  function forward(p, ws) {
    const { x, h1, h2, mu } = ws;
    for (let j = 0; j < HID; j++) {
      let s = p[O1 + N_IN * HID + j];
      const row = O1 + j * N_IN;
      for (let i = 0; i < N_IN; i++) s += p[row + i] * x[i];
      h1[j] = Math.tanh(s);
    }
    for (let j = 0; j < HID; j++) {
      let s = p[O2 + HID * HID + j];
      const row = O2 + j * HID;
      for (let i = 0; i < HID; i++) s += p[row + i] * h1[i];
      h2[j] = Math.tanh(s);
    }
    for (let j = 0; j < N_OUT; j++) {
      let s = p[OO + HID * N_OUT + j];
      const row = OO + j * HID;
      for (let i = 0; i < HID; i++) s += p[row + i] * h2[i];
      mu[j] = Math.tanh(s);
    }
    let v = p[OV + HID];
    for (let i = 0; i < HID; i++) v += p[OV + i] * h2[i];
    ws.v = v;
    return ws;
  }

  // 逆伝播：gMu（行動平均への勾配）と gV（価値への勾配）から、重みの勾配を g に足す
  // mask があれば、中間層2で「変われる」神経細胞だけを更新する
  const tmp2 = new Float32Array(HID), tmp1 = new Float32Array(HID), dmu = new Float32Array(N_OUT);
  function backward(p, ws, gMu, gV, g, plastic) {
    const { x, h1, h2, mu } = ws;
    tmp2.fill(0);
    for (let j = 0; j < N_OUT; j++) {
      const d = gMu[j] * (1 - mu[j] * mu[j]);
      dmu[j] = d;
      if (d === 0) continue;
      const row = OO + j * HID;
      for (let i = 0; i < HID; i++) { g[row + i] += d * h2[i]; tmp2[i] += d * p[row + i]; }
      g[OO + HID * N_OUT + j] += d;
    }
    for (let i = 0; i < HID; i++) { g[OV + i] += gV * h2[i]; tmp2[i] += gV * p[OV + i]; }
    g[OV + HID] += gV;
    const n2 = plastic === undefined ? HID : plastic;
    tmp1.fill(0);
    for (let j = 0; j < HID; j++) {
      const d = tmp2[j] * (1 - h2[j] * h2[j]);
      if (d === 0) continue;
      const row = O2 + j * HID;
      for (let i = 0; i < HID; i++) tmp1[i] += d * p[row + i];
      if (j >= n2) continue; // 変われない細胞
      for (let i = 0; i < HID; i++) g[row + i] += d * h1[i];
      g[O2 + HID * HID + j] += d;
    }
    if (plastic !== undefined) return; // 生きている間の学習は、知覚（中間層1）を変えない
    for (let j = 0; j < HID; j++) {
      const d = tmp1[j] * (1 - h1[j] * h1[j]);
      if (d === 0) continue;
      const row = O1 + j * N_IN;
      for (let i = 0; i < N_IN; i++) g[row + i] += d * x[i];
      g[O1 + N_IN * HID + j] += d;
    }
  }

  // 重みを文字列にして保存（本能の受け渡し用）
  function toB64(p) {
    const b = new Uint8Array(p.buffer, p.byteOffset, p.byteLength);
    if (typeof Buffer !== 'undefined') return Buffer.from(b).toString('base64');
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(str) {
    let b;
    if (typeof Buffer !== 'undefined') b = new Uint8Array(Buffer.from(str, 'base64'));
    else { const s = atob(str); b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); }
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  }

  return { SIZE, init, workspace, forward, backward, toB64, fromB64 };
})();
