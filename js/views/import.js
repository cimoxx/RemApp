// Okno „Vložiť z Excelu“: vložený text → náhľad, výber stĺpcov, pridanie do zoznamu.
import * as store from '../store.js';
import { openSheet, toast } from '../ui.js';
import { escapeHtml, plural } from '../util.js';
import { listExtra } from '../kinds.js';
import { FIELDS, fieldsFor, parseTable, detectColumns, rowsToEntries } from '../import.js';

const PREVIEW = 8;

export function openImportSheet(listId, { text = '', onDone } = {}) {
  const list = store.getList(listId);
  if (!list) return;
  const kind = list.kind || '';
  const allowed = [...fieldsFor(kind), 'skip'];
  let rows = [];
  let det = { header: false, map: [] };

  const s = openSheet({
    title: 'Vložiť z Excelu',
    content: `
      <p class="card-help">V Exceli alebo Google Sheets označ bunky, skopíruj ich (Ctrl+C) a vlož sem. Každý riadok bude jedna položka, stĺpce rozpoznám samé.</p>
      <label class="field">
        <span class="field-label">Skopírované bunky</span>
        <textarea class="input import-text" name="paste" rows="5" placeholder="Mlieko&#9;2&#10;Rožky&#9;6 ks" spellcheck="false">${escapeHtml(text)}</textarea>
      </label>
      <div id="imp-preview" class="notify-block"></div>
      <button type="button" class="btn btn-primary btn-block" data-act="import" disabled>Pridať</button>`
  });
  const $ = q => s.root.querySelector(q);
  const ta = $('[name=paste]');

  const width = () => Math.max(0, ...rows.map(r => r.length));
  const result = () => rowsToEntries(rows, det.map, { kind, header: det.header, people: listExtra(list).people || [] });

  function analyze() {
    rows = parseTable(ta.value);
    det = detectColumns(rows, kind);
    render();
  }

  function render() {
    const { entries, newPeople } = result();
    const btn = $('[data-act=import]');
    btn.disabled = !entries.length;
    btn.textContent = entries.length ? `Pridať ${entries.length} ${plural(entries.length, ['položku', 'položky', 'položiek'])}` : 'Pridať';
    if (!rows.length) {
      $('#imp-preview').innerHTML = '';
      return;
    }
    const sample = i => (det.header ? rows[0][i] : (rows[0] || [])[i]) || '';
    $('#imp-preview').innerHTML = `
      <label class="toggle-row">
        <span class="toggle-text"><span class="toggle-label">Prvý riadok je hlavička</span>
          <span class="toggle-help">${det.header ? 'Prvý riadok sa nepridá, sú v ňom názvy stĺpcov.' : 'Pridajú sa všetky riadky.'}</span></span>
        <input type="checkbox" class="switch" name="header" ${det.header ? 'checked' : ''}>
      </label>
      ${width() > 1 ? `<div class="imp-cols">
        ${Array.from({ length: width() }, (_, i) => `
          <label class="field imp-col">
            <span class="field-label">Stĺpec ${i + 1}${sample(i) ? ` · ${escapeHtml(sample(i).slice(0, 18))}` : ''}</span>
            <select class="input" data-col="${i}">
              ${allowed.map(f => `<option value="${f}" ${det.map[i] === f ? 'selected' : ''}>${FIELDS[f]}</option>`).join('')}
            </select>
          </label>`).join('')}
      </div>` : ''}
      <h3 class="sub-title">Náhľad</h3>
      ${entries.length ? `<ul class="imp-list">${entries.slice(0, PREVIEW).map(e => {
        let x = {};
        try { x = JSON.parse(e.extra || '{}'); } catch (_) { /* nič */ }
        const meta = [e.qty, x.forWhom, x.price && `${x.price.replace('.', ',')} €`, x.date, x.rating && '★'.repeat(Number(x.rating)), e.note].filter(Boolean);
        return `<li class="imp-row"><span class="imp-name">${escapeHtml(e.name)}</span>${meta.length ? `<span class="imp-meta">${meta.map(escapeHtml).join(' · ')}</span>` : ''}</li>`;
      }).join('')}</ul>
      ${entries.length > PREVIEW ? `<p class="card-help">…a ${entries.length - PREVIEW} ďalších.</p>` : ''}` : '<p class="card-help">Nevidím žiadne názvy položiek. Skontroluj, ktorý stĺpec je „Názov“.</p>'}
      ${newPeople.length ? `<p class="card-help">Medzi osoby zoznamu pribudne: ${newPeople.map(escapeHtml).join(', ')}.</p>` : ''}`;
  }

  ta.addEventListener('input', analyze);
  s.root.addEventListener('change', e => {
    if (e.target.matches('[data-col]')) {
      const i = Number(e.target.dataset.col);
      const f = e.target.value;
      // pole môže mať iba jeden stĺpec (okrem „Nepoužiť“)
      if (f !== 'skip') det.map = det.map.map((m, j) => (j !== i && m === f ? 'skip' : m));
      det.map[i] = f;
      render();
    } else if (e.target.name === 'header') {
      det.header = e.target.checked;
      render();
    }
  });
  $('[data-act=import]').addEventListener('click', async () => {
    const btn = $('[data-act=import]');
    btn.disabled = true;
    const { entries, newPeople } = result();
    if (newPeople.length) {
      const x = listExtra(store.getList(listId));
      await store.updateList(listId, { extra: JSON.stringify({ ...x, people: [...(x.people || []), ...newPeople].slice(0, 8) }) });
    }
    let added = 0;
    let skipped = 0;
    for (const e of entries) {
      const r = await store.addItem(listId, e);
      if (r.status === 'added' || r.status === 'restored') added++;
      else skipped++;
    }
    await s.close();
    toast(`Z Excelu pridané: ${added}${skipped ? `, ${skipped} už v zozname bolo` : ''}.`, { type: added ? 'success' : undefined, duration: 4500 });
    onDone && onDone(added);
  });

  if (text) analyze();
  else ta.focus();
}
