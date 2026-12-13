// Osobné nastavenia appky (obrazovka, hlasové zadávanie, videné tipy, chcené upozornenia).
// Ukladajú sa do Prefs ako „ui.<názov>“ (každé zvlášť, aby sa zmeny z dvoch zariadení neprepisovali)
// – teda na server k účtu. Po preinštalovaní appky
// alebo prihlásení na inom zariadení sa dotiahnu samé.
// Staršie verzie ich mali iba v localStorage: tie sa pri prvej úspešnej synchronizácii presunú.
import * as store from './store.js';

const P = name => `ui.${name}`;
// Pôvodné kľúče v localStorage (pred v1.14) – iba na jednorazový presun.
const LEGACY = {
  wake: 'remapp_keep_awake',
  voiceMode: 'remapp_voice_mode',
  voicePause: 'remapp_voice_pause'
};
const LEGACY_TIPS = { gestures: 'remapp_tip_gestures', voice: 'remapp_tip_voice' };

const raw = name => store.getPref(P(name), null);
const tips = () => {
  const t = raw('tips');
  return t && typeof t === 'object' ? t : {};
};

function legacy(name) {
  try {
    return localStorage.getItem(LEGACY[name]);
  } catch (_) {
    return null;
  }
}

/** Hodnota nastavenia; kým server nič nemá, použije sa ešte stará lokálna hodnota. */
export function getUi(name, fallback) {
  const v = raw(name);
  if (v !== undefined && v !== null) return v;
  const l = LEGACY[name] ? legacy(name) : null;
  return l != null ? l : fallback;
}

export const setUi = patch => Promise.all(Object.entries(patch)
  .filter(([name, v]) => JSON.stringify(raw(name)) !== JSON.stringify(v))
  .map(([name, v]) => store.setPref(P(name), v)));

export const tipSeen = name => {
  if (tips()[name]) return true;
  try {
    return !!localStorage.getItem(LEGACY_TIPS[name]);
  } catch (_) {
    return true;
  }
};
export const markTipSeen = name => setUi({ tips: { ...tips(), [name]: 1 } });
export function resetTip(name) {
  const t = { ...tips() };
  delete t[name];
  try { localStorage.removeItem(LEGACY_TIPS[name]); } catch (_) { /* nevadí */ }
  return setUi({ tips: t });
}

/**
 * Po prvej úspešnej synchronizácii: čo server ešte nemá, doplní z nastavení,
 * ktoré boli doteraz uložené iba v tomto zariadení.
 */
export async function migrateLegacy() {
  const local = {};
  const tips = {};
  const tipsNow = () => (raw('tips') && typeof raw('tips') === 'object' ? raw('tips') : {});
  try {
    for (const [name, k] of Object.entries(LEGACY)) {
      const v = localStorage.getItem(k);
      if (v != null) local[name] = v;
    }
    for (const [name, k] of Object.entries(LEGACY_TIPS)) if (localStorage.getItem(k)) tips[name] = 1;
  } catch (_) {
    return;
  }
  // Čo už je na serveri (z iného zariadenia alebo novšie), má prednosť.
  const patch = {};
  for (const [name, v] of Object.entries(local)) if (raw(name) == null) patch[name] = v;
  if (Object.keys(tips).length) patch.tips = { ...tips, ...tipsNow() };
  await setUi(patch);
  // Staré kľúče nemažeme: ak by backend ešte nebol aktualizovaný, ostane aspoň lokálna kópia.
}
