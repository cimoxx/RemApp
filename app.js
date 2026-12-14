// RemApp – vstupný bod: prihlásenie, router, synchronizácia, service worker.
import './js/version.js';
import './js/notify-text.js';
import { isConfigured } from './js/config.js';
import * as db from './js/db.js';
import * as store from './js/store.js';
import * as sync from './js/sync.js';
import * as auth from './js/auth.js';
import * as push from './js/push.js';
import * as uiPrefs from './js/ui-prefs.js';
import { initTheme } from './js/theme.js';
import { startListId } from './js/start-screen.js';
import { closeAllSheets, icon, toast } from './js/ui.js';
import { mountHome } from './js/views/home.js';
import { mountList } from './js/views/list.js';
import { mountSettings } from './js/views/settings.js';
import { initPullToRefresh } from './js/pull-refresh.js';
import { openShareSheet } from './js/views/share.js';
import { openListForm } from './js/views/list-form.js';

// Zdieľanie z inej aplikácie (manifest share_target): ?title=&text=&url= si odložíme
// do prihlásenia a z adresy ich hneď odstránime.
(function captureShare() {
  const q = new URLSearchParams(location.search);
  if (!q.has('text') && !q.has('title') && !q.has('url')) return;
  try {
    sessionStorage.setItem('remapp_share', JSON.stringify({ title: q.get('title') || '', text: q.get('text') || '', url: q.get('url') || '' }));
  } catch (_) { /* nevadí */ }
  history.replaceState(null, '', location.pathname + (location.hash || ''));
})();
import { initWakeLock, setOnList } from './js/wake.js';
import * as hidden from './js/hidden.js';

const html = document.documentElement;
const viewEl = document.getElementById('view');
const authStatus = document.getElementById('auth-status');

let current = null;
let currentRoute = '';
let session = null;
const navStack = [];

/* ------------------------------------------------------------ SYNC PILL */

const PILL = {
  idle: ['…', 'Čakám na synchronizáciu'],
  ok: ['', 'Synchronizované'],
  syncing: ['Sync', 'Synchronizujem'],
  pending: ['Čaká', 'Neodoslané zmeny'],
  offline: ['Offline', 'Si offline – zmeny sa odošlú po pripojení'],
  error: ['Chyba', 'Chyba synchronizácie']
};

const syncPill = document.createElement('button');
syncPill.type = 'button';
syncPill.className = 'sync-pill';
syncPill.innerHTML = `<span class="dot" aria-hidden="true"></span><span class="sync-text"></span>${icon('cloud-check', 'sync-ok')}`;
syncPill.addEventListener('click', () => {
  const s = sync.getStatus();
  if (s.message) toast(s.message, { type: s.state === 'error' ? 'error' : 'info' });
  sync.syncNow();
});

let lastState = '';
sync.onStatus(s => {
  const [short, long] = PILL[s.state] || PILL.idle;
  syncPill.dataset.state = s.state;
  syncPill.querySelector('.sync-text').textContent = s.state === 'pending' && s.pending ? `${short} ${s.pending}` : short;
  syncPill.setAttribute('aria-label', `${long}${s.message ? ': ' + s.message : ''}`);
  syncPill.title = s.message || long;
  if (s.state === 'error' && lastState !== 'error' && s.message) toast(s.message, { type: 'error' });
  lastState = s.state;
  if (currentRoute === 'home' && current) current.update();
});

const isLoading = () => {
  const s = sync.getStatus();
  return !s.lastOkAt && s.state !== 'error' && s.state !== 'offline';
};

/* ------------------------------------------------------------ ROUTER */

function navigate(hash, { replace = false } = {}) {
  if (replace) {
    navStack[navStack.length - 1] = hash;
    location.replace(hash);
  } else {
    location.hash = hash;
  }
}

function back() {
  if (navStack.length > 1) history.back();
  else navigate('#/', { replace: true });
}

function onHashChange() {
  const h = location.hash || '#/';
  if (navStack.length > 1 && navStack[navStack.length - 2] === h) navStack.pop();
  else if (navStack[navStack.length - 1] !== h) navStack.push(h);
  route();
}

let lastListId = '';

