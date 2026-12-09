import { sound } from './sound.js';
import { I } from './icons.js';
import { progress } from './progress.js';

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
    // Questions answered wrong come back later until answered right twice in a row.
    this.retries = new Map(); // "a×b" -> { a, b, need, wait }
    this.lastKey = null;
    this.skill = new Map(); // "a×b" -> { seen, wrong, streak } for this session
  }

  getMistakes() {
    return Array.from(this.mistakes.values());
  }

  setRange(range) {
    this.range = range;
    this.retries.clear();
    this.lastKey = null;
  }

  // Returns a previously missed question that is due again (or null). Each wrong answer
  // waits 2 other questions first, then is picked ~60% of the time so it feels natural.
  pickRetry() {
    for (const r of this.retries.values()) if (r.wait > 0) r.wait -= 1;
    const due = Array.from(this.retries.entries()).filter(([key, r]) => r.wait <= 0 && key !== this.lastKey);
    if (due.length === 0 || Math.random() > 0.6) return null;
    return due[Math.floor(Math.random() * due.length)][1];
  }

  aValues() {
    const span = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    if (this.range === 'all' || this.range === 'weak') return span(2, 9);
    if (this.range === '2-5') return span(2, 5);
    if (this.range === '6-9') return span(6, 9);
    return [parseInt(this.range, 10) || 2];
  }

  // Weighted pick over every a×b in range: never-seen and often-missed questions come up more,
  // questions answered right 3+ times in a row come up less. Never the same question twice in a row.
  pickQuestion() {
    const pool = [];
    // "weak" mode: only facts this device has struggled with (plus a few still-learning ones for variety)
    const weakMode = this.range === 'weak';
    const g = weakMode ? progress.groups() : null;
    const allowed = weakMode ? new Map([...g.weak.map((f) => [`${f.a}×${f.b}`, 3]), ...g.learning.map((f) => [`${f.a}×${f.b}`, 1])]) : null;
    const useWeak = weakMode && allowed.size > 1;
    for (const a of this.aValues()) {
      for (let b = 1; b <= 9; b++) {
        const key = `${a}×${b}`;
        if (key === this.lastKey) continue;
        if (useWeak && !allowed.has(key)) continue;
        // this session's results, else what the saved record says about this fact
        let s = this.skill.get(key);
        if (!s) {
          const p = progress.get(a, b);
          if (p) s = { seen: p.s, wrong: p.s - p.c, streak: p.k };
        }
        let w = 1.5; // unseen
        if (s) {
          w = 0.5 + 2.5 * (s.wrong / s.seen);
          if (s.streak >= 3) w *= 0.35;
        }
        if (useWeak) w *= allowed.get(key);
        pool.push({ a, b, w });
      }
    }
    let r = Math.random() * pool.reduce((sum, p) => sum + p.w, 0);
    for (const p of pool) {
      r -= p.w;
      if (r <= 0) return p;
    }
    return pool[pool.length - 1];
  }

  // Wrong choices that kids actually confuse: neighbouring table facts (7×8 vs 7×7 / 7×9 / 6×8),
  // digits swapped (56 vs 65), plus close numbers.
  makeChoices(a, b, answer) {
    const valid = (n) => Number.isInteger(n) && n > 0 && n <= 99 && n !== answer;
    const uniq = (arr) => Array.from(new Set(arr.filter(valid)));
    const neighbours = uniq([a * (b + 1), a * (b - 1), (a + 1) * b, (a - 1) * b]);
    const rest = uniq([
      answer >= 10 ? Number(String(answer).split('').reverse().join('')) : 0,
      answer + 1, answer - 1, answer + 2, answer - 2, answer + 10, answer - 10, a + b,
    ]).filter((n) => !neighbours.includes(n));
    const shuffle = (arr) => arr.sort(() => Math.random() - 0.5);
    const picks = [...shuffle(neighbours).slice(0, 2), ...shuffle(rest)];
    const choices = new Set([answer]);
    for (const n of picks) {
      if (choices.size >= 4) break;
      choices.add(n);
    }
    while (choices.size < 4) {
      const fake = Math.floor(Math.random() * 81) + 1;
      if (valid(fake)) choices.add(fake);
    }
    return shuffle(Array.from(choices));
  }

  pickForm() {
    const r = Math.random();
    if (r < 0.6) return 'z'; // a × b = ?
    return r < 0.8 ? 'b' : 'a'; // a × ? = z  /  ? × b = z
  }

  // Choices for a missing factor (1..9): neighbours, plus the other factor (a classic mix-up).
  makeFactorChoices(known, answer) {
    const valid = (n) => Number.isInteger(n) && n >= 1 && n <= 10 && n !== answer;
    const shuffle = (arr) => arr.sort(() => Math.random() - 0.5);
    const pool = shuffle(Array.from(new Set([answer + 1, answer - 1, answer + 2, answer - 2, known].filter(valid))));
    const choices = new Set([answer]);
    for (const n of pool) {
      if (choices.size >= 4) break;
      choices.add(n);
    }
    while (choices.size < 4) {
      const n = Math.floor(Math.random() * 9) + 1;
      if (valid(n)) choices.add(n);
    }
    return shuffle(Array.from(choices));
  }

  open(options = {}) {
    this.locked = false;
    this.currentCallback = options.onResult || this.defaultOnResult;
    this.currentSuccessMsg = options.successMsg || null;
    this.feedbackEl.classList.add('hidden');
    this.optionsEl.innerHTML = '';

    const retry = this.pickRetry();
    const baseBadge = options.badge || `${I('bolt')} 乘法大招挑戰`;
    this.badgeEl.innerHTML = retry ? `${baseBadge}　${I('pin')} 再試一次！` : baseBadge;
    const q = retry || this.pickQuestion();
    const { a, b } = q;
    const product = a * b;
    // Mix up the question: usually "a × b = ?", sometimes ask for a missing factor.
    const form = retry ? retry.form : this.pickForm();
    this.currentForm = form;
    const answer = form === 'z' ? product : form === 'b' ? b : a;
    this.lastKey = `${a}×${b}`;

    this.questionEl.textContent = form === 'z' ? `${a} × ${b} = ?`
      : form === 'b' ? `${a} × ? = ${product}`
        : `? × ${b} = ${product}`;
    this.questionEl.classList.remove('q-pop');
    void this.questionEl.offsetWidth;
    this.questionEl.classList.add('q-pop');

    const choiceList = form === 'z' ? this.makeChoices(a, b, answer)
      : this.makeFactorChoices(form === 'b' ? a : b, answer);
    choiceList.forEach((val) => {
      const btn = document.createElement('button');
      btn.className = 'quiz-opt-btn';
      btn.textContent = val;
      btn.addEventListener('click', () => this.handleAnswer(btn, val, answer, a, b));
      this.optionsEl.appendChild(btn);
    });

    const card = this.modal.querySelector('.quiz-card');
    if (card) card.classList.remove('ok', 'bad');
    this.modal.classList.remove('hidden');
    sound.duck(true);
  }

  handleAnswer(btn, selected, answer, a, b) {
    if (this.locked) return;
    this.locked = true;

    const isCorrect = selected === answer;
    const product = a * b; // `answer` is the expected pick, which may be a factor
    const key = `${a}×${b}`;
    const retry = this.retries.get(key);
    const sk = this.skill.get(key) || { seen: 0, wrong: 0, streak: 0 };
    sk.seen += 1;
    if (isCorrect) sk.streak += 1;
    else { sk.wrong += 1; sk.streak = 0; }
    this.skill.set(key, sk);
    this.stats.total += 1;
    if (isCorrect) this.stats.correct += 1;
    progress.record(a, b, isCorrect);
    const card = this.modal.querySelector('.quiz-card');
    if (card) card.classList.add(isCorrect ? 'ok' : 'bad');
    if (isCorrect) {
      btn.classList.add('correct');
      sound.playCorrect();
      this.feedbackEl.innerHTML = this.currentSuccessMsg
        ? `${this.currentSuccessMsg} (${a} × ${b} = ${product})`
        : `${I('bolt')} 答對了！${a} × ${b} = ${product}！全場雷擊 + 攻速加倍！`;
      if (retry) {
        retry.need -= 1;
        if (retry.need <= 0) {
          this.retries.delete(key);
          this.feedbackEl.innerHTML += ` ${I('star')} 這題學會了！`;
        } else {
          retry.wait = 3;
        }
      }
      this.feedbackEl.style.color = '#16a34a';
    } else {
      btn.classList.add('wrong');
      sound.playWrong();
      this.retries.set(key, { a, b, need: 2, wait: 2, form: this.currentForm });
      const prev = this.mistakes.get(key);
      this.mistakes.set(key, { a, b, answer: product, count: prev ? prev.count + 1 : 1 });
      this.feedbackEl.innerHTML = `${I('bulb')} 差一點點！${a} × ${b} = ${product} 喔！`;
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
      sound.duck(false);
      if (this.currentCallback) this.currentCallback(isCorrect);
    }, isCorrect ? 900 : 1500);
  }
}
