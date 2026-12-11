// Nechať obrazovku zapnutú (Screen Wake Lock API) – napr. počas nákupu v obchode.
// Nastavenie je uložené v tomto zariadení. Zámok drží iba kým je appka viditeľná
// a po IDLE_MS bez dotyku sa uvoľní, aby sa zabudnutý telefón zbytočne nevybíjal.

const KEY = 'remapp_keep_awake';
const IDLE_MS = 30 * 60 * 1000;

export const WAKE_MODES = {
  off: ['Vypnuté', 'Obrazovka zhasne ako zvyčajne.'],
  list: ['V otvorenom zozname', 'Kým máš otvorený nákupný zoznam – ideálne do obchodu.'],
  always: ['Vždy', 'Kým je RemApp otvorená na obrazovke.']
};

export const wakeSupported = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;

let mode = 'off';
let onList = false;
let idle = false;
let sentinel = null;
let busy = false;
let idleTimer = null;
const listeners = new Set();

export function getWakeMode() {
  try {
    const m = localStorage.getItem(KEY);
    return m in WAKE_MODES ? m : 'off';
  } catch (_) {
    return 'off';
  }
}

export function setWakeMode(m) {
  mode = m in WAKE_MODES ? m : 'off';
  try {
    localStorage.setItem(KEY, mode);
  } catch (_) { /* súkromný režim – platí do zatvorenia */ }
  apply();
}

export const isWakeActive = () => !!sentinel;
export function onWakeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const notify = () => listeners.forEach(fn => fn(isWakeActive()));

/** Volá router: je práve otvorená obrazovka zoznamu? */
export function setOnList(v) {
  onList = !!v;
  apply();
}

const wanted = () => wakeSupported() && !idle && document.visibilityState === 'visible'
  && (mode === 'always' || (mode === 'list' && onList));

async function apply() {
  if (busy) return;
  busy = true;
  try {
    if (wanted() && !sentinel) {
      sentinel = await navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        sentinel = null;
        notify();
      });
    } else if (!wanted() && sentinel) {
      const s = sentinel;
      sentinel = null;
      await s.release();
    }
  } catch (_) {
    sentinel = null; // napr. úsporný režim batérie zámok nepovolí
  } finally {
    busy = false;
    notify();
    if (wanted() !== !!sentinel && document.visibilityState === 'visible') setTimeout(apply, 0);
  }
}

function activity() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idle = true;
    apply();
  }, IDLE_MS);
  if (idle) {
    idle = false;
    apply();
  }
}

export function initWakeLock() {
  mode = getWakeMode();
  if (!wakeSupported()) return;
  // Prehliadač zámok sám uvoľní pri prepnutí appky do pozadia – po návrate ho obnovíme.
  document.addEventListener('visibilitychange', apply);
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, activity, { passive: true, capture: true });
  activity();
  apply();
}
