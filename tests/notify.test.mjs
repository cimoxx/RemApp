// Testy push notifikácií: fronta, zlučovanie, súkromie, nastavenia, tichý režim, mŕtve tokeny.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createBackend } from './gas-harness.mjs';

const A = 'ja@example.com';
const B = 'partner@example.com';
const id = () => crypto.randomUUID();
const TOK_A = 'fcm-token-A-' + 'a'.repeat(40);
const TOK_B = 'fcm-token-B-' + 'b'.repeat(40);
const NOON = Date.UTC(2026, 11, 11, 11, 0, 0); // 12:00 v Bratislave
const NIGHT = Date.UTC(2026, 11, 11, 22, 30, 0); // 23:30 v Bratislave

function setup({ clock = NOON } = {}) {
  const be = createBackend();
  be.setConfig({ allowed: [A, B] });
  be.enableFcm();
  be.setClock(clock);
  const ta = be.login(A);
  const tb = be.login(B);
  const call = (token, action, extra = {}) => be.call({ action, token, ...extra });
  const sync = (token, changes = {}) => {
    be.tick(1000);
    const r = be.call({ action: 'sync', token, since: 0, changes });
    assert.equal(r.ok, true, r.message);
    return r;
  };
  assert.equal(call(ta, 'registerDevice', { fcmToken: TOK_A, platform: 'android' }).ok, true);
  assert.equal(call(tb, 'registerDevice', { fcmToken: TOK_B, platform: 'ios' }).ok, true);
  const later = (ms = 61_000) => { be.tick(ms); be.flush(); };
  const sentTo = tok => be.fcm.sent.filter(m => m.token === tok);
  return { be, ta, tb, call, sync, later, sentTo };
}

const list = (over = {}) => ({ id: id(), name: 'Lidl', shared: true, createdAt: 1, updatedAt: NOON, ...over });
const item = (listId, name, over = {}) => ({ id: id(), listId, name, qty: '', note: '', category: 'ine', checked: false, order: 1, createdAt: 1, updatedAt: NOON + 10_000, ...over });

test('viac pridaných položiek = jedna notifikácia pre druhého, autor nedostane nič', () => {
  const { ta, sync, later, sentTo, be } = setup();
  const L = list();
  sync(ta, { lists: [L] });
  sync(ta, { items: [item(L.id, 'Mlieko'), item(L.id, 'Chlieb')] });
  sync(ta, { items: [item(L.id, 'Vajcia')] });
  be.tick(30_000);
  be.flush();
  assert.equal(be.fcm.sent.length, 0, 'počas písania sa ešte nič neposiela');
  later();
  const toB = sentTo(TOK_B).filter(m => m.data.type === 'add');
  assert.equal(toB.length, 1);
  assert.equal(toB[0].data.count, '3');
  assert.deepEqual(JSON.parse(toB[0].data.names), ['Mlieko', 'Chlieb', 'Vajcia']);
  assert.equal(toB[0].data.listName, 'Lidl');
  assert.equal(toB[0].data.actor, 'ja', 'meno z Google profilu');
  assert.match(toB[0].auth, /^Bearer at-/);
  assert.equal(sentTo(TOK_A).length, 0);
  for (const v of Object.values(toB[0].data)) assert.equal(typeof v, 'string', 'FCM data musia byť reťazce');
  later();
  assert.equal(be.fcm.sent.length, 2, 'fronta sa po odoslaní vyprázdni (+1 = share pri vytvorení)');
  assert.equal(be.props.NOTIFY_PENDING, undefined);
});

test('súkromný zoznam nikdy neposiela notifikácie', () => {
  const { ta, sync, later, be } = setup();
  const L = list({ shared: false });
  sync(ta, { lists: [L] });
  sync(ta, { items: [item(L.id, 'Darček pre Zuzku')] });
  later(5 * 60_000);
  assert.equal(be.fcm.sent.length, 0);
  assert.ok(!be.sheets.Queue || be.sheets.Queue.getLastRow() <= 1, 'do fronty sa nič nezapísalo');
});

test('položka zmazaná alebo odškrtnutá pred odoslaním vypadne', () => {
  const { ta, sync, later, sentTo } = setup();
  const L = list();
  sync(ta, { lists: [L] });
  const a = item(L.id, 'Omyl'), b = item(L.id, 'Syr'), c = item(L.id, 'Maslo');
  sync(ta, { items: [a, b, c] });
  sync(ta, { items: [{ ...a, deleted: true, updatedAt: a.updatedAt + 1000 }, { ...b, checked: true, updatedAt: b.updatedAt + 1000 }] });
  later();
  const add = sentTo(TOK_B).find(m => m.data.type === 'add');
  assert.equal(add.data.count, '1');
  assert.deepEqual(JSON.parse(add.data.names), ['Maslo']);
});

test('dokončený nákup: posledná odškrtnutá položka', () => {
  const { ta, tb, sync, later, sentTo, be } = setup();
  const L = list();
  const a = item(L.id, 'Mlieko'), b = item(L.id, 'Chlieb');
  sync(ta, { lists: [L], items: [a, b] });
  later();
  be.fcm.sent.length = 0;
  sync(tb, { items: [{ ...a, checked: true, updatedAt: be.now + 1 }] });
  later();
  assert.equal(be.fcm.sent.length, 0, 'jedna odškrtnutá z dvoch = nič');
  sync(tb, { items: [{ ...b, checked: true, updatedAt: be.now + 1 }] });
  later();
  const done = sentTo(TOK_A).filter(m => m.data.type === 'done');
  assert.equal(done.length, 1);
  assert.equal(done[0].data.count, '2');
  assert.equal(sentTo(TOK_B).length, 0, 'autor dokončenia nedostane nič');
});

