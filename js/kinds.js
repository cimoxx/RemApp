// Typy zoznamov. '' = nákupný (oddelenia, návrhy z histórie); ostatné sú nenákupné:
// bez oddelení, položky sa neukladajú do histórie a každý typ má vlastné polia.
export const KINDS = {
  '': { emoji: '🛒', label: 'Nákup', help: 'Oddelenia a návrhy z histórie', done: 'V košíku', swipe: 'Kúpené', allDone: 'Všetko je v košíku', placeholder: 'Pridať položku…', qty: true },
  gifts: { emoji: '🎁', label: 'Darčeky', help: 'Pre koho a cena', done: 'Kúpené', swipe: 'Kúpené', allDone: 'Všetky darčeky sú kúpené', placeholder: 'Pridať darček…' },
  trips: { emoji: '🧭', label: 'Výlety', help: 'Dátum výletu', done: 'Absolvované', swipe: 'Hotovo', allDone: 'Všetko je absolvované', placeholder: 'Pridať výlet…' },
  movies: { emoji: '🎬', label: 'Filmy', help: 'Hodnotenie po pozretí', done: 'Pozreté', swipe: 'Pozreté', allDone: 'Všetko je pozreté', placeholder: 'Pridať film…' },
  packing: { emoji: '🧳', label: 'Balenie', help: 'Veci na dovolenku podľa osôb', done: 'Zbalené', swipe: 'Zbalené', allDone: 'Všetko je zbalené', placeholder: 'Pridať vec…', qty: true },
  other: { emoji: '📝', label: 'Iný', help: 'Jednoduchý zoznam', done: 'Hotové', swipe: 'Hotovo', allDone: 'Všetko je hotové', placeholder: 'Pridať položku…', qty: true }
};

export const kindOf = list => KINDS[(list && list.kind) || ''] || KINDS[''];

export function parseExtra(item) {
  try {
    const o = JSON.parse((item && item.extra) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (_) {
    return {};
  }
}

export const formatPrice = p => `${Number(p).toLocaleString('sk-SK', { minimumFractionDigits: Number(p) % 1 ? 2 : 0, maximumFractionDigits: 2 })} €`;

export function formatDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y) return '';
  const thisYear = new Date().getFullYear();
  return `${d}. ${m}.${y !== thisYear ? ` ${y}` : ''}`;
}

export const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);

/* ------------------------------------------------------------------ BALENIE */

