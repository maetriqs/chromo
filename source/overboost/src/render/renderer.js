// By The_headphones
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';

// maxDpr caps the device pixel ratio, bloomScale is the bloom pass's internal
// resolution relative to the screen (it is a blur, so it barely shows).
// FXAA is one cheap full-screen pass; multisampling is kept for Ultra only.
export const QUALITY_PRESETS = {
  low: { maxDpr: 1, scale: 0.75, shadows: 0, pcf: false, bloom: false, bloomScale: 0, msaa: 0 },
  medium: { maxDpr: 1, scale: 1, shadows: 1024, pcf: true, bloom: true, bloomScale: 0.25, msaa: 0, fxaa: true },
  high: { maxDpr: 1.25, scale: 1, shadows: 2048, pcf: true, bloom: true, bloomScale: 0.35, msaa: 0, fxaa: true },
  ultra: { maxDpr: 2, scale: 1, shadows: 2048, pcf: true, bloom: true, bloomScale: 0.5, msaa: 4, fxaa: false },
};

export const RESOLUTION_OPTIONS = { auto: 1, full: 1, '85': 0.85, '70': 0.7, '50': 0.5 };

export class GameRenderer {
  constructor(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1500);
    this.preset = QUALITY_PRESETS.high;
    this.composer = null;
    this.bloom = null;
    this.keyLight = null;
    this.onResize = null;
    this.width = 1;
    this.height = 1;
    this.resolutionScale = 1; // dynamic (auto) or fixed user choice, multiplies the preset's DPR
  }

  setKeyLight(light) {
    this.keyLight = light;
  }

  basePixelRatio() {
    const p = this.preset;
    return Math.min(window.devicePixelRatio || 1, p.maxDpr) * p.scale;
  }

  setQuality(name) {
    const p = QUALITY_PRESETS[name] || QUALITY_PRESETS.high;
    this.preset = p;
    this.qualityName = name;
    const r = this.renderer;
    r.shadowMap.type = p.pcf ? THREE.PCFShadowMap : THREE.BasicShadowMap;
    if (this.keyLight) {
      const L = this.keyLight;
      L.castShadow = p.shadows > 0;
      if (p.shadows > 0 && L.shadow.mapSize.x !== p.shadows) {
        L.shadow.mapSize.set(p.shadows, p.shadows);
        if (L.shadow.map) { L.shadow.map.dispose(); L.shadow.map = null; }
      }
    }
    this.buildComposer();
    this.resize();
  }

  /** Changes the render resolution without touching the rest of the preset. */
  setResolutionScale(s) {
    const v = Math.max(0.4, Math.min(1, s));
    if (Math.abs(v - this.resolutionScale) < 0.005) return;
    this.resolutionScale = v;
    this.resize();
  }

  buildComposer() {
    if (this.composer) {
      this.composer.renderTarget1.dispose();
      this.composer.renderTarget2.dispose();
      this.bloom?.dispose();
      this.composer = null;
      this.bloom = null;
    }
    if (!this.preset.bloom) return;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: THREE.HalfFloatType, samples: this.preset.msaa,
    });
    const composer = new EffectComposer(this.renderer, rt);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const k = this.preset.bloomScale * 2; // UnrealBloomPass already halves internally
    const bloom = new UnrealBloomPass(new THREE.Vector2(size.x * k, size.y * k), 0.55, 0.42, 0.9);
    const setSize = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => setSize(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)));
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    if (this.preset.fxaa) composer.addPass(new FXAAPass()); // after tone mapping, on display colours
    this.bloom = bloom;
    this.composer = composer;
  }

  resize() {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.basePixelRatio() * this.resolutionScale);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    this.onResize?.();
  }

  get drawingHeight() {
    return this.height * this.renderer.getPixelRatio();
  }

  /**
   * Compiles every material in the scene, including objects that are hidden
   * right now (boost flames, explosion shells), so they don't stall the first
   * frame they appear in.
   */
  async warmUp() {
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    try {
      const parallel = this.renderer.extensions.has('KHR_parallel_shader_compile');
      if (parallel) await this.renderer.compileAsync(this.scene, this.camera);
      else this.renderer.compile(this.scene, this.camera);
    } finally {
      for (const o of hidden) o.visible = false;
    }
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}

