import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const cache = {};

const MODEL_FILES = {
  tower_arrow: 'assets/kaykit/buildings/blue/building_tower_base_blue.gltf',
  tower_magic: 'assets/kaykit/buildings/blue/building_tower_B_blue.gltf',
  tower_ice: 'assets/kaykit/buildings/blue/building_tower_A_blue.gltf',
  tower_fire: 'assets/kaykit/buildings/red/building_tower_base_red.gltf',
  tower_lightning: 'assets/kaykit/buildings/yellow/building_tower_base_yellow.gltf',
  tower_cannon: 'assets/kaykit/buildings/red/building_tower_catapult_red.gltf',
  castle: 'assets/kaykit/buildings/blue/building_castle_blue.gltf',
  tree_single_a: 'assets/kaykit/nature/tree_single_A.gltf',
  tree_single_b: 'assets/kaykit/nature/tree_single_B.gltf',
  tree_small: 'assets/kaykit/nature/trees_A_medium.gltf',
  tree_large: 'assets/kaykit/nature/trees_A_large.gltf',
  tree_b_small: 'assets/kaykit/nature/trees_B_medium.gltf',
  tree_b_large: 'assets/kaykit/nature/trees_B_large.gltf',
  rock_small: 'assets/kaykit/nature/rock_single_C.gltf',
  rock_large: 'assets/kaykit/nature/rock_single_E.gltf',
  rock_d: 'assets/kaykit/nature/rock_single_D.gltf',
  cloud_big: 'assets/kaykit/nature/cloud_big.gltf',
  cloud_small: 'assets/kaykit/nature/cloud_small.gltf',
  enemy_normal: 'assets/kaykit/enemies/Skeleton_Minion.glb',
  enemy_runner: 'assets/kaykit/enemies/Skeleton_Rogue.glb',
  enemy_tank: 'assets/kaykit/enemies/Skeleton_Warrior.glb',
  enemy_healer: 'assets/kaykit/enemies/Mage.glb',
  enemy_rally: 'assets/kaykit/enemies/Rogue_Hooded.glb',
  enemy_molten: 'assets/kaykit/enemies/Barbarian.glb',
  enemy_boss: 'assets/kaykit/enemies/Skeleton_Mage.glb',
  ally_knight: 'assets/kaykit/allies/Knight.glb',
  ally_rogue: 'assets/kaykit/allies/Rogue.glb',
  weapon_blade: 'assets/kaykit/weapons/Skeleton_Blade.gltf',
  weapon_crossbow: 'assets/kaykit/weapons/Skeleton_Crossbow.gltf',
  weapon_axe: 'assets/kaykit/weapons/Skeleton_Axe.gltf',
  weapon_shield: 'assets/kaykit/weapons/Skeleton_Shield_Large_A.gltf',
  weapon_staff: 'assets/kaykit/weapons/Skeleton_Staff.gltf',
};

export async function preloadModels() {
  const entries = Object.entries(MODEL_FILES);
  await Promise.all(
    entries.map(
      ([key, url]) =>
        new Promise((resolve) => {
          loader.load(
            url,
            (gltf) => {
              const root = gltf.scene;
              root.traverse((obj) => {
                if (obj.isMesh) {
                  obj.castShadow = true;
                  obj.receiveShadow = true;
                }
              });
              cache[key] = { scene: root, animations: gltf.animations || [] };
              resolve();
            },
            undefined,
            () => resolve()
          );
        })
    )
  );
}

export function cloneModel(key, scale = 1.0) {
  const entry = cache[key];
  if (!entry) return null;
  const clone = SkeletonUtils.clone(entry.scene);
  // Geometry & materials of a clone are shared with the cached source, so flag them:
  // disposeObject() must never free them while other instances still use them.
  clone.traverse((obj) => {
    if (!obj.isMesh) return;
    if (obj.geometry) obj.geometry.userData.shared = true;
    for (const m of [].concat(obj.material || [])) m.userData.shared = true;
  });
  clone.scale.set(scale, scale, scale);
  return clone;
}

export function cloneNormalizedTower(key, targetFootprint = 1.45, maxHeight = 3.1) {
  const clone = cloneModel(key, 1.0);
  if (!clone) return null;
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const horiz = Math.max(size.x, size.z, 0.001);
  let s = targetFootprint / horiz;
  if (size.y * s > maxHeight) s = maxHeight / size.y;

  clone.scale.set(s, s, s);
  clone.position.set(-center.x * s, -box.min.y * s, -center.z * s);

  const group = new THREE.Group();
  group.add(clone);
  return { group, topY: size.y * s };
}

// Free GPU resources owned by an object tree (call after removing it from the scene).
// Shared cached assets (flagged in cloneModel) and textures are left untouched.
export function disposeObject(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.isSkinnedMesh && obj.skeleton) obj.skeleton.dispose();
    if (!obj.isMesh) return;
    if (obj.geometry && !obj.geometry.userData.shared) obj.geometry.dispose();
    for (const m of [].concat(obj.material || [])) {
      if (!m.userData.shared) m.dispose();
    }
  });
}

