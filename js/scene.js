import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  createGrassTextures,
  createCobbleTextures,
  createStoneTextures,
  createWoodTexture,
  createLeafTextures,
  createRoofTileTextures,
  createCloudTexture,
} from './textures.js';
import { cloneModel, tintModel, disposeObject } from './models.js';
import { createWorld } from './world.js?v=3';
import { createAmbient } from './ambient.js?v=2';

// 10x10 grid: 0 = grass (buildable), 1 = path, 2 = castle, 3 = tree obstacle, 4 = rock obstacle
export const GRID_SIZE = 10;
export const TILE_SIZE = 2;

export const MAPS = {
  grass: {
    colors: { grassBase: '#4d823b', grassAccent: '#3f6e30', pathBase: '#9c8b75', pathStone: '#b8a894', skyTop: '#3b82c4', skyBottom: '#dbeafe', fog: 0xcbe5f8 },
    layout: [
      [0, 3, 4, 0, 3, 4, 0, 3, 0, 0],
      [1, 1, 1, 0, 4, 0, 3, 4, 0, 0],
      [0, 3, 1, 3, 1, 1, 1, 1, 3, 0],
      [0, 4, 1, 4, 1, 3, 0, 1, 4, 0],
      [0, 0, 1, 1, 1, 4, 3, 1, 0, 0],
      [3, 0, 3, 4, 3, 0, 4, 1, 3, 0],
      [0, 1, 1, 1, 1, 1, 1, 1, 4, 0],
      [0, 1, 3, 0, 4, 3, 0, 4, 0, 0],
      [0, 1, 1, 1, 1, 1, 1, 1, 1, 2],
      [0, 0, 4, 0, 3, 0, 4, 0, 3, 0],
    ],
    waypoints: [
      [1, 0], [1, 2], [4, 2], [4, 4], [2, 4], [2, 7], [6, 7], [6, 1], [8, 1], [8, 9]
    ],
  },
  canyon: {
    colors: { grassBase: '#c29b61', grassAccent: '#ad854b', pathBase: '#8c6239', pathStone: '#a67b50', skyTop: '#2563eb', skyBottom: '#fef3c7', fog: 0xf5e2b8 },
    layout: [
      [0, 3, 0, 4, 0, 3, 0, 4, 0, 0],
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 0],
      [0, 4, 3, 0, 4, 3, 0, 4, 1, 0],
      [0, 1, 1, 1, 1, 1, 1, 0, 1, 3],
      [3, 1, 4, 0, 3, 4, 1, 3, 1, 0],
      [0, 1, 3, 2, 1, 0, 1, 4, 1, 0],
      [0, 1, 0, 4, 1, 3, 1, 0, 1, 4],
      [4, 1, 3, 0, 1, 1, 1, 3, 1, 0],
      [0, 1, 1, 1, 1, 4, 3, 0, 1, 0],
      [0, 4, 0, 3, 0, 0, 4, 3, 1, 0],
    ],
    waypoints: [
      [1, 0], [1, 8], [9, 8], [9, 8], [8, 8], [8, 8]
    ],
  },
  volcano: {
    colors: { grassBase: '#4b5548', grassAccent: '#394237', pathBase: '#78352a', pathStone: '#99473a', skyTop: '#451a12', skyBottom: '#fdba74', fog: 0xe6a87c },
    layout: [
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 0],
      [0, 3, 4, 1, 3, 4, 0, 3, 1, 0],
      [0, 4, 3, 1, 4, 0, 3, 4, 1, 0],
      [3, 0, 4, 1, 0, 3, 4, 0, 1, 0],
      [0, 1, 1, 1, 3, 4, 0, 3, 1, 0],
      [4, 1, 3, 0, 4, 0, 3, 4, 1, 0],
      [0, 1, 4, 3, 0, 4, 0, 3, 1, 0],
      [3, 1, 0, 4, 3, 0, 4, 0, 1, 0],
      [0, 1, 1, 1, 1, 1, 1, 1, 1, 0],
      [0, 0, 4, 0, 3, 0, 4, 0, 1, 2],
    ],
    waypoints: [
      [0, 0], [0, 8], [8, 8], [9, 8], [9, 9]
    ],
    paths: [
      [[0, 0], [0, 8], [8, 8], [9, 8], [9, 9]],
      [[0, 0], [0, 3], [4, 3], [4, 1], [8, 1], [8, 8], [9, 8], [9, 9]],
    ],
  },
};

