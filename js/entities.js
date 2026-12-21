import * as THREE from 'three';
import { ACTIVE_PATHS, gridToWorld } from './scene.js';
import { sound } from './sound.js';
import { createStoneTextures, createWoodTexture, createRoofTileTextures } from './textures.js';
import { fx } from './fx.js';
import { cloneModel, cloneNormalizedTower, tintModel, tintSkeletonOutfit, createModelMixer, findClip, equipSkeletonWeapons, equipAllyWeapons, disposeObject } from './models.js';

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
// Each enemy kind now has its own dedicated 3D model!
const ENEMY_MODEL_KIND = {};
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

// One-shot body animations. Kinds missing from a table (the skeletons have only walk/run/idle
// clips) get a procedural fallback instead: a forward lunge to attack, a backward topple to die.
const ACTION_CLIPS = {
  molten: { attack: ['1H_Melee_Attack_Chop'] },
  healer: { cast: ['Spellcast_Shoot'] },
};
const DEATH_CLIPS = ['Death_A'];
const LUNGE_TIME = 0.45;
const LUNGE_ANGLE = 0.4;
const TOPPLE_TIME = 0.4;
const CORPSE_HOLD = 0.45;
const CORPSE_SINK = 0.5;
const easeOutCubic = (p) => 1 - (1 - p) ** 3;

// A defeated enemy's body: it is already out of the enemies list (gold paid, no longer
// targetable), this only plays the death motion, rests, sinks into the ground and frees it.
class EnemyCorpse {
  constructor(enemy) {
    this.e = enemy;
    this.dead = false;
    this.t = 0;
    for (const o of [enemy.hpBg, enemy.hpFill, enemy.marker]) if (o) o.visible = false;
    for (const t of enemy.tints || []) {
      t.m.color.copy(t.c);
      t.m.emissive.copy(t.e);
      t.m.emissiveIntensity = t.i;
    }
    const clip = enemy.mixer && findClip(enemy.modelKey, DEATH_CLIPS);
    if (clip) {
      enemy.mixer.stopAllAction();
      enemy.modelMesh.rotation.x = 0;
      const a = enemy.mixer.clipAction(clip);
      a.reset();
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      a.play();
      this.fallT = clip.duration;
      this.procedural = false;
    } else {
      this.fallT = TOPPLE_TIME;
      this.procedural = true;
      this.startX = enemy.modelMesh.rotation.x;
    }
    this.sinkStart = this.fallT + CORPSE_HOLD;
    this.baseY = enemy.mesh.position.y;
  }

