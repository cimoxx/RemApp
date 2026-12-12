// Obrazovka zoznamu: položky podľa oddelení, sekcia „V košíku“, pridávanie dole pri palci.
// Ťuk na položku = úprava, ťuk na krúžok = odškrtnúť, potiahnutie doprava = kúpené (jemná animácia),
// potiahnutie doľava = zmazať (toast Späť). Ikona oddelenia je vpravo od názvu.
import * as store from '../store.js';
import { categoryOf } from '../categories.js';
import { kindOf, parseExtra, formatPrice, formatDate, stars, listExtra, TRIP_TYPES, PACK_CATS, TEMPLATES, guessPackCat, expandTemplate } from '../kinds.js';
import { suggest, topItems } from '../history.js';
import { icon, toast, undoToast, keepFocus } from '../ui.js';
import { escapeHtml, normalize, parseQuickInput, haptic, plural } from '../util.js';
import { openListSettings } from './list-form.js';
import { openImportSheet } from './import.js';
import { filterHistory } from '../hidden.js';

// História pre návrhy: bez položiek zo zamknutých skrytých zoznamov.
const hist = () => filterHistory(store.mergedHistory());
import { openItemEditor } from './item-editor.js';
import { openVoiceReview } from './voice-review.js';
import { autocorrect } from '../autocorrect.js';
import { voiceSupported, listen, parseSpoken, resolveName, getVoiceMode } from '../voice.js';

const LONG_PRESS_MS = 480;
const TIP_KEY = 'remapp_tip_gestures';
const VOICE_TIP_KEY = 'remapp_tip_voice';
let nudgedThisSession = false; // ukážka gest sa prehrá najviac raz za otvorenie appky
const seen = key => { try { return !!localStorage.getItem(key); } catch (_) { return true; } };
const markSeen = key => { try { localStorage.setItem(key, '1'); } catch (_) { /* nevadí */ } };
const TIP_HTML = `
  <div class="tip-card" role="note">
    <p class="tip-text"><b>Potiahni položku doprava</b> = kúpené, <b>doľava</b> = zmazať. Ťuk na položku ju upraví, ťuk na krúžok ju odškrtne.</p>
    <button type="button" class="btn btn-ghost tip-ok" data-act="tip-ok">Rozumiem</button>
  </div>`;
const SWIPE_START_PX = 12;

