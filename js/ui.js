'use strict';
// ===== 画面操作 =====

const SPEEDS = [1, 2, 4, 8];
const U = {
  tool: 'look', optsOpen: true,
  speed: 1, paused: false,
  selSp: 0,          // 放つ生命
  brush: 3, count: 5,
  terr: T_WATER,
  eraseSp: -1,       // -1 = すべて
  sel: 0,            // 選択中の個体ID
  follow: false,
  tab: 'sp',
  spKey: '',         // 種リストの再構築判定
};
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
function swatch(s) {
  const e = h('span', { class: 'sw s' + s.shape });
  e.style.background = s.color;
  return e;
}
function fmtTime(tick) {
  const t = Math.floor(tick / TPS), m = Math.floor(t / 60), s = t % 60;
  return m + ':' + String(s).padStart(2, '0');
}
function toast(msg) {
  const e = h('div', { class: 'toast' }, msg);
  $('toasts').append(e);
  setTimeout(() => e.remove(), 4000);
}
function aliveSpecies() { return S.species.filter(s => !s.removed); }
function findOrg(id) { return id ? S.orgs.find(o => o.id === id) : null; }

// スライダー1行
function sliderRow(f, val, onInput) {
  const out = h('output', null, fmtVal(f, val));
  const inp = h('input', { type: 'range', min: f.min ?? 0, max: f.max ?? 100, step: f.step ?? 1, value: val });
  inp.addEventListener('input', () => { const v = +inp.value; out.textContent = fmtVal(f, v); onInput(v); });
  return h('label', { class: 'row', title: f.hint || '' }, h('span', null, f.label), inp, out);
}
function fmtVal(f, v) {
  const n = (f.step ?? 1) < 1 ? v.toFixed(1) : String(v);
  return f.unit ? n + ' ' + f.unit : n;
}
function segmented(labels, cur, onPick) {
  const seg = h('div', { class: 'seg' });
  labels.forEach((l, i) => {
    const b = h('button', { class: i === cur ? 'on' : '', type: 'button' }, l);
    b.onclick = () => { for (const x of seg.children) x.classList.remove('on'); b.classList.add('on'); onPick(i); };
    seg.append(b);
  });
  return seg;
}

// ---------- 上部バー ----------
function initTop() {
  const sp = $('speeds');
  SPEEDS.forEach((v, i) => {
    const b = h('button', { type: 'button', title: '速さ ×' + v + '（' + (i + 1) + 'キー）' }, '×' + v);
    b.onclick = () => setSpeed(v);
    sp.append(b);
  });
  $('bPlay').onclick = togglePause;
  $('bRew').onclick = rewindStep;
  $('tl').addEventListener('input', () => { setPaused(true); restoreSnap(+$('tl').value); afterRestore(); });
  $('bPanel').onclick = () => document.body.classList.toggle('panel-open');
  setSpeed(1);
}
function setSpeed(v) {
  U.speed = v;
  [...$('speeds').children].forEach((b, i) => b.classList.toggle('on', SPEEDS[i] === v));
  setPaused(false);
}
function setPaused(p) {
  U.paused = p;
  $('bPlay').textContent = p ? '▶' : '⏸';
}
function togglePause() { setPaused(!U.paused); }
function rewindStep() {
  if (!S.snaps.length) { toast('まだ記録がありません（5秒ごとに記録されます）'); return; }
  let i;
  if (S.rewoundTo >= 0) i = S.rewoundTo - 1;
  else { i = S.snaps.length - 1; if (S.snaps[i].tick >= S.tick) i--; }
  if (i < 0) { toast('これ以上は戻れません'); return; }
  setPaused(true);
  restoreSnap(i);
  afterRestore();
}
function afterRestore() { refreshUI(true); }

// ---------- 道具 ----------
function initTools() {
  for (const b of document.querySelectorAll('.tool')) b.onclick = () => {
    if (U.tool === b.dataset.tool) U.optsOpen = !U.optsOpen; else U.optsOpen = true;
    setTool(b.dataset.tool);
  };
}
function setTool(t) {
  U.tool = t;
  document.body.dataset.tool = t;
  for (const b of document.querySelectorAll('.tool')) b.classList.toggle('on', b.dataset.tool === t);
  document.body.classList.remove('panel-open');
  buildOpts();
}

