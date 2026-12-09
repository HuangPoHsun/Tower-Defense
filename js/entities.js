import * as THREE from 'three';
import { PATH_WAYPOINTS, gridToWorld } from './scene.js';
import { sound } from './sound.js';
import { createStoneTextures, createWoodTexture, createRoofTileTextures } from './textures.js';
import { fx } from './fx.js';
import { cloneModel, tintModel, tintSkeletonOutfit, createModelMixer, equipSkeletonWeapons, disposeObject } from './models.js';

const towerStoneTex = createStoneTextures('#8b939c');
const towerWoodTex = createWoodTexture('#6b4423');
const towerRoofTex = createRoofTileTextures('#b45309', '#d97706');

const HALO_GEO = new THREE.TorusGeometry(0.68, 0.06, 8, 32);
HALO_GEO.rotateX(Math.PI / 2);
HALO_GEO.userData.shared = true;
const HALO_MAT = {
  2: new THREE.MeshStandardMaterial({ color: 0x93c5fd, emissive: 0x2563eb, emissiveIntensity: 0.7, metalness: 0.6, roughness: 0.2 }),
  3: new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xca8a04, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.2 }),
};
const STAR_GEO = new THREE.OctahedronGeometry(0.11);
STAR_GEO.userData.shared = true;
const STAR_MAT = new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xfacc15, emissiveIntensity: 1.0, metalness: 0.4, roughness: 0.2 });
const FEVER_GEO = new THREE.RingGeometry(0.78, 1.0, 40);
FEVER_GEO.rotateX(-Math.PI / 2);
for (const m of [...Object.values(HALO_MAT), STAR_MAT]) m.userData.shared = true;
FEVER_GEO.userData.shared = true;
// Ground ring + faint disc under each enemy so kinds read at a glance (colour = kind).
const ENEMY_RING_GEO = new THREE.RingGeometry(0.46, 0.62, 32);
ENEMY_RING_GEO.rotateX(-Math.PI / 2);
const ENEMY_DISC_GEO = new THREE.CircleGeometry(0.46, 32);
ENEMY_DISC_GEO.rotateX(-Math.PI / 2);
ENEMY_RING_GEO.userData.shared = true;
ENEMY_DISC_GEO.userData.shared = true;
const ENEMY_RING_COLORS = { normal: 0xe2e8f0, runner: 0x4ade80, tank: 0xfbbf24, boss: 0xf43f5e, healer: 0x34d399, rally: 0xa78bfa, molten: 0xfb923c };
// Enemies read small from the board camera, so everything about them is scaled up together.
const ENEMY_SCALE = 1.4;
const ENEMY_RING_SCALE = { normal: 1.25, runner: 1.1, tank: 1.5, boss: 2.2, healer: 1.25, rally: 1.2, molten: 1.5 };
// Late-wave kinds reuse the existing skeleton models (retinted) so no new assets are loaded.
const ENEMY_MODEL_KIND = { healer: 'boss', rally: 'runner', molten: 'tank' };
const HEAL_RADIUS = 3.4;
const RALLY_BOOST = 1.3;
const ENEMY_RING_MATS = {};
function getEnemyRingMats(kind) {
  if (!ENEMY_RING_MATS[kind]) {
    const color = ENEMY_RING_COLORS[kind] || ENEMY_RING_COLORS.normal;
    const ring = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false });
    const disc = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false });
    ring.userData.shared = true;
    disc.userData.shared = true;
    ENEMY_RING_MATS[kind] = { ring, disc };
  }
  return ENEMY_RING_MATS[kind];
}

// Projectile looks per tower type (geometry/material shared by every projectile of that type)
const PROJ_VISUALS = {};
function getProjVisual(type, color) {
  if (PROJ_VISUALS[type]) return PROJ_VISUALS[type];
  let geo;
  let col = color;
  if (type === 'arrow') { geo = new THREE.ConeGeometry(0.075, 0.6, 6); geo.rotateX(Math.PI / 2); }
  else if (type === 'ice') geo = new THREE.OctahedronGeometry(0.22);
  else if (type === 'fire') geo = new THREE.SphereGeometry(0.24, 10, 8);
  else if (type === 'cannon') { geo = new THREE.SphereGeometry(0.3, 12, 10); col = 0x1e293b; }
  else if (type === 'lightning') geo = new THREE.SphereGeometry(0.14, 8, 8);
  else geo = new THREE.SphereGeometry(0.2, 10, 8); // magic orb
  const mat = new THREE.MeshBasicMaterial({ color: col });
  geo.userData.shared = true;
  mat.userData.shared = true;
  PROJ_VISUALS[type] = { geo, mat };
  return PROJ_VISUALS[type];
}
const PROJ_SPEED = { arrow: 20, cannon: 10, fire: 13, ice: 13, magic: 12, lightning: 24 };
const _sparkPos = new THREE.Vector3();
const _look = new THREE.Vector3();
const _boltFrom = new THREE.Vector3();
const ICE_TINT = new THREE.Color(0x7dd3fc);
const WHITE = new THREE.Color(0xffffff);

export const effects = [];

export class HitEffect {
  constructor(position, color, radius, scene, duration = 0.55) {
    this.scene = scene;
    this.life = duration;
    this.maxLife = duration;
    this.dead = false;

    const geo = new THREE.SphereGeometry(radius * 0.55, 12, 12);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.75,
      wireframe: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.copy(position);
    this.mesh.position.y = 0.7;
    this.mesh.scale.set(0.25, 0.25, 0.25);
    scene.add(this.mesh);
  }

  update(dt) {
    if (this.dead) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.dead = true;
      this.scene.remove(this.mesh);
      disposeObject(this.mesh);
      return;
    }
    const progress = 1 - this.life / this.maxLife;
    const s = 0.6 + progress * 1.2;
    this.mesh.scale.set(s, s, s);
    this.mesh.material.opacity = 0.75 * (1 - progress);
  }
}

// Rising pillar of light (tower upgrade). Same interface as HitEffect so main.js updates it.
const PILLAR_GEO = new THREE.CylinderGeometry(0.75, 0.75, 4, 20, 1, true);
PILLAR_GEO.userData.shared = true;
export class PillarEffect {
  constructor(position, color, scene, duration = 0.7) {
    this.scene = scene;
    this.life = duration;
    this.maxLife = duration;
    this.dead = false;
    this.mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(PILLAR_GEO, this.mat);
    this.mesh.position.set(position.x, 2.2, position.z);
    scene.add(this.mesh);
  }

  update(dt) {
    if (this.dead) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.dead = true;
      this.scene.remove(this.mesh);
      this.mat.dispose();
      return;
    }
    const k = 1 - this.life / this.maxLife;
    this.mesh.scale.set(1 - k * 0.7, 0.4 + k * 0.9, 1 - k * 0.7);
    this.mesh.position.y = 0.4 + 1.8 * (0.4 + k * 0.9);
    this.mat.opacity = 0.6 * (1 - k);
  }
}

