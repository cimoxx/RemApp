// Testy čistých klientských modulov (bez prehliadača).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, parseQuickInput, plural, capitalize, parseSharedText } from '../js/util.js';
import { guessCategory, normalizeOrder, DEFAULT_ORDER } from '../js/categories.js';
import { mergeHistory, suggest, topItems, historyToForget } from '../js/history.js';
import { expandTemplate, guessPackCat, TEMPLATES } from '../js/kinds.js';
import { parseTable, detectColumns, rowsToEntries, toIsoDate } from '../js/import.js';

const DAY = 864e5;
const NOW = 1_800_000_000_000;

test('normalize ignoruje diakritiku, veľkosť písmen a medzery', () => {
  assert.equal(normalize('  Mlieko   1,5 %  '), 'mlieko 1,5 %');
  assert.equal(normalize('ŽEMĽA Rožok Ďatelina'), 'zemla rozok datelina');
});

test('rýchle zadanie množstva', () => {
  assert.deepEqual(parseQuickInput('2 rožky'), { name: 'rožky', qty: '2 ks' });
  assert.deepEqual(parseQuickInput('2x mlieko'), { name: 'mlieko', qty: '2 ks' });
  assert.deepEqual(parseQuickInput('500 g syr'), { name: 'syr', qty: '500 g' });
  assert.deepEqual(parseQuickInput('syr 500g'), { name: 'syr', qty: '500 g' });
  assert.deepEqual(parseQuickInput('jablká 1,5 kg'), { name: 'jablká', qty: '1,5 kg' });
  assert.deepEqual(parseQuickInput('Pivo 12'), { name: 'Pivo 12', qty: '' });
  assert.deepEqual(parseQuickInput('Mlieko 1,5 %'), { name: 'Mlieko 1,5 %', qty: '' });
  assert.deepEqual(parseQuickInput('7 days'), { name: 'days', qty: '7 ks' }); // presnú zhodu s históriou rieši list.js
});

test('odhad oddelenia zo slovníka', () => {
  const cases = {
    'Mlieko 1,5 %': 'mliecne', 'Rožky': 'pecivo', 'rožok': 'pecivo', 'Chlieb': 'pecivo', 'Banány': 'ovocie',
    'Kuracie prsia': 'maso', 'Šunka': 'maso', 'Zmrzlina': 'mrazene', 'Ryža': 'trvanlive', 'Mletá paprika': 'trvanlive',
    'Paprika': 'ovocie', 'Minerálka': 'napoje', 'Pivo': 'napoje', 'Šampón': 'drogeria', 'Toaletný papier': 'drogeria',
    'Prací prášok': 'domacnost', 'Vrecká na odpad': 'domacnost', 'Vajcia': 'mliecne', 'Xyz': 'ine'
  };
  for (const [name, cat] of Object.entries(cases)) assert.equal(guessCategory(name), cat, name);
});

test('poradie oddelení doplní chýbajúce a vyhodí neznáme', () => {
  const o = normalizeOrder(['napoje', 'zle', 'napoje', 'ovocie']);
  assert.equal(o.length, DEFAULT_ORDER.length);
  assert.deepEqual(o.slice(0, 3), ['napoje', 'ovocie', 'pecivo']);
});

const hist = [
  { key: 'mlieko 1,5 %', owner: '*', displayName: 'Mlieko 1,5 %', category: 'mliecne', count: 10, lastUsedAt: NOW - 2 * DAY, updatedAt: 5 },
  { key: 'mlieko 1,5 %', owner: 'ja', displayName: 'Mlieko 1,5 %', category: 'mliecne', lastNote: 'bez laktózy', count: 2, lastUsedAt: NOW - DAY, updatedAt: 9 },
  { key: 'mlynceky', owner: '*', displayName: 'Mlynčeky', count: 1, lastUsedAt: NOW - 60 * DAY, updatedAt: 1 },
  { key: 'kokosove mlieko', owner: '*', displayName: 'Kokosové mlieko', count: 30, lastUsedAt: NOW - 3 * DAY, updatedAt: 1 },
  { key: 'zmazane mlieko', owner: '*', displayName: 'X', count: 99, deleted: true, updatedAt: 1 }
];

