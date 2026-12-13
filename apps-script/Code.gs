/**
 * RemApp – backend (Google Apps Script web app nad Google Sheets).
 *
 * Nasadenie: Deploy → New deployment → Web app, Execute as: Me, Who has access: Anyone.
 * „Anyone“ je v poriadku, lebo KAŽDÁ akcia okrem prihlásenia vyžaduje platný session token
 * a email na allowliste. Bez tokenu endpoint nevráti žiadne dáta.
 *
 * Script Properties (Project Settings → Script Properties):
 *   CLIENT_ID       – OAuth Client ID (…apps.googleusercontent.com)
 *   ALLOWED_EMAILS  – povolené účty, oddelené čiarkou: ja@gmail.com, partner@gmail.com
 *   SPREADSHEET_ID  – voliteľné; ak je script viazaný na Sheet, netreba
 *   ADMIN_EMAIL     – voliteľné; kto spravuje zálohy (predvolene prvý email v ALLOWED_EMAILS)
 *   FCM_SERVICE_ACCOUNT – voliteľné; celý JSON kľúč service accountu z Firebase
 *                     (Project settings → Service accounts → Generate new private key).
 *                     Bez neho appka funguje, len neposiela push notifikácie.
 *
 * Prihlásenie: klient pošle Google ID token (JWT z Google Identity Services). Server ho overí
 * cez tokeninfo (podpis + exp), skontroluje aud == CLIENT_ID, iss, email_verified a allowlist
 * a vydá vlastný session token (platí SESSION_DAYS). V Script Properties je uložený iba jeho
 * SHA-256 hash. Allowlist sa kontroluje pri KAŽDOM requeste, takže odobratý email stratí
 * prístup okamžite. UrlFetch (tokeninfo) sa volá iba pri prihlásení.
 */

const BACKEND_VERSION = '1.8.1';
// Zvýš pri pridaní stĺpca do SCHEMA: ensureSchema_() potom raz doplní hlavičky v existujúcich hárkoch.
const SCHEMA_VERSION = '4';
const SESSION_DAYS = 30;
const TOMBSTONE_DAYS = 30;
const MAX_CHANGES = 500;
const LOCK_WAIT_MS = 20000;
const CLOCK_SKEW_MS = 60 * 1000;

const SCHEMA = {
  // kind: '' = nákupný zoznam; iné (bez oddelení a histórie): 'other', 'gifts', 'trips', 'movies', 'packing'
  // extra = JSON nastavení zoznamu (balenie: tripType = typ dovolenky, people = kto ide)
  Lists: ['id', 'name', 'owner', 'shared', 'createdAt', 'updatedAt', 'updatedBy', 'deleted', 'sharedChangedAt', 'serverAt', 'kind', 'extra'],
  // createdBy = kto položku pridal; extra = JSON s poľami podľa typu zoznamu (pre koho, cena, dátum, hodnotenie)
  Items: ['id', 'listId', 'name', 'qty', 'note', 'category', 'checked', 'checkedAt', 'order', 'createdAt', 'updatedAt', 'updatedBy', 'deleted', 'serverAt', 'createdBy', 'extra'],
  History: ['key', 'owner', 'displayName', 'category', 'lastQty', 'lastNote', 'count', 'lastUsedAt', 'updatedAt', 'deleted', 'serverAt'],
  Prefs: ['owner', 'key', 'value', 'updatedAt', 'serverAt'],
  // Zariadenia s povolenými notifikáciami (FCM tokeny). Klientom sa nikdy neposielajú.
  Devices: ['token', 'owner', 'platform', 'enabled', 'createdAt', 'lastSeenAt', 'serverAt'],
  // Fronta udalostí na notifikácie: to = príjemca, actor = autor zmeny, type = add/done/share.
  Queue: ['to', 'actor', 'type', 'listId', 'itemId', 'at']
};
const KEY_OF = {
  Lists: r => r.id,
  Items: r => r.id,
  History: r => r.owner + '|' + r.key,
  Prefs: r => r.owner + '|' + r.key,
  Devices: r => r.token
};
const BOOL_COLS = { shared: 1, deleted: 1, checked: 1, enabled: 1 };
const NUM_COLS = { createdAt: 1, updatedAt: 1, sharedChangedAt: 1, serverAt: 1, checkedAt: 1, order: 1, count: 1, lastUsedAt: 1, lastSeenAt: 1 };
const CATEGORIES = ['ovocie', 'pecivo', 'mliecne', 'maso', 'mrazene', 'trvanlive', 'napoje', 'drogeria', 'domacnost', 'ine'];
// listGroups = vlastné skupiny zoznamov, archived = archivované zoznamy (každý má svoje)
// Osobné nastavenia appky („ui.wake“, „ui.voiceMode“…): nové sa dajú pridať bez zmeny backendu.
const UI_PREF_RE = /^ui\.[A-Za-z][A-Za-z0-9]{0,29}$/;
const PREF_KEYS = { categoryOrder: 1, listOrder: 1, notify: 1, profile: 1, hiddenLists: 1, hidePin: 1, listGroups: 1, archived: 1 };
const SHARED_OWNER = '*';

/* ------------------------------------------------------------------ HTTP */

