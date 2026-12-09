import * as THREE from 'three';
import { sound } from './sound.js';

// Lightweight, allocation-free visual effects shared by the whole game:
//  - pooled instanced particles (2 draw calls total)
//  - pooled lightning ribbons
//  - floating DOM texts projected from world space
//  - screen flash / camera shake / fever vignette

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

class ParticleLayer {
  constructor(scene, cap, material) {
    this.cap = cap;
    this.next = 0;
    this.active = 0;
    this.dirty = false;
    const geo = new THREE.IcosahedronGeometry(1, 0);
    geo.userData.shared = true;
    material.userData.shared = true;
    this.mesh = new THREE.InstancedMesh(geo, material, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.p = [];
    _s.set(0, 0, 0);
    _p.set(0, -50, 0);
    _m.compose(_p, _q.identity(), _s);
    for (let i = 0; i < cap; i++) {
      this.p.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0.1, g: 0, drag: 0 });
      this.mesh.setMatrixAt(i, _m);
      this.mesh.setColorAt(i, _c.set(0xffffff));
    }
    scene.add(this.mesh);
  }

  spawn(x, y, z, vx, vy, vz, size, life, gravity, color, drag = 0) {
    const i = this.next;
    this.next = (this.next + 1) % this.cap;
    const p = this.p[i];
    if (p.life <= 0) this.active++;
    p.life = life;
    p.max = life;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.size = size;
    p.g = gravity;
    p.drag = drag;
    this.mesh.setColorAt(i, _c.set(color));
    this.mesh.instanceColor.needsUpdate = true;
    this.dirty = true;
  }

  update(dt) {
    if (this.active === 0 && !this.dirty) return;
    let alive = 0;
    for (let i = 0; i < this.cap; i++) {
      const p = this.p[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        _s.set(0, 0, 0);
        _p.set(0, -50, 0);
        _m.compose(_p, _q.identity(), _s);
        this.mesh.setMatrixAt(i, _m);
        continue;
      }
      alive++;
      if (p.drag > 0) {
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k; p.vy *= k; p.vz *= k;
      }
      p.vy -= p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.2 && p.g > 0) { p.y = 0.2; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; }
      const t = p.life / p.max;
      const sz = p.size * Math.pow(t, 0.7);
      _s.set(sz, sz, sz);
      _p.set(p.x, p.y, p.z);
      _m.compose(_p, _q.identity(), _s);
      this.mesh.setMatrixAt(i, _m);
    }
    this.active = alive;
    this.dirty = alive > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

class Bolt {
  constructor(scene, points = 10) {
    this.n = points;
    this.life = 0;
    this.max = 0.3;
    this.jx = new Float32Array(points);
    this.jz = new Float32Array(points);
    this.layers = [];
    for (const [width, color, additive] of [[0.34, 0xfacc15, false], [0.11, 0xffffff, true]]) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points * 2 * 3), 3));
      const idx = [];
      for (let i = 0; i < points - 1; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      geo.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, // normal glow stays yellow on the bright sky
        side: THREE.DoubleSide,
        fog: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 6;
      scene.add(mesh);
      this.layers.push({ mesh, width, mat, baseColor: color });
    }
  }

  fire(from, to, camera, color, life) {
    this.life = life;
    this.max = life;
    const n = this.n;
    const jitter = 0.55;
    // one jitter set shared by both ribbons so the white core sits inside the glow
    for (let i = 0; i < n; i++) {
      this.jx[i] = Math.random() - 0.5;
      this.jz[i] = Math.random() - 0.5;
    }
    for (let li = 0; li < this.layers.length; li++) {
      const layer = this.layers[li];
      if (li === 0) layer.mat.color.set(color);
      layer.mesh.visible = true;
      const pos = layer.mesh.geometry.attributes.position;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        _v.lerpVectors(from, to, t);
        // same jitter for both layers (seeded by index) so core sits inside glow
        if (i > 0 && i < n - 1) {
          const amp = jitter * Math.sin(Math.PI * t);
          _v.x += this.jx[i] * amp * 2;
          _v.z += this.jz[i] * amp * 2;
        }
        // camera-facing ribbon
        _v2.copy(camera.position).sub(_v);
        const next = i < n - 1 ? i + 1 : i;
        const prev = i > 0 ? i - 1 : i;
        _p.lerpVectors(from, to, next / (n - 1)).sub(_s.lerpVectors(from, to, prev / (n - 1)));
        _p.cross(_v2).normalize().multiplyScalar(layer.width * 0.5);
        pos.setXYZ(i * 2, _v.x - _p.x, _v.y - _p.y, _v.z - _p.z);
        pos.setXYZ(i * 2 + 1, _v.x + _p.x, _v.y + _p.y, _v.z + _p.z);
      }
      pos.needsUpdate = true;
    }
  }

  update(dt) {
    if (this.life <= 0) return;
    this.life -= dt;
    if (this.life <= 0) {
      for (const l of this.layers) { l.mesh.visible = false; l.mat.opacity = 0; }
      return;
    }
    const k = this.life / this.max;
    // flicker then fade
    const flick = 0.75 + 0.25 * Math.sin(this.life * 120);
    for (const l of this.layers) l.mat.opacity = Math.min(1, k * 1.4) * flick;
  }
}

