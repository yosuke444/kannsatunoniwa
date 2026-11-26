'use strict';
// ===== 画面操作 =====

const SPEEDS = [1, 2, 4];
const U = { tool: 'look', optsOpen: true, speed: 1, paused: false, selSp: 0, brush: 1, count: 1, terr: C_SOIL, itemKind: 'stone', sel: 0, follow: false, tab: 'sp', spKey: '', fav: new Set(), favDead: new Set() };
const $ = (id) => document.getElementById(id);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
function swatch(color) { const e = h('span', { class: 'sw s0' }); e.style.background = color; return e; }
function fmtTime(sec) { sec = Math.floor(sec); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
function toast(msg) { const e = h('div', { class: 'toast' }, msg); $('toasts').append(e); setTimeout(() => e.remove(), 4000); }
function aliveSpecies() { return W.species.filter(s => !s.removed); }
function findC(id) { return id ? W.creatures.find(c => c.id === id && !c.gone) : null; }
function sliderRow(f, val, onInput) {
  const fmt = v => (f.step >= 1 ? String(Math.round(v)) : (f.max - f.min) > 50 ? String(Math.round(v)) : v.toFixed(2)) + (f.unit ? ' ' + f.unit : '');
  const out = h('output', null, fmt(val));
  const inp = h('input', { type: 'range', min: f.min, max: f.max, step: f.step || (f.max - f.min) / 100, value: val });
  inp.addEventListener('input', () => { const v = +inp.value; out.textContent = fmt(v); onInput(v); });
  return h('label', { class: 'row', title: f.hint || '' }, h('span', null, f.label), inp, out);
}
function chips(list, cur, pick) {
  const box = h('div', { class: 'chips' });
  for (const [v, label, color] of list) box.append(h('button', { class: 'chip' + (v === cur ? ' on' : ''), type: 'button', onclick: () => pick(v) }, color ? swatch(color) : null, label));
  return box;
}

// ---------- 上部 ----------
function initTop() {
  SPEEDS.forEach((v, i) => $('speeds').append(h('button', { type: 'button', title: '速さ ×' + v + '（' + (i + 1) + 'キー）', onclick: () => setSpeed(v) }, '×' + v)));
  $('bPlay').onclick = () => setPaused(!U.paused);
  $('bRew').onclick = rewindStep;
  $('tl').addEventListener('input', () => { setPaused(true); restoreSnap(+$('tl').value); refreshUI(true); });
  $('bPanel').onclick = () => document.body.classList.toggle('panel-open');
  setSpeed(1);
}
function setSpeed(v) { U.speed = v; [...$('speeds').children].forEach((b, i) => b.classList.toggle('on', SPEEDS[i] === v)); setPaused(false); }
function setPaused(p) { U.paused = p; $('bPlay').textContent = p ? '▶' : '⏸'; }
function rewindStep() {
  if (!W.snaps.length) { toast('まだ記録がありません（15秒ごとに記録されます）'); return; }
  let i = W.rewoundTo >= 0 ? W.rewoundTo - 1 : W.snaps.length - 1;
  if (W.rewoundTo < 0 && W.snaps[i].tick >= W.tick) i--;
  if (i < 0) { toast('これ以上は戻れません'); return; }
  setPaused(true); restoreSnap(i); refreshUI(true);
}

// ---------- 道具 ----------
function initTools() {
  for (const b of document.querySelectorAll('.tool')) b.onclick = () => { U.optsOpen = U.tool === b.dataset.tool ? !U.optsOpen : true; setTool(b.dataset.tool); };
}
function setTool(t) {
  U.tool = t; document.body.dataset.tool = t;
  for (const b of document.querySelectorAll('.tool')) b.classList.toggle('on', b.dataset.tool === t);
  document.body.classList.remove('panel-open');
  buildOpts();
}
const ITEM_KINDS = [['stone', '石'], ['stick', '枝'], ['fruit', '木の実'], ['meat', '肉'], ['grass', '草'], ['tree', '木の苗'], ['algae', '藻']];
function buildOpts() {
  const o = $('opts'); o.hidden = !U.optsOpen; o.replaceChildren();
  const t = U.tool;
  if (t === 'look') o.append(h('h3', null, '👁 観察'),
    h('p', { class: 'hint' }, '生き物をクリック（タップ）すると体の中や脳の様子が見られます。ドラッグで移動、ホイール・2本指で拡大縮小。'),
    h('button', { class: 'btn wide', onclick: () => { U.follow = false; fitCamera(); } }, '🗺 全体を見る'),
    h('button', { class: 'btn wide', onclick: newWorld }, '🌍 新しい世界ではじめる'));
  else if (t === 'life') o.append(h('h3', null, '🧬 生命を放つ'),
    h('p', { class: 'hint' }, '放つ種を選んで地図をクリック。放たれた個体は大人ですが、何も経験していません（本能だけを持っています）。'),
    chips(aliveSpecies().map(s => [s.id, s.name, s.color]), U.selSp, v => { U.selSp = v; buildOpts(); }),
    sliderRow({ label: '1回に放つ数', min: 1, max: 6, step: 1 }, U.count, v => { U.count = v; }),
    h('button', { class: 'btn wide primary', onclick: () => openEditor(-1) }, '＋ 新しい生命をつくる'),
    W.species[U.selSp] ? h('button', { class: 'btn wide', onclick: () => openEditor(U.selSp) }, '✎ 「' + W.species[U.selSp].name + '」を編集') : null);
  else if (t === 'land') o.append(h('h3', null, '⛰ 地形を変える'),
    h('p', { class: 'hint' }, '地形を選んで地図をなぞります。「空気」で掘れます。物理の地面もすぐに変わります。'),
    chips(CELLS.map((C, i) => [i, i === 0 ? '空気（掘る）' : C.name, i ? 'rgb(' + C.rgb.join(',') + ')' : '#9cc6ff']), U.terr, v => { U.terr = v; buildOpts(); }),
    sliderRow({ label: 'ブラシの大きさ', min: 0.3, max: 4, step: 0.1, unit: 'm' }, U.brush, v => { U.brush = v; }));
  else if (t === 'item') o.append(h('h3', null, '🪨 物・植物を置く'),
    h('p', { class: 'hint' }, '石や枝は、生き物が口でくわえて運べます。'),
    chips(ITEM_KINDS.map(([k, l]) => [k, l]), U.itemKind, v => { U.itemKind = v; buildOpts(); }));
  else if (t === 'erase') o.append(h('h3', null, '✖ 消す'),
    h('p', { class: 'hint' }, 'なぞった範囲の生き物・物・植物を消します。'),
    sliderRow({ label: 'ブラシの大きさ', min: 0.3, max: 4, step: 0.1, unit: 'm' }, U.brush, v => { U.brush = v; }));
}
function newWorld() {
  if (!confirm('新しい世界を作ります。今の箱庭は消えます。')) return;
  resetWorld((Math.random() * 1e9) | 0, true);
  U.sel = 0; U.follow = false; U.fav.clear();
  fitCamera(); refreshUI(true); buildOpts();
}

// ---------- 地図の操作 ----------
const pointers = new Map();
let drag = null;
function initInput(cv) {
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; drag = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: R.cam.z, w: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) }; U.follow = false; return; }
    const pan = e.button === 1 || e.button === 2 || U.tool === 'look';
    drag = { mode: pan ? 'pan' : 'tool', sx: e.offsetX, sy: e.offsetY, cx: R.cam.x, cy: R.cam.y, moved: false, last: 0, btn: e.button };
    if (!pan) applyTool(e.offsetX, e.offsetY, true);
  });
  cv.addEventListener('pointermove', e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    const w = toWorld(e.offsetX, e.offsetY);
    R.brush = (U.tool === 'land' || U.tool === 'erase') && e.pointerType !== 'touch' ? { x: w.x, y: w.y, r: U.brush } : null;
    if (!drag) return;
    if (drag.mode === 'pinch') {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      R.cam.z = clamp(drag.z0 * Math.hypot(a.x - b.x, a.y - b.y) / drag.d0, 3, 120);
      R.cam.x = drag.w.x - ((a.x + b.x) / 2 - R.w / 2) / R.cam.z; R.cam.y = drag.w.y + ((a.y + b.y) / 2 - R.h / 2) / R.cam.z; clampCam();
    } else if (drag.mode === 'pan') {
      const dx = e.offsetX - drag.sx, dy = e.offsetY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) > 6) { drag.moved = true; U.follow = false; }
      if (drag.moved) { R.cam.x = drag.cx - dx / R.cam.z; R.cam.y = drag.cy + dy / R.cam.z; clampCam(); }
    } else applyTool(e.offsetX, e.offsetY, false);
  });
  const end = e => {
    pointers.delete(e.pointerId);
    if (!drag) return;
    if (drag.mode === 'pan' && !drag.moved && drag.btn === 0 && U.tool === 'look') selectAt(e.offsetX, e.offsetY);
    if (pointers.size === 0) drag = null;
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('pointerleave', () => { R.brush = null; });
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
  addEventListener('keydown', e => {
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    if (!$('editor').hidden) { if (e.key === 'Escape') closeEditor(); return; }
    if (e.key === ' ') { e.preventDefault(); setPaused(!U.paused); }
    else if (e.key === 'ArrowLeft') rewindStep();
    else if (e.key >= '1' && e.key <= '3') setSpeed(SPEEDS[+e.key - 1]);
    else if (e.key === 'Escape') { U.sel = 0; U.follow = false; }
    else if (e.key === 'f' || e.key === 'F') U.follow = !U.follow;
  });
}
function applyTool(px, py, first) {
  const w = toWorld(px, py), now = performance.now();
  if (U.tool === 'land') { paintCells(w.x, w.y, U.brush, U.terr); return; }
  if (U.tool === 'erase') {
    const r2 = U.brush * U.brush;
    for (const c of W.creatures) { const p = c.torso.body.getPosition(); if ((p.x - w.x) ** 2 + (p.y - w.y) ** 2 < r2) { if (!c.dead) die(c, '消された'); removeCreature(c); } }
    for (const it of W.items) { const p = it.body.getPosition(); if ((p.x - w.x) ** 2 + (p.y - w.y) ** 2 < r2) removeItem(it); }
    for (const pl of W.plants) if ((pl.x - w.x) ** 2 + (pl.y - w.y) ** 2 < r2 * 2) killPlant(pl);
    W.creatures = W.creatures.filter(c => !c.gone); W.items = W.items.filter(i => !i.dead); W.plants = W.plants.filter(p => !p.dead);
    return;
  }
  if (!first && now - drag.last < 250) return;
  drag.last = now;
  if (U.tool === 'item') {
    if (PLANTS[U.itemKind]) { if (!makePlant(U.itemKind, w.x, 0.4) && first) toast('そこには根を張れません'); }
    else makeItem(U.itemKind, w.x, w.y, U.itemKind === 'stone' ? 0.6 : U.itemKind === 'stick' ? 0.3 : 0.25);
    return;
  }
  if (U.tool === 'life') {
    const sp = W.species[U.selSp];
    if (!sp) return;
    for (let i = 0; i < U.count; i++) {
      const x = clamp(w.x + (i - (U.count - 1) / 2) * 1.2, 1, WORLD_W - 1);
      const c = makeCreature(sp, x, Math.max(w.y, surfaceY(x) + 0.05), { age: sp.genes.life * 0.25 });
      W.log.push({ t: W.tick, type: 'birth', text: sp.name + ' #' + c.id + ' を放った' });
    }
  }
}
function selectAt(px, py) {
  const w = toWorld(px, py), tol = 16 / R.cam.z;
  let best = null, bd = Infinity;
  for (const c of W.creatures) for (const pt of c.parts) {
    const p = pt.body.getPosition(), d = Math.hypot(p.x - w.x, p.y - w.y);
    if (d < bd && d < tol + 0.3) { bd = d; best = c; }
  }
  U.sel = best ? best.id : 0;
  if (best) setTab('ind'); else U.follow = false;
  refreshUI(true);
}

