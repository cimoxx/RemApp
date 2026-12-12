// Nenákupné zoznamy (darčeky, výlety, filmy): bez histórie, typ sa synchronizuje, migrácia hlavičky.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createBackend } from './gas-harness.mjs';

const A = 'ja@example.com';
const B = 'partner@example.com';
const id = () => crypto.randomUUID();
const T = 1_700_000_100_000;

function setup() {
  const be = createBackend();
  be.setConfig({ allowed: [A, B] });
  const ta = be.login(A);
  const tb = be.login(B);
  const sync = (token, changes = {}, since = 0) => {
    be.tick(1000);
    const r = be.call({ action: 'sync', token, since, changes });
    assert.equal(r.ok, true, r.message);
    return r;
  };
  return { be, ta, tb, sync };
}
const item = (listId, name) => ({ id: id(), listId, name, qty: '', note: '', category: 'ine', checked: false, order: 1, createdAt: T, updatedAt: T });

test('položky z iného zoznamu sa neukladajú do histórie, z nákupného áno', () => {
  const { ta, sync } = setup();
  const shop = { id: id(), name: 'Lidl', shared: true, createdAt: T, updatedAt: T };
  const gifts = { id: id(), name: 'Darčeky', shared: true, kind: 'other', createdAt: T, updatedAt: T };
  sync(ta, { lists: [shop, gifts] });
  sync(ta, { items: [item(shop.id, 'Mlieko'), item(gifts.id, 'Lego pre Maťa'), item(gifts.id, 'Šál')] });
  const hist = sync(ta).history.filter(h => !h.deleted).map(h => h.displayName);
  assert.deepEqual(hist, ['Mlieko']);
});

test('typ zoznamu sa uloží, partner ho vidí a dá sa prepnúť späť', () => {
  const { ta, tb, sync } = setup();
  const L = { id: id(), name: 'Filmy', shared: true, kind: 'other', createdAt: T, updatedAt: T };
  sync(ta, { lists: [L] });
  assert.equal(sync(tb).lists.find(l => l.id === L.id).kind, 'other');
  sync(ta, { lists: [{ ...L, kind: '', updatedAt: T + 50_000 }] });
  assert.equal(sync(tb).lists.find(l => l.id === L.id).kind, '');
  // starší klient bez „kind“ typ nezmaže
  sync(ta, { lists: [{ ...L, kind: 'other', updatedAt: T + 60_000 }] });
  const { kind, ...old } = L;
  sync(tb, { lists: [{ ...old, name: 'Filmy 2026', updatedAt: T + 70_000 }] });
  const l = sync(ta).lists.find(x => x.id === L.id);
  assert.equal(l.name, 'Filmy 2026');
  assert.equal(l.kind, 'other');
});

test('existujúci hárok Lists dostane nový stĺpec kind raz, pri prvej synchronizácii', () => {
  const { be, ta, sync } = setup();
  const old = ['id', 'name', 'owner', 'shared', 'createdAt', 'updatedAt', 'updatedBy', 'deleted', 'sharedChangedAt', 'serverAt'];
  // simulácia hárku zo staršej verzie
  sync(ta);
  be.sheets.Lists.data[0] = old.slice();
  delete be.props.SCHEMA_V;
  const L = { id: id(), name: 'Výlety', shared: false, kind: 'other', createdAt: T, updatedAt: T };
  sync(ta, { lists: [L] });
  assert.equal(be.sheets.Lists.data[0][10], 'kind');
  assert.equal(be.props.SCHEMA_V, '2');
  assert.equal(sync(ta).lists.find(l => l.id === L.id).kind, 'other');
});
