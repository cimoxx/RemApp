// Import z Excelu / Google Sheets cez kopírovať → vložiť. Excel kopíruje bunky ako text
// oddelený tabulátormi (riadok = riadok tabuľky). Tu sú iba čisté funkcie (testujú sa v Node),
// okno s náhľadom je v js/views/import.js.
import { normalize } from './util.js';
import { CATEGORIES } from './categories.js';
import { PACK_CATS, guessPackCat } from './kinds.js';

export const FIELDS = {
  name: 'Názov',
  qty: 'Množstvo',
  note: 'Poznámka',
  forWhom: 'Pre koho',
  cat: 'Oddelenie / typ',
  price: 'Cena',
  date: 'Dátum',
  rating: 'Hodnotenie',
  skip: 'Nepoužiť'
};

/** Polia, ktoré má zmysel importovať do daného typu zoznamu. */
export function fieldsFor(kind) {
  return {
    '': ['name', 'qty', 'note', 'cat'],
    gifts: ['name', 'note', 'forWhom', 'price'],
    trips: ['name', 'note', 'date'],
    movies: ['name', 'note', 'rating'],
    packing: ['name', 'qty', 'note', 'forWhom', 'cat'],
    other: ['name', 'qty', 'note']
  }[kind || ''] || ['name', 'qty', 'note'];
}

const HEADER_WORDS = {
  name: ['nazov', 'polozka', 'polozky', 'vec', 'veci', 'tovar', 'item', 'name', 'film', 'vylet', 'darcek', 'co'],
  qty: ['mnozstvo', 'pocet', 'ks', 'kusov', 'qty', 'quantity', 'amount'],
  note: ['poznamka', 'poznamky', 'note', 'notes', 'popis', 'komentar'],
  forWhom: ['pre koho', 'komu', 'osoba', 'pre', 'kto', 'for'],
  cat: ['oddelenie', 'kategoria', 'typ', 'category', 'druh'],
  price: ['cena', 'price', 'suma', 'eur'],
  date: ['datum', 'date', 'kedy', 'termin'],
  rating: ['hodnotenie', 'rating', 'hviezdicky', 'znamka']
};

/** Text z Excelu → riadky buniek. Rešpektuje bunky v úvodzovkách (aj s novým riadkom vo vnútri). */
export function parseTable(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const tabbed = src.includes('\t');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '' && tabbed) {
      quoted = true;
    } else if (ch === '\t') {
      row.push(cell); cell = '';
    } else if (ch === '\n') {
      row.push(cell); rows.push(row); row = []; cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows
    .map(r => r.map(c => c.replace(/\s+/g, ' ').trim()))
    .filter(r => r.some(Boolean));
}

const QTY_RE = /^\d+([.,]\d+)?\s*(ks|kus|kusy|kusov|x|kg|g|dkg|l|ml|dl|bal|balenie|balenia|pár|páry|párov)?\.?$/i;
const PRICE_RE = /(€|eur)|^\d+[.,]\d{2}$/i;
const DATE_RE = /^(\d{1,2}\.\s?\d{1,2}\.(\s?\d{2,4})?|\d{4}-\d{2}-\d{2})$/;
const RATING_RE = /^([1-5]|★{1,5}☆*)$/;

function headerField(cell, allowed) {
  const c = normalize(cell).replace(/[:*()]/g, '').trim();
  if (!c) return null;
  for (const f of allowed) if ((HEADER_WORDS[f] || []).some(w => c === w || c.startsWith(w + ' '))) return f;
  return null;
}

/**
 * Odhad významu stĺpcov. Prvý riadok je hlavička, ak aspoň jedna jeho bunka sa volá ako
 * známe pole. Inak: 1. stĺpec názov, ďalšie podľa obsahu (množstvo, cena, dátum, hodnotenie),
 * prvý textový stĺpec navyše poznámka, zvyšok sa nepoužije.
 */