// ---------- パネル ----------
function initPanel() {
  for (const b of document.querySelectorAll('.tab-b')) b.onclick = () => setTab(b.dataset.tab);
  $('bNewSp').onclick = () => openEditor(-1);
  setTab('sp');
}
function setTab(t) {
  U.tab = t;
  for (const b of document.querySelectorAll('.tab-b')) b.classList.toggle('on', b.dataset.tab === t);
  for (const k of ['sp', 'ind', 'fav', 'co', 'log']) $('tab-' + k).hidden = k !== t;
  refreshUI(true);
}
let lastSlow = 0, indKey = '';
function refreshUI(force) {
  const counts = new Array(W.species.length).fill(0);
  for (const c of W.creatures) if (!c.dead) counts[c.sp]++;
  const tl = $('tl');
  tl.max = Math.max(0, W.snaps.length - 1); tl.value = W.rewoundTo >= 0 ? W.rewoundTo : tl.max;
  $('clock').textContent = fmtTime(W.tick * DT);
  $('clock').classList.toggle('past', W.rewoundTo >= 0);
  const E = W.env;
  $('env').textContent = E.day + '日目 ' + SEASONS[E.season] + ' ' + (E.sun < 0.15 ? '🌙' : E.sun < 0.5 ? '🌅' : '☀') + ' ' + E.temp.toFixed(0) + '℃';
  $('pop').textContent = counts.reduce((a, b) => a + b, 0) + ' 体・植物 ' + W.plants.length;
  const slow = force || performance.now() - lastSlow > 1000;
  if (slow) lastSlow = performance.now();
  if (U.tab === 'sp') { spList(counts, force); if (slow) drawGraph($('graph')); }
  else if (U.tab === 'ind') refreshInd();
  else if (U.tab === 'fav' && slow) favList();
  else if (U.tab === 'co' && slow) coPanel();
  else if (U.tab === 'log' && slow) logList();
}
function spList(counts, force) {
  const list = aliveSpecies(), box = $('spList');
  const key = list.map(s => s.id + s.name + s.color).join('|') + U.selSp;
  if (force || key !== U.spKey) {
    U.spKey = key; box.replaceChildren();
    for (const s of list) {
      const row = h('div', { class: 'sp-row' + (s.id === U.selSp ? ' on' : '') }, swatch(s.color), h('span', { class: 'nm' }, s.name), h('span', { class: 'ct', 'data-sp': s.id }),
        h('button', { class: 'btn', title: '編集', onclick: e => { e.stopPropagation(); openEditor(s.id); } }, '✎'));
      row.onclick = () => { U.selSp = s.id; U.optsOpen = true; setTool('life'); refreshUI(true); };
      box.append(row);
    }
  }
  for (const e of box.querySelectorAll('.ct')) { const n = counts[+e.dataset.sp] || 0; e.textContent = n + ' 体'; e.classList.toggle('zero', !n); }
}