test('história sa zlúči podľa kľúča a berie údaje z novšieho záznamu', () => {
  const m = mergeHistory(hist);
  assert.equal(m.size, 3);
  const mlieko = m.get('mlieko 1,5 %');
  assert.equal(mlieko.count, 12);
  assert.equal(mlieko.lastNote, 'bez laktózy');
});

test('návrhy: „mli“ ponúkne Mlieko 1,5 % a ignoruje diakritiku', () => {
  const m = mergeHistory(hist);
  const s = suggest('mli', m, { ref: NOW }).map(h => h.displayName);
  assert.equal(s[0], 'Mlieko 1,5 %');
  assert.ok(s.includes('Kokosové mlieko'), 'slovo v strede názvu');
  assert.deepEqual(suggest('MLYN', m, { ref: NOW }).map(h => h.displayName), ['Mlynčeky']);
  assert.deepEqual(suggest('mli', m, { ref: NOW, exclude: new Set(['mlieko 1,5 %']) })[0].displayName, 'Kokosové mlieko');
});

test('čipy: najčastejšie a nedávne položky, bez tých v zozname', () => {
  const m = mergeHistory(hist);
  const t = topItems(m, { ref: NOW, exclude: new Set(['kokosove mlieko']) }).map(h => h.key);
  assert.deepEqual(t, ['mlieko 1,5 %', 'mlynceky']);
});

test('skloňovanie a veľké písmeno', () => {
  assert.equal(plural(1, ['položka', 'položky', 'položiek']), 'položka');
  assert.equal(plural(3, ['položka', 'položky', 'položiek']), 'položky');
  assert.equal(plural(7, ['položka', 'položky', 'položiek']), 'položiek');
  assert.equal(capitalize('čaj'), 'Čaj');
});

import { parseSpoken, resolveName, spokenToQuick } from '../js/voice.js';

test('hlas: veta sa rozdelí na položky s množstvom', () => {
  assert.deepEqual(parseSpoken('mlieko, dva rožky, kilo jabĺk a šampón'), [
    { name: 'mlieko', qty: '' }, { name: 'rožky', qty: '2 ks' }, { name: 'jabĺk', qty: '1 kg' }, { name: 'šampón', qty: '' }
  ]);
  assert.deepEqual(parseSpoken('Potrebujeme pol kila syra a potom chlieb.'), [{ name: 'syra', qty: '0,5 kg' }, { name: 'chlieb', qty: '' }]);
  assert.deepEqual(parseSpoken('kúp ešte vajcia a dve balenia cestovín'), [{ name: 'vajcia', qty: '' }, { name: 'cestovín', qty: '2 bal' }]);
  assert.deepEqual(parseSpoken('Pivo 12'), [{ name: 'Pivo 12', qty: '' }]);
  assert.deepEqual(parseSpoken('  a  '), []);
  assert.equal(spokenToQuick('tri kilá zemiakov'), '3 kg zemiakov');
});

test('hlas: iný pád sa spáruje s históriou', () => {
  const m = mergeHistory([
    { key: 'jablka', owner: '*', displayName: 'Jablká', count: 3, updatedAt: 1 },
    { key: 'mlieko 1,5 %', owner: '*', displayName: 'Mlieko 1,5 %', count: 9, updatedAt: 1 }
  ]);
  assert.equal(resolveName('jabĺk', m), 'Jablká');
  assert.equal(resolveName('mlieko', m), 'mlieko', 'iný počet slov sa nepáruje');
  assert.equal(resolveName('syra', m), 'syra');
});

import { PauseSegmenter, assembleResults } from '../js/voice.js';