function doGet() {
  // Žiadne dáta ani verzia bez prihlásenia.
  return json_({ ok: false, code: 'use_post', message: 'API appky Zoznamy prijíma iba POST požiadavky.' });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, code: 'bad_request', message: 'Neplatná požiadavka.' });
  }
  try {
    const action = String(req.action || '');
    if (action === 'login') return json_(login_(req.credential));
    const email = authenticate_(req.token);
    if (action === 'sync') return json_(sync_(email, req));
    if (action === 'registerDevice') return json_(registerDevice_(email, req));
    if (action === 'unregisterDevice') return json_(unregisterDevice_(email, req));
    if (action === 'testNotification') return json_(testNotification_(email));
    if (action === 'backupList') return json_(backupList_(email));
    if (action === 'backupNow') return json_(backupNow_(email));
    if (action === 'backupSettings') return json_(backupSettings_(email, req));
    if (action === 'backupRestore') return json_(backupRestore_(email, req));
    if (action === 'backupDelete') return json_(backupDelete_(email, req));
    if (action === 'logout') {
      logout_(req.token);
      return json_({ ok: true });
    }
    return json_({ ok: false, code: 'unknown_action', message: 'Neznáma akcia.' });
  } catch (err) {
    if (err && err.code) return json_({ ok: false, code: err.code, message: err.message });
    console.error(err && err.stack || err);
    return json_({ ok: false, code: 'server_error', message: 'Chyba servera: ' + (err && err.message || err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

/* ------------------------------------------------------------------ AUTH */

function allowedEmails_(props) {
  return String(props.ALLOWED_EMAILS || '')
    .split(/[\s,;]+/)
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
}

function login_(credential) {
  if (!credential || typeof credential !== 'string' || credential.length > 4096) {
    throw fail_('login_failed', 'Chýba prihlasovací token od Google.');
  }
  const store = PropertiesService.getScriptProperties();
  const props = store.getProperties();
  const clientId = String(props.CLIENT_ID || '').trim();
  if (!clientId) throw fail_('not_configured', 'Na serveri chýba CLIENT_ID v Script Properties.');
  if (!allowedEmails_(props).length) throw fail_('not_configured', 'Na serveri chýba ALLOWED_EMAILS v Script Properties.');

  const info = verifyIdToken_(credential);

  if (info.aud !== clientId) throw fail_('login_failed', 'Prihlasovací token nepatrí tejto aplikácii.');
  if (info.iss !== 'accounts.google.com' && info.iss !== 'https://accounts.google.com') {
    throw fail_('login_failed', 'Neplatný vydavateľ tokenu.');
  }
  if (!(Number(info.exp) * 1000 > Date.now())) throw fail_('login_failed', 'Platnosť prihlásenia vypršala. Skús to znova.');
  if (String(info.email_verified) !== 'true') throw fail_('login_failed', 'Email Google účtu nie je overený.');

  const email = String(info.email || '').toLowerCase();
  if (allowedEmails_(props).indexOf(email) < 0) {
    throw fail_('not_allowed', 'Účet ' + email + ' nemá prístup k appke Zoznamy.');
  }

  // Krstné meno do notifikácií („Zuzka pridala…“). Dá sa prepísať v nastaveniach (Prefs „profile“).
  const given = str_(info.given_name || info.name || '', 40);
  if (given && props['GNAME_' + email] !== given) store.setProperty('GNAME_' + email, given);

  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const exp = Date.now() + SESSION_DAYS * 864e5;
  store.setProperty(sessionKey_(token), JSON.stringify({ email: email, exp: exp }));
  return { ok: true, token: token, email: email, name: info.name || '', picture: info.picture || '', expiresAt: exp };
}

/**
 * Overí Google ID token cez tokeninfo (podpis + exp overí Google). Výsledok sa na pár minút
 * nacachuje v CacheService, aby opakované prihlásenie s tým istým tokenom nemíňalo UrlFetch kvótu.
 */
function verifyIdToken_(credential) {
  const cache = CacheService.getScriptCache();
  const cacheKey = 'idt_' + sha256_(credential);
  const cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), {
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw fail_('login_failed', 'Google prihlásenie sa nepodarilo overiť. Skús to znova.');
  const info = JSON.parse(res.getContentText());
  const ttl = Math.min(300, Math.floor((Number(info.exp) * 1000 - Date.now()) / 1000));
  if (ttl > 0) cache.put(cacheKey, JSON.stringify(info), ttl);
  return info;
}

function sha256_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function sessionKey_(token) {
  return 'sess_' + sha256_(token);
}

/** Vráti email prihláseného používateľa alebo vyhodí chybu `auth` / `not_allowed`. */
function authenticate_(token) {
  if (!token || typeof token !== 'string' || token.length > 128) throw fail_('auth', 'Prihlás sa, prosím.');
  const key = sessionKey_(token);
  const store = PropertiesService.getScriptProperties();
  // Jedno čítanie všetkých vlastností: sedenie aj allowlist sú vždy aktuálne
  // (odhlásenie alebo odobratie emailu platí okamžite, bez čakania na cache).
  const props = store.getProperties();
  const rec = props[key];
  if (!rec) throw fail_('auth', 'Prihlásenie vypršalo. Prihlás sa znova.');
  const s = JSON.parse(rec);
  if (!(s.exp > Date.now())) {
    store.deleteProperty(key);
    throw fail_('auth', 'Prihlásenie vypršalo. Prihlás sa znova.');
  }
  if (allowedEmails_(props).indexOf(s.email) < 0) throw fail_('not_allowed', 'Účet ' + s.email + ' už nemá prístup k appke Zoznamy.');
  // Kĺzavá platnosť: pri používaní sa sedenie predĺži, takže sa netreba každý mesiac prihlasovať.
  if (s.exp - Date.now() < SESSION_DAYS * 864e5 / 2) {
    store.setProperty(key, JSON.stringify({ email: s.email, exp: Date.now() + SESSION_DAYS * 864e5 }));
  }
  return s.email;
}

function logout_(token) {
  PropertiesService.getScriptProperties().deleteProperty(sessionKey_(token));
}

/* ------------------------------------------------------------------ SHEETS */

function spreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(ss, name) {
  const headers = SCHEMA[name];
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // Obyčajný text: „1,5“ ani „2“ sa nesmú prepísať na čísla, „=…“ na vzorec.
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  }
  return sh;
}

/** Raz po aktualizácii skriptu doplní nové stĺpce do hlavičiek existujúcich hárkov. */
function ensureSchema_(store, props) {
  if (props.SCHEMA_V === SCHEMA_VERSION) return;
  const ss = spreadsheet_();
  Object.keys(SCHEMA).forEach(name => {
    const headers = SCHEMA[name];
    const sh = sheet_(ss, name);
    const cur = sh.getRange(1, 1, 1, headers.length).getValues()[0];
    if (cur.join('|') !== headers.join('|')) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
    }
  });
  store.setProperty('SCHEMA_V', SCHEMA_VERSION);
}

function toCell_(col, v) {
  if (BOOL_COLS[col]) return v ? true : false;
  if (NUM_COLS[col]) return Number(v) || 0;
  const s = v == null ? '' : String(v);
  // Ochrana proti vloženiu vzorca do tabuľky.
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function fromCell_(col, v) {
  if (BOOL_COLS[col]) return v === true || v === 'TRUE' || v === 'true';
  if (NUM_COLS[col]) return Number(v) || 0;
  const s = v == null ? '' : String(v);
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

function loadTable_(ss, name) {
  const headers = SCHEMA[name];
  const sh = sheet_(ss, name);
  const n = sh.getLastRow() - 1;
  const values = n > 0 ? sh.getRange(2, 1, n, headers.length).getValues() : [];
  const rows = values.map(r => {
    const o = {};
    headers.forEach((h, i) => { o[h] = fromCell_(h, r[i]); });
    return o;
  });
  const index = {};
  rows.forEach((r, i) => { index[KEY_OF[name](r)] = i; });
  return { name: name, sh: sh, rows: rows, index: index, origLen: rows.length, dirty: {} };
}

function tget_(t, key) {
  const i = t.index[key];
  return i === undefined ? null : t.rows[i];
}

function tput_(t, row) {
  const key = KEY_OF[t.name](row);
  let i = t.index[key];
  if (i === undefined) {
    i = t.rows.length;
    t.rows.push(row);
    t.index[key] = i;
  } else {
    t.rows[i] = row;
  }
  t.dirty[i] = true;
}

function rowValues_(name, r) {
  return SCHEMA[name].map(h => toCell_(h, r[h]));
}

function saveTable_(t) {
  const headers = SCHEMA[t.name];
  const idx = Object.keys(t.dirty).map(Number);
  if (!idx.length) return;
  const updates = idx.filter(i => i < t.origLen);
  if (updates.length > 25) {
    // Veľa zmien: jeden zápis celej oblasti je rýchlejší než veľa malých.
    if (t.origLen) t.sh.getRange(2, 1, t.origLen, headers.length).setValues(t.rows.slice(0, t.origLen).map(r => rowValues_(t.name, r)));
  } else {
    updates.forEach(i => t.sh.getRange(i + 2, 1, 1, headers.length).setValues([rowValues_(t.name, t.rows[i])]));
  }
  if (t.rows.length > t.origLen) {
    const added = t.rows.slice(t.origLen).map(r => rowValues_(t.name, r));
    const range = t.sh.getRange(t.origLen + 2, 1, added.length, headers.length);
    range.setNumberFormat('@');
    range.setValues(added);
  }
}

function loadAll_() {
  const ss = spreadsheet_();
  return {
    Lists: loadTable_(ss, 'Lists'),
    Items: loadTable_(ss, 'Items'),
    History: loadTable_(ss, 'History'),
    Prefs: loadTable_(ss, 'Prefs')
  };
}

/* ------------------------------------------------------------------ HELPERS */

function normKey_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function str_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

function cleanId_(v) {
  const s = String(v || '');
  return /^[A-Za-z0-9-]{8,64}$/.test(s) ? s : '';
}

function ts_(v) {
  const n = Number(v);
  return isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Hodiny klienta nesmú byť ďaleko v budúcnosti, inak by jeho zápisy vyhrávali navždy. */
function clampTs_(v, now) {
  return Math.min(ts_(v) || now, now + CLOCK_SKEW_MS);
}

const LIST_KINDS = { '': 1, other: 1, gifts: 1, trips: 1, movies: 1, packing: 1 };
const TRIP_TYPES = { sea: 1, mountains: 1, winter: 1, camp: 1, city: 1, business: 1, camping: 1, other: 1 };
const PACK_CATS = { clothes: 1, hygiene: 1, docs: 1, electro: 1, meds: 1, kids: 1, gear: 1, food: 1, other: 1 };

/** Nastavenia zoznamu (balenie): typ dovolenky a kto ide. */
function listExtra_(v) {
  let o;
  try {
    o = typeof v === 'string' ? JSON.parse(v || '{}') : v || {};
  } catch (_) {
    return '';
  }
  if (!o || typeof o !== 'object') return '';
  const out = {};
  if (TRIP_TYPES[o.tripType]) out.tripType = o.tripType;
  if (Array.isArray(o.people)) {
    const seen = {};
    out.people = o.people.map(p => str_(p, 20)).filter(p => p && !seen[p.toLowerCase()] && (seen[p.toLowerCase()] = true)).slice(0, 8);
    if (!out.people.length) delete out.people;
  }
  return Object.keys(out).length ? JSON.stringify(out) : '';
}
function kind_(v) {
  return LIST_KINDS[v] ? v : '';
}

/** Polia podľa typu zoznamu. Prijme objekt alebo JSON reťazec, vráti očistený JSON (alebo ''). */
function extra_(v) {
  let o;
  try {
    o = typeof v === 'string' ? JSON.parse(v || '{}') : v || {};
  } catch (_) {
    return '';
  }
  if (!o || typeof o !== 'object') return '';
  const out = {};
  const forWhom = str_(o.forWhom, 40);
  if (forWhom) out.forWhom = forWhom;
  const price = String(o.price == null ? '' : o.price).replace(',', '.');
  if (/^\d{1,6}(\.\d{1,2})?$/.test(price)) out.price = price;
  if (/^\d{4}-\d{2}-\d{2}$/.test(o.date)) out.date = o.date;
  if (/^[1-5]$/.test(String(o.rating))) out.rating = String(o.rating);
  if (PACK_CATS[o.pcat]) out.pcat = o.pcat; // balenie: typ veci (oblečenie, hygiena…)
  return Object.keys(out).length ? JSON.stringify(out) : '';
}

function category_(v) {
  return CATEGORIES.indexOf(v) >= 0 ? v : 'ine';
}

function canSeeList_(list, email) {
  return !!list && (list.owner === email || list.shared === true);
}

/* ------------------------------------------------------------------ SYNC */

/**
 * Jedna požiadavka = odoslanie zmien klienta + stiahnutie delty od `since`.
 * Kurzor je čas servera (`serverAt`), nie čas klienta, aby sa nestratili zmeny
 * odoslané neskôr z offline režimu. Konflikty rieši last-write-wins podľa `updatedAt`.
 */
function sync_(email, req) {
  const since = Math.max(0, ts_(req.since));
  const changes = req.changes && typeof req.changes === 'object' ? req.changes : {};
  const arr = k => (Array.isArray(changes[k]) ? changes[k].slice(0, MAX_CHANGES) : []);
  const lists = arr('lists'), items = arr('items'), history = arr('history'), prefs = arr('prefs');
  const hasChanges = lists.length + items.length + history.length + prefs.length > 0;

  const store = PropertiesService.getScriptProperties();
  const props = store.getProperties();
  const purgedBefore = ts_(props.PURGED_BEFORE);
  const full = since === 0 || since < purgedBefore;

  // Rýchla cesta bez čítania tabuliek: od `since` sa nič nezapísalo.
  // Kurzor vrátime nezmenený, takže prípadný súbežný zápis sa nestratí.
  if (!hasChanges && !full && !req.prefKeys && ts_(props.LAST_WRITE_AT) < since) {
    return { ok: true, backend: BACKEND_VERSION, serverTime: since, now: Date.now(), full: false, lists: [], items: [], history: [], prefs: [], revoked: [], rejected: [] };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) throw fail_('busy', 'Server je práve zaneprázdnený. Skúsim to znova.');
  try {
    ensureSchema_(store, props);
    const now = Date.now();
    const db = loadAll_();
    const ctx = { email: email, now: now, rejected: [], force: { lists: {}, items: {}, revoke: {} }, events: [], checkedLists: {} };

    applyLists_(db, ctx, lists);
    applyItems_(db, ctx, items);
    applyHistory_(db, ctx, history);
    applyPrefs_(db, ctx, prefs);

    let wrote = false;
    Object.keys(db).forEach(k => {
      if (Object.keys(db[k].dirty).length) {
        saveTable_(db[k]);
        wrote = true;
      }
    });
    if (wrote) store.setProperty('LAST_WRITE_AT', String(now));
    collectDoneEvents_(db, ctx);
    if (ctx.events.length) enqueueEvents_(store, props, email, ctx.events, now);

    const delta = buildDelta_(db, email, full ? 0 : since, ctx.force);
    delta.ok = true;
    delta.serverTime = now;
    delta.now = now;
    delta.full = full;
    delta.rejected = ctx.rejected;
    delta.backend = BACKEND_VERSION;
    // Ktoré nastavenia server pre používateľa má (kľúč → updatedAt). Klient podľa toho znova
    // pošle tie, ktoré starší backend kedysi potichu zahodil (napr. skryté zoznamy).
    if (req.prefKeys || full) {
      delta.prefKeys = {};
      db.Prefs.rows.forEach(p => { if (p.owner === email && p.key) delta.prefKeys[p.key] = Number(p.updatedAt) || 0; });
    }
    // Mená pre iniciály „kto pridal“ (krstné meno z Google alebo prezývka z nastavení).
    delta.people = {};
    allowedEmails_(props).forEach(e => { delta.people[e] = profile_(db, props, e).name; });
    return delta;
  } finally {
    lock.releaseLock();
  }
}

function applyLists_(db, ctx, changes) {
  const email = ctx.email, now = ctx.now;
  changes.forEach(c => {
    const id = cleanId_(c && c.id);
    if (!id) return;
    const ex = tget_(db.Lists, id);
    const upd = clampTs_(c.updatedAt, now);

    if (!ex) {
      if (c.deleted) return;
      tput_(db.Lists, {
        id: id,
        name: str_(c.name, 60) || 'Zoznam',
        owner: email, // vlastníka určuje server, nie klient
        shared: c.shared === true,
        createdAt: ts_(c.createdAt) || now,
        updatedAt: upd,
        updatedBy: email,
        deleted: false,
        sharedChangedAt: 0,
        serverAt: now,
        kind: kind_(c.kind),
        extra: listExtra_(c.extra)
      });
      if (c.shared === true) ctx.events.push({ t: 'share', l: id });
      return;
    }
    if (!canSeeList_(ex, email)) {
      ctx.rejected.push({ kind: 'lists', id: id, reason: 'forbidden' });
      ctx.force.revoke[id] = true;
      return;
    }
    if (upd <= ex.updatedAt) {
      ctx.rejected.push({ kind: 'lists', id: id, reason: 'stale' });
      ctx.force.lists[id] = true;
      return;
    }
    const next = Object.assign({}, ex, {
      name: str_(c.name, 60) || ex.name,
      kind: typeof c.kind === 'string' ? kind_(c.kind) : (ex.kind || ''),
      extra: 'extra' in c ? listExtra_(c.extra) : (ex.extra || ''),
      updatedAt: upd,
      updatedBy: email,
      deleted: c.deleted === true,
      serverAt: now
    });
    // Zdieľanie môže meniť iba vlastník.
    if (ex.owner === email && typeof c.shared === 'boolean' && c.shared !== ex.shared) {
      next.shared = c.shared;
      next.sharedChangedAt = now;
      if (c.shared && !next.deleted) ctx.events.push({ t: 'share', l: id });
    }
    tput_(db.Lists, next);

    if (next.deleted && !ex.deleted) {
      // Zmazaný zoznam => zmazať aj položky (aby ich neskôr vyčistilo čistenie tombstonov).
      db.Items.rows.forEach(it => {
        if (it.listId === id && !it.deleted) {
          tput_(db.Items, Object.assign({}, it, { deleted: true, updatedAt: Math.max(it.updatedAt, upd), updatedBy: email, serverAt: now }));
        }
      });
    }
  });
}

function applyItems_(db, ctx, changes) {
  const email = ctx.email, now = ctx.now;
  changes.forEach(c => {
    const id = cleanId_(c && c.id);
    if (!id) return;
    const ex = tget_(db.Items, id);
    const listId = ex ? ex.listId : cleanId_(c.listId);
    const list = tget_(db.Lists, listId);

    if (!canSeeList_(list, email)) {
      ctx.rejected.push({ kind: 'items', id: id, reason: 'forbidden' });
      if (list) ctx.force.revoke[listId] = true;
      return;
    }
    if (!ex && (list.deleted || c.deleted)) return;

    const upd = clampTs_(c.updatedAt, now);
    if (ex && upd <= ex.updatedAt) {
      ctx.rejected.push({ kind: 'items', id: id, reason: 'stale' });
      ctx.force.items[id] = true;
      return;
    }
    const name = str_(c.name, 80) || (ex && ex.name) || '';
    if (!name) return;
    const checked = c.checked === true;
    const next = {
      id: id,
      listId: listId,
      name: name,
      qty: str_(c.qty, 24),
      note: str_(c.note, 140),
      category: category_(c.category),
      checked: checked,
      checkedAt: checked ? (ex && ex.checked ? ex.checkedAt : (ts_(c.checkedAt) || now)) : 0,
      order: Number(c.order) || (ex ? ex.order : now),
      createdAt: ex ? ex.createdAt : (ts_(c.createdAt) || now),
      updatedAt: upd,
      updatedBy: email,
      deleted: c.deleted === true,
      serverAt: now,
      createdBy: ex ? ex.createdBy || '' : email, // autora určuje server
      extra: 'extra' in c ? extra_(c.extra) : (ex ? ex.extra || '' : '')
    };
    tput_(db.Items, next);

    if (list.shared && !list.deleted) {
      if (!ex && !next.deleted) ctx.events.push({ t: 'add', l: listId, i: id });
      if (next.checked && !next.deleted && !(ex && ex.checked)) ctx.checkedLists[listId] = true;
    }

    if (!next.deleted) {
      const isNew = !ex;
      const metaChanged = ex && (ex.name !== next.name || ex.qty !== next.qty || ex.note !== next.note || ex.category !== next.category);
      if (isNew || metaChanged) recordHistory_(db, ctx, list, next, isNew);
    }
  });
}

/**
 * Históriu udržiava server: počítadlo by sa cez last-write-wins zlúčiť nedalo a server
 * zároveň zaručí, že položka zo súkromného zoznamu sa zapíše iba pod email vlastníka.
 */
function recordHistory_(db, ctx, list, item, isNew) {
  if (list.kind) return; // nenákupné zoznamy (darčeky, filmy…) sa do návrhov neukladajú
  const key = normKey_(item.name);
  if (!key) return;
  const owner = list.shared ? SHARED_OWNER : list.owner;
  const ex = tget_(db.History, owner + '|' + key);
  if (!isNew && (!ex || ex.deleted)) return; // úprava nezmazanej položky nevracia zabudnutú históriu
  const alive = ex && !ex.deleted;
  tput_(db.History, {
    key: key,
    owner: owner,
    displayName: item.name,
    category: item.category,
    lastQty: item.qty,
    lastNote: item.note,
    count: (alive ? ex.count : 0) + (isNew ? 1 : 0),
    lastUsedAt: isNew ? ctx.now : (ex ? ex.lastUsedAt : ctx.now),
    updatedAt: ctx.now,
    deleted: false,
    serverAt: ctx.now
  });
}

/** Od klienta sa prijíma iba zmazanie záznamu histórie (z nastavení). */
function applyHistory_(db, ctx, changes) {
  changes.forEach(c => {
    if (!c || c.deleted !== true) return;
    const key = normKey_(c.key);
    const owner = c.owner === SHARED_OWNER ? SHARED_OWNER : ctx.email;
    const ex = tget_(db.History, owner + '|' + key);
    if (!ex || ex.deleted) return;
    tput_(db.History, Object.assign({}, ex, { deleted: true, count: 0, updatedAt: ctx.now, serverAt: ctx.now }));
  });
}

function applyPrefs_(db, ctx, changes) {
  changes.forEach(c => {
    const key = String(c && c.key || '');
    if (!PREF_KEYS[key] && !UI_PREF_RE.test(key)) return;
    const upd = clampTs_(c.updatedAt, ctx.now);
    const ex = tget_(db.Prefs, ctx.email + '|' + key);
    if (ex && upd <= ex.updatedAt) return;
    tput_(db.Prefs, { owner: ctx.email, key: key, value: str_(c.value, 20000), updatedAt: upd, serverAt: ctx.now });
  });
}

/**
 * Filtrovanie podľa oprávnení robí VÝHRADNE server. Partner nedostane zo súkromného zoznamu
 * nič – ani názov, ani položky, ani históriu. Keď vlastník zoznam prestane zdieľať, partner
 * dostane iba jeho id v `revoked`, aby si ho zmazal z lokálnej pamäte.
 */
function buildDelta_(db, email, since, force) {
  const full = since === 0;
  const out = { lists: [], items: [], history: [], prefs: [], revoked: [] };
  const visible = {};
  const becameShared = {};

  db.Lists.rows.forEach(l => {
    if (canSeeList_(l, email)) {
      visible[l.id] = true;
      if (full ? !l.deleted : (l.serverAt >= since || force.lists[l.id])) out.lists.push(publicRow_('Lists', l));
      if (!full && l.owner !== email && l.sharedChangedAt >= since) becameShared[l.id] = true;
    } else if (!full && (l.sharedChangedAt >= since || force.revoke[l.id])) {
      out.revoked.push(l.id);
    }
  });

  db.Items.rows.forEach(it => {
    if (!visible[it.listId]) return;
    const send = full ? !it.deleted : (it.serverAt >= since || becameShared[it.listId] || force.items[it.id]);
    if (send) out.items.push(publicRow_('Items', it));
  });

  db.History.rows.forEach(h => {
    if (h.owner !== SHARED_OWNER && h.owner !== email) return;
    if (full ? !h.deleted : h.serverAt >= since) out.history.push(publicRow_('History', h));
  });

  db.Prefs.rows.forEach(p => {
    if (p.owner !== email) return;
    if (full || p.serverAt >= since) out.prefs.push({ key: p.key, value: p.value, updatedAt: p.updatedAt });
  });
  return out;
}

function publicRow_(name, r) {
  const o = {};
  SCHEMA[name].forEach(h => { if (h !== 'serverAt') o[h] = r[h]; });
  return o;
}

/* ------------------------------------------------------------------ ÚDRŽBA */

/**
 * Spusti ručne z editora (aj po každej aktualizácii Code.gs): vytvorí chýbajúce hárky,
 * týždenný trigger na čistenie a minútový trigger na odosielanie notifikácií.
 */
function setup() {
  const ss = spreadsheet_();
  Object.keys(SCHEMA).forEach(name => sheet_(ss, name));
  const st = PropertiesService.getScriptProperties();
  st.deleteProperty('SCHEMA_V');
  ensureSchema_(st, st.getProperties());
  const handlers = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
  if (handlers.indexOf('purge') < 0) ScriptApp.newTrigger('purge').timeBased().everyWeeks(1).onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(3).create();
  if (handlers.indexOf('flushNotifications') < 0) ScriptApp.newTrigger('flushNotifications').timeBased().everyMinutes(1).create();
  if (handlers.indexOf('scheduledBackup') < 0) ScriptApp.newTrigger('scheduledBackup').timeBased().everyDays(1).atHour(3).create();
  backupFolder_(); // vytvorí priečinok na zálohy a vyžiada si prístup k Drive
  const props = PropertiesService.getScriptProperties().getProperties();
  const raw = props.FCM_SERVICE_ACCOUNT;
  const fcm = fcmConfig_(props) ? 'OK (' + fcmConfig_(props).project_id + ')' : (raw ? 'NEPLATNÝ JSON' : 'nenastavené – notifikácie vypnuté');
  console.log('Hárky sú pripravené (backend v' + BACKEND_VERSION + '). CLIENT_ID: ' + (props.CLIENT_ID ? 'OK' : 'CHÝBA') +
    ', ALLOWED_EMAILS: ' + (allowedEmails_(props).join(', ') || 'CHÝBA') + ', FCM_SERVICE_ACCOUNT: ' + fcm);
}

/** Zmaže tombstony staršie ako TOMBSTONE_DAYS a expirované sedenia. Spúšťa sa triggerom. */
function purge() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) return;
  try {
    const now = Date.now();
    const cutoff = now - TOMBSTONE_DAYS * 864e5;
    const db = loadAll_();
    const liveLists = {};
    db.Lists.rows.forEach(l => { if (!(l.deleted && l.serverAt < cutoff)) liveLists[l.id] = true; });
    const keep = {
      Lists: r => liveLists[r.id],
      Items: r => liveLists[r.listId] && !(r.deleted && r.serverAt < cutoff),
      History: r => !(r.deleted && r.serverAt < cutoff),
      Prefs: () => true
    };
    Object.keys(keep).forEach(name => {
      const t = db[name];
      const kept = t.rows.filter(keep[name]);
      if (kept.length === t.rows.length) return;
      const width = SCHEMA[name].length;
      if (t.origLen) t.sh.getRange(2, 1, t.origLen, width).clearContent();
      if (kept.length) t.sh.getRange(2, 1, kept.length, width).setValues(kept.map(r => rowValues_(name, r)));
    });
    // Zariadenia: vypnuté a dlho nepoužité (napr. odinštalovaná appka) preč.
    const dev = loadTable_(spreadsheet_(), 'Devices');
    const devKept = dev.rows.filter(d => d.enabled && now - d.lastSeenAt < DEVICE_STALE_DAYS * 864e5);
    if (devKept.length !== dev.rows.length) {
      const w = SCHEMA.Devices.length;
      if (dev.origLen) dev.sh.getRange(2, 1, dev.origLen, w).clearContent();
      if (devKept.length) dev.sh.getRange(2, 1, devKept.length, w).setValues(devKept.map(r => rowValues_('Devices', r)));
    }
    const store = PropertiesService.getScriptProperties();
    // Klienti so starším kurzorom mohli prísť o tombstony => pri ďalšej synchronizácii dostanú všetko.
    // max: nezrušiť vynútenú úplnú synchronizáciu po obnove zo zálohy
    store.setProperty('PURGED_BEFORE', String(Math.max(cutoff, ts_(store.getProperty('PURGED_BEFORE')))));
    store.setProperty('LAST_WRITE_AT', String(now));
    const props = store.getProperties();
    Object.keys(props).forEach(k => {
      if (k.indexOf('sess_') !== 0) return;
      try {
        if (!(JSON.parse(props[k]).exp > now)) store.deleteProperty(k);
      } catch (_) {
        store.deleteProperty(k);
      }
    });
  } finally {
    lock.releaseLock();
  }
}

/** Ručné odhlásenie všetkých zariadení (napr. pri strate telefónu). */
function revokeAllSessions() {
  const store = PropertiesService.getScriptProperties();
  Object.keys(store.getProperties()).forEach(k => { if (k.indexOf('sess_') === 0) store.deleteProperty(k); });
}

/* ------------------------------------------------------------------ NOTIFIKÁCIE */

/*
 * Push notifikácie cez Firebase Cloud Messaging (HTTP v1).
 *
 * 1. sync_ zapisuje udalosti zo ZDIEĽANÝCH zoznamov do hárku Queue (príjemca = druhá osoba,
 *    nikdy autor). Zo súkromných zoznamov nevzniká nič.
 * 2. Minútový trigger flushNotifications() zlúči udalosti podľa (príjemca, zoznam, autor, typ)
 *    a dávku odošle, keď 60 s nepribudla nová udalosť (alebo najstaršia čaká 3 min).
 *    Pred odoslaním overí aktuálny stav: zmazané/odškrtnuté položky vypadnú, stlmený zoznam
 *    a vypnutý typ udalosti sa zahodia, v tichom režime sa dávka podrží do rána.
 * 3. Odosiela sa iba dátová správa; text notifikácie skladá service worker (js/notify-text.js),
 *    aby sa správy z jedného zoznamu dali v telefóne zlúčiť do jednej.
 */

const NOTIFY_QUIET_MS = 60 * 1000;
const NOTIFY_MAX_WAIT_MS = 3 * 60 * 1000;
const NOTIFY_MAX_AGE_MS = 20 * 3600 * 1000;
const NOTIFY_QUEUE_MAX = 400;
const DEVICE_STALE_DAYS = 60;
const MAX_DEVICES_PER_USER = 8;
const NOTIFY_TZ = 'Europe/Bratislava';
const NOTIFY_DEFAULTS = { add: true, done: true, share: true, muted: [], quiet: true, quietFrom: '22:00', quietTo: '07:00' };
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

function fcmConfig_(props) {
  const raw = props.FCM_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const sa = JSON.parse(raw);
    return sa && sa.client_email && sa.private_key && sa.project_id ? sa : null;
  } catch (_) {
    return null;
  }
}

/* ---------- fronta */

function enqueueEvents_(store, props, actor, events, now) {
  if (!fcmConfig_(props)) return;
  const to = allowedEmails_(props).filter(e => e !== actor);
  if (!to.length) return;
  const rows = [];
  to.forEach(r => events.forEach(ev => rows.push([r, actor, ev.t, ev.l, ev.i || '', now])));
  const sh = sheet_(spreadsheet_(), 'Queue');
  const last = sh.getLastRow();
  if (last - 1 + rows.length > NOTIFY_QUEUE_MAX) return; // poistka: trigger nebeží, frontu ďalej nenafukujeme
  const range = sh.getRange(last + 1, 1, rows.length, SCHEMA.Queue.length);
  range.setNumberFormat('@');
  range.setValues(rows.map(r => r.map((v, i) => (i === 5 ? v : toCell_('', v)))));
  store.setProperty('NOTIFY_PENDING', '1');
}

/** „Nákup dokončený“: autor odškrtol položku a v zozname už nič nečaká. */
function collectDoneEvents_(db, ctx) {
  Object.keys(ctx.checkedLists).forEach(listId => {
    let total = 0, open = 0;
    db.Items.rows.forEach(it => {
      if (it.listId !== listId || it.deleted) return;
      total++;
      if (!it.checked) open++;
    });
    if (total && !open) ctx.events.push({ t: 'done', l: listId });
  });
}

/** Spúšťa minútový trigger. Bez čakajúcich udalostí skončí po jednom čítaní Properties. */
function flushNotifications() {
  const store = PropertiesService.getScriptProperties();
  if (!store.getProperty('NOTIFY_PENDING')) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    flushNotifications_(store, Date.now());
  } finally {
    lock.releaseLock();
  }
}

function flushNotifications_(store, now) {
  const props = store.getProperties();
  const sa = fcmConfig_(props);
  const ss = spreadsheet_();
  const qsh = sheet_(ss, 'Queue');
  const width = SCHEMA.Queue.length;
  const n = qsh.getLastRow() - 1;
  const rows = n > 0 ? qsh.getRange(2, 1, n, width).getValues() : [];

  const groups = {};
  const order = [];
  rows.forEach(r => {
    const e = { to: String(r[0]), a: String(r[1]), t: String(r[2]), l: String(r[3]), i: String(r[4]), at: Number(r[5]) || 0 };
    if (!e.to || !e.l || now - e.at > NOTIFY_MAX_AGE_MS) return;
    const k = [e.to, e.l, e.a, e.t].join('|');
    if (!groups[k]) {
      groups[k] = [];
      order.push(k);
    }
    groups[k].push(e);
  });

  const keep = [];
  const sends = [];
  let db = null;
  let devices = null;
  if (sa) {
    order.forEach(k => {
      const g = groups[k];
      const first = Math.min.apply(null, g.map(e => e.at));
      const last = Math.max.apply(null, g.map(e => e.at));
      if (now - last < NOTIFY_QUIET_MS && now - first < NOTIFY_MAX_WAIT_MS) {
        Array.prototype.push.apply(keep, g);
        return;
      }
      db = db || loadAll_();
      const ev = g[0];
      const settings = notifySettings_(db, ev.to);
      if (!settings[ev.t] || settings.muted.indexOf(ev.l) >= 0) return;
      if (inQuietHours_(settings, now)) {
        Array.prototype.push.apply(keep, g); // podržať do konca tichého režimu
        return;
      }
      const data = buildPayload_(db, props, ev, g);
      if (!data) return;
      devices = devices || loadTable_(ss, 'Devices');
      devices.rows.forEach(d => {
        if (d.owner === ev.to && d.enabled) sends.push({ device: d, data: data });
      });
    });
  }

  if (n > 0) qsh.getRange(2, 1, n, width).clearContent();
  if (keep.length) {
    const range = qsh.getRange(2, 1, keep.length, width);
    range.setNumberFormat('@');
    range.setValues(keep.map(e => [toCell_('', e.to), toCell_('', e.a), e.t, e.l, e.i, e.at]));
  }
  if (keep.length) store.setProperty('NOTIFY_PENDING', '1');
  else store.deleteProperty('NOTIFY_PENDING');

  if (sends.length) {
    deliver_(sa, sends, devices, now);
    saveTable_(devices);
  }
}

function notifySettings_(db, email) {
  const out = JSON.parse(JSON.stringify(NOTIFY_DEFAULTS));
  const row = tget_(db.Prefs, email + '|notify');
  if (row) {
    try {
      const v = JSON.parse(row.value);
      ['add', 'done', 'share', 'quiet'].forEach(k => { if (typeof v[k] === 'boolean') out[k] = v[k]; });
      if (Array.isArray(v.muted)) out.muted = v.muted.map(String);
      if (/^\d\d:\d\d$/.test(v.quietFrom)) out.quietFrom = v.quietFrom;
      if (/^\d\d:\d\d$/.test(v.quietTo)) out.quietTo = v.quietTo;
    } catch (_) { /* poškodené nastavenie = predvolené */ }
  }
  return out;
}

function inQuietHours_(s, now) {
  if (!s.quiet || s.quietFrom === s.quietTo) return false;
  const hm = Utilities.formatDate(new Date(now), NOTIFY_TZ, 'HH:mm');
  return s.quietFrom < s.quietTo ? (hm >= s.quietFrom && hm < s.quietTo) : (hm >= s.quietFrom || hm < s.quietTo);
}

function profile_(db, props, email) {
  const out = { name: props['GNAME_' + email] || email.split('@')[0], gender: '' };
  const row = tget_(db.Prefs, email + '|profile');
  if (row) {
    try {
      const v = JSON.parse(row.value);
      if (v.name && String(v.name).trim()) out.name = str_(v.name, 30);
      if (v.gender === 'm' || v.gender === 'f') out.gender = v.gender;
    } catch (_) { /* predvolené */ }
  }
  return out;
}

/** Overí aktuálny stav a zloží dáta notifikácie. null = nie je čo oznamovať. */
function buildPayload_(db, props, ev, group) {
  const list = tget_(db.Lists, ev.l);
  if (!list || list.deleted || !list.shared || !canSeeList_(list, ev.to)) return null;
  const who = profile_(db, props, ev.a);
  const data = { type: ev.t, listId: list.id, listName: list.name, listKind: list.kind || '', actor: who.name, gender: who.gender, count: '0', names: '[]', at: String(Date.now()) };
  if (ev.t === 'add') {
    const seen = {};
    const items = [];
    group.forEach(e => {
      if (seen[e.i]) return;
      seen[e.i] = true;
      const it = tget_(db.Items, e.i);
      if (it && it.listId === list.id && !it.deleted && !it.checked) items.push(it);
    });
    if (!items.length) return null;
    data.count = String(items.length);
    data.names = JSON.stringify(items.slice(0, 5).map(it => it.name));
  } else if (ev.t === 'done') {
    let total = 0, open = 0;
    db.Items.rows.forEach(it => {
      if (it.listId !== list.id || it.deleted) return;
      total++;
      if (!it.checked) open++;
    });
    if (!total || open) return null;
    data.count = String(total);
  } else if (ev.t !== 'share') {
    return null;
  }
  return data;
}

/* ---------- FCM */

function b64url_(bytesOrText) {
  return Utilities.base64EncodeWebSafe(bytesOrText).replace(/=+$/, '');
}

/** OAuth token pre FCM zo service accountu (JWT RS256), nacachovaný na 50 minút. */
function fcmAccessToken_(sa) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('fcm_at');
  if (cached) return cached;
  const iat = Math.floor(Date.now() / 1000);
  const enc = o => b64url_(Utilities.newBlob(JSON.stringify(o)).getBytes());
  const input = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc({
    iss: sa.client_email, scope: FCM_SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: iat, exp: iat + 3600
  });
  const sig = b64url_(Utilities.computeRsaSha256Signature(input, sa.private_key));
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: input + '.' + sig },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    throw fail_('fcm_auth', 'Firebase odmietol service account (' + res.getResponseCode() + '). Skontroluj FCM_SERVICE_ACCOUNT.');
  }
  const token = JSON.parse(res.getContentText()).access_token;
  cache.put('fcm_at', token, 3000);
  return token;
}