class FX {
  init(scene, camera) {
    this.scene = scene;
    this.camera = camera;

    this.glow = new ParticleLayer(scene, 700, new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.solid = new ParticleLayer(scene, 300, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9 }));

    this.bolts = Array.from({ length: 14 }, () => new Bolt(scene));
    this.boltNext = 0;

    // DOM layers
    this.layer = document.createElement('div');
    this.layer.id = 'fx-layer';
    document.body.appendChild(this.layer);
    this.flashEl = document.createElement('div');
    this.flashEl.className = 'fx-flash';
    document.body.appendChild(this.flashEl);
    this.vignette = document.createElement('div');
    this.vignette.className = 'fever-vignette';
    document.body.appendChild(this.vignette);

    this.texts = [];
    this.freeTexts = [];
    this.shakeAmp = 0;
    this.shakeT = 0;
    this.shakeDur = 0;
    this.shakeOffset = new THREE.Vector3();
    this.feverOn = false;
  }

  // ---------- particles ----------
  burst(pos, { count = 8, color = 0xffffff, speed = 3, size = 0.12, life = 0.5, gravity = 6, up = 1.2, glow = true } = {}) {
    const layer = glow ? this.glow : this.solid;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - b * b);
      const sp = speed * (0.45 + Math.random() * 0.7);
      layer.spawn(
        pos.x, pos.y, pos.z,
        Math.cos(a) * r * sp, Math.abs(b) * sp * up + sp * 0.25, Math.sin(a) * r * sp,
        size * (0.7 + Math.random() * 0.6), life * (0.7 + Math.random() * 0.6), gravity, color, 0.6
      );
    }
  }

  trail(pos, color) {
    this.glow.spawn(pos.x, pos.y, pos.z, 0, 0, 0, 0.1, 0.22, 0, color);
  }

  dust(pos, count = 10) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const sp = 1.2 + Math.random() * 1.2;
      this.solid.spawn(pos.x + Math.cos(a) * 0.4, 0.3, pos.z + Math.sin(a) * 0.4,
        Math.cos(a) * sp, 0.5 + Math.random() * 0.8, Math.sin(a) * sp,
        0.2 + Math.random() * 0.12, 0.55 + Math.random() * 0.25, -0.4, 0xe2d6b8, 2.2);
    }
  }

  coins(pos, count = 5) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 1.8;
      this.solid.spawn(pos.x, pos.y + 0.5, pos.z,
        Math.cos(a) * sp, 4 + Math.random() * 3, Math.sin(a) * sp,
        0.15, 0.9 + Math.random() * 0.3, 14, 0xfacc15, 0);
    }
  }

  // ---------- lightning ----------
  bolt(from, to, color = 0xfacc15, life = 0.3) {
    const b = this.bolts[this.boltNext];
    this.boltNext = (this.boltNext + 1) % this.bolts.length;
    b.fire(from, to, this.camera, color, life);
  }

  // ---------- floating text ----------
  floatText(pos, text, kind = 'dmg') {
    const isDmg = kind.startsWith('dmg');
    if (this.texts.length >= 28 && isDmg) return;
    let el = this.freeTexts.pop();
    if (!el) {
      el = document.createElement('div');
      this.layer.appendChild(el);
    }
    el.className = `float-text ${kind}`;
    el.textContent = text;
    el.style.display = 'block';
    this.texts.push({
      el,
      pos: pos.clone(),
      t: 0,
      dur: isDmg ? (kind === 'dmg big' ? 1.0 : 0.8) : 1.15,
      rise: isDmg ? (kind === 'dmg big' ? 1.9 : 1.4) : 1.8,
      ox: (Math.random() - 0.5) * 22,
    });
  }

  // Gold coins that fly from a world position to the HUD gold counter.
  coinFly(pos, count = 3) {
    const target = document.querySelector('.hud-stat.gold');
    if (!target) return;
    if (!this.flyActive) this.flyActive = 0;
    const room = 30 - this.flyActive;
    if (room <= 0) return;
    this.camera.updateMatrixWorld();
    _v.copy(pos);
    _v.y += 0.8;
    _v.project(this.camera);
    const sx = (_v.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-_v.y * 0.5 + 0.5) * window.innerHeight;
    const tr = target.getBoundingClientRect();
    const tx = tr.left + tr.width * 0.15;
    const ty = tr.top + tr.height / 2;
    const n = Math.min(count, room);
    for (let i = 0; i < n; i++) {
      const el = document.createElement('div');
      el.className = 'fly-coin';
      this.layer.appendChild(el);
      this.flyActive++;
      const jx = (Math.random() - 0.5) * 50;
      const midX = sx + (tx - sx) * 0.35 + jx;
      const midY = Math.min(sy, ty) - 60 - Math.random() * 40;
      const anim = el.animate([
        { transform: `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(0.5)`, opacity: 1 },
        { transform: `translate(${midX}px, ${midY}px) translate(-50%, -50%) scale(1.1)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${tx}px, ${ty}px) translate(-50%, -50%) scale(0.6)`, opacity: 0.9 },
      ], { duration: 650 + Math.random() * 150, delay: i * 55, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'backwards' });
      anim.onfinish = () => {
        el.remove();
        this.flyActive--;
        if (i === n - 1) {
          sound.playCoin();
          target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 220 });
        }
      };
    }
  }

  // ---------- screen effects ----------
  flash(color = '#ffffff', duration = 260, opacity = 0.7) {
    this.flashEl.style.background = color;
    this.flashEl.animate([{ opacity }, { opacity: 0 }], { duration, easing: 'ease-out' });
  }

  shake(amp = 0.2, duration = 0.35) {
    const k = this.shakeDur > 0 ? this.shakeT / this.shakeDur : 0;
    if (amp < this.shakeAmp * k * k) return; // don't let a small shake cut a bigger one short
    this.shakeAmp = amp;
    this.shakeT = duration;
    this.shakeDur = duration;
  }

  setFever(on) {
    if (on === this.feverOn) return;
    this.feverOn = on;
    this.vignette.classList.toggle('on', on);
  }

  // Camera shake is applied as a temporary offset: remove before controls.update(), apply before render.
  removeShake() {
    this.camera.position.sub(this.shakeOffset);
    this.shakeOffset.set(0, 0, 0);
  }

  applyShake(dt) {
    if (this.shakeT <= 0) return;
    this.shakeT = Math.max(0, this.shakeT - dt);
    const k = this.shakeT / this.shakeDur;
    const a = this.shakeAmp * k * k;
    this.shakeOffset.set((Math.random() - 0.5) * a * 2, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a * 2);
    this.camera.position.add(this.shakeOffset);
  }

  // ---------- per frame ----------
  update(dt) {
    this.glow.update(dt);
    this.solid.update(dt);
    for (const b of this.bolts) b.update(dt);

    if (this.texts.length) {
      this.camera.updateMatrixWorld();
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (let i = this.texts.length - 1; i >= 0; i--) {
        const t = this.texts[i];
        t.t += dt;
        const p = t.t / t.dur;
        if (p >= 1) {
          t.el.style.display = 'none';
          this.freeTexts.push(t.el);
          this.texts.splice(i, 1);
          continue;
        }
        const ease = 1 - (1 - p) * (1 - p);
        _v.copy(t.pos);
        _v.y += t.rise * ease + 0.6;
        _v.project(this.camera);
        const x = (_v.x * 0.5 + 0.5) * w + t.ox;
        const y = (-_v.y * 0.5 + 0.5) * h;
        const pop = p < 0.15 ? 0.6 + (p / 0.15) * 0.6 : 1.2 - Math.min(0.2, (p - 0.15) * 0.5);
        t.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${pop})`;
        t.el.style.opacity = String(p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4);
      }
    }
  }
}

export const fx = new FX();
