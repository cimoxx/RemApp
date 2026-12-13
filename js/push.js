// Push notifikácie na tomto zariadení: povolenie, FCM token, registrácia na serveri, odznak.
// Firebase SDK sa načíta až pri zapnutí upozornení (nebrzdí štart appky).
// Service worker je jeden (sw.js); Firebase dostane jeho registráciu, vlastný SW nevytvára.
import { FIREBASE_CONFIG, FIREBASE_VAPID_KEY } from './config.js';
import { call } from './api.js';
import { getToken as sessionToken } from './auth.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';
const LS_KEY = 'remapp_push_v1'; // { token, email, at }
const REFRESH_MS = 24 * 3600 * 1000;

export const NOTIFY_DEFAULTS = { add: true, done: true, share: true, muted: [], quiet: true, quietFrom: '22:00', quietTo: '07:00' };

export const isConfigured = () => !!(FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey && FIREBASE_VAPID_KEY);
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const permission = () => ('Notification' in window ? Notification.permission : 'denied');

/** 'unconfigured' | 'needs-install' | 'unsupported' | 'denied' | 'ok' */
export function support() {
  if (!isConfigured()) return 'unconfigured';
  if (isIOS() && !isStandalone()) return 'needs-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ok';
}

function local() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || 'null');
  } catch (_) {
    return null;
  }
}

export const isEnabledHere = email => {
  const l = local();
  return !!(l && l.token && l.email === email && permission() === 'granted');
};

function platform() {
  const ua = navigator.userAgent;
  const os = isIOS() ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'iné';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return `${os}${br ? ' · ' + br : ''}${isStandalone() ? ' · appka' : ''}`;
}

let messagingPromise = null;
function messaging() {
  if (!messagingPromise) {
    messagingPromise = Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-messaging.js')])
      .then(([app, m]) => ({ m, inst: m.getMessaging(app.initializeApp(FIREBASE_CONFIG)) }))
      .catch(err => {
        messagingPromise = null;
        throw new Error('Nepodarilo sa načítať Firebase (' + (err.message || err) + '). Skontroluj pripojenie alebo blokovanie reklám.');
      });
  }
  return messagingPromise;
}

async function fcmToken() {
  const { m, inst } = await messaging();
  const reg = await navigator.serviceWorker.ready;
  const token = await m.getToken(inst, { vapidKey: FIREBASE_VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) throw new Error('Firebase nevrátil token zariadenia.');
  return token;
}

async function register(email) {
  const token = await fcmToken();
  await call('registerDevice', { fcmToken: token, platform: platform() }, sessionToken());
  localStorage.setItem(LS_KEY, JSON.stringify({ token, email, at: Date.now() }));
}

/** Zapne upozornenia. Musí sa volať priamo z ťuknutia (iOS inak povolenie nezobrazí). */
export async function enable(email) {
  const s = support();
  if (s === 'needs-install') throw new Error('Na iPhone najprv pridaj appku na plochu a otvor ju odtiaľ.');
  if (s === 'unsupported') throw new Error('Tento prehliadač push upozornenia nepodporuje.');
  if (s === 'unconfigured') throw new Error('Upozornenia ešte nie sú nastavené (README, krok 7).');
  const p = await Notification.requestPermission();
  if (p !== 'granted') {
    throw new Error(p === 'denied'
      ? 'Upozornenia sú pre túto appku zablokované. Povoľ ich v nastaveniach stránky alebo telefónu.'
      : 'Povolenie na upozornenia nebolo udelené.');
  }
  await register(email);
}

/** Vypne upozornenia na tomto zariadení (aj pri odhlásení). */
export async function disable() {
  const l = local();
  localStorage.removeItem(LS_KEY);
  if (!l) return;
  const token = sessionToken();
  if (token) await call('unregisterDevice', { fcmToken: l.token }, token).catch(() => {});
  if (isConfigured()) {
    try {
      const { m, inst } = await messaging();
      await m.deleteToken(inst);
    } catch (_) { /* token už neexistuje */ }
  }
}

/** Pri štarte: obnoví registráciu (token sa môže zmeniť) a zistí zrušené povolenie. */
export async function refresh(email) {
  const l = local();
  if (!l) return;
  if (l.email !== email || !isConfigured()) {
    localStorage.removeItem(LS_KEY);
    return;
  }
  if (permission() !== 'granted') {
    await disable();
    return;
  }
  if (Date.now() - (l.at || 0) < REFRESH_MS) return;
  try {
    await register(email);
  } catch (err) {
    console.warn('Obnovenie upozornení zlyhalo', err);
  }
}

export const sendTest = () => call('testNotification', {}, sessionToken());

/** Pri otvorení zoznamu zmaže jeho notifikácie z lišty a prepočíta odznak na ikone. */
export async function clearForList(listId) {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || !reg.getNotifications) return;
    (await reg.getNotifications({ tag: 'list-' + listId })).forEach(n => n.close());
    const rest = await reg.getNotifications();
    const n = rest.reduce((sum, x) => sum + (x.data && x.data.type === 'add' ? Number(x.data.count) || 1 : x.data && x.data.type === 'test' ? 0 : 1), 0);
    if (navigator.setAppBadge) await (n ? navigator.setAppBadge(n) : navigator.clearAppBadge());
  } catch (_) { /* notifikácie alebo odznaky nie sú podporované */ }
}
