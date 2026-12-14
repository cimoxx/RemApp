// Úvodná obrazovka po otvorení appky: prehľad, posledný otvorený zoznam alebo konkrétny zoznam.
// Ukladá sa k účtu (Prefs ui.start). „Posledný otvorený“ si pamätá každé zariadenie zvlášť.
import { getUi, setUi } from './ui-prefs.js';
import * as store from './store.js';

export const START_OPTIONS = {
  home: ['Prehľad', 'Všetky zoznamy so záložkami'],
  last: ['Posledný otvorený zoznam', 'Tam, kde si naposledy skončil'],
  list: ['Vybraný zoznam', 'Vždy ten istý, napr. nákup']
};

/** { mode: 'home'|'last'|'list', listId } */
export function getStart() {
  const v = String(getUi('start', 'home') || 'home');
  if (v.startsWith('list:')) return { mode: 'list', listId: v.slice(5) };
  return { mode: v === 'last' ? 'last' : 'home', listId: '' };
}

export function setStart(mode, listId = '') {
  return setUi({ start: mode === 'list' && listId ? `list:${listId}` : mode === 'last' ? 'last' : 'home' });
}

/** Id zoznamu, ktorý sa má otvoriť pri štarte, alebo '' = prehľad. */
export function startListId() {
  const s = getStart();
  let id = '';
  if (s.mode === 'list') id = s.listId;
  else if (s.mode === 'last') {
    try { id = localStorage.getItem('remapp_last_list') || ''; } catch (_) { /* nevadí */ }
  }
  return id && store.getList(id) ? id : '';
}
