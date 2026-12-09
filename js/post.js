import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Optional "high quality" mode: bloom on emissive things (crystals, lava, lightning, fever glow),
// sharper pixel ratio and bigger shadow map. "Low" renders straight to the screen.

const STORAGE_KEY = 'td-quality';

export function detectDefaultQuality() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'high' || saved === 'low') return saved;
  } catch (e) { /* storage may be unavailable */ }
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return coarse ? 'low' : 'high';
}

export function createPost(renderer, scene, camera, dirLight) {
  let composer = null;
  let bloom = null;
  let level = 'low';

  function build() {
    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(pr);
    composer.setSize(size.x, size.y);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.5, 0.55, 0.96);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  function setShadowSize(px) {
    if (dirLight.shadow.mapSize.x === px) return;
    dirLight.shadow.mapSize.set(px, px);
    if (dirLight.shadow.map) {
      dirLight.shadow.map.dispose();
      dirLight.shadow.map = null;
    }
  }

  function setQuality(next) {
    level = next;
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(Math.min(dpr, level === 'high' ? 2 : 1.5));
    setShadowSize(level === 'high' ? 2048 : 1024);
    if (level === 'high') {
      if (!composer) build();
      else {
        composer.setPixelRatio(renderer.getPixelRatio());
        composer.setSize(window.innerWidth, window.innerHeight);
      }
    } else if (composer) {
      composer.dispose();
      composer = null;
      bloom = null;
    }
    try { localStorage.setItem(STORAGE_KEY, level); } catch (e) { /* ignore */ }
  }

  window.addEventListener('resize', () => {
    if (composer) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(window.innerWidth, window.innerHeight);
    }
  });

  return {
    get level() { return level; },
    setQuality,
    render() {
      if (composer) composer.render();
      else renderer.render(scene, camera);
    },
  };
}
