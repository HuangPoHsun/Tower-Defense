import * as THREE from 'three';
import { createScene, ACTIVE_PATHS } from './scene.js';
import { Tower, Enemy, AllyTroop, TROOP_CONFIG, TOWER_CONFIG, effects, HitEffect } from './entities.js?v=6';
import { MultiplicationQuiz, speakEnglish } from './quiz.js';
import { sound } from './sound.js';
import { preloadModels, disposeObject } from './models.js';
import { fx } from './fx.js';
import { createPost, detectDefaultQuality } from './post.js';
import { I, renderIcons } from './icons.js';
import { initProgressUI } from './progress-ui.js';
import { engProgress } from './eng-progress.js';
import { initAudioUI } from './audio-ui.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

renderIcons();
const container = document.getElementById('game-container');
const { scene, camera, renderer, controls, buildableTiles, hoverRing, rangeIndicator, loadMap, mapGroup, clouds, ambient, world, dirLight, resetCamera } = createScene(container);
fx.init(scene, camera);
const post = createPost(renderer, scene, camera, dirLight);
post.setQuality(detectDefaultQuality());

let activeMapId = 'grass';
preloadModels().then(() => {
  loadMap(activeMapId);
  renderTowerThumbnails();
});

// Render each tower once into a small image for the build palette (replaces the emoji icon).
function renderTowerThumbnails() {
  let r = null;
  try {
    const size = 128;
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(1);
    r.setSize(size, size);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const pmrem = new THREE.PMREMGenerator(r);
    const sc = new THREE.Scene();
    sc.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    sc.environmentIntensity = 0.6;
    sc.add(new THREE.HemisphereLight(0xffffff, 0x94a3b8, 1.5));
    const key = new THREE.DirectionalLight(0xfff1d6, 2.2);
    key.position.set(3, 6, 4);
    sc.add(key);
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    const thumbDir = new THREE.Vector3(2.4, 1.35, 3.1).normalize();
    document.querySelectorAll('.tower-btn').forEach((btn) => {
      const tw = new Tower(btn.dataset.type, new THREE.Vector3(0, 0, 0), sc, null, { animateBuild: false });
      tw.mesh.position.y = 0;
      // Frame each tower by its own bounds: the tall ones (crystal, snowflake) used to be cut off.
      tw.mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(tw.mesh);
      const ctr = box.getCenter(new THREE.Vector3());
      const sz = box.getSize(new THREE.Vector3());
      const fitH = Math.max(sz.y, sz.x * 1.3) * 1.08;
      const dist = fitH / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      cam.position.copy(ctr).addScaledVector(thumbDir, dist);
      cam.lookAt(ctr);
      r.render(sc, cam);
      const img = document.createElement('img');
      img.className = 'tower-thumb';
      img.alt = '';
      img.src = r.domElement.toDataURL('image/png');
      const icon = btn.querySelector('.t-icon');
      icon.textContent = '';
      icon.appendChild(img);
      tw.destroy();
    });
    pmrem.dispose();
  } catch (err) {
    console.warn('tower thumbnails skipped', err);
  } finally {
    if (r) {
      r.dispose();
      r.forceContextLoss();
    }
  }
}

// Animated number counter + pop for HUD values
const numState = new WeakMap();
function setNum(el, v) {
  let st = numState.get(el);
  if (!st) {
    st = { cur: Number(el.textContent) || 0, target: Number(el.textContent) || 0, raf: 0 };
    numState.set(el, st);
  }
  if (st.target === v) return;
  const from = st.cur;
  st.target = v;
  el.classList.remove('pop-up', 'pop-down');
  void el.offsetWidth;
  el.classList.add(v >= from ? 'pop-up' : 'pop-down');
  cancelAnimationFrame(st.raf);
  if (Math.abs(v - from) <= 3) {
    st.cur = v;
    el.textContent = v;
    return;
  }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 350);
    st.cur = Math.round(from + (v - from) * k);
    el.textContent = st.cur;
    if (k < 1) st.raf = requestAnimationFrame(step);
  };
  st.raf = requestAnimationFrame(step);
}

const comboBadge = document.getElementById('combo-badge');
function showCombo(text) {
  comboBadge.innerHTML = text;
  comboBadge.classList.remove('show');
  void comboBadge.offsetWidth;
  comboBadge.classList.add('show');
}

// Game State
const state = {
  lives: 10,
  gold: 120,
  wave: 0,
  maxWaves: 10,
  correctCount: 0,
  combo: 0,
  feverTimer: 0,
  skillCooldown: 0,
  skillPending: false, // quiz for the skill is open; cooldown only starts once it is answered
  selectedTower: 'arrow',
  waveActive: false,
  gameStarted: false,
  waveCountdown: 0,
  speedMult: 1,
  paused: false,
  spawnQueue: 0,
  spawnTimer: 0,
  gameOver: false,
};

const MAX_TOWERS = 15; // stacking endless level-1 towers must not beat upgrading
const MAX_GOLD = 9999;
const MAX_ALLIES = 16;
const towers = [];
const enemies = [];
const allies = [];
const projectiles = [];
let allyPathIdx = 0;

// UI Elements
const livesEl = document.getElementById('lives-val');
const goldEl = document.getElementById('gold-val');
const waveEl = document.getElementById('wave-val');
const btnNextWave = document.getElementById('btn-next-wave');
const btnMathBoost = document.getElementById('btn-math-boost');
const btnSpeed = document.getElementById('btn-speed');
const btnPause = document.getElementById('btn-pause');
const towerTraitTip = document.getElementById('tower-trait-tip');
const wavePreviewTip = document.getElementById('wave-preview-tip');
const toastEl = document.getElementById('toast');
let toastTimer = null;

function getNextWavePreview(nextWave) {
  if (nextWave <= 1) return '一般骷髏';
  if (nextWave === 2) return '一般骷髏、疾跑骷髏';
  if (nextWave <= 4) return '一般、疾跑、坦克骷髏';
  if (nextWave === 5) return '一般、疾跑、坦克 + 👑 Boss';
  if (nextWave === 6) return '新增 治療骷髏（綠環回血）';
  if (nextWave === 7) return '新增 熔岩骷髏（免疫冰凍）';
  if (nextWave <= 9) return '新增 鼓舞骷髏（紫環加速）';
  return '全軍總攻 + 👑 最終 Boss';
}

