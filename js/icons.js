// One consistent icon set (inline SVG, inherits the text color) instead of OS emoji,
// which look different on every device. `I('heart')` returns markup for dynamic text;
// elements written as <span data-icon="heart"></span> in index.html are filled in by renderIcons().

const S = 'stroke'; // outline icon
const F = 'fill'; // solid icon

const DEFS = {
  heart: [F, '<path d="M12 20.8s-7.8-4.7-9.4-9.7C1.6 7.8 3.6 4.8 6.6 4.8c2 0 3.5 1.1 5.4 3.2 1.9-2.1 3.4-3.2 5.4-3.2 3 0 5 3 4 6.3-1.6 5-9.4 9.7-9.4 9.7z"/>'],
  coin: [F, '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="6" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.7"/>'],
  wave: [S, '<path d="M2 9c2.5-3 5-3 7.5 0s5 3 7.5 0c1.4-1.6 2.8-2 5-1.4M2 16c2.5-3 5-3 7.5 0s5 3 7.5 0c1.4-1.6 2.8-2 5-1.4"/>'],
  star: [F, '<path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.3l-5.8 3.1 1.1-6.4-4.7-4.6 6.5-.9z"/>'],
  sparkles: [F, '<path d="M10.5 3l1.9 5.6L18 10.5l-5.6 1.9L10.5 18l-1.9-5.6L3 10.5l5.6-1.9z"/><path d="M19 15l.9 2.5L22.4 18.4l-2.5.9L19 21.8l-.9-2.5-2.5-.9 2.5-.9z"/>'],
  sunDim: [S, '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'],
  volume: [S, '<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z" fill="currentColor"/><path d="M15.5 9.2a4 4 0 010 5.6M18.2 6.5a8 8 0 010 11"/>'],
  volumeOff: [S, '<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'],
  bolt: [F, '<path d="M13.4 2L4.6 13.6h6.2l-1 8.4 8.8-11.6h-6.2z"/>'],
  play: [F, '<path d="M7 4.5v15l12.5-7.5z"/>'],
  arrowUp: [S, '<path d="M12 19.5V5.5M5.8 11.7L12 5.5l6.2 6.2"/>'],
  bulb: [S, '<path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0012 3z"/>'],
  grid: [S, '<path d="M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16"/>'],
  tag: [S, '<path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z"/><path d="M7.5 7.5h.01"/>'],
  x: [S, '<path d="M6 6l12 12M18 6L6 18"/>'],
  tower: [F, '<path d="M7 21V10L6 4.5h3V7h2V4.5h2V7h2V4.5h3L18 10v11z"/>'],
  castle: [F, '<path d="M3 21V9h3V5.5h2V9h2V5.5h2V9h2V5.5h2V9h3v12h-6v-4.5a3 3 0 00-6 0V21z"/>'],
  leaf: [S, '<path d="M5 19C5 10 10 4 20 4c0 9-5 15-12 15z"/><path d="M5 19c3-5 6-8 10-10"/>'],
  mountain: [F, '<path d="M2 20l7-12 4 6.5 3-4.5 6 10z"/>'],
  flame: [F, '<path d="M12 22c4 0 7-2.8 7-7 0-3-2-5-3.5-7-.4 1.8-1.3 3-2.7 3.5C13.5 8 12.5 5 10 2c.2 3-4 5.5-4 10.5C6 19 8.5 22 12 22z"/>'],
  rocket: [S, '<path d="M5 19c0-3 1-5 3-7l4-4c3-3 7-4 9-4 0 2-1 6-4 9l-4 4c-2 2-4 3-7 3z"/><path d="M8 12l-3 .6M12 16l-.6 3"/><circle cx="15.5" cy="8.5" r="1.2"/>'],
  refresh: [S, '<path d="M20 11a8 8 0 10-2.4 6.4M20 4v7h-7"/>'],
  notepad: [S, '<path d="M7 3h10a2 2 0 012 2v14a2 2 0 01-2 2H7a2 2 0 01-2-2V5a2 2 0 012-2zM9 8h6M9 12h6M9 16h4"/>'],
  trophy: [S, '<path d="M8 4h8v5a4 4 0 01-8 0zM8 5H4v2a3 3 0 003 3M16 5h4v2a3 3 0 01-3 3M12 13v4M8.5 20h7M10 17h4"/>'],
  frown: [S, '<circle cx="12" cy="12" r="9"/><path d="M8.5 16.5c1-1.4 2.2-2 3.5-2s2.5.6 3.5 2M9 9.5h.01M15 9.5h.01"/>'],
  lock: [S, '<path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3"/>'],
  alert: [S, '<path d="M12 3.5l9.5 16.5h-19zM12 10v4.5M12 17.5v.01"/>'],
  tap: [S, '<path d="M9 11V5.2a1.7 1.7 0 013.4 0V11M12.4 10.4a1.7 1.7 0 013.4.3M15.8 11.4a1.7 1.7 0 013.2.6V15c0 3.5-2.5 6-6 6h-1.4c-2 0-3.3-.9-4.3-2.3L4.4 14.6a1.6 1.6 0 012.5-2L9 14.6"/>'],
  hourglass: [S, '<path d="M7 3h10M7 21h10M8 3c0 5 4 6 4 9s-4 4-4 9M16 3c0 5-4 6-4 9s4 4 4 9"/>'],
  pin: [S, '<path d="M12 21v-6M8 4h8l-1 6 3 3H6l3-3z"/>'],
  tree: [F, '<path d="M12 2.5l6 9h-3l4 6H5l4-6H6zM11 17h2v4.5h-2z"/>'],
  rock: [F, '<path d="M3 18.5l3-8.5 5-4.5 6 2 4 6-3 5.5z"/><path d="M6 10l5 3.5 6-4.5M11 13.5l-1.2 5.5" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.4"/>'],
  axe: [S, '<path d="M14 4l6 6-3 1-4-4zM13 8L4 17l3 3 9-9"/>'],
};

export function I(name, cls = '') {
  const def = DEFS[name];
  if (!def) return '';
  const [kind, body] = def;
  const attrs = kind === F
    ? 'fill="currentColor"'
    : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  return `<svg class="ic ic-${name} ${cls}" viewBox="0 0 24 24" ${attrs} aria-hidden="true">${body}</svg>`;
}

export function renderIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = I(el.dataset.icon);
    el.classList.add('ic-wrap');
    el.removeAttribute('data-icon');
  });
}