  update(dt) {
    if (this.dead) return;
    const e = this.e;
    this.t += dt;
    if (this.procedural) {
      const p = Math.min(1, this.t / this.fallT);
      e.modelMesh.rotation.x = this.startX + (-Math.PI / 2 - this.startX) * easeOutCubic(p);
    } else {
      e.mixer.update(dt);
    }
    if (this.t > this.sinkStart) {
      const k = Math.min(1, (this.t - this.sinkStart) / CORPSE_SINK);
      e.mesh.position.y = this.baseY - 0.8 * k;
      if (k >= 1) {
        this.dead = true;
        e.dispose();
      }
    }
  }
}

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
  arrow:     { name: '弓箭塔', cost: 50,  hp: 120, range: 5.5, cooldown: 1.0,  damage: 22, color: 0xf59e0b, projColor: 0xfbbf24, desc: '射程遠、攻速快 · 單體主力輸出' },
  magic:     { name: '魔法塔', cost: 80,  hp: 120, range: 4.8, cooldown: 1.86, damage: 40, splash: 2.2, color: 0x8b5cf6, projColor: 0xc084fc, desc: '範圍魔法爆炸 · 同時擊傷多隻怪' },
  ice:       { name: '冰凍塔', cost: 70,  hp: 150, range: 4.5, cooldown: 1.57, damage: 14, slow: 0.5, color: 0x06b6d4, projColor: 0x67e8f9, desc: '命中減速 50% · 熔岩怪免疫' },
  fire:      { name: '火焰塔', cost: 90,  hp: 150, range: 4.2, cooldown: 0.64, damage: 18, color: 0xef4444, projColor: 0xf97316, desc: '高速連射 · 附帶持續燃燒傷害' },
  lightning: { name: '雷電塔', cost: 100, hp: 120, range: 6.5, cooldown: 1.43, damage: 55, color: 0xeab308, projColor: 0xfef08a, desc: '超遠距瞬發閃電 · 專打高血量' },
  cannon:    { name: '砲彈塔', cost: 120, hp: 195, range: 5.0, cooldown: 2.57, damage: 70, splash: 2.8, color: 0x334155, projColor: 0xff6b35, desc: '重砲大範圍濺射 · 剋制坦克群' },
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
    this.maxHp = this.baseConfig.hp || 100;
    this.hp = this.maxHp;
    this.broken = false;
    this.smokeT = 0;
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

    // Floating durability bar (hidden while at full HP)
    this.hpBar = new THREE.Group();
    this.hpBar.position.y = 3.25;
    this.hpBar.visible = false;
    const hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x334155, side: THREE.DoubleSide })
    );
    hpBg.rotation.x = -Math.PI / 4;
    this.hpBar.add(hpBg);
    this.hpFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.96, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide })
    );
    this.hpFill.position.z = 0.01;
    this.hpFill.rotation.x = -Math.PI / 4;
    this.hpBar.add(this.hpFill);
    this.mesh.add(this.hpBar);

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

  takeDamage(amount) {
    if (this.broken) return;
    this.hp = Math.max(0, this.hp - amount);
    const ratio = this.hp / this.maxHp;
    this.hpBar.visible = true;
    this.hpFill.material.color.setHex(ratio > 0.6 ? 0x22c55e : ratio > 0.3 ? 0xfacc15 : 0xef4444);
    this.hpFill.scale.x = Math.max(0.001, ratio);
    this.hpFill.position.x = -(1 - ratio) * 0.48;
    fx.floatText(this.position, `-${amount}`, 'dmg');

    if (this.hp <= 0) {
      this.broken = true;
      this.setFever(false);
      fx.floatText(this.position, '損壞停擺!', 'dmg big');
      _sparkPos.copy(this.position);
      _sparkPos.y += 1.2;
      fx.burst(_sparkPos, { count: 16, color: 0x94a3b8, speed: 3, size: 0.16, life: 0.7, gravity: 4, glow: false });
    }
  }

  repair() {
    this.hp = this.maxHp;
    this.broken = false;
    this.hpBar.visible = false;
    _sparkPos.copy(this.position);
    _sparkPos.y += 1.2;
    fx.burst(_sparkPos, { count: 18, color: 0x4ade80, speed: 3.5, size: 0.14, life: 0.7, gravity: -1.5, up: 1 });
    fx.floatText(this.position, '修復完成!', 'heal');
    sound.playBuild();
  }

  upgrade(costPaid) {
    if (this.level >= this.maxLevel) return false;
    this.level += 1;
    this.totalSpent += costPaid;
    this.maxHp = Math.round(this.maxHp * 1.4);
    this.hp = this.maxHp;
    this.broken = false;
    this.hpBar.visible = false;
    this.config.damage = Math.round(this.config.damage * UPGRADE_DMG_MULT);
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
    const wrapper = new THREE.Group();
    // Clean stylized medieval palette matching KayKit's crisp flat-shaded look
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.78, flatShading: true });
    const lightStoneMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.75, flatShading: true });
    const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85, flatShading: true });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x854d27, roughness: 0.82, flatShading: true });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.32 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.78, roughness: 0.22 });

    if (this.type === 'arrow') {
      // 1. Original KayKit Open-Top Stone Tower + Rotating Wooden Crossbow
      const glb = cloneModel('tower_arrow', 1.28);
      if (glb) {
        tintModel(glb, 0xf5e6c4, 0x000000, 0);
        glb.position.y = 0.04;
        wrapper.add(glb);
      }
      const turret = new THREE.Group();
      turret.position.y = 1.98;
      turret.scale.set(1.22, 1.22, 1.22);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.88), woodMat);
      stock.position.set(0, 0.06, 0.15);
      turret.add(stock);
      for (const side of [-1, 1]) {
        const limb = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.1), woodMat);
        limb.position.set(side * 0.24, 0.08, 0.45);
        limb.rotation.y = side * -0.35;
        turret.add(limb);
      }
      const string = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.025, 0.025), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
      string.position.set(0, 0.08, 0.26);
      turret.add(string);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 4), goldMat);
      arrow.rotation.x = Math.PI / 2;
      arrow.position.set(0, 0.12, 0.68);
      turret.add(arrow);
      this.loadedArrow = arrow;
      wrapper.add(turret);
      this.turret = turret;
    } else if (this.type === 'magic') {
      // 2. Square Tapered Arcane Obelisk Tower (4-sided rotated 45° + Flying Buttresses)
      const arcaneStone = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.8, flatShading: true });
      const purpleRoofMat = new THREE.MeshStandardMaterial({ color: 0x7e22ce, roughness: 0.55, flatShading: true });
      const runeGlowMat = new THREE.MeshStandardMaterial({ color: 0xe879f9, emissive: 0xa855f7, emissiveIntensity: 0.85, roughness: 0.15 });

      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.28, 1.42), darkStoneMat);
      plinth.position.y = 0.14;
      plinth.castShadow = true;
      wrapper.add(plinth);

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.72, 1.2, 4), arcaneStone);
      body.position.y = 0.88;
      body.rotation.y = Math.PI / 4;
      body.castShadow = true;
      wrapper.add(body);

      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.45, 0.14), runeGlowMat);
        win.position.set(Math.sin(a) * 0.45, 0.85, Math.cos(a) * 0.45);
        win.rotation.y = a;
        wrapper.add(win);
      }

      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.16), lightStoneMat);
        pillar.position.set(Math.cos(a) * 0.68, 0.72, Math.sin(a) * 0.68);
        pillar.castShadow = true;
        wrapper.add(pillar);
      }

      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 0.95), goldMat);
      collar.position.y = 1.52;
      wrapper.add(collar);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.82, 0.92, 4), purpleRoofMat);
      roof.position.y = 2.06;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      wrapper.add(roof);

      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), runeGlowMat);
      crystal.position.y = 3.05;
      crystal.castShadow = true;
      wrapper.add(crystal);
      this.crystal = crystal;
      this.crystalBaseY = 3.05;

      const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.038, 8, 24), goldMat);
      ring1.position.y = 3.05;
      ring1.rotation.x = Math.PI / 3;
      wrapper.add(ring1);
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.032, 8, 24), goldMat);
      ring2.position.y = 3.05;
      ring2.rotation.y = Math.PI / 3;
      ring2.rotation.x = -Math.PI / 4;
      wrapper.add(ring2);
      this.magicRings = [ring1, ring2];
    } else if (this.type === 'ice') {
      // 3. Stepped Hexagonal Frost Bastion (6-sided wide lower tier + narrow upper tier)
      const frostStone = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8, flatShading: true });
      const snowMat = new THREE.MeshStandardMaterial({ color: 0xf0f9ff, roughness: 0.68, flatShading: true });
      const iceMat = new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.55,
        roughness: 0.1,
        metalness: 0.2,
        transparent: true,
        opacity: 0.9,
      });

      const lowerTier = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.9, 0.62, 6), frostStone);
      lowerTier.position.y = 0.31;
      lowerTier.castShadow = true;
      wrapper.add(lowerTier);

      const snowMid = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.78, 0.14, 6), snowMat);
      snowMid.position.y = 0.68;
      wrapper.add(snowMid);

      const upperTier = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.62, 0.7, 6), lightStoneMat);
      upperTier.position.y = 1.08;
      upperTier.castShadow = true;
      wrapper.add(upperTier);

      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.12), iceMat);
        win.position.set(Math.sin(a) * 0.54, 1.08, Math.cos(a) * 0.54);
        win.rotation.y = a;
        wrapper.add(win);
      }

      const snowRim = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.56, 0.18, 6), snowMat);
      snowRim.position.y = 1.5;
      snowRim.castShadow = true;
      wrapper.add(snowRim);

      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.95, 6), iceMat);
      spire.position.y = 2.05;
      spire.castShadow = true;
      wrapper.add(spire);

      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const shard = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.6, 5), iceMat);
        shard.position.set(Math.cos(a) * 0.36, 1.82, Math.sin(a) * 0.36);
        shard.rotation.z = -Math.cos(a) * 0.38;
        shard.rotation.x = Math.sin(a) * 0.38;
        wrapper.add(shard);
      }

      const frostGroup = new THREE.Group();
      frostGroup.position.y = 3.0;
      frostGroup.scale.set(1.15, 1.15, 1.15);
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
      frostGroup.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.16), iceMat));
      wrapper.add(frostGroup);
      this.crystal = frostGroup;
      this.crystalBaseY = 3.0;
    } else if (this.type === 'fire') {
      // 4. Tapered Round Brick Kiln / Blast Furnace (16-sided smooth kiln + stone chimney ribs)
      const kilnMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.82, flatShading: true });
      const trimStone = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.8, flatShading: true });
      const magmaMat = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.95 });

      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.94, 0.26, 16), trimStone);
      plinth.position.y = 0.13;
      plinth.castShadow = true;
      wrapper.add(plinth);

      const kilnBody = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.82, 1.18, 16), kilnMat);
      kilnBody.position.y = 0.84;
      kilnBody.castShadow = true;
      wrapper.add(kilnBody);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.52, 0.16, 16), ironMat);
      collar.position.y = 1.48;
      wrapper.add(collar);

      // 3 protruding stone furnace ducts around the round kiln
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        const duct = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.55, 0.28), trimStone);
        duct.position.set(Math.sin(a) * 0.62, 0.52, Math.cos(a) * 0.62);
        duct.rotation.y = a;
        duct.castShadow = true;
        wrapper.add(duct);

        const glow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, 0.08), magmaMat);
        glow.position.set(Math.sin(a) * 0.74, 0.48, Math.cos(a) * 0.74);
        glow.rotation.y = a;
        wrapper.add(glow);
      }

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.36, 0.32, 12), ironMat);
      bowl.position.y = 1.7;
      bowl.castShadow = true;
      wrapper.add(bowl);

      const magmaPool = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.08, 12), magmaMat);
      magmaPool.position.y = 1.84;
      wrapper.add(magmaPool);

      this.fireParticles = [];
      const fireColors = [0xfef08a, 0xfacc15, 0xf97316, 0xef4444];
      for (let i = 0; i < 16; i++) {
        const pMat = new THREE.MeshBasicMaterial({ color: fireColors[i % fireColors.length], transparent: true, opacity: 0.9 });
        const p = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), pMat);
        const phase = i / 16;
        p.userData = { phase, speed: 0.9 + Math.random() * 0.5, ox: (Math.random() - 0.5) * 0.4, oz: (Math.random() - 0.5) * 0.4, baseY: 1.9 };
        p.position.set(p.userData.ox, 1.9 + phase * 1.15, p.userData.oz);
        wrapper.add(p);
        this.fireParticles.push(p);
      }
    } else if (this.type === 'lightning') {
      // 5. Stepped Copper & Iron Tesla Spire with Floating Lightning Bolt
      const copperMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.82, roughness: 0.22 });
      const step1 = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.9, 0.32, 8), darkStoneMat);
      step1.position.y = 0.16;
      step1.castShadow = true;
      wrapper.add(step1);

      const step2 = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.7, 0.42, 8), copperMat);
      step2.position.y = 0.52;
      step2.castShadow = true;
      wrapper.add(step2);

      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 1.45, 10), ironMat);
      spire.position.y = 1.45;
      spire.castShadow = true;
      wrapper.add(spire);

      for (const [cy, r] of [[1.15, 0.46], [1.45, 0.38], [1.75, 0.3], [2.02, 0.22]]) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(r, 0.052, 8, 22), copperMat);
        coil.rotation.x = Math.PI / 2;
        coil.position.y = cy;
        wrapper.add(coil);
      }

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
      bolt.position.y = 2.75;
      bolt.castShadow = true;
      wrapper.add(bolt);
      this.crystal = bolt;
      this.crystalBaseY = 2.75;
    } else {
      // 6. Original KayKit Catapult Siege Tower
      const glb = cloneModel('tower_cannon', 1.28);
      if (glb) {
        tintModel(glb, 0x8b96a5, 0x000000, 0);
        glb.position.y = 0.04;
        wrapper.add(glb);
      }
    }

    return wrapper;
  }

  animateVisuals(dt) {
    if (this.atkAnim > 0) this.atkAnim = Math.max(0, this.atkAnim - dt * 1.45);
    const a = this.atkAnim || 0;
    const arc = Math.sin(a * Math.PI); // smooth 0 -> 1 -> 0 over ~0.68s

    if (this.type === 'arrow' && this.turret) {
      // Clear crossbow kickback & reload cycle visible from gameplay camera
      this.turret.position.y = 1.98 + arc * 0.14;
      this.turret.rotation.x = -arc * 0.25;
      const sc = 1.22 * (1 + arc * 0.22);
      this.turret.scale.set(sc, sc, sc);
      if (this.loadedArrow) this.loadedArrow.visible = a < 0.45;
    } else if (this.type === 'magic') {
      // Crystal surges high upward (+0.9) & expands 1.6x; twin rune rings expand wide
      if (this.crystal) {
        this.crystal.rotation.y += dt * (2.2 + arc * 14);
        this.crystal.position.y = (this.crystalBaseY || 3.05) + Math.sin(performance.now() * 0.004) * 0.1 + arc * 0.9;
        const sc = 1 + arc * 0.65;
        this.crystal.scale.set(sc, sc, sc);
      }
      if (this.magicRings) {
        this.magicRings[0].rotation.z += dt * (1.2 + arc * 10);
        this.magicRings[1].rotation.z -= dt * (1.5 + arc * 12);
        const rsc = 1 + arc * 0.5;
        this.magicRings[0].scale.set(rsc, rsc, rsc);
        this.magicRings[1].scale.set(rsc, rsc, rsc);
        this.magicRings[0].position.y = 3.05 + arc * 0.55;
        this.magicRings[1].position.y = 3.05 + arc * 0.55;
      }
    } else if (this.type === 'ice') {
      // Frost snowflake pulses to 2.0x size & rises slightly
      if (this.crystal) {
        this.crystal.rotation.y += dt * (2.0 + arc * 12);
        this.crystal.position.y = (this.crystalBaseY || 3.0) + Math.sin(performance.now() * 0.004) * 0.1 + arc * 0.45;
        const sc = 1.15 * (1 + arc * 0.85);
        this.crystal.scale.set(sc, sc, sc);
      }
    } else if (this.type === 'lightning') {
      // Lightning bolt leaps high (+0.75) & flashes to 2.0x size
      if (this.crystal) {
        this.crystal.rotation.y += dt * (2.4 + arc * 16);
        this.crystal.position.y = (this.crystalBaseY || 2.75) + Math.sin(performance.now() * 0.004) * 0.1 + arc * 0.75;
        const sc = 1 + arc * 0.95;
        this.crystal.scale.set(sc, sc, sc);
      }
    } else if (this.type === 'cannon') {
      // Heavy catapult tower pitches prominently forward & jumps slightly
      this.mesh.rotation.x = arc * 0.28;
      if (this.landed) this.mesh.position.y = 0.2 + arc * 0.22;
    }

    if (this.fireParticles) {
      const boost = this.type === 'fire' ? 1 + arc * 2.2 : 1;
      for (const p of this.fireParticles) {
        p.userData.phase = (p.userData.phase + dt * p.userData.speed * boost) % 1;
        const t = p.userData.phase;
        const baseY = p.userData.baseY || 1.88;
        p.position.y = baseY + t * (1.15 + arc * 1.45);
        p.position.x = p.userData.ox * (1 - t * 0.5) + Math.sin(t * 8 + p.userData.ox * 10) * 0.08;
        p.position.z = p.userData.oz * (1 - t * 0.5);
        const s = Math.max(0.1, (1 - t) * (1.25 + arc * 0.85));
        p.scale.set(s, s * 1.4, s);
        p.material.opacity = (1 - t) * 0.95;
      }
    }
  }

  update(dt, enemies, projectiles, scene) {
    this.updateExtras(dt);
    if (this.broken) {
      this.smokeT -= dt;
      if (this.smokeT <= 0) {
        this.smokeT = 0.25;
        _sparkPos.copy(this.position);
        _sparkPos.y += 1.5;
        fx.burst(_sparkPos, { count: 1, color: 0x64748b, speed: 0.7, size: 0.18, life: 0.7, gravity: -1.8, up: 1, glow: false });
      }
      return;
    }
    this.animateVisuals(dt);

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
      this.atkAnim = 1;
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

    // Hit if this frame's step would reach the target; otherwise a big step (2x speed, low fps)
    // overshoots and the shot bounces back and forth around the enemy.
    if (dist < 0.35 || dist <= this.speed * dt) {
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
  constructor(wave, scene, kind = 'normal', pathIndex = 0) {
    this.scene = scene;
    this.kind = kind;
    this.path = ACTIVE_PATHS[pathIndex] || ACTIVE_PATHS[0];
    this.waypointIndex = 0;

    // Late waves ramp up faster than linearly (after wave 5 the extra term grows with the square).
    const late = Math.max(0, wave - 5);
    const baseHp = 45 + wave * 22 + late * late * LATE_HP_QUAD;
    const baseSpd = (2.2 + Math.min(wave * 0.14, 1.4)) * 0.7;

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
    this.towerAtkT = 1.14;
    this.allyAtkT = 0.6;
    this.blockedBy = null;
    this.dead = false;
    this.reachedEnd = false;

    this.mesh = new THREE.Group();
    const modelKind = ENEMY_MODEL_KIND[kind] || kind;
    const scaleMult = kind === 'boss' ? 0.85 : (kind === 'tank' || kind === 'molten') ? 0.72 : kind === 'healer' ? 0.68 : (kind === 'runner' || kind === 'rally') ? 0.6 : 0.65;
    const glbEnemy = cloneModel(`enemy_${modelKind}`, scaleMult * ENEMY_SCALE);
    if (glbEnemy) {
      if (kind === 'runner') tintSkeletonOutfit(glbEnemy, 0x4ade80, 0x15803d, 0.18);
      else if (kind === 'tank') tintSkeletonOutfit(glbEnemy, 0xfbbf24, 0x92400e, 0.15);
      else if (kind === 'boss') tintSkeletonOutfit(glbEnemy, 0xf43f5e, 0x881337, 0.35);
      equipSkeletonWeapons(glbEnemy, kind);
      glbEnemy.position.y = 0.05;
      this.modelMesh = glbEnemy;
      // Yaw first, then pitch, so lunges and topples tilt along the enemy's own facing.
      glbEnemy.rotation.order = 'YXZ';
      this.modelKey = `enemy_${modelKind}`;
      this.actionT = 0;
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
      this.hpBg = hpBg;

      this.hpFill = new THREE.Mesh(
        new THREE.PlaneGeometry(barWidth - 0.04, 0.1),
        new THREE.MeshBasicMaterial({ color: kind === 'boss' ? 0xfacc15 : 0x22c55e, side: THREE.DoubleSide })
      );
      this.hpFill.position.y = barY;
      this.hpFill.position.z = 0.01;
      this.hpFill.rotation.x = -Math.PI / 4;
      this.mesh.add(this.hpFill);

      const start = gridToWorld(this.path[0][0], this.path[0][1]);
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

    const start = gridToWorld(this.path[0][0], this.path[0][1]);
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
      if (this.modelMesh) effects.push(new EnemyCorpse(this));
      else this.dispose();
    }
  }

  // Play a one-shot clip ('attack' / 'cast'), or a forward lunge when the model has none.
  // `facePos`, if given, turns the enemy toward it for the duration.
  playAction(type, facePos) {
    if (!this.modelMesh) return;
    this.faceYaw = facePos
      ? Math.atan2(facePos.x - this.mesh.position.x, facePos.z - this.mesh.position.z)
      : null;
    const names = ACTION_CLIPS[this.kind] && ACTION_CLIPS[this.kind][type];
    const clip = names && this.mixer && findClip(this.modelKey, names);
    if (clip) {
      const a = this.mixer.clipAction(clip);
      a.reset();
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      a.fadeIn(0.1).play();
      if (this.mixer.baseAction) this.mixer.baseAction.fadeOut(0.1);
      this.oneShot = a;
      this.lunge = false;
      this.actionT = this.actionDur = clip.duration;
    } else if (type === 'attack') {
      this.lunge = true;
      this.actionT = this.actionDur = LUNGE_TIME;
    }
  }

  actionTick(dt) {
    if (this.actionT <= 0) return;
    this.actionT -= dt;
    if (this.lunge) {
      const p = 1 - Math.max(0, this.actionT) / this.actionDur;
      this.modelMesh.rotation.x = Math.sin(p * Math.PI) * LUNGE_ANGLE;
    }
    if (this.actionT > 0) return;
    if (this.oneShot) {
      this.oneShot.fadeOut(0.15);
      if (this.mixer.baseAction) this.mixer.baseAction.reset().fadeIn(0.15).play();
      this.oneShot = null;
    }
    this.modelMesh.rotation.x = 0;
    this.lunge = false;
    this.faceYaw = null;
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
      let healed = false;
      for (const e of enemies) {
        if (e === this || e.dead || e.hp >= e.maxHp) continue;
        if (e.mesh.position.distanceToSquared(p) > HEAL_RADIUS * HEAL_RADIUS) continue;
        const amt = Math.min(e.maxHp - e.hp, Math.round(e.maxHp * 0.07));
        e.hp += amt;
        e.refreshBar();
        fx.floatText(e.mesh.position, `+${amt}`, 'heal');
        healed = true;
      }
      if (healed) this.playAction('cast');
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

  attackTowerTick(dt, towers) {
    const cfg =
      this.kind === 'boss'   ? { range: 5.2, cd: 2.57, dmg: 40, color: 0xf43f5e } :
      this.kind === 'molten' ? { range: 2.6, cd: 2.29, dmg: 30, color: 0xf97316 } :
      this.kind === 'tank'   ? { range: 2.6, cd: 2.29, dmg: 25, color: 0xfbbf24 } : null;
    if (!cfg || !towers || towers.length === 0) return;

    this.towerAtkT -= dt;
    if (this.towerAtkT > 0) return;

    let target = null;
    let bestD2 = cfg.range * cfg.range;
    for (const t of towers) {
      if (t.broken) continue;
      const d2 = t.position.distanceToSquared(this.mesh.position);
      if (d2 <= bestD2) {
        bestD2 = d2;
        target = t;
      }
    }
    if (!target) return;

    this.towerAtkT = cfg.cd;
    _boltFrom.copy(this.mesh.position);
    _boltFrom.y += 1.0;
    _sparkPos.copy(target.position);
    _sparkPos.y += 1.2;
    this.playAction('attack', target.position);
    fx.bolt(_boltFrom, _sparkPos, cfg.color, 0.2);
    fx.burst(_sparkPos, { count: 6, color: cfg.color, speed: 2.5, size: 0.12, life: 0.35, gravity: 4 });
    target.takeDamage(cfg.dmg);
  }

  update(dt, enemies, towers, allies) {
    if (this.dead) return;
    this.updateTint(dt);
    if (this.immuneT > 0) this.immuneT -= dt;
    if (this.rallyT > 0) this.rallyT -= dt;
    if ((this.kind === 'healer' || this.kind === 'rally') && enemies) this.auraTick(dt, enemies);
    this.attackTowerTick(dt, towers);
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
    if (this.modelMesh) this.actionTick(dt * this.slowFactor);
    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) this.slowFactor = 1;
    }

    // Check if an allied melee troop is engaging/blocking this enemy
    let blocker = null;
    if (allies && allies.length > 0) {
      let bestD2 = 1.65 * 1.65;
      for (const a of allies) {
        if (a.dead || a.kind === 'archer') continue;
        const d2 = a.mesh.position.distanceToSquared(this.mesh.position);
        if (d2 <= bestD2) {
          bestD2 = d2;
          blocker = a;
        }
      }
    }
    this.blockedBy = blocker;

    if (blocker) {
      if (this.modelMesh) {
        this.modelMesh.rotation.y = Math.atan2(
          blocker.mesh.position.x - this.mesh.position.x,
          blocker.mesh.position.z - this.mesh.position.z
        );
      }
      this.allyAtkT -= dt * this.slowFactor;
      if (this.allyAtkT <= 0) {
        const atkDmg =
          this.kind === 'boss' ? 36 :
          this.kind === 'molten' ? 24 :
          this.kind === 'tank' ? 18 :
          this.kind === 'runner' ? 11 :
          this.kind === 'healer' ? 8 : 13;
        this.allyAtkT = this.kind === 'runner' ? 0.9 : 1.15;
        this.playAction('attack', blocker.mesh.position);
        blocker.takeDamage(atkDmg);
      }
      if (this.kind !== 'boss') return;
    }

    const nextIdx = this.waypointIndex + 1;
    if (nextIdx >= this.path.length) {
      this.reachedEnd = true;
      this.dead = true;
      this.dispose();
      return;
    }

    const targetPos = gridToWorld(this.path[nextIdx][0], this.path[nextIdx][1]);
    targetPos.y = 0.15;
    const dir = targetPos.clone().sub(this.mesh.position);
    const dist = dir.length();
    const blockMult = blocker && this.kind === 'boss' ? 0.35 : 1;
    const step = this.baseSpeed * this.slowFactor * (this.rallyT > 0 ? RALLY_BOOST : 1) * blockMult * dt;

    if (dist <= step) {
      this.mesh.position.copy(targetPos);
      this.waypointIndex = nextIdx;
    } else {
      dir.normalize();
      this.mesh.position.addScaledVector(dir, step);
      if (this.modelMesh) {
        this.modelMesh.rotation.y = this.actionT > 0 && this.faceYaw != null ? this.faceYaw : Math.atan2(dir.x, dir.z);
      }
    }

    // Only bounce fallback non-animated meshes
    if (!this.mixer) {
      const hop = Math.abs(Math.sin(performance.now() * 0.008 * this.baseSpeed)) * 0.16;
      this.mesh.position.y = 0.15 + hop;
    }
  }
}