function updateTowerTraitTip(type = state.selectedTower) {
  if (!towerTraitTip) return;
  if (selectedPlacedTower || (castlePanel && !castlePanel.classList.contains('hidden'))) {
    towerTraitTip.classList.add('hidden');
    return;
  }
  const cfg = TOWER_CONFIG[type];
  if (cfg) {
    const short = cfg.cost - state.gold;
    const lackNote = short > 0 ? `（金幣不足，還差 ${short}）` : '';
    towerTraitTip.textContent = `${cfg.name}（${cfg.cost}金幣）：${cfg.desc}${lackNote}`;
    towerTraitTip.classList.toggle('unaffordable', short > 0);
    towerTraitTip.classList.remove('hidden');
  }
}

function updateWavePreviewTip() {
  if (!wavePreviewTip) return;
  if (!state.gameStarted || state.waveActive || state.gameOver || selectedPlacedTower || state.wave >= state.maxWaves) {
    wavePreviewTip.classList.add('hidden');
    return;
  }
  const nextWave = state.wave + 1;
  wavePreviewTip.textContent = `第 ${nextWave} 波預告：${getNextWavePreview(nextWave)}`;
  wavePreviewTip.classList.remove('hidden');
}

function addGold(amount) {
  state.gold = Math.min(MAX_GOLD, state.gold + amount);
}

function showToast(msg, duration = 2200) {
  toastEl.innerHTML = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), duration);
}

// Upgrade Panel Elements
const upgradePanel = document.getElementById('upgrade-panel');
const castlePanel = document.getElementById('castle-panel');
const castleTroopCount = document.getElementById('castle-troop-count');
const btnCastleClose = document.getElementById('btn-castle-close');
const troopBtns = document.querySelectorAll('.troop-btn');

function refreshCastlePanel() {
  if (!castlePanel || castlePanel.classList.contains('hidden')) return;
  castleTroopCount.textContent = `場上 ${allies.length} / ${MAX_ALLIES}`;
  troopBtns.forEach((btn) => {
    const cfg = TROOP_CONFIG[btn.dataset.troop];
    btn.disabled = !cfg || state.gold < cfg.cost || allies.length >= MAX_ALLIES || state.gameOver;
  });
}

function closeCastlePanel() {
  if (castlePanel) castlePanel.classList.add('hidden');
  updateTowerTraitTip();
}

function openCastlePanel() {
  if (!state.gameStarted || state.gameOver) return;
  selectPlacedTower(null);
  clearPendingBuild();
  castlePanel.classList.remove('hidden');
  updateTowerTraitTip();
  refreshCastlePanel();
}

function pickAllyPath() {
  if (ACTIVE_PATHS.length <= 1) return ACTIVE_PATHS[0];
  // Prefer the path with the closest live enemy to the castle, otherwise round-robin
  const counts = ACTIVE_PATHS.map(() => 0);
  for (const e of enemies) {
    if (e.dead) continue;
    const idx = ACTIVE_PATHS.indexOf(e.path);
    if (idx >= 0) counts[idx] += 1;
  }
  let best = -1;
  let bestCount = 0;
  counts.forEach((c, i) => {
    if (c > bestCount) { bestCount = c; best = i; }
  });
  if (best >= 0) return ACTIVE_PATHS[best];
  const p = ACTIVE_PATHS[allyPathIdx % ACTIVE_PATHS.length];
  allyPathIdx += 1;
  return p;
}

function deployTroop(kind) {
  const cfg = TROOP_CONFIG[kind];
  if (!cfg || !state.gameStarted || state.gameOver) return;
  if (allies.length >= MAX_ALLIES) {
    showToast(`場上士兵已達上限 (${MAX_ALLIES})！`, 1500);
    return;
  }
  if (state.gold < cfg.cost) {
    showToast(`金幣不足！需要 ${cfg.cost} 金幣`, 1500);
    return;
  }
  state.gold -= cfg.cost;
  const troop = new AllyTroop(kind, scene, pickAllyPath());
  allies.push(troop);
  sound.playBuild();
  updateHUD();
  refreshCastlePanel();
  showToast(`派出 ${cfg.name}！`, 1200);
}

troopBtns.forEach((btn) => {
  btn.addEventListener('click', () => deployTroop(btn.dataset.troop));
});
if (btnCastleClose) btnCastleClose.addEventListener('click', closeCastlePanel);
const upgTitle = document.getElementById('upg-title');
const upgStats = document.getElementById('upg-stats');
const btnUpgRepairGold = document.getElementById('btn-upg-repair-gold');
const btnUpgGold = document.getElementById('btn-upg-gold');
const btnUpgQuiz = document.getElementById('btn-upg-quiz');
const btnUpgSell = document.getElementById('btn-upg-sell');
const btnUpgClose = document.getElementById('btn-upg-close');
let selectedPlacedTower = null;

