// End-to-end test v prehliadači: dvaja používatelia, skutočný Code.gs v harness ako backend,
// Google prihlásenie nahradené stubom. Overuje UI aj to, že súkromné dáta nikdy neprídu partnerovi.
//
// Spustenie (vyžaduje Playwright s Chromiom):  node tests/e2e/two-users.mjs [adresár-na-screenshoty]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createBackend } from '../gas-harness.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'remapp-e2e'));
const API_URL = 'https://script.google.com/macros/s/E2E/exec';
const A = 'ja@example.com';
const B = 'partner@example.com';
fs.mkdirSync(SHOTS, { recursive: true });

// --- kópia appky s testovacou konfiguráciou + statický server
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'remapp-site-'));
fs.cpSync(ROOT, SITE, { recursive: true, filter: src => !/[\\/](\.git|tests|tools)([\\/]|$)/.test(src.slice(ROOT.length)) });
fs.writeFileSync(path.join(SITE, 'js/config.js'), fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8')
  .replace(/export const API_URL = .*;/, `export const API_URL = '${API_URL}';`)
  .replace(/export const GOOGLE_CLIENT_ID = .*;/, "export const GOOGLE_CLIENT_ID = 'e2e-client.apps.googleusercontent.com';"));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = fs.existsSync(p) && fs.statSync(p).isDirectory() ? path.join(p, 'index.html') : p;
  if (!file.startsWith(SITE) || !fs.existsSync(file)) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://localhost:${server.address().port}/`;

const GIS_STUB = `
  window.google = { accounts: { id: {
    initialize(cfg) { window.__gis = cfg; },
    renderButton(el) {
      const b = document.createElement('button');
      b.id = 'fake-google'; b.textContent = 'Prihlásiť sa cez Google';
      b.onclick = () => window.__gis.callback({ credential: window.__TEST_CREDENTIAL });
      el.appendChild(b);
    },
    prompt() {}, disableAutoSelect() {}
  } } };`;

const be = createBackend({ realTime: true });
be.setConfig({ clientId: 'e2e-client.apps.googleusercontent.com', allowed: [A, B] });

const errors = [];
const browser = await chromium.launch();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function user(email, { dark = false } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    colorScheme: dark ? 'dark' : 'light',
    locale: 'sk-SK'
  });
  const bodies = [];
  await ctx.route('https://accounts.google.com/gsi/client', r => r.fulfill({ contentType: 'text/javascript', body: GIS_STUB }));
  await ctx.route(API_URL, r => {
    const out = be.post(r.request().postData());
    bodies.push(out.text);
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: out.text });
  });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await ctx.addInitScript(cred => { window.__TEST_CREDENTIAL = cred; }, be.googleToken(email));
  // Falošné rozpoznávanie reči: „povie“ text z window.__VOICE_TEXT.
  await ctx.addInitScript(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() {
        // __VOICE_STEPS = [[ms od začiatku, priebežný text], …] simuluje diktovanie s pauzami.
        const steps = window.__VOICE_STEPS || [[150, window.__VOICE_TEXT || '']];
        const t0 = Date.now();
        steps.forEach(([at, text], i) => setTimeout(() => {
          const r = [{ transcript: text }];
          r.isFinal = i === steps.length - 1;
          this.onresult && this.onresult({ resultIndex: 0, results: [r] });
          if (r.isFinal && !this.continuous) this.onend && this.onend();
        }, at));
        this._t0 = t0;
      }
      stop() { setTimeout(() => this.onend && this.onend(), 10); }
      abort() {}
    };
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${email}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/fonts|ERR_FAILED/.test(m.text())) errors.push(`${email}: ${m.text()}`); });
  await page.goto(BASE);
  await page.click('#fake-google');
  await page.waitForSelector('.brand-name');
  return { ctx, page, bodies, email };
}

async function synced(page) {
  await sleep(700); // debounce odoslania
  for (let i = 0; i < 3; i++) {
    const resp = page.waitForResponse(API_URL, { timeout: 15000 });
    await page.click('.sync-pill');
    await resp;
    await page.waitForFunction(() => document.querySelector('.sync-pill')?.dataset.state !== 'syncing', null, { timeout: 15000 });
    if (await page.getAttribute('.sync-pill', 'data-state') === 'ok') return;
  }
  throw new Error('synchronizácia neskončila stavom OK');
}

async function addItems(page, names) {
  for (const n of names) {
    await page.fill('#add-input', n);
    await page.press('#add-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#add-input').value === '');
  }
}

// Nastavenia: menu so skupinami, sekcia sa otvorí ťukom na riadok (podstránka #/settings/<kľúč>).
async function openSettings(page, key) {
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.waitForSelector('#settings-menu .menu-row');
  await page.click(`#settings-menu [data-go="${key}"]`);
  await page.waitForSelector(`[data-section="${key}"]:not([hidden])`);
}
const rowNames = page => page.$$eval('.item-row:not(.is-checked) .item-name', els => els.map(e => e.textContent));
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const step = msg => console.log('✓', msg);