// Twin-entrance canyon: Path 1 enters top-left [1,0], Path 2 enters bottom-right [8,9], converging on center castle [5,4]
MAPS.canyon.layout = [
  [0, 3, 0, 4, 0, 3, 0, 4, 0, 0],
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 0],
  [0, 4, 3, 0, 4, 3, 0, 4, 1, 0],
  [0, 0, 3, 0, 1, 1, 1, 1, 1, 0],
  [3, 0, 4, 0, 1, 4, 0, 3, 0, 0],
  [0, 0, 3, 0, 2, 0, 0, 4, 0, 0],
  [0, 1, 1, 1, 1, 4, 0, 3, 0, 4],
  [4, 1, 3, 0, 4, 3, 4, 0, 0, 0],
  [0, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  [0, 4, 0, 3, 0, 0, 4, 3, 0, 0],
];
MAPS.canyon.waypoints = [
  [1, 0], [1, 8], [3, 8], [3, 4], [5, 4],
];
MAPS.canyon.paths = [
  [[1, 0], [1, 8], [3, 8], [3, 4], [5, 4]],
  [[8, 9], [8, 1], [6, 1], [6, 4], [5, 4]],
];

// Per-map sunlight mood (applied in loadMap)
const LIGHTS = {
  grass:   { dir: 0xfff1d6, dirI: 1.4,  sky: 0xf0f9ff, ground: 0x86efac, hemiI: 1.0,  exposure: 1.08 },
  canyon:  { dir: 0xffd9a0, dirI: 1.55, sky: 0xfff1d6, ground: 0xd9a066, hemiI: 0.95, exposure: 1.12 },
  volcano: { dir: 0xff9d66, dirI: 1.25, sky: 0xffc9a0, ground: 0x7a2e1f, hemiI: 0.85, exposure: 1.0  },
};

export const PATH_WAYPOINTS = [...MAPS.grass.waypoints];
export const ACTIVE_PATHS = [[...MAPS.grass.waypoints]];

export function gridToWorld(row, col) {
  const offset = (GRID_SIZE * TILE_SIZE) / 2 - TILE_SIZE / 2;
  return new THREE.Vector3(col * TILE_SIZE - offset, 0, row * TILE_SIZE - offset);
}

function randomizeObstacles(baseLayout) {
  const layout = baseLayout.map((row) => [...row]);
  const coords = [];
  let treeCount = 0;
  let rockCount = 0;
  for (let r = 0; r < layout.length; r++) {
    for (let c = 0; c < layout[r].length; c++) {
      const t = layout[r][c];
      if (t === 0 || t === 3 || t === 4) {
        coords.push([r, c]);
        if (t === 3) treeCount++;
        else if (t === 4) rockCount++;
      }
    }
  }
  for (let i = coords.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [coords[i], coords[j]] = [coords[j], coords[i]];
  }
  coords.forEach(([r, c], idx) => {
    layout[r][c] = idx < treeCount ? 3 : idx < treeCount + rockCount ? 4 : 0;
  });
  return layout;
}

