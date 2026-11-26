'use strict';
// ===== 定数と定義（ブラウザとNode.jsの両方で使う） =====
// 単位：長さ m、時間 秒、質量 kg。行動は直接決めず、体の原則だけを決める。

const PL = globalThis.planck;

// ---- 時間 ----
const PHYS_HZ = 30;             // 物理の刻み（1秒あたり）
const DT = 1 / PHYS_HZ;
const THINK_EVERY = 3;          // 脳は3刻みに1回（10回/秒）考える
const BODY_EVERY = 3;           // 体内（臓器）の計算も10回/秒
const DAY_SEC = 120;            // 1日（等速の秒）
const SEASON_DAYS = 4;
const SEASONS = ['春', '夏', '秋', '冬'];

// ---- 世界 ----
const CELL = 0.5;               // 地形の1マス（m）
const GW = 320, GH = 100;       // 地形のマス数（160m × 50m）
const WORLD_W = GW * CELL, WORLD_H = GH * CELL;
const GRAVITY = -9.8;
const DEPTH = 0.3;               // 横から見た世界の「奥行き」（m）。体積・質量の計算に使う

// 地形の種類
const C_AIR = 0, C_SOIL = 1, C_ROCK = 2, C_SAND = 3, C_WATER = 4, C_LAVA = 5;
const CELLS = [
  { name: '空気', rgb: [0, 0, 0], solid: 0 },
  { name: '土', rgb: [112, 84, 56], solid: 1, grow: 1, friction: 0.9 },
  { name: '岩', rgb: [118, 118, 126], solid: 1, grow: 0, friction: 0.7 },
  { name: '砂', rgb: [214, 192, 130], solid: 1, grow: 0.3, friction: 0.6 },
  { name: '水', rgb: [50, 110, 190], liquid: 1, density: 1000, drag: 3 },
  { name: '溶岩', rgb: [230, 90, 30], liquid: 1, density: 2500, drag: 8, heat: 1 },
];

// ---- 物の種類（視覚では「色」として見える） ----
// 物理でぶつかり合う組み合わせ（葉は口とだけ触れる。計算を減らすため）
const CAT = { terrain: 1, body: 2, mouth: 4, leaf: 8, item: 16, trunk: 32 };
const MASK = { terrain: 0xFFFF & ~8, body: 1 | 2 | 4 | 16 | 32, mouth: 1 | 2 | 4 | 8 | 16 | 32, leaf: 4, item: 1 | 2 | 4 | 16 | 32, trunk: 2 | 4 | 16 };
function filt(k) { return { filterCategoryBits: CAT[k], filterMaskBits: MASK[k] }; }
const K_TERRAIN = 1, K_CREATURE = 2, K_PLANT = 3, K_FOOD = 4, K_STONE = 5, K_STICK = 6;

// 食べ物の成分（kgあたり）：糖・たんぱく質・脂肪・繊維・水・毒
const FOODS = {
  fruit: { name: '木の実', color: [220, 60, 60], sugar: 0.15, protein: 0.01, fat: 0.01, fiber: 0.05, water: 0.75, toxin: 0, density: 700 },
  leaf: { name: '葉', color: [90, 170, 60], sugar: 0.03, protein: 0.02, fat: 0, fiber: 0.2, water: 0.7, toxin: 0, density: 500 },
  meat: { name: '肉', color: [170, 60, 70], sugar: 0.01, protein: 0.2, fat: 0.1, fiber: 0, water: 0.65, toxin: 0, density: 1050 },
};