export const TOWER_CONFIG = {
  arrow:     { name: '弓箭塔', cost: 50,  range: 5.5, cooldown: 0.7,  damage: 22, color: 0xf59e0b, projColor: 0xfbbf24 },
  magic:     { name: '魔法塔', cost: 80,  range: 4.8, cooldown: 1.3,  damage: 40, splash: 2.2, color: 0x8b5cf6, projColor: 0xc084fc },
  ice:       { name: '冰凍塔', cost: 70,  range: 4.5, cooldown: 1.1,  damage: 14, slow: 0.5, color: 0x06b6d4, projColor: 0x67e8f9 },
  fire:      { name: '火焰塔', cost: 90,  range: 4.2, cooldown: 0.45, damage: 18, color: 0xef4444, projColor: 0xf97316 },
  lightning: { name: '雷電塔', cost: 100, range: 6.5, cooldown: 1.0,  damage: 55, color: 0xeab308, projColor: 0xfef08a },
  cannon:    { name: '砲彈塔', cost: 120, range: 5.0, cooldown: 1.8,  damage: 70, splash: 2.8, color: 0x334155, projColor: 0xff6b35 },
};

// Balance knobs: upgrading must beat simply stacking more level-1 towers.
const UPGRADE_DMG_MULT = 1.6;
const UPGRADE_CD_MULT = 0.85;
const LATE_HP_QUAD = 18;

const MARKER_GEO = new THREE.CylinderGeometry(0.92, 0.98, 0.1, 28);
MARKER_GEO.userData.shared = true;
const MARKER_MATS = {};
function getTypeMarker(type, color) {
  if (!MARKER_MATS[type]) {
    MARKER_MATS[type] = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.5, metalness: 0.15 });
    MARKER_MATS[type].userData.shared = true;
  }
  const disc = new THREE.Mesh(MARKER_GEO, MARKER_MATS[type]);
  disc.position.y = 0.05;
  disc.receiveShadow = true;
  return disc;
}

export class Tower {
  constructor(type, position, scene, tile, { animateBuild = true } = {}) {
    this.type = type;
    this.baseConfig = TOWER_CONFIG[type];
    this.config = { ...this.baseConfig };
    this.level = 1;
    this.maxLevel = 3;
    this.totalSpent = this.baseConfig.cost;
    this.upgradeFails = 0; // consecutive wrong answers on this tower's upgrade quiz
    this.upgradeLocked = false; // two in a row: this tower can no longer be upgraded
    this.tile = tile;
    this.scene = scene;
    this.position = position.clone();
    this.cooldownTimer = 0;
    this.mesh = this.createMesh();
    // Colored base plate + stripe so each tower type reads at a glance (the stone bodies look alike).
    this.mesh.add(getTypeMarker(type, this.baseConfig.color));
    this.mesh.position.copy(this.position);
    this.mesh.position.y = 0.2;
    scene.add(this.mesh);

    // Visual state: drop-in build animation, recoil, upgrade halos, fever glow
    this.baseScale = 1;
    this.grow = 0;
    this.pop = 0;
    this.recoil = 0;
    this.t = 0;
    this.halos = [];
    this.stars = null;
    this.fever = false;
    this.feverRing = null;
    this.sparkT = 0;
    this.landed = !animateBuild;
    this.spawnT = animateBuild ? 0 : 0.6;
    if (animateBuild) {
      this.mesh.position.y = 0.2 + 5;
      this.cooldownTimer = 0.6;
    }
  }

  applyScale(squash = 0) {
    const s = this.baseScale * (1 + this.grow);
    const ry = 1 - 0.07 * this.recoil;
    const rxz = 1 + 0.05 * this.recoil;
    const wide = (1 + squash * 0.6) * rxz;
    this.mesh.scale.set(s * wide, s * (1 - squash) * ry, s * wide);
  }

  setFever(on) {
    if (on === this.fever) return;
    this.fever = on;
    if (on && !this.feverRing) {
      const mat = new THREE.MeshBasicMaterial({
        color: this.baseConfig.color, transparent: true, opacity: 0.6,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      this.feverRing = new THREE.Mesh(FEVER_GEO, mat);
      this.feverRing.position.y = 0.04;
      this.mesh.add(this.feverRing);
    }
    if (this.feverRing) this.feverRing.visible = on;
  }

  updateExtras(dt) {
    this.t += dt;
    let squash = 0;
    if (this.spawnT < 0.6) {
      this.spawnT += dt;
      if (this.spawnT < 0.3) {
        const k = this.spawnT / 0.3;
        this.mesh.position.y = 0.2 + 5 * (1 - k * k);
      } else {
        this.mesh.position.y = 0.2;
        if (!this.landed) {
          this.landed = true;
          fx.dust(this.position, 10);
          fx.shake(0.07, 0.2);
          // coloured shockwave so the new tower's type is obvious the moment it lands
          effects.push(new HitEffect(this.position, this.baseConfig.color, 1.7, this.scene, 0.5));
          _sparkPos.copy(this.position);
          _sparkPos.y += 0.3;
          fx.burst(_sparkPos, { count: 10, color: this.baseConfig.color, speed: 2.8, size: 0.12, life: 0.5, gravity: 5 });
        }
        const kk = Math.min(1, (this.spawnT - 0.3) / 0.3);
        squash = Math.sin(kk * Math.PI) * 0.2 * (1 - kk * 0.4);
      }
    }
    if (this.recoil > 0) this.recoil = Math.max(0, this.recoil - dt * 6);
    if (this.pop > 0) {
      this.pop = Math.max(0, this.pop - dt * 2.4);
      this.grow = 0.2 * Math.sin((1 - this.pop) * Math.PI) * (this.pop > 0 ? 1 : 0);
    } else this.grow = 0;
    this.applyScale(squash);

    for (let i = 0; i < this.halos.length; i++) {
      this.halos[i].scale.setScalar(1 + 0.04 * Math.sin(this.t * 3 + i * 1.7));
    }
    if (this.stars) this.stars.rotation.y += dt * 2.2;

    if (this.fever && this.feverRing) {
      const w = Math.sin(this.t * 9);
      this.feverRing.scale.setScalar(1 + 0.14 * w);
      this.feverRing.material.opacity = 0.5 + 0.25 * w;
      this.sparkT -= dt;
      if (this.sparkT <= 0 && this.landed) {
        this.sparkT = 0.2;
        _sparkPos.copy(this.position);
        _sparkPos.y += 1.2;
        fx.burst(_sparkPos, { count: 2, color: this.baseConfig.color, speed: 1.3, size: 0.08, life: 0.55, gravity: -1.2, up: 1 });
      }
    }
  }

  getUpgradeCost() {
    if (this.level >= this.maxLevel) return null;
    const mult = this.level === 1 ? 0.8 : 1.2;
    return Math.round(this.baseConfig.cost * mult);
  }

  getSellValue() {
    return Math.round(this.totalSpent * 0.5);
  }

  upgrade(costPaid) {
    if (this.level >= this.maxLevel) return false;
    this.level += 1;
    this.totalSpent += costPaid;
    this.config.damage = Math.round(this.config.damage * UPGRADE_DMG_MULT);
    this.config.range = +(this.config.range + 0.8).toFixed(1);
    this.config.cooldown = +(this.config.cooldown * UPGRADE_CD_MULT).toFixed(2);

    // Visual upgrade: grow a bit, Lv2 gets a blue halo, Lv3 adds a gold halo + orbiting stars
    this.baseScale = 1 + (this.level - 1) * 0.14;
    const ring = new THREE.Mesh(HALO_GEO, HALO_MAT[this.level]);
    ring.position.y = this.level === 2 ? 0.25 : 0.65;
    this.mesh.add(ring);
    this.halos.push(ring);
    if (this.level === 3) {
      this.stars = new THREE.Group();
      this.stars.position.y = 1.55;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const star = new THREE.Mesh(STAR_GEO, STAR_MAT);
        star.position.set(Math.cos(a) * 0.78, Math.sin(i * 2.1) * 0.12, Math.sin(a) * 0.78);
        this.stars.add(star);
      }
      this.mesh.add(this.stars);
    }
    _sparkPos.copy(this.position);
    _sparkPos.y += 0.8;
    fx.burst(_sparkPos, { count: 18, color: this.level === 3 ? 0xfde047 : 0x93c5fd, speed: 3.6, size: 0.13, life: 0.7, gravity: 3 });
    fx.shake(0.04, 0.15);

    effects.push(new HitEffect(this.position, 0xfacc15, 1.8, this.scene, 0.6));
    effects.push(new PillarEffect(this.position, this.level === 3 ? 0xfde047 : 0x7dd3fc, this.scene));
    this.pop = 1;
    sound.playUpgrade();
    return true;
  }

  // Shatter burst when the tower is sold (call right before destroy()).
  playSellFx() {
    _sparkPos.copy(this.position);
    _sparkPos.y += 0.9;
    fx.burst(_sparkPos, { count: 26, color: this.baseConfig.color, speed: 4, size: 0.17, life: 0.7, gravity: 10, glow: false });
    fx.burst(_sparkPos, { count: 12, color: 0xcbd5e1, speed: 3, size: 0.13, life: 0.6, gravity: 10, glow: false });
    fx.dust(this.position, 14);
    fx.shake(0.06, 0.18);
  }

  destroy() {
    this.scene.remove(this.mesh);
    disposeObject(this.mesh);
    if (this.tile) {
      this.tile.userData.hasTower = false;
      this.tile.userData.tower = null;
    }
  }

  createMesh() {
    const glb = cloneModel(`tower_${this.type}`, 1.28);
    if (glb) {
      const wrapper = new THREE.Group();

      // Clean stone foundation pad to anchor the tower neatly on the grass tile
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(0.84, 0.9, 0.1, 8),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85, flatShading: true })
      );
      pad.position.y = 0.05;
      pad.receiveShadow = true;
      wrapper.add(pad);