export function createScene(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87ceeb);
  scene.fog = new THREE.Fog(0x87ceeb, 30, 65);

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 120);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  // PBR Environment map for realistic specular & metallic reflections
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enabled = true;
  controls.enableRotate = true;
  controls.enableZoom = true;
  controls.enablePan = true; // two-finger drag pans the map on touch (one finger still rotates)
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.maxTargetRadius = 10; // keep the board from being panned off-screen
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minPolarAngle = Math.PI / 7;
  controls.maxPolarAngle = Math.PI / 3.1;
  controls.minDistance = 11;
  controls.maxDistance = 32;

  let fogScale = 1; // keep the board out of the haze when the camera has to back off (portrait)
  function fitCameraToBoard() {
    const aspect = window.innerWidth / window.innerHeight;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    // Scale camera distance tightly so the 10x10 board fills the viewport between the slim top/bottom bars
    // On short landscape screens the HUD bars eat a big share of the height, so pull back a little.
    const shortPad = window.innerHeight < 480 ? 1.22 : 1;
    // Fit the board plus its edge dressing (spawn arrow, side trees reach ~x=+-12).
    // 1.5/aspect, floored at 1.0, keeps the whole board in frame down to aspect
    // 0.4 while leaving wide-screen framing (scale 1.0) untouched.
    const scale = Math.max(1.0, 1.5 / Math.max(aspect, 0.4)) * shortPad;
    // Lower, closer camera (~40 deg) so enemies show their faces/bodies instead of the tops of their heads.
    const baseY = 16 * scale;
    const baseZ = 19 * scale;
    const targetZ = aspect < 1.0 ? 1.2 * scale : 0.8;

    fogScale = Math.max(1, scale);
    if (scene.fog && scene.fog.isFog) {
      scene.fog.near = 38 * fogScale;
      scene.fog.far = 82 * fogScale;
    }
    camera.position.set(0, baseY, baseZ);
    controls.target.set(0, 0, targetZ);
    // Let the zoom-out limit follow the fitted distance. A fixed maxDistance
    // of 32 was closer than the fitted distance on portrait phones (~59), so
    // every controls.update() snapped the camera back to 32 and cropped the
    // board no matter what the fit formula did. 1.2x headroom lets the player
    // zoom out a little past the fit; wide screens keep the old limit of 32.
    controls.maxDistance = Math.max(32, camera.position.distanceTo(controls.target) * 1.2);
    controls.update();
  }
  fitCameraToBoard();

  // Lighting - warm sunlight + soft sky/ground bounce
  const hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x86efac, 1.05);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xfff7ed, 1.35);
  dirLight.position.set(14, 26, 14);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 2048;
  dirLight.shadow.mapSize.height = 2048;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = 60;
  const d = 15;
  dirLight.shadow.camera.left = -d;
  dirLight.shadow.camera.right = d;
  dirLight.shadow.camera.top = d;
  dirLight.shadow.camera.bottom = -d;
  scene.add(dirLight);

  // Shared realistic procedural textures
  const stoneTex = createStoneTextures('#7a828a');
  const woodTex = createWoodTexture('#5e3a1e');
  const soilTex = createStoneTextures('#6d523f');
  const leafTexPine = createLeafTextures('#1e5628', '#387c3c');
  const leafTexOak = createLeafTextures('#2f6f31', '#5ca34b');
  const leafTexCypress = createLeafTextures('#1b5e43', '#39966b');
  const roofTex = createRoofTileTextures('#9e2a2b', '#c0392b');
  const cloudTex = createCloudTexture();

  // Floating 3D Island Base flush under the 10x10 board (layered soil + tapered sky-island rock)
  const boardSpan = GRID_SIZE * TILE_SIZE - 0.08;
  const islandMat = new THREE.MeshStandardMaterial({ map: soilTex.map, bumpMap: soilTex.bumpMap, bumpScale: 0.08, roughness: 0.92 });
  const island = new THREE.Mesh(new THREE.BoxGeometry(boardSpan, 0.85, boardSpan), islandMat);
  island.position.set(0, -0.62, 0);
  island.receiveShadow = true;
  scene.add(island);

  const bedrockMat = new THREE.MeshStandardMaterial({ map: stoneTex.map, bumpMap: stoneTex.bumpMap, bumpScale: 0.12, color: 0x8d7b70, roughness: 0.95, flatShading: true });
  const bedrock = new THREE.Mesh(new THREE.CylinderGeometry(boardSpan * 0.68, 2.2, 4.2, 4), bedrockMat);
  bedrock.rotation.y = Math.PI / 4;
  bedrock.position.set(0, -3.1, 0);
  scene.add(bedrock);

  // Decorative 3D Sun & Drifting Low-Poly Clouds
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  sunMesh.position.set(18, 22, -22);
  scene.add(sunMesh);

  const clouds = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    map: cloudTex,
    color: 0xffffff,
    roughness: 0.95,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  const cloudCoords = [
    [-18, 9, -16, 1.1],
    [16, 11, -18, 1.3],
    [-22, 6, 4, 0.9],
    [22, 7, 2, 1.0],
    [0, 13, -24, 1.4],
  ];
  for (const [cx, cy, cz, cs] of cloudCoords) {
    const cloud = createCloudMesh(cloudMat);
    cloud.position.set(cx, cy, cz);
    cloud.scale.set(cs, cs, cs);
    scene.add(cloud);
    clouds.push({ mesh: cloud, speed: 0.35 + Math.random() * 0.25 });
  }

  // Build Map Tiles inside a dedicated group so maps can be switched cleanly
  const mapGroup = new THREE.Group();
  scene.add(mapGroup);
  const ambient = createAmbient(scene);
  const world = createWorld(scene);
  const buildableTiles = [];
  // Seamless tile geometry (no ugly grid gaps)
  const tileGeo = new THREE.BoxGeometry(TILE_SIZE * 1.002, 0.4, TILE_SIZE * 1.002);
  tileGeo.userData.shared = true; // reused by every map

  // Clean, vibrant stylized colors for tiles (harmonizes with Kenney GLB models)
  function loadMap(mapId = 'grass') {
    const cfg = MAPS[mapId] || MAPS.grass;
    const layout = randomizeObstacles(cfg.layout);
    PATH_WAYPOINTS.length = 0;
    PATH_WAYPOINTS.push(...cfg.waypoints);
    ACTIVE_PATHS.length = 0;
    if (cfg.paths) {
      for (const p of cfg.paths) ACTIVE_PATHS.push([...p]);
    } else {
      ACTIVE_PATHS.push([...cfg.waypoints]);
    }

    const light = LIGHTS[mapId] || LIGHTS.grass;
    dirLight.color.setHex(light.dir);
    dirLight.intensity = light.dirI;
    hemiLight.color.setHex(light.sky);
    hemiLight.groundColor.setHex(light.ground);
    hemiLight.intensity = light.hemiI;
    renderer.toneMappingExposure = light.exposure;
    ambient.reset();
    world.setMap(mapId); // must run before the castle is placed below (it resets the castle beacon)

    if (scene.background && scene.background.isTexture) scene.background.dispose();
    scene.background = createSkyTexture(cfg.colors.skyTop, cfg.colors.skyBottom);
    scene.fog = new THREE.Fog(cfg.colors.fog, 38 * fogScale, 82 * fogScale);

    // Free the previous map's GPU resources; removing alone left ~300 geometries behind per switch.
    while (mapGroup.children.length > 0) {
      const old = mapGroup.children[0];
      mapGroup.remove(old);
      disposeObject(old);
    }
    buildableTiles.length = 0;

    const grassMat1 = new THREE.MeshStandardMaterial({ color: cfg.colors.grassBase, roughness: 0.85 });
    const grassMat2 = new THREE.MeshStandardMaterial({ color: cfg.colors.grassAccent, roughness: 0.85 });
    const pathMat = new THREE.MeshStandardMaterial({ color: cfg.colors.pathBase, roughness: 0.8 });

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const type = layout[r][c];
        const pos = gridToWorld(r, c);
        let mat = (r + c) % 2 === 0 ? grassMat1 : grassMat2;
        if (type === 1 || type === 2) mat = pathMat;

        const tile = new THREE.Mesh(tileGeo, mat);
        tile.position.set(pos.x, type === 1 ? -0.08 : 0, pos.z);
        tile.receiveShadow = true;
        tile.userData = { row: r, col: c, type, hasTower: false, obstacle: null, obstacleType: null, wrongCount: 0, locked: false };
        mapGroup.add(tile);

        if (type === 0 || type === 3 || type === 4) {
          buildableTiles.push(tile);
          if (type === 0 && (r * 7 + c * 13) % 5 === 0) {
            // Subtle wildflowers on empty grass tiles for organic charm
            const flower = createWildflowerMesh();
            flower.position.set(pos.x + ((r % 2 === 0 ? 1 : -1) * 0.55), 0.2, pos.z + ((c % 2 === 0 ? -1 : 1) * 0.55));
            mapGroup.add(flower);
            ambient.addSway(flower, 0.14);
          } else if (type === 3) {
            const grove = new THREE.Group();
            const spots = [
              [-0.36, -0.32, 1.55 + Math.random() * 0.25],
              [0.36, -0.24, 1.35 + Math.random() * 0.25],
              [0.02, 0.36, 1.65 + Math.random() * 0.25],
            ];
            let hasGlb = false;
            for (const [tx, tz, sc] of spots) {
              const key = Math.random() > 0.5 ? 'tree_single_a' : 'tree_single_b';
              const tMesh = cloneModel(key, sc);
              if (tMesh) {
                hasGlb = true;
                // Keep KayKit's single seamless trunk grounded at y=0 and stretch Y slightly for 45° visibility
                tMesh.scale.y *= 1.32;
                tMesh.position.set(tx, 0, tz);
                tMesh.rotation.y = Math.random() * Math.PI * 2;
                grove.add(tMesh);
              }
            }
            const tree = hasGlb ? grove : createTreeMesh(woodTex, { pine: leafTexPine, oak: leafTexOak, cypress: leafTexCypress });
            tree.position.set(pos.x, 0.2, pos.z);
            mapGroup.add(tree);
            ambient.addSway(tree, 0.02);
            tile.userData.obstacle = tree;
            tile.userData.obstacleType = 'tree';
          } else if (type === 4) {
            const rockKeys = ['rock_small', 'rock_large', 'rock_d'];
            const rockGroup = new THREE.Group();
            const offsets = [
              [-0.32, -0.25, 1.85],
              [0.34, -0.18, 1.55],
              [0.02, 0.32, 1.95],
              [-0.25, 0.28, 1.25],
            ];
            let hasGlb = false;
            for (const [ox, oz, sc] of offsets) {
              const rockKey = rockKeys[Math.floor(Math.random() * rockKeys.length)];
              const rMesh = cloneModel(rockKey, sc + Math.random() * 0.25);
              if (rMesh) {
                hasGlb = true;
                rMesh.position.set(ox, 0, oz);
                rMesh.rotation.y = Math.random() * Math.PI * 2;
                rockGroup.add(rMesh);
              }
            }
            const rock = hasGlb ? rockGroup : createRockMesh(stoneTex);
            rock.position.set(pos.x, 0.2, pos.z);
            mapGroup.add(rock);
            tile.userData.obstacle = rock;
            tile.userData.obstacleType = 'rock';
          }
        } else if (type === 1) {
          // 3D Low-poly Flagstone Road Details matching KayKit aesthetic
          const roadDetail = createRoadFlagstonesMesh(cfg.colors.pathStone);
          roadDetail.position.set(pos.x, 0.12, pos.z);
          mapGroup.add(roadDetail);
        } else if (type === 2) {
          const CASTLE_SCALE = 1.3; // bigger than a tile on purpose: it is the thing you defend
          const glbCastle = cloneModel('castle', CASTLE_SCALE);
          const castle = glbCastle || createCastleMesh(stoneTex, woodTex, roofTex);
          castle.position.set(pos.x, 0.2, pos.z);
          if (glbCastle) {
            castle.userData.isGlbCastle = true;
            castle.userData.baseScale = CASTLE_SCALE;
          }
          mapGroup.add(castle);
          world.setCastle(castle, pos, mapGroup);
        }
      }
    }

    const spawnedEntrances = new Set();
    for (const path of ACTIVE_PATHS) {
      if (path.length >= 2) {
        const key = `${path[0][0]},${path[0][1]}`;
        if (spawnedEntrances.has(key)) continue;
        spawnedEntrances.add(key);
        const p0 = gridToWorld(path[0][0], path[0][1]);
        const p1 = gridToWorld(path[1][0], path[1][1]);
        const dx = p1.x - p0.x;
        const dz = p1.z - p0.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = dx / len;
        const nz = dz / len;
        const { pad, arrow } = createSpawnIndicatorMesh();
        pad.position.set(p0.x, 0.14, p0.z);
        mapGroup.add(pad);
        arrow.position.set(p0.x + nx * 0.18, 1.18, p0.z + nz * 0.18);
        arrow.scale.set(1.45, 1.45, 1.45);
        arrow.rotation.y = Math.atan2(nx, nz);
        mapGroup.add(arrow);
        ambient.addPulse(arrow, nx, nz);
      }
    }

    ambient.setMap(mapId, { layout, gridToWorld, tileSize: TILE_SIZE, pathMaterial: pathMat });
  }

  loadMap('grass');

  // Hover highlight ring
  const hoverGeo = new THREE.RingGeometry(0.65, 0.85, 24);
  hoverGeo.rotateX(-Math.PI / 2);
  const hoverMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const hoverRing = new THREE.Mesh(hoverGeo, hoverMat);
  hoverRing.visible = false;
  scene.add(hoverRing);

  // Tower attack range preview indicator (unit radius 1.0, scaled by tower range)
  const rangeIndicator = new THREE.Group();
  const rangeFillGeo = new THREE.CircleGeometry(1, 48);
  rangeFillGeo.rotateX(-Math.PI / 2);
  // Radial gradient (clear centre -> tinted edge) so the reach reads as a soft area, not a flat disc.
  const rangeCanvas = document.createElement('canvas');
  rangeCanvas.width = rangeCanvas.height = 128;
  const rctx = rangeCanvas.getContext('2d');
  const grad = rctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,0.03)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1, 'rgba(255,255,255,0.42)');
  rctx.fillStyle = grad;
  rctx.fillRect(0, 0, 128, 128);
  const rangeTex = new THREE.CanvasTexture(rangeCanvas);
  rangeTex.colorSpace = THREE.SRGBColorSpace;
  const rangeFillMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    map: rangeTex,
    transparent: true,
    opacity: 1,
    depthWrite: false,
  });
  const rangeFill = new THREE.Mesh(rangeFillGeo, rangeFillMat);

  const rangeBorderGeo = new THREE.RingGeometry(0.96, 1.0, 48);
  rangeBorderGeo.rotateX(-Math.PI / 2);
  const rangeBorderMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.8,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const rangeBorder = new THREE.Mesh(rangeBorderGeo, rangeBorderMat);

  rangeIndicator.add(rangeFill, rangeBorder);
  rangeIndicator.visible = false;
  rangeIndicator.userData = { fillMat: rangeFillMat, borderMat: rangeBorderMat };
  scene.add(rangeIndicator);

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    fitCameraToBoard();
  });

  return { scene, camera, renderer, controls, buildableTiles, hoverRing, rangeIndicator, loadMap, mapGroup, clouds, ambient, world, dirLight, hemiLight, resetCamera: fitCameraToBoard };
}

