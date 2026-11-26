'use strict';
// ===== 起動とメインループ =====

function layout() { document.documentElement.style.setProperty('--top', $('top').offsetHeight + 'px'); }

function boot() {
  const cv = $('view');
  initRender(cv);
  initTop(); initTools(); initPanel(); initEditor(); initInput(cv);
  resetWorld((Math.random() * 1e9) | 0, true);
  layout(); addEventListener('resize', layout);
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
    acc += dt * PHYS_HZ * U.speed;
    const t0 = performance.now();
    while (acc >= 1) {
      step(); acc--;
      if (performance.now() - t0 > 20) { acc = 0; break; } // 重いときは速さを落として固まらないように
    }
  }
  // お気に入りが死んだら知らせる
  for (const id of U.fav) {
    if (U.favDead.has(id)) continue;
    const c = W.creatures.find(o => o.id === id);
    if (c && c.dead) { U.favDead.add(id); toast('★ ' + (c.name || W.species[c.sp].name + ' #' + id) + ' が死にました（' + c.cause + '）'); }
  }
  if (U.follow && U.sel) {
    const c = findC(U.sel);
    if (c) { const p = c.torso.body.getPosition(); R.cam.x += (p.x - R.cam.x) * 0.15; R.cam.y += (p.y - R.cam.y) * 0.15; }
    else U.follow = false;
  }
  draw(U.sel, U.fav);
  requestAnimationFrame(frame);
}

boot();