      glb.position.y = 0.08;
      wrapper.add(glb);

      // Arrow Tower: mount a rotating 3D Wooden Crossbow / Ballista on the open battlement deck!
      if (this.type === 'arrow') {
        tintModel(glb, 0xf5e6c4, 0x000000, 0); // warm timber-and-sand tone
        const turret = new THREE.Group();
        turret.position.y = 1.65;

        const woodMat = new THREE.MeshStandardMaterial({ map: towerWoodTex, roughness: 0.78 });
        const metalMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.7, roughness: 0.25 });
        const stringMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

        // Pivot base & crossbow stock
        const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.2, 8), woodMat);
        turret.add(mount);

        const stock = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.85), woodMat);
        stock.position.set(0, 0.16, 0.12);
        stock.castShadow = true;
        turret.add(stock);

        // Bow limbs (angled left & right)
        for (const side of [-1, 1]) {
          const limb = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.1), woodMat);
          limb.position.set(side * 0.24, 0.18, 0.42);
          limb.rotation.y = side * -0.35;
          limb.castShadow = true;
          turret.add(limb);

          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), metalMat);
          tip.position.set(side * 0.45, 0.18, 0.34);
          turret.add(tip);
        }

        // Bowstring
        const string = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.02, 0.02), stringMat);
        string.position.set(0, 0.18, 0.26);
        turret.add(string);

        // Loaded Arrow (shaft + arrowhead)
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.78, 6), woodMat);
        shaft.rotation.x = Math.PI / 2;
        shaft.position.set(0, 0.24, 0.24);
        turret.add(shaft);

        const head = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 4), metalMat);
        head.rotation.x = Math.PI / 2;
        head.position.set(0, 0.24, 0.68);
        turret.add(head);

        wrapper.add(turret);
        this.turret = turret;
      } else if (this.type === 'magic') {
        tintModel(glb, 0xf0abfc, 0x581c87, 0.08);
        const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.78, roughness: 0.22 });
        const crystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.32),
          new THREE.MeshStandardMaterial({ color: 0xc084fc, emissive: 0x7e22ce, emissiveIntensity: 0.75, roughness: 0.12, metalness: 0.2 })
        );
        crystal.position.y = 4.15;
        crystal.castShadow = true;
        wrapper.add(crystal);
        this.crystal = crystal;
        this.crystalBaseY = 4.15;

        const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.04, 8, 24), goldMat);
        ring1.position.y = 4.12;
        ring1.rotation.x = Math.PI / 3;
        wrapper.add(ring1);

        const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.035, 8, 24), goldMat);
        ring2.position.y = 4.12;
        ring2.rotation.y = Math.PI / 3;
        ring2.rotation.x = -Math.PI / 4;
        wrapper.add(ring2);
      } else if (this.type === 'fire') {
        tintModel(glb, 0xffa27a, 0x7f1d1d, 0.14); // warm scorched stone
        const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.35 });
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.34, 0.32, 8), ironMat);
        bowl.position.y = 1.72;
        bowl.castShadow = true;
        wrapper.add(bowl);

        const magma = new THREE.Mesh(
          new THREE.CylinderGeometry(0.48, 0.48, 0.08, 8),
          new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.9 })
        );
        magma.position.y = 1.86;
        wrapper.add(magma);

        // Animated rising glowing fire particles (real dynamic fire!)
        this.fireParticles = [];
        const fireColors = [0xfef08a, 0xfacc15, 0xf97316, 0xef4444];
        for (let i = 0; i < 16; i++) {
          const pMat = new THREE.MeshBasicMaterial({
            color: fireColors[i % fireColors.length],
            transparent: true,
            opacity: 0.9,
          });
          const p = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), pMat);
          const phase = i / 16;
          p.userData = {
            phase,
            speed: 0.9 + Math.random() * 0.5,
            ox: (Math.random() - 0.5) * 0.42,
            oz: (Math.random() - 0.5) * 0.42,
          };
          p.position.set(p.userData.ox, 1.9 + phase * 1.1, p.userData.oz);
          wrapper.add(p);
          this.fireParticles.push(p);
        }
      } else if (this.type === 'lightning') {
        tintModel(glb, 0xfff1a0, 0x854d0e, 0.12); // sun-bleached golden stone
        const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.35 });
        const copperMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.82, roughness: 0.22 });

        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 0.95, 10), ironMat);
        spire.position.y = 1.98;
        spire.castShadow = true;
        wrapper.add(spire);

        for (const cy of [1.8, 2.02, 2.24]) {
          const coil = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 8, 20), copperMat);
          coil.rotation.x = Math.PI / 2;
          coil.position.y = cy;
          wrapper.add(coil);
        }

        // Sculpted 3D Lightning Bolt (⚡) via ExtrudeGeometry
        const boltShape = new THREE.Shape();
        boltShape.moveTo(0.08, 0.55);
        boltShape.lineTo(-0.22, 0.05);
        boltShape.lineTo(0.02, 0.05);
        boltShape.lineTo(-0.14, -0.52);
        boltShape.lineTo(0.24, 0.08);
        boltShape.lineTo(0.0, 0.08);
        boltShape.closePath();

        const boltGeo = new THREE.ExtrudeGeometry(boltShape, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
        boltGeo.center();
        const boltMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.95, metalness: 0.3, roughness: 0.2 });
        const bolt = new THREE.Mesh(boltGeo, boltMat);
        bolt.position.y = 2.85;
        bolt.castShadow = true;
        wrapper.add(bolt);
        this.crystal = bolt;
        this.crystalBaseY = 2.85;
      } else if (this.type === 'ice') {
        tintModel(glb, 0xbdeeff, 0x0e7490, 0.14); // frosted pale-blue stone
        const iceMat = new THREE.MeshStandardMaterial({
          color: 0xa5f3fc,
          emissive: 0x06b6d4,
          emissiveIntensity: 0.55,
          roughness: 0.1,
          metalness: 0.2,
          transparent: true,
          opacity: 0.92,
        });
        // Sculpted 3D 6-pointed Frost Snowflake (❄️) lifted cleanly above tower roof
        const frostGroup = new THREE.Group();
        frostGroup.position.y = 4.15;
        frostGroup.scale.set(1.2, 1.2, 1.2);
        for (let i = 0; i < 3; i++) {
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.09, 0.09), iceMat);
          arm.rotation.z = (i * Math.PI) / 3;
          frostGroup.add(arm);

          for (const dir of [-1, 1]) {
            const branch = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.06), iceMat);
            const a = (i * Math.PI) / 3;
            branch.position.set(Math.cos(a) * dir * 0.28, Math.sin(a) * dir * 0.28, 0);
            branch.rotation.z = a + Math.PI / 4;
            frostGroup.add(branch);
          }
        }
        const centerGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), iceMat);
        frostGroup.add(centerGem);

        wrapper.add(frostGroup);
        this.crystal = frostGroup;
        this.crystalBaseY = 4.15;
      } else if (this.type === 'cannon') {
        tintModel(glb, 0x8b96a5, 0x000000, 0); // dark gunmetal, apart from the red fire tower
      }

      return wrapper;
    }

    const group = new THREE.Group();
    const stoneMat = new THREE.MeshStandardMaterial({ map: towerStoneTex.map, bumpMap: towerStoneTex.bumpMap, bumpScale: 0.1, color: 0x94a3b8, roughness: 0.82 });
    const darkStoneMat = new THREE.MeshStandardMaterial({ map: towerStoneTex.map, bumpMap: towerStoneTex.bumpMap, bumpScale: 0.12, color: 0x475569, roughness: 0.88 });
    const woodMat = new THREE.MeshStandardMaterial({ map: towerWoodTex, roughness: 0.85 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.78, roughness: 0.22 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.35 });

    if (this.type === 'arrow') {
      // Square stone base + timber watchtower + tiled roof + wooden crossbow
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.55, 1.15), stoneMat);
      base.position.y = 0.28;
      base.castShadow = true;
      group.add(base);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.14, 1.05), woodMat);
      deck.position.y = 0.62;
      group.add(deck);

      for (const [px, pz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.85, 6), woodMat);
        post.position.set(px, 1.08, pz);
        post.castShadow = true;
        group.add(post);
      }

      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(0.88, 0.65, 4),
        new THREE.MeshStandardMaterial({ map: towerRoofTex.map, bumpMap: towerRoofTex.bumpMap, bumpScale: 0.1, roughness: 0.65 })
      );
      roof.position.y = 1.8;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      group.add(roof);

      const bow = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.12), goldMat);
      bow.position.set(0, 0.82, 0.32);
      group.add(bow);
    } else if (this.type === 'magic') {
      // Arcane stone spire + 3 buttress pillars + floating crystal + twin rune rings
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, 0.95, 6), darkStoneMat);
      base.position.y = 0.48;
      base.castShadow = true;
      group.add(base);

      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.9, 0.16), stoneMat);
        pillar.position.set(Math.cos(a) * 0.46, 0.75, Math.sin(a) * 0.46);
        pillar.rotation.z = Math.cos(a) * 0.15;
        pillar.rotation.x = -Math.sin(a) * 0.15;
        pillar.castShadow = true;
        group.add(pillar);
      }

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.36),
        new THREE.MeshStandardMaterial({ color: 0xc084fc, emissive: 0x7e22ce, emissiveIntensity: 0.55, roughness: 0.12, metalness: 0.2 })
      );
      crystal.position.y = 1.55;
      crystal.castShadow = true;
      group.add(crystal);
      this.crystal = crystal;

      const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.035, 8, 24), goldMat);
      ring1.position.y = 1.52;
      ring1.rotation.x = Math.PI / 3;
      group.add(ring1);
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.03, 8, 24), goldMat);
      ring2.position.y = 1.52;
      ring2.rotation.y = Math.PI / 3;
      ring2.rotation.x = -Math.PI / 4;
      group.add(ring2);
    } else if (this.type === 'ice') {
      // Snow-rimmed stone base + central glacier obelisk + 5 ice shards
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.74, 0.72, 8), stoneMat);
      base.position.y = 0.36;
      base.castShadow = true;
      group.add(base);

      const snowRim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.6, 0.16, 8),
        new THREE.MeshStandardMaterial({ color: 0xf0f9ff, roughness: 0.6 })
      );
      snowRim.position.y = 0.76;
      group.add(snowRim);

      const iceMat = new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x0891b2,
        emissiveIntensity: 0.28,
        roughness: 0.08,
        metalness: 0.15,
        transparent: true,
        opacity: 0.9,
      });
      const obelisk = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.15, 6), iceMat);
      obelisk.position.y = 1.38;
      obelisk.castShadow = true;
      group.add(obelisk);

      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5;
        const shard = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.62, 5), iceMat);
        shard.position.set(Math.cos(a) * 0.34, 1.06, Math.sin(a) * 0.34);
        shard.rotation.z = -Math.cos(a) * 0.42;
        shard.rotation.x = Math.sin(a) * 0.42;
        group.add(shard);
      }
    } else if (this.type === 'fire') {
      // Basalt furnace + glowing magma core + iron brazier + twin flame
      const furnace = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.72, 0.85, 8), darkStoneMat);
      furnace.position.y = 0.42;
      furnace.castShadow = true;
      group.add(furnace);

      const magma = new THREE.Mesh(
        new THREE.CylinderGeometry(0.56, 0.56, 0.18, 8),
        new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.7 })
      );
      magma.position.y = 0.52;
      group.add(magma);

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.36, 0.3, 8), ironMat);
      bowl.position.y = 1.0;
      group.add(bowl);

      const outerFlame = new THREE.Mesh(
        new THREE.ConeGeometry(0.36, 0.82, 7),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.65 })
      );
      outerFlame.position.y = 1.48;
      group.add(outerFlame);

      const innerFlame = new THREE.Mesh(
        new THREE.ConeGeometry(0.2, 0.52, 7),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.8 })
      );
      innerFlame.position.y = 1.42;
      group.add(innerFlame);
      this.crystal = outerFlame;
    } else if (this.type === 'lightning') {
      // Stepped stone pedestal + copper Tesla coils + glowing plasma orb
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.5, 1.12), darkStoneMat);
      base.position.y = 0.25;
      base.castShadow = true;
      group.add(base);

      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 1.15, 10), ironMat);
      spire.position.y = 1.05;
      spire.castShadow = true;
      group.add(spire);

      const copperMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.8, roughness: 0.25 });
      for (const cy of [0.85, 1.1, 1.35]) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.055, 8, 18), copperMat);
        coil.rotation.x = Math.PI / 2;
        coil.position.y = cy;
        group.add(coil);
      }

      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.26, 14, 14),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.85 })
      );
      orb.position.y = 1.75;
      group.add(orb);
      this.crystal = orb;
    } else {
      // Heavy stone bunker + wooden gun carriage with wheels + cast-iron cannon barrel
      const bunker = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.72, 8), darkStoneMat);
      bunker.position.y = 0.36;
      bunker.castShadow = true;
      group.add(bunker);

      const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.14, 8), stoneMat);
      platform.position.y = 0.78;
      group.add(platform);

      for (const wx of [-0.36, 0.36]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.1, 12), woodMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 1.0, 0);
        wheel.castShadow = true;
        group.add(wheel);
      }

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 0.96, 14), ironMat);
      barrel.position.set(0, 1.15, 0.18);
      barrel.rotation.x = Math.PI / 2.8;
      barrel.castShadow = true;
      group.add(barrel);

      const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.05, 8, 16), goldMat);
      muzzle.position.set(0, 1.36, 0.58);
      muzzle.rotation.x = Math.PI / 2.8;
      group.add(muzzle);
    }

    return group;
  }

  animateVisuals(dt) {
    if (this.crystal) {
      this.crystal.rotation.y += dt * 2.2;
      const baseY = this.crystalBaseY || 1.35;
      this.crystal.position.y = baseY + Math.sin(performance.now() * 0.004) * 0.1;
    }
    if (this.fireParticles) {
      for (const p of this.fireParticles) {
        p.userData.phase = (p.userData.phase + dt * p.userData.speed) % 1;
        const t = p.userData.phase;
        p.position.y = 1.88 + t * 1.15;
        p.position.x = p.userData.ox * (1 - t * 0.6) + Math.sin(t * 8 + p.userData.ox * 10) * 0.06;
        p.position.z = p.userData.oz * (1 - t * 0.6);
        const s = Math.max(0.1, (1 - t) * 1.25);
        p.scale.set(s, s * 1.3, s);
        p.material.opacity = (1 - t) * 0.95;
      }
    }
  }

  update(dt, enemies, projectiles, scene) {
    this.animateVisuals(dt);
    this.updateExtras(dt);

    this.cooldownTimer -= dt;
    if (this.cooldownTimer > 0) return;

    // Find closest enemy in range
    let target = null;
    let minDist = Infinity;
    for (const enemy of enemies) {
      if (enemy.dead) continue;
      const dist = this.position.distanceTo(enemy.mesh.position);
      if (dist <= this.config.range && dist < minDist) {
        minDist = dist;
        target = enemy;
      }
    }

    if (target) {
      if (this.turret) {
        const dx = target.mesh.position.x - this.position.x;
        const dz = target.mesh.position.z - this.position.z;
        this.turret.rotation.y = Math.atan2(dx, dz);
      }
      this.cooldownTimer = this.config.cooldown;
      sound.playShoot(this.type);
      this.recoil = 1;
      const startPos = this.position.clone().add(new THREE.Vector3(0, 1.4, 0));
      fx.burst(startPos, { count: 3, color: this.config.projColor, speed: 2, size: 0.1, life: 0.25, gravity: 0 });
      projectiles.push(new Projectile(startPos, target, this.type, this.config, scene));
    }
  }
}

