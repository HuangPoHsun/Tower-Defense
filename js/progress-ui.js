import { progress } from './progress.js';

const STATUS_LABEL = { unseen: '還沒練', weak: '常錯', learning: '練習中', mastered: '熟練' };

// Wires the "my table" modal on the start screen. `onChange(weakCount)` runs on load and after any change.
export function initProgressUI({ onChange }) {
  const modal = document.getElementById('progress-modal');
  const grid = document.getElementById('progress-grid');
  const summaryEl = document.getElementById('progress-summary');
  const fileInput = document.getElementById('progress-file');

  function render() {
    const sum = progress.summary();
    summaryEl.textContent = sum.practised === 0
      ? '還沒有紀錄，去玩一局吧！'
      : `已練習 ${sum.practised}/${sum.total} 題 · 熟練 ${sum.mastered} 題 · 常錯 ${sum.weak} 題`;

    grid.replaceChildren();
    const corner = document.createElement('div');
    corner.className = 'pg-head';
    corner.textContent = '×';
    grid.appendChild(corner);
    for (let b = 1; b <= 9; b++) {
      const h = document.createElement('div');
      h.className = 'pg-head';
      h.textContent = b;
      grid.appendChild(h);
    }
    for (let a = 2; a <= 9; a++) {
      const h = document.createElement('div');
      h.className = 'pg-head';
      h.textContent = a;
      grid.appendChild(h);
      for (let b = 1; b <= 9; b++) {
        const f = progress.get(a, b);
        const st = progress.status(a, b);
        const cell = document.createElement('div');
        cell.className = `pg-cell pg-${st}`;
        cell.textContent = a * b;
        cell.title = f
          ? `${a} × ${b} = ${a * b}（${STATUS_LABEL[st]}）練習 ${f.s} 次，答對 ${f.c} 次`
          : `${a} × ${b} = ${a * b}（還沒練）`;
        grid.appendChild(cell);
      }
    }
    onChange(sum.weak);
  }

  document.getElementById('btn-open-progress').addEventListener('click', () => {
    render();
    modal.classList.remove('hidden');
  });
  document.getElementById('btn-progress-close').addEventListener('click', () => modal.classList.add('hidden'));

  document.getElementById('btn-progress-export').addEventListener('click', () => {
    const blob = new Blob([progress.exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'multiplication-progress.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  document.getElementById('btn-progress-import').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    if (file.size > 200000) { alert('這不是正確的紀錄檔。'); return; }
    if (!window.confirm('匯入會取代這台裝置目前的紀錄，確定嗎？')) return;
    const n = progress.importJson(await file.text());
    if (n < 0) { alert('這不是正確的紀錄檔。'); return; }
    render();
  });

  document.getElementById('btn-progress-reset').addEventListener('click', () => {
    if (!window.confirm('確定要清除這台裝置上所有的練習紀錄嗎？清除後無法復原。')) return;
    progress.reset();
    render();
  });

  onChange(progress.summary().weak);
}