// 個体の詳しい様子
function bar(label, id, cls) { return [h('div', { class: 'bl' }, label, h('span', { id })), h('div', { class: 'bar ' + (cls || '') }, h('i', { id: id + 'b' }))]; }
function setBar(id, v, text) { const e = $(id); if (!e) return; e.textContent = text; $(id + 'b').style.width = clamp(v * 100, 0, 100).toFixed(1) + '%'; }
const DRIVE_NAMES = { hunger: '空腹', thirst: '渇き', breath: '息苦しさ', pain: '痛み', temp: '暑さ寒さ', full: '食べ過ぎ', tired: '疲れ' };
function refreshInd() {
  const box = $('ind'), c = findC(U.sel);
  if (!c) { indKey = ''; box.replaceChildren(h('p', { class: 'empty' }, '「👁 観察」で生き物をクリック（タップ）すると、体の中・感じていること・脳の様子がここに出ます。')); return; }
  const sp = W.species[c.sp], B = c.brain;
  const key = c.id + '/' + U.fav.has(c.id) + '/' + U.follow + '/' + c.dead;
  if (key !== indKey) {
    indKey = key;
    const feel = h('div');
    for (const G of GENES.filter(g => g.group === 'feel')) feel.append(sliderRow(G, c.genes[G.k], v => { c.genes[G.k] = v; }));
    box.replaceChildren(
      h('div', { class: 'ind-head' }, swatch(sp.color), h('div', { class: 'nm' }, (c.name || sp.name + ' #' + c.id), h('small', { id: 'iSub' }))),
      h('div', { class: 'ind-btns' },
        h('button', { class: 'btn star' + (U.fav.has(c.id) ? ' on' : ''), onclick: () => { U.fav.has(c.id) ? U.fav.delete(c.id) : U.fav.add(c.id); indKey = ''; refreshInd(); } }, U.fav.has(c.id) ? '★ お気に入り' : '☆ お気に入り'),
        h('button', { class: 'btn' + (U.follow ? ' on' : ''), onclick: () => { U.follow = !U.follow; indKey = ''; refreshInd(); } }, U.follow ? '🎯 追跡中' : '🎯 追いかける')),
      h('div', { class: 'state', id: 'iState' }),
      h('h4', null, '体の中'),
      ...bar('血糖 ', 'pGlu'), ...bar('脂肪 ', 'pFat'), ...bar('水分 ', 'pHyd'), ...bar('酸素 ', 'pO2'),
      ...bar('体温 ', 'pTemp', 'temp'), ...bar('胃の中 ', 'pSt'), ...bar('ケガ ', 'pDmg', 'hp'), ...bar('脳 ', 'pBrain'), ...bar('心臓 ', 'pHeart'), ...bar('疲れ ', 'pFat2', 'stam'),
      h('h4', null, 'いま感じているつらさ'),
      ...Object.keys(DRIVE_NAMES).flatMap(k => bar(DRIVE_NAMES[k] + ' ', 'd_' + k, 'pain')),
      h('h4', null, '感じ方（この個体だけ変えられます）'),
      h('p', { class: 'hint' }, 'つらさがどれだけ強く「不快」として脳に届くか。変えると、この先の学び方が変わります（子にも遺伝します）。'),
      feel,
      h('h4', null, '脳'),
      h('dl', { class: 'kv', id: 'iBrain' }),
      h('h4', null, '声'),
      h('dl', { class: 'kv' }, h('dt', null, '言った'), h('dd', { id: 'iSaid' }), h('dt', null, '聞いた'), h('dd', { id: 'iHeard' })),
    );
  }
  const p = c.ph, g = c.genes;
  $('iSub').textContent = sp.name + '　' + (c.sex === 1 ? '♂' : '♀') + '　' + c.gen + '世代目　' + fmtTime(c.age) + ' / 寿命およそ' + fmtTime(g.life) + (c.scale < 1 ? '　子ども' : '') + '　子' + c.kids;
  $('iState').textContent = c.dead ? '† 死にました（' + c.cause + '）' : (p.preg > 0 ? '🤰 妊娠中　' : '') + (c.grab ? '口に物をくわえている　' : '') + (c.lastSay && W.tick - c.sayT < 60 ? '🗣「' + c.lastSay + '」' : '');
  setBar('pGlu', p.glu / gluMax(c), (p.glu / gluMax(c) * 100).toFixed(0) + '%');
  setBar('pFat', p.fat / fatMax(c), (p.fat / fatMax(c) * 100).toFixed(0) + '%');
  setBar('pHyd', p.hyd, (p.hyd * 100).toFixed(0) + '%');
  setBar('pO2', p.o2, (p.o2 * 100).toFixed(0) + '%');
  setBar('pTemp', (p.temp - 30) / 14, p.temp.toFixed(1) + '℃');
  setBar('pSt', stomachFill(c), (stomachFill(c) * 100).toFixed(0) + '%');
  setBar('pDmg', p.dmg, (p.dmg * 100).toFixed(0) + '%');
  setBar('pBrain', p.brain, (p.brain * 100).toFixed(0) + '%');
  setBar('pHeart', p.heart, (p.heart * 100).toFixed(0) + '%');
  setBar('pFat2', p.fatigue, (p.fatigue * 100).toFixed(0) + '%');
  for (const k in DRIVE_NAMES) setBar('d_' + k, c.drives[k], (c.drives[k] * 100).toFixed(0) + '%');
  const horizon = (1 / (1 - B.gamma) * THINK_EVERY * DT).toFixed(1);
  $('iBrain').replaceChildren(
    h('dt', null, '知能'), h('dd', null, g.intel.toFixed(2)),
    h('dt', null, '学ぶ速さ'), h('dd', null, B.lr > 0 ? B.lr.toExponential(1) : '学ばない（本能だけ）'),
    h('dt', null, '変われる細胞'), h('dd', null, B.plastic + ' / ' + HID),
    h('dt', null, '先の見越し'), h('dd', null, '約' + horizon + '秒先'),
    h('dt', null, '記憶の持ち'), h('dd', null, (B.keep * 100).toFixed(0) + '%'),
    h('dt', null, '他者の予測'), h('dd', null, B.tom ? 'できる' : 'できない'),
    h('dt', null, '最近の快・不快'), h('dd', null, B.rewAvg.toFixed(3)),
    h('dt', null, '予想とのずれ'), h('dd', null, B.tdAvg.toFixed(3)),
    h('dt', null, '考えた回数'), h('dd', null, String(B.steps)));
  $('iSaid').textContent = c.said.slice(-12).map(s => s.syl).join('') || '（まだ声を出していない）';
  $('iHeard').textContent = c.heard.slice(-12).map(s => s.syl).join('') || '（まだ聞いていない）';
}
function favList() {
  const box = $('favList'); box.replaceChildren();
  if (!U.fav.size) { box.append(h('p', { class: 'empty' }, '個体を選んで「☆ お気に入り」を押すと、ここに並びます。')); return; }
  for (const id of U.fav) {
    const c = W.creatures.find(o => o.id === id);
    const sp = c ? W.species[c.sp] : null;
    box.append(h('div', { class: 'fav-row' + (!c || c.dead ? ' dead' : '') }, swatch(sp ? sp.color : '#666'),
      h('div', { class: 'nm' }, (c && c.name) || (sp ? sp.name : '?') + ' #' + id, h('small', null, !c ? 'もういない' : c.dead ? '† ' + c.cause : '生きている・' + c.gen + '世代目')),
      h('button', { class: 'btn', onclick: () => { U.sel = id; U.follow = !!c && !c.dead; setTab('ind'); } }, '見る'),
      h('button', { class: 'btn', onclick: () => { U.fav.delete(id); favList(); } }, '✕')));
  }
}
function logList() {
  const box = $('logList'); box.replaceChildren();
  for (const l of W.log.slice(-80).reverse()) box.append(h('div', { class: 'log-row' }, h('small', null, fmtTime(l.t * DT)), l.text));
  if (!W.log.length) box.append(h('p', { class: 'empty' }, 'まだ出来事がありません。'));
}

