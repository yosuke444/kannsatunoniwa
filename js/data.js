'use strict';
// ===== 定数・データ定義（DOMに依存しない） =====

const TPS = 30;                 // 1秒あたりのシミュレーション刻み（等速時）
const WORLD_W = 192, WORLD_H = 128; // 箱庭の広さ（マス）
const CELL = 4;                 // 近傍探索グリッドの1区画（マス）
const MAX_ORG = 8000;           // 個体数の上限（重くなりすぎないように）
const SNAP_EVERY = TPS * 5;     // 巻き戻し用の記録間隔（5秒ごと）
const SNAP_MAX = 120;           // 記録の保持数（= 10分ぶん）
const SNAP_BYTES = 48e6;        // 記録に使うメモリの上限（超えたら古いものから捨てる）
const HIST_MAX = 600;           // 個体数グラフの保持数（1秒1点）

// 昼夜と季節
const DAY_TICKS = TPS * 60;     // 1日 = 等速で60秒
const SEASON_DAYS = 4;          // 1季節 = 4日
const SEASONS = ['春', '夏', '秋', '冬'];
const SEASON_LIGHT = [1, 1.2, 0.8, 0.45]; // 光の強さ
const SEASON_COLD = [0, 0, 0.1, 0.35];    // 寒さによる消費の増え方