/** Odošle správy a zneplatnené tokeny (odinštalovaná appka, zrušené povolenie) vypne. */
function deliver_(sa, sends, devices, now) {
  const token = fcmAccessToken_(sa);
  const url = 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(sa.project_id) + '/messages:send';
  const res = UrlFetchApp.fetchAll(sends.map(s => ({
    url: url,
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      message: {
        token: s.device.token,
        data: s.data,
        webpush: { headers: { TTL: '43200', Urgency: 'high', Topic: String(s.data.listId || 'remapp').replace(/[^A-Za-z0-9]/g, '').slice(0, 32) } }
      }
    })
  })));
  const stat = { sent: 0, failed: 0, removed: 0, error: '' };
  res.forEach((r, i) => {
    const code = r.getResponseCode();
    if (code === 200) {
      stat.sent++;
      return;
    }
    const body = r.getContentText();
    stat.failed++;
    stat.error = stat.error || ('FCM ' + code + ': ' + body.slice(0, 160));
    if (code === 401) CacheService.getScriptCache().remove('fcm_at');
    const dead = code === 404 || /UNREGISTERED/.test(body) || (code === 400 && /registration token/i.test(body));
    if (dead) {
      stat.removed++;
      const d = sends[i].device;
      if (d.enabled) tput_(devices, Object.assign({}, d, { enabled: false, serverAt: now }));
      d.enabled = false;
    }
  });
  if (stat.failed) console.warn('Notifikácie: ' + JSON.stringify(stat));
  return stat;
}

