import * as THREE from 'three';
import { cloneModel, tintModel, disposeObject } from './models.js';

// Everything that makes the board feel like part of a world instead of a slab in the sky:
//  - floating islets + a sea of clouds around the island (per-map theme)
//  - the castle beacon: glow ring, waving flag and a hit reaction

const THEMES = {
  grass: {
    top: 0x6dbb4e, rock: 0x8b7b6a, cloud: 0xffffff,
    decor: ['tree_large', 'tree_single_a', 'tree_small', 'tree_b_small'], decorTint: null, decorScale: 1, lava: false,
  },
  canyon: {
    top: 0xd9ac6a, rock: 0xa4623a, cloud: 0xffecc8,
    decor: ['rock_large', 'rock_d', 'rock_small'], decorTint: 0xe0b98a, decorScale: 2.4, lava: false,
  },
  volcano: {
    top: 0x3b3431, rock: 0x241f1d, cloud: 0xd08a66,
    decor: ['rock_d', 'rock_large', 'rock_small'], decorTint: 0x6b625e, decorScale: 2.4, lava: true,
  },
};

// x, y (top surface), z, size — arranged around all 4 sides (360°) of the board
const ISLETS = [
  // North (-Z)
  [-15, -1.4, -13.5, 1.0], [-7.5, -2.1, -17, 0.8], [4.5, -1.8, -17.5, 1.1], [13.5, -1.3, -14.5, 0.9],
  [0, -3.4, -23, 1.3], [-12.5, -3.0, -21.5, 1.1], [12, -3.0, -21, 1.0],
  // West (-X) & East (+X)
  [-17.5, -2.0, -2.5, 1.0], [-16.5, -1.7, 6.5, 0.8], [17, -2.0, -3.5, 1.0], [17.5, -1.8, 5.5, 0.8],
  [-21.5, -2.9, 1.5, 1.1], [21.5, -2.8, 1.0, 1.1],
  // South (+Z)
  [-14.5, -1.5, 14.0, 0.95], [-6.5, -2.0, 17.5, 0.85], [5.5, -1.7, 17.0, 1.05], [14.5, -1.4, 14.0, 0.95],
  [0, -3.3, 22.5, 1.25], [-12, -2.9, 21.0, 1.05], [12.5, -3.1, 21.5, 1.0],
];

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noShadow(obj) {
  obj.traverse((o) => {
    if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; }
  });
  return obj;
}