function selectPlacedTower(tower) {
  selectedPlacedTower = tower;
  if (!tower) {
    upgradePanel.classList.add('hidden');
    rangeIndicator.visible = false;
    updateTowerTraitTip();
    updateWavePreviewTip();
    return;
  }
  closeCastlePanel();
  const lvLabel = tower.level >= tower.maxLevel ? 'Lv.MAX' : `Lv.${tower.level}`;
  const tint = `#${tower.baseConfig.color.toString(16).padStart(6, '0')}`;
  upgTitle.innerHTML = `<span class="ic-wrap" style="color:${tint}">${I('tower')}</span> ${tower.baseConfig.name} ${lvLabel}`;
  const hpText = tower.broken
    ? `<span class="upg-warn">已損壞停擺 (0/${tower.maxHp})</span>`
    : `耐久 ${tower.hp}/${tower.maxHp}`;
  upgStats.innerHTML = `攻擊 ${tower.config.damage} · 射程 ${tower.config.range} · ${hpText}<br><span style="color:#475569;font-size:12px">${tower.baseConfig.desc}</span>`;
  updateTowerTraitTip();
  updateWavePreviewTip();

  const REPAIR_COST = 15;
  if (tower.hp < tower.maxHp) {
    btnUpgRepairGold.classList.remove('hidden');
    btnUpgRepairGold.disabled = state.gold < REPAIR_COST;
  } else {
    btnUpgRepairGold.classList.add('hidden');
  }

  const upgCost = tower.getUpgradeCost();
  if (upgCost === null) {
    btnUpgGold.innerHTML = `${I('star')} 已滿級`;
    btnUpgGold.disabled = true;
    btnUpgQuiz.classList.add('hidden');
  } else if (tower.upgradeLocked) {
    btnUpgGold.innerHTML = `${I('lock')} 無法再升級`;
    btnUpgGold.disabled = true;
    btnUpgQuiz.classList.add('hidden');
    upgStats.innerHTML += `<br><span class="upg-warn">${I('lock')} 升級挑戰連續答錯兩次，這座塔不能再升級</span>`;
  } else {
    const halfCost = Math.round(upgCost / 2);
    btnUpgGold.innerHTML = `${I('arrowUp')} 升級 (${I('coin')} ${upgCost})`;
    btnUpgGold.disabled = state.gold < upgCost;
    btnUpgQuiz.classList.remove('hidden');
    btnUpgQuiz.innerHTML = `${I('bulb')} 答題半價 (${I('coin')} ${halfCost})`;
    btnUpgQuiz.disabled = state.gold < halfCost;
    if (tower.upgradeFails === 1) {
      upgStats.innerHTML += `<br><span class="upg-warn">${I('alert')} 再答錯 1 次，這座塔就不能再升級</span>`;
    }
  }
  btnUpgSell.innerHTML = `${I('tag')} 拆除 (+${tower.getSellValue()})`;
  upgradePanel.classList.remove('hidden');

  // Show selected tower's live attack range
  rangeIndicator.position.set(tower.position.x, 0.24, tower.position.z);
  rangeIndicator.scale.set(tower.config.range, 1, tower.config.range);
  rangeIndicator.userData.fillMat.color.setHex(tower.baseConfig.color);
  rangeIndicator.userData.borderMat.color.setHex(tower.baseConfig.color);
  rangeIndicator.visible = true;
}

btnUpgRepairGold.addEventListener('click', () => {
  if (!selectedPlacedTower || selectedPlacedTower.hp >= selectedPlacedTower.maxHp) return;
  if (state.gold < 15) return;
  state.gold -= 15;
  selectedPlacedTower.repair();
  updateHUD();
  selectPlacedTower(selectedPlacedTower);
});

btnUpgGold.addEventListener('click', () => {
  if (!selectedPlacedTower) return;
  const cost = selectedPlacedTower.getUpgradeCost();
  if (cost === null || state.gold < cost || selectedPlacedTower.upgradeLocked) return;
  state.gold -= cost;
  selectedPlacedTower.upgrade(cost);
  updateHUD();
  selectPlacedTower(selectedPlacedTower);
});

btnUpgQuiz.addEventListener('click', () => {
  if (!selectedPlacedTower) return;
  const cost = selectedPlacedTower.getUpgradeCost();
  if (cost === null || selectedPlacedTower.upgradeLocked) return;
  const halfCost = Math.round(cost / 2);
  if (state.gold < halfCost) return;
  const towerRef = selectedPlacedTower;
  quiz.open({
    badge: `${I('arrowUp')} ${towerRef.baseConfig.name}半價升級挑戰`,
    successMsg: `${I('sparkles')} 答對了！半價升級成功！`,
    onResult: (isCorrect) => {
      if (isCorrect) {
        towerRef.upgradeFails = 0;
        if (state.gold >= halfCost && towerRef.level < towerRef.maxLevel) {
          state.gold -= halfCost;
          state.correctCount += 1;
          towerRef.upgrade(halfCost);
          updateHUD();
        }
      } else {
        towerRef.upgradeFails += 1;
        if (towerRef.upgradeFails >= 2) {
          towerRef.upgradeLocked = true;
          showToast(`${I('lock')} 連續答錯兩次，${towerRef.baseConfig.name}不能再升級了`, 2600);
        }
      }
      if (selectedPlacedTower === towerRef) selectPlacedTower(towerRef);
    },
  });
});

btnUpgSell.addEventListener('click', () => {
  if (!selectedPlacedTower) return;
  addGold(selectedPlacedTower.getSellValue());
  const idx = towers.indexOf(selectedPlacedTower);
  if (idx !== -1) towers.splice(idx, 1);
  selectedPlacedTower.playSellFx();
  sound.playSell();
  fx.coinFly(selectedPlacedTower.position, 3);
  selectedPlacedTower.destroy();
  selectPlacedTower(null);
  updateHUD();
});

btnUpgClose.addEventListener('click', () => selectPlacedTower(null));

// Only touches the DOM when the label/disabled state actually changes
// (the cooldown ticks every frame, but the label changes once per second).
let skillLabelShown = null;
let skillDisabledShown = null;
function updateSkillButton() {
  let label;
  let disabled;
  if (state.skillPending) {
    label = `${I('bulb')} 作答中…`;
    disabled = true;
  } else if (state.skillCooldown > 0) {
    label = `${I('hourglass')} 冷卻中 (${Math.ceil(state.skillCooldown)}s)`;
    disabled = true;
  } else {
    const skillName = quiz.subject === 'english' ? '英文大招' : quiz.mathMode === 'mul' ? '乘法大招' : '數學大招';
    label = `${I('bolt')} ${skillName}`;
    disabled = state.gameOver;
  }
  if (label !== skillLabelShown) {
    btnMathBoost.innerHTML = label;
    skillLabelShown = label;
  }
  if (disabled !== skillDisabledShown) {
    btnMathBoost.disabled = disabled;
    skillDisabledShown = disabled;
  }
}

let waveLabelShown = '';
function updateWaveButton() {
  let label;
  if (state.waveActive) {
    label = `${I('play')} 戰鬥中…`;
  } else if (state.gameStarted && state.waveCountdown > 0 && !state.gameOver) {
    label = `${I('play')} 開始下一波 (${Math.ceil(state.waveCountdown)}s)`;
  } else {
    label = `${I('play')} 開始下一波`;
  }
  if (label !== waveLabelShown) {
    btnNextWave.innerHTML = label;
    waveLabelShown = label;
  }
}

function updateHUD() {
  livesEl.textContent = state.lives;
  livesEl.parentElement.classList.toggle('danger', state.lives > 0 && state.lives <= 3);
  setNum(goldEl, state.gold);
  waveEl.textContent = Math.max(1, state.wave);
  btnNextWave.disabled = state.waveActive || state.gameOver;
  updateWaveButton();
  updateSkillButton();
  updateTowerTraitTip();
  updateWavePreviewTip();
  document.querySelectorAll('.tower-btn').forEach((btn) => {
    const cost = TOWER_CONFIG[btn.dataset.type].cost;
    btn.classList.toggle('unaffordable', state.gold < cost);
  });
  refreshCastlePanel();
  if (selectedPlacedTower) selectPlacedTower(selectedPlacedTower);
}

