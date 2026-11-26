'use strict';
// ===== 調整者：世界をほんの少しだけ傾ける存在 =====
// 目標はプレイヤーが決める。調整者は「介入力」の範囲でしか動けず、
// 体や行動を直接決めることはしない。運・突然変異の向き・考える傾向・天候をわずかに動かすだけ。
// 行ったことはすべて記録に残す。

const CO = {
  goals: [
    { id: 1, type: 'alive', on: true },
  ],
  power: 3, maxPower: 6, strength: 1,
  log: [], nextGoal: 2,
};
const GOAL_TYPES = {
  alive: { label: 'すべての種を絶やさない' },
  keep: { label: '種を指定の数以上に保つ', sp: true, n: true },
  trait: { label: '種の遺伝子を上げる／下げる', sp: true, gene: true, dir: true },
  voice: { label: '声を使う回数を増やす', sp: true, n: true },
  marks: { label: '地面の跡を増やす', n: true },
};
const LEVERS = {
  luck: '運：近くに木の実が落ちる',
  mate: '運：次の交尾が実りやすくなる',
  tend: '考える傾向をわずかに変える',
  mut: '突然変異の向きをわずかに傾ける',
  weather: '天候をわずかに変える',
};
const LEVER_COST = { luck: 1, mate: 1, tend: 2, mut: 1, weather: 1 };

function goalText(g) {
  const sp = g.sp !== undefined && W.species[g.sp] ? W.species[g.sp].name : '';
  if (g.type === 'alive') return 'すべての種を絶やさない';
  if (g.type === 'keep') return sp + 'を' + g.n + '体以上に保つ';
  if (g.type === 'trait') return sp + 'の' + GENE[g.gene].label + 'を' + (g.dir > 0 ? '上げる' : '下げる');
  if (g.type === 'voice') return (sp || 'みんな') + 'の声を1分に' + g.n + '回以上に';
  if (g.type === 'marks') return '地面の跡を' + g.n + 'か所以上に';
  return '';
}
function coLog(g, lever, target, detail) {
  CO.log.push({ t: W.tick, goal: goalText(g), lever: LEVERS[lever], target, detail });
  if (CO.log.length > 300) CO.log.shift();
}
function aliveOf(spId) { return W.creatures.filter(c => !c.dead && c.sp === spId); }

// いちばん困っている個体と、その原因
function worst(list) {
  let best = null, bk = '', bv = 0.4;
  for (const c of list) for (const k in c.drives) if (c.drives[k] > bv) { bv = c.drives[k]; best = c; bk = k; }
  return best ? { c: best, k: bk } : null;
}

// 個体数を支える：困っている原因に合わせて、いちばん小さな手を打つ
function support(g, spId) {
  const list = aliveOf(spId);
  const w = worst(list);
  if (w) {
    const c = w.c, name = W.species[spId].name + ' #' + c.id;
    if (w.k === 'hunger' && spend('luck')) {
      const hp = headPos(c);
      makeItem('fruit', hp.x + c.dir * (1 + Math.random()), hp.y + 1.5, 0.25);
      coLog(g, 'luck', name, '空腹がつらそうだったので、近くに実を1つ落とした');
      return true;
    }
    if (w.k === 'temp' && spend('weather')) {
      W.env.bias = (W.env.bias || 0) + (c.ph.temp < 37 ? 1 : -1);
      coLog(g, 'weather', name, '気温を' + (c.ph.temp < 37 ? '1℃上げた' : '1℃下げた'));
      return true;
    }
    const feel = DRIVE_FEEL[w.k];
    if (feel && spend('tend')) {
      c.genes[feel] = clamp(c.genes[feel] * 1.03 + 0.01, 0, 2);
      coLog(g, 'tend', name, '「' + GENE[feel].label + '」を3%強めた（つらさを避けることを、より強く学ぶ）');
      return true;
    }
  }
  if (list.length >= 2 && spend('mate')) {
    W.species[spId].luckMate = (W.species[spId].luckMate || 0) + 1;
    coLog(g, 'mate', W.species[spId].name, '次の交尾が必ず実るようにした');
    return true;
  }
  return false;
}
function spend(lever) {
  const c = LEVER_COST[lever];
  if (CO.power < c) return false;
  CO.power -= c;
  return true;
}

// 5秒ごと
function coordTick() {
  CO.power = Math.min(CO.maxPower, CO.power + 5 / 30 * CO.strength);
  if (W.env.bias) W.env.bias *= 0.9;
  for (const g of CO.goals) {
    if (!g.on) continue;
    if (g.type === 'alive') {
      for (const s of W.species) {
        if (s.removed) continue;
        const n = aliveOf(s.id).length;
        if (n > 0 && n <= 3 && support(g, s.id)) return;
      }
    } else if (g.type === 'keep') {
      if (aliveOf(g.sp).length < g.n && support(g, g.sp)) return;
    } else if (g.type === 'trait') {
      const sp = W.species[g.sp];
      if (sp && !(sp.mutBias && sp.mutBias.n > 0) && spend('mut')) {
        sp.mutBias = { gene: g.gene, dir: g.dir, n: 1 };
        coLog(g, 'mut', sp.name, '次に生まれる子の「' + GENE[g.gene].label + '」が少し' + (g.dir > 0 ? '高く' : '低く') + 'なるよう傾けた');
        return;
      }
    } else if (g.type === 'voice') {
      const since = W.tick - PHYS_HZ * 60;
      const n = W.sounds.filter(s => s.t > since && (g.sp === undefined || g.sp < 0 || (W.creatures.find(c => c.id === s.src) || {}).sp === g.sp)).length;
      if (n < g.n) {
        const list = aliveOf(g.sp >= 0 ? g.sp : 0).filter(c => c.genes.voice > 0);
        if (list.length && spend('tend')) {
          const c = list[(Math.random() * list.length) | 0];
          c.genes.explore = clamp(c.genes.explore + 0.03, 0, 1);
          coLog(g, 'tend', W.species[c.sp].name + ' #' + c.id, '「試したがり」を少し強めた（いろいろな動き・声を試しやすくなる）');
          return;
        }
      }
    } else if (g.type === 'marks') {
      let n = 0;
      for (let i = 0; i < W.marks.length; i += 7) if (W.marks[i] > 60) n++;
      if (n < g.n) {
        const list = W.creatures.filter(c => !c.dead && c.genes.legs > 0);
        if (list.length && spend('tend')) {
          const c = list[(Math.random() * list.length) | 0];
          c.genes.explore = clamp(c.genes.explore + 0.03, 0, 1);
          coLog(g, 'tend', W.species[c.sp].name + ' #' + c.id, '「試したがり」を少し強めた');
          return;
        }
      }
    }
  }
}