test('hlas: pauza medzi slovami rozdelí položky', () => {
  const s = new PauseSegmenter(700);
  // diktovanie: „chleba“ … pauza … „šunka“ … „syr“ … „paradajky“ „paprika“ bez pauzy medzi poslednými
  const steps = [[0, 'chle'], [150, 'chleba'], [1100, 'chleba šun'], [1250, 'chleba šunka'], [2200, 'chleba šunka sír'],
    [3200, 'chleba šunka sír para'], [3350, 'chleba šunka sír paradajky'], [4300, 'chleba šunka sír paradajky paprika']];
  for (const [t, text] of steps) s.update(text, t);
  const out = s.apply('chleba šunka sír paradajky paprika');
  assert.equal(out, 'chleba, šunka, sír, paradajky, paprika');
  assert.deepEqual(parseSpoken(out).map(x => x.name), ['chleba', 'šunka', 'sír', 'paradajky', 'paprika']);
});

test('hlas: bez pauzy ostanú slová spolu, revízia textu nepridá falošné delenie', () => {
  const s = new PauseSegmenter(700);
  for (const [t, text] of [[0, 'mlieko'], [200, 'mlieko polo'], [400, 'mlieko polotučné']]) s.update(text, t);
  assert.equal(s.apply('mlieko polotučné'), 'mlieko polotučné');
  s.update('mlieko', 2000); // rozpoznávač text skrátil
  s.update('mlieko polotučné', 2100);
  assert.equal(s.apply('mlieko polotučné'), 'mlieko polotučné');
});

test('hlas: kumulatívne výsledky z Androidu sa nezdvoja', () => {
  assert.deepEqual(assembleResults(['chleba', 'chleba šunka', 'syr']), ['chleba šunka', 'syr']);
  assert.deepEqual(assembleResults(['chleba šunka', 'chleba', '']), ['chleba šunka']);
});

import { cutAtStopWord } from '../js/voice.js';

test('hlas: slovo „ukončiť“ ukončí diktovanie a nezapíše sa', () => {
  assert.equal(cutAtStopWord('chleba šunka ukončiť'), 'chleba šunka');
  assert.equal(cutAtStopWord('chleba Ukonči.'), 'chleba');
  assert.equal(cutAtStopWord('ukončiť'), '');
  assert.equal(cutAtStopWord('mlieko koniec'), 'mlieko');
  assert.equal(cutAtStopWord('mlieko a chlieb'), null);
  assert.equal(cutAtStopWord('syr šunka to bude všetko'), 'syr šunka');
  assert.equal(cutAtStopWord('syr, viac už nemám'), 'syr');
  assert.equal(cutAtStopWord('rožky to je všetko'), 'rožky');
  assert.equal(cutAtStopWord('chlieb hotovo'), 'chlieb');
  assert.equal(cutAtStopWord('stopky chlieb'), null);
});

import { autocorrect } from '../js/autocorrect.js';

test('hlas: automatická oprava zle vyslovených názvov', () => {
  assert.equal(autocorrect('korkuma'), 'kurkuma');
  assert.equal(autocorrect('saloma'), 'saláma');
  assert.equal(autocorrect('Saloma'), 'Saláma');
  assert.equal(autocorrect('šunka'), 'šunka', 'známe slovo sa nemení');
  assert.equal(autocorrect('syra'), 'syra');
  assert.equal(autocorrect('ryža'), 'ryža');
  assert.equal(autocorrect('Xylofón'), 'Xylofón', 'neznáme bez podobného slova ostane');
  assert.equal(autocorrect('pol'), 'pol', 'krátke slová sa neopravujú');
  const merged = new Map([['domaci kecup babicky', { key: 'domaci kecup babicky', displayName: 'Domáci kečup babičky', count: 3 }]]);
  assert.equal(autocorrect('domáci kečup babišky', merged), 'Domáci kečup babičky', 'podľa histórie');
  assert.equal(autocorrect('korkuma mletá'), 'kurkuma mletá');
});