function buildOpts() {
  const o = $('opts');
  o.hidden = !U.optsOpen;
  o.replaceChildren();
  const t = U.tool;
  if (t === 'look') {
    o.append(
      h('h3', null, '👁 観察'),
      h('p', { class: 'hint' }, '生き物をクリック（タップ）すると詳しく見られます。ドラッグで移動、ホイール・2本指で拡大縮小。'),
      h('button', { class: 'btn wide', onclick: () => { U.follow = false; fitCamera(); } }, '🗺 全体を見る'),
      h('button', { class: 'btn wide', onclick: newWorld }, '🌍 新しい世界ではじめる'),
    );
  } else if (t === 'life') {
    const chips = h('div', { class: 'chips' });
    for (const s of aliveSpecies()) {
      chips.append(h('button', { class: 'chip' + (s.id === U.selSp ? ' on' : ''), type: 'button', onclick: () => { U.selSp = s.id; buildOpts(); refreshSpList(true); } }, swatch(s), s.name));
    }
    o.append(
      h('h3', null, '🌱 生命を放つ'),
      h('p', { class: 'hint' }, '放つ生命を選んで、地図をクリック／なぞってください。住めない場所には置けません。'),
      chips,
      sliderRow({ label: 'ブラシの大きさ', min: 1, max: 12 }, U.brush, v => { U.brush = v; }),
      sliderRow({ label: '1回に放つ数', min: 1, max: 30 }, U.count, v => { U.count = v; }),
      h('button', { class: 'btn wide primary', onclick: () => openEditor(-1) }, '＋ 新しい生命をつくる'),
      U.selSp >= 0 && S.species[U.selSp] && !S.species[U.selSp].removed
        ? h('button', { class: 'btn wide', onclick: () => openEditor(U.selSp) }, '✎ 「' + S.species[U.selSp].name + '」を編集') : null,
    );
  } else if (t === 'land') {
    const chips = h('div', { class: 'chips' });
    TERRAIN.forEach((T, i) => {
      const sw = h('span', { class: 'sw' }); sw.style.background = 'rgb(' + T.rgb.join(',') + ')';
      chips.append(h('button', { class: 'chip' + (i === U.terr ? ' on' : ''), type: 'button', onclick: () => { U.terr = i; buildOpts(); } }, sw, T.name));
    });
    o.append(
      h('h3', null, '⛰ 地形を変える'),
      h('p', { class: 'hint' }, '地形を選んで地図をなぞってください。溶岩と山の上の生命は死に、水と陸が合わない生命は弱っていきます。'),
      chips,
      sliderRow({ label: 'ブラシの大きさ', min: 1, max: 12 }, U.brush, v => { U.brush = v; }),
      h('button', { class: 'btn wide', onclick: () => { if (confirm('地形だけを作り直します。生命はそのまま残ります。')) genTerrain((Math.random() * 1e9) | 0); } }, '🎲 地形を作り直す'),
    );
  } else if (t === 'erase') {
    const chips = h('div', { class: 'chips' });
    chips.append(h('button', { class: 'chip' + (U.eraseSp < 0 ? ' on' : ''), type: 'button', onclick: () => { U.eraseSp = -1; buildOpts(); } }, 'すべて'));
    for (const s of aliveSpecies()) chips.append(h('button', { class: 'chip' + (s.id === U.eraseSp ? ' on' : ''), type: 'button', onclick: () => { U.eraseSp = s.id; buildOpts(); } }, swatch(s), s.name));
    o.append(
      h('h3', null, '✖ 生命を消す'),
      h('p', { class: 'hint' }, '地図をなぞった範囲の生命を消します。消す対象を選べます。'),
      chips,
      sliderRow({ label: 'ブラシの大きさ', min: 1, max: 12 }, U.brush, v => { U.brush = v; }),
    );
  }
}

function newWorld() {
  if (!confirm('新しい世界を作ります。今の箱庭（記録・お気に入りも）は消えます。')) return;
  resetWorld((Math.random() * 1e9) | 0, true);
  U.sel = 0; U.follow = false; U.selSp = 0;
  fitCamera();
  refreshUI(true);
  buildOpts();
}

// ---------- 地図の操作 ----------
const pointers = new Map();
let drag = null;