export function mountList(root, ctx, listId) {
  root.innerHTML = `
    <header class="topbar">
      <button type="button" class="icon-btn" data-act="back" aria-label="Späť na zoznamy">${icon('back')}</button>
      <div class="topbar-title">
        <h1 class="title" id="lt-name"></h1>
        <div class="subtitle" id="lt-sub"></div>
      </div>
      <div class="topbar-actions">
        <span data-slot="sync"></span>
        <button type="button" class="icon-btn" data-act="settings" aria-label="Nastavenia zoznamu">${icon('more')}</button>
      </div>
    </header>
    <main class="scroll" id="items" aria-live="polite"></main>
    <div class="dock">
      <div class="suggest" id="suggest" role="listbox" aria-label="Návrhy" hidden></div>
      <div class="chips" id="chips" aria-label="Časté položky"></div>
      <div class="voice-bar" id="voice-bar" role="status" hidden>
        <span class="voice-rec" aria-hidden="true"></span>
        <span class="voice-bar-text"></span>
        <button type="button" class="icon-btn voice-stop" data-act="voice-stop" aria-label="Ukončiť diktovanie">${icon('x')}</button>
      </div>
      <form class="add-form" id="add-form" autocomplete="off">
        <input id="add-input" class="add-input" type="text" placeholder="Pridať položku…" enterkeyhint="enter"
          autocomplete="off" autocorrect="off" autocapitalize="sentences" spellcheck="false" maxlength="80"
          aria-label="Nová položka" aria-autocomplete="list" aria-controls="suggest">
        <button class="mic-btn" type="button" data-act="mic" aria-label="Hlasové zadávanie" aria-pressed="false" hidden>${icon('mic')}</button>
        <button class="add-btn" type="submit" aria-label="Pridať">${icon('plus')}</button>
      </form>
    </div>`;

  root.querySelector('[data-slot=sync]').replaceWith(ctx.syncPill);
  const $ = sel => root.querySelector(sel);
  const itemsEl = $('#items');
  const input = $('#add-input');
  const form = $('#add-form');
  const suggestEl = $('#suggest');
  const chipsEl = $('#chips');

  let suggestions = [];
  let active = -1;
  let flashId = null;
  let gesture = null;
  let renderPending = false;
  let settleId = null;
  let shop = store.isShopping(store.getList(listId)); // nákupný zoznam (oddelenia, návrhy) vs. iný
  let K = kindOf(store.getList(listId)); // texty a polia podľa typu zoznamu
  let listShared = false;

  $('[data-act=back]').addEventListener('click', () => ctx.back());
  $('[data-act=settings]').addEventListener('click', () => openListSettings(listId, {
    onDeleted: () => ctx.navigate('#/', { replace: true }),
    onDuplicated: copy => ctx.navigate(`#/list/${copy.id}`),
    onArchived: () => ctx.navigate('#/', { replace: true })
  }));
  keepFocus($('.add-btn'));
  keepFocus(suggestEl);
  keepFocus(chipsEl);

  /* ------------------------------------------------------------ RENDER */

  function openKeys() {
    return new Set(store.itemsOf(listId).filter(i => !i.checked).map(i => normalize(i.name)));
  }

  /* ------------------------------------------------------------ BALENIE */

  let packing = false;
  let packFor = ''; // pre koho sa práve pridáva ('' = spoločné)
  try { packFor = sessionStorage.getItem(`remapp_pack_for_${listId}`) || ''; } catch (_) { /* nevadí */ }
  const whom = it => parseExtra(it).forWhom || '';
  const packPeople = () => listExtra(store.getList(listId)).people || [];
  const tripOf = l => listExtra(l).tripType || 'other';
  const packCatOf = it => parseExtra(it).pcat || guessPackCat(it.name);
  const PACK_ORDER = Object.keys(PACK_CATS);

  /** Pamäť balenia: šablóna typu dovolenky + veci z minulých balení (rovnaký typ má prednosť). */
  function packHist() {
    const list = store.getList(listId);
    const trip = tripOf(list);
    const m = new Map();
    const put = (name, qty, pcat, ts, weight) => {
      const key = normalize(name);
      const h = m.get(key) || { key, displayName: name, count: 0, lastUsedAt: 0, category: 'ine', lastQty: qty || '', lastNote: '', pcat };
      h.count += weight;
      h.lastUsedAt = Math.max(h.lastUsedAt, ts || 0);
      m.set(key, h);
    };
    for (const [name, pcat, , qty] of TEMPLATES[trip] || []) put(name, qty, pcat, 0, 1);
    for (const l of store.sortedLists()) {
      if (l.id === listId || l.kind !== 'packing') continue;
      const w = tripOf(l) === trip ? 3 : 1;
      for (const it of store.itemsOf(l.id)) put(it.name, it.qty, parseExtra(it).pcat, it.createdAt, w);
    }
    return m;
  }
  /** Minulé balenia rovnakého typu dovolenky (najnovšie prvé) – na skopírovanie. */
  function pastPackings() {
    const trip = tripOf(store.getList(listId));
    return store.sortedLists()
      .filter(l => l.id !== listId && l.kind === 'packing' && tripOf(l) === trip && store.itemsOf(l.id).length)
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  async function addPackItems(entries, label) {
    let n = 0;
    for (const e of entries) {
      const r = await store.addItem(listId, { name: e.name, qty: e.qty || '', extra: JSON.stringify({ forWhom: e.forWhom || '', pcat: e.pcat || guessPackCat(e.name) }) });
      if (r.status === 'added' || r.status === 'restored') n++;
    }
    toast(`${label}: pridané ${n} ${plural(n, ['vec', 'veci', 'vecí'])}. Čo netreba, potiahni doľava.`, { type: 'success', duration: 5000 });
  }

  function render() {
    if (gesture) {
      renderPending = true;
      return;
    }
    renderPending = false;
    const list = store.getList(listId);
    if (!list) {
      toast('Tento zoznam už neexistuje alebo k nemu nemáš prístup.', { type: 'error' });
      ctx.navigate('#/', { replace: true });
      return;
    }
    $('#lt-name').textContent = list.name;
    shop = store.isShopping(list);
    packing = list.kind === 'packing';
    K = kindOf(list);
    listShared = !!list.shared;
    input.placeholder = K.placeholder;
    const items = store.itemsOf(listId);
    const open = items.filter(i => !i.checked);
    const done = items.filter(i => i.checked).sort((a, b) => b.checkedAt - a.checkedAt);
    // Darčeky: súčet cien nekúpených v hlavičke
    const sum = list.kind === 'gifts' ? open.reduce((t, i) => t + (Number(parseExtra(i).price) || 0), 0) : 0;
    $('#lt-sub').innerHTML = `${icon(list.shared ? 'users' : 'lock', 'icon-xs')} ${list.shared ? 'Zdieľaný' : 'Súkromný'} · ${packing && items.length
      ? `zbalené ${done.length}/${items.length}`
      : `${open.length} ${plural(open.length, ['položka', 'položky', 'položiek'])}`}${sum ? ` · ${formatPrice(sum)}` : ''}`;

    let html = '';
    if (!items.length && packing) {
      // Prázdne balenie: začať šablónou typu dovolenky alebo kópiou minulého balenia.
      const trip = TRIP_TYPES[tripOf(list)] || TRIP_TYPES.other;
      const ppl = packPeople();
      const tpl = expandTemplate(tripOf(list), ppl);
      const past = pastPackings()[0];
      html = `<div class="state">
          <div class="state-emoji" aria-hidden="true">${trip.emoji}</div>
          <p class="state-title">Čo zbaliť – ${escapeHtml(trip.label.toLowerCase())}</p>
          <p class="state-text">${ppl.length ? `Veci budú rozdelené pre: ${ppl.map(escapeHtml).join(', ')} a spoločné.` : 'Mená, pre koho balíš, doplníš v nastaveniach zoznamu (⋮).'}</p>
          <div class="state-actions">
            <button type="button" class="btn btn-primary btn-block" data-act="template">${icon('plus')}<span>Použiť šablónu (${tpl.length} ${plural(tpl.length, ['vec', 'veci', 'vecí'])})</span></button>
            ${past ? `<button type="button" class="btn btn-ghost btn-block" data-act="from-past" data-src="${escapeHtml(past.id)}">${icon('refresh')}<span>Ako minule: ${escapeHtml(past.name)}</span></button>` : ''}
          </div>
          <p class="state-text">Alebo píš dole – appka ti ponúkne veci z minulých dovoleniek tohto typu.</p>
          <button type="button" class="link-btn" data-act="import">Vložiť zoznam z Excelu</button>
        </div>`;
    } else if (!items.length) {
      html = `<div class="state">
          <div class="state-emoji" aria-hidden="true">📝</div>
          <p class="state-title">Zoznam je prázdny</p>
          <p class="state-text">${shop
            ? 'Napíš dole, čo treba kúpiť, a stlač Enter. Častú položku pridáš jedným ťuknutím na čip.'
            : 'Napíš dole, čo si chceš zapísať, a stlač Enter. Podrobnosti doplníš ťuknutím na položku.'}</p>
          <button type="button" class="link-btn" data-act="import">Vložiť zoznam z Excelu</button>
        </div>`;
    } else {
      const groups = new Map();
      for (const it of open) {
        if (!groups.has(it.category)) groups.set(it.category, []);
        groups.get(it.category).push(it);
      }
      if (packing) {
        // Balenie: skupina = osoba (spoločné najprv), v nej podľa typu veci.
        groups.clear();
        const ppl = packPeople();
        for (const it of open) {
          const w = whom(it);
          if (!groups.has(w)) groups.set(w, []);
          groups.get(w).push(it);
        }
        const keys = ['', ...ppl, ...[...groups.keys()].filter(k => k && !ppl.includes(k))];
        for (const k of keys) {
          const g = groups.get(k);
          if (!g) continue;
          g.sort((a, b) => PACK_ORDER.indexOf(packCatOf(a)) - PACK_ORDER.indexOf(packCatOf(b)) || a.order - b.order);
          const total = items.filter(i => whom(i) === k).length;
          html += `<section class="group" aria-label="${escapeHtml(k || 'Spoločné')}">
              <h2 class="group-title pack-title"><span>${escapeHtml(k || 'Spoločné')}</span><span class="pack-progress">${total - g.length}/${total}</span></h2>
              ${g.map(itemRow).join('')}
            </section>`;
        }
        groups.clear();
      } else if (!shop) {
        // Iný zoznam: bez oddelení, v poradí pridania.
        groups.clear();
        // Výlety: podľa dátumu (bez dátumu na konci), ostatné v poradí pridania.
        if (list.kind === 'trips') {
          const d = i => parseExtra(i).date || '9999-99-99';
          open.sort((a, b) => d(a).localeCompare(d(b)) || a.order - b.order);
        }
        if (open.length) groups.set('*', open);
      }
      for (const key of shop ? store.categoryOrder() : ['*']) {
        const g = groups.get(key);
        if (!g) continue;
        const c = shop ? categoryOf(key) : { label: 'Položky' };
        if (shop || list.kind !== 'trips') g.sort((a, b) => a.order - b.order);
        // Bez nadpisu oddelenia (ikona je pri položke) = viac položiek na obrazovke.
        html += `<section class="group" aria-label="${escapeHtml(c.label)}">${g.map(itemRow).join('')}</section>`;
      }
      if (!open.length) {
        html += `<div class="state state-compact"><div class="state-emoji" aria-hidden="true">🎉</div><p class="state-title">${K.allDone}</p></div>`;
      }
      if (done.length) {
        html += `<section class="group group-done">
            <div class="group-title group-title-done">
              <span>${K.done} <span class="group-count">${done.length}</span></span>
              <button type="button" class="link-btn link-danger" data-act="clear">Vymazať odškrtnuté</button>
            </div>
            ${done.map(itemRow).join('')}
          </section>`;
      }
    }
    const showTip = open.length > 0 && !seen(TIP_KEY);
    itemsEl.innerHTML = (showTip ? TIP_HTML.replace('= kúpené', `= ${K.swipe.toLowerCase()}`) : '') + html;
    settleId = null;
    if (showTip && !nudgedThisSession && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Jednorazová ukážka: prvá položka sa jemne pohne doprava (Kúpené) a doľava (Zmazať).
      nudgedThisSession = true;
      const first = itemsEl.querySelector('.item-row:not(.is-checked)');
      if (first) {
        first.classList.add('nudge');
        setTimeout(() => first.classList.remove('nudge'), 2700);
      }
    }

    if (flashId) {
      const row = itemsEl.querySelector(`[data-id="${CSS.escape(flashId)}"]`);
      if (row) {
        row.classList.add('flash');
        row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      flashId = null;
    }
    renderChips();
    if (input.value.trim()) renderSuggest();
  }

  function itemRow(it) {
    const x = parseExtra(it);
    const extraMeta = [
      x.forWhom && !(packing && !it.checked) ? (packing ? x.forWhom : `pre ${x.forWhom}`) : '',
      x.price ? formatPrice(x.price) : ''
    ].filter(Boolean);
    const meta = [...extraMeta, it.note].filter(Boolean).map(escapeHtml).join(' · ');
    const c = categoryOf(it.category);
    const settle = settleId === it.id ? ' settle' : '';
    const doneWord = K.swipe;
    const doneLow = doneWord.toLowerCase();
    // Kto pridal: iniciála partnera v zdieľanom zozname (vlastné položky bez značky).
    const by = listShared && it.createdBy && it.createdBy !== store.state.me ? store.personName(it.createdBy) : '';
    const side = x.date ? `<span class="item-qty item-date">${escapeHtml(formatDate(x.date))}</span>`
      : x.rating ? `<span class="item-stars" aria-label="hodnotenie ${x.rating} z 5">${stars(Number(x.rating))}</span>`
        : it.qty ? `<span class="item-qty">${escapeHtml(it.qty)}</span>` : '';
    return `
      <div class="item-row${it.checked ? ' is-checked' : ''}${settle}" data-id="${escapeHtml(it.id)}">
        <div class="item-swipe-bg item-swipe-done" aria-hidden="true">${icon(it.checked ? 'back' : 'check')}<span>${it.checked ? 'Vrátiť' : doneWord}</span></div>
        <div class="item-swipe-bg item-swipe-del" aria-hidden="true">${icon('trash')}<span>Zmazať</span></div>
        <div class="item-content" role="button" tabindex="0"
          aria-label="${escapeHtml(it.name)}${it.qty ? ', ' + escapeHtml(it.qty) : ''}${it.checked ? `, ${doneLow}` : ''}${by ? `, pridal(a) ${escapeHtml(by)}` : ''}. Upraviť"
          aria-description="Medzerník označí ako ${doneLow}, Delete zmaže.">
          <button type="button" class="check" data-act="toggle" role="checkbox" aria-checked="${it.checked}"
            aria-label="${it.checked ? 'Vrátiť do zoznamu' : `Označiť ako ${doneLow}`}: ${escapeHtml(it.name)}">${icon('check')}</button>
          <span class="item-main">
            <span class="item-title">
              <span class="item-name">${escapeHtml(it.name)}</span>
            </span>
            ${meta ? `<span class="item-note">${meta}</span>` : ''}
          </span>
          ${side}
          ${by ? `<span class="item-by" title="Pridal(a) ${escapeHtml(by)}" aria-hidden="true">${escapeHtml(by.charAt(0).toUpperCase())}</span>` : ''}
          ${packing ? `<span class="item-cat" title="${escapeHtml(PACK_CATS[packCatOf(it)].label)}" aria-hidden="true">${PACK_CATS[packCatOf(it)].emoji}</span>` : ''}
          ${shop ? `<span class="item-cat" title="${escapeHtml(c.label)}" aria-hidden="true">${c.emoji}</span>` : ''}
        </div>
      </div>`;
  }

  function renderChips() {
    if (packing) {
      const ppl = packPeople();
      if (packFor && !ppl.includes(packFor)) packFor = '';
      chipsEl.innerHTML = ppl.length
        ? `<span class="chips-label">Pridávam pre:</span>${['', ...ppl].map(p => `<button type="button" class="chip chip-sm${p === packFor ? ' is-on' : ''}" data-for="${escapeHtml(p)}" aria-pressed="${p === packFor}">${escapeHtml(p || 'Spoločné')}</button>`).join('')}`
        : '';
      chipsEl.hidden = !chipsEl.innerHTML;
      return;
    }
    if (!shop) {
      chipsEl.innerHTML = '';
      chipsEl.hidden = true;
      return;
    }
    const merged = hist();
    const chips = topItems(merged, { exclude: openKeys(), limit: 14 });
    chipsEl.innerHTML = chips.length
      ? chips.map(h => `<button type="button" class="chip" data-key="${escapeHtml(h.key)}"><span aria-hidden="true">${categoryOf(h.category).emoji}</span>${escapeHtml(h.displayName)}</button>`).join('')
      : merged.size ? '' : `<span class="chips-hint">Tu sa objavia položky, ktoré kupuješ najčastejšie.</span>`;
    chipsEl.hidden = !!input.value.trim() || !chipsEl.innerHTML;
  }

  function renderSuggest() {
    const q = input.value.trim();
    const packOpen = () => new Set(store.itemsOf(listId).filter(i => !i.checked && whom(i) === packFor).map(i => normalize(i.name)));
    suggestions = q && (shop || packing) ? suggest(q, packing ? packHist() : hist(), { exclude: packing ? packOpen() : openKeys(), limit: 5 }) : [];
    if (active >= suggestions.length) active = -1;
    chipsEl.hidden = (!packing && !!q) || !chipsEl.innerHTML;
    if (!suggestions.length) {
      suggestEl.hidden = true;
      suggestEl.innerHTML = '';
      input.removeAttribute('aria-activedescendant');
      return;
    }
    suggestEl.hidden = false;
    suggestEl.innerHTML = suggestions.map((h, i) => {
      const meta = [h.lastQty, h.lastNote].filter(Boolean).map(escapeHtml).join(' · ');
      return `<button type="button" class="suggest-row${i === active ? ' is-active' : ''}" role="option" id="sg-${i}" data-i="${i}" aria-selected="${i === active}">
          <span class="suggest-emoji" aria-hidden="true">${packing ? PACK_CATS[h.pcat || guessPackCat(h.displayName)].emoji : categoryOf(h.category).emoji}</span>
          <span class="suggest-name">${escapeHtml(h.displayName)}</span>
          ${meta ? `<span class="suggest-meta">${meta}</span>` : ''}
        </button>`;
    }).join('');
    if (active >= 0) input.setAttribute('aria-activedescendant', `sg-${active}`);
    else input.removeAttribute('aria-activedescendant');
  }

  /* ------------------------------------------------------------ ADD */

  async function add(entry) {
    // Pole vymazať iba vtedy, ak v ňom je stále ten istý text. Keď po ťuknutí na čip hneď
    // píšeš ďalšiu položku, rozpísaný text sa nesmie stratiť.
    const typed = input.value;
    if (packing) entry = { ...entry, extra: JSON.stringify({ forWhom: packFor, pcat: guessPackCat(entry.name) }) };
    const res = await store.addItem(listId, entry);
    if (res.status === 'exists') {
      toast(packing && packFor ? `„${res.item.name}“ už pre ${packFor} v zozname je.` : `„${res.item.name}“ už v zozname je.`);
      flashId = res.item.id;
      render();
    } else if (res.status === 'restored') {
      toast(`„${res.item.name}“ je späť v zozname.`);
      flashId = res.item.id;
    } else if (res.status === 'added') {
      flashId = res.item.id;
    }
    if (input.value === typed) {
      input.value = '';
      active = -1;
    }
    renderSuggest();
  }

  function addFromText(text) {
    const t = text.trim();
    if (!t) return;
    // Presná zhoda s históriou má prednosť pred rozpoznaním množstva („7 days“ ostane názvom).
    const h = hist().get(normalize(t));
    if (h) return add({ name: h.displayName });
    return add(parseQuickInput(t));
  }

  /* ------------------------------------------------------------ VOICE */

  const micBtn = $('[data-act=mic]');
  const placeholder = input.placeholder;
  let listening = null;
  micBtn.hidden = !voiceSupported();

  const voiceBar = $('#voice-bar');
  $('[data-act=voice-stop]').addEventListener('click', () => listening && listening.stop());

  function setListening(on) {
    if (on) {
      // Celý návod iba pri prvom diktovaní, potom krátka lišta.
      voiceBar.querySelector('.voice-bar-text').innerHTML = seen(VOICE_TIP_KEY)
        ? 'Počúvam… ukončíš slovom <b>„hotovo“</b>'
        : 'Počúvam… diktuj s pauzou medzi položkami. Ukončíš slovom <b>„hotovo“</b>, „to bude všetko“… alebo krížikom.';
      markSeen(VOICE_TIP_KEY);
    }
    voiceBar.hidden = !on;
    if (on) chipsEl.hidden = true;
    micBtn.classList.toggle('is-listening', on);
    micBtn.setAttribute('aria-pressed', String(on));
    micBtn.setAttribute('aria-label', on ? 'Ukončiť počúvanie' : 'Hlasové zadávanie');
    input.placeholder = on ? 'Počúvam…' : placeholder;
  }

  async function startVoice() {
    if (listening) return listening.stop();
    input.blur();
    input.value = '';
    renderSuggest();
    haptic(10);
    setListening(true);
    let text = '';
    try {
      listening = listen({ onInterim: t => { input.value = t; } });
      text = await listening.promise;
    } catch (err) {
      if (err.message) toast(err.message, { type: 'error' });
      return;
    } finally {
      listening = null;
      setListening(false);
      input.value = '';
      renderSuggest();
    }
    if (!text) return toast('Nič som nepočul. Skús to znova.');
    const merged = hist();
    const entries = parseSpoken(text).map(e => {
      const name = autocorrect(resolveName(e.name, merged), merged);
      return { ...e, name, heard: normalize(name) === normalize(e.name) ? '' : e.name };
    });
    if (!entries.length) return toast(`Nerozpoznal som žiadnu položku: „${text}“`);
    if (getVoiceMode() === 'direct') addMany(entries, text);
    else openVoiceReview({ transcript: text, entries, openKeys: openKeys(), merged, onConfirm: items => addMany(items), onRetry: startVoice });
  }

  async function addMany(entries, transcript) {
    const added = [];
    let skipped = 0;
    for (const e of entries) {
      const res = await store.addItem(listId, e);
      if (res.status === 'added' || res.status === 'restored') added.push(res.item.id);
      else skipped++;
    }
    if (added.length) flashId = added[added.length - 1];
    render();
    const n = added.length;
    const head = transcript ? `„${transcript}“ → ` : '';
    if (!n) return toast(`${head}všetko už v zozname je.`);
    const msg = `${head}pridané ${n} ${plural(n, ['položka', 'položky', 'položiek'])}${skipped ? `, ${skipped} už v zozname` : ''}`;
    undoToast(msg, async () => {
      for (const id of added) await store.deleteItem(id);
    });
  }

  micBtn.addEventListener('click', startVoice);

  form.addEventListener('submit', e => {
    e.preventDefault();
    if (active >= 0 && suggestions[active]) add({ name: suggestions[active].displayName });
    else addFromText(input.value);
    input.focus();
  });

  // Vložený viacriadkový text (bunky z Excelu, zoznam z poznámok) → okno importu s náhľadom.
  input.addEventListener('paste', e => {
    const text = (e.clipboardData || window.clipboardData)?.getData('text') || '';
    if (!/[\n\t]/.test(text.trim())) return;
    e.preventDefault();
    openImportSheet(listId, { text });
  });

  input.addEventListener('input', () => {
    active = -1;
    renderSuggest();
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault();
      active = (active + 1) % suggestions.length;
      renderSuggest();
    } else if (e.key === 'ArrowUp' && suggestions.length) {
      e.preventDefault();
      active = active <= 0 ? suggestions.length - 1 : active - 1;
      renderSuggest();
    } else if (e.key === 'Escape') {
      input.value = '';
      active = -1;
      renderSuggest();
    }
  });

  suggestEl.addEventListener('click', e => {
    const row = e.target.closest('[data-i]');
    if (row) {
      const h = suggestions[Number(row.dataset.i)];
      add({ name: h.displayName, qty: packing ? h.lastQty || '' : undefined });
    }
  });

  chipsEl.addEventListener('click', e => {
    const who = e.target.closest('[data-for]');
    if (who) {
      packFor = who.dataset.for;
      try { sessionStorage.setItem(`remapp_pack_for_${listId}`, packFor); } catch (_) { /* nevadí */ }
      haptic(6);
      renderChips();
      renderSuggest();
      return;
    }
    const chip = e.target.closest('[data-key]');
    if (!chip) return;
    const h = hist().get(chip.dataset.key);
    if (h) {
      haptic(8);
      add({ name: h.displayName });
    }
  });

  /* ------------------------------------------------------------ GESTURES */

  function toggle(id) {
    const it = store.state.items.get(id);
    if (!it) return;
    haptic(it.checked ? 6 : 14);
    store.toggleItem(id);
  }

  async function remove(id) {
    const it = store.state.items.get(id);
    const undo = await store.deleteItem(id);
    undoToast(`Zmazané: ${it ? it.name : 'položka'}`, undo);
  }

  itemsEl.addEventListener('click', async e => {
    const act = e.target.closest('[data-act]');
    // Krúžok z klávesnice (Enter/medzerník na tlačidle). Dotyk a myš rieši pointer gesto.
    if (act?.dataset.act === 'import') {
      openImportSheet(listId);
    } else if (act?.dataset.act === 'template') {
      const list = store.getList(listId);
      act.disabled = true;
      await addPackItems(expandTemplate(tripOf(list), packPeople()), 'Šablóna');
    } else if (act?.dataset.act === 'from-past') {
      // Ako minule: veci z posledného balenia rovnakého typu, pre tie isté osoby (ostatné ako spoločné).
      act.disabled = true;
      const ppl = packPeople();
      const src = store.itemsOf(act.dataset.src).slice().sort((a, b) => a.order - b.order);
      await addPackItems(src.map(it => {
        const x = parseExtra(it);
        return { name: it.name, qty: it.qty, forWhom: ppl.includes(x.forWhom) ? x.forWhom : '', pcat: x.pcat };
      }), 'Ako minule');
    } else if (act?.dataset.act === 'tip-ok') {
      markSeen(TIP_KEY);
      render();
    } else if (act?.dataset.act === 'toggle' && e.detail === 0) {
      toggle(act.closest('[data-id]').dataset.id);
    } else if (act?.dataset.act === 'clear') {
      const undo = await store.clearChecked(listId);
      undoToast('Odškrtnuté položky sú vymazané.', undo);
    }
  });

  itemsEl.addEventListener('keydown', e => {
    const content = e.target.closest('.item-content');
    if (!content || e.target !== content) return;
    const id = content.closest('[data-id]').dataset.id;
    if (e.key === ' ') {
      e.preventDefault();
      toggle(id);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      openItemEditor(id);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove(id);
    }
  });

  itemsEl.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (e.pointerType === 'touch' && e.clientX < 32) window.__remappEdgeAt = Date.now(); // poistka v app.js (route)
    const content = e.target.closest('.item-content');
    if (!content) return;
    const row = content.closest('.item-row');
    gesture = {
      row, content,
      id: row.dataset.id,
      pointerId: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      dx: 0,
      dir: 0,
      onCheck: !!e.target.closest('[data-act=toggle]'),
      mode: 'pending',
      timer: setTimeout(() => {
        if (gesture && gesture.mode === 'pending') {
          gesture.mode = 'long';
          row.classList.add('is-pressed');
          haptic(20);
        }
      }, LONG_PRESS_MS)
    };
  });

  itemsEl.addEventListener('pointermove', e => {
    const g = gesture;
    if (!g || e.pointerId !== g.pointerId) return;
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (g.mode === 'pending' || g.mode === 'long') {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return endGesture(true);
      if (Math.abs(dx) > SWIPE_START_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
        clearTimeout(g.timer);
        g.mode = 'swipe';
        g.dir = dx > 0 ? 1 : -1;
        g.row.classList.add(g.dir > 0 ? 'swipe-right' : 'swipe-left');
        g.row.classList.remove('is-pressed');
        g.row.classList.add('is-swiping');
        try { g.content.setPointerCapture(e.pointerId); } catch (_) { /* nevadí */ }
      } else if (Math.abs(dx) > 10 && g.mode === 'pending') {
        clearTimeout(g.timer);
      }
    }
    if (g.mode === 'swipe') {
      g.dx = g.dir > 0 ? Math.max(0, dx) : Math.min(0, dx);
      g.content.style.transform = `translateX(${g.dx}px)`;
      const over = Math.abs(g.dx) > threshold(g.row);
      if (over !== g.row.classList.contains(g.dir > 0 ? 'will-check' : 'will-delete')) haptic(6);
      g.row.classList.toggle(g.dir > 0 ? 'will-check' : 'will-delete', over);
    }
  });

  const threshold = row => Math.min(140, row.offsetWidth * 0.35);

  function endGesture(cancelled) {
    const g = gesture;
    if (!g) return;
    clearTimeout(g.timer);
    gesture = null;
    g.row.classList.remove('is-pressed');
    if (!cancelled) {
      if (g.mode === 'pending') {
        if (g.onCheck) toggle(g.id);
        else openItemEditor(g.id);
      } else if (g.mode === 'long') {
        openItemEditor(g.id);
      } else if (g.mode === 'swipe' && Math.abs(g.dx) > threshold(g.row)) {
        if (g.dir < 0) {
          g.content.style.transition = 'transform .18s ease-out';
          g.content.style.transform = 'translateX(-110%)';
          haptic(18);
          setTimeout(() => remove(g.id), 160);
          return;
        }
        // Kúpené: položka jemne odíde doprava, riadok sa zbalí a na novom mieste sa usadí.
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        g.content.style.transition = reduced ? 'none' : 'transform .26s cubic-bezier(.2,.7,.3,1), opacity .26s ease';
        g.content.style.transform = 'translateX(105%)';
        g.content.style.opacity = '0.4';
        g.row.classList.add('is-leaving');
        g.row.style.height = g.row.offsetHeight + 'px';
        setTimeout(() => {
          g.row.style.height = '0px';
          g.row.style.marginBottom = '0px';
        }, reduced ? 0 : 200);
        setTimeout(() => {
          settleId = g.id;
          toggle(g.id);
          if (renderPending) render();
        }, reduced ? 0 : 380);
        return;
      }
    }
    g.content.style.transition = 'transform .2s ease';
    g.content.style.transform = '';
    g.row.classList.remove('is-swiping', 'will-delete', 'will-check', 'swipe-left', 'swipe-right');
    setTimeout(() => {
      g.content.style.transition = '';
      if (renderPending) render();
    }, 200);
  }

  itemsEl.addEventListener('pointerup', e => {
    if (gesture && e.pointerId === gesture.pointerId) endGesture(false);
  });
  itemsEl.addEventListener('pointercancel', () => endGesture(true));
  itemsEl.addEventListener('contextmenu', e => {
    if (e.target.closest('.item-content')) e.preventDefault();
  });

  render();
  // Skratka „Diktovať položky“ na ikone appky: po otvorení rovno spustiť mikrofón.
  try {
    if (sessionStorage.getItem('remapp_autovoice')) {
      sessionStorage.removeItem('remapp_autovoice');
      setTimeout(() => root.querySelector('[data-act=mic]')?.click(), 400);
    }
  } catch (_) { /* nevadí */ }

  return {
    update: render,
    destroy() {
      if (listening) listening.abort();
      gesture = null;
    }
  };
}