// ---- 遺伝子（体の設計図・臓器・脳・感じ方） ----
// 行動そのものは遺伝子にない。あるのは体と、脳の性質と、何を快・不快と感じるか。
const GENES = [
  // 体の形
  { k: 'torso', label: '胴の長さ', min: 0.2, max: 2.5, unit: 'm', group: 'body' },
  { k: 'legs', label: '脚の組', min: 0, max: 2, step: 1, group: 'body', hint: '0=脚なし、1=二本脚（鳥のよう）、2=四本脚（横から見て前後）' },
  { k: 'leg', label: '脚の長さ', min: 0.1, max: 1.5, unit: 'm', group: 'body' },
  { k: 'head', label: '頭の大きさ', min: 0.06, max: 0.5, unit: 'm', group: 'body' },
  { k: 'neck', label: '首の長さ', min: 0, max: 0.8, unit: 'm', group: 'body' },
  { k: 'tail', label: '尾の節', min: 0, max: 3, step: 1, group: 'body' },
  { k: 'tailLen', label: '尾の長さ', min: 0.05, max: 1.2, unit: 'm', group: 'body' },
  { k: 'density', label: '体の密度', min: 600, max: 1400, unit: 'kg/m³', group: 'body', hint: '水より軽いと浮く' },
  { k: 'muscle', label: '筋力', min: 0.2, max: 3, group: 'body' },
  { k: 'skin', label: '皮の硬さ', min: 0, max: 1, group: 'body', hint: 'ケガをしにくいが重くなる' },
  { k: 'teeth', label: '歯の鋭さ', min: 0, max: 1, group: 'body', hint: '噛んだとき、どれだけ切り取れるか' },
  // 感覚
  { k: 'eye', label: '目のよさ', min: 0, max: 1, group: 'sense', hint: '見える距離' },
  { k: 'ear', label: '耳のよさ', min: 0, max: 1, group: 'sense' },
  // 臓器
  { k: 'stomach', label: '胃の大きさ', min: 0.02, max: 0.25, group: 'organ', hint: '体重に対する割合' },
  { k: 'cellulase', label: '繊維を消化する力', min: 0, max: 1, group: 'organ', hint: '植物の葉を栄養にできる' },
  { k: 'protease', label: '肉を消化する力', min: 0, max: 1, group: 'organ' },
  { k: 'liver', label: '肝臓（解毒）', min: 0, max: 1, group: 'organ' },
  { k: 'lung', label: '肺の大きさ', min: 0, max: 1, group: 'organ', hint: '息を止められる長さ・声の大きさ。0なら肺がない' },
  { k: 'gill', label: 'えら', min: 0, max: 1, group: 'organ', hint: '水の中で息ができる' },
  { k: 'fatCap', label: '脂肪の蓄え', min: 0.02, max: 0.4, group: 'organ' },
  { k: 'voice', label: '声帯', min: 0, max: 1, group: 'organ', hint: '出せる音の幅。0なら声が出ない' },
  { k: 'warm', label: '体温を保つ力', min: 0, max: 1, group: 'organ', hint: '高いと体温を一定に保つ（恒温）がエネルギーを多く使う。低いと体温がまわりと同じになる（変温）' },
  { k: 'photo', label: '光合成', min: 0, max: 1, group: 'organ', hint: '皮膚で光から糖を作る' },
  // 脳
  { k: 'intel', label: '知能', min: 0, max: 1, group: 'brain', hint: '学ぶ速さ・覚えておける量・先の予測・他者の予測・脳が使うエネルギーが決まる' },
  { k: 'explore', label: '試したがり', min: 0, max: 1, group: 'brain', hint: '学習のとき、いつもと違う動きを試す量' },
  // 感じ方（何がどれだけ快・不快か。強化学習の報酬の重み）
  { k: 'fHunger', label: '空腹のつらさ', min: 0, max: 2, group: 'feel', hint: '血糖が下がる不快、上がる快' },
  { k: 'fThirst', label: '渇きのつらさ', min: 0, max: 2, group: 'feel' },
  { k: 'fBreath', label: '息苦しさ', min: 0, max: 2, group: 'feel' },
  { k: 'fPain', label: '痛みのつらさ', min: 0, max: 2, group: 'feel' },
  { k: 'fTemp', label: '暑さ寒さのつらさ', min: 0, max: 2, group: 'feel' },
  { k: 'fFull', label: '食べ過ぎの苦しさ', min: 0, max: 2, group: 'feel' },
  { k: 'fTired', label: '疲れのつらさ', min: 0, max: 2, group: 'feel' },
  { k: 'fMate', label: '交尾の快', min: 0, max: 2, group: 'feel' },
  { k: 'fTouch', label: '仲間とふれあう快', min: 0, max: 2, group: 'feel' },
  // 一生と繁殖
  { k: 'life', label: '寿命', min: 60, max: 3600, unit: '秒', group: 'life' },
  { k: 'gestation', label: '妊娠期間', min: 5, max: 300, unit: '秒', group: 'life' },
  { k: 'litter', label: '一度に産む数', min: 1, max: 6, step: 1, group: 'life' },
  { k: 'mut', label: '突然変異', min: 0, max: 0.3, group: 'life' },
];
const GENE = Object.fromEntries(GENES.map(g => [g.k, g]));
const GENE_GROUPS = { body: '体の形', sense: '感覚', organ: '臓器', brain: '脳', feel: '感じ方（快・不快）', life: '一生と繁殖' };

// ---- 声：声帯と口の形の組み合わせで音が決まる ----
// 子音（舌の位置）× 母音（口の開き）。画面では仮名で表示するが、意味は生き物が自分たちで決める。
const CONS = ['', 'k', 's', 't', 'n', 'm', 'r'];
const VOWS = ['a', 'i', 'u', 'e', 'o'];
const KANA = {
  '': ['ア', 'イ', 'ウ', 'エ', 'オ'], k: ['カ', 'キ', 'ク', 'ケ', 'コ'], s: ['サ', 'シ', 'ス', 'セ', 'ソ'],
  t: ['タ', 'チ', 'ツ', 'テ', 'ト'], n: ['ナ', 'ニ', 'ヌ', 'ネ', 'ノ'], m: ['マ', 'ミ', 'ム', 'メ', 'モ'], r: ['ラ', 'リ', 'ル', 'レ', 'ロ'],
};
const SOUND_RANGE = 25;          // 大声が届く距離（m）

// ---- 脳の大きさ（全個体共通の形。知能は「どれだけ変われるか」を決める） ----
const N_RAYS = 9;                // 視線の数
const N_MEM = 8;                 // 記憶（脳の中で次の瞬間に持ち越す値）
const HID = 64;                  // 中間層の神経細胞数
const N_JOINT_MAX = 8;           // 動かせる関節の最大数
// 入力：関節(角度・速さ) + 接触 + 視覚 + 聴覚 + 体内 + 記憶 + 他者の予測
const N_IN = N_JOINT_MAX * 2 + 4 + N_RAYS * 4 + 16 + 12 + N_MEM + 4;
// 出力：関節の筋肉 + 口(噛む/くわえる) + 声(息・高さ・口の開き・舌) + 爪 + 交尾 + 記憶
const N_ACT = N_JOINT_MAX + 2 + 4 + 1 + 1;
const N_OUT = N_ACT + N_MEM;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function rnd(m) { return (Math.random() * 2 - 1) * m; }
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

if (typeof module !== 'undefined') module.exports = {};