export class Projectile {
  constructor(startPos, target, type, config, scene) {
    this.target = target;
    this.type = type;
    this.config = config;
    this.speed = PROJ_SPEED[type] || 14;
    this.dead = false;
    this.scene = scene;
    this.trailT = 0;
    this.age = 0;

    const vis = getProjVisual(type, config.projColor);
    this.mesh = new THREE.Mesh(vis.geo, vis.mat);
    this.mesh.position.copy(startPos);
    scene.add(this.mesh);
  }

  trail(dt) {
    this.trailT -= dt;
    if (this.trailT > 0) return;
    const p = this.mesh.position;
    const c = this.config.projColor;
    switch (this.type) {
      case 'arrow':
        this.trailT = 0.02;
        fx.trail(p, 0xfde68a);
        break;
      case 'fire':
        this.trailT = 0.035;
        fx.burst(p, { count: 1, color: Math.random() > 0.5 ? 0xf97316 : 0xfde047, speed: 0.8, size: 0.14, life: 0.4, gravity: -2.5, up: 1 });
        break;
      case 'ice':
        this.trailT = 0.04;
        fx.burst(p, { count: 1, color: 0xe0f7ff, speed: 0.6, size: 0.09, life: 0.5, gravity: 1.5, up: 0.3 });
        break;
      case 'magic':
        this.trailT = 0.03;
        fx.burst(p, { count: 1, color: Math.random() > 0.5 ? 0xc084fc : 0xf0abfc, speed: 1.2, size: 0.09, life: 0.45, gravity: 0, up: 0.5 });
        break;
      case 'cannon':
        this.trailT = 0.04;
        fx.burst(p, { count: 1, color: 0x94a3b8, speed: 0.5, size: 0.2, life: 0.55, gravity: -0.6, up: 0.4, glow: false });
        break;
      default:
        this.trailT = 0.03;
        fx.trail(p, c);
    }
  }

