// Vzhľad: farba (skin) a režim (Automaticky / Svetlý / Tmavý). Ukladá sa k účtu ako ui.skin a ui.mode,
// takže sa dotiahne na každé zariadenie. Kópia v localStorage slúži iba na rýchly štart (theme-boot.js).
import { getUi, setUi } from './ui-prefs.js';
import { subscribe } from './store.js';

export const SKINS = {
  azure: 'Azúrová',
  green: 'Zelená',
  indigo: 'Indigo',
  violet: 'Fialová',
  pink: 'Ružová',
  orange: 'Oranžová'
};
export const MODES = {
  auto: ['Automaticky', 'Podľa nastavenia telefónu'],
  light: ['Svetlý', 'Vždy svetlé pozadie'],
  dark: ['Tmavý', 'Vždy tmavé pozadie']
};
// Náhľad farieb v nastaveniach: [svetlý, tmavý] – rovnaké ako --accent v styles.css
export const SWATCH = {
  azure: ['#14aadc', '#38cdf5'],
  green: ['#10b981', '#34d399'],
  indigo: ['#4f46e5', '#818cf8'],
  violet: ['#9333ea', '#c084fc'],
  pink: ['#d0246f', '#f472b6'],
  orange: ['#f97316', '#fb923c']
};
const BG = { light: '#f8fafc', dark: '#0b0f1a' };

export const getSkin = () => (getUi('skin', 'azure') in SKINS ? getUi('skin', 'azure') : 'azure');
export const getMode = () => (getUi('mode', 'auto') in MODES ? getUi('mode', 'auto') : 'auto');

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
const resolved = mode => (mode === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : mode);
const listeners = new Set();

export function applyTheme() {
  const skin = getSkin();
  const mode = getMode();
  const root = document.documentElement;
  const r = resolved(mode);
  const changed = root.dataset.skin !== skin || root.dataset.mode !== r;
  root.dataset.skin = skin;
  root.dataset.mode = r;
  // farba stavového riadku telefónu podľa pozadia (aj keď je režim vynútený, nie podľa systému)
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', BG[r]));
  try { localStorage.setItem('remapp_theme', JSON.stringify({ skin, mode })); } catch (_) { /* nevadí */ }
  if (changed) listeners.forEach(fn => fn());
}

export function setSkin(skin) {
  setUi({ skin: skin in SKINS ? skin : 'azure' });
  applyTheme();
}
export function setMode(mode) {
  setUi({ mode: mode in MODES ? mode : 'auto' });
  applyTheme();
}
export const isDark = () => document.documentElement.dataset.mode === 'dark';
export function onThemeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function initTheme() {
  applyTheme();
  subscribe(applyTheme); // nastavenie prišlo zo servera (iné zariadenie)
  if (mq && mq.addEventListener) mq.addEventListener('change', applyTheme);
}

/** Logo appky ako SVG v aktuálnej farbe (ikona na ploche je obrázok a ostáva azúrová). */
export const logoSvg = () => `<svg viewBox="0 0 512 512" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="30" stroke-linecap="round" stroke-linejoin="round">
  <path d="M128 165l22 20 36-40M232 165h160M128 256l22 20 36-40M232 256h118M232 347h160"/>
  <circle cx="157" cy="347" r="17" fill="currentColor" stroke="none"/></svg>`;
