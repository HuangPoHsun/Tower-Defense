// Synthesized cheerful sound effects using Web Audio API
class SoundManager {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  playTone(freq, duration, type = 'sine', volume = 0.12) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);

    gain.gain.setValueAtTime(volume, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  }

  playBuild() {
    this.playTone(523.25, 0.1, 'triangle', 0.15);
    setTimeout(() => this.playTone(659.25, 0.15, 'triangle', 0.15), 70);
  }

  playShoot(type) {
    if (type === 'arrow') this.playTone(720, 0.06, 'sine', 0.06);
    else if (type === 'magic') this.playTone(440, 0.12, 'triangle', 0.08);
    else if (type === 'ice') this.playTone(880, 0.1, 'sine', 0.06);
    else if (type === 'fire') this.playTone(320, 0.08, 'sawtooth', 0.05);
    else if (type === 'lightning') this.playTone(980, 0.09, 'square', 0.05);
    else if (type === 'cannon') this.playTone(140, 0.18, 'triangle', 0.12);
  }

  playCorrect() {
    this.playTone(523.25, 0.12, 'triangle', 0.18);
    setTimeout(() => this.playTone(659.25, 0.12, 'triangle', 0.18), 90);
    setTimeout(() => this.playTone(783.99, 0.22, 'triangle', 0.2), 180);
  }

  playWrong() {
    this.playTone(220, 0.18, 'sawtooth', 0.1);
    setTimeout(() => this.playTone(180, 0.22, 'sawtooth', 0.1), 120);
  }

  playEnemyDefeat() {
    this.playTone(587.33, 0.08, 'sine', 0.08);
  }
}

export const sound = new SoundManager();