// Quiz Setup
function handleBoostResult(isCorrect) {
  if (isCorrect) {
    state.combo += 1;
    addGold(50 + Math.min(state.combo * 10, 50));
    state.correctCount += 1;
    state.feverTimer = 8.0; // 8 seconds of 2x tower attack speed!

    // Lightning strike on all active enemies!
    fx.flash('#fef9c3', 360, 0.8);
    fx.shake(0.35, 0.55);
    let struck = 0;
    for (const enemy of enemies) {
      if (!enemy.dead) {
        struck++;
        const hit = enemy.mesh.position.clone();
        hit.y += 0.5;
        const sky = new THREE.Vector3(hit.x + (Math.random() - 0.5) * 0.8, 13, hit.z);
        fx.bolt(sky, hit, 0xfde047, 0.4);
        fx.burst(hit, { count: 14, color: 0xfef08a, speed: 4, size: 0.14, life: 0.55, gravity: 6 });
        effects.push(new HitEffect(enemy.mesh.position, 0xfef08a, 2.5, scene, 0.85));
        enemy.takeDamage(45);
      }
    }
    if (struck === 0) {
      // nobody on the field: still call down a few bolts for the show
      for (let i = 0; i < 5; i++) {
        const gx = (Math.random() - 0.5) * 16;
        const gz = (Math.random() - 0.5) * 16;
        fx.bolt(new THREE.Vector3(gx, 13, gz), new THREE.Vector3(gx, 0.3, gz), 0xfde047, 0.4);
        fx.burst(new THREE.Vector3(gx, 0.4, gz), { count: 8, color: 0xfef08a, speed: 3, size: 0.12, life: 0.5, gravity: 6 });
      }
    }
    showCombo(state.combo > 1 ? `${I('flame')} 連擊 x${state.combo}！` : `${I('bolt')} 大招命中！`);
    updateHUD();
  } else {
    state.combo = 0;
  }
}
const quiz = new MultiplicationQuiz(handleBoostResult);

// Start Modal, Map & Table Selection
const startModal = document.getElementById('start-modal');
document.querySelectorAll('.map-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.map-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    activeMapId = btn.dataset.map;
    loadMap(activeMapId);
  });
});

// Subject, Math Type & English Topic Selectors (2-step modal)
const startStep1 = document.getElementById('start-step-1');
const startStep2 = document.getElementById('start-step-2');
const step2Summary = document.getElementById('step2-summary');
const btnBackStep1 = document.getElementById('btn-back-step1');
const mathPanel = document.getElementById('math-panel');
const englishPanel = document.getElementById('english-panel');
const mulRangeWrap = document.getElementById('mul-range-wrap');

const MAP_LABELS = { grass: '草原迷宮', canyon: '螺旋峽谷', volcano: '火山Z字谷' };

document.querySelectorAll('.subject-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.subject-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    const subj = btn.dataset.subject;
    quiz.setSubject(subj);
    mathPanel.classList.toggle('hidden', subj !== 'math');
    englishPanel.classList.toggle('hidden', subj !== 'english');
    updateSkillButton();

    const mapLabel = MAP_LABELS[activeMapId] || '草原迷宮';
    const subjLabel = subj === 'english' ? '🔤 英文單字' : '🔢 數學挑戰';
    step2Summary.textContent = `${mapLabel} · ${subjLabel}`;
    startStep1.classList.add('hidden');
    startStep2.classList.remove('hidden');
  });
});

btnBackStep1.addEventListener('click', () => {
  startStep2.classList.add('hidden');
  startStep1.classList.remove('hidden');
});

document.querySelectorAll('.math-type-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.math-type-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    const m = btn.dataset.math;
    quiz.setMathMode(m);
    mulRangeWrap.classList.toggle('hidden', m !== 'mul');
    updateSkillButton();
  });
});

document.querySelectorAll('.eng-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.eng-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    quiz.setEnglishTopic(btn.dataset.topic);
  });
});

document.querySelectorAll('.eng-dir-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.eng-dir-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    quiz.setEnglishDir(btn.dataset.dir);
  });
});

document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    quiz.setRange(btn.dataset.range);
  });
});

// Saved learning record: "my table" heat map + weak-spot practice
const weakBtn = document.getElementById('btn-weak-mode');
const weakHint = document.getElementById('weak-hint');
function refreshWeakMode(weakCount) {
  weakBtn.disabled = weakCount === 0;
  weakHint.textContent = weakCount === 0
    ? '玩幾題之後，這裡會幫你找出最常錯的題目來練習。'
    : `會從你最常錯的 ${weakCount} 題開始練。`;
  if (weakCount === 0 && weakBtn.classList.contains('selected')) {
    weakBtn.classList.remove('selected');
    const first = document.querySelector('.mode-btn[data-range="all"]');
    first.classList.add('selected');
    quiz.setRange('all');
  }
}
initProgressUI({ onChange: refreshWeakMode });

// English Vocabulary Notebook Modal
const engNotebookModal = document.getElementById('eng-notebook-modal');
const engNotebookSummary = document.getElementById('eng-notebook-summary');
const engNotebookList = document.getElementById('eng-notebook-list');