// 調整者
function coPanel() {
  const box = $('co'); box.replaceChildren();
  box.append(h('p', { class: 'hint' }, '調整者は、あなたが決めた目標に向けて、世界をほんの少しだけ傾けます。体や行動を直接決めることはなく、使える力（介入力）にも限りがあります。'),
    h('div', { class: 'bl' }, '介入力 ', h('span', null, CO.power.toFixed(1) + ' / ' + CO.maxPower)), h('div', { class: 'bar' }, h('i', { style: 'width:' + (CO.power / CO.maxPower * 100) + '%' })),
    sliderRow({ label: '介入の強さ', min: 0, max: 3, step: 0.5, hint: '介入力のたまる速さ。0で調整者は何もしません' }, CO.strength, v => { CO.strength = v; }),
    h('h4', null, '目標'));
  for (const g of CO.goals) box.append(h('div', { class: 'goal' }, h('label', null, h('input', { type: 'checkbox', checked: g.on, onchange: e => { g.on = e.target.checked; } }), ' ' + goalText(g)),
    h('button', { class: 'btn', onclick: () => { CO.goals = CO.goals.filter(x => x !== g); coPanel(); } }, '✕')));
  // 目標を足す
  const f = { type: 'keep', sp: 0, gene: 'intel', dir: 1, n: 5 };
  const sel = (opts, cur, on) => { const s = h('select', { class: 'sel', onchange: e => on(e.target.value) }); for (const [v, l] of opts) s.append(h('option', { value: v, selected: String(v) === String(cur) }, l)); return s; };
  const form = h('div', { class: 'goal-form' },
    sel(Object.entries(GOAL_TYPES).map(([k, v]) => [k, v.label]), f.type, v => { f.type = v; }),
    sel(aliveSpecies().map(s => [s.id, s.name]), f.sp, v => { f.sp = +v; }),
    sel(GENES.map(G => [G.k, G.label]), f.gene, v => { f.gene = v; }),
    sel([[1, '上げる'], [-1, '下げる']], 1, v => { f.dir = +v; }),
    h('input', { class: 'sel', type: 'number', value: 5, min: 1, max: 999, oninput: e => { f.n = +e.target.value; } }),
    h('button', { class: 'btn primary', onclick: () => { CO.goals.push(Object.assign({ id: CO.nextGoal++, on: true }, f)); coPanel(); } }, '＋ 目標を足す'));
  box.append(h('p', { class: 'hint' }, '目標の種類・対象の種・遺伝子・向き・数を選んで足します（使わない欄は無視されます）。'), form, h('h4', null, '調整者がしたこと'));
  for (const l of CO.log.slice(-60).reverse()) box.append(h('div', { class: 'log-row' }, h('small', null, fmtTime(l.t * DT) + '　' + l.goal), h('div', null, l.lever + '：' + l.target), h('small', null, l.detail)));
  if (!CO.log.length) box.append(h('p', { class: 'empty' }, 'まだ何もしていません。'));
}

