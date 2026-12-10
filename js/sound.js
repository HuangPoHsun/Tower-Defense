// Audio: synthesized sound effects (Web Audio) + optional looping background music file.
// Music is optional: drop assets/audio/bgm_main.mp3 in and it plays; without it the game is just silent music-wise.

const KEY = 'td-audio-v1';
const MUSIC = { main: 'assets/audio/bgm_main.mp3', boss: 'assets/audio/bgm_boss.mp3' };
const SAMPLE_DIR = 'assets/audio/sfx/';
const SAMPLES = { thud: 3, boom: 3, pop: 3, clink: 3, bell: 2, confirm: 3, pluck: 2, select: 1, coins: 2, slice: 2,
  fire: 1, ice: 1, zap: 1, magic: 1, cannon: 1, horn: 1, hit: 1 }; // Kenney (CC0), MMAudio-generated (CC-BY-NC 4.0) and synthesized recordings, see sfx/LICENSE.txt
// Bump a sample's number after replacing its file: /assets/* is cached for a week on Cloudflare.
const SAMPLE_VER = { horn: 2 };
const JINGLES = { win: 'assets/audio/jingle_win.mp3', lose: 'assets/audio/jingle_lose.mp3' }; // optional end-of-game stingers
const CROSSFADE = 1.6; // seconds of overlap when the loop restarts, hides the MP3 loop gap

function loadSettings() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY));
    if (o && typeof o === 'object') {
      const clamp = (v, d) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
      return { enabled: o.enabled !== false, music: clamp(o.music, 0.5), sfx: clamp(o.sfx, 0.8) };
    }
  } catch { /* ignore */ }
  return { enabled: true, music: 0.5, sfx: 0.8 };
}

class MusicTrack {
  constructor(mgr, url) {
    this.mgr = mgr;
    this.url = url;
    this.pair = null;
    this.cur = 0;
    this.fading = false;
    this.missing = false;
    this.level = 0;
    this.out = mgr.ctx.createGain(); // per-track level, used to crossfade main <-> boss
    this.out.gain.value = 0;
    this.out.connect(mgr.musicGain);
  }

  build() {
    const c = this.mgr.ctx;
    this.pair = [0, 1].map(() => {
      const el = new Audio(this.url);
      el.preload = 'auto';
      el.addEventListener('error', () => { this.missing = true; });
      const src = c.createMediaElementSource(el); // through Web Audio so volume also works on iOS
      const gain = c.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(this.out);
      return { el, gain };
    });
    this.pair[0].gain.gain.value = 1;
  }

  fadeTo(level, secs) {
    this.level = level;
    const g = this.out.gain, t = this.mgr.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(level, t + secs);
    if (level === 0) {
      // let it fade out, then stop (unless it was asked to come back meanwhile)
      setTimeout(() => { if (this.level === 0) this.pause(); }, secs * 1000 + 100);
    }
  }

  play() {
    if (this.missing) return;
    if (!this.pair) this.build();
    this.pair[this.cur].el.play().catch(() => {});
    if (this.fading) this.pair[1 - this.cur].el.play().catch(() => {});
  }

  pause() {
    if (!this.pair) return;
    for (const p of this.pair) p.el.pause();
  }

  // Crossfade into a fresh copy shortly before the track ends.
  tick() {
    if (!this.pair || this.missing || this.level === 0) return;
    const a = this.pair[this.cur];
    if (a.el.paused) {
      // Safety net: the system can pause the <audio> element out from under us
      // (iOS speechSynthesis, phone calls, Siri) and never resumes it. The
      // level check above keeps faded-out tracks (e.g. the boss track while
      // the main track plays) from being revived.
      a.el.play().catch(() => {});
      return;
    }
    const d = a.el.duration;
    if (!Number.isFinite(d)) return; // metadata not loaded yet
    if (d < CROSSFADE * 3) {
      a.el.loop = true; // too short to crossfade: plain loop
      return;
    }
    if (!this.fading && !a.el.paused && a.el.currentTime >= d - CROSSFADE) {
      const b = this.pair[1 - this.cur];
      b.el.currentTime = 0;
      b.el.play().catch(() => {});
      const t = this.mgr.ctx.currentTime;
      b.gain.gain.cancelScheduledValues(t);
      b.gain.gain.setValueAtTime(0, t);
      b.gain.gain.linearRampToValueAtTime(1, t + CROSSFADE);
      a.gain.gain.cancelScheduledValues(t);
      a.gain.gain.setValueAtTime(1, t);
      a.gain.gain.linearRampToValueAtTime(0, t + CROSSFADE);
      this.fading = true;
      this.cur = 1 - this.cur;
      setTimeout(() => { a.el.pause(); this.fading = false; }, CROSSFADE * 1000 + 100);
    }
  }
}

