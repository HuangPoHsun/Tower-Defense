import * as THREE from 'three';

// Per-map atmosphere: embers/smoke (volcano), drifting dust (canyon), pollen (grass),
// swaying flowers & trees, and grass/shrub/ash tufts along both edges of the road.

function makeDotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const MAP_AMBIENCE = {
  grass: {
    tuft: [0x5aa03c, 0x74b84a, 0x4a8a30],
    sets: [
      { count: 28, color: 0xfef9c3, size: 0.16, opacity: 0.85, additive: true, y: [0.5, 2.6], rise: [-0.05, 0.12], drift: 0.35, wobble: 0.5 },
    ],
  },
  canyon: {
    tuft: [0xb08a4a, 0x8f6d35, 0xc9a35e],
    sets: [
      { count: 70, color: 0xe7c48a, size: 0.55, opacity: 0.28, additive: false, y: [0.3, 3.2], rise: [0, 0.05], drift: 0, wobble: 0.3, wind: [1.4, 3.2] },
    ],
  },
  volcano: {
    tuft: [0x2b2a2a, 0x3d3a38, 0x52302a],
    pathGlow: true,
    sets: [
      { count: 80, color: 0xfb923c, size: 0.2, opacity: 0.95, additive: true, y: [0.2, 9], rise: [0.8, 1.9], drift: 0.2, wobble: 0.8, respawn: true },
      { count: 22, color: 0x3a3a3a, size: 2.0, opacity: 0.22, additive: false, y: [0.5, 10], rise: [0.4, 0.8], drift: 0.15, wobble: 0.4, respawn: true },
    ],
  },
};