function initInput(cv) {
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      drag = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: R.cam.z, w: toWorld(mx, my) };
      U.follow = false;
      return;
    }
    if (pointers.size > 2) return;
    const pan = e.button === 1 || e.button === 2 || U.tool === 'look';
    drag = { mode: pan ? 'pan' : 'tool', sx: e.offsetX, sy: e.offsetY, cx: R.cam.x, cy: R.cam.y, moved: false, last: 0, btn: e.button };
    if (!pan) applyTool(e.offsetX, e.offsetY, true);
  });
  cv.addEventListener('pointermove', e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    const w = toWorld(e.offsetX, e.offsetY);
    R.brush = U.tool === 'look' || e.pointerType === 'touch' ? null : { x: w.x, y: w.y, r: U.brush };
    if (!drag) return;
    if (drag.mode === 'pinch') {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      R.cam.z = clamp(drag.z0 * Math.hypot(a.x - b.x, a.y - b.y) / drag.d0, 1.5, 60);
      // 指の中心にある地点が動かないように
      R.cam.x = drag.w.x - (mx - R.w / 2) / R.cam.z;
      R.cam.y = drag.w.y - (my - R.h / 2) / R.cam.z;
      clampCam();
    } else if (drag.mode === 'pan') {
      const dx = e.offsetX - drag.sx, dy = e.offsetY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) > 6) { drag.moved = true; U.follow = false; }
      if (drag.moved) { R.cam.x = drag.cx - dx / R.cam.z; R.cam.y = drag.cy - dy / R.cam.z; clampCam(); }
    } else {
      applyTool(e.offsetX, e.offsetY, false);
    }
  });
  const end = e => {
    pointers.delete(e.pointerId);
    if (!drag) return;
    if (drag.mode === 'pan' && !drag.moved && drag.btn === 0 && U.tool === 'look') selectAt(e.offsetX, e.offsetY);
    if (drag.mode === 'pinch' && pointers.size > 0) { drag = null; return; }
    if (pointers.size === 0) drag = null;
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('pointerleave', () => { R.brush = null; });
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.15 : 1 / 1.15);
  }, { passive: false });

  addEventListener('keydown', e => {
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    if (!$('editor').hidden) { if (e.key === 'Escape') closeEditor(); return; }
    if (e.key === ' ') { e.preventDefault(); togglePause(); }
    else if (e.key === 'ArrowLeft') rewindStep();
    else if (e.key >= '1' && e.key <= '4') setSpeed(SPEEDS[+e.key - 1]);
    else if (e.key === 'Escape') { U.sel = 0; U.follow = false; refreshInd(); }
    else if (e.key === 'f' || e.key === 'F') { if (U.sel) { U.follow = !U.follow; refreshInd(); } }
  });
}

function applyTool(sx, sy, first) {
  const now = performance.now();
  const w = toWorld(sx, sy), r = U.brush;
  if (U.tool === 'land') { paintTerrain(w.x, w.y, r, U.terr); return; }
  if (U.tool === 'erase') {
    let n = 0;
    for (const o of S.orgs) {
      if (U.eraseSp >= 0 && o.sp !== U.eraseSp) continue;
      const dx = o.x - w.x, dy = o.y - w.y;
      if (dx * dx + dy * dy <= r * r) { kill(o, '消された'); n++; }
    }
    if (n) S.orgs = S.orgs.filter(o => !o.dead);
    if (U.eraseSp < 0) S.bodies = S.bodies.filter(b => (b.x - w.x) ** 2 + (b.y - w.y) ** 2 > r * r);
    return;
  }
  if (U.tool === 'life') {
    if (!first && now - drag.last < 120) return;
    drag.last = now;
    const s = S.species[U.selSp];
    if (!s || s.removed) { toast('先に放つ生命を選んでください'); return; }
    let placed = 0;
    for (let i = 0; i < U.count * 6 && placed < U.count; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
      if (spawnAt(s.id, w.x + Math.cos(a) * d, w.y + Math.sin(a) * d)) placed++;
    }
    if (!placed && first) toast('「' + s.name + '」はそこに住めません（生息地：' + HABITATS[s.habitat] + '）');
    if (S.orgs.length >= MAX_ORG) toast('個体数が上限（' + MAX_ORG + '）に達しています');
  }
}

function selectAt(sx, sy) {
  const w = toWorld(sx, sy), tol = 14 / R.cam.z;
  let best = null, bs = Infinity;
  for (const o of S.orgs) {
    const d = Math.hypot(o.x - w.x, o.y - w.y) - o.size * 0.5;
    if (d > tol) continue;
    const score = d - (o.g.speed > 0 ? 0.6 : 0); // 重なっていたら動く方を優先
    if (score < bs) { bs = score; best = o; }
  }
  U.sel = best ? best.id : 0;
  if (!best) U.follow = false;
  if (best) setTab('ind');
  refreshInd();
}

