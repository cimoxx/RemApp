// Vytvorenie zoznamu a nastavenia existujúceho zoznamu (premenovanie, zdieľanie, zmazanie).
import * as store from '../store.js';
import { openSheet, confirmDialog, toast, undoToast, icon } from '../ui.js';
import { escapeHtml } from '../util.js';
import * as hidden from '../hidden.js';
import { openImportSheet } from './import.js';
import * as org from '../organize.js';
import { KINDS, TRIP_TYPES, listExtra } from '../kinds.js';

const SHARE_HELP_ON = 'Zoznam aj jeho položky vidí a upravuje aj partner.';
const SHARE_HELP_OFF = 'Súkromný zoznam vidíš iba ty. Partnerovi sa nezobrazí ani jeho názov.';

function shareToggle(checked) {
  return `
    <label class="toggle-row">
      <span class="toggle-text">
        <span class="toggle-label">Zdieľať s partnerom</span>
        <span class="toggle-help" data-help>${checked ? SHARE_HELP_ON : SHARE_HELP_OFF}</span>
      </span>
      <input type="checkbox" class="switch" name="shared" ${checked ? 'checked' : ''}>
    </label>`;
}

const kindHelp = k => (k
  ? `${KINDS[k].help}. Bez oddelení, položky sa neukladajú do návrhov.`
  : 'Položky sa zoradia podľa oddelení a appka si ich pamätá pre návrhy.');

/** Balenie: typ dovolenky a kto ide (zobrazí sa iba pri type Balenie). */
function packingFields(list) {
  const x = listExtra(list);
  const trip = x.tripType || 'sea';
  const me = store.personName(store.state.me);
  const people = x.people || (list ? [] : [me.charAt(0).toUpperCase() + me.slice(1)]);
  return `
    <div class="packing-fields notify-block" ${list && list.kind === 'packing' ? '' : 'hidden'}>
      <fieldset class="field">
        <legend class="field-label">Typ dovolenky</legend>
        <div class="trip-grid">
          ${Object.entries(TRIP_TYPES).map(([k, t]) => `
            <label class="kind-opt">
              <input type="radio" name="tripType" value="${k}" ${k === trip ? 'checked' : ''}>
              <span class="kind-emoji" aria-hidden="true">${t.emoji}</span>
              <span class="kind-label">${t.label}</span>
            </label>`).join('')}
        </div>
      </fieldset>
      <label class="field">
        <span class="field-label">Kto ide</span>
        <input class="input" name="people" maxlength="160" value="${escapeHtml(people.join(', '))}" placeholder="napr. Ja, Zuzka, Maťo" autocomplete="off">
        <span class="toggle-help">Mená oddeľ čiarkou. Pri tábore stačí meno dieťaťa. Veci budú rozdelené podľa osôb.</span>
      </label>
    </div>`;
}

const readPacking = form => JSON.stringify({
  tripType: form.tripType ? form.tripType.value : 'other',
  people: String(form.people ? form.people.value : '').split(/[,;]/).map(p => p.trim()).filter(Boolean).slice(0, 8)
});

function kindPicker(current = '') {
  return `
    <fieldset class="field">
      <legend class="field-label">Typ zoznamu</legend>
      <div class="kind-grid">
        ${Object.entries(KINDS).map(([k, v]) => `
          <label class="kind-opt">
            <input type="radio" name="kind" value="${k}" ${k === current ? 'checked' : ''}>
            <span class="kind-emoji" aria-hidden="true">${v.emoji}</span>
            <span class="kind-label">${v.label}</span>
          </label>`).join('')}
      </div>
      <p class="toggle-help" data-kind-help>${kindHelp(current)}</p>
    </fieldset>`;
}

function wireHelp(root) {
  const input = root.querySelector('[name=shared]');
  input?.addEventListener('change', () => {
    root.querySelector('[data-help]').textContent = input.checked ? SHARE_HELP_ON : SHARE_HELP_OFF;
  });
  root.querySelectorAll('[name=kind]').forEach(r => r.addEventListener('change', () => {
    root.querySelector('[data-kind-help]').textContent = kindHelp(r.value);
    const pf = root.querySelector('.packing-fields');
    if (pf) pf.hidden = r.value !== 'packing';
  }));
}

