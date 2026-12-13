// Skryté zoznamy: nezobrazujú sa v prehľade, otvoria sa podržaním loga RemApp a PIN-om / odtlačkom prsta.
// Je to ochrana pred pohľadom cez plece (napr. zoznam darčekov), nie šifrovanie: dáta ostávajú v zariadení
// a partner súkromný zoznam nedostane nikdy (to rieši server). Skryté zoznamy aj PIN sa synchronizujú
// cez Prefs (ostatné zariadenia toho istého účtu); kópia v localStorage funguje aj so starším backendom.
import * as store from './store.js';
import { openSheet, toast, confirmDialog, icon } from './ui.js';
import { normalize, haptic } from './util.js';

const LS_IDS = 'remapp_hidden_lists';
const LS_PIN = 'remapp_hide_pin';
const LS_BIO = 'remapp_hide_bio';
const LS_BLOCK = 'remapp_hide_block';
const RELOCK_AFTER_MS = 5000; // appka na pozadí dlhšie než 5 s => znova zamknúť
const MAX_TRIES = 5;
const BLOCK_MS = 30000;

let unlocked = false;
let freshLoginAt = 0;
let hiddenSince = 0;
let tries = 0;
let deps = { onLock: () => {}, logout: null };
const listeners = new Set();

const lsGet = (k, fb = null) => {
  try {
    const v = localStorage.getItem(k);
    return v == null ? fb : JSON.parse(v);
  } catch (_) {
    return fb;
  }
};
const lsSet = (k, v) => {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch (_) { /* súkromné okno */ }
};

/* ------------------------------------------------------------ STAV */

export function hiddenIds() {
  const p = store.getPref('hiddenLists', null);
  return new Set(Array.isArray(p) ? p : lsGet(LS_IDS, []));
}
export const isHidden = id => hiddenIds().has(id);
export const isUnlocked = () => unlocked;
const getPin = () => store.getPref('hidePin', null) || lsGet(LS_PIN, null);
export const hasPin = () => !!(getPin() && getPin().hash);

function emit() {
  listeners.forEach(fn => fn());
}
export function onHiddenChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function setHidden(id, on) {
  const ids = hiddenIds();
  if (on) ids.add(id);
  else ids.delete(id);
  const arr = [...ids].filter(x => store.getList(x));
  lsSet(LS_IDS, arr);
  await store.setPref('hiddenLists', arr);
  emit();
}

/**
 * Skryté zoznamy a PIN nastavené kedysi so starším backendom sú iba v tomto zariadení
 * (localStorage). Ak server o nich nič nevie, doplní ich tam – aby platili aj na ďalších zariadeniach.
 */
export async function healFromLocal() {
  const ids = lsGet(LS_IDS, null);
  if (store.getPref('hiddenLists', null) == null && Array.isArray(ids) && ids.length) {
    await store.setPref('hiddenLists', ids.filter(x => store.getList(x)));
  }
  const pin = lsGet(LS_PIN, null);
  if (!store.getPref('hidePin', null) && pin && pin.hash) await store.setPref('hidePin', pin);
}

export function lock() {
  if (!unlocked) return;
  unlocked = false;
  emit();
  deps.onLock();
}

/** Zoznamy viditeľné v prehľade. */
export const visibleLists = () => store.sortedLists().filter(l => unlocked || !isHidden(l.id));

/**
 * História bez položiek zo skrytých zoznamov (kým sú zamknuté), aby sa darčeky neukázali
 * v návrhoch a rýchlych čipoch iných zoznamov. Položky, ktoré sú aj vo viditeľnom zozname, ostanú.
 */
export function filterHistory(merged) {
  const ids = hiddenIds();
  if (unlocked || !ids.size) return merged;
  const secret = new Set();
  const visible = new Set();
  for (const it of store.state.items.values()) {
    const k = normalize(it.name);
    if (ids.has(it.listId)) secret.add(k);
    else if (!it.deleted) visible.add(k);
  }
  if (!secret.size) return merged;
  const out = new Map();
  for (const [k, v] of merged) if (!secret.has(k) || visible.has(k)) out.set(k, v);
  return out;
}

/* ------------------------------------------------------------ PIN */