// ---------- 右パネル ----------
function initPanel() {
  for (const b of document.querySelectorAll('.tab-b')) b.onclick = () => setTab(b.dataset.tab);
  $('bNewSp').onclick = () => openEditor(-1);
  setTab('sp');
}
function setTab(t) {
  U.tab = t;
  for (const b of document.querySelectorAll('.tab-b')) b.classList.toggle('on', b.dataset.tab === t);
  for (const k of ['sp', 'fav', 'ind']) $('tab-' + k).hidden = k !== t;
  refreshUI(true);
}

let counts = [];
function countSpecies() {
  counts = new Array(S.species.length).fill(0);
  for (const o of S.orgs) counts[o.sp]++;
}

function refreshSpList(force) {
  const list = aliveSpecies();
  const key = list.map(s => s.id + s.name + s.color + s.shape).join('|') + '/' + U.selSp;
  const box = $('spList');
  if (force || key !== U.spKey) {
    U.spKey = key;
    box.replaceChildren();
    for (const s of list) {
      const row = h('div', { class: 'sp-row' + (s.id === U.selSp ? ' on' : ''), title: 'クリックで「放つ生命」に選ぶ' },
        swatch(s), h('span', { class: 'nm' }, s.name), h('span', { class: 'ct', 'data-sp': s.id }, ''),
        h('button', { class: 'btn', title: '編集', onclick: (e) => { e.stopPropagation(); openEditor(s.id); } }, '✎'));
      row.onclick = () => { U.selSp = s.id; U.optsOpen = true; setTool('life'); refreshSpList(true); };
      box.append(row);
    }
    if (!list.length) box.append(h('p', { class: 'empty' }, 'まだ生命がいません。「新しい生命をつくる」から始めましょう。'));
  }
  for (const e of box.querySelectorAll('.ct')) {
    const n = counts[+e.dataset.sp] || 0;
    e.textContent = n + ' 体';
    e.classList.toggle('zero', n === 0);
  }
}

function toggleFav(o) {
  if (S.fav.has(o.id)) { S.fav.delete(o.id); S.favInfo.delete(o.id); }
  else { S.fav.add(o.id); S.favInfo.set(o.id, { name: '', sp: o.sp, gen: o.gen, dead: false, cause: '' }); }
  refreshInd(); refreshFav();
}

function refreshFav() {
  const box = $('favList');
  box.replaceChildren();
  if (!S.fav.size) { box.append(h('p', { class: 'empty' }, '個体を選んで「☆ お気に入り」を押すと、ここに並びます。死んでも記録は残ります。')); return; }
  for (const id of S.fav) {
    const f = S.favInfo.get(id), s = S.species[f.sp], o = f.dead ? null : findOrg(id);
    const name = f.name || s.name + ' #' + id;
    const st = f.dead ? '† ' + (f.cause || '死亡') : o ? '生存中・' + o.gen + '世代' : '';
    box.append(h('div', { class: 'fav-row' + (f.dead ? ' dead' : '') },
      swatch(s), h('div', { class: 'nm' }, name, h('small', null, s.name + '　' + st)),
      h('button', { class: 'btn', onclick: () => { U.sel = id; U.follow = !f.dead; setTab('ind'); } }, f.dead ? '見る' : '追う'),
      h('button', { class: 'btn', title: 'お気に入りから外す', onclick: () => { S.fav.delete(id); S.favInfo.delete(id); refreshFav(); } }, '✕')));
  }
}

function orgState(o, s) {
  if (o.g.speed === 0) {
    if (o.tgt) return o.tgt.body ? '🍄 死骸を分解している' : '🍽 触れたものを食べている';
    if (o.g.photo > 0) return S.env.light > 0.05 ? '☀ 光を浴びて育っている' : '🌙 夜はじっと耐えている';
    return '… じっとしている';
  }
  if (o.foe) return o.foe.sp === o.sp ? '⚔ 恋敵と争っている' : '⚔ ' + S.species[o.foe.sp].name + ' と戦っている';
  if (o.fleeing) return o.pain > painThr(o) ? '😣 痛くて逃げている' : '💨 天敵から逃げている';
  if (o.tgt) return o.tgt.body ? '🍖 ' + S.species[o.tgt.sp].name + ' の死骸を食べている' : '🍽 ' + S.species[o.tgt.sp].name + ' を狙っている';
  if (o.mate) return '💕 相手に近づいている';
  if (o.hunting) return '🔍 食べ物を探している';
  if (o.seeking) return '🔍 相手を探している';
  if (!habitatFits(s.habitat, tileAt(o.x, o.y))) return '⚠ 住めない場所にいる';
  if (o.resting) return '💤 休んでいる';
  if (o.mom && !o.mom.dead) return '🐾 親についていく';
  return '🚶 ぶらぶらしている';
}

