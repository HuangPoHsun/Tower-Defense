import { sound } from './sound.js';
import { I } from './icons.js';

// Speaker button in the HUD opens a small panel: mute + music / effects volume.
export function initAudioUI() {
  const btn = document.getElementById('btn-sound');
  const panel = document.getElementById('audio-panel');
  const music = document.getElementById('vol-music');
  const sfx = document.getElementById('vol-sfx');
  const mute = document.getElementById('btn-mute');

  function refresh() {
    btn.innerHTML = sound.enabled ? I('volume') : I('volumeOff');
    mute.textContent = sound.enabled ? '全部靜音' : '取消靜音';
    music.value = Math.round(sound.musicVol * 100);
    sfx.value = Math.round(sound.sfxVol * 100);
    music.disabled = !sound.enabled;
    sfx.disabled = !sound.enabled;
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.init();
    panel.classList.toggle('hidden');
  });
  panel.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => panel.classList.add('hidden'));

  mute.addEventListener('click', () => {
    sound.setEnabled(!sound.enabled);
    refresh();
  });
  music.addEventListener('input', () => sound.setMusicVolume(music.value / 100));
  sfx.addEventListener('input', () => sound.setSfxVolume(sfx.value / 100));
  sfx.addEventListener('change', () => sound.playCoin()); // audible preview of the new level

  refresh();
}