export const TROOP_CONFIG = {
  infantry: {
    name: '步兵',
    cost: 40,
    hp: 140,
    damage: 16,
    cooldown: 1.0,
    range: 1.35,
    speed: 2.1,
    modelKey: 'ally_knight',
    scale: 0.62,
    ringColor: 0x38bdf8,
    atkClip: '1H_Melee_Attack_Chop',
    desc: '便宜耐打 · 攔截小怪守前線',
  },
  archer: {
    name: '弓兵',
    cost: 65,
    hp: 85,
    damage: 24,
    cooldown: 1.15,
    range: 4.8,
    speed: 2.0,
    modelKey: 'ally_rogue',
    scale: 0.6,
    ringColor: 0x22d3ee,
    atkClip: '2H_Ranged_Shoot',
    desc: '遠程射擊 · 後排安全輸出',
  },
  knight: {
    name: '騎士',
    cost: 120,
    hp: 320,
    damage: 42,
    cooldown: 1.1,
    range: 1.55,
    speed: 2.4,
    modelKey: 'ally_knight',
    scale: 0.76,
    ringColor: 0xfacc15,
    atkClip: '2H_Melee_Attack_Slice',
    desc: '高血高攻 · 強力反推與抗 Boss',
  },
};

class AllyProjectile {
  constructor(from, target, damage, scene) {
    this.target = target;
    this.damage = damage;
    this.scene = scene;
    this.dead = false;
    this.speed = 18;
    const vis = getProjVisual('arrow', 0x38bdf8);
    this.mesh = new THREE.Mesh(
      vis.geo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    this.mesh.position.copy(from);
    this.lastPos = target.mesh.position.clone();
    this.lastPos.y += 0.75;
    scene.add(this.mesh);
  }

  update(dt) {
    if (this.dead) return;
    if (this.target && !this.target.dead) {
      this.lastPos.copy(this.target.mesh.position);
      this.lastPos.y += 0.75;
    }
    const dir = this.lastPos.clone().sub(this.mesh.position);
    const dist = dir.length();
    const step = this.speed * dt;
    if (dist <= step + 0.15) {
      this.dead = true;
      this.scene.remove(this.mesh);
      this.mesh.material.dispose();
      if (this.target && !this.target.dead) {
        fx.burst(this.lastPos, { count: 4, color: 0x38bdf8, speed: 2.2, size: 0.1, life: 0.25, gravity: 3 });
        this.target.takeDamage(this.damage);
      }
      return;
    }
    dir.normalize();
    this.mesh.position.addScaledVector(dir, step);
    this.mesh.lookAt(this.lastPos);
  }
}

export class AllyTroop {
  constructor(kind, scene, path) {
    const cfg = TROOP_CONFIG[kind] || TROOP_CONFIG.infantry;
    this.kind = kind;
    this.cfg = cfg;
    this.scene = scene;
    // Reverse the enemy path so troops march from castle toward the enemy spawn
    this.path = path ? [...path].reverse() : [...ACTIVE_PATHS[0]].reverse();
    this.waypointIndex = 0;

    this.maxHp = cfg.hp;
    this.hp = cfg.hp;
    this.damage = cfg.damage;
    this.range = cfg.range;
    this.cooldown = cfg.cooldown;
    this.baseSpeed = cfg.speed;
    this.atkTimer = 0.2;
    this.actionT = 0;
    this.dead = false;
    this.disposed = false;
    this.flashT = 0;

    this.mesh = new THREE.Group();
    this.modelKey = cfg.modelKey;
    const glb = cloneModel(cfg.modelKey, cfg.scale * ENEMY_SCALE);
    if (glb) {
      equipAllyWeapons(glb, kind);
      if (kind === 'infantry') tintSkeletonOutfit(glb, 0xbae6fd, 0x0284c7, 0.14);
      else if (kind === 'archer') tintSkeletonOutfit(glb, 0xa5f3fc, 0x0891b2, 0.16);
      else if (kind === 'knight') tintSkeletonOutfit(glb, 0xfde047, 0xb45309, 0.28);
      glb.position.y = 0.05;
      glb.rotation.order = 'YXZ';
      this.modelMesh = glb;
      this.mixer = createModelMixer(cfg.modelKey, glb, ['Running_A', 'Walking_A', 'Idle']);
      this.mesh.add(glb);
    } else {
      const fallback = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.34, 0.9, 8),
        new THREE.MeshStandardMaterial({ color: cfg.ringColor })
      );
      fallback.position.y = 0.45;
      this.modelMesh = fallback;
      this.mesh.add(fallback);
    }