// ---------- 生命の設計 ----------
let E = null;
function openEditor(id) {
  const base = id >= 0 ? W.species[id] : { name: '新しい生命', color: '#c084fc', genes: Object.assign({}, CREATURE_TPL[0].genes) };
  E = { id, name: base.name, color: base.color, genes: Object.assign({}, base.genes) };
  $('edTitle').textContent = id >= 0 ? '「' + base.name + '」を編集' : '新しい生命をつくる';
  $('edDel').hidden = id < 0;
  buildEditor(); $('editor').hidden = false;
}
function closeEditor() { $('editor').hidden = true; E = null; }
function buildEditor() {
  const body = $('edBody'); body.replaceChildren();
  body.append(h('h3', null, 'ひな形から始める'), h('p', { class: 'ed-hint' }, '体・臓器・感じ方がまとめて入れ替わります。行動は決められません。生き物が自分で学びます。'),
    chips(CREATURE_TPL.map((t, i) => [i, t.name, t.color]), -1, i => { const t = CREATURE_TPL[i]; E.genes = Object.assign({}, t.genes); if (E.id < 0) { E.name = t.name + 'の仲間'; E.color = t.color; } buildEditor(); }));
  const nm = h('input', { type: 'text', value: E.name, maxlength: 16 }); nm.oninput = () => { E.name = nm.value; };
  const col = h('input', { type: 'color', value: E.color }); col.oninput = () => { E.color = col.value; };
  body.append(h('h3', null, '名前と色'), h('div', { class: 'ed-line' }, nm, col));
  for (const grp in GENE_GROUPS) {
    body.append(h('h3', null, GENE_GROUPS[grp]));
    for (const G of GENES.filter(g => g.group === grp)) {
      body.append(sliderRow(G, E.genes[G.k], v => { E.genes[G.k] = v; }));
      if (G.hint) body.append(h('p', { class: 'ed-hint' }, G.hint));
    }
  }
  body.append(h('p', { class: 'ed-hint' }, '最初の世代の脳（本能）は、脚の数に合わせた事前訓練の重みから始まります。'));
}
function saveEditor() {
  const body = E.genes.legs === 2 ? 'quad' : E.genes.legs === 1 ? 'biped' : 'swim';
  if (E.id >= 0) { const s = W.species[E.id]; s.name = E.name || '名無し'; s.color = E.color; s.rgb = hexRgb(E.color); s.genes = Object.assign({}, E.genes); if (s.body !== body) { s.body = body; s.instinct = instinctFor(body); } }
  else { const s = addSpecies({ name: E.name || '名無し', color: E.color, genes: E.genes, tpl: 'custom', body }); U.selSp = s.id; }
  closeEditor(); U.optsOpen = true; setTool('life'); refreshUI(true);
}
function initEditor() {
  $('edOk').onclick = saveEditor; $('edCancel').onclick = closeEditor; $('edX').onclick = closeEditor;
  $('edDel').onclick = () => {
    const s = W.species[E.id];
    if (!confirm('「' + s.name + '」を消します。この種の生き物はすべて消えます。')) return;
    s.removed = true;
    for (const c of W.creatures) if (c.sp === s.id) { if (!c.dead) die(c, '消された'); removeCreature(c); }
    W.creatures = W.creatures.filter(c => !c.gone);
    closeEditor(); const a = aliveSpecies(); U.selSp = a.length ? a[0].id : 0; buildOpts(); refreshUI(true);
  };
}
