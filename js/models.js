import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const cache = {};

const MODEL_FILES = {
  tower_arrow: 'assets/kaykit/buildings/blue/building_tower_base_blue.gltf',
  tower_magic: 'assets/kaykit/buildings/green/building_church_green.gltf',
  tower_ice: 'assets/kaykit/buildings/blue/building_tower_B_blue.gltf',
  tower_fire: 'assets/kaykit/buildings/red/building_blacksmith_red.gltf',
  tower_lightning: 'assets/kaykit/buildings/yellow/building_windmill_yellow.gltf',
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
  enemy_boss: 'assets/kaykit/enemies/Skeleton_Mage.glb',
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
              cache[key] = root;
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
  const src = cache[key];
  if (!src) return null;
  const clone = SkeletonUtils.clone(src);
  clone.scale.set(scale, scale, scale);
  return clone;
}

export function tintModel(root, colorHex, emissiveHex = 0x000000, emissiveIntensity = 0) {
  if (!root) return root;
  root.traverse((obj) => {
    if (obj.isMesh && obj.material) {
      obj.material = obj.material.clone();
      if (colorHex) obj.material.color.multiply(new THREE.Color(colorHex));
      if (emissiveHex && obj.material.emissive) {
        obj.material.emissive.setHex(emissiveHex);
        obj.material.emissiveIntensity = emissiveIntensity;
      }
    }
  });
  return root;
}
