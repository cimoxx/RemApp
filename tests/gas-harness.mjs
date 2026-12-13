// Spustí apps-script/Code.gs v Node s jednoduchými náhradami Google služieb.
// Hárky sú polia riadkov, Script Properties je objekt, tokeninfo vracia, čo test nastaví.
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

class Range {
  constructor(sheet, row, col, rows, cols) { Object.assign(this, { sheet, row, col, rows, cols }); }
  setValues(values) {
    values.forEach((r, i) => {
      const target = (this.sheet.data[this.row - 1 + i] ||= []);
      r.forEach((v, j) => { target[this.col - 1 + j] = typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v; });
    });
    return this;
  }
  getValues() {
    const out = [];
    for (let i = 0; i < this.rows; i++) {
      const r = this.sheet.data[this.row - 1 + i] || [];
      out.push(Array.from({ length: this.cols }, (_, j) => (r[this.col - 1 + j] ?? '')));
    }
    return out;
  }
  clearContent() {
    for (let i = 0; i < this.rows; i++) {
      const r = this.sheet.data[this.row - 1 + i];
      if (r) for (let j = 0; j < this.cols; j++) r[this.col - 1 + j] = '';
    }
    // orež prázdne riadky na konci, ako to robí getLastRow v Sheets
    while (this.sheet.data.length && this.sheet.data[this.sheet.data.length - 1].every(v => v === '' || v == null)) this.sheet.data.pop();
    return this;
  }
  setFontWeight() { return this; }
  setNumberFormat() { return this; }
}

class Sheet {
  constructor(name) { this.name = name; this.data = []; }
  getLastRow() { return this.data.length; }
  getMaxRows() { return 1000; }
  getLastColumn() { return Math.max(0, ...this.data.map(r => r.length)); }
  getRange(row, col, rows = 1, cols = 1) { return new Range(this, row, col, rows, cols); }
  setFrozenRows() {}
}

