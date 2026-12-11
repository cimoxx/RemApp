// Kontrola položiek rozpoznaných hlasom pred pridaním (režim „Najprv skontrolovať“).
import { openSheet, icon } from '../ui.js';
import { escapeHtml, normalize, plural } from '../util.js';
import { categoryOf, guessCategory } from '../categories.js';

/**
 * entries = [{ name, qty }]; openKeys = normalizované názvy, ktoré už v zozname čakajú.
 * onConfirm(vybrané položky), onRetry() = hovoriť znova.
 */
export function openVoiceReview({ transcript, entries, openKeys, merged, onConfirm, onRetry }) {
  const rows = entries.map((e, i) => {
    const inList = openKeys.has(normalize(e.name));
    const h = merged.get(normalize(e.name));
    const cat = categoryOf(h ? h.category : guessCategory(e.name));
    return `
      <li class="voice-row" data-i="${i}">
        <input type="checkbox" class="voice-check" ${inList ? '' : 'checked'} aria-label="Pridať ${escapeHtml(e.name)}">
        <span class="voice-emoji" aria-hidden="true">${cat.emoji}</span>
        <input class="input voice-name" value="${escapeHtml(e.name)}" maxlength="80" aria-label="Názov">
        <input class="input voice-qty" value="${escapeHtml(e.qty)}" maxlength="24" placeholder="množ." aria-label="Množstvo">
        ${inList ? '<span class="voice-tag">už je v zozname</span>' : e.heard ? `<span class="voice-tag voice-fixed">opravené z „${escapeHtml(e.heard)}“</span>` : ''}
      </li>`;
  }).join('');

  let confirmed = false;
  const s = openSheet({
    title: 'Rozpoznané položky',
    content: `
      <p class="voice-heard">${icon('mic', 'icon-xs')} „${escapeHtml(transcript)}“</p>
      <ul class="voice-list">${rows}</ul>
      <p class="card-help voice-help">Oprav, čo treba. Odškrtnuté položky sa nepridajú.</p>
      <div class="btn-row">
        <button type="button" class="btn btn-ghost" data-act="retry">${icon('mic')}<span>Znova</span></button>
        <button type="button" class="btn btn-primary" data-act="ok"></button>
      </div>`
  });

  const okBtn = s.root.querySelector('[data-act=ok]');
  const selected = () => [...s.root.querySelectorAll('.voice-row')]
    .filter(r => r.querySelector('.voice-check').checked)
    .map(r => ({ name: r.querySelector('.voice-name').value.trim(), qty: r.querySelector('.voice-qty').value.trim() }))
    .filter(e => e.name);
  const refresh = () => {
    const n = selected().length;
    okBtn.textContent = n ? `Pridať ${n} ${plural(n, ['položku', 'položky', 'položiek'])}` : 'Nič nepridať';
  };
  s.root.addEventListener('input', refresh);
  s.root.addEventListener('change', refresh);
  refresh();

  okBtn.addEventListener('click', async () => {
    if (confirmed) return;
    confirmed = true;
    const items = selected();
    await s.close();
    if (items.length) onConfirm(items);
  });
  s.root.querySelector('[data-act=retry]').addEventListener('click', async () => {
    await s.close();
    onRetry();
  });
}
