// By The_headphones
// Checks the dynamic-resolution governor against simulated machines.
import { ResolutionGovernor } from '../src/render/renderer.js';

let failed = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${info}`); if (!ok) failed++; };

// fpsAt(scale, quality) -> frame rate the "GPU" delivers; returns final state after `seconds`.
function run(fpsAt, seconds, startQuality = 2) {
  const g = new ResolutionGovernor();
  let quality = startQuality; // 0 low .. 3 ultra
  let t = 0, drops = 0, changes = 0;
  const history = [];
  while (t < seconds) {
    const dt = 1 / fpsAt(g.scale, quality);
    const r = g.update(dt, quality > 0);
    if (r === 'changed' || r === 'locked-slow') changes++;
    if (r === 'down-quality') { quality--; drops++; g.reset(); }
    t += dt;
    history.push(1 / dt);
  }
  const tail = history.slice(-Math.floor(history.length / 5));
  return { scale: g.scale, quality, drops, changes, locked: g.locked, fps: tail.reduce((a, b) => a + b, 0) / tail.length };
}

// Pixel-bound GPU: 36 fps at full res on High, cost scales with pixel count; each preset step is 35% cheaper.
const gpu = (scale, q) => Math.min(60, 36 / (scale * scale) / Math.pow(0.65, 2 - q));
let r = run(gpu, 60);
check('slow GPU reaches a smooth frame rate', r.fps >= 55, `fps ${r.fps.toFixed(1)} scale ${r.scale.toFixed(2)} quality ${r.quality} drops ${r.drops}`);
check('slow GPU settles (no endless flipping)', r.changes < 25, `${r.changes} scale changes in 60 s`);

// Very weak GPU: 14 fps at full res on High.
r = run((s, q) => Math.min(60, 14 / (s * s) / Math.pow(0.65, 2 - q)), 90);
check('very weak GPU steps down presets', r.quality < 2 && r.fps >= 45, `fps ${r.fps.toFixed(1)} scale ${r.scale.toFixed(2)} quality ${r.quality} drops ${r.drops}`);

// Frame rate capped at 30 (battery saver): lowering resolution doesn't help, so stop touching it.
r = run(() => 30, 40);
check('30 fps cap is detected and left alone', r.locked && r.scale === 1 && r.quality === 2, `locked ${r.locked} scale ${r.scale} quality ${r.quality}`);

// Fast machine: never changes anything.
r = run(() => 60, 30);
check('fast machine keeps full resolution', r.scale === 1 && r.changes === 0 && r.quality === 2, `scale ${r.scale} changes ${r.changes}`);

// Healthy 60 Hz machine with realistic frame-time jitter and an occasional hitch.
let seed = Number(process.env.SEED || 1);
const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
r = run(() => { const n = noise(); return n < 0.01 ? 20 : 1 / (1 / 60 + (n - 0.5) * 0.004); }, 60);
check('jittery 60 Hz machine untouched', r.scale === 1 && r.changes === 0, `scale ${r.scale} changes ${r.changes}`);

// GPU-bound under vsync: frames come out at 16.7 or 33.3 ms (about 45 fps on average).
r = run((scale, q) => {
  const slowShare = Math.max(0, Math.min(1, scale * scale * 0.75 * Math.pow(0.65, 2 - q) - 0.15));
  return noise() < slowShare ? 30 : 60;
}, 60);
check('vsync-quantized slow GPU is detected', r.fps > 54, `scale ${r.scale.toFixed(2)} quality ${r.quality} fps ${r.fps.toFixed(1)}`);

// 144 Hz monitor, plenty of headroom
r = run(() => 144, 20);
check('high refresh rate untouched', r.scale === 1 && r.changes === 0, `scale ${r.scale}`);

process.exit(failed ? 1 : 0);
