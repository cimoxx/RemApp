// Zdieľanie do RemApp z iných aplikácií (manifest share_target): text sa rozdelí na položky,
// vyberieš zoznam, opravíš a pridáš. Odkaz bez textu sa pridá ako jedna položka s poznámkou.
import * as store from '../store.js';
import { openSheet, toast, icon } from '../ui.js';
import { escapeHtml, parseSharedText, normalize } from '../util.js';
import { KINDS } from '../kinds.js';
import * as hidden from '../hidden.js';

export function openShareSheet({ title = '', text = '', url = '' }, { onDone } = {}) {
  const lists = store.sortedLists().filter(l => !hidden.isHidden(l.id) || hidden.isUnlocked());
  if (!lists.length) return toast('Najprv si vytvor zoznam, potom doň môžeš zdieľať.');
  let entries = parseSharedText([title, text].filter(Boolean).join('\n'));
  let note = '';
  if (url && entries.length <= 1) {
    // napr. film alebo výlet poslaný ako odkaz: názov = titulok, odkaz do poznámky
    entries = [{ name: (entries[0] && entries[0].name) || title || url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60), qty: '' }];
    note = url.slice(0, 140);
  }
  if (!entries.length) return toast('V zdieľanom texte som nenašiel žiadne položky.');

  let last = '';
  try { last = localStorage.getItem('remapp_last_list') || ''; } catch (_) { /* nevadí */ }
  let target = lists.some(l => l.id === last) ? last : lists[0].id;

  const s = openSheet({
    title: 'Pridať do zoznamu',
    content: `
      <div class="field">
        <span class="field-label" id="share-list-label">Zoznam</span>
        <div class="chip-wrap" role="radiogroup" aria-labelledby="share-list-label" id="share-lists"></div>
      </div>
      <ul class="voice-list">${entries.map((e, i) => `
        <li class="voice-row share-row" data-i="${i}">
          <input type="checkbox" class="voice-check" checked aria-label="Pridať ${escapeHtml(e.name)}">
          <input class="input voice-name" value="${escapeHtml(e.name)}" maxlength="80" aria-label="Názov">
          <input class="input voice-qty" value="${escapeHtml(e.qty)}" maxlength="24" placeholder="množ." aria-label="Množstvo">
        </li>`).join('')}
      </ul>
      ${note ? `<p class="card-help">Odkaz sa uloží do poznámky.</p>` : ''}
      <button type="button" class="btn btn-primary btn-block" data-act="ok"></button>`
  });

  const renderLists = () => {
    s.root.querySelector('#share-lists').innerHTML = lists.map(l => `
      <button type="button" class="chip chip-sm ${l.id === target ? 'is-on' : ''}" role="radio" aria-checked="${l.id === target}" data-list="${l.id}">
        ${l.kind && KINDS[l.kind] ? `<span aria-hidden="true">${KINDS[l.kind].emoji}</span>` : ''}<span>${escapeHtml(l.name)}</span></button>`).join('');
  };
  const rows = () => [...s.root.querySelectorAll('.share-row')];
  const updateBtn = () => {
    const n = rows().filter(r => r.querySelector('.voice-check').checked).length;
    const b = s.root.querySelector('[data-act=ok]');
    b.disabled = !n;
    b.textContent = n === 1 ? 'Pridať 1 položku' : n >= 2 && n <= 4 ? `Pridať ${n} položky` : `Pridať ${n} položiek`;
  };
  renderLists();
  updateBtn();
  s.root.addEventListener('change', updateBtn);
  s.root.querySelector('#share-lists').addEventListener('click', e => {
    const b = e.target.closest('[data-list]');
    if (!b) return;
    target = b.dataset.list;
    renderLists();
  });
  s.root.querySelector('[data-act=ok]').addEventListener('click', async () => {
    const chosen = rows().filter(r => r.querySelector('.voice-check').checked).map(r => ({
      name: r.querySelector('.voice-name').value.trim(),
      qty: r.querySelector('.voice-qty').value.trim()
    })).filter(e => e.name);
    const existing = new Set(store.itemsOf(target).filter(i => !i.checked).map(i => normalize(i.name)));
    let added = 0;
    for (const e of chosen) {
      if (existing.has(normalize(e.name))) continue;
      const r = await store.addItem(target, { ...e, note: note || undefined });
      if (r.status === 'added' || r.status === 'restored') added++;
    }
    await s.close();
    const list = store.getList(target);
    toast(added ? `Pridané do „${list.name}“: ${added}` : 'Všetko už v zozname je.', { type: added ? 'success' : undefined });
    onDone && onDone(target);
  });
}