  update(dt, enemies) {
    if (this.dead) return;
    if (!this.target || this.target.dead) {
      this.destroy();
      return;
    }
    this.age += dt;

    const targetPos = this.target.mesh.position.clone().add(new THREE.Vector3(0, 0.5, 0));
    const dir = targetPos.sub(this.mesh.position);
    const dist = dir.length();

    if (dist < 0.35) {
      this.hit(enemies);
      this.destroy();
    } else {
      dir.normalize();
      this.mesh.position.addScaledVector(dir, this.speed * dt);
      if (this.type === 'arrow') {
        _look.copy(this.mesh.position).add(dir);
        this.mesh.lookAt(_look);
      } else if (this.type === 'ice' || this.type === 'magic') {
        this.mesh.rotation.y += dt * 9;
        this.mesh.rotation.x += dt * 6;
      } else if (this.type === 'fire') {
        const f = 1 + 0.2 * Math.sin(this.age * 40);
        this.mesh.scale.setScalar(f);
      }
      this.trail(dt);
    }
  }

  hit(enemies) {
    sound.playHit();
    const hitPos = this.target.mesh.position;
    const fxRadius = this.config.splash ? this.config.splash : 1.4;
    effects.push(new HitEffect(hitPos, this.config.projColor, fxRadius, this.scene));
    _sparkPos.copy(hitPos);
    _sparkPos.y += 0.5;
    fx.burst(_sparkPos, {
      count: this.config.splash ? 16 : 8,
      color: this.config.projColor,
      speed: this.config.splash ? 4.2 : 2.6,
      size: this.config.splash ? 0.16 : 0.11,
      life: 0.45,
      gravity: 7,
    });
    if (this.type === 'cannon') {
      fx.dust(hitPos, 7);
      fx.shake(0.05, 0.12);
    } else if (this.type === 'ice') {
      // frost shards
      fx.burst(_sparkPos, { count: 12, color: 0xe0f7ff, speed: 3.4, size: 0.13, life: 0.6, gravity: 9, glow: false });
    } else if (this.type === 'fire') {
      this.target.ignite(1.4);
    } else if (this.type === 'magic') {
      fx.burst(_sparkPos, { count: 8, color: 0xf0abfc, speed: 2, size: 0.1, life: 0.8, gravity: -1.5, up: 1.5 });
    } else if (this.type === 'lightning') {
      _boltFrom.set(hitPos.x, 7, hitPos.z);
      fx.bolt(_boltFrom, _sparkPos, 0xfde047, 0.22);
      // chain arcs to up to two nearby enemies (visual only, no extra damage)
      let arcs = 0;
      for (const e of enemies) {
        if (arcs >= 2) break;
        if (e === this.target || e.dead) continue;
        if (e.mesh.position.distanceTo(hitPos) > 3.2) continue;
        _boltFrom.copy(e.mesh.position);
        _boltFrom.y += 0.5;
        fx.bolt(_sparkPos, _boltFrom, 0xfde047, 0.18);
        fx.burst(_boltFrom, { count: 4, color: 0xfef08a, speed: 2, size: 0.09, life: 0.3, gravity: 4 });
        arcs++;
      }
    }

    if (this.config.splash) {
      for (const e of enemies) {
        if (!e.dead && e.mesh.position.distanceTo(hitPos) <= this.config.splash) {
          e.takeDamage(this.config.damage);
        }
      }
    } else {
      this.target.takeDamage(this.config.damage);
      if (this.config.slow) {
        this.target.applySlow(this.config.slow, 2.0);
      }
    }
  }