function bar(label, id, cls) {
  return [h('div', null, label + ' ', h('span', { id: id })), h('div', { class: 'bar ' + (cls || '') }, h('i', { id: id + 'b' }))];
}
function setBar(id, v, max, text) {
  $(id).textContent = text;
  $(id + 'b').style.width = clamp(v / max * 100, 0, 100).toFixed(1) + '%';
}

let indKey = '';
function refreshInd() {
  const box = $('ind');
  const o = findOrg(U.sel);
  const f = S.favInfo.get(U.sel);
  if (!o) {
    indKey = '';
    box.replaceChildren();
    if (U.sel && f) {
      const s = S.species[f.sp];
      box.append(h('div', { class: 'ind-head' }, swatch(s), h('div', { class: 'nm' }, f.name || s.name + ' #' + U.sel, h('small', null, s.name))),
        h('div', { class: 'state' }, '† この個体は死にました（' + (f.cause || '不明') + '）'),
        h('p', { class: 'hint' }, '巻き戻すと、生きていた頃に戻れます。'));
    } else {
      box.append(h('p', { class: 'empty' }, '「👁 観察」で地図上の生き物をクリック（タップ）すると、ここに詳しく表示されます。'));
    }
    return;
  }
  const s = S.species[o.sp];
  // 個体が変わったときだけ組み立て直す
  const key = o.id + '/' + S.fav.has(o.id) + '/' + U.follow;
  if (key !== indKey) {
    indKey = key;
    const fav = S.fav.has(o.id);
    const nameInp = h('input', { class: 'name', type: 'text', placeholder: '名前をつける（お気に入りに入ります）', value: (f && f.name) || '' });
    nameInp.addEventListener('change', () => {
      if (!S.fav.has(o.id)) toggleFav(o);
      S.favInfo.get(o.id).name = nameInp.value.trim();
      refreshFav(); indKey = ''; refreshInd();
    });
    const genes = h('dl', { class: 'kv' });
    for (const G of GENES) genes.append(h('dt', null, G.label), h('dd', { id: 'iGene' + G.k }));
    box.replaceChildren(
      h('div', { class: 'ind-head' }, swatch(s), h('div', { class: 'nm', id: 'iName' }, orgName(o), h('small', { id: 'iSub' }))),
      h('div', { class: 'ind-btns' },
        h('button', { class: 'btn star' + (fav ? ' on' : ''), onclick: () => toggleFav(o) }, fav ? '★ お気に入り' : '☆ お気に入り'),
        h('button', { class: 'btn' + (U.follow ? ' on' : ''), title: 'Fキー', onclick: () => { U.follow = !U.follow; refreshInd(); } }, U.follow ? '🎯 追跡中' : '🎯 追いかける')),
      nameInp,
      h('div', { class: 'state', id: 'iState' }),
      h('div', { class: 'badges', id: 'iBadges' }),
      ...bar('体力', 'iH', 'hp'),
      ...bar('エネルギー', 'iE'),
      ...(o.g.speed > 0 ? bar('スタミナ', 'iS', 'stam') : []),
      ...bar('痛み', 'iP', 'pain'),
      ...bar('年齢', 'iA', 'age'),
      h('dl', { class: 'kv' },
        h('dt', null, '世代'), h('dd', { id: 'iG' }),
        h('dt', null, '子の数'), h('dd', { id: 'iK' }),
        h('dt', null, '苦手'), h('dd', { id: 'iM' }),
        h('dt', null, '生息地'), h('dd', null, HABITATS[s.habitat]),
        h('dt', null, '活動'), h('dd', null, ACTIVES[s.active])),
      h('h4', null, '遺伝した能力'),
      genes,
      h('p', { class: 'hint' }, '能力は両親から受け継ぎ、突然変異で個体ごとに少しずつ違います。サイズは大人になったときの大きさです。'),
    );
  }
  $('iState').textContent = orgState(o, s);
  $('iSub').textContent = s.name + '　' + (SEX_MARK[o.sex] ? SEX_MARK[o.sex] + ' ' : '') + 'ID ' + o.id;
  const bd = [];
  if (o.age < o.maxAge * 0.2) bd.push('🐣 子ども');
  else if (o.vigor < 1) bd.push('👴 老い');
  if (o.preg > 0) bd.push('🤰 妊娠中（あと' + Math.ceil(o.preg / TPS) + '秒）');
  if (o.tired) bd.push('😮‍💨 バテている');
  if (o.poison > 0.01) bd.push('☠ 毒');
  if (o.ill > 0) bd.push('🤒 病気');
  if (o.immune > 0) bd.push('🛡 免疫あり');
  if (o.resting) bd.push('💤 休息');
  $('iBadges').textContent = bd.join('　');
  setBar('iH', o.hp, o.maxHp, Math.round(o.hp) + ' / ' + Math.round(o.maxHp));
  setBar('iE', o.energy, o.maxE, Math.round(o.energy) + ' / ' + Math.round(o.maxE));
  if ($('iS')) setBar('iS', o.stam, 1, Math.round(o.stam * 100) + '%');
  setBar('iP', o.pain, 1, o.pain < 0.05 ? 'なし' : o.pain > painThr(o) ? '強い（我慢の限界）' : Math.round(o.pain * 100) + '%');
  setBar('iA', o.age, o.maxAge, fmtTime(o.age) + ' / ' + fmtTime(o.maxAge));
  $('iG').textContent = o.gen + ' 世代目';
  $('iK').textContent = o.kidsN + ' 体';
  const mem = [];
  for (let i = 0; i < o.mem.length; i += 2) if (o.mem[i + 1] > 0.3 && S.species[o.mem[i]]) mem.push(S.species[o.mem[i]].name);
  $('iM').textContent = mem.length ? mem.join('、') : 'なし';
  for (const G of GENES) $('iGene' + G.k).textContent = (G.k === 'size' ? o.size.toFixed(2) + ' → ' : '') + (G.max > 20 ? Math.round(o.g[G.k]) : o.g[G.k].toFixed(2));
}