function renderEngNotebook() {
  const sum = engProgress.summary();
  const missed = engProgress.getMissedWords();
  engNotebookSummary.textContent = `已練習 ${sum.practised} 個單字 · 待複習錯題 ${sum.missed} 個`;
  engNotebookList.innerHTML = '';
  if (missed.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'eng-nb-empty';
    empty.textContent = '目前沒有錯題！答錯過的單字會自動收錄到這裡方便複習。';
    engNotebookList.appendChild(empty);
    return;
  }
  missed.forEach((w) => {
    const row = document.createElement('div');
    row.className = 'eng-nb-row';
    const wordBox = document.createElement('div');
    wordBox.className = 'eng-nb-word';
    const enEl = document.createElement('span');
    enEl.className = 'eng-nb-en';
    enEl.textContent = w.en;
    const zhEl = document.createElement('span');
    zhEl.className = 'eng-nb-zh';
    zhEl.textContent = w.zh;
    wordBox.append(enEl, zhEl);

    const actions = document.createElement('div');
    actions.className = 'eng-nb-actions';
    const badge = document.createElement('span');
    badge.className = 'eng-nb-badge';
    badge.textContent = `錯 ${w.wrong} 次`;
    const speakBtn = document.createElement('button');
    speakBtn.type = 'button';
    speakBtn.className = 'eng-nb-btn';
    speakBtn.textContent = '🔊';
    speakBtn.title = '聽發音';
    speakBtn.addEventListener('click', () => speakEnglish(w.en));
    const learnedBtn = document.createElement('button');
    learnedBtn.type = 'button';
    learnedBtn.className = 'eng-nb-btn';
    learnedBtn.textContent = '✓ 已學會';
    learnedBtn.addEventListener('click', () => {
      engProgress.markLearned(w.en);
      renderEngNotebook();
    });
    actions.append(badge, speakBtn, learnedBtn);
    row.append(wordBox, actions);
    engNotebookList.appendChild(row);
  });
}

document.getElementById('btn-open-eng-notebook').addEventListener('click', () => {
  renderEngNotebook();
  engNotebookModal.classList.remove('hidden');
});
document.getElementById('btn-eng-notebook-close').addEventListener('click', () => {
  engNotebookModal.classList.add('hidden');
});
document.getElementById('btn-eng-notebook-clear').addEventListener('click', () => {
  engProgress.clearAll();
  renderEngNotebook();
});

document.getElementById('btn-start-game').addEventListener('click', () => {
  sound.init();
  sound.startMusic();
  startModal.classList.add('hidden');
  state.gameStarted = true;
  const entranceCount = new Set(ACTIVE_PATHS.map((p) => `${p[0][0]},${p[0][1]}`)).size;
  state.gold = entranceCount > 1 ? 220 : 120;
  state.waveCountdown = 30;
  updateHUD();
});

// Tower Selection & Trait Hover Preview
document.querySelectorAll('.tower-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tower-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.selectedTower = btn.dataset.type;
    if (selectedPlacedTower) selectPlacedTower(null);
    updateRangePreview();
    updateTowerTraitTip(btn.dataset.type);
  });
  btn.addEventListener('mouseenter', () => {
    updateTowerTraitTip(btn.dataset.type);
  });
  btn.addEventListener('mouseleave', () => {
    updateTowerTraitTip(state.selectedTower);
  });
});

btnSpeed.addEventListener('click', () => {
  state.speedMult = state.speedMult === 1 ? 2 : 1;
  btnSpeed.textContent = `⏩ ${state.speedMult}x`;
  btnSpeed.classList.toggle('active', state.speedMult === 2);
  sound.playSelect?.();
});

btnPause.addEventListener('click', () => {
  if (state.gameOver) return;
  state.paused = !state.paused;
  btnPause.textContent = state.paused ? '▶ 繼續' : '⏸ 暫停';
  btnPause.classList.toggle('active', state.paused);
  showToast(state.paused ? '遊戲已暫停' : '繼續遊戲', 1200);
  sound.playSelect?.();
});

btnMathBoost.addEventListener('click', () => {
  if (state.skillCooldown > 0 || state.skillPending || state.gameOver) return;
  // The 10s cooldown starts only after the quiz is answered, not while it is open.
  state.skillPending = true;
  updateSkillButton();
  quiz.open({
    onResult: (isCorrect) => {
      state.skillPending = false;
      state.skillCooldown = 10;
      handleBoostResult(isCorrect);
      updateHUD();
    },
  });
});

const btnQuality = document.getElementById('btn-quality');
function syncQualityButton() {
  const high = post.level === 'high';
  btnQuality.innerHTML = high ? I('sparkles') : I('sunDim');
  btnQuality.title = high ? '畫質：高（光暈特效）— 點擊切換為省電' : '畫質：省電 — 點擊切換為高畫質';
}
btnQuality.addEventListener('click', () => {
  post.setQuality(post.level === 'high' ? 'low' : 'high');
  syncQualityButton();
  showToast(post.level === 'high' ? `${I('sparkles')} 高畫質（光暈特效）` : `${I('sunDim')} 省電畫質`, 1400);
});
syncQualityButton();

initAudioUI();

const seenKinds = new Set();
const NEW_KIND_TIPS = {
  healer: `${I('alert')} 新敵人：治療骷髏（綠環），會替附近的怪回血，優先打倒它！`,
  molten: `${I('alert')} 新敵人：熔岩骷髏（橘環），不怕冰凍，改用其他塔攻擊！`,
  rally: `${I('alert')} 新敵人：鼓舞骷髏（紫環），附近的怪會跑得更快！`,
};

function startNextWave() {
  if (state.waveActive || state.gameOver) return;
  state.wave += 1;
  state.waveActive = true;
  state.waveCountdown = 0;
  // Late waves bring extra enemies on top of the linear growth.
  state.spawnQueue = 4 + state.wave * 2 + Math.floor(Math.max(0, state.wave - 5) * 1.5);
  state.spawnTimer = 0;
  sound.playWaveStart();
  if (state.wave === 5 || state.wave === 10) showToast(`${I('alert')} 本波最後會出現 Boss！`, 2200);
  updateHUD();
}

btnNextWave.addEventListener('click', startNextWave);

document.getElementById('btn-restart').addEventListener('click', () => {
  window.location.reload();
});

document.getElementById('btn-reset-cam').addEventListener('click', () => {
  resetCamera();
  sound.playSelect?.();
});

// Raycasting for placing towers (ignore drag gestures so rotating camera never accidentally builds)
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hoveredTile = null;
let pointerDownPos = { x: 0, y: 0 };
window.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

// Touch devices have no hover, so building is two-step: first tap previews the
// range on that tile, second tap on the same tile confirms the build.
let lastPointerType = 'mouse';
// iOS Safari ignores user-scalable=no: block its pinch gesture and double-tap zoom here as well.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
let pendingTile = null;
window.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType; }, true);

function clearPendingBuild() {
  if (!pendingTile) return;
  pendingTile = null;
  hoveredTile = null;
  updateRangePreview();
}

