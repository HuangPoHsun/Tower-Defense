// Per-device English vocabulary notebook (localStorage, no backend).
// Tracks practised words and missed words for review with pronunciation.

const KEY = 'td-eng-notebook-v1';

function emptyData() {
  return { v: 1, words: {} };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.v === 1 && parsed.words && typeof parsed.words === 'object') {
        return parsed;
      }
    }
  } catch { /* ignore storage error */ }
  return emptyData();
}

let data = load();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

export const engProgress = {
  record(en, zh, topic, correct) {
    if (!en || !zh) return;
    const prev = data.words[en] || { zh, topic, seen: 0, wrong: 0 };
    prev.zh = zh;
    prev.topic = topic || prev.topic;
    prev.seen += 1;
    if (!correct) prev.wrong += 1;
    data.words[en] = prev;
    save();
  },

  getMissedWords() {
    return Object.entries(data.words)
      .filter(([, v]) => v.wrong > 0)
      .map(([en, v]) => ({ en, ...v }))
      .sort((a, b) => b.wrong - a.wrong || a.en.localeCompare(b.en));
  },

  summary() {
    const all = Object.values(data.words);
    const missed = all.filter((w) => w.wrong > 0).length;
    return { practised: all.length, missed };
  },

  markLearned(en) {
    if (data.words[en]) {
      data.words[en].wrong = 0;
      save();
    }
  },

  clearAll() {
    data = emptyData();
    save();
  },
};
