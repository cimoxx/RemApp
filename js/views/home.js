// Domovská obrazovka: prehľad zoznamov so záložkami (typ zoznamu + vlastné skupiny), archívom
// a vyhľadávaním naprieč zoznamami aj položkami.
import * as store from '../store.js';
import { icon, openSheet, toast, confirmDialog } from '../ui.js';
import { ago, escapeHtml, normalize } from '../util.js';
import * as org from '../organize.js';
import { KINDS, TRIP_TYPES, listExtra } from '../kinds.js';
import { openListForm } from './list-form.js';
import * as hidden from '../hidden.js';
import * as push from '../push.js';
import { getUi, setUi } from '../ui-prefs.js';
import { logoSvg } from '../theme.js';

const TAB_KEY = 'remapp_home_tab';
const PUSH_ASK_NO = 'remapp_push_ask_no'; // „Nie, tu nie“ platí iba pre toto zariadenie

/** Upozornenia máš zapnuté k účtu, ale tu ešte nie (nové zariadenie, preinštalovaná appka). */
function pushAskHtml() {
  try {
    if (localStorage.getItem(PUSH_ASK_NO)) return '';
  } catch (_) { return ''; }
  const me = store.state.me;
  if (!me || !getUi('pushWanted', false) || push.isEnabledHere(me)) return '';
  const s = push.support();
  if (s !== 'ok') return '';
  return `
    <div class="tip-card push-ask" role="note">
      <p class="tip-text">${icon('bell')} <b>Upozornenia</b> máš zapnuté na inom zariadení. Zapnúť ich aj tu? Telefón sa ťa raz opýta na povolenie.</p>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-act="push-yes">Zapnúť</button>
        <button type="button" class="btn btn-ghost" data-act="push-no">Tu nie</button>
      </div>
    </div>`;
}

/** Krátky dialóg s jedným textovým poľom (názov skupiny). Vráti text alebo null. */
function promptName(title, value = '', label = 'Názov skupiny') {
  return new Promise(resolve => {
    let out = null;
    const s = openSheet({
      title,
      content: `
        <form class="form" data-form>
          <label class="field">
            <span class="field-label">${escapeHtml(label)}</span>
            <input class="input" name="name" maxlength="30" value="${escapeHtml(value)}" placeholder="napr. Rodina, Dovolenky 2027" required autocomplete="off" enterkeyhint="done">
          </label>
          <button type="submit" class="btn btn-primary btn-block">Uložiť</button>
        </form>`,
      onClose: () => resolve(out)
    });
    const form = s.root.querySelector('[data-form]');
    form.addEventListener('submit', e => {
      e.preventDefault();
      out = form.name.value.trim() || null;
      s.close();
    });
    setTimeout(() => form.name.focus(), 250);
  });
}

