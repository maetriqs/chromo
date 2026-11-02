// By The_headphones
// Exercises automatic resolution/quality in a slow (software) browser.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(process.argv[2]); // fresh profile: defaults (High, Auto resolution)
  await page.waitForFunction(() => window.__overboost?.mode === 'menu', null, { timeout: 120000 });
  await page.evaluate(() => window.__overboost.onAction('freeplay'));
  await page.waitForFunction(() => window.__overboost.mode === 'match');
  const seen = [];
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(1000);
    const st = await page.evaluate(() => { const a = window.__overboost; return `${a.settings.quality}@${Math.round(a.gfx.resolutionScale * 100)}%${a.governor.locked ? ' locked' : ''}`; });
    if (seen[seen.length - 1] !== st) seen.push(st);
  }
  const toast = await page.evaluate(() => document.getElementById('toast').textContent);
  console.log('states:', seen.join(' -> '));
  console.log('toast:', toast || '(none)');
  console.log('errors:', errs.length ? errs : 'none');
  await browser.close();
})();