test('zdieľanie existujúceho zoznamu upozorní partnera', () => {
  const { ta, sync, later, sentTo, be } = setup();
  const L = list({ shared: false, name: 'Chata' });
  sync(ta, { lists: [L] });
  sync(ta, { lists: [{ ...L, shared: true, updatedAt: be.now + 1 }] });
  later();
  const share = sentTo(TOK_B).filter(m => m.data.type === 'share');
  assert.equal(share.length, 1);
  assert.equal(share[0].data.listName, 'Chata');
});

test('vypnutý typ udalosti a stlmený zoznam sa neposielajú', () => {
  const { ta, tb, sync, later, be } = setup();
  const L1 = list({ name: 'Lidl' }), L2 = list({ name: 'Kaufland' });
  sync(tb, { prefs: [{ key: 'notify', value: JSON.stringify({ share: false, muted: [L2.id] }), updatedAt: be.now }] });
  sync(ta, { lists: [L1, L2] });
  sync(ta, { items: [item(L1.id, 'Mlieko'), item(L2.id, 'Pivo')] });
  later();
  const types = be.fcm.sent.map(m => m.data.type + ':' + m.data.listName);
  assert.deepEqual(types, ['add:Lidl']);
});

test('tichý režim notifikácie podrží a ráno ich pošle naraz', () => {
  const { ta, sync, later, sentTo, be } = setup({ clock: NIGHT });
  const L = list();
  sync(ta, { lists: [L], items: [item(L.id, 'Rožky'), item(L.id, 'Káva')] });
  later(5 * 60_000);
  assert.equal(be.fcm.sent.length, 0, 'v noci nič');
  be.setClock(Date.UTC(2026, 11, 12, 6, 5, 0)); // 7:05
  be.flush();
  const add = sentTo(TOK_B).find(m => m.data.type === 'add');
  assert.equal(add.data.count, '2');
});

test('meno a rod z nastavení, partnerove notifikácie idú len partnerovi', () => {
  const { ta, tb, sync, later, sentTo, be } = setup();
  sync(tb, { prefs: [{ key: 'profile', value: JSON.stringify({ name: 'Zuzka', gender: 'f' }), updatedAt: be.now }] });
  const L = list();
  sync(ta, { lists: [L] });
  later();
  be.fcm.sent.length = 0;
  sync(tb, { items: [item(L.id, 'Jogurt', { updatedAt: be.now + 1 })] });
  later();
  const m = sentTo(TOK_A)[0];
  assert.equal(m.data.actor, 'Zuzka');
  assert.equal(m.data.gender, 'f');
  assert.equal(sentTo(TOK_B).length, 0);
});

test('mŕtvy token sa vypne, odregistrácia a cudzí token', () => {
  const { ta, tb, call, sync, later, be } = setup();
  be.fcm.dead.add(TOK_B);
  const L = list();
  sync(ta, { lists: [L], items: [item(L.id, 'Mlieko')] });
  later();
  const devB = be.sheets.Devices.data.find(r => r[0] === TOK_B);
  assert.equal(devB[3], false, 'UNREGISTERED token je vypnutý');
  // Partner nemôže odregistrovať moje zariadenie.
  call(tb, 'unregisterDevice', { fcmToken: TOK_A });
  assert.equal(be.sheets.Devices.data.find(r => r[0] === TOK_A)[3], true);
  call(ta, 'unregisterDevice', { fcmToken: TOK_A });
  assert.equal(be.sheets.Devices.data.find(r => r[0] === TOK_A)[3], false);
  assert.equal(call(ta, 'registerDevice', { fcmToken: 'x<script>' }).code, 'bad_request');
});

test('tokeny zariadení sa nikdy neposielajú v sync odpovedi', () => {
  const { ta, be } = setup();
  const raw = be.post({ action: 'sync', token: ta, since: 0 }).text;
  assert.ok(!raw.includes(TOK_A) && !raw.includes(TOK_B));
});

test('skúšobná notifikácia ide iba na moje zariadenia', () => {
  const { ta, call, sentTo } = setup();
  const r = call(ta, 'testNotification');
  assert.equal(r.ok, true, r.message);
  assert.equal(sentTo(TOK_A).length, 1);
  assert.equal(sentTo(TOK_A)[0].data.type, 'test');
  assert.equal(sentTo(TOK_B).length, 0);
});

test('bez FCM_SERVICE_ACCOUNT sa nič nezapisuje do fronty a registrácia vráti not_configured', () => {
  const be = createBackend();
  be.setConfig({ allowed: [A, B] });
  be.setClock(NOON);
  const ta = be.login(A);
  assert.equal(be.call({ action: 'registerDevice', token: ta, fcmToken: TOK_A }).code, 'not_configured');
  const L = list();
  be.call({ action: 'sync', token: ta, since: 0, changes: { lists: [L], items: [item(L.id, 'Mlieko')] } });
  assert.equal(be.props.NOTIFY_PENDING, undefined);
  be.flush();
});

test('JWT pre Firebase je podpísaný kľúčom service accountu', () => {
  const { ta, sync, later, be } = setup();
  const L = list();
  sync(ta, { lists: [L], items: [item(L.id, 'Mlieko')] });
  later();
  assert.equal(be.fcm.tokenRequests, 1);
  later();
  sync(ta, { items: [item(L.id, 'Chlieb', { updatedAt: be.now + 1 })] });
  later();
  assert.equal(be.fcm.tokenRequests, 1, 'access token sa cachuje');
});