let lastGraph = 0;
function refreshUI(force) {
  countSpecies();
  const tl = $('tl');
  tl.max = Math.max(0, S.snaps.length - 1);
  tl.value = S.rewoundTo >= 0 ? S.rewoundTo : tl.max;
  $('clock').textContent = fmtTime(S.tick);
  const E = S.env;
  $('env').textContent = E.day + '日目 ' + SEASONS[E.season] + ' ' + (E.night ? '🌙' : E.sun < 0.5 ? '🌅' : '☀');
  $('clock').classList.toggle('past', S.rewoundTo >= 0);
  $('pop').textContent = S.orgs.length + ' 体';
  if (U.tab === 'sp') {
    refreshSpList(force);
    const now = performance.now();
    if (force || now - lastGraph > 1000) { drawGraph($('graph')); lastGraph = now; }
  } else if (U.tab === 'fav') {
    if (force || performance.now() - lastGraph > 1000) { refreshFav(); lastGraph = performance.now(); }
  } else refreshInd();
}

// ---------- 生命の編集 ----------
let E = null; // 編集中の内容

function openEditor(id) {
  const base = id >= 0 ? S.species[id] : speciesFromTemplate(null);
  E = {
    id,
    d: JSON.parse(JSON.stringify(Object.assign({}, base, { dietSet: undefined }))),
    selfEat: id >= 0 ? base.diet.includes(id) : false,
    preds: new Set(id >= 0 ? S.species.filter(t => !t.removed && t.id !== id && t.diet.includes(id)).map(t => t.id) : []),
  };
  if (id < 0) E.d.color = randomColor();
  $('edTitle').textContent = id >= 0 ? '「' + base.name + '」を編集' : '新しい生命をつくる';
  $('edDel').hidden = id < 0;
  $('edOk').textContent = id >= 0 ? '決定' : '決定して放つ準備へ';
  buildEditor();
  $('editor').hidden = false;
}
function closeEditor() { $('editor').hidden = true; E = null; }