function createSkyTexture(topColor, bottomColor) {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, topColor);
  grad.addColorStop(1, bottomColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCloudMesh(mat) {
  const group = new THREE.Group();
  const puffs = [
    [0, 0.08, 0, 1.15, 1.3, 0.72, 1.0],
    [-1.05, -0.1, 0.12, 0.85, 1.1, 0.68, 0.9],
    [1.05, -0.08, -0.08, 0.9, 1.15, 0.7, 0.95],
    [-0.45, 0.36, 0.1, 0.78, 1.0, 0.85, 0.9],
    [0.48, 0.42, -0.06, 0.84, 1.05, 0.88, 0.92],
    [0.1, -0.12, 0.55, 0.7, 1.1, 0.65, 0.8],
  ];
  for (const [x, y, z, r, sx, sy, sz] of puffs) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat);
    puff.position.set(x, y, z);
    puff.scale.set(sx, sy, sz);
    group.add(puff);
  }
  return group;
}

function createRoadFlagstonesMesh(stoneColorHex = '#b8a894') {
  const group = new THREE.Group();
  const baseColor = new THREE.Color(stoneColorHex);
  const mats = [
    new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.85, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: baseColor.clone().multiplyScalar(0.86), roughness: 0.9, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: baseColor.clone().multiplyScalar(1.08), roughness: 0.82, flatShading: true }),
  ];
  const pebbleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85, flatShading: true });

  // Varied organic flagstone layout per tile
  const count = 4 + Math.floor(Math.random() * 3); // 4..6 stones
  const anchors = [
    [-0.45, -0.42],
    [0.44, -0.38],
    [-0.38, 0.42],
    [0.42, 0.44],
    [0.02, 0.02],
    [-0.05, -0.48],
  ];
  // Shuffle anchors so each tile looks different
  for (let i = anchors.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [anchors[i], anchors[j]] = [anchors[j], anchors[i]];
  }

  for (let i = 0; i < count; i++) {
    const [ax, az] = anchors[i];
    const r = 0.28 + Math.random() * 0.18;
    const h = 0.05 + Math.random() * 0.04;
    const sides = Math.random() > 0.4 ? 6 : 5;
    const mat = mats[Math.floor(Math.random() * mats.length)];
    const slab = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r, h, sides), mat);
    slab.position.set(ax + (Math.random() - 0.5) * 0.16, h * 0.5, az + (Math.random() - 0.5) * 0.16);
    slab.rotation.y = Math.random() * Math.PI * 2;
    slab.scale.set(0.88 + Math.random() * 0.26, 1, 0.88 + Math.random() * 0.26);
    slab.receiveShadow = true;
    slab.castShadow = true;
    group.add(slab);
  }

  // Random roadside pebbles (1 to 3)
  const pebbleCount = 1 + Math.floor(Math.random() * 3);
  for (let i = 0; i < pebbleCount; i++) {
    const pr = 0.06 + Math.random() * 0.06;
    const side = Math.random() > 0.5 ? 1 : -1;
    const p = new THREE.Mesh(new THREE.DodecahedronGeometry(pr, 0), pebbleMat);
    p.position.set(side * (0.68 + Math.random() * 0.18), pr * 0.5, (Math.random() - 0.5) * 1.4);
    p.rotation.y = Math.random() * Math.PI;
    p.castShadow = true;
    group.add(p);
  }

  return group;
}