async function sha(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function savePin(pin) {
  const salt = b64(rand(12));
  const rec = { salt, hash: await sha(`remapp-pin|${salt}|${pin}`) };
  lsSet(LS_PIN, rec);
  await store.setPref('hidePin', rec);
}

async function checkPin(pin) {
  const rec = getPin();
  return !!rec && (await sha(`remapp-pin|${rec.salt}|${pin}`)) === rec.hash;
}

/* ------------------------------------------------------------ ODTLAČOK PRSTA (WebAuthn) */

export async function bioSupported() {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch (_) {
    return false;
  }
}
export const bioEnabled = () => !!lsGet(LS_BIO, null);

export async function enableBio() {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: rand(32),
      rp: { name: 'Zoznamy' },
      user: { id: rand(16), name: store.state.me || 'remapp', displayName: 'Zoznamy – skryté zoznamy' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      attestation: 'none',
      timeout: 60000
    }
  });
  lsSet(LS_BIO, b64(new Uint8Array(cred.rawId)));
  emit();
}

export function disableBio() {
  lsSet(LS_BIO, null);
  emit();
}

async function verifyBio() {
  const id = lsGet(LS_BIO, null);
  if (!id) return false;
  try {
    await navigator.credentials.get({
      publicKey: {
        challenge: rand(32),
        allowCredentials: [{ type: 'public-key', id: unb64(id) }],
        userVerification: 'required',
        timeout: 60000
      }
    });
    return true;
  } catch (_) {
    return false;
  }
}

/* ------------------------------------------------------------ OKNÁ */

const pinInput = (name, label) => `
  <label class="field">
    <span class="field-label">${label}</span>
    <input class="input pin-input" name="${name}" type="password" inputmode="numeric" pattern="[0-9]*"
      autocomplete="off" minlength="4" maxlength="8" placeholder="••••" required>
  </label>`;

/** Nastavenie (alebo zmena) PIN-u. Vráti true, ak bol PIN uložený. */
export function setupPin({ title = 'PIN pre skryté zoznamy' } = {}) {
  return new Promise(resolve => {
    let done = false;
    const s = openSheet({
      title,
      onClose: () => !done && resolve(false),
      content: `
        <form class="form" data-form>
          <p class="card-help">Skryté zoznamy sa nezobrazia v prehľade. Otvoríš ich <b>podržaním loga appky</b> a týmto PIN-om. PIN má 4 až 8 číslic.</p>
          ${pinInput('pin', 'Nový PIN')}
          ${pinInput('pin2', 'Zopakuj PIN')}
          <p class="form-error" data-err hidden></p>
          <button type="submit" class="btn btn-primary btn-block">Uložiť PIN</button>
        </form>`
    });
    const form = s.root.querySelector('[data-form]');
    const err = s.root.querySelector('[data-err]');
    form.pin.focus();
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const a = form.pin.value.trim();
      const b = form.pin2.value.trim();
      const msg = !/^\d{4,8}$/.test(a) ? 'PIN musí mať 4 až 8 číslic.' : a !== b ? 'PIN-y sa nezhodujú.' : '';
      if (msg) {
        err.textContent = msg;
        err.hidden = false;
        haptic([30, 40, 30]);
        return;
      }
      await savePin(a);
      unlocked = true;
      done = true;
      await s.close();
      emit();
      resolve(true);
      if (!bioEnabled() && (await bioSupported())) offerBio();
    });
  });
}

async function offerBio() {
  const ok = await confirmDialog({
    title: 'Odomykať odtlačkom prsta?',
    text: 'Skryté zoznamy potom otvoríš odtlačkom prsta alebo odomknutím telefónu. PIN funguje vždy.',
    confirmLabel: 'Zapnúť'
  });
  if (!ok) return;
  try {
    await enableBio();
    toast('Odtlačok prsta je zapnutý.', { type: 'success' });
  } catch (_) {
    toast('Odtlačok sa nepodarilo zapnúť. Ostáva PIN.', { type: 'error' });
  }
}