/* ---------- API pre zariadenia */

function cleanFcmToken_(v) {
  const s = String(v || '');
  if (!/^[A-Za-z0-9_:\-]{20,600}$/.test(s)) throw fail_('bad_request', 'Neplatný token zariadenia.');
  return s;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) throw fail_('busy', 'Server je práve zaneprázdnený. Skúsim to znova.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function registerDevice_(email, req) {
  const token = cleanFcmToken_(req.fcmToken);
  const platform = str_(req.platform, 40);
  const props = PropertiesService.getScriptProperties().getProperties();
  if (!fcmConfig_(props)) throw fail_('not_configured', 'Na serveri chýba FCM_SERVICE_ACCOUNT (README, krok 7).');
  return withLock_(() => {
    const now = Date.now();
    const t = loadTable_(spreadsheet_(), 'Devices');
    const ex = tget_(t, token);
    // Token patrí vždy tomu, kto je na zariadení práve prihlásený.
    tput_(t, {
      token: token, owner: email, platform: platform, enabled: true,
      createdAt: ex && ex.owner === email ? ex.createdAt : now, lastSeenAt: now, serverAt: now
    });
    const mine = t.rows.filter(d => d.owner === email && d.enabled).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
    mine.slice(MAX_DEVICES_PER_USER).forEach(d => tput_(t, Object.assign({}, d, { enabled: false, serverAt: now })));
    saveTable_(t);
    return { ok: true };
  });
}