function updateRangePreview() {
  if (selectedPlacedTower) return;
  if (!hoveredTile || hoveredTile.userData.hasTower || state.gameOver) {
    hoverRing.visible = false;
    rangeIndicator.visible = false;
    document.body.style.cursor = 'default';
    return;
  }

  // If tile has a tree or rock obstacle, highlight it (gold if clearable, red if locked)
  if (hoveredTile.userData.obstacle) {
    hoverRing.position.set(hoveredTile.position.x, 0.22, hoveredTile.position.z);
    hoverRing.material.color.setHex(hoveredTile.userData.locked ? 0xef4444 : 0xfacc15);
    hoverRing.visible = true;
    rangeIndicator.visible = false;
    document.body.style.cursor = hoveredTile.userData.locked ? 'not-allowed' : 'pointer';
    return;
  }

  const cfg = TOWER_CONFIG[state.selectedTower];
  const canAfford = state.gold >= cfg.cost;
  const color = canAfford ? cfg.color : 0xef4444;

  hoverRing.position.set(hoveredTile.position.x, 0.22, hoveredTile.position.z);
  hoverRing.material.color.setHex(0xffffff);
  hoverRing.visible = true;
  document.body.style.cursor = 'pointer';

  rangeIndicator.position.set(hoveredTile.position.x, 0.24, hoveredTile.position.z);
  rangeIndicator.scale.set(cfg.range, 1, cfg.range);
  rangeIndicator.userData.fillMat.color.setHex(color);
  rangeIndicator.userData.borderMat.color.setHex(color);
  rangeIndicator.visible = true;
}

// ---- Soft glow on every free build tile (tinted by the selected tower; red when unaffordable) ----
const MARK_CAP = 160;
const markGeo = new THREE.PlaneGeometry(1.7, 1.7);
markGeo.rotateX(-Math.PI / 2);
const markMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false });
const buildMarks = new THREE.InstancedMesh(markGeo, markMat, MARK_CAP);
buildMarks.frustumCulled = false;
buildMarks.renderOrder = 3;
buildMarks.count = 0;
scene.add(buildMarks);
const _markM = new THREE.Matrix4();
let markRefreshT = 0;
function updateBuildMarks(dt) {
  const show = !state.gameOver && !selectedPlacedTower;
  if (!show) { buildMarks.visible = false; return; }
  markRefreshT -= dt;
  if (markRefreshT <= 0) {
    markRefreshT = 0.2;
    let n = 0;
    for (const t of buildableTiles) {
      if (t.userData.hasTower || t.userData.obstacle || n >= MARK_CAP) continue;
      _markM.makeTranslation(t.position.x, 0.215, t.position.z);
      buildMarks.setMatrixAt(n++, _markM);
    }
    buildMarks.count = n;
    buildMarks.instanceMatrix.needsUpdate = true;
    const cfg = TOWER_CONFIG[state.selectedTower];
    markMat.color.setHex(state.gold >= cfg.cost ? cfg.color : 0x94a3b8);
  }
  buildMarks.visible = buildMarks.count > 0;
  markMat.opacity = 0.13 + 0.12 * (0.5 + 0.5 * Math.sin(performance.now() * 0.004));
}

function getTileFromPointer(clientX, clientY) {
  // Map through the canvas rect (not window size) so taps stay accurate even if the page is offset or zoomed.
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  // Towers first, then trees/rocks. Take the NEAREST hit: the ray also passes through objects
  // behind the one the player tapped, and list order would pick a far one.
  let best = null;
  let bestDist = Infinity;
  for (const t of towers) {
    const hit = raycaster.intersectObject(t.mesh, true)[0];
    if (hit && hit.distance < bestDist) { bestDist = hit.distance; best = t.tile; }
  }
  if (best) return best;

  for (const t of buildableTiles) {
    if (!t.userData.obstacle) continue;
    const hit = raycaster.intersectObject(t.userData.obstacle, true)[0];
    if (hit && hit.distance < bestDist) { bestDist = hit.distance; best = t; }
  }
  if (best) return best;

  const hits = raycaster.intersectObjects(buildableTiles);
  return hits.length > 0 ? hits[0].object : null;
}

window.addEventListener('pointermove', (e) => {
  // Ignore touch drags (camera rotate/pan): the tapped tile keeps its preview.
  if (e.pointerType === 'touch') return;
  const tile = getTileFromPointer(e.clientX, e.clientY);
  if (tile && !tile.userData.hasTower) {
    hoveredTile = tile;
  } else {
    hoveredTile = null;
  }
  updateRangePreview();
});

