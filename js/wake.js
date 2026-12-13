// Nechať obrazovku zapnutú (Screen Wake Lock API) – napr. počas nákupu v obchode.
// Nastavenie je uložené k účtu (Prefs „ui“), dotiahne sa aj na iné zariadenie. Zámok drží iba kým je appka viditeľná
// a po IDLE_MS bez dotyku sa uvoľní, aby sa zabudnutý telefón zbytočne nevybíjal.

import { getUi, setUi } from './ui-prefs.js';
import { subscribe } from './store.js';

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
  const m = getUi('wake', 'off');
  return m in WAKE_MODES ? m : 'off';
}

export function setWakeMode(m) {
  mode = m in WAKE_MODES ? m : 'off';
  setUi({ wake: mode });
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

// Prehliadač zámok odmietol alebo ho hneď pustil – neskúšať dookola, až po ďalšej udalosti.
let refused = false;
let retries = 0;
const MAX_RETRIES = 2;

async function apply(ev) {
  if (ev !== 'retry') {
    refused = false;
    retries = 0;
  }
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
    refused = true;
  } finally {
    busy = false;
    notify();
    // zmena počas čakania (napr. prepnutie režimu) – dobehnúť ju, ale nie po odmietnutí
    if (!refused && retries < MAX_RETRIES && wanted() !== !!sentinel && document.visibilityState === 'visible') {
      retries++;
      setTimeout(() => apply('retry'), 0);
    }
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
  // Nastavenie mohlo prísť zo servera (iné zariadenie, prvé prihlásenie).
  subscribe(() => {
    const m = getWakeMode();
    if (m !== mode) {
      mode = m;
      apply();
    }
  });
  // Prehliadač zámok sám uvoľní pri prepnutí appky do pozadia – po návrate ho obnovíme.
  document.addEventListener('visibilitychange', apply);
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, activity, { passive: true, capture: true });
  activity();
  apply();
}
