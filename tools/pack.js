'use strict';
// 事前訓練の結果（out_*.json）を、ゲームが読む js/instincts.js にまとめる
// 使い方: node tools/pack.js <quad.json> <biped.json> <swim.json>
const fs = require('fs'), path = require('path');
const out = {};
for (const f of process.argv.slice(2)) {
  if (!fs.existsSync(f)) continue;
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  out[j.body] = j.w;
  console.log(j.body, '更新', j.updates);
}
const txt = "'use strict';\n// 最初の世代の本能（tools/train.js の事前訓練で作った脳の重み）。体の形ごと。\nconst INSTINCTS = " + JSON.stringify(out, null, 0).replace(/","/g, '",\n  "') + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'js', 'instincts.js'), txt);
console.log('js/instincts.js', (txt.length / 1024).toFixed(0) + 'KB');
