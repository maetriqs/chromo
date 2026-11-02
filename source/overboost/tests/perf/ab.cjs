// By The_headphones
// A/B frame-rate comparison of two builds under identical conditions.
// Usage: node tests/perf/ab.cjs <urlA> <urlB> <quality> [width] [height]
const { chromium } = require('playwright');
const [urlA, urlB, quality = 'medium', W = '1280', H = '720'] = process.argv.slice(2);
async function measure(browser, url) {
  const page = await browser.newPage({ viewport: { width: Number(W), height: Number(H) } });
  await page.addInitScript((q) => localStorage.setItem('overboost.settings.v1', JSON.stringify({ quality: q, resolution: 'full', autoQualityDone: true })), quality);
  await page.goto(url);
  await page.waitForFunction(() => window.__overboost?.mode === 'menu', null, { timeout: 120000 });
  await page.evaluate(() => window.__overboost.onAction('freeplay'));
  await page.waitForFunction(() => window.__overboost.mode === 'match');
  await page.evaluate(() => { const a = window.__overboost; a.sim.human.reset(0, -14, Math.PI); a.sim.ball.reset(0, 0.93, 0); a.world.rig.reset(); });
  await page.waitForTimeout(3000);
  const fps = await page.evaluate(() => new Promise((res) => {
    let n = 0; const t0 = performance.now();
    const f = () => { n++; if (performance.now() - t0 < 6000) requestAnimationFrame(f); else res(n / ((performance.now() - t0) / 1000)); };
    requestAnimationFrame(f);
  }));
  await page.close();
  return fps;
}
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const a = [], b = [];
  for (let i = 0; i < 2; i++) { a.push(await measure(browser, urlA)); b.push(await measure(browser, urlB)); }
  const avg = (x) => x.reduce((s, v) => s + v, 0) / x.length;
  console.log(`${quality} ${W}x${H}: old ${a.map((v) => v.toFixed(1)).join('/')} avg ${avg(a).toFixed(2)} fps | new ${b.map((v) => v.toFixed(1)).join('/')} avg ${avg(b).toFixed(2)} fps | ${(avg(b) / avg(a)).toFixed(2)}x`);
  await browser.close();
})();