test('prepnutie na nenákupný zoznam: z histórie zmiznú jeho položky, nie tie z iných nákupných zoznamov', () => {
  const gifts = { id: 'G', shared: true, owner: 'ja', kind: '' };
  const lidl = { id: 'L', shared: true, owner: 'ja', kind: '' };
  const films = { id: 'F', shared: true, owner: 'ja', kind: 'other' };
  const mine = { id: 'P', shared: false, owner: 'ja', kind: '' };
  const items = [
    { listId: 'G', name: 'Lego' }, { listId: 'G', name: 'Čokoláda' }, { listId: 'G', name: 'Šál' }, { listId: 'G', name: 'Kniha', deleted: true },
    { listId: 'L', name: 'čokoláda' },   // je aj v Lidli → ostáva
    { listId: 'F', name: 'Šál' },        // iný nenákupný zoznam sa nepočíta
    { listId: 'P', name: 'Lego' }        // súkromný zoznam má vlastnú históriu, nie spoločnú
  ];
  const history = [
    { key: 'lego', owner: '*' }, { key: 'cokolada', owner: '*' }, { key: 'sal', owner: '*' },
    { key: 'kniha', owner: '*' }, { key: 'lego', owner: 'ja' }, { key: 'mlieko', owner: '*' }, { key: 'sal', owner: '*x', deleted: true }
  ];
  const out = historyToForget({ list: gifts, lists: [gifts, lidl, films, mine], items, history });
  assert.deepEqual(out.map(h => `${h.owner}|${h.key}`).sort(), ['*|lego', '*|sal']);
});

test('zdieľaný text: recept po riadkoch, správa s čiarkami, odkazy preč', () => {
  assert.deepEqual(parseSharedText('Ingrediencie:\n- 2 vajcia\n- 500 g múka\n• mlieko\n1. maslo\nhttps://recept.sk/abc'),
    [{ name: 'Ingrediencie', qty: '' }, { name: 'vajcia', qty: '2 ks' }, { name: 'múka', qty: '500 g' }, { name: 'mlieko', qty: '' }, { name: 'maslo', qty: '' }]);
  assert.deepEqual(parseSharedText('kúp prosím chlieb, 2 rožky a syr').map(e => e.name), ['kúp prosím chlieb', 'rožky', 'syr']);
  assert.deepEqual(parseSharedText('mlieko\nMlieko\n'), [{ name: 'mlieko', qty: '' }]);
  assert.deepEqual(parseSharedText(''), []);
});

test('balenie: typ veci podľa názvu („pas“ nie je „pasta“)', () => {
  const cases = { 'Zubná pasta': 'hygiene', Pas: 'docs', 'Občiansky preukaz / pas': 'docs', pastelky: 'kids', Plavky: 'clothes',
    'nabíjačka na telefón': 'electro', Ibalgin: 'meds', Spacák: 'gear', Desiata: 'food', Gitara: 'other' };
  for (const [n, c] of Object.entries(cases)) assert.equal(guessPackCat(n), c, n);
});

test('balenie: šablóna podľa osôb (každý / spoločné / dieťa v tábore)', () => {
  const sea = expandTemplate('sea', ['Ja', 'Zuzka']);
  const plavky = sea.filter(e => e.name === 'Plavky').map(e => e.forWhom);
  assert.deepEqual(plavky, ['Ja', 'Zuzka']);
  assert.deepEqual(sea.filter(e => e.name === 'Opaľovací krém').map(e => e.forWhom), ['']);
  const camp = expandTemplate('camp', ['Maťo']);
  assert.ok(camp.every(e => e.forWhom === 'Maťo'), 'tábor: všetko pre dieťa');
  assert.equal(camp.find(e => e.name === 'Tričká').qty, '7 ks');
  const nobody = expandTemplate('mountains', []);
  assert.ok(nobody.every(e => e.forWhom === ''));
  assert.equal(nobody.length, TEMPLATES.mountains.length);
  for (const [t, list] of Object.entries(TEMPLATES)) for (const [n, c] of list) assert.ok(c, `${t}/${n} má typ veci`);
});