    // Blue/gold ground ring to clearly distinguish friendly troops from enemies
    const rScale = kind === 'knight' ? 1.45 : 1.15;
    this.baseRingColor = cfg.ringColor;
    this.fever = false;
    this.ringMat = new THREE.MeshBasicMaterial({ color: cfg.ringColor, transparent: true, opacity: 0.95, depthWrite: false });
    this.discMat = new THREE.MeshBasicMaterial({ color: cfg.ringColor, transparent: true, opacity: 0.26, depthWrite: false });
    const ring = new THREE.Mesh(ENEMY_RING_GEO, this.ringMat);
    const disc = new THREE.Mesh(ENEMY_DISC_GEO, this.discMat);
    ring.position.y = 0.03;
    disc.position.y = 0.025;
    const marker = new THREE.Group();
    marker.add(disc, ring);
    marker.scale.setScalar(rScale);
    this.markerBase = rScale;
    this.marker = marker;
    this.mesh.add(marker);

    // HP bar
    const barWidth = (kind === 'knight' ? 1.25 : 0.95) * 1.1;
    const barY = (kind === 'knight' ? 2.0 : 1.65) * ENEMY_SCALE * 0.95;
    this.barHalfWidth = (barWidth - 0.04) / 2;
    this.hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(barWidth, 0.13),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide })
    );
    this.hpBg.position.y = barY;
    this.hpBg.rotation.x = -Math.PI / 4;
    this.mesh.add(this.hpBg);

    this.hpFill = new THREE.Mesh(
      new THREE.PlaneGeometry(barWidth - 0.04, 0.09),
      new THREE.MeshBasicMaterial({ color: kind === 'knight' ? 0xfacc15 : 0x38bdf8, side: THREE.DoubleSide })
    );
    this.hpFill.position.y = barY;
    this.hpFill.position.z = 0.01;
    this.hpFill.rotation.x = -Math.PI / 4;
    this.mesh.add(this.hpFill);

    // Floating golden crown marker for Knight so it stands out from Infantry
    if (kind === 'knight') {
      const crown = new THREE.Mesh(STAR_GEO, STAR_MAT);
      crown.position.y = barY + 0.28;
      crown.scale.setScalar(1.35);
      this.crown = crown;
      this.mesh.add(crown);
    }

    this.initTint();

    const start = gridToWorld(this.path[0][0], this.path[0][1]);
    // Slight spawn scatter so multiple troops don't stack on top of each other
    const spread = (Math.random() - 0.5) * 0.45;
    this.mesh.position.set(start.x + spread, 0.15, start.z + spread);
    scene.add(this.mesh);
    fx.burst(new THREE.Vector3(start.x, 0.6, start.z), { count: 8, color: cfg.ringColor, speed: 2.5, size: 0.14, life: 0.4, gravity: 2 });
  }

  initTint() {
    this.tints = [];
    if (!this.modelMesh) return;
    this.modelMesh.traverse((o) => {
      if (o.isMesh && o.material && o.material.color && o.material.emissive) {
        if (!o.material.userData.shared) {
          this.tints.push({
            m: o.material,
            c: o.material.color.clone(),
            e: o.material.emissive.clone(),
            i: o.material.emissiveIntensity,
          });
        }
      }
    });
  }

  setFever(active) {
    if (this.fever === active) return;
    this.fever = active;
    if (this.ringMat && this.discMat) {
      const col = active ? 0xfde047 : this.baseRingColor;
      this.ringMat.color.setHex(col);
      this.discMat.color.setHex(col);
      this.discMat.opacity = active ? 0.42 : 0.26;
    }
  }

  takeDamage(amount) {
    if (this.dead) return;
    this.hp -= amount;
    this.flashT = 0.12;
    for (const t of this.tints) {
      t.m.emissive.setHex(0xffffff);
      t.m.emissiveIntensity = 0.9;
    }
    const ratio = Math.max(0, this.hp / this.maxHp);
    this.hpFill.scale.x = Math.max(0.001, ratio);
    this.hpFill.position.x = -(1 - ratio) * this.barHalfWidth;
    if (this.hp <= 0) {
      this.dead = true;
      if (this.crown) this.crown.visible = false;
      effects.push(new EnemyCorpse(this));
    }
  }

  playAttack(targetPos) {
    if (this.modelMesh && targetPos) {
      this.modelMesh.rotation.y = Math.atan2(
        targetPos.x - this.mesh.position.x,
        targetPos.z - this.mesh.position.z
      );
    }
    const clip = this.mixer && findClip(this.modelKey, [this.cfg.atkClip]);
    if (clip) {
      const a = this.mixer.clipAction(clip);
      a.reset();
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = false;
      a.setEffectiveWeight(1);
      a.fadeIn(0.06);
      a.play();
      this.actionT = Math.min(clip.duration, 0.55);
      if (this.mixer.baseAction) this.mixer.baseAction.setEffectiveWeight(0.15);
    } else {
      this.actionT = 0.25;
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
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) {
        for (const t of this.tints) {
          t.m.color.copy(t.c);
          t.m.emissive.copy(t.e);
          t.m.emissiveIntensity = t.i;
        }
      }
    }
    if (this.crown) {
      this.crown.rotation.y += dt * 2.5;
    }
    if (this.fever && this.marker) {
      const pulse = 1 + 0.1 * Math.sin(performance.now() * 0.012);
      this.marker.scale.setScalar(this.markerBase * pulse);
    } else if (this.marker) {
      this.marker.scale.setScalar(this.markerBase);
    }
    if (this.mixer) this.mixer.update(dt);
    if (this.actionT > 0) {
      this.actionT -= dt;
      if (this.actionT <= 0 && this.mixer && this.mixer.baseAction) {
        this.mixer.baseAction.setEffectiveWeight(1);
      }
    }
    if (this.atkTimer > 0) this.atkTimer -= dt;

    // Look for nearest enemy in attack range
    let target = null;
    if (enemies && enemies.length > 0) {
      let bestD2 = this.range * this.range;
      for (const e of enemies) {
        if (e.dead) continue;
        const d2 = e.mesh.position.distanceToSquared(this.mesh.position);
        if (d2 <= bestD2) {
          bestD2 = d2;
          target = e;
        }
      }
    }

    if (target) {
      if (this.modelMesh) {
        this.modelMesh.rotation.y = Math.atan2(
          target.mesh.position.x - this.mesh.position.x,
          target.mesh.position.z - this.mesh.position.z
        );
      }
      if (this.atkTimer <= 0) {
        this.atkTimer = this.cooldown;
        this.playAttack(target.mesh.position);
        if (this.kind === 'archer') {
          _boltFrom.copy(this.mesh.position);
          _boltFrom.y += 1.0;
          effects.push(new AllyProjectile(_boltFrom, target, this.damage, this.scene));
        } else {
          _sparkPos.copy(target.mesh.position);
          _sparkPos.y += 0.75;
          fx.burst(_sparkPos, { count: 5, color: this.cfg.ringColor, speed: 2.5, size: 0.12, life: 0.3, gravity: 4 });
          target.takeDamage(this.damage);
        }
      }
      return; // Hold ground while fighting
    }

    // Otherwise march along reversed path toward the enemy spawn
    const nextIdx = this.waypointIndex + 1;
    if (nextIdx >= this.path.length) {
      // Guard the enemy spawn entrance until an enemy appears or troop dies
      return;
    }

    const targetPos = gridToWorld(this.path[nextIdx][0], this.path[nextIdx][1]);
    targetPos.y = 0.15;
    const dir = targetPos.clone().sub(this.mesh.position);
    const dist = dir.length();
    const step = this.baseSpeed * dt;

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
  }
}