function createWildflowerMesh() {
  const group = new THREE.Group();
  const petalColors = [0xfef08a, 0xffffff, 0xf9a8d4];
  const color = petalColors[Math.floor(Math.random() * petalColors.length)];
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.03, 0.14, 5),
    new THREE.MeshStandardMaterial({ color: 0x16a34a })
  );
  stem.position.y = 0.07;
  group.add(stem);

  const bloom = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 6, 6),
    new THREE.MeshStandardMaterial({ color, roughness: 0.5 })
  );
  bloom.position.y = 0.15;
  group.add(bloom);
  return group;
}

function createTreeMesh(woodTex, leafTextures) {
  const group = new THREE.Group();
  const variant = Math.floor(Math.random() * 3);
  const trunkMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.9 });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 0.65, 8), trunkMat);
  trunk.position.y = 0.32;
  trunk.castShadow = true;
  group.add(trunk);

  if (variant === 0) {
    // Variant 1: 3-tier Pine Tree with leafy texture
    const pineMat = new THREE.MeshStandardMaterial({ map: leafTextures.pine.map, bumpMap: leafTextures.pine.bumpMap, bumpScale: 0.08, roughness: 0.82 });

    const f1 = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.75, 8), pineMat);
    f1.position.y = 0.85;
    f1.castShadow = true;
    group.add(f1);

    const f2 = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.7, 8), pineMat);
    f2.position.y = 1.28;
    f2.castShadow = true;
    group.add(f2);

    const f3 = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.55, 8), pineMat);
    f3.position.y = 1.65;
    f3.castShadow = true;
    group.add(f3);
  } else if (variant === 1) {
    // Variant 2: Round Broadleaf Oak Tree with leafy texture & tiny red apples
    const oakMat = new THREE.MeshStandardMaterial({ map: leafTextures.oak.map, bumpMap: leafTextures.oak.bumpMap, bumpScale: 0.08, roughness: 0.8 });
    const puffs = [
      [0, 1.05, 0, 0.55, oakMat],
      [-0.32, 0.92, 0.2, 0.38, oakMat],
      [0.32, 0.94, -0.15, 0.4, oakMat],
      [0.05, 1.38, 0.08, 0.38, oakMat],
    ];
    for (const [px, py, pz, r, mat] of puffs) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 10), mat);
      puff.position.set(px, py, pz);
      puff.castShadow = true;
      group.add(puff);
    }
    const appleMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 });
    for (const [ax, ay, az] of [[0.35, 1.05, 0.32], [-0.32, 1.12, 0.28], [0.1, 0.85, -0.4]]) {
      const apple = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), appleMat);
      apple.position.set(ax, ay, az);
      group.add(apple);
    }
  } else {
    // Variant 3: Tall Slender Cypress / Olive-Green Tree with leafy texture
    const cypressMat = new THREE.MeshStandardMaterial({ map: leafTextures.cypress.map, bumpMap: leafTextures.cypress.bumpMap, bumpScale: 0.08, roughness: 0.8 });
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 0.9, 8), cypressMat);
    lower.position.y = 0.95;
    lower.castShadow = true;
    group.add(lower);

    const upper = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.75, 8), cypressMat);
    upper.position.y = 1.65;
    upper.castShadow = true;
    group.add(upper);
  }

  group.rotation.y = Math.random() * Math.PI * 2;
  return group;
}

