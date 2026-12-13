// Online zálohy v Google Drive: iba správca, ručná/automatická, uchovávanie, obnova a úplná synchronizácia.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createBackend } from './gas-harness.mjs';

const A = 'ja@example.com'; // prvý v ALLOWED_EMAILS = správca záloh
const B = 'partner@example.com';
const id = () => crypto.randomUUID();
const T = 1_700_000_100_000;

function setup() {
  const be = createBackend();
  be.setConfig({ allowed: [A, B] });
  const ta = be.login(A);
  const tb = be.login(B);
  const call = (token, action, extra = {}) => { be.tick(1000); return be.call({ action, token, ...extra }); };
  const sync = (token, changes = {}, since = 0) => {
    const r = call(token, 'sync', { since, changes });
    assert.equal(r.ok, true, r.message);
    return r;
  };
  return { be, ta, tb, call, sync };
}
const item = (listId, name, over = {}) => ({ id: id(), listId, name, qty: '', note: '', category: 'ine', checked: false, order: 1, createdAt: T, updatedAt: T, ...over });

test('zálohy spravuje iba správca, partner dostane iba jeho meno', () => {
  const { ta, tb, call } = setup();
  const r = call(tb, 'backupList');
  assert.equal(r.ok, true);
  assert.equal(r.isAdmin, false);
  assert.equal(r.admin, A);
  assert.equal(r.backups, undefined);
  assert.equal(call(tb, 'backupNow').code, 'forbidden');
  assert.equal(call(tb, 'backupRestore', { id: 'x' }).code, 'forbidden');
  const ra = call(ta, 'backupList');
  assert.equal(ra.isAdmin, true);
  assert.deepEqual(ra.settings, { freq: 'daily', keep: 14 });
});

test('ručná záloha, obnova vráti stav u oboch a vynúti úplnú synchronizáciu', () => {
  const { be, ta, tb, call, sync } = setup();
  const L = { id: id(), name: 'Lidl', shared: true, createdAt: T, updatedAt: T };
  const milk = item(L.id, 'Mlieko');
  sync(ta, { lists: [L], items: [milk] });
  const b1 = call(ta, 'backupNow');
  assert.equal(b1.ok, true, b1.message);
  assert.equal(b1.backups.length, 1);
  assert.equal(b1.backups[0].kind, 'manual');
  // po zálohe: partner zmaže mlieko a pridá chlieb
  const sinceB = sync(tb).serverTime;
  const cur = sync(tb, { items: [{ ...milk, deleted: true, updatedAt: T + 50_000 }, item(L.id, 'Chlieb')] }, sinceB).serverTime;
  const r = call(ta, 'backupRestore', { id: b1.backups[0].id });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.backups.length, 2, 'pred obnovou sa uložila záloha aktuálneho stavu');
  assert.ok(r.backups.some(b => /pred obnovou/.test(b.name)));
  // klient s ľubovoľným kurzorom dostane úplnú synchronizáciu so stavom zo zálohy
  const after = sync(tb, {}, cur);
  assert.equal(after.full, true);
  const names = after.items.filter(i => !i.deleted).map(i => i.name);
  assert.deepEqual(names, ['Mlieko']);
  // ďalšia synchronizácia už nie je úplná
  assert.equal(sync(tb, {}, after.serverTime).full, false);
});

test('obnova zo staršej zálohy bez nových stĺpcov', () => {
  const { be, ta, call, sync } = setup();
  const L = { id: id(), name: 'Darčeky', shared: true, kind: 'gifts', createdAt: T, updatedAt: T };
  sync(ta, { lists: [L] });
  const b = call(ta, 'backupNow').backups[0];
  // simulácia starej zálohy: v kópii chýba stĺpec kind
  const copy = be.drive.files.get(b.id).sheets.Lists;
  copy.data = copy.data.map(r => r.slice(0, 10));
  const r = call(ta, 'backupRestore', { id: b.id });
  assert.equal(r.ok, true, r.message);
  const l = sync(ta).lists.find(x => x.id === L.id);
  assert.equal(l.name, 'Darčeky');
  assert.equal(l.kind, '', 'chýbajúci stĺpec = prázdna hodnota');
});

test('pravidelné zálohy: denne, týždenne, vypnuté a uchovávanie počtu', () => {
  const { be, ta, call } = setup();
  let r = call(ta, 'backupSettings', { freq: 'daily', keep: 7 });
  assert.deepEqual(r.settings, { freq: 'daily', keep: 7 });
  for (let d = 0; d < 9; d++) { be.tick(864e5); be.sandbox.scheduledBackup(); }
  call(ta, 'backupNow'); // ručná sa do počtu nepočíta
  r = call(ta, 'backupList');
  assert.equal(r.ok, true, r.message);
  assert.equal(r.backups.filter(b => b.kind === 'auto').length, 7);
  assert.equal(r.backups.filter(b => b.kind === 'manual').length, 1);
  // týždenne: 6 dní nič, 7. deň áno
  call(ta, 'backupSettings', { freq: 'weekly', keep: 14 });
  const before = call(ta, 'backupList').backups.length;
  for (let d = 0; d < 6; d++) { be.tick(864e5); be.sandbox.scheduledBackup(); }
  assert.equal(call(ta, 'backupList').backups.length, before);
  be.tick(864e5); be.sandbox.scheduledBackup();
  assert.equal(call(ta, 'backupList').backups.length, before + 1);
  // vypnuté
  call(ta, 'backupSettings', { freq: 'off', keep: 14 });
  for (let d = 0; d < 10; d++) { be.tick(864e5); be.sandbox.scheduledBackup(); }
  assert.equal(call(ta, 'backupList').backups.length, before + 1);
  // neplatné hodnoty sa ignorujú
  assert.deepEqual(call(ta, 'backupSettings', { freq: 'hourly', keep: 999 }).settings, { freq: 'off', keep: 14 });
});

test('zmazanie zálohy', () => {
  const { ta, call } = setup();
  const b = call(ta, 'backupNow').backups[0];
  const r = call(ta, 'backupDelete', { id: b.id });
  assert.equal(r.backups.length, 0);
  assert.equal(call(ta, 'backupDelete', { id: b.id }).code, 'not_found');
});

test('starý priečinok „RemApp zálohy“ sa pri ďalšej zálohe premenuje na „Zoznamy zálohy“ (zálohy ostanú)', () => {
  const { be, ta, call } = setup();
  assert.equal(call(ta, 'backupNow').ok, true);
  const folder = [...be.drive.folders.values()][0];
  folder.name = 'RemApp zálohy';
  assert.equal(call(ta, 'backupNow').ok, true);
  assert.equal(be.drive.folders.size, 1);
  assert.equal(folder.name, 'Zoznamy zálohy');
  assert.equal(call(ta, 'backupList').backups.length, 2);
});
