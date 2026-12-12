// Domovská obrazovka: prehľad zoznamov.
import * as store from '../store.js';
import { icon } from '../ui.js';
import { ago, escapeHtml } from '../util.js';
import { KINDS, TRIP_TYPES, listExtra } from '../kinds.js';
import { openListForm } from './list-form.js';
import * as hidden from '../hidden.js';

export function mountHome(root, ctx) {
  let reorder = false;

  root.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <img class="brand-logo" src="icons/icon-192.png" alt="" width="46" height="46" draggable="false">
        <div class="brand-text">
          <h1 class="brand-name">RemApp</h1>
          <div class="brand-sub">Nákupné zoznamy</div>
        </div>
      </div>
      <div class="topbar-actions">
        <span data-slot="sync"></span>
        <a class="icon-btn" href="#/settings" aria-label="Nastavenia">${icon('settings')}</a>
      </div>
    </header>
    <main class="scroll" id="home-main"></main>
    <div class="fab-wrap">
      <button type="button" class="fab" data-act="new" aria-label="Nový zoznam">${icon('plus')}<span class="fab-label" aria-hidden="true">Nový zoznam</span></button>
    </div>`;

  const main = root.querySelector('#home-main');
  root.querySelector('[data-slot=sync]').replaceWith(ctx.syncPill);
  hidden.bindSecretEntry(root.querySelector('.brand'));
  root.querySelector('[data-act=new]').addEventListener('click', () => openListForm({ onCreated: l => ctx.navigate(`#/list/${l.id}`) }));
  // Plávajúce tlačidlo: pri posúvaní nadol sa zmenší na „+“, pri posúvaní nahor sa znova rozšíri.
  const fab = root.querySelector('.fab');
  let lastTop = 0;
  main.addEventListener('scroll', () => {
    const top = main.scrollTop;
    if (Math.abs(top - lastTop) < 6) return;
    fab.classList.toggle('is-compact', top > lastTop && top > 24);
    lastTop = top;
  }, { passive: true });

  main.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('[data-id]')?.dataset.id;
    if (btn.dataset.act === 'open' && !reorder) ctx.navigate(`#/list/${id}`);
    if (btn.dataset.act === 'reorder') {
      reorder = !reorder;
      render();
    }
    if (btn.dataset.act === 'lock-hidden') {
      hidden.lock();
      return;
    }
    if (btn.dataset.act === 'up') store.moveList(id, -1, l => !hidden.isHidden(l.id));
    if (btn.dataset.act === 'down') store.moveList(id, 1, l => !hidden.isHidden(l.id));
  });

  function render() {
    const all = store.sortedLists();
    const lists = all.filter(l => !hidden.isHidden(l.id));
    const secret = hidden.isUnlocked() ? all.filter(l => hidden.isHidden(l.id)) : [];
    const secretHtml = secret.length ? `
      <div class="section-head section-hidden">
        <h2 class="section-title">${icon('lock')} Skryté zoznamy</h2>
        <button type="button" class="link-btn" data-act="lock-hidden">${icon('lock')} Zamknúť</button>
      </div>
      <div class="cards cards-hidden">
        ${secret.map(l => card(l, 0, 1, true)).join('')}
      </div>` : '';
    if (!lists.length && secretHtml) {
      main.innerHTML = secretHtml;
      return;
    }
    if (!lists.length) {
      main.innerHTML = ctx.isLoading()
        ? `<div class="state"><div class="spinner" aria-hidden="true"></div><p class="state-title">Načítavam zoznamy…</p></div>`
        : `<div class="state">
             <div class="state-emoji" aria-hidden="true">🛒</div>
             <p class="state-title">Zatiaľ nemáš žiadny zoznam</p>
             <p class="state-text">Vytvor prvý – napríklad <b>Lidl</b>, <b>Drogéria</b> alebo <b>Chata</b>. Zdieľaný zoznam uvidí aj partner, súkromný iba ty.</p>
           </div>`;
      return;
    }
    main.innerHTML = `
      <div class="section-head">
        <h2 class="section-title">Zoznamy</h2>
        ${lists.length > 1 ? `<button type="button" class="link-btn" data-act="reorder">${reorder ? 'Hotovo' : `${icon('sort')} Zoradiť`}</button>` : ''}
      </div>
      <div class="cards">
        ${lists.map((l, i) => card(l, i, lists.length)).join('')}
      </div>${secretHtml}`;
  }

  function card(l, i, n, isSecret = false) {
    const ro = reorder && !isSecret;
    const pending = store.pendingCount(l.id);
    const total = store.itemsOf(l.id).length;
    const mine = store.isOwner(l);
    const kind = l.shared ? (mine ? 'Zdieľaný' : 'Zdieľaný partnerom') : 'Súkromný';
    // Počet je v odznaku; druhý riadok ukáže, čo naposledy pribudlo.
    const latest = pending ? store.itemsOf(l.id).filter(it => !it.checked).reduce((a, b) => (b.createdAt > a.createdAt ? b : a)) : null;
    const meta = total === 0 ? 'prázdny' : pending === 0 ? 'všetko kúpené' : `naposledy ${escapeHtml(latest.name)} · ${ago(latest.createdAt)}`;
    return `
      <div class="list-card${ro ? ' is-reorder' : ''}${isSecret ? ' is-hidden-list' : ''}" data-id="${escapeHtml(l.id)}">
        <button type="button" class="list-card-main" data-act="open" ${ro ? 'tabindex="-1"' : ''}>
          <span class="list-kind ${l.shared ? 'is-shared' : 'is-private'}" title="${kind}">${icon(l.shared ? 'users' : 'lock')}</span>
          <span class="list-text">
            <span class="list-name">${l.kind && KINDS[l.kind] ? `<span aria-hidden="true">${l.kind === 'packing' ? (TRIP_TYPES[listExtra(l).tripType] || TRIP_TYPES.other).emoji : KINDS[l.kind].emoji}</span> ` : ''}${escapeHtml(l.name)}</span>
            <span class="list-meta">${kind} · ${meta}</span>
          </span>
          ${ro ? '' : `<span class="count-badge${pending ? '' : ' is-zero'}" aria-label="${pending} nevybavených">${pending || icon('check')}</span>`}
        </button>
        ${ro ? `
          <div class="reorder-btns">
            <button type="button" class="icon-btn" data-act="up" aria-label="Posunúť vyššie" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
            <button type="button" class="icon-btn" data-act="down" aria-label="Posunúť nižšie" ${i === n - 1 ? 'disabled' : ''}>${icon('down')}</button>
          </div>` : ''}
      </div>`;
  }

  render();
  return { update: render, destroy() {} };
}
