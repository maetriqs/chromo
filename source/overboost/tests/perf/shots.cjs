// By The_headphones
// Visual check screenshots: node tests/perf/shots.cjs <url> <outdir> <quality>
const { chromium } = require('playwright');
const [url, out, quality = 'medium'] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((q) => localStorage.setItem('overboost.settings.v1', JSON.stringify({ quality: q, resolution: 'full', showFps: true })), quality);
  await page.goto(url);
  await page.waitForFunction(() => window.__overboost?.mode === 'menu', null, { timeout: 120000 });
  await page.evaluate(() => window.__overboost.onAction('freeplay'));
  await page.waitForFunction(() => window.__overboost.mode === 'match');
  const views = [
    { car: [-4, -10, Math.PI * 0.95], ball: [2, 0.93, 2] },
    { car: [0, 34, Math.PI], ball: [3, 3, 44] },
  ];
  for (const [i, v] of views.entries()) {
    await page.evaluate((v) => { const a = window.__overboost; a.sim.human.reset(...v.car); a.sim.ball.reset(...v.ball); a.world.rig.reset(); }, v);
    await page.waitForTimeout(4000);
    await page.screenshot({ path: `${out}/${quality}-${i}.png` });
  }
  console.log(quality, 'errors:', errs.length ? errs : 'none');
  await browser.close();
})();