test('import z Excelu: tabulátory, úvodzovky a prázdne riadky', () => {
  assert.deepEqual(parseTable('Mlieko\t2\nChlieb\t\n\n"Syr\nEidam"\t1 kg\n'), [['Mlieko', '2'], ['Chlieb', ''], ['Syr Eidam', '1 kg']]);
  assert.deepEqual(parseTable('mlieko\nchlieb'), [['mlieko'], ['chlieb']]);
  assert.deepEqual(parseTable(''), []);
});

test('import z Excelu: hlavička, odhad stĺpcov a prevod hodnôt', () => {
  // s hlavičkou, nákup
  let rows = parseTable('Položka\tPočet\tOddelenie\tPoznámka\nMlieko\t2\tMliečne\tpolotučné\nRožky\t6 ks\tPečivo\t');
  let d = detectColumns(rows, '');
  assert.deepEqual(d, { header: true, map: ['name', 'qty', 'cat', 'note'] });
  let { entries } = rowsToEntries(rows, d.map, { kind: '', header: d.header });
  assert.deepEqual(entries, [
    { name: 'Mlieko', qty: '2 ks', note: 'polotučné', category: 'mliecne' },
    { name: 'Rožky', qty: '6 ks', note: '', category: 'pecivo' }]);
  // bez hlavičky: druhý stĺpec množstvo, tretí poznámka
  rows = parseTable('Banány\t1 kg\tzrelé\nJablká\t2\t');
  assert.deepEqual(detectColumns(rows, '').map, ['name', 'qty', 'note']);
  // darčeky: cena a pre koho
  rows = parseTable('Darček\tPre koho\tCena\nLego\tMaťo\t24,90 €');
  d = detectColumns(rows, 'gifts');
  ({ entries } = rowsToEntries(rows, d.map, { kind: 'gifts', header: d.header }));
  assert.deepEqual(JSON.parse(entries[0].extra), { forWhom: 'Maťo', price: '24.90' });
  // výlety: dátum bez hlavičky
  rows = parseTable('Tatry\t12. 6.\nViedeň\t3.10.2027');
  assert.deepEqual(detectColumns(rows, 'trips').map, ['name', 'date']);
  ({ entries } = rowsToEntries(rows, ['name', 'date'], { kind: 'trips' }));
  assert.equal(JSON.parse(entries[1].extra).date, '2027-10-03');
  // filmy: hodnotenie hviezdičkami
  ({ entries } = rowsToEntries(parseTable('Duna\t★★★★☆'), ['name', 'rating'], { kind: 'movies' }));
  assert.equal(JSON.parse(entries[0].extra).rating, '4');
  // balenie: osoby (nové mená sa vrátia), typ veci podľa názvu alebo stĺpca
  rows = parseTable('Vec\tKomu\tTyp\nPlavky\tmaťo\t\nLekárnička\tSpoločné\t\nKniha\tBabka\tPre deti');
  d = detectColumns(rows, 'packing');
  const r = rowsToEntries(rows, d.map, { kind: 'packing', header: d.header, people: ['Ja', 'Maťo'] });
  assert.deepEqual(r.entries.map(e => JSON.parse(e.extra)), [
    { pcat: 'clothes', forWhom: 'Maťo' }, { pcat: 'meds' }, { pcat: 'kids', forWhom: 'Babka' }]);
  assert.deepEqual(r.newPeople, ['Babka']);
  assert.equal(toIsoDate('31.2.'), toIsoDate('31.2.'));
  assert.equal(toIsoDate('1. 13. 2027'), '');
});