// 遺伝する能力（子は両親から1つずつ受け継ぎ、突然変異でぶれる）
const GENES = [
  { k: 'size', label: 'サイズ', min: 0.2, max: 4 },
  { k: 'speed', label: '速さ', min: 0, max: 10 },
  { k: 'vision', label: '視界', min: 0, max: 25 },
  { k: 'photo', label: '光合成', min: 0, max: 3 },
  { k: 'attack', label: '攻撃力', min: 0, max: 15 },
  { k: 'defense', label: '防御力', min: 0, max: 15 },
  { k: 'stamina', label: '持久力', min: 0, max: 100 },
  { k: 'toxin', label: '毒', min: 0, max: 15 },
  { k: 'immunity', label: '免疫力', min: 0, max: 100 },
  { k: 'painTol', label: '痛みへの強さ', min: 0, max: 100 },
];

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
const BITES = ['狩って食べる', 'かじる'];
const BITE_HINT = ['攻撃して倒し、死骸を食べる（倒すには攻撃力が要る）', '相手を食べ尽くさず、少し残して離れる（草を食む・樹液を吸うなど）'];
const ACTIVES = ['昼に活動', '夜に活動', 'いつでも'];
const TOX_MODES = ['食べた相手に効く', '噛んだ相手に効く', '両方'];
const SEXES = ['なし', 'オスとメス', '雌雄同体', '性転換'];
const SEX_HINT = [
  '性別がなく、ひとりで増える',
  'オスとメスが出会うと増える。子を産むのはメス',
  '1体がオスとメスの両方を持ち、同じ種のどの相手とも増えられる（カタツムリ・多くの植物）',
  '若いうちはメスで、年をとるとオスに変わる',
];
const SEX_MARK = ['', '♂', '♀', '⚥'];
const REPROS = ['分裂', 'ばらまき', '出産'];
const REPRO_HINT = [
  'その場で体を分けて子を作る',
  '種や卵を周りにばらまく（「ばらまく距離」まで）',
  'おなかで子を育ててから、そばに産む（「妊娠期間」のあいだ母は消耗する）',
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
const BODY_STATS = [
  { k: 'attack', label: '攻撃力', min: 0, max: 10, step: 0.5, hint: '噛む・刺す力。動かない生命ならトゲのように触れた相手を傷つける' },
  { k: 'defense', label: '防御力', min: 0, max: 10, step: 0.5, hint: '殻や皮の硬さ。受けるダメージが減る' },
  { k: 'stamina', label: '持久力', min: 0, max: 100, step: 5, hint: '全力で走り続けられる長さ。尽きるとしばらく遅くなる' },
  { k: 'toxin', label: '毒', min: 0, max: 10, step: 0.5, hint: '毒の強さ。毒を受けた相手は体力が減り、その種を嫌うようになる' },
  { k: 'immunity', label: '免疫力', min: 0, max: 100, step: 5, hint: '病気や毒からの治りやすさ' },
  { k: 'painTol', label: '痛みへの強さ', min: 0, max: 100, step: 5, hint: '低いと少しの痛みで逃げ出す。高いと傷ついても戦い続ける' },
];
const DESIRES = [
  { k: 'appetite', label: '食欲', hint: '高いほど早めに食べ物を探し始める' },
  { k: 'lust', label: '繁殖欲', hint: '高いほど少ない蓄えでも増えようとする' },
  { k: 'school', label: '群れたがり', hint: '同じ種の仲間に寄っていく' },
  { k: 'fear', label: '臆病さ', hint: '天敵から逃げる強さ。低いと立ち向かう' },
  { k: 'curious', label: '好奇心', hint: 'ふだん動き回る量' },
  { k: 'aggr', label: '攻撃性', hint: '恋敵や襲ってきた相手と戦おうとする強さ' },
  { k: 'care', label: '子育て', hint: '子が親についていき、親が子に食べ物を分ける強さ' },
];
const REPRO_FIELDS = [
  { k: 'maleRatio', label: 'オスの割合', min: 0, max: 100, step: 5, unit: '%', hint: '「オスとメス」のとき、生まれる子がオスになる割合' },
  { k: 'kids', label: '一度に生む数', min: 1, max: 8, step: 1 },
  { k: 'spread', label: 'ばらまく距離', min: 1, max: 15, step: 1, unit: 'マス', hint: 'ばらまきで子が散らばる距離。動かない生命は、この範囲の相手と増える（花粉）' },
  { k: 'gestation', label: '妊娠期間', min: 2, max: 60, step: 1, unit: '秒', hint: '出産のとき、おなかで育てる時間' },
  { k: 'mut', label: '突然変異', min: 0, max: 50, step: 1, unit: '%', hint: '子の能力（サイズ・速さ・攻撃力など）がどれだけぶれるか' },
];

// テンプレート（diet はテンプレートのキーで指定し、作成時に実在する種へ対応づける）
const BASE_SPECIES = {
  name: '新しい生命', color: '#c084fc', shape: 0,
  size: 1, speed: 2, vision: 8, life: 90, photo: 0, metab: 1,
  attack: 1, defense: 1, stamina: 50, toxin: 0, toxMode: 0, immunity: 50, painTol: 50,
  habitat: 0, active: 2, bite: 0, scav: 0,
  sex: 0, maleRatio: 50, repro: 0, kids: 1, spread: 3, gestation: 10, mut: 5,
  appetite: 50, lust: 50, school: 0, fear: 50, curious: 50, aggr: 0, care: 0,
  diet: [],
};
const PLANT = { speed: 0, vision: 0, attack: 0, defense: 0, stamina: 0, painTol: 100, appetite: 0, fear: 0, curious: 0 };
const TEMPLATES = [
  Object.assign({}, PLANT, { tpl: 'grass', name: '草', color: '#8fe36b', shape: 1, size: 0.6, life: 60, photo: 1, metab: 0.5, immunity: 40, repro: 1, kids: 1, spread: 3, lust: 60 }),
  Object.assign({}, PLANT, { tpl: 'tree', name: '樹木', color: '#2f7d32', shape: 0, size: 1.6, life: 240, photo: 1.2, metab: 0.4, defense: 4, immunity: 60, sex: 2, repro: 1, kids: 2, spread: 7, lust: 30 }),
  Object.assign({}, PLANT, { tpl: 'algae', name: '藻', color: '#6fe0c0', shape: 1, size: 0.5, life: 60, photo: 1, metab: 0.5, habitat: 1, repro: 1, kids: 2, spread: 2, lust: 60 }),
  Object.assign({}, PLANT, { tpl: 'poison', name: '毒草', color: '#a06cd5', shape: 1, size: 0.6, life: 80, photo: 0.9, metab: 0.5, defense: 1, toxin: 6, toxMode: 0, repro: 1, kids: 1, spread: 3, lust: 50 }),
  Object.assign({}, PLANT, { tpl: 'mush', name: 'キノコ', color: '#d9b38c', shape: 0, size: 0.5, vision: 2, life: 60, metab: 0.4, immunity: 70, scav: 1, repro: 1, kids: 1, spread: 8, appetite: 80, lust: 30 }),
  { tpl: 'herb', name: '草食獣', color: '#f6c445', shape: 0, size: 0.8, speed: 3, vision: 10, life: 90, metab: 0.6, attack: 1, defense: 2, stamina: 70, painTol: 30, bite: 1, sex: 1, repro: 2, kids: 2, gestation: 10, appetite: 60, lust: 50, school: 30, fear: 80, curious: 50, aggr: 10, care: 60, diet: ['grass', 'tree', 'poison'] },
  { tpl: 'carn', name: '肉食獣', color: '#ef4d5a', shape: 2, size: 1.1, speed: 5, vision: 12, life: 240, metab: 0.25, attack: 6, defense: 3, stamina: 50, painTol: 60, sex: 1, repro: 2, kids: 1, gestation: 10, appetite: 40, lust: 70, school: 50, fear: 10, curious: 70, aggr: 50, care: 70, diet: ['herb', 'omni'] },
  { tpl: 'fish', name: '魚', color: '#ff9f43', shape: 3, size: 0.6, speed: 3, vision: 9, life: 70, metab: 0.8, attack: 0.5, defense: 1, stamina: 60, painTol: 30, habitat: 1, bite: 1, sex: 1, repro: 1, kids: 3, spread: 3, appetite: 60, lust: 10, school: 70, fear: 70, curious: 50, diet: ['algae'] },
  { tpl: 'omni', name: '雑食獣', color: '#b0683a', shape: 0, size: 1, speed: 3, vision: 9, life: 120, metab: 0.8, attack: 3, defense: 3, stamina: 50, painTol: 50, habitat: 2, active: 1, sex: 1, repro: 2, kids: 1, gestation: 10, appetite: 60, lust: 40, school: 20, fear: 40, curious: 60, aggr: 30, care: 50, diet: ['grass', 'herb', 'fish'] },
  { tpl: 'euglena', name: 'ミドリムシ', color: '#c8f26b', shape: 0, size: 0.4, speed: 1.5, vision: 4, life: 40, photo: 0.6, metab: 0.6, attack: 0, defense: 0, stamina: 40, habitat: 1, repro: 0, kids: 2, bite: 1, appetite: 40, lust: 60, school: 0, fear: 50, curious: 60, diet: ['algae'] },
];

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