export function createBackend({ realTime = false } = {}) {
  const sheets = {};
  const props = {};
  const cache = {};
  const tokens = {}; // credential -> tokeninfo
  let clock = 1_700_000_000_000;
  let urlFetches = 0;
  const fcm = { sent: [], dead: new Set(), tokenRequests: 0 }; // simulovaný Firebase Cloud Messaging

  const makeSs = (id, sh) => ({
    getId: () => id,
    getSheetByName: n => sh[n] || null,
    insertSheet: n => (sh[n] = new Sheet(n))
  });
  const ss = makeSs('main', sheets);
  // simulovaný Google Drive: priečinky, kópie tabuľky (zálohy)
  const drive = { folders: new Map(), files: new Map(), spreadsheets: new Map([['main', ss]]), seq: 0 };
  const fileObj = f => ({
    getId: () => f.id, getName: () => f.name, getUrl: () => 'https://drive/' + f.id,
    getDateCreated: () => new Date(f.created), getDescription: () => f.desc, setDescription: d => { f.desc = d; },
    setTrashed: t => { f.trashed = t; }, isTrashed: () => f.trashed,
    makeCopy: (name, folder) => {
      const id = 'copy' + (++drive.seq);
      const copySheets = {};
      for (const [n, sh] of Object.entries(sheets)) { const c = new Sheet(n); c.data = sh.data.map(r => r.slice()); copySheets[n] = c; }
      drive.spreadsheets.set(id, makeSs(id, copySheets));
      const nf = { id, name, desc: '', trashed: false, created: (realTime ? Date.now() : clock) + drive.seq, folderId: folder.getId(), sheets: copySheets };
      drive.files.set(id, nf);
      return fileObj(nf);
    }
  });
  const folderObj = d => ({
    getId: () => d.id, getName: () => d.name, setName: n => { d.name = n; }, getUrl: () => 'https://drive/folder/' + d.id, isTrashed: () => d.trashed,
    getFilesByType: () => {
      const list = [...drive.files.values()].filter(f => f.folderId === d.id && !f.trashed);
      let i = 0;
      return { hasNext: () => i < list.length, next: () => fileObj(list[i++]) };
    }
  });
  const FakeDate = class extends Date {
    static now() { return realTime ? Date.now() : clock; }
  };
  const sandbox = {
    console,
    Date: FakeDate,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: id => drive.spreadsheets.get(id) || ss },
    MimeType: { GOOGLE_SHEETS: 'sheets' },
    DriveApp: {
      createFolder: name => { const d = { id: 'folder' + (++drive.seq), name, trashed: false }; drive.folders.set(d.id, d); return folderObj(d); },
      getFolderById: id => { const d = drive.folders.get(id); if (!d) throw new Error('not found'); return folderObj(d); },
      getFileById: id => fileObj(drive.files.get(id) || { id, name: 'RemApp – dáta', desc: '', trashed: false, created: 0 })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (k in props ? props[k] : null),
        getProperties: () => ({ ...props }),
        setProperty: (k, v) => { props[k] = String(v); },
        deleteProperty: k => { delete props[k]; }
      })
    },
    CacheService: {
      getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    UrlFetchApp: {
      fetchAll: reqs => reqs.map(r => {
        const body = JSON.parse(r.payload);
        const t = body.message.token;
        if (fcm.dead.has(t)) return { getResponseCode: () => 404, getContentText: () => '{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}' };
        fcm.sent.push({ token: t, data: body.message.data, headers: body.message.webpush.headers, auth: r.headers.Authorization });
        return { getResponseCode: () => 200, getContentText: () => '{"name":"projects/x/messages/1"}' };
      }),
      fetch: (url, opts) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          fcm.tokenRequests++;
          // Over podpis JWT verejným kľúčom zo service accountu (ako Google).
          const [h, c, sig] = String(opts.payload.assertion).split('.');
          const sa = JSON.parse(props.FCM_SERVICE_ACCOUNT);
          const okSig = crypto.createVerify('RSA-SHA256').update(h + '.' + c).verify(crypto.createPublicKey(sa.private_key), Buffer.from(sig, 'base64url'));
          const claim = JSON.parse(Buffer.from(c, 'base64url').toString('utf8'));
          if (!okSig || claim.iss !== sa.client_email || !/firebase\.messaging/.test(claim.scope)) {
            return { getResponseCode: () => 400, getContentText: () => '{"error":"invalid_grant"}' };
          }
          return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ access_token: 'at-' + fcm.tokenRequests, expires_in: 3600 }) };
        }
        urlFetches++;
        const cred = decodeURIComponent(url.split('id_token=')[1]);
        const info = tokens[cred];
        return { getResponseCode: () => (info ? 200 : 400), getContentText: () => JSON.stringify(info || { error: 'invalid_token' }) };
      }
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_a, text) => [...crypto.createHash('sha256').update(text, 'utf8').digest()].map(b => (b > 127 ? b - 256 : b)),
      DigestAlgorithm: { SHA_256: 'sha256' },
      newBlob: text => ({ getBytes: () => [...Buffer.from(String(text), 'utf8')] }),
      base64EncodeWebSafe: data => Buffer.from(typeof data === 'string' ? Buffer.from(data, 'utf8') : data.map(b => b & 0xff)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      computeRsaSha256Signature: (input, key) => [...crypto.createSign('RSA-SHA256').update(input).sign(key)],
      formatDate: (d, tz, fmt) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d),
      Charset: { UTF_8: 'utf8' }
    },
    ContentService: {
      createTextOutput: text => ({ text, setMimeType() { return this; } }),
      MimeType: { JSON: 'json' }
    },
    ScriptApp: {
      getProjectTriggers: () => [],
      newTrigger: () => { const b = { timeBased: () => b, everyWeeks: () => b, everyMinutes: () => b, everyDays: () => b, onWeekDay: () => b, atHour: () => b, create: () => b }; return b; },
      WeekDay: { MONDAY: 1 }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script/Code.gs'), 'utf8'), sandbox);

  const api = {
    sandbox, sheets, props, cache, fcm, drive,
    get urlFetches() { return urlFetches; },
    tick(ms = 1000) { clock += ms; return clock; },
    get now() { return clock; },
    setConfig({ clientId = 'test-client', allowed = [] } = {}) {
      props.CLIENT_ID = clientId;
      props.ALLOWED_EMAILS = allowed.join(', ');
    },
    /** Zapne FCM so skutočným (testovacím) RSA kľúčom, aby sa overil aj podpis JWT. */
    enableFcm() {
      const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      props.FCM_SERVICE_ACCOUNT = JSON.stringify({
        type: 'service_account', project_id: 'remapp-test', client_email: 'fcm@remapp-test.iam.gserviceaccount.com',
        private_key: privateKey.export({ type: 'pkcs8', format: 'pem' })
      });
    },
    setClock(ms) { clock = ms; },
    flush() { sandbox.flushNotifications(); },
    /** Zaregistruje Google ID token, ktorý „tokeninfo“ uzná. */
    googleToken(email, over = {}) {
      const cred = 'jwt-' + crypto.randomUUID();
      tokens[cred] = { aud: props.CLIENT_ID, iss: 'https://accounts.google.com', exp: String(Math.floor(FakeDate.now() / 1000) + 3600), email, email_verified: 'true', name: email.split('@')[0], ...over };
      return cred;
    },
    /** Raw POST ako z prehliadača; vráti JSON text aj rozparsovaný objekt. */
    post(body) {
      const out = sandbox.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } });
      return { text: out.text, json: JSON.parse(out.text) };
    },
    call(body) { return api.post(body).json; },
    login(email) {
      const r = api.call({ action: 'login', credential: api.googleToken(email) });
      if (!r.ok) throw new Error('login failed: ' + r.message);
      return r.token;
    }
  };
  return api;
}