/** Nastavenia zoznamu (Lists.extra): typ dovolenky a kto ide. */
export function listExtra(list) {
  try {
    const o = JSON.parse((list && list.extra) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (_) {
    return {};
  }
}

export const TRIP_TYPES = {
  sea: { emoji: '🏖️', label: 'More' },
  mountains: { emoji: '🥾', label: 'Hory' },
  winter: { emoji: '⛷️', label: 'Lyžovačka' },
  camp: { emoji: '🏕️', label: 'Tábor' },
  city: { emoji: '🏙️', label: 'Mesto' },
  camping: { emoji: '⛺', label: 'Kemping' },
  business: { emoji: '💼', label: 'Služobka' },
  other: { emoji: '🧳', label: 'Iné' }
};

/** Typ veci pri balení – poradie = poradie v zozname osoby. */
export const PACK_CATS = {
  docs: { emoji: '🪪', label: 'Doklady a peniaze', words: ['pas$', 'pasy$', 'občian', 'preukaz', 'poisten', 'peňaž', 'karta', 'karty', 'vstupen', 'letenk', 'skipas', 'potvrd', 'doklad', 'vodičák', 'rezerv', 'vreckov', 'hotovos', 'eur'] },
  clothes: { emoji: '👕', label: 'Oblečenie', words: ['trič', 'ponož', 'nohav', 'šort', 'bund', 'mikin', 'pyžam', 'spodn', 'prádl', 'plavk', 'čiap', 'rukav', 'šál', 'šaty', 'sukň', 'košeľ', 'sako', 'oblek', 'obuv', 'topánk', 'tenisk', 'sandál', 'žabk', 'prezuv', 'lyžiark', 'termo', 'oteplov', 'nákrčník', 'klobúk', 'šiltov', 'tepl', 'legín', 'pršipláš', 'flís'] },
  hygiene: { emoji: '🧴', label: 'Hygiena', words: ['kefk', 'pasta', 'pastu', 'šampón', 'mydl', 'deodor', 'krém', 'opaľov', 'uterák', 'osušk', 'hreben', 'holiac', 'kozmet', 'repelent', 'vlhčen', 'tampón', 'vložk', 'gumičk', 'parfum'] },
  meds: { emoji: '💊', label: 'Lieky', words: ['liek', 'lekárn', 'náplast', 'ibalgin', 'paralen', 'nurofen', 'vitamín', 'kvapk', 'teplomer', 'obväz', 'dezinf', 'kinedryl'] },
  electro: { emoji: '🔌', label: 'Elektronika', words: ['nabíj', 'powerbank', 'kábel', 'slúchad', 'notebook', 'tablet', 'foťák', 'fotoapar', 'adaptér', 'čelovk', 'baterk', 'usb', 'kindle', 'hodinky', 'reprák'] },
  kids: { emoji: '🧸', label: 'Pre deti', words: ['hračk', 'plienk', 'cumlík', 'kočík', 'autosedač', 'plyš', 'knižk', 'omaľov', 'pastelk', 'lopatk', 'vedierk', 'kolobežk', 'nafukov', 'rukávnik'] },
  gear: { emoji: '🎒', label: 'Výbava', words: ['batoh', 'ruksak', 'lyže', 'snowboard', 'prilb', 'okuliar', 'stan', 'spacák', 'karimat', 'varič', 'fľaš', 'termosk', 'mapa', 'mapu', 'lano', 'dáždnik', 'palič', 'bicyk', 'kufor', 'taška', 'tašku', 'riad', 'zapaľov', 'nôž', 'vak'] },
  food: { emoji: '🥪', label: 'Jedlo a pitie', words: ['desiat', 'jedl', 'keks', 'voda', 'vodu', 'nápoj', 'ovoc', 'sendvič', 'čaj', 'káv', 'cukrík', 'oriešk', 'tyčink', 'chlieb'] },
  other: { emoji: '📦', label: 'Iné', words: [] }
};

/** Typ veci podľa názvu. Slovo končiace „$“ musí sedieť celé („pas“ nie je „pasta“). */
export function guessPackCat(name) {
  const n = String(name || '').toLowerCase();
  const words = n.split(/[^\p{L}\d]+/u);
  for (const [k, c] of Object.entries(PACK_CATS)) {
    if (c.words.some(w => (w.endsWith('$') ? words.includes(w.slice(0, -1)) : n.includes(w)))) return k;
  }
  return 'other';
}

/*
 * Šablóny podľa typu dovolenky: [názov, typ veci, rozsah, množstvo].
 * Rozsah: 'each' = pre každého, kto ide; 'shared' = spoločné; 'kid' = pre posledného v zozname
 * (pri tábore dieťa). Základ sa pridá ku každému typu okrem služobky.
 */
const BASE = [
  ['Občiansky preukaz / pas', 'docs', 'each'], ['Kartička poistenca', 'docs', 'each'], ['Peňaženka', 'docs', 'shared'],
  ['Spodné prádlo', 'clothes', 'each'], ['Ponožky', 'clothes', 'each'], ['Tričká', 'clothes', 'each'], ['Pyžamo', 'clothes', 'each'],
  ['Zubná kefka', 'hygiene', 'each'], ['Zubná pasta', 'hygiene', 'shared'], ['Šampón a sprchový gél', 'hygiene', 'shared'], ['Deodorant', 'hygiene', 'each'],
  ['Lekárnička', 'meds', 'shared'], ['Pravidelné lieky', 'meds', 'shared'],
  ['Nabíjačky', 'electro', 'shared'], ['Powerbanka', 'electro', 'shared']
];
export const TEMPLATES = {
  sea: [...BASE,
    ['Plavky', 'clothes', 'each'], ['Šortky', 'clothes', 'each'], ['Šaty / ľahké oblečenie', 'clothes', 'each'], ['Žabky', 'clothes', 'each'],
    ['Šiltovka / klobúk', 'clothes', 'each'], ['Slnečné okuliare', 'gear', 'each'], ['Plážová osuška', 'hygiene', 'each'],
    ['Opaľovací krém', 'hygiene', 'shared'], ['Krém po opaľovaní', 'hygiene', 'shared'], ['Repelent', 'hygiene', 'shared'],
    ['Plážová taška', 'gear', 'shared'], ['Potápačské okuliare', 'gear', 'each'], ['Nafukovacie hračky', 'kids', 'shared']],
  mountains: [...BASE,
    ['Turistická obuv', 'clothes', 'each'], ['Nepremokavá bunda', 'clothes', 'each'], ['Mikina / flís', 'clothes', 'each'], ['Turistické nohavice', 'clothes', 'each'],
    ['Batoh', 'gear', 'each'], ['Fľaša na vodu', 'gear', 'each'], ['Turistické paličky', 'gear', 'each'],
    ['Mapa / offline mapy', 'gear', 'shared'], ['Čelovka', 'electro', 'shared'], ['Opaľovací krém', 'hygiene', 'shared'], ['Repelent', 'hygiene', 'shared'],
    ['Termoska', 'gear', 'shared'], ['Desiata', 'food', 'shared']],
  winter: [...BASE,
    ['Lyže / snowboard', 'gear', 'each'], ['Lyžiarky', 'clothes', 'each'], ['Prilba', 'gear', 'each'], ['Lyžiarske okuliare', 'gear', 'each'],
    ['Lyžiarska bunda', 'clothes', 'each'], ['Oteplovačky', 'clothes', 'each'], ['Termoprádlo', 'clothes', 'each'], ['Rukavice', 'clothes', 'each'],
    ['Čiapka', 'clothes', 'each'], ['Nákrčník', 'clothes', 'each'], ['Teplé ponožky', 'clothes', 'each'],
    ['Krém na tvár a pery', 'hygiene', 'shared'], ['Skipasy', 'docs', 'shared'], ['Termoska', 'gear', 'shared']],
  camp: [
    ['Kartička poistenca (kópia)', 'docs', 'kid'], ['Potvrdenie o bezinfekčnosti', 'docs', 'kid'], ['Vreckové', 'docs', 'kid'],
    ['Lieky a rozpis užívania', 'meds', 'kid'],
    ['Tričká', 'clothes', 'kid', '7 ks'], ['Spodné prádlo', 'clothes', 'kid', '7 ks'], ['Ponožky', 'clothes', 'kid', '7 párov'],
    ['Tepláky', 'clothes', 'kid', '2 ks'], ['Šortky', 'clothes', 'kid', '2 ks'], ['Mikina', 'clothes', 'kid', '2 ks'], ['Pyžamo', 'clothes', 'kid'],
    ['Pršiplášť', 'clothes', 'kid'], ['Tenisky', 'clothes', 'kid'], ['Prezuvky / sandále', 'clothes', 'kid'], ['Šiltovka', 'clothes', 'kid'], ['Plavky', 'clothes', 'kid'],
    ['Uterák', 'hygiene', 'kid', '2 ks'], ['Zubná kefka a pasta', 'hygiene', 'kid'], ['Šampón a mydlo', 'hygiene', 'kid'],
    ['Opaľovací krém', 'hygiene', 'kid'], ['Repelent', 'hygiene', 'kid'],
    ['Baterka', 'electro', 'kid'], ['Fľaša na vodu', 'gear', 'kid'], ['Batoh na výlety', 'gear', 'kid'],
    ['Vrecko na špinavé prádlo', 'gear', 'kid'], ['Písacie potreby a pohľadnice', 'kids', 'kid'], ['Obľúbená hračka / kniha', 'kids', 'kid']],
  city: [...BASE,
    ['Pohodlná obuv', 'clothes', 'each'], ['Bunda', 'clothes', 'each'], ['Dáždnik', 'gear', 'shared'], ['Vstupenky a rezervácie', 'docs', 'shared'], ['Offline mapy', 'electro', 'shared']],
  camping: [...BASE,
    ['Stan', 'gear', 'shared'], ['Spacák', 'gear', 'each'], ['Karimatka', 'gear', 'each'], ['Čelovka', 'electro', 'each'],
    ['Varič a plyn', 'gear', 'shared'], ['Riad a príbor', 'gear', 'shared'], ['Zapaľovač', 'gear', 'shared'], ['Nôž', 'gear', 'shared'],
    ['Vrecia na odpad', 'gear', 'shared'], ['Repelent', 'hygiene', 'shared'], ['Teplá mikina', 'clothes', 'each']],
  business: [
    ['Občiansky preukaz / pas', 'docs', 'each'], ['Peňaženka a firemná karta', 'docs', 'each'], ['Vizitky', 'docs', 'each'],
    ['Oblek / sako', 'clothes', 'each'], ['Košele', 'clothes', 'each'], ['Spoločenská obuv', 'clothes', 'each'], ['Spodné prádlo a ponožky', 'clothes', 'each'],
    ['Hygienické potreby', 'hygiene', 'each'], ['Notebook a nabíjačka', 'electro', 'each'], ['Nabíjačka telefónu', 'electro', 'each'], ['Slúchadlá', 'electro', 'each']],
  other: BASE
};

/**
 * Položky šablóny pre konkrétnych ľudí: [{ name, qty, forWhom, pcat }].
 * Bez mien sa všetko pridá ako spoločné.
 */
export function expandTemplate(tripType, people = []) {
  const out = [];
  const kid = people.length ? people[people.length - 1] : '';
  for (const [name, pcat, scope, qty = ''] of TEMPLATES[tripType] || BASE) {
    if (scope === 'each' && people.length > 1) people.forEach(p => out.push({ name, qty, forWhom: p, pcat }));
    else if (scope === 'each' && people.length === 1) out.push({ name, qty, forWhom: people[0], pcat });
    else if (scope === 'kid') out.push({ name, qty, forWhom: kid, pcat });
    else out.push({ name, qty, forWhom: '', pcat });
  }
  return out;
}