export function createWorld(scene) {
  const group = new THREE.Group();
  scene.add(group);

  let clouds = [];
  let castle = null; // { model, basePos, ring, ringMat, flag, flagBase, t, hit }
  let time = 0;

  function clear() {
    for (const child of [...group.children]) {
      group.remove(child);
      if (child.isInstancedMesh) {
        child.geometry.dispose();
        child.material.dispose();
        child.dispose();
      } else {
        disposeObject(child);
      }
    }
    clouds = [];
  }

  function buildIslets(theme, rand) {
    const n = ISLETS.length;
    const rockGeo = new THREE.ConeGeometry(1, 1, 6, 1);
    rockGeo.rotateX(Math.PI); // apex points down
    const topGeo = new THREE.CylinderGeometry(1, 0.92, 1, 6, 1);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const topMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, n);
    const tops = new THREE.InstancedMesh(topGeo, topMat, n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    const lavaPositions = [];

    ISLETS.forEach(([x, y, z, s], i) => {
      const r = 2.3 * s;
      const h = (2.6 + rand() * 1.4) * s;
      const yaw = rand() * Math.PI;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      m.compose(new THREE.Vector3(x, y - 0.35 - h / 2, z), q, new THREE.Vector3(r * 0.95, h, r * 0.95));
      rocks.setMatrixAt(i, m);
      rocks.setColorAt(i, c.setHex(theme.rock).multiplyScalar(0.85 + rand() * 0.3));
      m.compose(new THREE.Vector3(x, y - 0.175, z), q, new THREE.Vector3(r, 0.35, r));
      tops.setMatrixAt(i, m);
      tops.setColorAt(i, c.setHex(theme.top).multiplyScalar(0.88 + rand() * 0.24));

      // decorations standing on the islet top
      const count = 1 + Math.floor(rand() * 2);
      for (let k = 0; k < count; k++) {
        const key = theme.decor[Math.floor(rand() * theme.decor.length)];
        const model = cloneModel(key, (0.8 + rand() * 0.5) * s * theme.decorScale);
        if (!model) continue;
        if (theme.decorTint) tintModel(model, theme.decorTint);
        const a = rand() * Math.PI * 2;
        const d = rand() * r * 0.5;
        model.position.set(x + Math.cos(a) * d, y, z + Math.sin(a) * d);
        model.rotation.y = rand() * Math.PI * 2;
        group.add(noShadow(model));
      }
      if (theme.lava) lavaPositions.push([x, y, z, r]);
    });
    group.add(rocks, tops);

    if (theme.lava) {
      // glowing lava pools on the dark islets (feeds the bloom pass in high quality)
      const lavaGeo = new THREE.CylinderGeometry(1, 1, 0.06, 7);
      const lavaMat = new THREE.MeshStandardMaterial({ color: 0xff7a2a, emissive: 0xff4d12, emissiveIntensity: 1.5, roughness: 0.5 });
      const lava = new THREE.InstancedMesh(lavaGeo, lavaMat, lavaPositions.length);
      lavaPositions.forEach(([x, y, z, r], i) => {
        m.compose(new THREE.Vector3(x + r * 0.25, y + 0.02, z - r * 0.2), q.identity(), new THREE.Vector3(r * 0.42, 1, r * 0.34));
        lava.setMatrixAt(i, m);
      });
      group.add(lava);
    }
  }

  function buildClouds(theme, rand) {
    for (let i = 0; i < 24; i++) {
      const key = rand() < 0.65 ? 'cloud_big' : 'cloud_small';
      const s = 2.4 + rand() * 2.2;
      const cloud = cloneModel(key, s);
      if (!cloud) continue;
      tintModel(cloud, theme.cloud);
      const angle = (i / 24) * Math.PI * 2 + rand() * 0.3;
      const dist = 16 + rand() * 18;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      cloud.position.set(x, -4.4 - rand() * 3.4, z);
      cloud.rotation.y = rand() * Math.PI * 2;
      group.add(noShadow(cloud));
      clouds.push({ mesh: cloud, speed: 0.15 + rand() * 0.25 });
    }
  }

  function setMap(mapId) {
    clear();
    castle = null;
    const theme = THEMES[mapId] || THEMES.grass;
    const rand = mulberry32(mapId === 'canyon' ? 202 : mapId === 'volcano' ? 303 : 101);
    buildIslets(theme, rand);
    buildClouds(theme, rand);
  }

  // Called by scene.js right after the castle model is placed on the map.
  function setCastle(model, pos, mapGroup) {
    let flag = null;
    let flagBase = null;
    let arrow = null;
    let arrowBaseY = 4.92;
    if (model && model.userData.isGlbCastle) {
      // The model is ~4 units tall in its own space; the flag lives in that space.
      const top = 3.98;
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.8, 6),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.7, roughness: 0.3 })
      );
      pole.position.set(0, top + 0.4, 0);
      const flagGeo = new THREE.PlaneGeometry(0.6, 0.36, 8, 2);
      flagGeo.translate(0.3, 0, 0);
      flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({
        color: 0xe11d48, emissive: 0x9f1239, emissiveIntensity: 0.35, side: THREE.DoubleSide, roughness: 0.6,
      }));
      flag.position.set(0.03, top + 0.62, 0);
      flagBase = Float32Array.from(flagGeo.attributes.position.array);
      model.add(pole, flag);

      // Golden downward-pointing bobbing arrow to hint that the castle is clickable
      arrow = new THREE.Group();
      const arrowMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xd97706,
        emissiveIntensity: 0.45,
        metalness: 0.35,
        roughness: 0.28,
      });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.58, 8), arrowMat);
      cone.rotation.x = Math.PI; // point downward
      cone.position.y = 0.29;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.6, 8), arrowMat);
      shaft.position.y = 0.88;
      cone.castShadow = false;
      shaft.castShadow = false;
      arrow.add(cone, shaft);
      arrow.position.set(0, arrowBaseY, 0);
      model.add(arrow);
    }
    castle = { model, basePos: model ? model.position.clone() : null, flag, flagBase, arrow, arrowBaseY, hit: 0 };
  }

  function castleHit() {
    if (castle) castle.hit = 0.7;
  }

  function update(dt) {
    time += dt;
    for (const c of clouds) {
      c.mesh.position.x += c.speed * dt;
      if (c.mesh.position.x > 38) c.mesh.position.x = -38;
    }
    if (!castle) return;
    if (castle.hit > 0) castle.hit = Math.max(0, castle.hit - dt);
    const h = castle.hit / 0.7;
    if (castle.model && castle.basePos) {
      castle.model.position.x = castle.basePos.x + Math.sin(time * 70) * 0.07 * h;
      const sq = 1 + h * 0.04;
      const s0 = castle.model.userData.baseScale || 1;
      castle.model.scale.set(s0 * sq, s0 * (1 - h * 0.03), s0 * sq);
    }
    if (castle.flag) {
      const pos = castle.flag.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = castle.flagBase[i * 3];
        pos.setZ(i, Math.sin(time * 5 + x * 6) * 0.07 * (x / 0.6));
      }
      pos.needsUpdate = true;
    }
    if (castle.arrow) {
      castle.arrow.position.y = castle.arrowBaseY + Math.sin(time * 4.2) * 0.28;
      castle.arrow.rotation.y = time * 1.4;
    }
  }

  function getCastle() {
    return castle ? castle.model : null;
  }

  return { setMap, setCastle, getCastle, castleHit, update };
}