function createRockMesh(stoneTex) {
  const group = new THREE.Group();
  const rockMat = new THREE.MeshStandardMaterial({ map: stoneTex.map, bumpMap: stoneTex.bumpMap, bumpScale: 0.12, roughness: 0.88, flatShading: true });
  const rockMat2 = new THREE.MeshStandardMaterial({ map: stoneTex.map, bumpMap: stoneTex.bumpMap, bumpScale: 0.1, color: 0xcbd5e1, roughness: 0.85, flatShading: true });
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x3f6e30, roughness: 0.92, flatShading: true });

  const mainRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58, 0), rockMat);
  mainRock.position.set(-0.05, 0.4, 0);
  mainRock.scale.set(1.15, 0.82, 0.95);
  mainRock.castShadow = true;
  group.add(mainRock);

  const sideRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), rockMat2);
  sideRock.position.set(0.42, 0.24, 0.24);
  sideRock.castShadow = true;
  group.add(sideRock);

  const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), mossMat);
  moss.position.set(-0.32, 0.16, -0.28);
  group.add(moss);

  group.rotation.y = Math.random() * Math.PI * 2;
  return group;
}

function createCastleMesh(stoneTex, woodTex, roofTex) {
  const group = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ map: stoneTex.map, bumpMap: stoneTex.bumpMap, bumpScale: 0.1, color: 0xe7e5e4, roughness: 0.78 });
  const trimMat = new THREE.MeshStandardMaterial({ map: stoneTex.map, bumpMap: stoneTex.bumpMap, bumpScale: 0.1, color: 0xcbd5e1, roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex.map, bumpMap: roofTex.bumpMap, bumpScale: 0.12, roughness: 0.62 });
  const doorMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.85 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.75, roughness: 0.22 });
  const windowMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 0.45 });

  // Main keep
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.3, 1.45), wallMat);
  base.position.y = 0.65;
  base.castShadow = true;
  group.add(base);

  // Wooden gate + warm lit windows
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.12), doorMat);
  door.position.set(0, 0.31, 0.72);
  group.add(door);

  for (const wx of [-0.4, 0.4]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.08), windowMat);
    win.position.set(wx, 0.86, 0.72);
    group.add(win);
  }

  // Main pyramid roof + gold spire flag
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.95, 4), roofMat);
  roof.position.y = 1.75;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  group.add(roof);

  const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), goldMat);
  flagPole.position.y = 2.4;
  group.add(flagPole);

  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.04), goldMat);
  flag.position.set(0.16, 2.54, 0);
  group.add(flag);

  // 4 Corner Turrets
  const corners = [[-0.68, -0.68], [0.68, -0.68], [-0.68, 0.68], [0.68, 0.68]];
  for (const [cx, cz] of corners) {
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 1.55, 8), trimMat);
    turret.position.set(cx, 0.77, cz);
    turret.castShadow = true;
    group.add(turret);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.45, 8), roofMat);
    cap.position.set(cx, 1.76, cz);
    cap.castShadow = true;
    group.add(cap);
  }

  return group;
}

function createSpawnIndicatorMesh() {
  const pad = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.48, 24),
    new THREE.MeshBasicMaterial({ color: 0x7f1d1d, transparent: true, opacity: 0.55 })
  );
  disc.rotation.x = -Math.PI / 2;
  pad.add(disc);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.48, 0.72, 24),
    new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.01;
  pad.add(ring);

  const arrow = new THREE.Group();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.75,
    roughness: 0.35,
  });

  // Extrude a single crisp 2D arrow silhouette so shaft and head align seamlessly along +Z
  const shape = new THREE.Shape();
  shape.moveTo(-0.16, -0.52);
  shape.lineTo(0.16, -0.52);
  shape.lineTo(0.16, 0.02);
  shape.lineTo(0.44, 0.02);
  shape.lineTo(0, 0.58);
  shape.lineTo(-0.44, 0.02);
  shape.lineTo(-0.16, 0.02);
  shape.closePath();

  const arrowGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  // Rotate +Y_2d tip to +Z world, and center vertically
  arrowGeo.rotateX(Math.PI / 2);
  arrowGeo.translate(0, 0.08, 0);

  const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
  arrowMesh.castShadow = true;
  arrow.add(arrowMesh);

  return { pad, arrow };
}