function randomColor() {
  const hue = Math.random() * 360 | 0;
  return hslToHex(hue, 70, 62);
}
function hslToHex(hh, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + hh / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => Math.round((l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))) * 255).toString(16).padStart(2, '0');
  return '#' + f(0) + f(8) + f(4);
}

function applyTemplate(t) {
  const name = E.d.name, color = E.d.color;
  const sp = speciesFromTemplate(t);
  E.d = JSON.parse(JSON.stringify(Object.assign({}, sp, { dietSet: undefined })));
  if (E.id >= 0) { E.d.name = name; E.d.color = color; }
  E.selfEat = false;
  // このテンプレートを食べるテンプレートの種を、天敵の候補にする
  E.preds = new Set(S.species.filter(s => {
    if (s.removed || s.id === E.id || !t) return false;
    const st = TEMPLATES.find(x => x.tpl === s.tpl);
    return st && (st.diet || []).includes(t.tpl);
  }).map(s => s.id));
  buildEditor();
}

function buildEditor() {
  const d = E.d, body = $('edBody');
  body.replaceChildren();
  const others = aliveSpecies().filter(s => s.id !== E.id);

  // テンプレート
  const tchips = h('div', { class: 'chips' });
  tchips.append(h('button', { class: 'chip', type: 'button', onclick: () => applyTemplate(null) }, '白紙'));
  for (const t of TEMPLATES) tchips.append(h('button', { class: 'chip', type: 'button', onclick: () => applyTemplate(t) }, swatch(t), t.name));
  body.append(h('h3', null, 'テンプレートから始める'), h('p', { class: 'ed-hint' }, '選ぶと下の設定がまとめて入れ替わります。そこから自由に変えられます。'), tchips);

  // 見た目
  const nm = h('input', { type: 'text', value: d.name, maxlength: 16 });
  nm.oninput = () => { d.name = nm.value; };
  const col = h('input', { type: 'color', value: d.color });
  col.oninput = () => { d.color = col.value; };
  body.append(h('h3', null, '名前と見た目'),
    h('div', { class: 'ed-line' }, nm, col, segmented(SHAPES, d.shape, i => { d.shape = i; })));

  // ステータス
  body.append(h('h3', null, 'ステータス'), h('p', { class: 'ed-hint' }, '速さ0・光合成ありなら植物のように、速さあり・光合成ありなら「動く植物」になります。'));
  for (const f of STATS) body.append(sliderRow(f, d[f.k], v => { d[f.k] = v; }));
  body.append(h('div', { class: 'ed-line' }, h('span', null, '生息地'), segmented(HABITATS, d.habitat, i => { d.habitat = i; })));
  body.append(h('div', { class: 'ed-line' }, h('span', null, '活動時間'), segmented(ACTIVES, d.active, i => { d.active = i; })),
    h('p', { class: 'ed-hint' }, '活動時間の外は休み、動きが鈍く視界も狭くなります。夜は昼に活動する生命の視界が狭まります。'));

  // 体
  body.append(h('h3', null, '体'), h('p', { class: 'ed-hint' }, '体力（傷への強さ）はサイズで決まります。傷はエネルギーを使ってゆっくり治ります。'));
  for (const f of BODY_STATS) {
    body.append(sliderRow(f, d[f.k], v => { d[f.k] = v; }));
    body.append(h('p', { class: 'ed-hint' }, f.hint));
  }
  body.append(h('div', { class: 'ed-line' }, h('span', null, '毒の効き方'), segmented(TOX_MODES, d.toxMode, i => { d.toxMode = i; })));

  // 食べるもの
  const diet = h('div', { class: 'chips' });
  const selfChip = h('button', { class: 'chip' + (E.selfEat ? ' on' : ''), type: 'button' }, 'この種自身（共食い）');
  selfChip.onclick = () => { E.selfEat = !E.selfEat; selfChip.classList.toggle('on', E.selfEat); };
  for (const s of others) {
    const c = h('button', { class: 'chip' + (d.diet.includes(s.id) ? ' on' : ''), type: 'button' }, swatch(s), s.name);
    c.onclick = () => {
      const i = d.diet.indexOf(s.id);
      if (i >= 0) d.diet.splice(i, 1); else d.diet.push(s.id);
      c.classList.toggle('on', i < 0);
    };
    diet.append(c);
  }
  diet.append(selfChip);
  const scavChip = h('button', { class: 'chip' + (d.scav ? ' on' : ''), type: 'button' }, '🍂 死骸（どの種でも）');
  scavChip.onclick = () => { d.scav = d.scav ? 0 : 1; scavChip.classList.toggle('on', !!d.scav); };
  diet.append(scavChip);
  body.append(h('h3', null, '食べるもの'), h('p', { class: 'ed-hint' }, '選んだ種の死骸も食べます。何も選ばなければ、光合成だけで生きます。'), diet,
    h('div', { class: 'ed-line' }, h('span', null, '食べ方'), segmented(BITES, d.bite, i => { d.bite = i; hint.textContent = BITE_HINT[i]; })));
  const hint = h('p', { class: 'ed-hint' }, BITE_HINT[d.bite]);
  body.append(hint);

  // 天敵
  const preds = h('div', { class: 'chips' });
  for (const s of others) {
    const c = h('button', { class: 'chip' + (E.preds.has(s.id) ? ' on' : ''), type: 'button' }, swatch(s), s.name);
    c.onclick = () => { E.preds.has(s.id) ? E.preds.delete(s.id) : E.preds.add(s.id); c.classList.toggle('on', E.preds.has(s.id)); };
    preds.append(c);
  }
  body.append(h('h3', null, 'この生命を食べるもの（天敵）'), h('p', { class: 'ed-hint' }, '選んだ種の「食べるもの」にこの生命が加わります。'),
    others.length ? preds : h('p', { class: 'ed-hint' }, 'ほかの種がまだいません。'));

  // 欲
  body.append(h('h3', null, '欲・性格'));
  for (const f of DESIRES) {
    body.append(sliderRow({ label: f.label, min: 0, max: 100, hint: f.hint }, d[f.k], v => { d[f.k] = v; }));
    body.append(h('p', { class: 'ed-hint' }, f.hint));
  }

  // 性と増え方
  const sh = h('p', { class: 'ed-hint' }, SEX_HINT[d.sex]);
  const rh = h('p', { class: 'ed-hint' }, REPRO_HINT[d.repro]);
  body.append(h('h3', null, '性と増え方'),
    h('div', { class: 'ed-line' }, h('span', null, '性'), segmented(SEXES, d.sex, i => { d.sex = i; sh.textContent = SEX_HINT[i]; })), sh,
    h('div', { class: 'ed-line' }, h('span', null, '生まれ方'), segmented(REPROS, d.repro, i => { d.repro = i; rh.textContent = REPRO_HINT[i]; })), rh);
  for (const f of REPRO_FIELDS) { body.append(sliderRow(f, d[f.k], v => { d[f.k] = v; })); if (f.hint) body.append(h('p', { class: 'ed-hint' }, f.hint)); }
}