export function createAmbient(scene) {
  const group = new THREE.Group();
  scene.add(group);
  const dotTex = makeDotTexture();

  let sways = [];
  let pulses = [];
  let systems = [];
  let tufts = null;
  let pathMat = null;
  let glow = false;
  let t = 0;

  function clear() {
    for (const s of systems) {
      group.remove(s.points);
      s.points.geometry.dispose();
      s.points.material.dispose();
    }
    systems = [];
    if (tufts) {
      group.remove(tufts);
      tufts.geometry.dispose();
      tufts.material.dispose();
      tufts = null;
    }
    sways = [];
    pulses = [];
    pathMat = null;
    glow = false;
  }

  function addSystem(cfg, area) {
    const n = cfg.count;
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    const phase = new Float32Array(n);
    const [y0, y1] = cfg.y;
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * area;
      pos[i * 3 + 1] = y0 + Math.random() * (y1 - y0);
      pos[i * 3 + 2] = (Math.random() - 0.5) * area;
      vel[i * 3 + 1] = cfg.rise[0] + Math.random() * (cfg.rise[1] - cfg.rise[0]);
      vel[i * 3] = cfg.wind ? cfg.wind[0] + Math.random() * (cfg.wind[1] - cfg.wind[0]) : (Math.random() - 0.5) * cfg.drift;
      vel[i * 3 + 2] = (Math.random() - 0.5) * cfg.drift;
      phase[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: dotTex,
      color: cfg.color,
      size: cfg.size,
      transparent: true,
      opacity: cfg.opacity,
      depthWrite: false,
      blending: cfg.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      sizeAttenuation: true,
      fog: false,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 4;
    group.add(points);
    systems.push({ points, pos, vel, phase, cfg, area, n });
  }

  function addTufts(layout, gridToWorld, tileSize, colors) {
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const spots = [];
    const rows = layout.length;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < layout[r].length; c++) {
        if (layout[r][c] !== 1) continue;
        const center = gridToWorld(r, c);
        for (const [dr, dc] of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nc < 0 || nr >= rows || nc >= layout[r].length) continue;
          const kind = layout[nr][nc];
          if (kind === 1 || kind === 2) continue;
          // 4 tufts along the shared edge, nudged a little into the neighbouring tile
          for (let k = 0; k < 4; k++) {
            const along = ((k + 0.5) / 4 - 0.5) * tileSize * 0.92 + (Math.random() - 0.5) * 0.18;
            const out = tileSize / 2 + 0.05 + Math.random() * 0.16;
            const x = center.x + (dc !== 0 ? dc * out : along);
            const z = center.z + (dr !== 0 ? dr * out : along);
            spots.push([x, z]);
          }
        }
      }
    }
    if (!spots.length) return;
    const geo = new THREE.ConeGeometry(0.06, 0.3, 4);
    geo.translate(0, 0.15, 0);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
    const inst = new THREE.InstancedMesh(geo, mat, spots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const sc = new THREE.Vector3();
    const col = new THREE.Color();
    spots.forEach(([x, z], i) => {
      const h = 0.7 + Math.random() * 0.9;
      e.set((Math.random() - 0.5) * 0.35, Math.random() * Math.PI, (Math.random() - 0.5) * 0.35);
      q.setFromEuler(e);
      sc.set(0.8 + Math.random() * 0.6, h, 0.8 + Math.random() * 0.6);
      m.compose(new THREE.Vector3(x, 0.19, z), q, sc);
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, col.set(colors[i % colors.length]));
    });
    inst.receiveShadow = true;
    group.add(inst);
    tufts = inst;
  }

  return {
    // Called by loadMap() after the tiles are rebuilt
    // Call at the start of loadMap(): drops the previous map's particles, tufts and sway targets
    reset() {
      clear();
    },

    setMap(mapId, { layout, gridToWorld, tileSize, pathMaterial }) {
      const cfg = MAP_AMBIENCE[mapId] || MAP_AMBIENCE.grass;
      for (const set of cfg.sets) addSystem(set, 22);
      addTufts(layout, gridToWorld, tileSize, cfg.tuft);
      if (cfg.pathGlow && pathMaterial) {
        pathMat = pathMaterial;
        glow = true;
        pathMat.emissive = new THREE.Color(0xe8420f);
      }
    },

    addSway(obj, amp) {
      sways.push({ obj, amp, phase: Math.random() * Math.PI * 2 });
    },

    addPulse(obj, dirX = 0, dirZ = 1) {
      pulses.push({
        obj,
        dirX,
        dirZ,
        baseX: obj.position.x,
        baseY: obj.position.y,
        baseZ: obj.position.z,
      });
    },

    update(dt) {
      t += dt;

      for (const s of systems) {
        const { pos, vel, phase, cfg, area, n } = s;
        const half = area / 2;
        const [y0, y1] = cfg.y;
        for (let i = 0; i < n; i++) {
          const i3 = i * 3;
          pos[i3] += (vel[i3] + Math.sin(t * 1.3 + phase[i]) * cfg.wobble * 0.4) * dt;
          pos[i3 + 1] += vel[i3 + 1] * dt + Math.sin(t * 1.9 + phase[i]) * cfg.wobble * 0.15 * dt;
          pos[i3 + 2] += (vel[i3 + 2] + Math.cos(t * 1.1 + phase[i]) * cfg.wobble * 0.4) * dt;
          if (pos[i3] > half) pos[i3] = -half;
          else if (pos[i3] < -half) pos[i3] = half;
          if (pos[i3 + 2] > half) pos[i3 + 2] = -half;
          else if (pos[i3 + 2] < -half) pos[i3 + 2] = half;
          if (pos[i3 + 1] > y1) {
            pos[i3 + 1] = cfg.respawn ? y0 : y0 + (y1 - y0) * 0.1;
            if (cfg.respawn) {
              pos[i3] = (Math.random() - 0.5) * area * 0.8;
              pos[i3 + 2] = (Math.random() - 0.5) * area * 0.8;
            }
          } else if (pos[i3 + 1] < y0) {
            pos[i3 + 1] = y1;
          }
        }
        s.points.geometry.attributes.position.needsUpdate = true;
      }

      for (const s of sways) {
        if (!s.obj.parent) continue;
        s.obj.rotation.z = Math.sin(t * 1.5 + s.phase) * s.amp;
        s.obj.rotation.x = Math.cos(t * 1.2 + s.phase) * s.amp * 0.6;
      }

      for (const p of pulses) {
        if (!p.obj.parent) continue;
        const slide = Math.sin(t * 3.2) * 0.22;
        const bob = Math.sin(t * 4.5) * 0.08;
        p.obj.position.set(p.baseX + p.dirX * slide, p.baseY + bob, p.baseZ + p.dirZ * slide);
      }

      if (glow && pathMat) {
        pathMat.emissiveIntensity = 0.1 + 0.07 * Math.sin(t * 1.8) + 0.03 * Math.sin(t * 5.3);
      }
    },
  };
}
