// Texty notifikácií: skloňovanie, rod, zlučovanie viacerých správ z jedného zoznamu.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.self = globalThis;
await import('../js/notify-text.js');
const { build, merge } = self.RemNotify;
const add = (count, names, over = {}) => ({ type: 'add', listId: 'L1', listName: 'Lidl', actor: 'Zuzka', gender: 'f', count: String(count), names: JSON.stringify(names), ...over });

test('pridané položky: rod a skloňovanie', () => {
  assert.deepEqual(build(add(1, ['Mlieko'])), { title: 'Lidl', body: 'Zuzka pridala: Mlieko' });
  assert.equal(build(add(3, ['Mlieko', 'Chlieb', 'Vajcia'])).body, 'Zuzka pridala 3 položky: Mlieko, Chlieb, Vajcia');
  assert.equal(build(add(5, ['A', 'B', 'C', 'D', 'E'], { actor: 'Peťo', gender: 'm' })).body, 'Peťo pridal 5 položiek: A, B, C +2 ďalšie');
  assert.equal(build(add(4, ['A', 'B', 'C', 'D'])).body, 'Zuzka pridala 4 položky: A, B, C +1 ďalšia');
  assert.equal(build(add(8, ['A', 'B', 'C', 'D', 'E'])).body, 'Zuzka pridala 8 položiek: A, B, C +5 ďalších');
  assert.equal(build(add(1, ['Mlieko'], { gender: '' })).body, 'Zuzka: nová položka – Mlieko');
  assert.equal(build(add(2, ['A', 'B'], { gender: '' })).body, 'Zuzka: 2 nové položky – A, B');
  assert.equal(build(add(6, ['A', 'B', 'C'], { gender: '' })).body, 'Zuzka: 6 nových položiek – A, B, C +3 ďalšie');
});

test('dokončený nákup, zdieľanie, test', () => {
  assert.equal(build({ type: 'done', listName: 'Lidl', actor: 'Peťo', gender: 'm', count: '5' }).body, 'Peťo dokončil nákup ✓ (5 položiek)');
  assert.equal(build({ type: 'done', listName: 'Lidl', actor: 'Zuzka', gender: 'f', count: '1' }).body, 'Zuzka dokončila nákup ✓ (1 položka)');
  assert.equal(build({ type: 'done', listName: 'Lidl', actor: 'Zuzka', gender: '', count: '2' }).body, 'Nákup je dokončený ✓ (2 položky) – Zuzka');
  assert.deepEqual(build({ type: 'share', listName: 'Chata', actor: 'Zuzka' }), { title: 'Chata', body: 'Zuzka s tebou zdieľa tento zoznam.' });
  assert.equal(build({ type: 'test' }).title, 'Zoznamy');
});

test('dve správy z toho istého zoznamu sa v telefóne zlúčia do jednej', () => {
  const m = merge(add(2, ['Mlieko', 'Chlieb']), add(2, ['Chlieb', 'Syr']));
  assert.equal(m.count, '4');
  assert.deepEqual(JSON.parse(m.names), ['Mlieko', 'Chlieb', 'Syr']);
  assert.equal(build(m).body, 'Zuzka pridala 4 položky: Mlieko, Chlieb, Syr +1 ďalšia');
  // iný autor alebo typ = bez zlúčenia
  assert.equal(merge(add(2, ['A']), add(1, ['B'], { actor: 'Peťo' })).count, '1');
  assert.equal(merge({ type: 'done', listId: 'L1' }, add(1, ['B'])).count, '1');
  assert.equal(merge(null, add(1, ['B'])).count, '1');
});

test('iný zoznam (darčeky, filmy): dokončenie bez slova nákup', () => {
  assert.equal(build({ type: 'done', listKind: 'other', listName: 'Filmy', actor: 'Zuzka', gender: 'f', count: '3' }).body, 'Zuzka odškrtla všetko ✓ (3 položky)');
  assert.equal(build({ type: 'done', listKind: 'other', listName: 'Filmy', actor: 'Peťo', gender: '', count: '1' }).body, 'Všetko je hotové ✓ (1 položka) – Peťo');
});
