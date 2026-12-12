// Typy zoznamov. '' = nákupný (oddelenia, návrhy z histórie); ostatné sú nenákupné:
// bez oddelení, položky sa neukladajú do histórie a každý typ má vlastné polia.
export const KINDS = {
  '': { emoji: '🛒', label: 'Nákup', help: 'Oddelenia a návrhy z histórie', done: 'V košíku', swipe: 'Kúpené', allDone: 'Všetko je v košíku', placeholder: 'Pridať položku…', qty: true },
  gifts: { emoji: '🎁', label: 'Darčeky', help: 'Pre koho a cena', done: 'Kúpené', swipe: 'Kúpené', allDone: 'Všetky darčeky sú kúpené', placeholder: 'Pridať darček…' },
  trips: { emoji: '🧭', label: 'Výlety', help: 'Dátum výletu', done: 'Absolvované', swipe: 'Hotovo', allDone: 'Všetko je absolvované', placeholder: 'Pridať výlet…' },
  movies: { emoji: '🎬', label: 'Filmy', help: 'Hodnotenie po pozretí', done: 'Pozreté', swipe: 'Pozreté', allDone: 'Všetko je pozreté', placeholder: 'Pridať film…' },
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
