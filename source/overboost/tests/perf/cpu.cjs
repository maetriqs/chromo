// By The_headphones
// Main-thread JS cost per frame (everything the game does on the CPU), in a 2v2 match.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.addInitScript(() => localStorage.setItem('overboost.settings.v1', JSON.stringify({ quality: 'medium', resolution: 'full' })));
  await page.goto(process.argv[2]);
  await page.waitForFunction(() => window.__overboost?.mode === 'menu', null, { timeout: 120000 });
  await page.click('[data-action="play"]');
  await page.click('[data-seg="teamSize"] [data-value="2"]');
  await page.click('[data-action="start"]');
  await page.waitForFunction(() => window.__overboost.sim.state === 'playing', null, { timeout: 120000 });
  const r = await page.evaluate(() => new Promise((res) => {
    const a = window.__overboost;
    const parts = { frame: 0, sim: 0, world: 0, render: 0, hud: 0, audio: 0, steps: 0, n: 0 };
    const wrap = (obj, key, slot) => { const f = obj[key].bind(obj); obj[key] = (...args) => { const t = performance.now(); const v = f(...args); parts[slot] += performance.now() - t; return v; }; };
    wrap(a, 'frame', 'frame'); wrap(a.world, 'update', 'world'); wrap(a.world, 'render', 'render'); wrap(a, 'updateHud', 'hud'); wrap(a, 'updateAudio', 'audio');
    const step = a.sim.step.bind(a.sim); a.sim.step = () => { const t = performance.now(); step(); parts.sim += performance.now() - t; parts.steps++; };
    const raf = window.requestAnimationFrame; let n = 0;
    const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 < 6000) raf(tick); else { parts.n = n; res(parts); } };
    raf(tick);
  }));
  const per = (k) => (r[k] / r.n).toFixed(2);
  console.log(`frames ${r.n}  JS per frame: total ${per('frame')}ms = physics+AI ${per('sim')} (${(r.steps / r.n).toFixed(1)} steps, ${(r.sim / r.steps).toFixed(3)}ms/step) + world/particles ${per('world')} + render submit ${per('render')} + hud ${per('hud')} + audio ${per('audio')}`);
  await browser.close();
})();