function unregisterDevice_(email, req) {
  const token = cleanFcmToken_(req.fcmToken);
  return withLock_(() => {
    const t = loadTable_(spreadsheet_(), 'Devices');
    const ex = tget_(t, token);
    if (ex && ex.owner === email && ex.enabled) {
      tput_(t, Object.assign({}, ex, { enabled: false, serverAt: Date.now() }));
      saveTable_(t);
    }
    return { ok: true };
  });
}

/** Skúšobná notifikácia na všetky zariadenia prihláseného používateľa. */
function testNotification_(email) {
  const props = PropertiesService.getScriptProperties().getProperties();
  const sa = fcmConfig_(props);
  if (!sa) throw fail_('not_configured', 'Na serveri chýba FCM_SERVICE_ACCOUNT (README, krok 7).');
  return withLock_(() => {
    const now = Date.now();
    const t = loadTable_(spreadsheet_(), 'Devices');
    const sends = t.rows.filter(d => d.owner === email && d.enabled).map(d => ({
      device: d,
      data: { type: 'test', listId: '', listName: 'Zoznamy', actor: '', gender: '', count: '0', names: '[]', at: String(now) }
    }));
    if (!sends.length) throw fail_('no_devices', 'Žiadne zariadenie nemá zapnuté upozornenia.');
    const stat = deliver_(sa, sends, t, now);
    saveTable_(t);
    if (!stat.sent) throw fail_('push_failed', 'Upozornenie sa nepodarilo odoslať. ' + stat.error);
    return { ok: true, sent: stat.sent, failed: stat.failed };
  });
}