/** Odomknutie skrytých zoznamov. Vráti true po správnom PIN-e / odtlačku. */
export function requestUnlock() {
  if (unlocked) return Promise.resolve(true);
  if (!hasPin()) return Promise.resolve(false);
  return new Promise(resolve => {
    let done = false;
    const bio = bioEnabled();
    const s = openSheet({
      title: 'Skryté zoznamy',
      onClose: () => !done && resolve(false),
      content: `
        <form class="form" data-form>
          ${pinInput('pin', 'PIN')}
          <p class="form-error" data-err hidden></p>
          <button type="submit" class="btn btn-primary btn-block">${icon('lock')}<span>Odomknúť</span></button>
          ${bio ? `<button type="button" class="btn btn-ghost btn-block" data-act="bio">${icon('finger')}<span>Odtlačok prsta</span></button>` : ''}
          <button type="button" class="link-btn pin-forgot" data-act="forgot">Zabudol som PIN</button>
        </form>`
    });
    const form = s.root.querySelector('[data-form]');
    const err = s.root.querySelector('[data-err]');
    const showErr = t => {
      err.textContent = t;
      err.hidden = false;
    };
    const success = async () => {
      done = true;
      unlocked = true;
      tries = 0;
      haptic(15);
      await s.close();
      emit();
      resolve(true);
    };
    const tryBio = async () => {
      if (await verifyBio()) success();
    };
    if (bio) tryBio();
    else form.pin.focus();
    s.root.querySelector('[data-act=bio]')?.addEventListener('click', tryBio);

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const until = Number(lsGet(LS_BLOCK, 0));
      if (until > Date.now()) return showErr(`Priveľa pokusov. Skús znova o ${Math.ceil((until - Date.now()) / 1000)} s.`);
      if (await checkPin(form.pin.value.trim())) return success();
      tries++;
      form.pin.value = '';
      haptic([30, 40, 30]);
      if (tries >= MAX_TRIES) {
        tries = 0;
        lsSet(LS_BLOCK, Date.now() + BLOCK_MS);
        showErr('Priveľa pokusov. Skús znova o 30 s.');
      } else showErr('Nesprávny PIN.');
    });

    s.root.querySelector('[data-act=forgot]').addEventListener('click', async () => {
      if (Date.now() - freshLoginAt < 10 * 60 * 1000) {
        done = true;
        await s.close();
        resolve(await setupPin({ title: 'Nový PIN' }));
        return;
      }
      const ok = await confirmDialog({
        title: 'Zabudnutý PIN',
        text: 'Odhlás sa a prihlás sa znova cez Google. Do 10 minút po prihlásení si potom pri „Zabudol som PIN“ nastavíš nový. Skryté zoznamy ostanú skryté.',
        confirmLabel: 'Odhlásiť sa'
      });
      if (ok && deps.logout) {
        done = true;
        resolve(false);
        await s.close();
        deps.logout();
      }
    });
  });
}

/* ------------------------------------------------------------ TAJNÝ VSTUP */

/** Podržanie prvku (logo RemApp) otvorí / zamkne skryté zoznamy. */
export function bindSecretEntry(node) {
  let t = null;
  const cancel = () => {
    clearTimeout(t);
    t = null;
  };
  node.addEventListener('pointerdown', () => {
    cancel();
    t = setTimeout(async () => {
      t = null;
      haptic(20);
      if (unlocked) {
        lock();
        toast('Skryté zoznamy sú zamknuté.');
      } else if (!hasPin()) {
        toast('Zoznam skryješ v jeho nastaveniach (⋮ → Skryť zoznam).');
      } else {
        requestUnlock();
      }
    }, 700);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => node.addEventListener(ev, cancel));
  node.addEventListener('contextmenu', e => e.preventDefault());
}

/* ------------------------------------------------------------ INIT */

export function initHidden({ onLock, logout } = {}) {
  deps = { onLock: onLock || (() => {}), logout };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenSince = Date.now();
    else if (hiddenSince && Date.now() - hiddenSince > RELOCK_AFTER_MS) lock();
  });
}

export function markFreshLogin() {
  freshLoginAt = Date.now();
}

/** Po odhlásení: zabudnúť odomknutie (dáta sa mažú inde). */
export function resetHidden() {
  unlocked = false;
  tries = 0;
  [LS_IDS, LS_PIN, LS_BIO].forEach(k => lsSet(k, null));
}