window.addEventListener('click', (e) => {
  if (e.target.closest('button') || e.target.closest('.modal') || e.target.closest('#upgrade-panel') || e.target.closest('#castle-panel') || state.gameOver) return;
  if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 8) return;

  // Check if player clicked the castle to open the troop deploy panel
  const castleModel = world.getCastle();
  if (castleModel && state.gameStarted) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    if (raycaster.intersectObject(castleModel, true).length > 0) {
      openCastlePanel();
      return;
    }
  }

  const isTouch = lastPointerType === 'touch';
  const targetTile = getTileFromPointer(e.clientX, e.clientY);
  if (!targetTile) {
    selectPlacedTower(null);
    closeCastlePanel();
    clearPendingBuild();
    return;
  }

  // Clicking an existing tower opens the upgrade/sell panel!
  if (targetTile.userData.hasTower && targetTile.userData.tower) {
    clearPendingBuild();
    selectPlacedTower(targetTile.userData.tower);
    return;
  }

  selectPlacedTower(null);

  // Clicking a tree or rock triggers a 9x9 multiplication challenge to clear it!
  if (targetTile.userData.obstacle) {
    clearPendingBuild();
    const label = targetTile.userData.obstacleType === 'tree' ? `${I('tree')} 樹木` : `${I('rock')} 石頭`;
    if (targetTile.userData.locked) {
      sound.playWrong();
      showToast(`${I('lock')} 這格${label}已答錯 2 次，永久鎖定無法移除了！`);
      return;
    }
    const remaining = 2 - targetTile.userData.wrongCount;
    quiz.open({
      badge: `${I('axe')} 清除${label}挑戰（剩餘 ${remaining} 次機會）`,
      successMsg: `${I('sparkles')} 答對了！成功移除${label}，現在可以蓋塔了！`,
      onResult: (isCorrect) => {
        if (!targetTile.userData.obstacle) return;
        if (isCorrect) {
          if (targetTile.userData.obstacle.parent) {
            targetTile.userData.obstacle.parent.remove(targetTile.userData.obstacle);
          }
          disposeObject(targetTile.userData.obstacle);
          targetTile.userData.obstacle = null;
          targetTile.userData.obstacleType = null;
          effects.push(new HitEffect(targetTile.position, 0x4ade80, 1.6, scene, 0.55));
          state.correctCount += 1;
          addGold(15);
          updateHUD();
          updateRangePreview();
        } else {
          targetTile.userData.wrongCount += 1;
          if (targetTile.userData.wrongCount >= 2) {
            targetTile.userData.locked = true;
            // Visually darken/tint the locked obstacle so player knows it's permanently blocked
            targetTile.userData.obstacle.traverse((child) => {
              if (child.isMesh && child.material) {
                child.material = child.material.clone();
                child.material.userData.shared = false;
                child.material.color.multiplyScalar(0.45);
              }
            });
            showToast(`${I('lock')} 答錯 2 次！這格${label}已永久鎖定，無法移除了！`, 2800);
          } else {
            showToast(`${I('alert')} 答錯了！這格${label}只剩最後 1 次機會喔！`);
          }
          updateRangePreview();
        }
      },
    });
    return;
  }

  if (isTouch && pendingTile !== targetTile) {
    // First tap: only preview the range, don't build yet.
    pendingTile = targetTile;
    hoveredTile = targetTile;
    updateRangePreview();
    showToast(`${I('tap')} 再點一次同一格即可建造`, 1600);
    return;
  }
  pendingTile = null;

  const cfg = TOWER_CONFIG[state.selectedTower];
  if (state.gold < cfg.cost) {
    btnMathBoost.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
      { duration: 300 }
    );
    return;
  }

  if (towers.length >= MAX_TOWERS) {
    sound.playWrong();
    showToast(`${I('alert')} 最多只能蓋 ${MAX_TOWERS} 座塔！把現有的塔升級，或賣掉一座再蓋。`, 2600);
    return;
  }

  state.gold -= cfg.cost;
  targetTile.userData.hasTower = true;
  const newTower = new Tower(state.selectedTower, targetTile.position, scene, targetTile);
  targetTile.userData.tower = newTower;
  towers.push(newTower);
  sound.playBuild();
  hoveredTile = null;
  hoverRing.visible = false;
  rangeIndicator.visible = false;
  updateHUD();
});

function renderStars(victory) {
  const acc = quiz.stats.total > 0 ? quiz.stats.correct / quiz.stats.total : 1;
  const score = (state.lives / 10) * 0.5 + acc * 0.5;
  const earned = !victory ? 0 : score >= 0.85 ? 3 : score >= 0.6 ? 2 : 1;
  document.querySelectorAll('#end-stars .star').forEach((el, i) => {
    el.classList.remove('on');
    el.style.animationDelay = `${0.25 + i * 0.28}s`;
    void el.offsetWidth;
    if (i < earned) el.classList.add('on');
  });
  const result = earned;
  const note = document.getElementById('end-stars-note');
  note.textContent = victory
    ? `生命 ${state.lives}/10 · 答題正確率 ${Math.round(acc * 100)}%`
    : '通關即可獲得星星，再試一次吧！';
  return result;
}

function renderMistakeReview() {
  const box = document.getElementById('end-review');
  const list = document.getElementById('end-review-list');
  const empty = document.getElementById('end-review-empty');
  list.replaceChildren();
  const mistakes = quiz.getMistakes();
  if (mistakes.length === 0) {
    list.classList.add('hidden');
    // Only praise if the player actually answered something.
    empty.classList.toggle('hidden', state.correctCount === 0);
    box.classList.toggle('hidden', state.correctCount === 0);
    return;
  }
  empty.classList.add('hidden');
  list.classList.remove('hidden');
  for (const m of mistakes) {
    const li = document.createElement('li');
    li.textContent = m.label || `${m.a} × ${m.b} = ${m.answer}`;
    if (m.count > 1) {
      const badge = document.createElement('span');
      badge.className = 'review-count';
      badge.textContent = `答錯 ${m.count} 次`;
      li.appendChild(badge);
    }
    list.appendChild(li);
  }
  box.classList.remove('hidden');
}

// ---- Boss entrance: banner, dark red vignette, camera punch-in ----
const bossBanner = document.getElementById('boss-banner');
const bossVignette = document.getElementById('boss-vignette');
const bossIntro = { t: 0, dur: 2.0 };
function startBossIntro() {
  bossIntro.t = bossIntro.dur;
  bossBanner.classList.remove('show');
  bossVignette.classList.remove('show');
  void bossBanner.offsetWidth;
  bossBanner.classList.add('show');
  bossVignette.classList.add('show');
  fx.shake(0.22, 0.6);
  sound.playBossWarning();
  sound.setMusicMode('boss');
}
function updateBossIntro(dt) {
  if (bossIntro.t <= 0) return;
  bossIntro.t = Math.max(0, bossIntro.t - dt);
  const k = 1 - bossIntro.t / bossIntro.dur;
  camera.zoom = 1 + 0.1 * Math.sin(Math.min(1, k * 1.4) * Math.PI);
  camera.updateProjectionMatrix();
  if (bossIntro.t === 0) {
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    bossBanner.classList.remove('show');
    bossVignette.classList.remove('show');
  }
}

// ---- Victory fireworks (3D bursts above the board + DOM confetti over the modal) ----
const fireworks = { t: 0, next: 0 };
const FIREWORK_COLORS = [0xfde047, 0xf472b6, 0x60a5fa, 0x4ade80, 0xfb923c, 0xc084fc];
function launchConfetti(count) {
  const colors = ['#fde047', '#f472b6', '#60a5fa', '#4ade80', '#fb923c', '#c084fc'];
  for (let i = 0; i < count; i++) {
    const el = document.createElement('div');
    el.className = 'confetti';
    el.style.left = `${Math.random() * 100}vw`;
    el.style.background = colors[i % colors.length];
    el.style.animationDuration = `${2.6 + Math.random() * 2}s`;
    el.style.animationDelay = `${Math.random() * 1.2}s`;
    el.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
    el.style.setProperty('--spin', `${360 + Math.random() * 540}deg`);
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 7000);
  }
}
const _fwPos = new THREE.Vector3();
function updateFireworks(dt) {
  if (fireworks.t <= 0) return;
  fireworks.t -= dt;
  fireworks.next -= dt;
  if (fireworks.next > 0) return;
  fireworks.next = 0.35 + Math.random() * 0.25;
  _fwPos.set((Math.random() - 0.5) * 18, 5 + Math.random() * 4, (Math.random() - 0.5) * 12);
  const color = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
  fx.burst(_fwPos, { count: 46, color, speed: 6, size: 0.2, life: 1.2, gravity: 3.5, up: 1 });
  fx.burst(_fwPos, { count: 14, color: 0xffffff, speed: 3, size: 0.14, life: 0.9, gravity: 3 });
}