export function mountHome(root, ctx) {
  let reorder = false;
  let tab = 'all';
  try { tab = sessionStorage.getItem(TAB_KEY) || 'all'; } catch (_) { /* nevadí */ }
  let query = '';

  root.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <span class="brand-logo app-logo" aria-hidden="true">${logoSvg()}</span>
        <div class="brand-text">
          <h1 class="brand-name">Zoznamy</h1>
          <div class="brand-sub">Všetko na jednom mieste</div>
        </div>
      </div>
      <div class="topbar-actions">
        <span data-slot="sync"></span>
        <button type="button" class="icon-btn" data-act="search" aria-label="Hľadať" aria-expanded="false">${icon('search')}</button>
        <a class="icon-btn" href="#/settings" aria-label="Nastavenia">${icon('settings')}</a>
      </div>
    </header>
    <div class="home-search" hidden>
      <input class="input" type="search" id="home-search" placeholder="Hľadať zoznam alebo položku…" autocomplete="off" enterkeyhint="search" aria-label="Hľadať zoznam alebo položku">
    </div>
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

  // Vyhľadávanie: lupa v hlavičke otvorí pole, výsledky nahradia záložky.
  const searchBox = root.querySelector('.home-search');
  const searchInput = root.querySelector('#home-search');
  const searchBtn = root.querySelector('[data-act=search]');
  searchBtn.addEventListener('click', () => {
    const open = searchBox.hidden;
    searchBox.hidden = !open;
    searchBtn.setAttribute('aria-expanded', String(open));
    if (open) searchInput.focus();
    else {
      query = '';
      searchInput.value = '';
      render();
    }
  });
  searchInput.addEventListener('input', () => {
    query = searchInput.value.trim();
    render();
  });
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Escape') searchBtn.click();
  });

  const setTab = t => {
    tab = t;
    reorder = false;
    try { sessionStorage.setItem(TAB_KEY, t); } catch (_) { /* nevadí */ }
    render();
  };

  main.addEventListener('click', async e => {
    const btn = e.target.closest('[data-act], [data-tab], [data-open]');
    if (!btn) return;
    if (btn.dataset.tab) return setTab(btn.dataset.tab);
    if (btn.dataset.open) return ctx.navigate(`#/list/${btn.dataset.open}`);
    if (btn.dataset.act === 'push-yes') {
      btn.disabled = true;
      try {
        await push.enable(store.state.me); // priamo z ťuknutia – inak iPhone povolenie neukáže
        setUi({ pushWanted: true });
        toast('Upozornenia sú zapnuté aj tu.', { type: 'success' });
      } catch (err) {
        toast(err.message || 'Upozornenia sa nepodarilo zapnúť.', { type: 'error' });
      }
      return render();
    }
    if (btn.dataset.act === 'push-no') {
      try { localStorage.setItem(PUSH_ASK_NO, '1'); } catch (_) { /* nevadí */ }
      toast('Dobre. Zapneš ich v Nastavenia → Upozornenia.');
      return render();
    }
    const id = btn.closest('[data-id]')?.dataset.id;
    if (btn.dataset.act === 'new-group') {
      const name = await promptName('Nová skupina');
      if (!name) return;
      const gid = await org.createGroup(name);
      setTab(`group:${gid}`);
      toast('Skupina je vytvorená. Zoznamy do nej pridáš v nastaveniach zoznamu (⋮ → Skupina).', { type: 'success', duration: 5000 });
      return;
    }
    if (btn.dataset.act === 'rename-group') {
      const g = org.groups().find(x => `group:${x.id}` === tab);
      const name = g && await promptName('Premenovať skupinu', g.name);
      if (name) await org.renameGroup(g.id, name);
      return;
    }
    if (btn.dataset.act === 'delete-group') {
      const g = org.groups().find(x => `group:${x.id}` === tab);
      if (!g) return;
      const ok = await confirmDialog({ title: 'Zmazať skupinu?', text: `Skupina „${g.name}“ zmizne. Zoznamy v nej ostanú, len budú bez skupiny.`, confirmLabel: 'Zmazať', danger: true });
      if (!ok) return;
      await org.deleteGroup(g.id);
      setTab('all');
      return;
    }
    if (btn.dataset.act === 'unarchive') {
      await org.setArchived(id, false);
      toast('Zoznam je späť v prehľade.', { type: 'success' });
      return;
    }
    if (btn.dataset.act === 'open' && !reorder) ctx.navigate(`#/list/${id}`);
    if (btn.dataset.act === 'reorder') {
      reorder = !reorder;
      render();
    }
    if (btn.dataset.act === 'lock-hidden') {
      hidden.lock();
      return;
    }
    if (btn.dataset.act === 'up') store.moveList(id, -1, l => !hidden.isHidden(l.id) && inTab(l));
    if (btn.dataset.act === 'down') store.moveList(id, 1, l => !hidden.isHidden(l.id) && inTab(l));
  });

  const kindKey = l => l.kind || '';
  /** Patrí zoznam do aktuálnej záložky? (archív má vlastnú záložku) */
  function inTab(l, archived = org.archivedIds()) {
    if (tab === 'archive') return archived.has(l.id);
    if (archived.has(l.id)) return false;
    if (tab.startsWith('kind:')) return kindKey(l) === tab.slice(5);
    if (tab.startsWith('group:')) return org.groupOf(l.id) === tab.slice(6);
    return true;
  }

  function tabsHtml(visible, archived) {
    const live = visible.filter(l => !archived.has(l.id));
    const kinds = Object.keys(KINDS).filter(k => live.some(l => kindKey(l) === k));
    const groups = org.groups();
    const arch = visible.filter(l => archived.has(l.id)).length;
    const valid = tab === 'all' || (tab.startsWith('kind:') && kinds.includes(tab.slice(5)) && kinds.length > 1) ||
      (tab.startsWith('group:') && groups.some(g => g.id === tab.slice(6))) || (tab === 'archive' && arch);
    if (!valid) tab = 'all';
    const chip = (t, label, n) => `<button type="button" class="chip chip-sm tab-chip${tab === t ? ' is-on' : ''}" role="tab" aria-selected="${tab === t}" data-tab="${t}">${label}${n != null ? ` <span class="tab-count">${n}</span>` : ''}</button>`;
    return `
      <div class="home-tabs" role="tablist" aria-label="Triedenie zoznamov">
        ${chip('all', 'Všetko', live.length)}
        ${kinds.length > 1 ? kinds.map(k => chip(`kind:${k}`, `<span aria-hidden="true">${KINDS[k].emoji}</span> ${KINDS[k].label}`, live.filter(l => kindKey(l) === k).length)).join('') : ''}
        ${groups.map(g => chip(`group:${g.id}`, `${icon('folder', 'icon-xs')} ${escapeHtml(g.name)}`, live.filter(l => org.groupOf(l.id) === g.id).length)).join('')}
        ${arch ? chip('archive', `${icon('archive', 'icon-xs')} Archív`, arch) : ''}
        <button type="button" class="chip chip-sm tab-chip tab-add" data-act="new-group">${icon('plus', 'icon-xs')} Skupina</button>
      </div>`;
  }

  function searchHtml(visible) {
    const q = normalize(query);
    const archived = org.archivedIds();
    const lists = visible.filter(l => normalize(l.name).includes(q));
    const items = [];
    for (const l of visible) {
      for (const it of store.itemsOf(l.id)) {
        if (normalize(it.name).includes(q)) items.push({ it, l });
      }
    }
    items.sort((a, b) => a.it.checked - b.it.checked || b.it.updatedAt - a.it.updatedAt);
    if (!lists.length && !items.length) {
      return `<div class="state state-compact"><div class="state-emoji" aria-hidden="true">🔍</div><p class="state-title">Nič som nenašiel</p><p class="state-text">Skús iné slovo. Hľadám v názvoch zoznamov aj položiek, aj v archíve.</p></div>`;
    }
    return `
      ${lists.length ? `<div class="section-head"><h2 class="section-title">Zoznamy</h2></div>
        <div class="cards">${lists.map((l, i) => card(l, i, lists.length, false, archived.has(l.id))).join('')}</div>` : ''}
      ${items.length ? `<div class="section-head"><h2 class="section-title">Položky <span class="tab-count">${items.length}</span></h2></div>
        <div class="search-results">${items.slice(0, 40).map(({ it, l }) => `
          <button type="button" class="search-row" data-open="${escapeHtml(l.id)}">
            <span class="search-name${it.checked ? ' is-done' : ''}">${escapeHtml(it.name)}${it.qty ? ` <span class="search-qty">${escapeHtml(it.qty)}</span>` : ''}</span>
            <span class="search-where">${escapeHtml(l.name)}${archived.has(l.id) ? ' · archív' : ''}${it.checked ? ' · ✓' : ''}</span>
          </button>`).join('')}</div>
        ${items.length > 40 ? `<p class="card-help">…a ${items.length - 40} ďalších. Spresni hľadanie.</p>` : ''}` : ''}`;
  }

  function render() {
    const all = store.sortedLists();
    const visible = all.filter(l => !hidden.isHidden(l.id) || hidden.isUnlocked());
    if (query) {
      main.innerHTML = searchHtml(visible);
      return;
    }
    const archived = org.archivedIds();
    const base = all.filter(l => !hidden.isHidden(l.id));
    const tabs = base.length ? tabsHtml(base, archived) : '';
    const lists = base.filter(l => inTab(l, archived));
    const secret = hidden.isUnlocked() ? all.filter(l => hidden.isHidden(l.id)) : [];
    const secretHtml = secret.length ? `
      <div class="section-head section-hidden">
        <h2 class="section-title">${icon('lock')} Skryté zoznamy</h2>
        <button type="button" class="link-btn" data-act="lock-hidden">${icon('lock')} Zamknúť</button>
      </div>
      <div class="cards cards-hidden">
        ${secret.map(l => card(l, 0, 1, true)).join('')}
      </div>` : '';
    const group = tab.startsWith('group:') ? org.groups().find(g => g.id === tab.slice(6)) : null;
    const groupBar = group ? `
      <div class="group-bar">
        <button type="button" class="link-btn" data-act="rename-group">${icon('pencil', 'icon-xs')} Premenovať</button>
        <button type="button" class="link-btn link-danger" data-act="delete-group">${icon('trash', 'icon-xs')} Zmazať skupinu</button>
      </div>` : '';
    if (base.length && !lists.length) {
      main.innerHTML = `${tabs}${groupBar}
        <div class="state state-compact">
          <div class="state-emoji" aria-hidden="true">${group ? '📁' : '🗂️'}</div>
          <p class="state-title">${group ? 'Skupina je prázdna' : 'Nič tu nie je'}</p>
          <p class="state-text">${group ? 'Zoznam do skupiny pridáš v jeho nastaveniach: otvor zoznam → ⋮ → Skupina.' : 'Vyber inú záložku.'}</p>
        </div>${secretHtml}`;
      return;
    }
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
    const isArchive = tab === 'archive';
    main.innerHTML = `${tab === 'all' ? pushAskHtml() : ''}${tabs}${groupBar}
      ${isArchive ? '<p class="card-help archive-help">Archivované zoznamy nevidno v prehľade, notifikácie a dáta ostávajú. Vrátiš ich ikonou vpravo alebo v nastaveniach zoznamu.</p>' : ''}
      ${lists.length > 1 && !isArchive ? `<div class="section-head section-head-tight">
        <span></span>
        <button type="button" class="link-btn" data-act="reorder">${reorder ? 'Hotovo' : `${icon('sort')} Zoradiť`}</button>
      </div>` : ''}
      <div class="cards">
        ${lists.map((l, i) => card(l, i, lists.length, false, isArchive)).join('')}
      </div>${tab === 'all' ? secretHtml : ''}`;
    // vybraná záložka musí byť vidieť (pri veľa skupinách je riadok posúvateľný)
    const on = main.querySelector('.tab-chip.is-on');
    if (on) on.parentElement.scrollLeft = Math.max(0, on.offsetLeft - 16);
  }

  function card(l, i, n, isSecret = false, isArchived = false) {
    const ro = reorder && !isSecret && !isArchived;
    const pending = store.pendingCount(l.id);
    const total = store.itemsOf(l.id).length;
    const mine = store.isOwner(l);
    const kind = l.shared ? (mine ? 'Zdieľaný' : 'Zdieľaný partnerom') : 'Súkromný';
    // Počet je v odznaku; druhý riadok ukáže, čo naposledy pribudlo.
    const latest = pending ? store.itemsOf(l.id).filter(it => !it.checked).reduce((a, b) => (b.createdAt > a.createdAt ? b : a)) : null;
    const meta = total === 0 ? 'prázdny' : pending === 0 ? 'všetko kúpené' : `naposledy ${escapeHtml(latest.name)} · ${ago(latest.createdAt)}`;
    return `
      <div class="list-card${ro ? ' is-reorder' : ''}${isSecret ? ' is-hidden-list' : ''}${isArchived && !query ? ' is-archived' : ''}" data-id="${escapeHtml(l.id)}">
        <button type="button" class="list-card-main" data-act="open" ${ro ? 'tabindex="-1"' : ''}>
          <span class="list-kind ${l.shared ? 'is-shared' : 'is-private'}" title="${kind}">${icon(l.shared ? 'users' : 'lock')}</span>
          <span class="list-text">
            <span class="list-name">${l.kind && KINDS[l.kind] ? `<span aria-hidden="true">${l.kind === 'packing' ? (TRIP_TYPES[listExtra(l).tripType] || TRIP_TYPES.other).emoji : KINDS[l.kind].emoji}</span> ` : ''}${escapeHtml(l.name)}</span>
            <span class="list-meta">${kind} · ${meta}</span>
          </span>
          ${ro || (isArchived && !query) ? '' : `<span class="count-badge${pending ? '' : ' is-zero'}" aria-label="${pending} nevybavených">${pending || icon('check')}</span>`}
        </button>
        ${isArchived && !query ? `<button type="button" class="icon-btn card-side-btn" data-act="unarchive" aria-label="Vrátiť ${escapeHtml(l.name)} z archívu">${icon('unarchive')}</button>` : ''}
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