function route() {
  if (!session) return;
  closeAllSheets();
  const hash = location.hash || '#/';
  // Skratky na ikone appky (manifest shortcuts): #/last, #/last/voice, #/new
  const sc = hash.match(/^#\/(last|new)(\/voice)?$/);
  if (sc) {
    let to = '#/';
    if (sc[1] === 'last') {
      const visible = store.sortedLists().filter(l => !hidden.isHidden(l.id));
      let id = '';
      try { id = localStorage.getItem('remapp_last_list') || ''; } catch (_) { /* nevadí */ }
      const target = visible.find(l => l.id === id) || visible[0];
      if (target) {
        to = `#/list/${target.id}`;
        if (sc[2]) sessionStorage.setItem('remapp_autovoice', '1');
      }
    }
    history.replaceState(null, '', to);
    navStack[navStack.length - 1] = to;
    route();
    if (sc[1] === 'new') openListForm({ onCreated: l => navigate(`#/list/${l.id}`) });
    return;
  }
  // Android: potiahnutie položky od ľavého okraja chytí systémové „Späť“. Ak appka práve
  // opustila zoznam tesne po dotyku pri okraji, ponúkni návrat.
  const leftByEdge = currentRoute === 'list' && lastListId && hash !== `#/list/${lastListId}` &&
    Date.now() - (window.__remappEdgeAt || 0) < 900;
  const edgeListId = lastListId;
  current && current.destroy();
  viewEl.innerHTML = '';
  const ctx = { navigate, back, prevHash: () => navStack[navStack.length - 2] || '', syncPill, isLoading, session, logout };
  const m = hash.match(/^#\/list\/([A-Za-z0-9-]+)$/);
  if (m && store.getList(m[1]) && hidden.isHidden(m[1]) && !hidden.isUnlocked()) {
    // Skrytý zoznam (napr. z notifikácie): najprv odomknúť, inak prehľad.
    history.replaceState(null, '', '#/');
    currentRoute = 'home';
    current = mountHome(viewEl, ctx);
    hidden.requestUnlock().then(ok => ok && navigate(hash));
  } else if (m && store.getList(m[1])) {
    currentRoute = 'list';
    lastListId = m[1];
    try { localStorage.setItem('remapp_last_list', m[1]); } catch (_) { /* nevadí */ }
    current = mountList(viewEl, ctx, m[1]);
    push.clearForList(m[1]);
  } else if (/^#\/settings(\/[a-z]+)?$/.test(hash)) {
    currentRoute = 'settings';
    current = mountSettings(viewEl, ctx, hash.split('/')[2] || '');
  } else {
    if (m) toast('Tento zoznam sa nenašiel.', { type: 'error' });
    if (hash !== '#/') history.replaceState(null, '', '#/');
    currentRoute = 'home';
    current = mountHome(viewEl, ctx);
  }
  setOnList(currentRoute === 'list');
  viewEl.focus({ preventScroll: true });
  if (leftByEdge) {
    window.__remappEdgeAt = 0;
    toast('Gesto od okraja telefón vzal ako „Späť“. Položku potiahni od stredu.', {
      action: { label: 'Vrátiť sa', fn: () => navigate(`#/list/${edgeListId}`) },
      duration: 6000
    });
  }
}

store.subscribe(() => current && current.update());
window.addEventListener('hashchange', onHashChange);

/* ------------------------------------------------------------ AUTH */

function setAuthStatus(text, tone = 'info') {
  authStatus.textContent = text || '';
  authStatus.dataset.tone = tone;
}

function showAuth(message) {
  session = null;
  sync.stop();
  closeAllSheets();
  html.classList.add('locked');
  setAuthStatus(message || '', message ? 'warn' : 'info');
  if (!isConfigured()) {
    setAuthStatus('Aplikácia ešte nie je nastavená: doplň API_URL a GOOGLE_CLIENT_ID v súbore js/config.js (README, krok 5).', 'error');
    return;
  }
  auth.showSignIn(document.getElementById('auth-google-btn'), {
    onLogin: s => {
      hidden.markFreshLogin();
      startApp(s);
    },
    onStatus: setAuthStatus
  });
}

async function startApp(s) {
  // Na zariadení boli dáta iného účtu => zmazať, nech sa nemiešajú.
  const owner = await db.getMeta('owner');
  if (owner && owner !== s.email) await db.clearAll();
  await db.setMeta('owner', s.email);

  session = s;
  store.state.me = s.email;
  await store.load();
  html.classList.remove('locked');
  if (!navStack.length) {
    const h = location.hash || '#/';
    // Úvodná obrazovka: iba pri obyčajnom otvorení appky (nie zo skratky, notifikácie či zdieľania).
    const startId = h === '#/' && !sessionStorage.getItem('remapp_share') ? startListId() : '';
    if (startId) {
      // Pod zoznam vložíme prehľad, aby „Späť“ viedlo naň a nie von z appky.
      history.replaceState(null, '', '#/');
      history.pushState(null, '', `#/list/${startId}`);
      navStack.push('#/', `#/list/${startId}`);
    } else navStack.push(h);
  }
  route();
  sync.start({ onAuthError: err => showAuth(err.message) });
  // Staré nastavenia uložené iba v zariadení presunúť k účtu – až keď už vieme, čo je na serveri.
  const pushReady = push.refresh(s.email).catch(() => {});
  let migrated = false;
  const offMigrate = sync.onStatus(st => {
    if (migrated || (st.state !== 'ok' && st.state !== 'pending') || !st.lastOkAt) return;
    migrated = true;
    queueMicrotask(() => offMigrate());
    uiPrefs.migrateLegacy().catch(() => {});
    hidden.healFromLocal().catch(() => {});
    // Upozornenia už bežia tu (napr. zapnuté pred v1.14) => zapamätať k účtu.
    pushReady.then(() => {
      if (push.isEnabledHere(s.email) && !uiPrefs.getUi('pushWanted', false)) uiPrefs.setUi({ pushWanted: true });
    });
  });
  let shared = null;
  try {
    shared = JSON.parse(sessionStorage.getItem('remapp_share') || 'null');
    sessionStorage.removeItem('remapp_share');
  } catch (_) { /* nevadí */ }
  if (shared) setTimeout(() => openShareSheet(shared, { onDone: id => navigate(`#/list/${id}`) }), 300);
}

async function logout() {
  sync.stop();
  await push.disable().catch(() => {});
  await auth.signOut();
  await db.clearAll();
  store.reset();
  hidden.resetHidden();
  current && current.destroy();
  current = null;
  viewEl.innerHTML = '';
  history.replaceState(null, '', '#/');
  navStack.length = 0;
  showAuth('Odhlásenie prebehlo. Údaje z tohto zariadenia sú vymazané.');
}

/* ------------------------------------------------------------ PUSH NOTIFIKÁCIE */

function currentListId() {
  const m = (location.hash || '').match(/^#\/list\/([A-Za-z0-9-]+)$/);
  return m ? m[1] : '';
}

function onWorkerMessage(e) {
  const msg = e.data || {};
  if (!session) return;
  if (msg.type === 'remapp-open') {
    // Ťuknutie na notifikáciu, keď je appka už otvorená.
    if (msg.listId && msg.listId !== currentListId()) navigate(`#/list/${msg.listId}`);
    sync.syncNow();
  } else if (msg.type === 'remapp-push' && msg.data) {
    // Appka je otvorená: namiesto systémovej notifikácie toast + okamžitá synchronizácia.
    sync.syncNow();
    const d = msg.data;
    if (d.type === 'test') return;
    if (d.listId && hidden.isHidden(d.listId) && !hidden.isUnlocked()) return; // skrytý zoznam: bez toastu
    const here = d.listId && d.listId === currentListId();
    const { body } = self.RemNotify.build(d);
    toast(here ? body : `${d.listName}: ${body}`, here || !d.listId ? {} : {
      action: { label: 'Otvoriť', fn: () => navigate(`#/list/${d.listId}`) },
      duration: 6000
    });
    if (here) push.clearForList(d.listId);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session && currentRoute === 'list') push.clearForList(currentListId());
});

/* ------------------------------------------------------------ SERVICE WORKER */

let swReg = null;
let updateRequested = false;
const applyUpdate = worker => {
  updateRequested = true;
  worker.postMessage('SKIP_WAITING');
};

/** Potiahnutie nadol: synchronizácia + kontrola novej verzie appky (ak je, rovno sa načíta). */
async function refreshAll() {
  const checkUpdate = swReg ? swReg.update().catch(() => {}) : Promise.resolve();
  if (session) await sync.syncNow();
  await checkUpdate;
  const waiting = swReg && swReg.waiting;
  if (waiting && navigator.serviceWorker.controller) {
    toast('Načítavam novú verziu…');
    applyUpdate(waiting);
    return;
  }
  const s = sync.getStatus();
  if (!session) return;
  if (s.state === 'offline') toast('Si offline. Zmeny sa odošlú po pripojení.');
  else if (s.state === 'error') toast(s.message || 'Synchronizácia zlyhala.', { type: 'error' });
  else return 'ok'; // úspech ukáže fajka v krúžku obnovenia, bez toastu
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', onWorkerMessage);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updateRequested || reloading) return;
    reloading = true;
    location.reload();
  });
  const banner = document.getElementById('update-banner');
  const offer = worker => {
    banner.hidden = false;
    banner.querySelector('button').onclick = () => applyUpdate(worker);
  };
  navigator.serviceWorker.register('./sw.js').then(reg => {
    swReg = reg;
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(err => console.warn('Service worker sa nepodarilo zaregistrovať', err));
}

/* ------------------------------------------------------------ BOOT */

async function boot() {
  window.__remappBooted = true; // poistka v js/boot-guard.js: moduly sa načítali
  registerServiceWorker();
  initTheme();
  initWakeLock();
  hidden.initHidden({
    logout,
    // Po zamknutí: z otvoreného skrytého zoznamu späť na prehľad.
    onLock: () => {
      const id = currentListId();
      if (id && hidden.isHidden(id)) {
        history.replaceState(null, '', '#/');
        navStack.length = 0;
        navStack.push('#/');
        route();
      } else if (current) current.update();
    }
  });
  hidden.onHiddenChange(() => current && current.update());
  initPullToRefresh(viewEl, refreshAll);
  document.getElementById('app-version').textContent = `v${self.APP_VERSION}`;
  try {
    await db.open();
  } catch (err) {
    html.classList.add('locked');
    setAuthStatus(`Úložisko prehliadača nie je dostupné (${err.message}). Skús zavrieť ostatné karty alebo vypnúť súkromný režim.`, 'error');
    return;
  }
  const s = isConfigured() ? auth.getSession() : null;
  if (s) await startApp(s);
  else showAuth();
}

boot();