export function createModelMixer(key, modelRoot, preferredClips = ['Walking_A', 'Running_A', 'Idle']) {
  const entry = cache[key];
  if (!entry || !entry.animations || entry.animations.length === 0) return null;
  const mixer = new THREE.AnimationMixer(modelRoot);
  let clip = null;
  for (const name of preferredClips) {
    clip = entry.animations.find((a) => a.name.toLowerCase().includes(name.toLowerCase()));
    if (clip) break;
  }
  if (!clip) clip = entry.animations[0];
  if (clip) mixer.baseAction = mixer.clipAction(clip).play();
  return mixer;
}

// First clip of a cached model whose name matches one of `names` exactly, or null.
export function findClip(key, names) {
  const entry = cache[key];
  if (!entry || !entry.animations) return null;
  for (const name of names) {
    const clip = entry.animations.find((a) => a.name === name);
    if (clip) return clip;
  }
  return null;
}

export function tintModel(root, colorHex, emissiveHex = 0x000000, emissiveIntensity = 0) {
  if (!root) return root;
  root.traverse((obj) => {
    if (obj.isMesh && obj.material) {
      obj.material = obj.material.clone();
      obj.material.userData.shared = false;
      if (colorHex) obj.material.color.multiply(new THREE.Color(colorHex));
      if (emissiveHex && obj.material.emissive) {
        obj.material.emissive.setHex(emissiveHex);
        obj.material.emissiveIntensity = emissiveIntensity;
      }
    }
  });
  return root;
}

export function tintSkeletonOutfit(root, colorHex, emissiveHex = 0x000000, emissiveIntensity = 0) {
  if (!root) return root;
  const outfitParts = ['Cloak', 'Cape', 'Hood', 'Helmet', 'Hat', 'Body'];
  root.traverse((obj) => {
    if (obj.isMesh && obj.material && outfitParts.some((part) => obj.name.includes(part))) {
      obj.material = obj.material.clone();
      obj.material.userData.shared = false;
      if (colorHex) obj.material.color.multiply(new THREE.Color(colorHex));
      if (emissiveHex && obj.material.emissive) {
        obj.material.emissive.setHex(emissiveHex);
        obj.material.emissiveIntensity = emissiveIntensity;
      }
    }
  });
  return root;
}

function findHandSlot(root, side) {
  let found = null;
  root.traverse((obj) => {
    const n = obj.name.toLowerCase();
    if (!found && n.includes('handslot') && n.endsWith(side)) {
      found = obj;
    }
  });
  return found;
}

export function equipSkeletonWeapons(root, kind) {
  if (!root) return;

  // Adventurer GLBs bundle all weapon variants pre-attached; hide extras so each holds a clean loadout
  const hideMap = {
    healer: ['2H_Staff', 'Spellbook'],
    rally:  ['2H_Crossbow', 'Knife', 'Knife_Offhand'],
    molten: ['1H_Axe_Offhand', '2H_Axe', 'Mug'],
  };
  const toHide = hideMap[kind];
  if (toHide) {
    root.traverse((obj) => {
      if (toHide.includes(obj.name)) obj.visible = false;
    });
    return;
  }

  const rightHand = findHandSlot(root, 'r');
  const leftHand = findHandSlot(root, 'l');

  const weaponStyle = {
    normal: { key: 'weapon_blade', color: 0xe2e8f0, emissive: 0x334155, intensity: 0.1, metalness: 0.65 },
    runner: { key: 'weapon_crossbow', color: 0x86efac, emissive: 0x15803d, intensity: 0.15, metalness: 0.35 },
    tank:   { key: 'weapon_axe', color: 0xfde047, emissive: 0x92400e, intensity: 0.15, metalness: 0.55 },
    boss:   { key: 'weapon_staff', color: 0xfda4af, emissive: 0xbe123c, intensity: 0.35, metalness: 0.4 },
  };

  const style = weaponStyle[kind];
  if (rightHand && style) {
    const w = cloneModel(style.key, 1.0);
    if (w) {
      tintModel(w, style.color, style.emissive, style.intensity);
      w.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          obj.material.metalness = style.metalness;
          obj.material.roughness = 0.32;
        }
      });
      rightHand.add(w);
    }
  }

  if (leftHand && kind === 'tank') {
    const shield = cloneModel('weapon_shield', 1.0);
    if (shield) {
      tintModel(shield, 0xfde047, 0x92400e, 0.15);
      shield.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          obj.material.metalness = 0.55;
          obj.material.roughness = 0.32;
        }
      });
      shield.rotation.y = Math.PI;
      leftHand.add(shield);
    }
  }
}

export function equipAllyWeapons(root, kind) {
  if (!root) return;
  const hideMap = {
    infantry: ['1H_Sword_Offhand', '2H_Sword', 'Badge_Shield', 'Rectangle_Shield', 'Spike_Shield', 'Knight_Cape'],
    archer:   ['1H_Crossbow', 'Knife', 'Knife_Offhand', 'Throwable'],
    knight:   ['1H_Sword', '1H_Sword_Offhand', 'Rectangle_Shield', 'Round_Shield', 'Spike_Shield'],
  };
  const toHide = hideMap[kind];
  if (!toHide) return;
  root.traverse((obj) => {
    if (toHide.includes(obj.name)) obj.visible = false;
  });
}