/** Ručný test z editora: sendTestNotification('ja@gmail.com'). */
function sendTestNotification(email) {
  const r = testNotification_(String(email || '').toLowerCase());
  console.log('Odoslané: ' + r.sent + ', zlyhalo: ' + r.failed);
}

/* ------------------------------------------------------------------ ZÁLOHY */

/*
 * Záloha = kópia celej tabuľky (všetky hárky, oba účty) v Google Drive vlastníka skriptu,
 * v priečinku „Zoznamy zálohy“ (starší priečinok „RemApp zálohy“ sa premenuje). Popis súboru: „auto“ alebo „manual“.
 * Pravidelné zálohy: denný trigger scheduledBackup() o 3:00; pri týždennom režime zálohuje,
 * ak od poslednej automatickej uplynulo aspoň 6,5 dňa. Uchováva sa BACKUP_KEEP automatických
 * záloh, ručné ostávajú, kým ich nezmažeš. Spravovať a obnovovať môže iba správca.
 * Obnova prepíše Lists, Items, History a Prefs (zariadenia a fronta notifikácií ostanú),
 * pred ňou sa uloží záloha aktuálneho stavu a všetci klienti dostanú úplnú synchronizáciu.
 */

const BACKUP_FOLDER_NAME = 'Zoznamy zálohy';
const BACKUP_FREQS = { off: 1, daily: 1, weekly: 1 };
const BACKUP_KEEPS = { 7: 1, 14: 1, 30: 1 };
const RESTORE_TABLES = ['Lists', 'Items', 'History', 'Prefs'];

