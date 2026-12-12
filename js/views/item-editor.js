// Úprava položky: názov, množstvo, poznámka, oddelenie; pri nenákupných zoznamoch polia podľa typu.
import * as store from '../store.js';
import { CATEGORIES } from '../categories.js';
import { openSheet, undoToast, icon } from '../ui.js';
import { ago, escapeHtml } from '../util.js';
import { kindOf, parseExtra, listExtra, PACK_CATS, guessPackCat } from '../kinds.js';

const QTY_PRESETS = ['1 ks', '2 ks', '3 ks', '6 ks', '500 g', '1 kg', '1 l', '1 bal'];

export function openItemEditor(itemId) {
  const it = store.state.items.get(itemId);
  if (!it || it.deleted) return;
  const list = store.getList(it.listId);
  const shop = store.isShopping(list); // iný zoznam: bez oddelení a rýchlych množstiev
  const kind = (list && list.kind) || '';
  const K = kindOf(list);
  const x = parseExtra(it);
  const by = it.createdBy && list && list.shared
    ? `${it.createdBy === store.state.me ? 'Pridal(a) si ty' : `Pridal(a) ${store.personName(it.createdBy)}`} · ${ago(it.createdAt)}`
    : '';
  const kindFields = {
    gifts: `
        <div class="field-row">
          <label class="field">
            <span class="field-label">Pre koho</span>
            <input class="input" name="forWhom" maxlength="40" value="${escapeHtml(x.forWhom || '')}" placeholder="napr. Maťo" autocomplete="off">
          </label>
          <label class="field">
            <span class="field-label">Cena (€)</span>
            <input class="input" name="price" inputmode="decimal" maxlength="9" value="${escapeHtml(String(x.price || '').replace('.', ','))}" placeholder="0" autocomplete="off">
          </label>
        </div>`,
    trips: `
        <label class="field">
          <span class="field-label">Dátum</span>
          <input class="input" type="date" name="date" value="${escapeHtml(x.date || '')}">
        </label>`,
    movies: `
        <fieldset class="field">
          <legend class="field-label">Hodnotenie${it.checked ? '' : ' (po pozretí)'}</legend>
          <div class="rating" role="radiogroup" aria-label="Hodnotenie">
            ${[1, 2, 3, 4, 5].map(n => `
              <label class="rating-opt"><input type="radio" name="rating" value="${n}" ${String(x.rating) === String(n) ? 'checked' : ''}><span aria-hidden="true">★</span><span class="sr-only">${n} z 5</span></label>`).join('')}
            <button type="button" class="link-btn" data-act="rating-clear">Bez hodnotenia</button>
          </div>
        </fieldset>`,
    packing: (() => {
      const ppl = listExtra(list).people || [];
      const cur = x.forWhom || '';
      const opts = ['', ...ppl, ...(cur && !ppl.includes(cur) ? [cur] : [])];
      const pc = x.pcat || guessPackCat(it.name);
      return `
        ${ppl.length || cur ? `<fieldset class="field">
          <legend class="field-label">Pre koho</legend>
          <div class="chip-wrap">
            ${opts.map(p => `<label class="pill-opt"><input type="radio" name="forWhom" value="${escapeHtml(p)}" ${p === cur ? 'checked' : ''}><span>${escapeHtml(p || 'Spoločné')}</span></label>`).join('')}
          </div>
        </fieldset>` : ''}
        <fieldset class="field">
          <legend class="field-label">Typ veci</legend>
          <div class="chip-wrap">
            ${Object.entries(PACK_CATS).map(([k, c]) => `<label class="pill-opt"><input type="radio" name="pcat" value="${k}" ${k === pc ? 'checked' : ''}><span><span aria-hidden="true">${c.emoji}</span> ${c.label}</span></label>`).join('')}
          </div>
        </fieldset>`;
    })()
  }[kind] || '';
  const order = store.categoryOrder();
  const cats = order.map(k => CATEGORIES.find(c => c.key === k));

  const s = openSheet({
    title: 'Upraviť položku',
    content: `
      <form class="form" data-form>
        <label class="field">
          <span class="field-label">Názov</span>
          <input class="input" name="name" maxlength="80" value="${escapeHtml(it.name)}" required autocomplete="off">
        </label>
        ${kindFields}
        ${K.qty ? `<label class="field">
          <span class="field-label">Množstvo</span>
          <input class="input" name="qty" maxlength="24" value="${escapeHtml(it.qty)}" placeholder="${shop ? 'napr. 2 ks, 1 kg' : 'nepovinné'}" autocomplete="off">
        </label>` : ''}
        ${shop ? `<div class="preset-row" role="group" aria-label="Rýchle množstvo">
          ${QTY_PRESETS.map(q => `<button type="button" class="chip chip-sm${q === it.qty ? ' is-on' : ''}" data-qty="${q}">${q}</button>`).join('')}
        </div>` : ''}
        <label class="field">
          <span class="field-label">Poznámka</span>
          <input class="input" name="note" maxlength="140" value="${escapeHtml(it.note)}" placeholder="${shop ? 'napr. bez laktózy' : 'napr. odkaz, cena, termín'}" autocomplete="off">
        </label>
        ${shop ? `<fieldset class="field">
          <legend class="field-label">Oddelenie</legend>
          <div class="cat-grid">
            ${cats.map(c => `
              <label class="cat-opt">
                <input type="radio" name="category" value="${c.key}" ${c.key === it.category ? 'checked' : ''}>
                <span><span aria-hidden="true">${c.emoji}</span> ${escapeHtml(c.label)}</span>
              </label>`).join('')}
          </div>
        </fieldset>` : ''}
        ${by ? `<p class="card-help item-by-line">${escapeHtml(by)}</p>` : ''}
        <button type="submit" class="btn btn-primary btn-block">Uložiť</button>
        <button type="button" class="btn btn-danger-ghost btn-block" data-act="delete">${icon('trash')}<span>Zmazať položku</span></button>
      </form>`
  });

  const form = s.root.querySelector('[data-form]');
  s.root.querySelector('.preset-row')?.addEventListener('click', e => {
    const b = e.target.closest('[data-qty]');
    if (!b) return;
    form.qty.value = b.dataset.qty;
    s.root.querySelectorAll('[data-qty]').forEach(x => x.classList.toggle('is-on', x === b));
  });

  s.root.querySelector('[data-act=rating-clear]')?.addEventListener('click', () => {
    s.root.querySelectorAll('[name=rating]').forEach(r => { r.checked = false; });
  });

  /** Polia typu zoznamu → JSON (prázdne vynechané, polia iného typu ostanú). */
  function extraFromForm() {
    const o = { ...x };
    const set = (k, v) => { if (v) o[k] = v; else delete o[k]; };
    if (form.forWhom) set('forWhom', form.forWhom.value.trim());
    if (form.price) {
      const p = form.price.value.trim().replace(/\s|€/g, '').replace(',', '.');
      set('price', /^\d{1,6}(\.\d{1,2})?$/.test(p) ? p : '');
    }
    if (form.date) set('date', form.date.value);
    if (form.pcat) set('pcat', form.pcat.value);
    if (kind === 'movies') set('rating', (s.root.querySelector('[name=rating]:checked') || {}).value || '');
    return Object.keys(o).length ? JSON.stringify(o) : '';
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    await store.updateItem(itemId, {
      name: form.name.value.trim() || it.name,
      qty: form.qty ? form.qty.value.trim() : it.qty,
      extra: extraFromForm(),
      note: form.note.value.trim(),
      category: (form.category && form.category.value) || it.category
    });
    s.close();
  });

  s.root.querySelector('[data-act=delete]').addEventListener('click', async () => {
    const undo = await store.deleteItem(itemId);
    await s.close();
    undoToast(`Zmazané: ${it.name}`, undo);
  });
}
