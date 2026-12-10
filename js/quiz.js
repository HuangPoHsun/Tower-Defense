import { sound } from './sound.js';
import { I } from './icons.js';
import { progress } from './progress.js';
import { engProgress } from './eng-progress.js';
import { ENGLISH_BANK } from './english-bank.js';

export function speakEnglish(text) {
  if (!window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = 0.88;
    // iOS pauses the game's <audio> BGM while speechSynthesis talks and never
    // resumes it on its own. Resume the music when the utterance finishes
    // (onend does not always fire on iOS, so the tick() safety net below is
    // the real backstop).
    u.onend = () => sound.resumeMusic();
    u.onerror = () => sound.resumeMusic();
    window.speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

export class MultiplicationQuiz {
  constructor(onResult) {
    this.subject = 'math'; // 'math' | 'english'
    this.mathMode = 'mul'; // 'mul' | 'add' | 'sub' | 'div' | 'mix'
    this.range = 'all';
    this.engTopic = 'elem_basic'; // 'elem_basic' | 'elem_adv' | 'junior' | 'senior' | 'toeic'
    this.engDir = 'en2zh'; // 'en2zh' | 'zh2en'

    this.defaultOnResult = onResult;
    this.modal = document.getElementById('quiz-modal');
    this.badgeEl = this.modal.querySelector('.quiz-badge');
    this.questionEl = document.getElementById('quiz-question');
    this.optionsEl = document.getElementById('quiz-options');
    this.feedbackEl = document.getElementById('quiz-feedback');
    this.timerBarEl = document.getElementById('quiz-timer-bar');
    this.timerTextEl = document.getElementById('quiz-timer-text');
    this.quizTimerId = null;
    this.locked = false;
    this.stats = { total: 0, correct: 0 };
    this.mistakes = new Map();
    this.retries = new Map();
    this.lastKey = null;
    this.skill = new Map();
    this.solvedKeys = new Set();
  }

  getMistakes() {
    return Array.from(this.mistakes.values());
  }

  setSubject(subject) {
    this.subject = subject;
    this.retries.clear();
    this.lastKey = null;
    this.solvedKeys.clear();
  }

  setMathMode(mode) {
    this.mathMode = mode;
    this.retries.clear();
    this.lastKey = null;
    this.solvedKeys.clear();
  }

  setRange(range) {
    this.range = range;
    this.retries.clear();
    this.lastKey = null;
    this.solvedKeys.clear();
  }

  setEnglishTopic(topic) {
    this.engTopic = topic;
    this.lastKey = null;
    this.solvedKeys.clear();
  }

  setEnglishDir(dir) {
    this.engDir = dir;
  }

  pickRetry() {
    for (const r of this.retries.values()) if (r.wait > 0) r.wait -= 1;
    const due = Array.from(this.retries.entries()).filter(([key, r]) => r.wait <= 0 && key !== this.lastKey && !this.solvedKeys.has(key));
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

  pickMulQuestion() {
    const buildPool = (ignoreSolved) => {
      const pool = [];
      const weakMode = this.range === 'weak';
      const g = weakMode ? progress.groups() : null;
      const allowed = weakMode ? new Map([...g.weak.map((f) => [`${f.a}×${f.b}`, 3]), ...g.learning.map((f) => [`${f.a}×${f.b}`, 1])]) : null;
      const useWeak = weakMode && allowed.size > 1;
      for (const a of this.aValues()) {
        for (let b = 1; b <= 9; b++) {
          const key = `${a}×${b}`;
          if (key === this.lastKey) continue;
          if (!ignoreSolved && this.solvedKeys.has(key)) continue;
          if (useWeak && !allowed.has(key)) continue;
          let s = this.skill.get(key);
          if (!s) {
            const p = progress.get(a, b);
            if (p) s = { seen: p.s, wrong: p.s - p.c, streak: p.k };
          }
          let w = 1.5;
          if (s) {
            w = 0.5 + 2.5 * (s.wrong / s.seen);
            if (s.streak >= 3) w *= 0.35;
          }
          if (useWeak) w *= allowed.get(key);
          pool.push({ a, b, w });
        }
      }
      return pool;
    };

    let pool = buildPool(false);
    if (pool.length === 0) {
      // All questions in this range were answered correctly; reset solved mul keys for a fresh round
      for (const k of Array.from(this.solvedKeys)) {
        if (k.includes('×')) this.solvedKeys.delete(k);
      }
      pool = buildPool(true);
    }
    let r = Math.random() * pool.reduce((sum, p) => sum + p.w, 0);
    for (const p of pool) {
      r -= p.w;
      if (r <= 0) return p;
    }
    return pool[pool.length - 1];
  }

  makeChoices(a, b, answer, minVal = 1, maxVal = 99) {
    const valid = (n) => Number.isInteger(n) && n >= minVal && n <= maxVal && n !== answer;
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
      const fake = Math.max(minVal, answer + Math.floor(Math.random() * 11) - 5);
      if (valid(fake)) choices.add(fake);
    }
    return shuffle(Array.from(choices));
  }

  pickForm() {
    const r = Math.random();
    if (r < 0.6) return 'z';
    return r < 0.8 ? 'b' : 'a';
  }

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

  buildMathChallenge(retry) {
    let mode = this.mathMode;
    if (mode === 'mix') {
      const modes = ['mul', 'add', 'sub', 'div'];
      mode = modes[Math.floor(Math.random() * modes.length)];
    }

    if (mode === 'mul' || retry) {
      const q = retry || this.pickMulQuestion();
      const { a, b } = q;
      const product = a * b;
      const form = retry ? retry.form : this.pickForm();
      this.currentForm = form;
      const answer = form === 'z' ? product : form === 'b' ? b : a;
      const key = `${a}×${b}`;
      this.lastKey = key;
      const prompt = form === 'z' ? `${a} × ${b} = ?`
        : form === 'b' ? `${a} × ? = ${product}`
          : `? × ${b} = ${product}`;
      const choices = form === 'z' ? this.makeChoices(a, b, answer)
        : this.makeFactorChoices(form === 'b' ? a : b, answer);
      return {
        isMul: true, a, b, key, prompt, answer, choices,
        fullText: `${a} × ${b} = ${product}`,
        mistakeEntry: { a, b, answer: product, label: `${a} × ${b} = ${product}` },
      };
    }

    if (mode === 'add') {
      let a = 5;
      let b = 3;
      let key = '';
      for (let i = 0; i < 60; i++) {
        a = Math.floor(Math.random() * 35) + 5;
        b = Math.floor(Math.random() * 25) + 3;
        key = `${a}+${b}`;
        if (key !== this.lastKey && !this.solvedKeys.has(key)) break;
      }
      const answer = a + b;
      this.lastKey = key;
      return {
        isMul: false, key, prompt: `${a} + ${b} = ?`, answer,
        choices: this.makeChoices(a, b, answer, 2, 99),
        fullText: `${a} + ${b} = ${answer}`,
        mistakeEntry: { answer, label: `${a} + ${b} = ${answer}` },
      };
    }

    if (mode === 'sub') {
      let b = 3;
      let answer = 2;
      let a = 5;
      let key = '';
      for (let i = 0; i < 60; i++) {
        b = Math.floor(Math.random() * 24) + 3;
        answer = Math.floor(Math.random() * 28) + 2;
        a = b + answer;
        key = `${a}-${b}`;
        if (key !== this.lastKey && !this.solvedKeys.has(key)) break;
      }
      this.lastKey = key;
      return {
        isMul: false, key, prompt: `${a} − ${b} = ?`, answer,
        choices: this.makeChoices(a, b, answer, 1, 99),
        fullText: `${a} − ${b} = ${answer}`,
        mistakeEntry: { answer, label: `${a} − ${b} = ${answer}` },
      };
    }

    // Division (clean whole-number division based on 9x9 facts)
    let divisor = 2;
    let quotient = 1;
    let dividend = 2;
    let key = '';
    for (let i = 0; i < 80; i++) {
      divisor = Math.floor(Math.random() * 8) + 2; // 2..9
      quotient = Math.floor(Math.random() * 9) + 1; // 1..9
      dividend = divisor * quotient;
      key = `${dividend}÷${divisor}`;
      if (key !== this.lastKey && !this.solvedKeys.has(key)) break;
    }
    this.lastKey = key;
    return {
      isMul: false, key, prompt: `${dividend} ÷ ${divisor} = ?`, answer: quotient,
      choices: this.makeFactorChoices(divisor, quotient),
      fullText: `${dividend} ÷ ${divisor} = ${quotient}`,
      mistakeEntry: { answer: quotient, label: `${dividend} ÷ ${divisor} = ${quotient}` },
    };
  }

  buildEnglishChallenge() {
    const fullPool = ENGLISH_BANK[this.engTopic] || ENGLISH_BANK.elem_basic;
    let pool = fullPool.filter((w) => !this.solvedKeys.has(w.en));
    if (pool.length === 0) {
      for (const w of fullPool) this.solvedKeys.delete(w.en);
      pool = fullPool;
    }

    let item = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && item.en === this.lastKey) {
      item = pool[(pool.indexOf(item) + 1) % pool.length];
    }
    this.lastKey = item.en;

    const isEn2Zh = this.engDir === 'en2zh';
    const answer = isEn2Zh ? item.zh : item.en;
    const choices = new Set([answer]);
    while (choices.size < 4) {
      const rand = fullPool[Math.floor(Math.random() * fullPool.length)];
      choices.add(isEn2Zh ? rand.zh : rand.en);
    }
    const shuffled = Array.from(choices).sort(() => Math.random() - 0.5);

    return {
      isEnglish: true,
      word: item,
      key: item.en,
      prompt: isEn2Zh ? item.en : item.zh,
      answer,
      choices: shuffled,
      fullText: `${item.en} = ${item.zh}`,
      mistakeEntry: { answer, label: `${item.en} = ${item.zh}` },
    };
  }

  open(options = {}) {
    this.locked = false;
    this.currentCallback = options.onResult || this.defaultOnResult;
    this.currentSuccessMsg = options.successMsg || null;
    this.feedbackEl.classList.add('hidden');
    this.optionsEl.innerHTML = '';

    const retry = this.subject === 'math' && this.mathMode === 'mul' ? this.pickRetry() : null;
    const defaultTitle = this.subject === 'english' ? `${I('bolt')} 英文單字挑戰` : `${I('bolt')} 數學大招挑戰`;
    const baseBadge = options.badge || defaultTitle;
    this.badgeEl.innerHTML = retry ? `${baseBadge}　${I('pin')} 再試一次！` : baseBadge;

    const ch = this.subject === 'english'
      ? this.buildEnglishChallenge()
      : this.buildMathChallenge(retry);

    this.questionEl.textContent = ch.prompt;
    if (ch.isEnglish && this.engDir === 'en2zh') {
      const speakBtn = document.createElement('button');
      speakBtn.type = 'button';
      speakBtn.className = 'speak-btn';
      speakBtn.title = '聽發音';
      speakBtn.textContent = '🔊';
      speakBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        speakEnglish(ch.word.en);
      });
      this.questionEl.appendChild(speakBtn);
      speakEnglish(ch.word.en);
    }

    this.questionEl.classList.remove('q-pop');
    void this.questionEl.offsetWidth;
    this.questionEl.classList.add('q-pop');

    ch.choices.forEach((val) => {
      const btn = document.createElement('button');
      btn.className = 'quiz-opt-btn';
      if (ch.isEnglish) btn.style.fontSize = '20px';
      btn.textContent = val;
      btn.addEventListener('click', () => this.handleAnswer(btn, val, ch));
      this.optionsEl.appendChild(btn);
    });

    const card = this.modal.querySelector('.quiz-card');
    if (card) card.classList.remove('ok', 'bad');
    this.modal.classList.remove('hidden');
    sound.duck(true);
    this.startTimer(ch);
  }

  stopTimer() {
    if (this.quizTimerId !== null) {
      clearInterval(this.quizTimerId);
      this.quizTimerId = null;
    }
  }

  startTimer(ch) {
    this.stopTimer();
    const LIMIT_MS = 10000;
    const startAt = performance.now();
    const updateDisplay = (remainMs) => {
      const pct = (remainMs / LIMIT_MS) * 100;
      const secs = Math.ceil(remainMs / 1000);
      const urgent = remainMs <= 3000;
      if (this.timerBarEl) {
        this.timerBarEl.style.width = `${pct}%`;
        this.timerBarEl.classList.toggle('urgent', urgent);
      }
      if (this.timerTextEl) {
        this.timerTextEl.textContent = `${secs}s`;
        this.timerTextEl.classList.toggle('urgent', urgent);
      }
    };
    updateDisplay(LIMIT_MS);
    this.quizTimerId = setInterval(() => {
      const remainMs = Math.max(0, LIMIT_MS - (performance.now() - startAt));
      updateDisplay(remainMs);
      if (remainMs <= 0) {
        this.handleAnswer(null, null, ch, true);
      }
    }, 100);
  }

  handleAnswer(btn, selected, ch, isTimeout = false) {
    if (this.locked) return;
    this.locked = true;
    this.stopTimer();

    const isCorrect = !isTimeout && selected === ch.answer;
    this.stats.total += 1;
    if (isCorrect) this.stats.correct += 1;

    if (ch.isMul) {
      const sk = this.skill.get(ch.key) || { seen: 0, wrong: 0, streak: 0 };
      sk.seen += 1;
      if (isCorrect) sk.streak += 1;
      else { sk.wrong += 1; sk.streak = 0; }
      this.skill.set(ch.key, sk);
      progress.record(ch.a, ch.b, isCorrect);
    } else if (ch.isEnglish && ch.word) {
      engProgress.record(ch.word.en, ch.word.zh, this.engTopic, isCorrect);
    }

    const retry = ch.isMul ? this.retries.get(ch.key) : null;
    const card = this.modal.querySelector('.quiz-card');
    if (card) card.classList.add(isCorrect ? 'ok' : 'bad');

    if (isCorrect) {
      this.solvedKeys.add(ch.key);
      if (btn) btn.classList.add('correct');
      sound.playCorrect();
      this.feedbackEl.innerHTML = this.currentSuccessMsg
        ? `${this.currentSuccessMsg} (${ch.fullText})`
        : `${I('bolt')} 答對了！${ch.fullText}！全場雷擊 + 攻速加倍！`;
      if (retry) {
        retry.need -= 1;
        if (retry.need <= 0) {
          this.retries.delete(ch.key);
          this.feedbackEl.innerHTML += ` ${I('star')} 這題學會了！`;
        } else {
          retry.wait = 3;
        }
      }
      this.feedbackEl.style.color = '#16a34a';
    } else {
      if (btn) btn.classList.add('wrong');
      sound.playWrong();
      if (ch.isMul) {
        this.retries.set(ch.key, { a: ch.a, b: ch.b, need: 2, wait: 2, form: this.currentForm });
      }
      const prev = this.mistakes.get(ch.key);
      this.mistakes.set(ch.key, { ...ch.mistakeEntry, count: prev ? prev.count + 1 : 1 });
      this.feedbackEl.innerHTML = isTimeout
        ? `${I('bulb')} 時間到！${ch.fullText} 喔！`
        : `${I('bulb')} 差一點點！${ch.fullText} 喔！`;
      this.feedbackEl.style.color = '#dc2626';
      Array.from(this.optionsEl.children).forEach((child) => {
        if (String(child.textContent) === String(ch.answer)) {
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