/**
 * Dynamic resolution: judges the frame rate per half-second window by the mean
 * frame time with the slowest 5% of frames dropped (lone hitches don't count,
 * but a GPU stuck between 60 and 30 fps under vsync still shows up), lowers the render scale when the GPU can't keep
 * up, and creeps back up when there is headroom. A ceiling that relaxes slowly
 * stops it from bouncing between two sizes.
 */
export class ResolutionGovernor {
  constructor() {
    this.min = 0.5;
    this.reset();
  }

  reset() {
    this.scale = 1;
    this.ceiling = 1;
    this.fps = 0;
    this.slowWindows = 0;
    this.winT = 0;
    this.win = [];
    this.cooldown = 2;
    this.good = 0;
    this.slowAtFloor = 0;
    this.fpsAtDrop = 0;
    this.noGain = 0;
    this.locked = false; // frame rate is capped (battery saver, 30/50 Hz screen): leave resolution alone
  }

  /**
   * Returns 'changed' when the scale moved, 'down-quality' when a cheaper preset is needed,
   * 'locked-slow' when resolution doesn't help but the game is still slow.
   * While a cheaper preset exists we only go down to 70% resolution before asking for it.
   */
  update(dt, canDropQuality = true) {
    if (this.locked || dt <= 0 || dt > 1) return null; // tab switch or a long stall
    this.cooldown -= dt;
    this.winT += dt;
    this.win.push(dt);
    if (this.winT < 0.5) return null;
    this.win.sort((a, b) => a - b);
    const keep = Math.max(1, Math.ceil(this.win.length * 0.95));
    let sum = 0;
    for (let i = 0; i < keep; i++) sum += this.win[i];
    const windowFps = keep / sum;
    const span = this.winT;
    this.winT = 0;
    this.win.length = 0;
    this.fps = this.fps ? this.fps * 0.5 + windowFps * 0.5 : windowFps;
    this.slowWindows = windowFps < 54 ? this.slowWindows + 1 : 0;
    if (this.cooldown > 0) return null;
    const fps = this.fps;
    const floor = canDropQuality ? 0.7 : this.min;

    // Did the last drop actually help? If not, something other than pixels limits us.
    if (this.fpsAtDrop) {
      if (fps < this.fpsAtDrop * 1.02) this.noGain++; else this.noGain = 0;
      this.fpsAtDrop = 0;
      if (this.noGain >= 3) return this.lock(fps);
    }
    if (fps < 54 && this.slowWindows >= 2 && this.scale > floor + 1e-3) {
      const step = fps < 32 ? 0.15 : 0.08;
      this.ceiling = Math.max(floor, this.scale - 0.04);
      this.scale = Math.max(floor, this.scale - step);
      return this.changed(fps);
    }
    if (fps < 52 && this.scale <= floor + 1e-3) {
      // Dropping resolution twice bought nothing: the frame rate is capped, not
      // GPU-bound. Go back to full resolution and stop adjusting.
      if (this.noGain >= 2) return this.lock(fps);
      this.slowAtFloor += span;
      if (canDropQuality && this.slowAtFloor >= 3) {
        this.slowAtFloor = 0;
        this.cooldown = 3;
        return 'down-quality';
      }
    } else {
      this.slowAtFloor = 0;
    }
    if (fps > 58) {
      this.good += span;
      if (this.good > 6) this.ceiling = Math.min(1, this.ceiling + 0.05);
      if (this.good > 2.5 && this.scale < this.ceiling) {
        this.scale = Math.min(this.ceiling, this.scale + 0.05);
        this.good = 0;
        this.fps = 0;
        this.cooldown = 1.5;
        return 'changed';
      }
    } else {
      this.good = 0;
    }
    return null;
  }

  /** Resolution isn't what limits us: restore it and stop. 'locked-slow' if it is still slow. */
  lock(fps) {
    this.locked = true;
    this.scale = 1;
    return fps < 40 ? 'locked-slow' : 'changed';
  }

  changed(fps) {
    this.fpsAtDrop = fps;
    this.fps = 0; // judge the new size on fresh frames only
    this.cooldown = 1.2;
    this.good = 0;
    return 'changed';
  }
}