export function openListForm({ onCreated } = {}) {
  const s = openSheet({
    title: 'Nový zoznam',
    content: `
      <form class="form" data-form>
        <label class="field">
          <span class="field-label">Názov</span>
          <input class="input" name="name" maxlength="60" placeholder="napr. Lidl, Drogéria, Chata" required autocomplete="off" enterkeyhint="done">
        </label>
        ${kindPicker('')}
        ${packingFields(null)}
        ${shareToggle(true)}
        <button type="submit" class="btn btn-primary btn-block">Vytvoriť zoznam</button>
      </form>`
  });
  wireHelp(s.root);
  const form = s.root.querySelector('[data-form]');
  form.name.focus();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = form.name.value.trim();
    if (!name) return;
    const kind = form.kind.value;
    const list = await store.createList(name, form.shared.checked, kind, kind === 'packing' ? readPacking(form) : '');
    await s.close();
    onCreated && onCreated(list);
  });
}

export function openListSettings(listId, { onDeleted, onDuplicated, onArchived } = {}) {
  const l = store.getList(listId);
  if (!l) return;
  const owner = store.isOwner(l);
  const hasChecked = store.itemsOf(listId).some(i => i.checked);
  const s = openSheet({
    title: 'Nastavenia zoznamu',
    content: `
      <form class="form" data-form>
        <label class="field">
          <span class="field-label">Názov</span>
          <input class="input" name="name" maxlength="60" value="${escapeHtml(l.name)}" required autocomplete="off" enterkeyhint="done">
        </label>
        ${owner ? shareToggle(l.shared) : `
          <div class="info-row">${icon('users')}<span>Zdieľaný zoznam. Vlastník: <b>${escapeHtml(l.owner)}</b>. Zdieľanie môže vypnúť iba vlastník.</span></div>`}
        ${kindPicker(l.kind || '')}
        ${packingFields(l)}
        <label class="field">
          <span class="field-label">Skupina</span>
          <select class="input" name="group">
            <option value="">Bez skupiny</option>
            ${org.groups().map(g => `<option value="${escapeHtml(g.id)}" ${org.groupOf(listId) === g.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`).join('')}
            <option value="__new">+ Nová skupina…</option>
          </select>
          <input class="input" name="newGroup" maxlength="30" placeholder="Názov novej skupiny, napr. Rodina" autocomplete="off" hidden>
          <span class="toggle-help">Skupiny vidíš v prehľade ako záložky. Každý si ich nastavuje sám.</span>
        </label>
        <label class="toggle-row">
          <span class="toggle-text">
            <span class="toggle-label">Skryť zoznam</span>
            <span class="toggle-help">Nezobrazí sa v prehľade${l.shared ? ' (skryje sa iba u teba)' : ''}. Otvoríš ho podržaním loga RemApp a PIN-om alebo odtlačkom prsta.</span>
          </span>
          <input type="checkbox" class="switch" name="hidden" ${hidden.isHidden(listId) ? 'checked' : ''}>
        </label>
        <button type="submit" class="btn btn-primary btn-block">Uložiť</button>
      </form>
      <div class="sheet-actions">
        ${hasChecked && l.kind === 'packing' ? `<button type="button" class="btn btn-ghost btn-block" data-act="unpack">${icon('refresh')}<span>Odznačiť všetko (baliť znova)</span></button>` : ''}
        ${hasChecked ? `<button type="button" class="btn btn-ghost btn-block" data-act="clear">${icon('check')}<span>Vymazať odškrtnuté</span></button>` : ''}
        <button type="button" class="btn btn-ghost btn-block" data-act="import">${icon('download')}<span>Vložiť z Excelu</span></button>
        <button type="button" class="btn btn-ghost btn-block" data-act="archive">${icon(org.isArchived(listId) ? 'unarchive' : 'archive')}<span>${org.isArchived(listId) ? 'Vrátiť z archívu' : 'Archivovať zoznam'}</span></button>
        <button type="button" class="btn btn-ghost btn-block" data-act="duplicate">${icon('plus')}<span>${l.kind === 'packing' ? 'Kopírovať na ďalšiu dovolenku' : 'Vytvoriť kópiu zoznamu'}</span></button>
        <button type="button" class="btn btn-danger-ghost btn-block" data-act="delete">${icon('trash')}<span>Zmazať zoznam</span></button>
      </div>`
  });
  wireHelp(s.root);
  const form = s.root.querySelector('[data-form]');
  form.group.addEventListener('change', () => {
    form.newGroup.hidden = form.group.value !== '__new';
    if (!form.newGroup.hidden) form.newGroup.focus();
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    // skupina: existujúca, nová alebo žiadna
    let gid = form.group.value;
    if (gid === '__new') gid = form.newGroup.value.trim() ? await org.createGroup(form.newGroup.value) : org.groupOf(listId);
    if (gid !== org.groupOf(listId)) await org.setListGroup(listId, gid);
    const patch = { name: form.name.value.trim() || l.name, kind: form.kind.value };
    if (patch.kind === 'packing') patch.extra = readPacking(form);
    if (owner) patch.shared = form.shared.checked;
    const sharingChanged = owner && patch.shared !== l.shared;
    const hide = form.hidden.checked;
    const hideChanged = hide !== hidden.isHidden(listId);
    const res = await store.updateList(listId, patch);
    await s.close();
    if (hideChanged) {
      if (hide && !hidden.hasPin() && !(await hidden.setupPin())) return toast('Zoznam ostal viditeľný – PIN nebol nastavený.');
      if (hide) await hidden.requestUnlock(); // práve tu je odomknuté; istota pri inom zariadení
      await hidden.setHidden(listId, hide);
      // Bez návodu v toaste: na prehľade by prezradil skrytý zoznam každému, kto sa pozerá na displej.
      toast(hide ? 'Zoznam je skrytý.' : 'Zoznam je opäť viditeľný v prehľade.', { type: 'success' });
      return;
    }
    if (sharingChanged) toast(patch.shared ? 'Zoznam je teraz zdieľaný s partnerom.' : 'Zoznam je teraz súkromný.', { type: 'success' });
    else if (patch.kind !== (l.kind || '')) {
      const n = (res && res.forgotten) || 0;
      const gone = n ? ` Z návrhov ${n === 1 ? 'zmizla 1 položka' : n <= 4 ? `zmizli ${n} položky` : `zmizlo ${n} položiek`}.` : '';
      toast(patch.kind ? `Typ zoznamu: ${KINDS[patch.kind].label}.${gone}` : 'Zoznam je teraz nákupný.', { type: 'success' });
    }
  });

  s.root.querySelector('[data-act=unpack]')?.addEventListener('click', async () => {
    const n = await store.uncheckAll(listId);
    await s.close();
    toast(`Odznačené: ${n}. Môžeš baliť znova.`, { type: 'success' });
  });
  s.root.querySelector('[data-act=archive]').addEventListener('click', async () => {
    const on = !org.isArchived(listId);
    await org.setArchived(listId, on);
    await s.close();
    if (on) {
      toast('Zoznam je v archíve. Nájdeš ho v prehľade v záložke Archív.', { type: 'success' });
      if (onArchived) onArchived();
    } else toast('Zoznam je späť v prehľade.', { type: 'success' });
  });
  s.root.querySelector('[data-act=import]').addEventListener('click', async () => {
    await s.close();
    openImportSheet(listId);
  });
  s.root.querySelector('[data-act=duplicate]').addEventListener('click', async () => {
    const copy = await store.duplicateList(listId, `${l.name} – kópia`);
    await s.close();
    if (copy) {
      toast('Kópia je vytvorená. Premenuj ju v nastaveniach zoznamu.', { type: 'success' });
      if (onDuplicated) onDuplicated(copy);
    }
  });
  s.root.querySelector('[data-act=clear]')?.addEventListener('click', async () => {
    const undo = await store.clearChecked(listId);
    await s.close();
    undoToast('Odškrtnuté položky sú vymazané.', undo);
  });

  s.root.querySelector('[data-act=delete]').addEventListener('click', async () => {
    const extra = l.shared ? ' Zoznam zmizne aj partnerovi.' : '';
    const ok = await confirmDialog({
      title: 'Zmazať zoznam?',
      text: `Zoznam „${l.name}“ aj so všetkými položkami bude zmazaný.${extra}`,
      confirmLabel: 'Zmazať',
      danger: true
    });
    if (!ok) return;
    await store.deleteList(listId);
    await s.close();
    toast(`Zoznam „${l.name}“ je zmazaný.`, { type: 'success' });
    onDeleted && onDeleted();
  });
}