function adminEmail_(props) {
  return String(props.ADMIN_EMAIL || allowedEmails_(props)[0] || '').trim().toLowerCase();
}

function requireAdmin_(email, props) {
  if (email !== adminEmail_(props)) throw fail_('forbidden', 'Zálohy spravuje ' + adminEmail_(props) + '.');
}

function backupConfig_(props) {
  return {
    freq: BACKUP_FREQS[props.BACKUP_FREQ] ? props.BACKUP_FREQ : 'daily',
    keep: BACKUP_KEEPS[props.BACKUP_KEEP] ? Number(props.BACKUP_KEEP) : 14
  };
}

function backupFolder_() {
  const store = PropertiesService.getScriptProperties();
  const id = store.getProperty('BACKUP_FOLDER_ID');
  if (id) {
    try {
      const f = DriveApp.getFolderById(id);
      if (!f.isTrashed()) {
        if (f.getName() !== BACKUP_FOLDER_NAME) f.setName(BACKUP_FOLDER_NAME); // po premenovaní appky
        return f;
      }
    } catch (_) { /* priečinok zmazaný → vytvoriť nový */ }
  }
  const f = DriveApp.createFolder(BACKUP_FOLDER_NAME);
  store.setProperty('BACKUP_FOLDER_ID', f.getId());
  return f;
}