try {
  // ---------------------------------------------------------------- A
  const a = await user(A);
  await page_ok(a.page);
  await synced(a.page);
  await shot(a.page, '01-home-empty');
  step('A: prihlásenie a prázdny stav');

  await a.page.click('[data-act=new]');
  await a.page.fill('[name=name]', 'Lidl');
  assert.equal(await a.page.isChecked('[name=shared]'), true);
  await a.page.click('text=Vytvoriť zoznam');
  await a.page.waitForSelector('#add-input');
  const t0 = Date.now();
  await addItems(a.page, ['mlieko', '2 rožky', 'banány', 'šampón', 'kuracie prsia']);
  step(`A: 5 položiek pridaných Enterom (${Date.now() - t0} ms spolu)`);
  // Zoskupené podľa oddelení v poradí obchodu, bez nadpisov (ikona je pri položke).
  assert.deepEqual(await a.page.$$eval('.group', els => els.map(e => e.getAttribute('aria-label'))),
    ['Ovocie a zelenina', 'Pečivo', 'Mliečne', 'Mäso a údeniny', 'Drogéria']);
  assert.deepEqual(await rowNames(a.page), ['Banány', 'Rožky', 'Mlieko', 'Kuracie prsia', 'Šampón']);
  assert.equal(await a.page.$$eval('.group-title:not(.group-title-done)', els => els.length), 0);
  assert.equal(await a.page.textContent('.item-row:has-text("Rožky") .item-qty'), '2 ks');
  step('A: položky sú zoskupené podľa oddelení, množstvo z „2 rožky“');

  // Potiahnutie doprava = kúpené (s animáciou), ikona oddelenia je vpravo od názvu.
  assert.equal(await a.page.textContent('.item-row:has-text("Mlieko") .item-content > .item-cat:last-child'), '🥛');
  const mbox = await a.page.locator('.item-row:has-text("Mlieko") .item-content').boundingBox();
  await a.page.mouse.move(mbox.x + 40, mbox.y + mbox.height / 2);
  await a.page.mouse.down();
  for (let i = 1; i <= 10; i++) await a.page.mouse.move(mbox.x + 40 + i * 25, mbox.y + mbox.height / 2);
  await a.page.mouse.up();
  await a.page.waitForSelector('.item-row.is-checked:has-text("Mlieko")');
  step('A: potiahnutie doprava označilo Mlieko ako kúpené → „V košíku“');
  await a.page.tap('.item-row:has-text("Mlieko") .check');
  await a.page.waitForSelector('.item-row:not(.is-checked):has-text("Mlieko")');
  await a.page.tap('.item-row:has-text("Mlieko") .check');
  await a.page.waitForSelector('.item-row.is-checked:has-text("Mlieko")');
  step('A: ťuk na krúžok vráti / odškrtne položku');

  const box = await a.page.locator('.item-row:has-text("Banány") .item-content').boundingBox();
  await a.page.mouse.move(box.x + box.width - 60, box.y + box.height / 2);
  await a.page.mouse.down();
  for (let i = 1; i <= 10; i++) await a.page.mouse.move(box.x + box.width - 60 - i * 25, box.y + box.height / 2);
  await a.page.mouse.up();
  await a.page.waitForSelector('.toast-action');
  assert.ok(!(await rowNames(a.page)).includes('Banány'));
  await a.page.click('.toast-action');
  await a.page.waitForSelector('.item-row:has-text("Banány")');
  step('A: swipe vľavo zmazal Banány, „Späť“ ich vrátil');

  await a.page.tap('.item-row:has-text("Rožky") .item-name');
  await a.page.fill('[name=note]', 'celozrnné');
  await sleep(350);
  await shot(a.page, '04-item-editor');
  await a.page.click('.sheet button[type=submit]');
  await a.page.waitForSelector('.item-row:has-text("Rožky") .item-note');
  step('A: ťuk na položku otvoril úpravu (poznámka)');

  const longBox = await a.page.locator('.item-row:has-text("Šampón") .item-content').boundingBox();
  await a.page.mouse.move(longBox.x + 80, longBox.y + 20);
  await a.page.mouse.down();
  await sleep(650);
  await a.page.mouse.up();
  await a.page.waitForSelector('.sheet [name=qty]');
  await a.page.click('.sheet [data-qty="2 ks"]');
  await a.page.click('.sheet button[type=submit]');
  await a.page.waitForSelector('.item-row:has-text("Šampón") .item-qty');
  step('A: dlhé podržanie otvorilo úpravu');

  await synced(a.page);
  await shot(a.page, '02-list-light');

  // Potiahnutie nadol = obnovenie (synchronizácia + toast „Aktuálne“)
  {
    const cdp = await a.ctx.newCDPSession(a.page);
    const top = await a.page.locator('#items').boundingBox();
    const x = top.x + top.width / 2, y = top.y + 20;
    const before = a.bodies.length;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 12; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + i * 20 }] });
      if (i === 12) await a.page.screenshot({ path: path.join(SHOTS, '02b-pull-to-refresh.png') });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await a.page.waitForSelector('.ptr.is-done'); // úspech = fajka v krúžku, bez toastu
    assert.equal(await a.page.$('.toast:has-text("Aktuálne")'), null);
    assert.ok(a.bodies.length > before, 'potiahnutie nadol spustilo synchronizáciu');
    step('A: potiahnutie nadol obnovilo zoznam');
  }

  // Hlasové zadávanie – režim „Najprv skontrolovať“ (predvolený)
  {
    const count = () => a.page.$$eval('.item-row:not(.is-checked)', els => els.length);
    const n0 = await count();
    await a.page.evaluate(() => { window.__VOICE_TEXT = 'dva rožky, kilo jabĺk a chlieb ukončiť'; });
    await a.page.click('[data-act=mic]');
    await a.page.waitForSelector('.sheet .voice-row');
    assert.deepEqual(await a.page.$$eval('.voice-name', els => els.map(e => e.value)), ['Rožky', 'jabĺk', 'chlieb']);
    assert.equal(await a.page.isChecked('.voice-row[data-i="0"] .voice-check'), false, 'Rožky už v zozname sú');
    await sleep(300);
    await shot(a.page, '07-voice-review');
    await a.page.uncheck('.voice-row[data-i="2"] .voice-check');
    await a.page.fill('.voice-row[data-i="1"] .voice-name', 'Jablká');
    await a.page.click('.sheet [data-act=ok]');
    await a.page.waitForSelector('.item-row:has-text("Jablká") .item-qty:has-text("1 kg")');
    assert.equal(await count(), n0 + 1);
    await a.page.click('.toast-action'); // Späť
    await a.page.waitForSelector('.item-row:has-text("Jablká")', { state: 'detached' });
    step('Hlas: kontrola rozpoznaných položiek, oprava názvu, pridanie a Späť');

    const listHash = await a.page.evaluate(() => location.hash);
    await openSettings(a.page, 'wake');
    assert.equal(await a.page.textContent('.topbar .title'), 'Obrazovka počas nákupu');
    await a.page.click('#wake-card label:has-text("V otvorenom zozname")');
    assert.equal(await a.page.isChecked('input[name=wake-mode][value=list]'), true);
    await a.page.locator('#wake-card').screenshot({ path: path.join(SHOTS, '08b-wake-settings.png') });
    await a.page.click('[data-act=back]');
    await a.page.waitForSelector('#settings-menu [data-go="wake"] .menu-sub:has-text("V otvorenom zozname")');
    await shot(a.page, '06-settings');
    await openSettings(a.page, 'voice');
    await a.page.click('#voice-card label:has-text("Pridať hneď")');
    assert.equal(await a.page.isChecked('input[name=voice-mode][value=direct]'), true);
    await sleep(300);
    await a.page.locator('#voice-card').screenshot({ path: path.join(SHOTS, '08-voice-settings.png') });
    await a.page.evaluate(h => { location.hash = h; }, listHash);
    await a.page.waitForSelector('[data-act=mic]');
    await a.page.evaluate(() => { window.__VOICE_TEXT = 'pol kila syra a potom chlieb a saloma'; });
    await a.page.click('[data-act=mic]');
    await a.page.waitForSelector('#voice-bar:not([hidden])');
    await sleep(1500);
    assert.equal(await a.page.$('.item-row:has-text("Syra")'), null, 'bez ukončenia sa ešte nepridáva');
    await a.page.click('[data-act=voice-stop]');
    await a.page.waitForSelector('.item-row:has-text("Syra") .item-qty:has-text("0,5 kg")');
    await a.page.waitForSelector('.item-row:has-text("Chlieb")');
    await a.page.waitForSelector('.item-row:has-text("Saláma")'); // „saloma“ sa automaticky opravilo
    assert.equal(await a.page.$('.sheet'), null, 'v režime „Pridať hneď“ sa nič nepotvrdzuje');
    await shot(a.page, '09-voice-direct');
    await a.page.click('.toast-action');
    await a.page.waitForSelector('.item-row:has-text("Chlieb")', { state: 'detached' });
    assert.equal(await count(), n0);
    step('Hlas: režim „Pridať hneď“, „saloma“ → Saláma, Späť vráti všetko');

    // Diktovanie bez „a“ a čiarok: krátka pauza medzi položkami ich rozdelí.
    await a.page.evaluate(() => {
      window.__VOICE_TEXT = '';
      window.__VOICE_STEPS = [[100, 'chle'], [250, 'chleba'], [1300, 'chleba šun'], [1450, 'chleba šunka'],
        [2500, 'chleba šunka sír'], [3500, 'chleba šunka sír paradajky'], [4600, 'chleba šunka sír paradajky paprika'], [5200, 'chleba šunka sír paradajky paprika to bude všetko']];
    });
    await a.page.click('[data-act=mic]');
    await a.page.waitForFunction(() => document.querySelector('#add-input').value === 'chleba, šunka, sír');
    await shot(a.page, '10-voice-dictation');
    await a.page.waitForSelector('.toast:has-text("pridané 5 položiek")', { timeout: 12000 });
    for (const n of ['Chleba', 'Šunka', 'Sír', 'Paradajky', 'Paprika']) await a.page.waitForSelector(`.item-row:has-text("${n}")`);
    await shot(a.page, '11-voice-dictation-added');
    await a.page.click('.toast-action');
    await a.page.waitForSelector('.item-row:has-text("Paprika")', { state: 'detached' });
    assert.equal(await count(), n0);
    await a.page.evaluate(() => { window.__VOICE_STEPS = null; });
    step('Hlas: diktovanie s pauzami → 5 samostatných položiek, ukončené frázou „to bude všetko“');
  }

  await a.page.evaluate(() => { location.hash = '#/'; });
  await a.page.click('[data-act=new]');
  await a.page.fill('[name=name]', 'Darček');
  await a.page.click('.sheet .switch');
  await a.page.click('text=Vytvoriť zoznam');
  await addItems(a.page, ['Prsteň zlatý']);
  await synced(a.page);
  await a.page.click('[data-act=back]');
  await a.page.waitForSelector('.list-card:has-text("Darček") .is-private');
  await shot(a.page, '03-home-lists');
  step('A: súkromný zoznam „Darček“ s položkou');

  // ---------------------------------------------------------------- B
  const b = await user(B, { dark: true });
  await synced(b.page);
  const bLists = await b.page.$$eval('.list-name', els => els.map(e => e.textContent));
  assert.deepEqual(bLists, ['Lidl']);
  for (const body of b.bodies) {
    for (const secret of ['Darček', 'Dar\\u010dek', 'Prste', 'prste']) assert.ok(!body.includes(secret), `B dostal „${secret}“ v odpovedi API`);
  }
  step(`B: vidí iba „Lidl“; ${b.bodies.length} odpovedí API neobsahuje nič zo súkromného zoznamu`);

  await b.page.click('.list-card:has-text("Lidl") [data-act=open]');
  await b.page.waitForSelector('.item-row:has-text("Rožky")');
  assert.equal(await b.page.textContent('.item-row:has-text("Rožky") .item-note'), 'celozrnné');
  await b.page.fill('#add-input', 'prs');
  await sleep(100);
  assert.equal(await b.page.isHidden('#suggest'), true, 'B nesmie dostať návrh zo súkromnej histórie');
  await b.page.fill('#add-input', 'kur');
  await sleep(100);
  assert.equal(await b.page.isHidden('#suggest'), true, 'položka, ktorá už v zozname čaká, sa nenavrhuje');
  await b.page.fill('#add-input', 'MLI');
  await b.page.waitForSelector('.suggest-row:has-text("Mlieko")');
  await b.page.fill('#add-input', '');
  await b.page.waitForSelector('.chip:has-text("Mlieko")');
  await b.page.tap('.chip:has-text("Mlieko")');
  await b.page.waitForSelector('.item-row:not(.is-checked):has-text("Mlieko")');
  step('B: návrhy zo spoločnej histórie, nie zo súkromnej; čip vrátil Mlieko z košíka');
  await addItems(b.page, ['jogurt']);
  await synced(b.page);
  await shot(b.page, '05-list-dark-partner');

  await b.page.click('[data-act=settings]');
  assert.equal(await b.page.$('.sheet [name=shared]'), null, 'partner nesmie vidieť prepínač zdieľania');
  await b.page.click('.sheet-close');
  step('B: v nastaveniach zoznamu nie je prepínač zdieľania');

  // ---------------------------------------------------------------- zdieľanie off/on
  await synced(a.page);
  await a.page.click('.list-card:has-text("Lidl") [data-act=open]');
  await a.page.waitForSelector('.item-row:has-text("Jogurt")');
  step('A: vidí jogurt od B');
  const before = b.bodies.length;
  await a.page.click('[data-act=settings]');
  await a.page.click('.sheet .switch');
  await a.page.click('.sheet button[type=submit]');
  await synced(a.page);

  await synced(b.page);
  await b.page.waitForSelector('.brand-name'); // partner bol z obrazovky zoznamu presmerovaný domov
  assert.equal(await b.page.$$eval('.list-name', els => els.length), 0);
  const revokeBody = b.bodies.slice(before).find(x => x.includes('"revoked":["'));
  assert.ok(revokeBody, 'B musí dostať revoked');
  assert.ok(!revokeBody.includes('Lidl') && !revokeBody.includes('Jogurt'));
  assert.equal(await b.page.evaluate(() => new Promise(res => {
    const r = indexedDB.open('remapp');
    r.onsuccess = () => { const q = r.result.transaction('items').objectStore('items').getAll(); q.onsuccess = () => res(q.result.length); };
  })), 0, 'po zrušení zdieľania nesmú ostať položky ani v IndexedDB partnera');
  step('B: po vypnutí zdieľania zoznam zmizol aj z IndexedDB, odpoveď obsahovala iba id');

  await a.page.click('[data-act=settings]');
  await a.page.click('.sheet .switch');
  await a.page.click('.sheet button[type=submit]');
  await synced(a.page);
  await synced(b.page);
  await b.page.click('.list-card:has-text("Lidl") [data-act=open]');
  await b.page.waitForSelector('.item-row');
  assert.deepEqual((await rowNames(b.page)).sort(), ['Banány', 'Jogurt', 'Kuracie prsia', 'Mlieko', 'Rožky', 'Šampón']);
  step('B: po opätovnom zdieľaní má zoznam so všetkými položkami');

  // ---------------------------------------------------------------- offline
  await a.ctx.setOffline(true);
  await addItems(a.page, ['offline položka']);
  await a.page.waitForFunction(() => ['offline', 'pending'].includes(document.querySelector('.sync-pill').dataset.state));
  await a.page.reload();
  await a.page.waitForSelector('.item-row:has-text("Offline položka")');
  step('A: offline pridanie + reload z cache service workera');
  await a.ctx.setOffline(false);
  await synced(a.page);
  await synced(b.page);
  await b.page.waitForSelector('.item-row:has-text("Offline položka")');
  step('B: dostal položku pridanú offline');

  // ---------------------------------------------------------------- iný (nenákupný) zoznam
  {
    await a.page.goto(BASE + '#/');
    await a.page.click('[data-act=new]');
    await a.page.fill('.sheet input[name=name]', 'Filmy');
    await a.page.click('.sheet .kind-opt:has-text("Filmy")');
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('#add-input');
    await addItems(a.page, ['Duna 2', 'Amélia', 'interstellar']);
    await a.page.waitForSelector('.item-row:has-text("Interstellar")');
    assert.equal(await a.page.$$eval('.item-cat', els => els.length), 0, 'bez ikon oddelení');
    assert.deepEqual(await rowNames(a.page), ['Duna 2', 'Amélia', 'Interstellar'], 'v poradí pridania, nie podľa oddelení');
    assert.equal(await a.page.isHidden('#chips'), true, 'bez čipov z histórie nákupov');
    await a.page.fill('#add-input', 'mli');
    await sleep(200);
    assert.equal(await a.page.isHidden('#suggest'), true, 'bez návrhov z nákupov');
    await a.page.fill('#add-input', '');
    await a.page.tap('.item-row:has-text("Amélia") .check');
    await a.page.waitForSelector('.group-title-done:has-text("Pozreté")');
    await a.page.tap('.item-row:has-text("Duna") .item-name');
    await a.page.waitForSelector('.sheet [name=name]');
    assert.equal(await a.page.$('.sheet [name=category]'), null, 'úprava bez oddelenia');
    await sleep(450); // dobehne animácia okna
    await a.page.click('.sheet .rating-opt:nth-of-type(4)');
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('.item-row:has-text("Duna") .item-stars');
    assert.equal(await a.page.textContent('.item-row:has-text("Duna") .item-stars'), '★★★★☆');
    await a.page.tap('.item-row:has-text("Duna") .item-name');
    await a.page.waitForSelector('.sheet [name=name]');
    await sleep(450); // dobehne animácia otvorenia
    if (await a.page.$('.sheet')) await a.page.keyboard.press('Escape');
    await a.page.waitForSelector('.sheet', { state: 'detached' });
    await synced(a.page);
    await shot(a.page, '15-other-list');
    assert.ok(!be.sheets.History.data.some(r => /Duna|Amélia|Interstellar/.test(String(r[2]))), 'do histórie sa nič neuložilo');
    step('Filmy: bez oddelení, čipov a návrhov, sekcia „Pozreté“, hodnotenie hviezdičkami, nič v histórii');
  }

  // ---------------------------------------------------------------- prepnutie na nenákupný zoznam
  {
    await a.page.goto(BASE + '#/');
    await a.page.click('[data-act=new]');
    await a.page.fill('.sheet input[name=name]', 'Výlet');
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('#add-input');
    await addItems(a.page, ['stan', 'spacák', 'mlieko']);
    await synced(a.page);
    const alive = name => be.sheets.History.data.some(r => r[2] === name && r[9] !== true && r[9] !== 'TRUE');
    assert.ok(alive('Stan') && alive('Spacák'), 'nákupný zoznam ukladá do histórie');
    await a.page.click('[data-act=settings]');
    await a.page.click('.sheet .kind-opt:has-text("Výlety")');
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('.toast:has-text("Z návrhov zmizli 2 položky")');
    await synced(a.page);
    assert.ok(!alive('Stan') && !alive('Spacák'), 'po prepnutí zmizli z histórie');
    assert.ok(alive('Mlieko'), 'Mlieko je aj v Lidli, ostáva');
    step('Prepnutie na nenákupný zoznam vymazalo jeho položky z návrhov (okrem tých z iných nákupných zoznamov)');
  }

  // ---------------------------------------------------------------- darčeky + kto čo pridal
  {
    await a.page.goto(BASE + '#/');
    await a.page.click('[data-act=new]');
    await a.page.fill('.sheet input[name=name]', 'Vianoce');
    await a.page.click('.sheet .kind-opt:has-text("Darčeky")');
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('#add-input');
    assert.equal(await a.page.getAttribute('#add-input', 'placeholder'), 'Pridať darček…');
    await addItems(a.page, ['lego']);
    await synced(a.page);
    await synced(b.page);
    await b.page.goto(BASE + '#/');
    await b.page.click('.list-card:has-text("Vianoce") [data-act=open]');
    await addItems(b.page, ['šál']);
    await synced(b.page);
    await synced(a.page);
    await a.page.waitForSelector('.item-row:has-text("Šál") .item-by');
    assert.equal(await a.page.textContent('.item-row:has-text("Šál") .item-by'), 'P', 'iniciála partnera');
    assert.equal(await a.page.$('.item-row:has-text("Lego") .item-by'), null, 'vlastná položka bez značky');
    await a.page.tap('.item-row:has-text("Lego") .item-name');
    await a.page.waitForSelector('.sheet [name=forWhom]');
    await sleep(450);
    assert.equal(await a.page.$('.sheet [name=qty]'), null, 'darček nemá množstvo');
    await a.page.fill('.sheet [name=forWhom]', 'Maťo');
    await a.page.fill('.sheet [name=price]', '24,90');
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('.item-row:has-text("Lego") .item-note:has-text("pre Maťo")');
    assert.match(await a.page.textContent('.item-row:has-text("Lego") .item-note'), /pre Maťo · 24,90 €/);
    assert.match(await a.page.textContent('#lt-sub'), /24,90 €/);
    await a.page.waitForSelector('.overlay', { state: 'detached' });
    await a.page.tap('.item-row:has-text("Šál") .item-name');
    await a.page.waitForSelector('.sheet .item-by-line');
    assert.match(await a.page.textContent('.sheet .item-by-line'), /Pridal\(a\) partner/);
    await sleep(450);
    await a.page.keyboard.press('Escape');
    await a.page.waitForSelector('.sheet', { state: 'detached' });
    await shot(a.page, '16-gifts');
    step('Darčeky: pre koho a cena, súčet v hlavičke, iniciála partnera pri jeho položke');
  }

  // ---------------------------------------------------------------- balenie na dovolenku
  {
    await a.page.goto(BASE + '#/');
    await a.page.click('[data-act=new]');
    await a.page.fill('.sheet input[name=name]', 'Chorvátsko');
    await a.page.click('.sheet .kind-opt:has-text("Balenie")');
    await a.page.waitForSelector('.sheet .packing-fields:not([hidden])');
    await a.page.click('.sheet .trip-grid .kind-opt:has-text("More")');
    await a.page.fill('.sheet [name=people]', 'Ja, Zuzka');
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('[data-act=template]');
    await shot(a.page, '19-packing-empty');
    await a.page.click('[data-act=template]');
    await a.page.waitForSelector('.toast:has-text("Šablóna: pridané 44 vecí")');
    const groups = await a.page.$$eval('.group:not(.group-done) .pack-title > span:first-child', els => els.map(e => e.textContent));
    assert.deepEqual(groups, ['Spoločné', 'Ja', 'Zuzka']);
    const plavky = await a.page.$$eval('.item-row .item-name', els => els.filter(e => e.textContent === 'Plavky').length);
    assert.equal(plavky, 2, 'plavky pre každého');
    // pridanie pre konkrétnu osobu + návrh z typu dovolenky
    await a.page.click('#chips [data-for="Zuzka"]');
    await a.page.fill('#add-input', 'Kniha');
    await a.page.press('#add-input', 'Enter');
    await a.page.waitForSelector('.group[aria-label="Zuzka"] .item-row:has-text("Kniha")');
    await a.page.fill('#add-input', 'Repel');
    await a.page.waitForSelector('#suggest .suggest-row:has-text("Repelent")');
    await a.page.fill('#add-input', 'Plav');
    await sleep(250);
    assert.equal(await a.page.$('#suggest:not([hidden]) .suggest-row:has-text("Plavky")'), null, 'Zuzka už plavky má – nenavrhuje');
    await a.page.fill('#add-input', '');
    // odškrtnúť niečo, potom „baliť znova“ a kópia na ďalšiu dovolenku
    await a.page.tap('.group[aria-label="Ja"] .item-row:has-text("Plavky") .check');
    await a.page.waitForSelector('.group-title-done:has-text("Zbalené")');
    assert.match(await a.page.textContent('.group[aria-label="Ja"] .pack-progress'), /^1\//);
    await shot(a.page, '20-packing');
    await a.page.click('[data-act=settings]');
    await a.page.click('.sheet [data-act=unpack]');
    await a.page.waitForSelector('.toast:has-text("Odznačené: 1")');
    await a.page.waitForSelector('.group-title-done', { state: 'detached' });
    await a.page.waitForSelector('.overlay', { state: 'detached' });
    await a.page.click('[data-act=settings]');
    await a.page.click('.sheet [data-act=duplicate]');
    await a.page.waitForSelector('#lt-name:has-text("Chorvátsko – kópia")');
    await a.page.waitForSelector('.group[aria-label="Zuzka"] .item-row:has-text("Kniha")');
    // nový zoznam rovnakého typu ponúkne „Ako minule“
    await a.page.goto(BASE + '#/');
    await a.page.waitForSelector('.overlay', { state: 'detached' }); // dozatváraný sheet nastavení (tiež má pole „name“)
    await a.page.click('[data-act=new]');
    await a.page.fill('.sheet:has-text("Nový zoznam") input[name=name]', 'Grécko');
    await a.page.click('.sheet .kind-opt:has-text("Balenie")');
    await a.page.waitForSelector('.sheet .packing-fields:not([hidden])');
    await a.page.click('.sheet .trip-grid .kind-opt:has-text("More")');
    await a.page.fill('.sheet [name=people]', 'Ja, Zuzka');
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('[data-act=from-past]');
    await a.page.click('[data-act=from-past]');
    await a.page.waitForSelector('.toast:has-text("Ako minule: pridané")');
    await a.page.waitForSelector('.group[aria-label="Zuzka"] .item-row:has-text("Kniha")');
    assert.ok(!be.sheets.History.data.some(r => r[2] === 'Kniha'), 'balenie sa neukladá do histórie nákupov');
    step('Balenie: typ dovolenky, osoby, šablóna, pridávanie pre osobu, návrhy, baliť znova, kópia, „Ako minule“');
  }

  // ---------------------------------------------------------------- import z Excelu (kopírovať → vložiť)
  {
    await a.page.goto(BASE + '#/');
    await a.page.click('.list-card:has-text("Lidl") [data-act=open]');
    await a.page.waitForSelector('#add-input');
    // vloženie viacriadkového textu do poľa otvorí import s náhľadom
    await a.page.focus('#add-input');
    await a.page.evaluate(text => {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      document.querySelector('#add-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, 'Položka\tPočet\tOddelenie\nMaslo\t2\tMliečne\nPivo\t6 ks\tNápoje\nPapriky\t3\t');
    await a.page.waitForSelector('.sheet .imp-row');
    await sleep(450);
    assert.equal(await a.page.isChecked('.sheet [name=header]'), true, 'hlavička rozpoznaná');
    assert.deepEqual(await a.page.$$eval('.sheet [data-col]', s => s.map(x => x.value)), ['name', 'qty', 'cat']);
    assert.equal(await a.page.textContent('.sheet [data-act=import]'), 'Pridať 3 položky');
    await a.page.locator('.sheet').screenshot({ path: path.join(SHOTS, '21-import.png') });
    await a.page.click('.sheet [data-act=import]');
    await a.page.waitForSelector('.toast:has-text("Z Excelu pridané: 3")');
    await a.page.waitForSelector('.item-row:has-text("Maslo") .item-qty:has-text("2 ks")');
    assert.ok(await a.page.$('.item-row:has-text("Pivo")'));
    // cez nastavenia zoznamu do balenia: nové meno pribudne medzi osoby
    await a.page.goto(BASE + '#/');
    await a.page.click('.list-card:has-text("Grécko") [data-act=open]');
    await a.page.click('[data-act=settings]');
    await a.page.click('.sheet [data-act=import]');
    await a.page.waitForSelector('.sheet [name=paste]');
    await sleep(450);
    await a.page.fill('.sheet [name=paste]', 'Vec\tKomu\nŠnorchel\tBabka\nKrém na tvár\tSpoločné');
    await a.page.waitForSelector('.sheet .imp-row');
    assert.match(await a.page.textContent('.sheet #imp-preview'), /pribudne: Babka/);
    await a.page.click('.sheet [data-act=import]');
    await a.page.waitForSelector('.group[aria-label="Babka"] .item-row:has-text("Šnorchel")');
    step('Import z Excelu: vloženie do poľa (hlavička, stĺpce, množstvo, oddelenie) a do balenia s novou osobou');
  }

  // ---------------------------------------------------------------- záložky, skupiny, archív, vyhľadávanie
  {
    await a.page.waitForSelector('.overlay', { state: 'detached' }); // dozatváraný sheet importu (vracia históriu)
    await a.page.goto(BASE + '#/');
    await a.page.waitForSelector('.home-tabs [data-tab="all"]');
    const tabs = await a.page.$$eval('.home-tabs .tab-chip', t => t.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    assert.ok(tabs.some(t => /^🎁 Darčeky 1$/.test(t)), tabs.join(' | '));
    assert.ok(tabs.some(t => /^🧳 Balenie 3$/.test(t)), tabs.join(' | '));
    await a.page.click('.home-tabs [data-tab="kind:gifts"]');
    assert.deepEqual(await a.page.$$eval('.list-card .list-name', n => n.map(x => x.textContent.trim())), ['🎁 Vianoce']);
    // nová skupina a priradenie zoznamu
    await a.page.click('.home-tabs [data-act=new-group]');
    await a.page.waitForSelector('.sheet [name=name]');
    await sleep(450);
    await a.page.fill('.sheet [name=name]', 'Dovolenky');
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('.home-tabs .tab-chip.is-on:has-text("Dovolenky")');
    await a.page.waitForSelector('.state-title:has-text("Skupina je prázdna")');
    await a.page.click('.home-tabs [data-tab="all"]');
    await a.page.click('.list-card:has-text("Grécko") [data-act=open]');
    await a.page.click('[data-act=settings]');
    await a.page.waitForSelector('.sheet [name=group]');
    await sleep(450);
    await a.page.selectOption('.sheet [name=group]', { label: 'Dovolenky' });
    await a.page.click('.sheet button[type=submit]');
    await a.page.waitForSelector('.overlay', { state: 'detached' });
    // archivovať kópiu
    await a.page.goto(BASE + '#/');
    await a.page.click('.list-card:has-text("Chorvátsko – kópia") [data-act=open]');
    await a.page.click('[data-act=settings]');
    await a.page.click('.sheet [data-act=archive]');
    await a.page.waitForSelector('.toast:has-text("Zoznam je v archíve")');
    await a.page.waitForSelector('.home-tabs');
    assert.equal(await a.page.$('.list-card:has-text("Chorvátsko – kópia")'), null, 'archivovaný zmizol z Všetko');
    await a.page.click('.home-tabs .tab-chip:has-text("Dovolenky")');
    assert.deepEqual(await a.page.$$eval('.list-card .list-name', n => n.map(x => x.textContent.trim())), ['🏖️ Grécko']);
    await a.page.click('.home-tabs [data-tab="archive"]');
    await a.page.waitForSelector('.list-card.is-archived:has-text("Chorvátsko – kópia")');
    await shot(a.page, '22-archive');
    // vyhľadávanie naprieč zoznamami (aj v archíve)
    await a.page.click('[data-act=search]');
    await a.page.fill('#home-search', 'kniha');
    await a.page.waitForSelector('.search-row');
    const where = await a.page.$$eval('.search-row .search-where', w => w.map(x => x.textContent));
    assert.ok(where.some(w => /Chorvátsko – kópia · archív/.test(w)), where.join(' | '));
    await shot(a.page, '23-search');
    await a.page.click('.search-row:has-text("Grécko")');
    await a.page.waitForSelector('#lt-name:has-text("Grécko")');
    // späť: vrátiť z archívu, záložka Všetko
    await a.page.goto(BASE + '#/');
    await a.page.click('.home-tabs [data-tab="archive"]');
    await a.page.click('.list-card:has-text("Chorvátsko – kópia") [data-act=unarchive]');
    await a.page.waitForSelector('.toast:has-text("späť v prehľade")');
    await a.page.click('.home-tabs [data-tab="all"]');
    await a.page.waitForSelector('.list-card:has-text("Chorvátsko – kópia")');
    step('Prehľad: záložky podľa typu, vlastná skupina, archív a vyhľadávanie v zoznamoch aj položkách');
  }

  // ---------------------------------------------------------------- skratky na ikone a zdieľanie do appky
  {
    await a.page.goto(BASE + '#/last');
    await a.page.waitForSelector('#lt-name');
    assert.equal(await a.page.textContent('#lt-name'), 'Grécko', '#/last otvorí posledný zoznam');
    await a.page.goto(BASE + '#/new');
    await a.page.waitForSelector('.sheet input[name=name]');
    assert.equal(await a.page.evaluate(() => location.hash), '#/');
    await sleep(450);
    await a.page.keyboard.press('Escape');
    step('Skratky: #/last otvorí posledný zoznam, #/new formulár nového zoznamu');

    await a.page.goto(BASE + '?title=Recept&text=' + encodeURIComponent('- 2 vajcia\n- 500 g múka\n- cukor') + '#/');
    await a.page.waitForSelector('.sheet .share-row');
    await sleep(450);
    assert.equal(await a.page.evaluate(() => location.search), '', 'parametre zmiznú z adresy');
    assert.equal(await a.page.$$eval('.sheet .share-row', r => r.length), 4);
    await a.page.click('.sheet .share-row:has(.voice-name[value="Recept"]) .voice-check');
    await a.page.click('.sheet #share-lists .chip:has-text("Lidl")');
    await a.page.click('.sheet [data-act=ok]');
    await a.page.waitForSelector('#lt-name:has-text("Lidl")');
    await a.page.waitForSelector('.item-row:has-text("Múka")');
    assert.ok(await a.page.$('.item-row:has-text("Cukor")'));
    assert.equal(await a.page.$('.item-row:has-text("Recept")'), null);
    step('Zdieľanie do RemApp: recept sa rozdelil na položky a pridal do vybraného zoznamu');
  }

  // ---------------------------------------------------------------- prehľad nákupov a záloha
  {
    await openSettings(a.page, 'stats');
    await a.page.waitForSelector('#stats .bar-row');
    assert.ok(await a.page.$$eval('#stats .bar-row', r => r.length) >= 3);
    await a.page.locator('[data-section="stats"]').screenshot({ path: path.join(SHOTS, '17-stats.png') });
    await openSettings(a.page, 'backup');
    const [dl] = await Promise.all([a.page.waitForEvent('download'), a.page.click('[data-act=backup-json]')]);
    const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    assert.equal(data.app, 'Zoznamy');
    assert.ok(data.lists.some(l => l.name === 'Vianoce' && l.items.some(i => i.name === 'Lego')));
    // online záloha v Google Drive (A je správca – prvý v ALLOWED_EMAILS)
    await a.page.waitForSelector('#backup-online [data-bk=now]');
    await a.page.click('#backup-online [data-freq=weekly]');
    await a.page.waitForSelector('#backup-online [data-freq=weekly].is-on');
    await a.page.click('#backup-online [data-bk=now]');
    await a.page.waitForSelector('#backup-online .bk-row');
    // po zálohe zmeniť zoznam, potom obnoviť
    const listsBefore = be.sheets.Lists.data.length;
    await a.page.locator('[data-section="backup"]').screenshot({ path: path.join(SHOTS, '18-backup.png') });
    await a.page.click('#backup-online [data-restore]');
    await a.page.click('.overlay-dialog [data-act=ok]');
    await a.page.waitForSelector('.toast:has-text("Obnovené zo zálohy")');
    assert.equal(be.sheets.Lists.data.length, listsBefore);
    assert.equal(await a.page.$$eval('#backup-online .bk-row', r => r.length), 2, 'pribudla záloha „pred obnovou“');
    await openSettings(b.page, 'backup');
    await b.page.waitForSelector('#backup-online .info-row:has-text("spravuje")');
    step('Prehľad nákupov, záloha do súboru a online zálohy v Google Drive (nastavenie, záloha, obnova, partner bez správy)');
  }

  // ---------------------------------------------------------------- nastavenia
  await openSettings(a.page, 'history');
  await a.page.waitForSelector('.hist-row');
  await shot(a.page, '06b-settings-history');
  const histA = await a.page.$$eval('.hist-name', els => els.map(e => e.textContent));
  assert.ok(histA.includes('Prsteň zlatý'));
  await a.page.click('.hist-row:has-text("Banány") [data-del]');
  await synced(a.page);
  await openSettings(b.page, 'history');
  await synced(b.page);
  const histB = await b.page.$$eval('.hist-name', els => els.map(e => e.textContent));
  assert.ok(!histB.includes('Banány') && !histB.includes('Prsteň zlatý'));
  step('Nastavenia: zmazanie z histórie sa prenieslo, súkromná história B nevidí');

  // ---------------------------------------------------------------- skryté zoznamy
  {
    await a.page.goto(BASE + '#/');
    await a.page.click('.list-card:has-text("Darček") [data-act=open]');
    await a.page.click('[data-act=settings]');
    await a.page.click('.sheet .toggle-row:has-text("Skryť zoznam") .switch');
    await a.page.click('.sheet button:has-text("Uložiť")');
    await a.page.waitForSelector('.sheet [name=pin2]');
    await a.page.fill('.sheet [name=pin]', '1234');
    await a.page.fill('.sheet [name=pin2]', '1243');
    await a.page.click('.sheet button:has-text("Uložiť PIN")');
    await a.page.waitForSelector('.sheet .form-error:has-text("nezhodujú")');
    await a.page.fill('.sheet [name=pin2]', '1234');
    await a.page.click('.sheet button:has-text("Uložiť PIN")');
    await a.page.waitForSelector('.toast:has-text("Zoznam je skrytý")');
    await synced(a.page);
    await a.page.click('[data-act=back]');
    // práve odomknuté: zoznam je v sekcii „Skryté zoznamy“
    await a.page.waitForSelector('.cards-hidden .list-card:has-text("Darček")');
    await shot(a.page, '12-hidden-unlocked');
    await a.page.click('[data-act=lock-hidden]');
    await a.page.waitForSelector('.list-card:has-text("Darček")', { state: 'detached' });
    assert.equal(await a.page.$('.section-hidden'), null, 'po zamknutí žiadna stopa');
    await shot(a.page, '13-hidden-locked');
    // návrhy v inom zozname neukazujú položky zo skrytého zoznamu
    await a.page.click('.list-card:has-text("Lidl") [data-act=open]');
    await a.page.fill('#add-input', 'prst');
    await sleep(200);
    assert.equal(await a.page.$('.suggest-item:has-text("Prsteň"), [role=option]:has-text("Prsteň")'), null, 'návrh zo skrytého zoznamu');
    await a.page.fill('#add-input', '');
    await a.page.click('[data-act=back]');
    // priamy odkaz na skrytý zoznam pýta PIN
    const darcekId = await a.page.evaluate(async () => {
      const req = indexedDB.open('remapp');
      const db = await new Promise(r => { req.onsuccess = () => r(req.result); });
      const all = await new Promise(r => { const g = db.transaction('lists').objectStore('lists').getAll(); g.onsuccess = () => r(g.result); });
      return all.find(l => l.name === 'Darček').id;
    });
    await a.page.evaluate(id => { location.hash = '#/list/' + id; }, darcekId);
    await a.page.waitForSelector('.sheet [name=pin]');
    await a.page.click('.sheet .sheet-close');
    await a.page.waitForFunction(() => location.hash === '#/' || location.hash === '');
    await a.page.waitForSelector('.brand-name');
    // podržanie loga → PIN
    const box = await a.page.locator('.brand').boundingBox();
    await a.page.mouse.move(box.x + 20, box.y + box.height / 2);
    await a.page.mouse.down();
    await sleep(900);
    await a.page.mouse.up();
    await a.page.waitForSelector('.sheet [name=pin]');
    await a.page.fill('.sheet [name=pin]', '0000');
    await a.page.click('.sheet button:has-text("Odomknúť")');
    await a.page.waitForSelector('.sheet .form-error:has-text("Nesprávny PIN")');
    await shot(a.page, '14-hidden-pin');
    await a.page.fill('.sheet [name=pin]', '1234');
    await a.page.click('.sheet button:has-text("Odomknúť")');
    await a.page.waitForSelector('.cards-hidden .list-card:has-text("Darček")');
    await a.page.click('.cards-hidden .list-card:has-text("Darček") [data-act=open]');
    await a.page.waitForSelector('.item-row:has-text("Prsteň zlatý")');
    // PIN je synchronizovaný cez server: po reloade (zamknuté) platí ten istý
    await a.page.reload();
    await a.page.waitForSelector('.sheet [name=pin]');
    await a.page.fill('.sheet [name=pin]', '1234');
    await a.page.click('.sheet button:has-text("Odomknúť")');
    await a.page.waitForSelector('.item-row:has-text("Prsteň zlatý")');
    step('Skryté zoznamy: PIN, zmiznutie z prehľadu, návrhy, priamy odkaz, podržanie loga');
  }

  // ---------------------------------------------------------------- úvodná obrazovka
  {
    await openSettings(a.page, 'start');
    await a.page.check('[name=start-mode][value=list]', { force: true });
    const lidlId = await a.page.evaluate(async () => (await import('./js/store.js')).sortedLists().find(l => l.name === 'Lidl').id);
    await a.page.selectOption('[name=start-list]', lidlId);
    await synced(a.page);
    await shot(a.page, '26-start-screen');
    await a.page.goto(BASE + '#/');
    await a.page.reload();
    await a.page.waitForSelector('.list-top, .item-row');
    assert.equal(await a.page.evaluate(() => location.hash), `#/list/${lidlId}`, 'po otvorení appky je zoznam Lidl');
    await a.page.goBack();
    await a.page.waitForSelector('.home-tabs');
    assert.equal(await a.page.evaluate(() => location.hash), '#/', '„Späť“ vedie na prehľad');
    // skratka/odkaz na iný cieľ má prednosť
    await a.page.goto(BASE + '#/settings');
    await a.page.reload();
    await a.page.waitForSelector('.settings');
    assert.equal(await a.page.evaluate(() => location.hash), '#/settings');
    await openSettings(a.page, 'start');
    await a.page.check('[name=start-mode][value=home]', { force: true });
    await synced(a.page);
    step('Úvodná obrazovka: vybraný zoznam sa otvorí po spustení, „Späť“ ide na prehľad, odkaz má prednosť');
  }

  // ---------------------------------------------------------------- nastavenia k účtu
  {
    await openSettings(a.page, 'voice');
    await a.page.check('[name=voice-mode][value=direct]', { force: true });
    await a.page.check('[name=voice-pause][value=long]', { force: true });
    // vzhľad: ružová, vždy tmavý
    await openSettings(a.page, 'look');
    await a.page.check('[name=skin][value=pink]', { force: true });
    await a.page.check('[name=theme-mode][value=dark]', { force: true });
    await a.page.waitForFunction(() => document.documentElement.dataset.skin === 'pink' && document.documentElement.dataset.mode === 'dark');
    await shot(a.page, '25-look-settings');
    const hasWake = await a.page.evaluate(() => 'wakeLock' in navigator);
    if (hasWake) {
      await openSettings(a.page, 'wake');
      await a.page.check('[name=wake-mode][value=list]', { force: true });
    }
    // tip gest: A ho zavrie „Rozumiem“
    await a.page.evaluate(() => { location.hash = '#/'; });
    await a.page.click('.list-card:has-text("Lidl") [data-act=open]');
    await a.page.click('.tip-card [data-act=tip-ok]');
    await a.page.waitForSelector('.tip-card', { state: 'detached' });
    await synced(a.page);
    // Nastavenie, ktoré kedysi starší backend zahodil: je iba v lokálnej databáze, nie na serveri ani v outboxe.
    await a.page.evaluate(() => new Promise(res => {
      const req = indexedDB.open('remapp');
      req.onsuccess = () => {
        const tx = req.result.transaction('prefs', 'readwrite');
        tx.objectStore('prefs').put({ key: 'ui.lostSetting', value: '"zachránené"', updatedAt: Date.now() });
        tx.oncomplete = res;
      };
    }));
    await a.page.reload();
    await a.page.waitForSelector('.brand-name, .topbar');
    await a.page.waitForFunction(() => document.querySelector('.sync-pill')?.dataset.state === 'ok', null, { timeout: 15000 });
    await synced(a.page);
    await openSettings(a.page, 'sync');
    assert.ok(/server v\d/.test(await a.page.textContent('#sync-info')), 'verzia servera v nastaveniach');
    assert.equal(await a.page.$('.sync-warn'), null, 'aktuálny backend – bez varovania');
    // B má svoje nastavenia, nie A
    await openSettings(b.page, 'voice');
    await synced(b.page);
    assert.ok(await b.page.isChecked('[name=voice-pause][value=medium]'), 'B má predvolenú pauzu');
    assert.equal(await b.page.evaluate(() => document.documentElement.dataset.skin), 'azure', 'B má svoju farbu');
    await b.ctx.close(); // tretí prehliadač by sa do pamäte nezmestil
    await a.ctx.close();
    // „nové zariadenie“: čistý prehliadač, prázdny localStorage aj IndexedDB
    const a2 = await user(A);
    await synced(a2.page);
    await a2.page.waitForFunction(() => document.documentElement.dataset.skin === 'pink' && document.documentElement.dataset.mode === 'dark', null, { timeout: 5000 });
    const ls = await a2.page.evaluate(() => Object.keys(localStorage).filter(k => /voice|keep_awake|tip_/.test(k)));
    assert.deepEqual(ls, [], 'nové zariadenie nemá nič lokálne');
    assert.equal(await a2.page.evaluate(async () => (await import('./js/store.js')).getPref('ui.lostSetting')), 'zachránené', 'zahodené nastavenie sa doplnilo na server');
    await openSettings(a2.page, 'voice');
    assert.ok(await a2.page.isChecked('[name=voice-mode][value=direct]'), 'režim hlasu z účtu');
    assert.ok(await a2.page.isChecked('[name=voice-pause][value=long]'), 'pauza z účtu');
    if (hasWake) {
      await openSettings(a2.page, 'wake');
      assert.ok(await a2.page.isChecked('[name=wake-mode][value=list]'), 'obrazovka z účtu');
    }
    // videný tip gest sa neukáže znova
    await a2.page.evaluate(() => { location.hash = '#/'; });
    await a2.page.click('.list-card:has-text("Lidl") [data-act=open]');
    await a2.page.waitForSelector('.item-row');
    await sleep(300);
    assert.ok(!(await a2.page.$('.tip-card:has-text("Potiahni položku")')), 'tip už bol videný na inom zariadení');
    await shot(a2.page, '24-settings-new-device');
    await a2.ctx.close();
    step(`Nastavenia k účtu: hlas, pauza${hasWake ? ', obrazovka' : ''}, tipy aj kedysi zahodené nastavenie sa dotiahli na nové zariadenie, partnerovi nie`);
  }

  assert.deepEqual(errors, []);
  console.log(`\nVšetko OK. Screenshoty: ${SHOTS}`);
} catch (err) {
  console.error('\n✗', err.message);
  // screenshot každého otvoreného prehliadača pri chybe
  let n = 0;
  for (const c of browser.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: path.join(SHOTS, `fail-${n++}.png`) }).catch(() => {});
  if (errors.length) console.error('Chyby v konzole:', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
  fs.rmSync(SITE, { recursive: true, force: true });
}

async function page_ok(page) {
  assert.equal(await page.isVisible('#auth-screen'), false);
}