  destroy() {
    if (this.disposed) return;
    this.dead = true;
    this.disposed = true;
    this.scene.remove(this.mesh);
  }
}

export class Enemy {
  constructor(wave, scene, kind = 'normal') {
    this.scene = scene;
    this.kind = kind;
    this.waypointIndex = 0;

    // Late waves ramp up faster than linearly (after wave 5 the extra term grows with the square).
    const late = Math.max(0, wave - 5);
    const baseHp = 45 + wave * 22 + late * late * LATE_HP_QUAD;
    const baseSpd = 2.2 + Math.min(wave * 0.14, 1.4);

    if (kind === 'runner') {
      this.maxHp = Math.round(baseHp * 0.65);
      this.baseSpeed = baseSpd * 1.65;
      this.reward = 10 + Math.floor(wave * 1.2);
      this.lifeDamage = 1;
    } else if (kind === 'tank') {
      this.maxHp = Math.round(baseHp * 2.2);
      this.baseSpeed = baseSpd * 0.65;
      this.reward = 18 + Math.floor(wave * 2);
      this.lifeDamage = 1;
    } else if (kind === 'healer') {
      // heals nearby enemies: kill it first
      this.maxHp = Math.round(baseHp * 1.1);
      this.baseSpeed = baseSpd * 0.9;
      this.reward = 16 + Math.floor(wave * 1.8);
      this.lifeDamage = 1;
      this.auraT = 0.6;
    } else if (kind === 'rally') {
      // speeds up nearby enemies
      this.maxHp = Math.round(baseHp * 0.9);
      this.baseSpeed = baseSpd * 1.0;
      this.reward = 16 + Math.floor(wave * 1.8);
      this.lifeDamage = 1;
      this.auraT = 0.3;
    } else if (kind === 'molten') {
      // immune to freezing
      this.maxHp = Math.round(baseHp * 1.7);
      this.baseSpeed = baseSpd * 0.85;
      this.reward = 20 + Math.floor(wave * 2);
      this.lifeDamage = 1;
      this.immuneSlow = true;
      this.immuneT = 0;
    } else if (kind === 'boss') {
      this.maxHp = Math.round(baseHp * 4.8);
      this.baseSpeed = baseSpd * 0.55;
      this.reward = 50 + wave * 5;
      this.lifeDamage = 3;
    } else {
      this.maxHp = baseHp;
      this.baseSpeed = baseSpd;
      this.reward = 10 + Math.floor(wave * 1.5);
      this.lifeDamage = 1;
    }

    this.hp = this.maxHp;
    this.slowTimer = 0;
    this.slowFactor = 1;
    this.rallyT = 0;
    this.dead = false;
    this.reachedEnd = false;

    this.mesh = new THREE.Group();
    const modelKind = ENEMY_MODEL_KIND[kind] || kind;
    const glbEnemy = cloneModel(`enemy_${modelKind}`, (modelKind === 'boss' ? (kind === 'boss' ? 0.85 : 0.68) : modelKind === 'tank' ? 0.72 : modelKind === 'runner' ? 0.58 : 0.65) * ENEMY_SCALE);
    if (glbEnemy) {
      if (kind === 'runner') tintSkeletonOutfit(glbEnemy, 0x4ade80, 0x15803d, 0.18);
      else if (kind === 'tank') tintSkeletonOutfit(glbEnemy, 0xfbbf24, 0x92400e, 0.15);
      else if (kind === 'boss') tintSkeletonOutfit(glbEnemy, 0xf43f5e, 0x881337, 0.35);
      else if (kind === 'healer') tintSkeletonOutfit(glbEnemy, 0x34d399, 0x065f46, 0.3);
      else if (kind === 'rally') tintSkeletonOutfit(glbEnemy, 0xa78bfa, 0x4c1d95, 0.25);
      else if (kind === 'molten') tintSkeletonOutfit(glbEnemy, 0xfb923c, 0x7c2d12, 0.3);
      equipSkeletonWeapons(glbEnemy, modelKind);
      glbEnemy.position.y = 0.05;
      this.modelMesh = glbEnemy;
      this.mixer = createModelMixer(`enemy_${modelKind}`, glbEnemy, modelKind === 'runner' ? ['Running_A', 'Walking_A', 'Idle'] : ['Walking_A', 'Running_A', 'Idle']);
      this.mesh.add(glbEnemy);
      const barWidth = (kind === 'boss' ? 1.4 : 1.0) * 1.2;
      const barY = (kind === 'boss' ? 2.1 : 1.65) * ENEMY_SCALE * 0.95;
      this.barHalfWidth = (barWidth - 0.04) / 2;
      const hpBg = new THREE.Mesh(
        new THREE.PlaneGeometry(barWidth, 0.14),
        new THREE.MeshBasicMaterial({ color: 0x334155, side: THREE.DoubleSide })
      );
      hpBg.position.y = barY;
      hpBg.rotation.x = -Math.PI / 4;
      this.mesh.add(hpBg);

      this.hpFill = new THREE.Mesh(
        new THREE.PlaneGeometry(barWidth - 0.04, 0.1),
        new THREE.MeshBasicMaterial({ color: kind === 'boss' ? 0xfacc15 : 0x22c55e, side: THREE.DoubleSide })
      );
      this.hpFill.position.y = barY;
      this.hpFill.position.z = 0.01;
      this.hpFill.rotation.x = -Math.PI / 4;
      this.mesh.add(this.hpFill);

      const start = gridToWorld(PATH_WAYPOINTS[0][0], PATH_WAYPOINTS[0][1]);
      this.mesh.position.set(start.x, 0.15, start.z);
      this.addMarker();
      this.initTint();
      scene.add(this.mesh);
      return;
    }

    const colors = [0xef476f, 0xff9f1c, 0x9b5de5, 0x00bbf9];
    const normalColor = colors[(wave - 1) % colors.length];

    let body;
    let barY = 1.25;
    let eyeY = 0.55;
    let eyeZ = 0.42;

    if (kind === 'runner') {
      body = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 0.9, 6),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.35, roughness: 0.3 })
      );
      body.position.y = 0.45;
      barY = 1.2;
      eyeY = 0.45;
      eyeZ = 0.28;
    } else if (kind === 'tank') {
      body = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.58, 0),
        new THREE.MeshStandardMaterial({ map: towerStoneTex.map, bumpMap: towerStoneTex.bumpMap, bumpScale: 0.14, color: 0x64748b, roughness: 0.85, flatShading: true })
      );
      body.position.y = 0.55;
      barY = 1.45;
      eyeY = 0.62;
      eyeZ = 0.48;
    } else if (kind === 'boss') {
      body = new THREE.Mesh(
        new THREE.BoxGeometry(1.22, 1.22, 1.22),
        new THREE.MeshStandardMaterial({ map: towerStoneTex.map, bumpMap: towerStoneTex.bumpMap, bumpScale: 0.12, color: 0xb91c1c, roughness: 0.6 })
      );
      body.position.y = 0.65;
      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 0.45, 5),
        new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.75, roughness: 0.2 })
      );
      crown.position.y = 1.5;
      this.mesh.add(crown);
      barY = 2.05;
      eyeY = 0.82;
      eyeZ = 0.62;
    } else {
      body = new THREE.Mesh(
        new THREE.SphereGeometry(0.48, 12, 10),
        new THREE.MeshStandardMaterial({ color: normalColor, roughness: 0.18, transparent: true, opacity: 0.92 })
      );
      body.scale.set(1.05, 0.85, 1.05);
      body.position.y = 0.4;
      eyeY = 0.48;
      eyeZ = 0.44;
    }

    body.castShadow = true;
    this.mesh.add(body);

    // Cute Eyes so enemies feel alive!
    const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    const eyeOffset = kind === 'boss' ? 0.26 : 0.16;
    const eyeRadius = kind === 'boss' ? 0.12 : 0.08;
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius, 8, 8), eyeWhiteMat);
      eye.position.set(side * eyeOffset, eyeY, eyeZ);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius * 0.55, 6, 6), pupilMat);
      pupil.position.set(0, 0, eyeRadius * 0.65);
      eye.add(pupil);
      this.mesh.add(eye);
    }

    // HP Bar
    const barWidth = kind === 'boss' ? 1.4 : 1.0;
    this.barHalfWidth = (barWidth - 0.04) / 2;
    const hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(barWidth, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x334155, side: THREE.DoubleSide })
    );
    hpBg.position.y = barY;
    hpBg.rotation.x = -Math.PI / 4;
    this.mesh.add(hpBg);

    this.hpFill = new THREE.Mesh(
      new THREE.PlaneGeometry(barWidth - 0.04, 0.1),
      new THREE.MeshBasicMaterial({ color: kind === 'boss' ? 0xfacc15 : 0x22c55e, side: THREE.DoubleSide })
    );
    this.hpFill.position.y = barY;
    this.hpFill.position.z = 0.01;
    this.hpFill.rotation.x = -Math.PI / 4;
    this.mesh.add(this.hpFill);

    const start = gridToWorld(PATH_WAYPOINTS[0][0], PATH_WAYPOINTS[0][1]);
    this.mesh.position.set(start.x, 0.15, start.z);
    this.addMarker();
    this.initTint();
    scene.add(this.mesh);
  }

  addMarker() {
    const m = getEnemyRingMats(this.kind);
    this.marker = new THREE.Group();
    this.marker.add(new THREE.Mesh(ENEMY_RING_GEO, m.ring), new THREE.Mesh(ENEMY_DISC_GEO, m.disc));
    this.markerBase = ENEMY_RING_SCALE[this.kind] || 1;
    this.marker.scale.setScalar(this.markerBase);
    this.marker.position.y = 0.1;
    this.markerT = Math.random() * 6;
    this.burnT = 0;
    this.burnTick = 0;
    this.bigHit = false;
    this.mesh.add(this.marker);
  }

  ignite(seconds) {
    this.burnT = Math.max(this.burnT, seconds);
  }

  // Give each enemy its own materials so hit-flash / freeze tint never leaks to other enemies.
  initTint() {
    this.tints = [];
    this.flashT = 0;
    this.pendingDmg = 0;
    this.dmgTimer = 0;
    this.tintActive = false;
    const cloned = new Map();
    const seen = new Set();
    this.mesh.traverse((obj) => {
      if (!obj.isMesh || Array.isArray(obj.material) || !obj.material || !obj.material.emissive) return;
      let m = obj.material;
      if (m.userData.shared === true) {
        if (!cloned.has(m)) {
          const c = m.clone();
          c.userData.shared = false;
          cloned.set(m, c);
        }
        m = cloned.get(m);
        obj.material = m;
      }
      if (seen.has(m)) return;
      seen.add(m);
      this.tints.push({ m, c: m.color.clone(), e: m.emissive.clone(), i: m.emissiveIntensity });
    });
  }

  updateTint(dt) {
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);
    const frozen = this.slowTimer > 0 && this.slowFactor < 1;
    if (!frozen && this.flashT <= 0 && !this.tintActive) return;
    const flash = this.flashT / 0.12;
    for (const t of this.tints) {
      const m = t.m;
      m.color.copy(t.c);
      m.emissive.copy(t.e);
      m.emissiveIntensity = t.i;
      if (frozen) {
        m.color.lerp(ICE_TINT, 0.55);
        m.emissive.lerp(ICE_TINT, 0.5);
        m.emissiveIntensity = Math.max(t.i, 0.3);
      }
      if (flash > 0) {
        m.emissive.lerp(WHITE, flash);
        m.emissiveIntensity = t.i + (0.9 - t.i) * flash;
      }
    }
    this.tintActive = frozen || this.flashT > 0;
  }

  flushDmgText() {
    if (this.pendingDmg <= 0) return;
    fx.floatText(this.mesh.position, this.bigHit ? `-${Math.round(this.pendingDmg)}!` : `-${Math.round(this.pendingDmg)}`, this.bigHit ? 'dmg big' : 'dmg');
    this.pendingDmg = 0;
    this.bigHit = false;
    this.dmgTimer = 0.25;
  }

  applySlow(factor, duration) {
    if (this.immuneSlow) {
      if (this.immuneT <= 0) {
        this.immuneT = 1.2;
        fx.floatText(this.mesh.position, '免疫冰凍', 'dmg');
      }
      return;
    }
    this.slowFactor = factor;
    this.slowTimer = duration;
  }

  takeDamage(amount) {
    if (this.dead) return;
    this.hp -= amount;
    this.flashT = 0.12;
    this.tintActive = true;
    this.pendingDmg += amount;
    if (amount >= this.maxHp * 0.3) this.bigHit = true;
    this.refreshBar();
    if (this.hp <= 0) {
      this.dead = true;
      sound.playEnemyDefeat();
      this.flushDmgText();
      this.deathFx();
      this.dispose();
    }
  }

  refreshBar() {
    const ratio = Math.max(0, this.hp / this.maxHp);
    this.hpFill.material.color.setHex(ratio > 0.6 ? 0x22c55e : ratio > 0.3 ? 0xfacc15 : 0xef4444);
    this.hpFill.scale.x = Math.max(0.001, ratio);
    this.hpFill.position.x = -(1 - ratio) * this.barHalfWidth;
  }

  // Healer / rally-banner pulses. `enemies` is the live list from the game loop.
  auraTick(dt, enemies) {
    this.auraT -= dt;
    if (this.auraT > 0) return;
    const p = this.mesh.position;
    if (this.kind === 'healer') {
      this.auraT = 1.4;
      effects.push(new HitEffect(p, 0x4ade80, HEAL_RADIUS * 0.7, this.scene, 0.5));
      for (const e of enemies) {
        if (e === this || e.dead || e.hp >= e.maxHp) continue;
        if (e.mesh.position.distanceToSquared(p) > HEAL_RADIUS * HEAL_RADIUS) continue;
        const amt = Math.min(e.maxHp - e.hp, Math.round(e.maxHp * 0.07));
        e.hp += amt;
        e.refreshBar();
        fx.floatText(e.mesh.position, `+${amt}`, 'heal');
      }
    } else {
      this.auraT = 0.3;
      for (const e of enemies) {
        if (e === this || e.dead) continue;
        if (e.mesh.position.distanceToSquared(p) > HEAL_RADIUS * HEAL_RADIUS) continue;
        e.rallyT = 0.7;
        _sparkPos.copy(e.mesh.position);
        _sparkPos.y += 0.9;
        fx.burst(_sparkPos, { count: 1, color: 0xc4b5fd, speed: 0.6, size: 0.12, life: 0.4, gravity: -1.5, up: 1 });
      }
    }
  }

  deathFx() {
    _sparkPos.copy(this.mesh.position);
    _sparkPos.y += 0.6;
    fx.burst(_sparkPos, { count: this.kind === 'boss' ? 22 : 12, color: 0xe2e8f0, speed: 3.4, size: 0.14, life: 0.7, gravity: 9, glow: false });
    fx.coins(this.mesh.position, this.kind === 'boss' ? 6 : this.kind === 'tank' ? 4 : 2);
    fx.coinFly(this.mesh.position, this.kind === 'boss' ? 9 : this.kind === 'tank' ? 5 : 3);
    fx.floatText(this.mesh.position, `+${this.reward}`, 'gold');
    if (this.kind === 'boss') {
      fx.shake(0.3, 0.45);
      fx.flash('#fde68a', 300, 0.35);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.remove(this.mesh);
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.modelMesh);
      this.mixer = null;
    }
    disposeObject(this.mesh);
  }

  update(dt, enemies) {
    if (this.dead) return;
    this.updateTint(dt);
    if (this.immuneT > 0) this.immuneT -= dt;
    if (this.rallyT > 0) this.rallyT -= dt;
    if ((this.kind === 'healer' || this.kind === 'rally') && enemies) this.auraTick(dt, enemies);
    if (this.kind === 'boss' && this.marker) {
      this.markerT += dt;
      this.marker.scale.setScalar(this.markerBase * (1 + 0.08 * Math.sin(this.markerT * 5)));
    }
    if (this.burnT > 0) {
      this.burnT -= dt;
      this.burnTick -= dt;
      if (this.burnTick <= 0) {
        this.burnTick = 0.1;
        _sparkPos.copy(this.mesh.position);
        _sparkPos.y += 0.5;
        fx.burst(_sparkPos, { count: 1, color: Math.random() > 0.5 ? 0xf97316 : 0xfde047, speed: 0.9, size: 0.12, life: 0.45, gravity: -2.5, up: 1 });
      }
    }
    if (this.pendingDmg > 0) {
      this.dmgTimer -= dt;
      if (this.dmgTimer <= 0) this.flushDmgText();
    } else if (this.dmgTimer > 0) {
      this.dmgTimer -= dt;
    }
    if (this.mixer) this.mixer.update(dt * this.slowFactor);
    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) this.slowFactor = 1;
    }

    const nextIdx = this.waypointIndex + 1;
    if (nextIdx >= PATH_WAYPOINTS.length) {
      this.reachedEnd = true;
      this.dead = true;
      this.dispose();
      return;
    }

    const targetPos = gridToWorld(PATH_WAYPOINTS[nextIdx][0], PATH_WAYPOINTS[nextIdx][1]);
    targetPos.y = 0.15;
    const dir = targetPos.clone().sub(this.mesh.position);
    const dist = dir.length();
    const step = this.baseSpeed * this.slowFactor * (this.rallyT > 0 ? RALLY_BOOST : 1) * dt;

    if (dist <= step) {
      this.mesh.position.copy(targetPos);
      this.waypointIndex = nextIdx;
    } else {
      dir.normalize();
      this.mesh.position.addScaledVector(dir, step);
      if (this.modelMesh) {
        this.modelMesh.rotation.y = Math.atan2(dir.x, dir.z);
      }
    }

    // Only bounce fallback non-animated meshes
    if (!this.mixer) {
      const hop = Math.abs(Math.sin(performance.now() * 0.008 * this.baseSpeed)) * 0.16;
      this.mesh.position.y = 0.15 + hop;
    }
  }
}
