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
  assert.equal(be.props.SCHEMA_V, '4');
  assert.equal(sync(ta).lists.find(l => l.id === L.id).kind, 'other');
});

test('typy zoznamov, autor položky, extra polia a mená', () => {
  const { be, ta, tb, sync } = setup();
  const gifts = { id: id(), name: 'Darčeky', shared: true, kind: 'gifts', createdAt: T, updatedAt: T };
  const bad = { id: id(), name: 'X', shared: true, kind: 'hacker', createdAt: T, updatedAt: T };
  sync(ta, { lists: [gifts, bad] });
  const it = { ...item(gifts.id, 'Lego'), extra: JSON.stringify({ forWhom: 'Maťo', price: '24,90', rating: '9', evil: '<b>' }) };
  sync(tb, { items: [it] });
  const r = sync(ta);
  assert.equal(r.lists.find(l => l.id === gifts.id).kind, 'gifts');
  assert.equal(r.lists.find(l => l.id === bad.id).kind, '', 'neznámy typ = nákupný');
  const got = r.items.find(x => x.id === it.id);
  assert.equal(got.createdBy, B, 'autora určuje server');
  assert.deepEqual(JSON.parse(got.extra), { forWhom: 'Maťo', price: '24.90' }, 'zlé hodnotenie a cudzie kľúče sa zahodia');
  assert.equal(r.history.filter(h => h.displayName === 'Lego').length, 0, 'darčeky sa neukladajú do histórie');
  // A upraví položku bez extra (starší klient) → extra a autor ostávajú
  sync(ta, { items: [{ ...it, extra: undefined, name: 'Lego Technic', updatedAt: T + 99_000 }] });
  const got2 = sync(tb).items.find(x => x.id === it.id);
  assert.equal(got2.createdBy, B);
  assert.equal(JSON.parse(got2.extra).forWhom, 'Maťo');
  assert.deepEqual(Object.keys(r.people).sort(), [A, B].sort());
  assert.equal(r.people[A], 'ja');
});

test('balenie: typ dovolenky a osoby na zozname, typ veci na položke', () => {
  const { ta, tb, sync } = setup();
  const L = { id: id(), name: 'Chorvátsko', shared: true, kind: 'packing', createdAt: T, updatedAt: T,
    extra: JSON.stringify({ tripType: 'sea', people: ['Ja', 'Zuzka', 'Maťo', 'zuzka', '', 'x'.repeat(40)], evil: 1 }) };
  sync(ta, { lists: [L] });
  const it = { ...item(L.id, 'Plavky'), extra: JSON.stringify({ forWhom: 'Maťo', pcat: 'clothes' }) };
  const bad = { ...item(L.id, 'Niečo'), extra: JSON.stringify({ pcat: 'rakety' }) };
  sync(tb, { items: [it, bad] });
  const r = sync(ta);
  const l = r.lists.find(x => x.id === L.id);
  assert.equal(l.kind, 'packing');
  assert.deepEqual(JSON.parse(l.extra), { tripType: 'sea', people: ['Ja', 'Zuzka', 'Maťo', 'x'.repeat(20)] });
  assert.deepEqual(JSON.parse(r.items.find(x => x.id === it.id).extra), { forWhom: 'Maťo', pcat: 'clothes' });
  assert.equal(r.items.find(x => x.id === bad.id).extra, '', 'neznámy typ veci sa zahodí');
  assert.equal(r.history.filter(h => h.displayName === 'Plavky').length, 0, 'balenie sa neukladá do histórie nákupov');
  // úprava bez extra (starší klient) nastavenia zoznamu nezmaže
  const { extra, ...old } = L;
  sync(tb, { lists: [{ ...old, name: 'Chorvátsko 2027', updatedAt: T + 90_000 }] });
  assert.equal(JSON.parse(sync(ta).lists.find(x => x.id === L.id).extra).tripType, 'sea');
});

test('skupiny a archív sa ukladajú do Prefs (každý svoje)', () => {
  const { ta, tb, sync } = setup();
  const big = JSON.stringify({ groups: [{ id: 'g1', name: 'Rodina' }], map: Object.fromEntries(Array.from({ length: 150 }, (_, i) => [crypto.randomUUID(), 'g1'])) });
  assert.ok(big.length > 5000, 'väčšie ako starý limit');
  sync(ta, { prefs: [{ key: 'listGroups', value: big, updatedAt: T }, { key: 'archived', value: '["x"]', updatedAt: T }] });
  const mine = sync(ta).prefs;
  assert.equal(mine.find(p => p.key === 'listGroups').value, big);
  assert.equal(mine.find(p => p.key === 'archived').value, '["x"]');
  assert.equal(sync(tb).prefs.filter(p => p.key === 'archived').length, 0, 'partner ich nevidí');
});
