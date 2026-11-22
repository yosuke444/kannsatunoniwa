'use strict';
// ===== 起動とメインループ =====

function layout() {
  document.documentElement.style.setProperty('--top', $('top').offsetHeight + 'px');
}

function boot() {
  const cv = $('view');
  initRender(cv);
  initTop(); initTools(); initPanel(); initEditor(); initInput(cv);
  resetWorld((Math.random() * 1e9) | 0, true);
  layout();
  addEventListener('resize', layout);
  fitCamera();
  setTool('look');
  refreshUI(true);
  setInterval(() => refreshUI(false), 250);
  requestAnimationFrame(frame);
}

let acc = 0, lastT = performance.now();
function frame(t) {
  const dt = Math.min(0.1, (t - lastT) / 1000);
  lastT = t;
  if (!U.paused && $('editor').hidden) {
    acc += dt * TPS * U.speed;
    const t0 = performance.now();
    while (acc >= 1) {
      step(); acc--;
      if (performance.now() - t0 > 14) { acc = 0; break; } // 重いときは速さを落として固まらないように
    }
  }
  // お気に入りの死亡を知らせる
  while (S.events.length) {
    const ev = S.events.shift();
    if (ev.type === 'favDeath') {
      const f = S.favInfo.get(ev.id);
      toast('★ ' + (f && f.name || S.species[f.sp].name + ' #' + ev.id) + ' が死にました（' + ev.cause + '）');
    }
  }
  if (U.follow && U.sel) {
    const o = findOrg(U.sel);
    if (o) { R.cam.x += (o.x - R.cam.x) * 0.2; R.cam.y += (o.y - R.cam.y) * 0.2; }
    else U.follow = false;
  }
  draw(U.sel, S.fav);
  requestAnimationFrame(frame);
}

boot();
