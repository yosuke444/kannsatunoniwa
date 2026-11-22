'use strict';
// ===== 定数・データ定義（DOMに依存しない） =====

const TPS = 30;                 // 1秒あたりのシミュレーション刻み（等速時）
const WORLD_W = 192, WORLD_H = 128; // 箱庭の広さ（マス）
const CELL = 4;                 // 近傍探索グリッドの1区画（マス）
const MAX_ORG = 8000;           // 個体数の上限（重くなりすぎないように）
const SNAP_EVERY = TPS * 5;     // 巻き戻し用の記録間隔（5秒ごと）
const SNAP_MAX = 120;           // 記録の保持数（= 10分ぶん）
const HIST_MAX = 600;           // 個体数グラフの保持数（1秒1点）

// 地形
const T_GRASS = 0, T_SAND = 1, T_WATER = 2, T_MOUNT = 3, T_LAVA = 4;
const TERRAIN = [
  { name: '草地', rgb: [104, 166, 78], land: 1, grow: 1 },
  { name: '砂地', rgb: [218, 200, 146], land: 1, grow: 0.4 },
  { name: '水', rgb: [58, 118, 196], water: 1, grow: 1 },
  { name: '山', rgb: [128, 116, 104], block: 1, grow: 0 },
  { name: '溶岩', rgb: [226, 84, 34], block: 1, lava: 1, grow: 0 },
];

const HABITATS = ['陸', '水', '陸と水'];
const SHAPES = ['●', '■', '▲', '◆'];
const BITES = ['丸ごと食べる', 'かじる'];
const BITE_HINT = ['相手のエネルギーがなくなるまで食べる（相手は死ぬ）', '相手を食べ尽くさず、少し残して離れる（草を食む・樹液を吸うなど）'];
const REPROS = ['分裂', 'ばらまき', 'つがい'];
const REPRO_HINT = [
  'その場で体を分けて増える',
  '種や卵を周りにばらまく（「ばらまく距離」まで）',
  '同じ種の相手と出会うと増える（動かない種は「ばらまく距離」内の相手と）',
];

// 編集画面の項目
const STATS = [
  { k: 'size', label: 'サイズ', min: 0.3, max: 3, step: 0.1, hint: '大きいほど多く蓄え、多く食べる。そのぶん燃費も増える' },
  { k: 'speed', label: '速さ', min: 0, max: 8, step: 0.1, unit: 'マス/秒', hint: '0にすると動かない（植物のような生き方）' },
  { k: 'vision', label: '視界', min: 0, max: 20, step: 1, unit: 'マス', hint: '食べ物・天敵・仲間に気づける距離' },
  { k: 'life', label: '寿命', min: 5, max: 600, step: 5, unit: '秒', hint: '等速での秒数。個体ごとに少しばらつく' },
  { k: 'photo', label: '光合成', min: 0, max: 2, step: 0.1, hint: '光からエネルギーを作る力。混み合うと弱まる' },
  { k: 'metab', label: '代謝', min: 0.2, max: 3, step: 0.1, hint: '生きているだけで減るエネルギーの多さ' },
];
const DESIRES = [
  { k: 'appetite', label: '食欲', hint: '高いほど早めに食べ物を探し始める' },
  { k: 'lust', label: '繁殖欲', hint: '高いほど少ない蓄えでも増えようとする' },
  { k: 'school', label: '群れたがり', hint: '同じ種の仲間に寄っていく' },
  { k: 'fear', label: '臆病さ', hint: '天敵から逃げる強さ' },
  { k: 'curious', label: '好奇心', hint: 'ふだん動き回る量' },
];
const REPRO_FIELDS = [
  { k: 'kids', label: '一度に生む数', min: 1, max: 8, step: 1 },
  { k: 'spread', label: 'ばらまく距離', min: 1, max: 15, step: 1, unit: 'マス' },
  { k: 'mut', label: '突然変異', min: 0, max: 50, step: 1, unit: '%', hint: '子のサイズ・速さ・視界・光合成がどれだけぶれるか' },
];

// テンプレート（diet はテンプレートのキーで指定し、作成時に実在する種へ対応づける）
const BASE_SPECIES = {
  name: '新しい生命', color: '#c084fc', shape: 0,
  size: 1, speed: 2, vision: 8, life: 90, photo: 0, metab: 1,
  habitat: 0, repro: 0, kids: 1, spread: 3, mut: 5, bite: 0,
  appetite: 50, lust: 50, school: 0, fear: 50, curious: 50,
  diet: [],
};
const TEMPLATES = [
  { tpl: 'grass', name: '草', color: '#8fe36b', shape: 1, size: 0.6, speed: 0, vision: 0, life: 60, photo: 1, metab: 0.5, repro: 1, kids: 1, spread: 3, lust: 60, appetite: 0, fear: 0, curious: 0 },
  { tpl: 'tree', name: '樹木', color: '#2f7d32', shape: 0, size: 1.6, speed: 0, vision: 0, life: 240, photo: 1.2, metab: 0.4, repro: 1, kids: 2, spread: 7, lust: 30, appetite: 0, fear: 0, curious: 0 },
  { tpl: 'algae', name: '藻', color: '#6fe0c0', shape: 1, size: 0.5, speed: 0, vision: 0, life: 60, photo: 1, metab: 0.5, habitat: 1, repro: 1, kids: 2, spread: 2, lust: 60, appetite: 0, fear: 0, curious: 0 },
  { tpl: 'herb', name: '草食獣', color: '#f6c445', shape: 0, size: 0.8, speed: 3, vision: 10, life: 90, metab: 0.6, repro: 2, kids: 1, bite: 1, appetite: 60, lust: 40, school: 30, fear: 80, curious: 50, diet: ['grass', 'tree'] },
  { tpl: 'carn', name: '肉食獣', color: '#ef4d5a', shape: 2, size: 1.1, speed: 5, vision: 12, life: 180, metab: 0.4, repro: 2, kids: 1, appetite: 70, lust: 70, school: 50, fear: 0, curious: 70, diet: ['herb', 'omni'] },
  { tpl: 'fish', name: '魚', color: '#ff9f43', shape: 3, size: 0.6, speed: 3, vision: 9, life: 70, metab: 0.8, habitat: 1, repro: 2, kids: 2, spread: 3, bite: 1, appetite: 60, lust: 10, school: 70, fear: 70, curious: 50, diet: ['algae'] },
  { tpl: 'omni', name: '雑食獣', color: '#b0683a', shape: 0, size: 1, speed: 3, vision: 9, life: 120, metab: 0.8, habitat: 2, repro: 2, kids: 1, appetite: 60, lust: 40, school: 20, fear: 40, curious: 60, diet: ['grass', 'herb', 'fish'] },
  { tpl: 'euglena', name: 'ミドリムシ', color: '#c8f26b', shape: 0, size: 0.4, speed: 1.5, vision: 4, life: 40, photo: 0.6, metab: 0.6, habitat: 1, repro: 0, kids: 2, bite: 1, appetite: 40, lust: 60, school: 0, fear: 50, curious: 60, diet: ['algae'] },
];

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