class SoundManager {
  constructor() {
    const s = loadSettings();
    this.enabled = s.enabled;
    this.musicVol = s.music;
    this.sfxVol = s.sfx;
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.duckGain = null;
    this.last = {};
    this.noiseBuf = null;
    this.music = null;
    this.mode = 'main';
    this.timer = null;
    this.samples = {};
    this.samplesRequested = false;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pauseMusic();
      else this.resumeMusic();
    });
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ enabled: this.enabled, music: this.musicVol, sfx: this.sfxVol }));
    } catch { /* ignore */ }
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.master);
      this.duckGain = this.ctx.createGain();
      this.duckGain.connect(this.master);
      this.musicGain = this.ctx.createGain();
      this.musicGain.connect(this.duckGain);
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.loadSamples();
  }

  // slider value -> perceptual gain
  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.enabled ? 1 : 0, t, 0.03);
    this.sfxGain.gain.setTargetAtTime(this.sfxVol * this.sfxVol, t, 0.03);
    this.musicGain.gain.setTargetAtTime(this.musicVol * this.musicVol * 0.7, t, 0.05);
  }

  setEnabled(on) {
    this.enabled = on;
    this.applyVolumes();
    if (on) this.resumeMusic();
    else this.pauseMusic();
    this.save();
  }

  setMusicVolume(v) {
    this.musicVol = Math.min(1, Math.max(0, v));
    this.applyVolumes();
    this.save();
  }

  setSfxVolume(v) {
    this.sfxVol = Math.min(1, Math.max(0, v));
    this.applyVolumes();
    this.save();
  }

  // ---------- music ----------
  // Two optional tracks: 'main' (normal waves) and 'boss' (while a boss is on the field).
  // Each is a looping pair of <audio> elements crossfaded into each other so the loop has no gap.
  startMusic() {
    this.init();
    if (!this.ctx) return;
    if (!this.music) {
      this.music = {};
      for (const [mode, url] of Object.entries(MUSIC)) this.music[mode] = new MusicTrack(this, url);
      this.timer = setInterval(() => {
        if (this.enabled && !document.hidden) {
          if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
          for (const m of Object.values(this.music)) m.tick();
        }
      }, 200);
    }
    this.setMusicMode('main', true);
  }

  // Crossfade between the normal and the boss track.
  setMusicMode(mode, force = false) {
    if (!this.music || !this.music[mode]) return;
    if (mode === this.mode && !force) return;
    this.mode = mode;
    for (const [name, m] of Object.entries(this.music)) m.fadeTo(name === mode ? 1 : 0, name === mode ? 1.0 : 1.6);
    this.resumeMusic();
  }

  pauseMusic() {
    if (!this.music) return;
    for (const m of Object.values(this.music)) m.pause();
  }

  resumeMusic() {
    if (!this.music || !this.enabled) return;
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    this.music[this.mode || 'main'].play();
  }

  // Lower the music while a question is on screen, or fade it for the end screen.
  duck(on, level = 0.35) {
    if (!this.ctx) return;
    this.duckGain.gain.setTargetAtTime(on ? level : 1, this.ctx.currentTime, 0.25);
  }

  // ---------- synth helpers ----------
  gate(name, ms) {
    const now = performance.now();
    if (this.last[name] && now - this.last[name] < ms) return false;
    this.last[name] = now;
    return true;
  }

  // Recorded effects are optional: until (or unless) they load, the synthesized versions play instead.
  loadSamples() {
    if (this.samplesRequested || !this.ctx) return;
    this.samplesRequested = true;
    for (const [name, n] of Object.entries(SAMPLES)) {
      this.samples[name] = [];
      for (let i = 0; i < n; i++) {
        const v = SAMPLE_VER[name] ? `?v=${SAMPLE_VER[name]}` : '';
        this.fetchSample(name, `${SAMPLE_DIR}${name}${i}.mp3${v}`);
      }
    }
    for (const [name, url] of Object.entries(JINGLES)) {
      this.samples[name] = [];
      this.fetchSample(name, url);
    }
  }

  fetchSample(name, url) {
    fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((ab) => this.ctx.decodeAudioData(ab))
      .then((buf) => this.samples[name].push(buf))
      .catch(() => {});
  }

  // Plays a random variant of a recorded effect; returns false when none is loaded (caller falls back to synth).
  sample(name, { vol = 1, rate = 1, delay = 0, jitter = 0.06 } = {}) {
    const list = this.samples[name];
    if (!list || !list.length) return false;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(g);
    g.connect(this.sfxGain);
    src.start(c.currentTime + delay);
    return true;
  }

  ready() {
    if (!this.enabled) return false;
    this.init();
    return !!this.ctx;
  }

  tone({ f, f2 = null, dur = 0.15, type = 'sine', vol = 0.1, delay = 0, lp = 0, attack = 0.005 }) {
    const c = this.ctx;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t0);
    if (f2) osc.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = osc;
    if (lp) {
      const filt = c.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = lp;
      osc.connect(filt);
      node = filt;
    }
    node.connect(g);
    g.connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  noise({ dur = 0.1, vol = 0.1, delay = 0, hp = 0, lp = 0 }) {
    const c = this.ctx;
    if (!this.noiseBuf) {
      this.noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t0 = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = src;
    if (hp) {
      const f = c.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = hp;
      node.connect(f);
      node = f;
    }
    if (lp) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lp;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  // ---------- effects ----------
  playShoot(type) {
    if (!this.gate(`shoot_${type}`, 45) || !this.ready()) return;
    switch (type) {
      case 'arrow':
        if (!this.sample('slice', { vol: 0.22, rate: 1.3 })) this.tone({ f: 1100, f2: 600, dur: 0.07, type: 'triangle', vol: 0.07 });
        this.noise({ dur: 0.05, vol: 0.03, hp: 2500 });
        break;
      case 'magic':
        if (this.sample('magic', { vol: 0.45 })) break;
        this.tone({ f: 600, f2: 1200, dur: 0.18, vol: 0.07 });
        this.tone({ f: 1800, dur: 0.1, vol: 0.03, delay: 0.05 });
        break;
      case 'ice':
        if (this.sample('ice', { vol: 0.5 })) break;
        this.tone({ f: 1400, f2: 900, dur: 0.12, type: 'triangle', vol: 0.06 });
        this.noise({ dur: 0.08, vol: 0.03, hp: 5000 });
        break;
      case 'fire':
        if (this.sample('fire', { vol: 0.55 })) break;
        this.noise({ dur: 0.14, vol: 0.07, lp: 1400 });
        this.tone({ f: 200, f2: 120, dur: 0.1, type: 'sawtooth', vol: 0.03, lp: 600 });
        break;
      case 'lightning':
        if (this.sample('zap', { vol: 0.45 })) break;
        this.noise({ dur: 0.12, vol: 0.06, hp: 3000 });
        this.tone({ f: 1500, f2: 220, dur: 0.1, type: 'square', vol: 0.03, lp: 3000 });
        break;
      case 'cannon':
        if (this.sample('cannon', { vol: 0.8 })) break;
        if (this.sample('boom', { vol: 0.9 })) this.tone({ f: 150, f2: 45, dur: 0.26, vol: 0.08 });
        else {
          this.tone({ f: 150, f2: 45, dur: 0.26, vol: 0.22 });
          this.noise({ dur: 0.16, vol: 0.1, lp: 700 });
        }
        break;
      default:
        this.tone({ f: 700, dur: 0.06, vol: 0.05 });
    }
  }

  // a projectile landing on an enemy
  playHit() {
    if (!this.gate('hit', 50) || !this.ready()) return;
    this.sample('hit', { vol: 0.4, jitter: 0.1 });
  }

  playEnemyDefeat() {
    if (!this.gate('defeat', 40) || !this.ready()) return;
    if (this.sample('pop', { vol: 0.55, rate: 1.1 })) return;
    this.tone({ f: 700, f2: 1100, dur: 0.07, vol: 0.06 });
  }

  playBuild() {
    if (!this.ready()) return;
    // tower lands ~0.3s after the click
    if (!this.sample('thud', { vol: 0.9, delay: 0.28 })) {
      this.tone({ f: 180, f2: 70, dur: 0.16, vol: 0.2, delay: 0.28 });
      this.noise({ dur: 0.1, vol: 0.07, lp: 900, delay: 0.28 });
    }
    this.tone({ f: 523.25, dur: 0.1, type: 'triangle', vol: 0.08, delay: 0.3 });
    this.tone({ f: 659.25, dur: 0.14, type: 'triangle', vol: 0.08, delay: 0.37 });
  }

  playUpgrade() {
    if (!this.ready()) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone({ f, dur: 0.18, type: 'triangle', vol: 0.1, delay: i * 0.07 }));
    this.tone({ f: 2093, dur: 0.4, vol: 0.03, delay: 0.25 });
    this.sample('bell', { vol: 0.35, rate: 1.5, delay: 0.05 });
  }

  playSell() {
    if (!this.ready()) return;
    if (this.sample('coins', { vol: 0.7, jitter: 0.03 })) return;
    this.tone({ f: 1568, dur: 0.12, vol: 0.07 });
    this.tone({ f: 2093, dur: 0.18, vol: 0.07, delay: 0.07 });
    this.noise({ dur: 0.08, vol: 0.04, hp: 6000 });
  }

  playCoin() {
    if (!this.gate('coin', 70) || !this.ready()) return;
    if (this.sample('pluck', { vol: 0.5 })) return;
    this.tone({ f: 1318, f2: 1760, dur: 0.09, vol: 0.05 });
  }

  playCorrect() {
    if (!this.ready()) return;
    [523.25, 659.25, 783.99].forEach((f, i) => this.tone({ f, dur: i === 2 ? 0.24 : 0.13, type: 'triangle', vol: 0.16, delay: i * 0.09 }));
    this.sample('confirm', { vol: 0.4, delay: 0.18, jitter: 0 });
  }

  // gentle on purpose: kids should not be startled by a wrong answer
  playWrong() {
    if (!this.ready()) return;
    this.tone({ f: 330, f2: 262, dur: 0.22, vol: 0.1 });
    this.tone({ f: 262, f2: 220, dur: 0.26, vol: 0.09, delay: 0.14 });
  }

  playWaveStart() {
    if (!this.ready()) return;
    if (this.sample('horn', { vol: 0.5, jitter: 0 })) return;
    [392, 523.25, 659.25].forEach((f, i) => this.tone({ f, dur: i === 2 ? 0.35 : 0.14, type: 'square', vol: 0.05, lp: 2200, delay: i * 0.13 }));
  }

  playBossWarning() {
    if (!this.ready()) return;
    for (let i = 0; i < 2; i++) {
      this.tone({ f: 98, f2: 87, dur: 0.5, type: 'sawtooth', vol: 0.12, lp: 500, delay: i * 0.55 });
      this.tone({ f: 49, dur: 0.5, vol: 0.14, delay: i * 0.55 });
    }
    this.noise({ dur: 1.2, vol: 0.06, lp: 220 });
    this.sample('bell', { vol: 0.6, rate: 0.5, jitter: 0 });
  }

  playVictory() {
    if (!this.ready()) return;
    if (this.sample('win', { vol: 1, jitter: 0 })) return;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.tone({ f, dur: 0.16, type: 'triangle', vol: 0.12, delay: i * 0.11 }));
    [1046.5, 1318.5, 1568].forEach((f) => this.tone({ f, dur: 0.9, type: 'triangle', vol: 0.09, delay: 0.6 }));
  }

  playDefeat() {
    if (!this.ready()) return;
    if (this.sample('lose', { vol: 1, jitter: 0 })) return;
    [440, 349.23, 293.66, 220].forEach((f, i) => this.tone({ f, dur: 0.4, type: 'triangle', vol: 0.1, delay: i * 0.3 }));
  }
}

export const sound = new SoundManager();