function showEndModal(victory) {
  state.gameOver = true;
  closeCastlePanel();
  sound.duck(true, 0.1);
  if (victory) sound.playVictory(); else sound.playDefeat();
  const endModal = document.getElementById('end-modal');
  document.getElementById('end-title').innerHTML = victory ? `${I('trophy')} 恭喜過關！` : `${I('frown')} 城堡被攻破了`;
  document.getElementById('end-desc').textContent = victory
    ? '你用九九乘法守護了整個王國！'
    : '別灰心，多練習幾次九九乘法再來挑戰吧！';
  document.getElementById('end-correct').textContent = state.correctCount;
  document.getElementById('end-wave').textContent = state.wave;
  renderMistakeReview();
  const earned = renderStars(victory);
  endModal.classList.remove('hidden');
  if (victory) {
    fireworks.t = 4 + earned * 1.5;
    launchConfetti(30 + earned * 25);
  }
}

// Main Game Loop
let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;

  fx.removeShake();
  controls.update();

  // Gently drift 3D clouds across the sky
  for (const c of clouds) {
    c.mesh.position.x += c.speed * dt;
    if (c.mesh.position.x > 28) c.mesh.position.x = -28;
  }

  if (!state.gameOver) {
    // While a quiz is open the game drops back to 1x, so 2x speed doesn't rush kids answering.
    const quizOpen = !quiz.modal.classList.contains('hidden');
    const simDt = (state.paused || state.skillPending) ? 0 : dt * (quizOpen ? 1 : state.speedMult);
    if (simDt > 0 && state.skillCooldown > 0) {
      state.skillCooldown = Math.max(0, state.skillCooldown - simDt);
      updateSkillButton();
    }
    if (simDt > 0 && state.gameStarted && !state.waveActive && state.waveCountdown > 0) {
      state.waveCountdown = Math.max(0, state.waveCountdown - simDt);
      updateWaveButton();
      if (state.waveCountdown <= 0) {
        startNextWave();
      }
    }
    // Spawn enemies with varied types by wave
    if (simDt > 0 && state.waveActive && state.spawnQueue > 0) {
      state.spawnTimer -= simDt;
      if (state.spawnTimer <= 0) {
        let kind = 'normal';
        if ((state.wave === 5 || state.wave === 10) && state.spawnQueue === 1) {
          kind = 'boss';
        } else if (state.wave >= 6 && state.spawnQueue % 7 === 2) {
          kind = 'healer';
        } else if (state.wave >= 7 && state.spawnQueue % 5 === 1) {
          kind = 'molten';
        } else if (state.wave >= 8 && state.spawnQueue % 6 === 5) {
          kind = 'rally';
        } else if (state.wave >= 2 && state.spawnQueue % 3 === 0) {
          kind = 'runner';
        } else if (state.wave >= 3 && state.spawnQueue % 4 === 0) {
          kind = 'tank';
        }
        const pathIdx = ACTIVE_PATHS.length > 1 ? (state.spawnQueue % ACTIVE_PATHS.length) : 0;
        enemies.push(new Enemy(state.wave, scene, kind, pathIdx));
        if (kind === 'boss') startBossIntro();
        else if (NEW_KIND_TIPS[kind] && !seenKinds.has(kind)) {
          seenKinds.add(kind);
          showToast(NEW_KIND_TIPS[kind], 3400);
        }
        state.spawnQueue -= 1;
        // spawns also come faster in the last waves
        state.spawnTimer = Math.max(0.7, 1.1 - Math.max(0, state.wave - 5) * 0.07);
      }
    }

    // Update towers (2x speed during fever mode!)
    if (simDt > 0 && state.feverTimer > 0) state.feverTimer -= simDt;
    const fever = state.feverTimer > 0;
    fx.setFever(fever);
    const towerDt = fever ? simDt * 2 : simDt;
    for (const tower of towers) {
      tower.setFever(fever);
      tower.update(towerDt, enemies, projectiles, scene);
    }

    // Update projectiles
    for (let i = projectiles.length - 1; i >= 0; i--) {
      projectiles[i].update(simDt, enemies);
      if (projectiles[i].dead) projectiles.splice(i, 1);
    }

    // Update hit effects
    for (let i = effects.length - 1; i >= 0; i--) {
      effects[i].update(simDt);
      if (effects[i].dead) effects.splice(i, 1);
    }

    // Update allied troops (boosted during fever mode!)
    const allyDt = fever ? simDt * 1.65 : simDt;
    for (let i = allies.length - 1; i >= 0; i--) {
      const a = allies[i];
      a.setFever(fever);
      a.update(allyDt, enemies);
      if (a.dead) {
        allies.splice(i, 1);
        refreshCastlePanel();
      }
    }

    // Update enemies
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.update(simDt, enemies, towers, allies);
      if (e.dead) {
        if (e.reachedEnd) {
          state.lives = Math.max(0, state.lives - (e.lifeDamage || 1));
          fx.flash('#ef4444', 280, 0.35);
          world.castleHit();
          fx.shake(0.18, 0.3);
          if (state.lives <= 0) showEndModal(false);
        } else {
          addGold(e.reward);
        }
        enemies.splice(i, 1);
        updateHUD();
      }
    }

    // Check wave completion
    if (state.waveActive && state.spawnQueue === 0 && enemies.length === 0) {
      state.waveActive = false;
      sound.setMusicMode('main');
      if (state.wave >= state.maxWaves) {
        showEndModal(true);
      } else {
        state.waveCountdown = 30;
        updateHUD();
      }
    }
  }

  updateBossIntro(dt);
  updateFireworks(dt);
  updateBuildMarks(dt);
  fx.update(dt);
  ambient.update(dt);
  world.update(dt);
  fx.applyShake(dt);
  post.render();
}

requestAnimationFrame(animate);
