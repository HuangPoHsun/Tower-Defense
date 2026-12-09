// Per-device learning record for the multiplication table (localStorage, no backend).
// A "fact" is one question pair a×b (a = the table 2..9, b = 1..9), stored as { s: seen, c: correct, k: streak }.

const KEY = 'td-progress-v1';
const KEY_RE = /^[2-9]×[1-9]$/;

function emptyData() {
  return { v: 1, facts: {} };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = sanitize(JSON.parse(raw));
      if (parsed) return parsed;
    }
  } catch { /* storage unavailable or corrupt: start fresh */ }
  return emptyData();
}

// Accepts only well-formed data; returns a clean copy or null.
function sanitize(obj) {
  if (!obj || obj.v !== 1 || !obj.facts || typeof obj.facts !== 'object') return null;
  const out = emptyData();
  for (const [key, f] of Object.entries(obj.facts)) {
    if (!KEY_RE.test(key) || !f) continue;
    const s = Number(f.s), c = Number(f.c), k = Number(f.k);
    if (![s, c, k].every(Number.isInteger) || s < 1 || c < 0 || c > s || k < 0 || k > s) continue;
    out.facts[key] = { s, c, k };
  }
  return out;
}

let data = load();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* private mode / quota */ }
}

// unseen | weak | learning | mastered
export function factStatus(f) {
  if (!f || f.s === 0) return 'unseen';
  const acc = f.c / f.s;
  if (f.k >= 3 && acc >= 0.8) return 'mastered';
  if (f.k === 0 || acc < 0.6) return 'weak';
  return 'learning';
}

export const progress = {
  get(a, b) {
    return data.facts[`${a}×${b}`] || null;
  },

  status(a, b) {
    return factStatus(this.get(a, b));
  },

  record(a, b, correct) {
    const key = `${a}×${b}`;
    const f = data.facts[key] || { s: 0, c: 0, k: 0 };
    f.s += 1;
    if (correct) { f.c += 1; f.k += 1; } else { f.k = 0; }
    data.facts[key] = f;
    save();
  },

  // Keys grouped by status, over every a×b the game can ask.
  groups() {
    const g = { unseen: [], weak: [], learning: [], mastered: [] };
    for (let a = 2; a <= 9; a++) {
      for (let b = 1; b <= 9; b++) g[this.status(a, b)].push({ a, b });
    }
    return g;
  },

  summary() {
    const g = this.groups();
    const total = g.unseen.length + g.weak.length + g.learning.length + g.mastered.length;
    return { total, practised: total - g.unseen.length, weak: g.weak.length, learning: g.learning.length, mastered: g.mastered.length };
  },

  exportJson() {
    return JSON.stringify({ ...data, exportedAt: new Date().toISOString() }, null, 2);
  },

  // Replaces the stored record with a validated import. Returns the number of facts, or -1 if invalid or empty.
  importJson(text) {
    try {
      const clean = sanitize(JSON.parse(text));
      // a file with no usable facts must never wipe the existing record
      if (!clean || Object.keys(clean.facts).length === 0) return -1;
      data = clean;
      save();
      return Object.keys(clean.facts).length;
    } catch {
      return -1;
    }
  },

  reset() {
    data = emptyData();
    save();
  },
};
