import { sound } from './sound.js';

export class MultiplicationQuiz {
  constructor(onResult) {
    this.range = 'all';
    this.defaultOnResult = onResult;
    this.modal = document.getElementById('quiz-modal');
    this.badgeEl = this.modal.querySelector('.quiz-badge');
    this.questionEl = document.getElementById('quiz-question');
    this.optionsEl = document.getElementById('quiz-options');
    this.feedbackEl = document.getElementById('quiz-feedback');
    this.locked = false;
    this.stats = { total: 0, correct: 0 };
    this.mistakes = new Map(); // "a×b" -> { a, b, answer, count }
  }

  getMistakes() {
    return Array.from(this.mistakes.values());
  }

  setRange(range) {
    this.range = range;
  }

  pickMultiplierA() {
    if (this.range === 'all') return Math.floor(Math.random() * 8) + 2; // 2..9
    if (this.range === '2-5') return Math.floor(Math.random() * 4) + 2; // 2..5
    if (this.range === '6-9') return Math.floor(Math.random() * 4) + 6; // 6..9
    return parseInt(this.range, 10) || 2;
  }

  open(options = {}) {
    this.locked = false;
    this.currentCallback = options.onResult || this.defaultOnResult;
    this.currentSuccessMsg = options.successMsg || null;
    this.badgeEl.textContent = options.badge || '⚡ 乘法大招挑戰';
    this.feedbackEl.classList.add('hidden');
    this.optionsEl.innerHTML = '';

    const a = this.pickMultiplierA();
    const b = Math.floor(Math.random() * 9) + 1; // 1..9
    const answer = a * b;

    this.questionEl.textContent = `${a} × ${b} = ?`;
    this.questionEl.classList.remove('q-pop');
    void this.questionEl.offsetWidth;
    this.questionEl.classList.add('q-pop');

    const choices = new Set([answer]);
    while (choices.size < 4) {
      const offset = (Math.floor(Math.random() * 5) - 2) * (Math.random() < 0.5 ? a : 1);
      const fake = answer + (offset === 0 ? 2 : offset);
      if (fake > 0 && fake <= 81) choices.add(fake);
    }

    const shuffled = Array.from(choices).sort(() => Math.random() - 0.5);
    shuffled.forEach((val) => {
      const btn = document.createElement('button');
      btn.className = 'quiz-opt-btn';
      btn.textContent = val;
      btn.addEventListener('click', () => this.handleAnswer(btn, val, answer, a, b));
      this.optionsEl.appendChild(btn);
    });

    this.modal.classList.remove('hidden');
  }

  handleAnswer(btn, selected, answer, a, b) {
    if (this.locked) return;
    this.locked = true;

    const isCorrect = selected === answer;
    this.stats.total += 1;
    if (isCorrect) this.stats.correct += 1;
    if (isCorrect) {
      btn.classList.add('correct');
      sound.playCorrect();
      this.feedbackEl.textContent = this.currentSuccessMsg
        ? `${this.currentSuccessMsg} (${a} × ${b} = ${answer})`
        : `⚡ 答對了！${a} × ${b} = ${answer}！全場雷擊 + 攻速加倍！`;
      this.feedbackEl.style.color = '#16a34a';
    } else {
      btn.classList.add('wrong');
      sound.playWrong();
      const key = `${a}×${b}`;
      const prev = this.mistakes.get(key);
      this.mistakes.set(key, { a, b, answer, count: prev ? prev.count + 1 : 1 });
      this.feedbackEl.textContent = `💡 差一點點！${a} × ${b} = ${answer} 喔！`;
      this.feedbackEl.style.color = '#dc2626';
      Array.from(this.optionsEl.children).forEach((child) => {
        if (parseInt(child.textContent, 10) === answer) {
          child.classList.add('correct');
        }
      });
    }

    this.feedbackEl.classList.remove('hidden');
    setTimeout(() => {
      this.modal.classList.add('hidden');
      if (this.currentCallback) this.currentCallback(isCorrect);
    }, isCorrect ? 900 : 1500);
  }
}
