// Spoločné UI prvky: ikony, toast, bottom sheet, potvrdzovací dialóg.
import { escapeHtml } from './util.js';
import { UNDO_MS } from './config.js';

// Obrysové ikony v štýle Lucide (ISC licencia), 24×24.
const PATHS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
  'cloud-check': '<path d="m17 15-5.5 5.5L9 18"/><path d="M5 17.74A7 7 0 1 1 15.71 10h1.79a4.5 4.5 0 0 1 1.5 8.74"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  finger: '<path d="M12 11v4a6 6 0 0 1-1 3.3"/><path d="M8.5 6.5A6 6 0 0 1 18 11v2a12 12 0 0 1-.6 3.8"/><path d="M6 10a6 6 0 0 1 .7-2.8"/><path d="M6 14v-3"/><path d="M9 20.5a10 10 0 0 0 .9-2"/><path d="M14.7 21a16 16 0 0 0 .3-3"/><path d="M9 11a3 3 0 0 1 6 0v1"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  settings: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  sort: '<path d="m21 16-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16"/>',
  refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16M16 16h5v5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 16v-5M12 16V7M17 16v-8"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
  unarchive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M12 17v-5M9.5 14.5 12 12l2.5 2.5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.9 1.8-1.9 0-.5-.2-.9-.5-1.3-.3-.3-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-7.7-9-7.7z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  'bell-off': '<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7M10.3 21a1.94 1.94 0 0 0 3.4 0M2 2l20 20"/>'
};

export function icon(name, cls = '') {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ''}</svg>`;
}

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/* ---------------------------------------------------------------- TOAST */

let toastTimer = null;

/**
 * Jeden toast naraz. `action` = { label, fn } (napr. „Späť“), duration v ms.
 */
export function toast(text, { type = 'info', action = null, duration } = {}) {
  const host = document.getElementById('toast-host');
  clearTimeout(toastTimer);
  host.innerHTML = '';
  // Otvorené spodné okno (PIN, úprava, rozpoznané položky): toast hore, aby nezakryl pole ani tlačidlá.
  host.classList.toggle('toast-top', !!document.querySelector('.sheet'));
  const node = el(`
    <div class="toast toast-${type}" role="${type === 'error' ? 'alert' : 'status'}">
      <span class="toast-text">${escapeHtml(text)}</span>
      ${action ? `<button type="button" class="toast-action">${escapeHtml(action.label)}</button>` : ''}
    </div>`);
  host.appendChild(node);
  requestAnimationFrame(() => node.classList.add('show'));
  const close = () => {
    node.classList.remove('show');
    setTimeout(() => node.remove(), 250);
  };
  if (action) {
    node.querySelector('.toast-action').addEventListener('click', () => {
      clearTimeout(toastTimer);
      close();
      action.fn();
    });
  }
  toastTimer = setTimeout(close, duration ?? (action ? UNDO_MS : 2600));
  return close;
}

export const undoToast = (text, undo) => toast(text, { action: { label: 'Späť', fn: undo }, duration: UNDO_MS });

/* ---------------------------------------------------------------- SHEET */

let openSheets = [];
let ownBacks = 0; // koľko history.back() sme spustili sami pri zatváraní okna

window.addEventListener('popstate', () => {
  // Náš vlastný krok späť (zatvorenie okna tlačidlom) nesmie zavrieť okno, ktoré sa medzitým otvorilo.
  if (ownBacks > 0) {
    ownBacks--;
    return;
  }
  // Systémové „späť“ na Androide zatvorí najvrchnejší sheet namiesto odchodu z obrazovky.
  const top = openSheets[openSheets.length - 1];
  if (top) top.close({ fromHistory: true });
});

/**
 * Bottom sheet. `content` je HTML reťazec; vráti { root, close }.
 */
export function openSheet({ title, content, onClose, variant = 'sheet' }) {
  const root = el(`
    <div class="overlay overlay-${variant}">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        ${variant === 'sheet' ? '<div class="sheet-grip" aria-hidden="true"></div>' : ''}
        <div class="sheet-head">
          <h2 class="sheet-title">${escapeHtml(title)}</h2>
          <button type="button" class="icon-btn sheet-close" aria-label="Zavrieť">${icon('x')}</button>
        </div>
        <div class="sheet-body">${content}</div>
      </div>
    </div>`);
  document.body.appendChild(root);
  const prevFocus = document.activeElement;
  requestAnimationFrame(() => root.classList.add('show'));

  let closed = false;
  const sheet = {
    root,
    /** Vráti promise, ktorý sa vyrieši až po návrate v histórii – až potom je bezpečné navigovať. */
    close({ fromHistory = false } = {}) {
      if (closed) return Promise.resolve();
      closed = true;
      openSheets = openSheets.filter(s => s !== sheet);
      root.classList.remove('show');
      root.style.pointerEvents = 'none'; // počas animácie zatvárania už nezachytáva dotyky
      setTimeout(() => root.remove(), 220);
      document.removeEventListener('keydown', onKey);
      if (prevFocus && prevFocus.focus && document.contains(prevFocus) && prevFocus.tagName !== 'INPUT') prevFocus.focus();
      const back = !fromHistory && history.state && history.state.sheet
        ? new Promise(resolve => {
          const done = () => {
            window.removeEventListener('popstate', done);
            clearTimeout(t);
            resolve();
          };
          const t = setTimeout(done, 400);
          window.addEventListener('popstate', done);
          ownBacks++;
          history.back();
        })
        : Promise.resolve();
      return back.then(() => onClose && onClose());
    }
  };
  const onKey = e => {
    if (e.key === 'Escape' && openSheets[openSheets.length - 1] === sheet) sheet.close();
  };
  document.addEventListener('keydown', onKey);
  // Ťuk, ktorý okno otvoril (napr. na položku), pošle po zdvihnutí prsta ešte „click“ na to
  // isté miesto – trafil by pozadie a okno hneď zavrel. Prvých 400 ms klik na pozadie ignorujeme.
  const openedAt = performance.now();
  root.addEventListener('click', e => {
    if (e.target === root && performance.now() - openedAt > 400) sheet.close();
  });
  root.querySelector('.sheet-close').addEventListener('click', () => sheet.close());
  history.pushState({ sheet: true }, '');
  openSheets.push(sheet);
  return sheet;
}

/** Zavrie všetky sheety bez návratu v histórii (pri zmene obrazovky alebo odhlásení). */
export function closeAllSheets() {
  for (const s of [...openSheets]) s.close({ fromHistory: true });
}

/** Potvrdzovací dialóg; vráti Promise<boolean>. */
export function confirmDialog({ title, text, confirmLabel = 'Potvrdiť', danger = false }) {
  return new Promise(resolve => {
    let answer = false;
    const s = openSheet({
      title,
      variant: 'dialog',
      content: `
        <p class="dialog-text">${escapeHtml(text)}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-ghost" data-act="cancel">Zrušiť</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${escapeHtml(confirmLabel)}</button>
        </div>`,
      onClose: () => resolve(answer)
    });
    s.root.querySelector('[data-act=cancel]').addEventListener('click', () => s.close());
    s.root.querySelector('[data-act=ok]').addEventListener('click', () => {
      answer = true;
      s.close();
    });
    s.root.querySelector('[data-act=ok]').focus();
  });
}

/** Zabráni tomu, aby ťuk na tlačidlo zobral fokus vstupnému poľu (klávesnica ostane otvorená). */
export function keepFocus(node) {
  node.addEventListener('mousedown', e => e.preventDefault());
}