function backupFiles_() {
  const out = [];
  const it = backupFolder_().getFilesByType(MimeType.GOOGLE_SHEETS);
  while (it.hasNext()) {
    const f = it.next();
    out.push({ id: f.getId(), name: f.getName(), createdAt: f.getDateCreated().getTime(), kind: f.getDescription() || 'manual', url: f.getUrl(), file: f });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

function createBackup_(kind, label) {
  const ss = spreadsheet_();
  const when = Utilities.formatDate(new Date(), NOTIFY_TZ, 'yyyy-MM-dd HH:mm');
  const file = DriveApp.getFileById(ss.getId()).makeCopy('Zoznamy záloha ' + when + (label ? ' (' + label + ')' : ''), backupFolder_());
  file.setDescription(kind);
  PropertiesService.getScriptProperties().setProperty('BACKUP_LAST_AT', String(Date.now()));
  return file;
}

/** Zmaže najstaršie automatické zálohy nad nastavený počet. */
function pruneBackups_(keep) {
  backupFiles_().filter(b => b.kind === 'auto').slice(keep).forEach(b => b.file.setTrashed(true));
}

function publicBackups_() {
  return backupFiles_().map(b => ({ id: b.id, name: b.name, createdAt: b.createdAt, kind: b.kind, url: b.url }));
}

/** Spúšťa denný trigger o 3:00. */
function scheduledBackup() {
  const store = PropertiesService.getScriptProperties();
  const props = store.getProperties();
  const cfg = backupConfig_(props);
  if (cfg.freq === 'off') return;
  const lastAuto = ts_(props.BACKUP_LAST_AUTO_AT);
  if (cfg.freq === 'weekly' && Date.now() - lastAuto < 6.5 * 864e5) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) return;
  try {
    createBackup_('auto', 'automatická');
    store.setProperty('BACKUP_LAST_AUTO_AT', String(Date.now()));
    pruneBackups_(cfg.keep);
  } finally {
    lock.releaseLock();
  }
}

function backupList_(email) {
  const props = PropertiesService.getScriptProperties().getProperties();
  const admin = adminEmail_(props);
  if (email !== admin) return { ok: true, isAdmin: false, admin: admin };
  const folder = backupFolder_();
  return {
    ok: true, isAdmin: true, admin: admin,
    settings: backupConfig_(props),
    lastAt: ts_(props.BACKUP_LAST_AT),
    folderUrl: folder.getUrl(),
    backups: publicBackups_()
  };
}

function backupNow_(email) {
  const props = PropertiesService.getScriptProperties().getProperties();
  requireAdmin_(email, props);
  return withLock_(() => {
    createBackup_('manual', 'ručná');
    return { ok: true, backups: publicBackups_(), lastAt: Date.now() };
  });
}

function backupSettings_(email, req) {
  const store = PropertiesService.getScriptProperties();
  const props = store.getProperties();
  requireAdmin_(email, props);
  if (BACKUP_FREQS[req.freq]) store.setProperty('BACKUP_FREQ', req.freq);
  if (BACKUP_KEEPS[req.keep]) store.setProperty('BACKUP_KEEP', String(req.keep));
  // Trigger mohol chýbať, ak sa setup() po aktualizácii nespustil.
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'scheduledBackup')) {
    ScriptApp.newTrigger('scheduledBackup').timeBased().everyDays(1).atHour(3).create();
  }
  const cfg = backupConfig_(store.getProperties());
  pruneBackups_(cfg.keep);
  return { ok: true, settings: cfg, backups: publicBackups_() };
}

function backupDelete_(email, req) {
  const props = PropertiesService.getScriptProperties().getProperties();
  requireAdmin_(email, props);
  const b = backupFiles_().find(x => x.id === String(req.id || ''));
  if (!b) throw fail_('not_found', 'Záloha sa nenašla.');
  b.file.setTrashed(true);
  return { ok: true, backups: publicBackups_() };
}

/** Obnoví Lists, Items, History a Prefs zo zálohy. Stĺpce páruje podľa názvu (staršie zálohy majú menej stĺpcov). */
function backupRestore_(email, req) {
  const store = PropertiesService.getScriptProperties();
  const props = store.getProperties();
  requireAdmin_(email, props);
  const b = backupFiles_().find(x => x.id === String(req.id || ''));
  if (!b) throw fail_('not_found', 'Záloha sa nenašla.');
  return withLock_(() => {
    createBackup_('manual', 'pred obnovou');
    const src = SpreadsheetApp.openById(b.id);
    const ss = spreadsheet_();
    const now = Date.now();
    RESTORE_TABLES.forEach(name => {
      const headers = SCHEMA[name];
      const from = src.getSheetByName(name);
      const to = sheet_(ss, name);
      let rows = [];
      if (from && from.getLastRow() > 1) {
        const width = from.getLastColumn();
        const vals = from.getRange(1, 1, from.getLastRow(), width).getValues();
        const srcHeaders = vals[0].map(String);
        const idx = headers.map(h => srcHeaders.indexOf(h));
        rows = vals.slice(1).filter(r => r.some(v => v !== '' && v !== null)).map(r =>
          // serverAt = teraz, aby si to klienti stiahli aj mimo úplnej synchronizácie
          headers.map((h, i) => (h === 'serverAt' ? now : idx[i] >= 0 ? r[idx[i]] : '')));
      }
      const n = to.getLastRow() - 1;
      if (n > 0) to.getRange(2, 1, n, headers.length).clearContent();
      if (rows.length) {
        const range = to.getRange(2, 1, rows.length, headers.length);
        range.setNumberFormat('@');
        range.setValues(rows);
      }
    });
    // Všetci klienti pri ďalšej synchronizácii zahodia lokálne dáta a stiahnu všetko.
    store.setProperty('PURGED_BEFORE', String(now + 1));
    store.setProperty('LAST_WRITE_AT', String(now + 1));
    return { ok: true, restoredFrom: b.name, backups: publicBackups_() };
  });
}