export function detectColumns(rows, kind = '') {
  const allowed = fieldsFor(kind);
  const width = Math.max(0, ...rows.map(r => r.length));
  const first = rows[0] || [];
  const fromHeader = first.map(c => headerField(c, allowed));
  if (fromHeader.some(Boolean)) {
    const used = new Set();
    const map = Array.from({ length: width }, (_, i) => {
      const f = fromHeader[i];
      if (!f || used.has(f)) return 'skip';
      used.add(f);
      return f;
    });
    if (!used.has('name')) map[map.indexOf('skip') >= 0 ? map.indexOf('skip') : 0] = 'name';
    return { header: true, map };
  }
  const used = new Set(['name']);
  const map = ['name'];
  const body = rows;
  for (let i = 1; i < width; i++) {
    const vals = body.map(r => r[i] || '').filter(Boolean);
    const all = re => vals.length && vals.every(v => re.test(v));
    let f = 'skip';
    if (allowed.includes('rating') && all(RATING_RE)) f = 'rating';
    else if (allowed.includes('date') && all(DATE_RE)) f = 'date';
    else if (allowed.includes('price') && all(PRICE_RE)) f = 'price';
    else if (allowed.includes('qty') && all(QTY_RE)) f = 'qty';
    else if (allowed.includes('price') && all(/^\d+([.,]\d+)?$/)) f = 'price';
    else if (vals.length) f = 'note';
    if (used.has(f)) f = 'skip';
    used.add(f);
    map.push(f);
  }
  return { header: false, map };
}

function findCategory(v) {
  const n = normalize(v);
  if (!n) return '';
  const c = CATEGORIES.find(x => x.key === n || x.emoji === v.trim() || normalize(x.label) === n || normalize(x.label).startsWith(n));
  return c ? c.key : '';
}

function findPackCat(v, name) {
  const n = normalize(v);
  const hit = Object.entries(PACK_CATS).find(([k, c]) => n && (k === n || c.emoji === v.trim() || normalize(c.label) === n || normalize(c.label).startsWith(n)));
  return hit ? hit[0] : guessPackCat(name);
}

export function toPrice(v) {
  const p = String(v || '').replace(/\s|€|eur/gi, '').replace(',', '.');
  return /^\d{1,6}(\.\d{1,2})?$/.test(p) ? p : '';
}

export function toIsoDate(v, year = new Date().getFullYear()) {
  const s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{2,4}))?$/);
  if (!m) return '';
  let y = m[3] ? Number(m[3]) : year;
  if (y < 100) y += 2000;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function toQty(v) {
  const s = String(v || '').trim();
  return /^\d+$/.test(s) ? `${s} ks` : s.slice(0, 24);
}

function toRating(v) {
  const s = String(v || '').trim();
  if (/^[1-5]$/.test(s)) return s;
  const stars = (s.match(/★/g) || []).length;
  return stars >= 1 && stars <= 5 ? String(stars) : '';
}

/**
 * Riadky → položky pre store.addItem: { name, qty, note, category?, extra? }.
 * `people` = kto ide (balenie): nové mená z „Pre koho“ vráti v newPeople.
 */
export function rowsToEntries(rows, map, { kind = '', header = false, people = [] } = {}) {
  const col = f => map.indexOf(f);
  const get = (r, f) => (col(f) >= 0 ? r[col(f)] || '' : '');
  const newPeople = [];
  const known = new Set(people.map(p => normalize(p)));
  const entries = [];
  for (const r of header ? rows.slice(1) : rows) {
    const name = get(r, 'name').slice(0, 80);
    if (!name) continue;
    const e = { name, qty: toQty(get(r, 'qty')), note: get(r, 'note').slice(0, 140) };
    const x = {};
    if (kind === '') {
      const c = findCategory(get(r, 'cat'));
      if (c) e.category = c;
    }
    if (kind === 'packing') {
      x.pcat = findPackCat(get(r, 'cat'), name);
      const who = get(r, 'forWhom').slice(0, 20);
      if (who && !/^spolo[cč]n/i.test(who)) {
        x.forWhom = people.find(p => normalize(p) === normalize(who)) || who;
        if (!known.has(normalize(who))) { known.add(normalize(who)); newPeople.push(who); }
      }
    }
    if (kind === 'gifts') {
      const who = get(r, 'forWhom').slice(0, 40);
      if (who) x.forWhom = who;
      const p = toPrice(get(r, 'price'));
      if (p) x.price = p;
    }
    if (kind === 'trips') {
      const d = toIsoDate(get(r, 'date'));
      if (d) x.date = d;
    }
    if (kind === 'movies') {
      const s = toRating(get(r, 'rating'));
      if (s) x.rating = s;
    }
    if (Object.keys(x).length) e.extra = JSON.stringify(x);
    entries.push(e);
  }
  return { entries, newPeople };
}