function saveEditor() {
  const d = E.d;
  d.name = (d.name || '').trim() || '名無しの生命';
  let sp;
  if (E.id >= 0) {
    sp = S.species[E.id];
    const keep = { id: sp.id, removed: sp.removed, tpl: sp.tpl };
    Object.assign(sp, d, keep);
  } else {
    delete d.id;
    sp = addSpecies(d);
  }
  sp.diet = sp.diet.filter(x => x !== sp.id);
  if (E.selfEat) sp.diet.push(sp.id);
  for (const t of S.species) {
    if (t.id === sp.id || t.removed) continue;
    const has = t.diet.includes(sp.id);
    if (E.preds.has(t.id) && !has) t.diet.push(sp.id);
    if (!E.preds.has(t.id) && has) t.diet = t.diet.filter(x => x !== sp.id);
  }
  refreshDiet();
  const isNew = E.id < 0;
  closeEditor();
  U.selSp = sp.id;
  U.optsOpen = true;
  setTool('life');
  refreshUI(true);
  if (isNew) toast('「' + sp.name + '」ができました。地図をクリックして放ちましょう');
}

function initEditor() {
  $('edOk').onclick = saveEditor;
  $('edCancel').onclick = closeEditor;
  $('edX').onclick = closeEditor;
  $('edDel').onclick = () => {
    const s = S.species[E.id];
    if (!confirm('「' + s.name + '」を消します。この種の生命はすべて消えます。')) return;
    removeSpecies(E.id);
    S.orgs = S.orgs.filter(o => !o.dead);
    closeEditor();
    const a = aliveSpecies();
    U.selSp = a.length ? a[0].id : -1;
    buildOpts();
    refreshUI(true);
  };
  $('editor').addEventListener('pointerdown', e => { if (e.target === $('editor')) closeEditor(); });
}
