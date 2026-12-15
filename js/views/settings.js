// Nastavenia ako v telefóne: hore účet, pod ním skupiny položiek so súhrnom aktuálnej hodnoty.
// Každá položka otvorí vlastnú podstránku (#/settings/<sekcia>). Odhlásenie je úplne dole, oddelené.
import * as store from '../store.js';
import * as sync from '../sync.js';
import * as push from '../push.js';
import { categoryOf, DEFAULT_ORDER } from '../categories.js';
import { CHANGELOG } from '../changelog.js';
import { icon, toast, confirmDialog } from '../ui.js';
import { escapeHtml, normalize, relativeTime } from '../util.js';
import * as hidden from '../hidden.js';
import { call } from '../api.js';
import { getToken } from '../auth.js';
import { WAKE_MODES, wakeSupported, getWakeMode, setWakeMode, isWakeActive, onWakeChange } from '../wake.js';
import { resetTip, setUi } from '../ui-prefs.js';
import { START_OPTIONS, getStart, setStart } from '../start-screen.js';
import { isArchived } from '../organize.js';
import { SKINS, SWATCH, MODES as THEME_MODES, getSkin, getMode, setSkin, setMode, isDark, onThemeChange, logoSvg } from '../theme.js';
import { MODES, PAUSES, getVoiceMode, setVoiceMode, getVoicePause, setVoicePause, voiceSupported } from '../voice.js';

const STATUS_TEXT = {
  ok: 'Všetko je synchronizované.',
  syncing: 'Synchronizujem…',
  pending: 'Čakajú neodoslané zmeny.',
  offline: 'Si offline. Zmeny sa uložili a odošlú sa po pripojení.',
  error: 'Synchronizácia zlyhala.',
  idle: 'Synchronizácia sa ešte nespustila.'
};

// kľúč podstránky → [nadpis, ikona]; skupiny určujú poradie v menu
const SECTIONS = {
  help: ['Ako ovládať', 'help'],
  voice: ['Hlasové zadávanie', 'mic'],
  wake: ['Obrazovka počas nákupu', 'sun'],
  categories: ['Poradie oddelení', 'sort'],
  notify: ['Upozornenia', 'bell'],
  hidden: ['Skryté zoznamy', 'lock'],
  sync: ['Synchronizácia', 'refresh'],
  history: ['História položiek', 'clock'],
  stats: ['Prehľad nákupov', 'chart'],
  backup: ['Záloha', 'download'],
  start: ['Úvodná obrazovka', 'home'],
  look: ['Vzhľad', 'palette'],
  about: ['O aplikácii', 'info']
};
const GROUPS = [
  ['Nákup', ['help', 'voice', 'wake', 'categories']],
  ['Zdieľanie a súkromie', ['notify', 'hidden']],
  ['Dáta', ['sync', 'history', 'stats', 'backup']],
  ['Aplikácia', ['start', 'look', 'about']]
];

export function mountSettings(root, ctx, sub = '') {
  if (!SECTIONS[sub]) sub = '';
  let historyQuery = '';

  root.innerHTML = `
    <header class="topbar">
      <button type="button" class="icon-btn" data-act="back" aria-label="Späť">${icon('back')}</button>
      <div class="topbar-title"><h1 class="title">${escapeHtml(sub ? SECTIONS[sub][0] : 'Nastavenia')}</h1></div>
      <div class="topbar-actions"><span data-slot="sync"></span></div>
    </header>
    <main class="scroll settings${sub ? ' is-sub' : ''}">
      <section class="card account-card" data-menu>
        <div class="account">
          <div class="avatar" aria-hidden="true">${escapeHtml((ctx.session.name || ctx.session.email)[0].toUpperCase())}</div>
          <div class="account-text">
            <div class="account-name">${escapeHtml(ctx.session.name || 'Prihlásený')}</div>
            <div class="account-email">${escapeHtml(ctx.session.email)}</div>
          </div>
        </div>
      </section>

      <nav class="settings-menu" id="settings-menu" aria-label="Nastavenia" data-menu></nav>

      <div class="menu-group" data-menu>
        <button type="button" class="menu-row menu-danger" data-act="logout">
          <span class="menu-icon">${icon('logout')}</span>
          <span class="menu-text"><span class="menu-title">Odhlásiť sa</span></span>
        </button>
      </div>

      <section class="card" id="help-card" data-section="help">
        <h2 class="card-title">Ako ovládať</h2>
        <dl class="help-list">
          <div><dt>Ťuk na položku</dt><dd>úprava (názov, množstvo, poznámka, oddelenie)</dd></div>
          <div><dt>Potiahni doprava</dt><dd>kúpené; pri kúpenej položke späť do zoznamu</dd></div>
          <div><dt>Potiahni doľava</dt><dd>zmazať (pár sekúnd ide vrátiť cez „Späť“)</dd></div>
          <div><dt>Ťuk na krúžok</dt><dd>kúpené / späť bez potiahnutia</dd></div>
          <div><dt>Potiahni zoznam nadol</dt><dd>obnoviť a stiahnuť novú verziu appky</dd></div>
          <div><dt>Mikrofón</dt><dd>diktovanie, ukončíš slovom „hotovo“</dd></div>
        </dl>
        <p class="card-help">Položku ťahaj od stredu, nie od okraja – gesto od okraja telefón berie ako „Späť“.</p>
        <button type="button" class="btn btn-ghost btn-block" data-act="tip-reset">Znova ukázať tip v zozname</button>
      </section>

      <section class="card" id="notify-card" data-section="notify">
        <h2 class="card-title">Upozornenia</h2>
        <div id="notify-device" class="notify-block"></div>
        <div id="notify-body" class="notify-block">
          <div id="notify-prefs" class="notify-block"></div>
          <div class="notify-block">
            <h3 class="sub-title">Zdieľané zoznamy</h3>
            <p class="card-help">Ťuknutím zoznam stlmíš. Stlmený zoznam ti upozornenia neposiela.</p>
            <div class="chip-wrap" id="notify-lists"></div>
          </div>
          <div class="notify-block">
            <h3 class="sub-title">Ako ťa uvidí partner</h3>
            <label class="field">
              <span class="field-label">Meno v upozorneniach</span>
              <input class="input" type="text" id="profile-name" maxlength="30" autocomplete="nickname" placeholder="${escapeHtml((ctx.session.name || '').split(' ')[0] || 'Meno')}">
            </label>
            <div class="field">
              <span class="field-label" id="gender-label">Tvar v texte</span>
              <div class="chip-wrap" role="radiogroup" aria-labelledby="gender-label" id="profile-gender"></div>
            </div>
            <p class="card-help" id="profile-preview"></p>
          </div>
          <button type="button" class="btn btn-ghost btn-block" data-act="push-test" id="push-test">${icon('bell')}<span>Poslať skúšobné upozornenie</span></button>
        </div>
      </section>

      <section class="card" id="voice-card" data-section="voice">
        <h2 class="card-title">Hlasové zadávanie</h2>
        ${voiceSupported() ? `
          <p class="card-help">Ťukni na mikrofón a diktuj položky s krátkou pauzou medzi nimi: „chlieb … šunka … syr … paradajky“. Funguje aj „mlieko, dva rožky a chlieb“. Diktovanie ukončíš slovom „ukončiť“, „koniec“, „hotovo“ či vetou „to bude všetko“ alebo „viac už nemám“ – alebo krížikom v lište „Počúvam…“. Potrebuje internet. Nastavenia sa ukladajú k tvojmu účtu, takže platia aj na ďalších zariadeniach.</p>
          <div class="voice-mode" role="radiogroup" aria-label="Režim hlasového zadávania">
            ${Object.entries({
              review: 'Ukáže rozpoznané položky, opravíš ich a potvrdíš.',
              direct: 'Položky sa pridajú okamžite, v toaste je „Späť“.'
            }).map(([k, help]) => `
              <label class="cat-opt">
                <input type="radio" name="voice-mode" value="${k}" ${getVoiceMode() === k ? 'checked' : ''}>
                <span><b>${escapeHtml(MODES[k])}</b><small>${escapeHtml(help)}</small></span>
              </label>`).join('')}
          </div>
          <div class="field">
            <span class="field-label">Pauza medzi položkami</span>
            <div class="seg" role="radiogroup" aria-label="Pauza medzi položkami">
              ${Object.entries(PAUSES).map(([k, [label, ms]]) => `
                <label class="seg-opt">
                  <input type="radio" name="voice-pause" value="${k}" ${getVoicePause() === k ? 'checked' : ''}>
                  <span>${escapeHtml(label)}<small>${(ms / 1000).toLocaleString('sk-SK')} s</small></span>
                </label>`).join('')}
            </div>
            <p class="card-help voice-pause-help">Ak ti appka delí jednu položku na dve (napr. „mlieko“ a „polotučné“), zvoľ dlhšiu pauzu. Ak spája viac položiek do jednej, kratšiu.</p>
          </div>` : `
          <p class="card-help">Tento prehliadač hlasové zadávanie nepodporuje. Funguje v Chrome na Androide aj na počítači.</p>`}
      </section>

      <section class="card" id="wake-card" data-section="wake">
        <h2 class="card-title">Nechať obrazovku zapnutú</h2>
        ${wakeSupported() ? `
          <p class="card-help">Telefón sa počas nákupu nebude zamykať. Po 30 minútach bez dotyku obrazovka zhasne ako zvyčajne, aby sa batéria nevybila. Nastavenie sa ukladá k tvojmu účtu.</p>
          <div class="voice-mode" role="radiogroup" aria-label="Nechať obrazovku zapnutú">
            ${Object.entries(WAKE_MODES).map(([k, [label, help]]) => `
              <label class="cat-opt">
                <input type="radio" name="wake-mode" value="${k}" ${getWakeMode() === k ? 'checked' : ''}>
                <span><b>${escapeHtml(label)}</b><small>${escapeHtml(help)}</small></span>
              </label>`).join('')}
          </div>
          <p class="card-help wake-status" id="wake-status"></p>` : `
          <p class="card-help">Tento prehliadač nevie nechať obrazovku zapnutú. Funguje v Chrome na Androide.</p>`}
      </section>

      <section class="card" id="hidden-card" data-section="hidden"></section>

      <section class="card" data-section="sync">
        <h2 class="card-title">Synchronizácia</h2>
        <div id="sync-info" class="sync-info"></div>
        <div class="btn-row">
          <button type="button" class="btn btn-ghost" data-act="sync">${icon('refresh')}<span>Synchronizovať</span></button>
          <button type="button" class="btn btn-ghost" data-act="resync">Stiahnuť všetko znova</button>
        </div>
        <p class="card-help">Tvoje nastavenia sa ukladajú k účtu, nie do telefónu: poradie kategórií aj zoznamov, skupiny, archív, skryté zoznamy s PIN-om, upozornenia, hlasové zadávanie, obrazovka aj tipy. Po preinštalovaní appky alebo na novom zariadení sa po prihlásení dotiahnu samé. V zariadení ostáva iba odomykanie odtlačkom prsta – ten patrí ku konkrétnemu telefónu.</p>
      </section>

      <section class="card" data-section="categories">
        <div class="card-head">
          <h2 class="card-title">Poradie oddelení</h2>
          <button type="button" class="link-btn" data-act="cat-reset">Predvolené</button>
        </div>
        <p class="card-help">Zoraď oddelenia tak, ako prechádzaš obchodom. Poradie je iba tvoje.</p>
        <ol class="order-list" id="cat-order"></ol>
      </section>

      <section class="card" data-section="history">
        <h2 class="card-title">História položiek</h2>
        <p class="card-help">Z histórie sa berú návrhy a rýchle čipy. Položky zo súkromných zoznamov vidíš iba ty.</p>
        <label class="search">
          ${icon('search')}
          <input class="input" type="search" id="hist-q" placeholder="Hľadať v histórii" autocomplete="off" aria-label="Hľadať v histórii">
        </label>
        <ul class="hist-list" id="hist-list"></ul>
      </section>

      <section class="card" data-section="stats">
        <h2 class="card-title">Prehľad nákupov</h2>
        <div id="stats"></div>
      </section>

      <section class="card" data-section="backup">
        <h2 class="card-title">Záloha</h2>
        <div id="backup-online" class="notify-block"></div>
        <h3 class="sub-title">Stiahnuť do telefónu</h3>
        <p class="card-help">Všetky tvoje zoznamy a položky (aj súkromné a skryté) do súboru. JSON je kompletný, textový si prečítaš v hocijakej aplikácii.</p>
        <button type="button" class="btn btn-ghost btn-block" data-act="backup-json">${icon('download')}<span>Stiahnuť zálohu (JSON)</span></button>
        <button type="button" class="btn btn-ghost btn-block" data-act="backup-txt">${icon('download')}<span>Stiahnuť ako text</span></button>
      </section>

      <section class="card" id="start-card" data-section="start">
        <h2 class="card-title">Úvodná obrazovka</h2>
        <div id="start-body"></div>
        <p class="card-help">Čo sa ukáže po otvorení appky. Skratky na ikone, notifikácie a zdieľanie otvoria aj naďalej to, na čo ťukneš. Nastavenie sa ukladá k tvojmu účtu.</p>
      </section>

      <section class="card" id="look-card" data-section="look">
        <h2 class="card-title">Vzhľad</h2>
        <h3 class="look-label">Farba</h3>
        <div class="skin-grid" id="skin-grid" role="radiogroup" aria-label="Farba appky"></div>
        <h3 class="look-label look-mode-title">Režim</h3>
        <div class="voice-mode" role="radiogroup" aria-label="Svetlý alebo tmavý režim">
          ${Object.entries(THEME_MODES).map(([k, [label, help]]) => `
            <label class="cat-opt">
              <input type="radio" name="theme-mode" value="${k}" ${getMode() === k ? 'checked' : ''}>
              <span><b>${escapeHtml(label)}</b><small>${escapeHtml(help)}</small></span>
            </label>`).join('')}
        </div>
        <p class="card-help">Vzhľad sa ukladá k tvojmu účtu, takže ho máš rovnaký na každom zariadení. Partner si vyberá svoj. Ikona na ploche telefónu ostáva azúrová – tú si appka meniť nevie.</p>
      </section>

      <section class="card" data-section="about">
        <h2 class="card-title">O aplikácii</h2>
        <p class="about">Zoznamy <b>v${escapeHtml(self.APP_VERSION)}</b> · zdieľané zoznamy z rodiny Flow</p>
        <div class="changelog">
          ${CHANGELOG.map(v => `
            <div class="cl-version">
              <div class="cl-head"><b>v${escapeHtml(v.version)}</b><span>${escapeHtml(new Date(v.date).toLocaleDateString('sk-SK'))}</span></div>
              <ul>${v.changes.map(c => `<li>${escapeHtml(c)}</li>`).join('')}</ul>
            </div>`).join('')}
        </div>
      </section>
    </main>`;

  root.querySelector('[data-slot=sync]').replaceWith(ctx.syncPill);
  const $ = s => root.querySelector(s);

  /* Menu alebo podstránka: vykreslené sú všetky sekcie (kvôli ich ovládaniu),
     zobrazí sa iba menu, alebo iba jedna sekcia. */
  root.querySelectorAll('[data-section]').forEach(c => { c.hidden = c.dataset.section !== sub; });
  root.querySelectorAll('[data-menu]').forEach(c => { c.hidden = !!sub; });

  const plural = (n, f) => `${n} ${n === 1 ? f[0] : n >= 2 && n <= 4 ? f[1] : f[2]}`;
  function summary(key) {
    switch (key) {
      case 'help': return 'Gestá a skratky';
      case 'voice': return voiceSupported() ? `${MODES[getVoiceMode()]} · pauza ${PAUSES[getVoicePause()][0].toLowerCase()}` : 'V tomto prehliadači nefunguje';
      case 'wake': return wakeSupported() ? WAKE_MODES[getWakeMode()][0] : 'V tomto prehliadači nefunguje';
      case 'categories': return store.categoryOrder().slice(0, 5).map(k => categoryOf(k).emoji).join(' ') + ' …';
      case 'notify': {
        const st = push.support();
        if (st === 'unconfigured') return 'Nie sú nastavené';
        return push.isEnabledHere(ctx.session.email) ? 'Zapnuté na tomto zariadení' : 'Vypnuté na tomto zariadení';
      }
      case 'hidden': return hidden.hasPin() ? 'Chránené PIN-om' : 'Nepoužívaš';
      case 'sync': return STATUS_TEXT[sync.getStatus().state] || '';
      case 'history': return plural(store.mergedHistory().size, ['položka', 'položky', 'položiek']);
      case 'stats': return 'Čo kupujete najčastejšie';
      case 'backup': return 'Google Drive a stiahnutie do telefónu';
      case 'start': {
        const st = getStart();
        if (st.mode !== 'list') return START_OPTIONS[st.mode][0];
        const l = store.getList(st.listId);
        return l ? l.name : 'Prehľad (zoznam už neexistuje)';
      }
      case 'look': return `${SKINS[getSkin()]} · ${THEME_MODES[getMode()][0].toLowerCase()}`;
      case 'about': return `Verzia ${self.APP_VERSION} · novinky`;
      default: return '';
    }
  }
  function renderMenu() {
    if (sub) return;
    $('#settings-menu').innerHTML = GROUPS.map(([title, keys]) => `
      <h2 class="menu-head">${escapeHtml(title)}</h2>
      <div class="menu-group">
        ${keys.map(k => `
          <button type="button" class="menu-row" data-go="${k}">
            <span class="menu-icon">${icon(SECTIONS[k][1])}</span>
            <span class="menu-text">
              <span class="menu-title">${escapeHtml(SECTIONS[k][0])}</span>
              <span class="menu-sub">${escapeHtml(summary(k))}</span>
            </span>
            <span class="menu-chev" aria-hidden="true">${icon('next')}</span>
          </button>`).join('')}
      </div>`).join('');
  }
  $('#settings-menu').addEventListener('click', e => {
    const row = e.target.closest('[data-go]');
    if (row) ctx.navigate(`#/settings/${row.dataset.go}`);
  });

  $('[data-act=tip-reset]').addEventListener('click', () => {
    resetTip('gestures');
    toast('Tip sa ukáže pri ďalšom otvorení zoznamu.', { type: 'success' });
  });

  // Z podstránky vždy späť do menu nastavení (aj keď bola otvorená priamo odkazom).
  $('[data-act=back]').addEventListener('click', () => {
    if (!sub) return ctx.back();
    if (ctx.prevHash && ctx.prevHash() === '#/settings') ctx.back();
    else ctx.navigate('#/settings', { replace: true });
  });
  $('[data-act=logout]').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Odhlásiť sa?',
      text: 'Z tohto zariadenia sa vymažú uložené zoznamy. Neodoslané zmeny sa stratia.',
      confirmLabel: 'Odhlásiť',
      danger: true
    });
    if (ok) ctx.logout();
  });
  const renderWake = () => {
    const el = $('#wake-status');
    if (el) el.textContent = isWakeActive() ? '☀️ Obrazovka je teraz udržiavaná zapnutá.' : '';
  };
  const offWake = onWakeChange(renderWake);
  renderWake();
  const renderStart = () => {
    const st = getStart();
    const lists = store.sortedLists().filter(l => !isArchived(l.id));
    const listOk = st.mode === 'list' && store.getList(st.listId);
    const mode = st.mode === 'list' && !listOk ? 'home' : st.mode;
    const sel = listOk ? st.listId : (lists[0] && lists[0].id) || '';
    $('#start-body').innerHTML = `
      <div class="voice-mode" role="radiogroup" aria-label="Úvodná obrazovka">
        ${Object.entries(START_OPTIONS).map(([k, [label, help]]) => `
          <label class="cat-opt">
            <input type="radio" name="start-mode" value="${k}" ${mode === k ? 'checked' : ''} ${k === 'list' && !lists.length ? 'disabled' : ''}>
            <span><b>${escapeHtml(label)}</b><small>${escapeHtml(help)}</small></span>
          </label>`).join('')}
      </div>
      <label class="field start-list ${mode === 'list' ? '' : 'is-off'}">
        <span class="field-label">Zoznam</span>
        <select name="start-list" class="input" ${mode === 'list' ? '' : 'disabled'}>
          ${lists.map(l => `<option value="${escapeHtml(l.id)}" ${l.id === sel ? 'selected' : ''}>${escapeHtml(l.name)}${hidden.isHidden(l.id) ? ' (skrytý – otvorí sa po PIN-e)' : ''}</option>`).join('')}
        </select>
      </label>`;
  };
  renderStart();
  $('#start-card').addEventListener('change', e => {
    if (e.target.name === 'start-mode') {
      const sel = $('#start-card [name=start-list]');
      setStart(e.target.value, sel && sel.value);
      renderStart();
      toast(e.target.value === 'list' && sel ? `Po otvorení: ${store.getList(sel.value)?.name || 'zoznam'}` : `Po otvorení: ${START_OPTIONS[e.target.value][0].toLowerCase()}`, { type: 'success' });
    } else if (e.target.name === 'start-list') {
      setStart('list', e.target.value);
      toast(`Po otvorení: ${store.getList(e.target.value)?.name || 'zoznam'}`, { type: 'success' });
    }
    renderMenu();
  });
  const renderSkins = () => {
    const cur = getSkin();
    $('#skin-grid').innerHTML = Object.entries(SKINS).map(([k, label]) => `
      <label class="skin-opt" style="--sw: ${SWATCH[k][isDark() ? 1 : 0]}">
        <input type="radio" name="skin" value="${k}" ${cur === k ? 'checked' : ''}>
        <span class="skin-logo" aria-hidden="true">${logoSvg()}</span>
        <span class="skin-name">${escapeHtml(label)}</span>
      </label>`).join('');
  };
  renderSkins();
  const offTheme = onThemeChange(() => { renderSkins(); renderMenu(); });
  $('#look-card').addEventListener('change', e => {
    if (e.target.name === 'skin') {
      setSkin(e.target.value);
      toast(`Farba: ${SKINS[e.target.value].toLowerCase()}`, { type: 'success' });
    } else if (e.target.name === 'theme-mode') {
      setMode(e.target.value);
      toast(`Režim: ${THEME_MODES[e.target.value][0].toLowerCase()}`, { type: 'success' });
    }
  });
  $('#wake-card').addEventListener('change', e => {
    if (e.target.name !== 'wake-mode') return;
    setWakeMode(e.target.value);
    toast(`Obrazovka: ${WAKE_MODES[e.target.value][0].toLowerCase()}`, { type: 'success' });
  });
  $('#voice-card').addEventListener('change', e => {
    if (e.target.name === 'voice-pause') {
      setVoicePause(e.target.value);
      toast(`Pauza medzi položkami: ${PAUSES[e.target.value][0].toLowerCase()}`, { type: 'success' });
      return;
    }
    if (e.target.name !== 'voice-mode') return;
    setVoiceMode(e.target.value);
    toast(`Hlasové zadávanie: ${MODES[e.target.value]}`, { type: 'success' });
  });
  $('[data-act=sync]').addEventListener('click', () => sync.syncNow());
  $('[data-act=resync]').addEventListener('click', async () => {
    await sync.resyncAll();
    toast('Dáta sú stiahnuté znova.', { type: 'success' });
  });

  $('[data-act=cat-reset]').addEventListener('click', () => store.setPref('categoryOrder', DEFAULT_ORDER));
  $('#cat-order').addEventListener('click', e => {
    const b = e.target.closest('[data-move]');
    if (!b) return;
    const order = store.categoryOrder();
    const i = order.indexOf(b.closest('[data-key]').dataset.key);
    const j = i + Number(b.dataset.move);
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    store.setPref('categoryOrder', order);
  });

  $('#hist-q').addEventListener('input', e => {
    historyQuery = e.target.value;
    renderHistory();
  });
  $('#hist-list').addEventListener('click', e => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const h = store.mergedHistory().get(b.dataset.del);
    store.deleteHistory(b.dataset.del);
    toast(`Odstránené z histórie: ${h ? h.displayName : 'položka'}`);
  });

  /* ---------------------------------------------------------- UPOZORNENIA */

  const email = ctx.session.email;
  let pushBusy = false;
  const notifyPrefs = () => ({ ...push.NOTIFY_DEFAULTS, ...(store.getPref('notify', {}) || {}) });
  const setNotify = patch => store.setPref('notify', { ...notifyPrefs(), ...patch });
  const profile = () => ({ name: '', gender: '', ...(store.getPref('profile', {}) || {}) });
  const GENDERS = [['m', 'pridal'], ['f', 'pridala'], ['', 'neuvádzať']];

  const DEVICE_INFO = {
    unconfigured: ['info', 'Upozornenia ešte nie sú nastavené. Postup je v README (krok 7).'],
    'needs-install': ['info', 'Na iPhone chodia upozornenia iba do appky na ploche: v Safari ťukni na Zdieľať → Pridať na plochu, otvor appku z plochy a zapni ich tu.'],
    unsupported: ['alert', 'Tento prehliadač push upozornenia nepodporuje. Skús Chrome alebo appku pridanú na plochu.'],
    denied: ['alert', 'Upozornenia sú pre túto appku zablokované. Povoľ ich v nastaveniach stránky (ikonka vedľa adresy) alebo v nastaveniach telefónu a vráť sa sem.']
  };

  function toggleRow(key, label, help, checked, extra = '') {
    return `<label class="toggle-row">
        <span class="toggle-text">
          <span class="toggle-label">${label}</span>
          ${help ? `<span class="toggle-help">${help}</span>` : ''}
        </span>
        <input type="checkbox" class="switch" data-${key} ${checked ? 'checked' : ''} ${extra}>
      </label>`;
  }

  function renderDevice() {
    const s = push.support();
    const on = push.isEnabledHere(email);
    const el = $('#notify-device');
    const info = DEVICE_INFO[s];
    el.innerHTML = (s === 'ok' || (s === 'denied' && on)
      ? toggleRow('device', 'Upozornenia na tomto zariadení',
        on ? 'Zapnuté. Dáme ti vedieť, keď partner niečo zmení v zdieľanom zozname.' : 'Dostaneš upozornenie, keď partner niečo pridá do zdieľaného zoznamu.',
        on, pushBusy ? 'disabled' : '')
      : '') + (info ? `<div class="info-row${info[0] === 'alert' ? ' info-warn' : ''}">${icon(info[0])}<span>${escapeHtml(info[1])}</span></div>` : '');
    $('#notify-body').hidden = s === 'unconfigured';
    $('#push-test').disabled = !on || pushBusy;
  }

  function renderNotify() {
    const card = $('#notify-card');
    // Nerušiť práve písané pole (meno, čas) prekreslením po synchronizácii.
    const typing = card.contains(document.activeElement) && /^(INPUT)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox';
    renderDevice();
    const n = notifyPrefs();
    if (!typing) {
      $('#notify-prefs').innerHTML = `
        ${toggleRow('ev="add"', 'Pridané položky', 'Jedno zhrnutie, keď partner dopíše zoznam (nie za každú položku).', n.add)}
        ${toggleRow('ev="done"', 'Dokončený nákup', 'Keď partner odškrtne poslednú položku v zozname.', n.done)}
        ${toggleRow('ev="share"', 'Nový zdieľaný zoznam', 'Keď s tebou partner začne zdieľať zoznam.', n.share)}
        ${toggleRow('ev="quiet"', 'Tichý režim v noci', 'Upozornenia z tohto času prídu ráno v jednom zhrnutí.', n.quiet)}
        <div class="time-row" ${n.quiet ? '' : 'hidden'}>
          <label class="field"><span class="field-label">Od</span><input class="input" type="time" data-quiet="quietFrom" value="${escapeHtml(n.quietFrom)}"></label>
          <label class="field"><span class="field-label">Do</span><input class="input" type="time" data-quiet="quietTo" value="${escapeHtml(n.quietTo)}"></label>
        </div>`;
      const p = profile();
      const nameInput = $('#profile-name');
      if (document.activeElement !== nameInput) nameInput.value = p.name || '';
    }
    const shared = hidden.visibleLists().filter(l => l.shared);
    $('#notify-lists').innerHTML = shared.length
      ? shared.map(l => {
        const muted = n.muted.includes(l.id);
        return `<button type="button" class="chip chip-sm ${muted ? '' : 'is-on'}" data-mute="${escapeHtml(l.id)}" aria-pressed="${!muted}">
            ${icon(muted ? 'bell-off' : 'bell')}<span>${escapeHtml(l.name)}</span></button>`;
      }).join('')
      : '<span class="chips-hint">Zatiaľ nemáš žiadny zdieľaný zoznam.</span>';
    const p = profile();
    $('#profile-gender').innerHTML = GENDERS.map(([k, label]) =>
      `<button type="button" class="chip chip-sm ${p.gender === k ? 'is-on' : ''}" role="radio" aria-checked="${p.gender === k}" data-gender="${k}">${label}</button>`).join('');
    const who = p.name || $('#profile-name').placeholder;
    const demo = self.RemNotify.build({ type: 'add', actor: who, gender: p.gender, count: '3', names: JSON.stringify(['mlieko', 'chlieb', 'vajcia']) });
    $('#profile-preview').textContent = `Partner uvidí: „${demo.body}“`;
  }

  $('#notify-card').addEventListener('change', async e => {
    const t = e.target;
    if (t.matches('[data-device]')) {
      pushBusy = true;
      renderDevice();
      try {
        if (t.checked) {
          await push.enable(email);
          setUi({ pushWanted: true });
          toast('Upozornenia sú zapnuté.', { type: 'success' });
        } else {
          await push.disable();
          setUi({ pushWanted: false });
          toast('Upozornenia na tomto zariadení sú vypnuté.');
        }
      } catch (err) {
        toast(err.message || 'Upozornenia sa nepodarilo zapnúť.', { type: 'error' });
      } finally {
        pushBusy = false;
        renderNotify();
      }
    } else if (t.matches('[data-ev]')) {
      setNotify({ [t.dataset.ev]: t.checked });
    } else if (t.matches('[data-quiet]') && /^\d\d:\d\d$/.test(t.value)) {
      setNotify({ [t.dataset.quiet]: t.value });
    } else if (t.id === 'profile-name') {
      store.setPref('profile', { ...profile(), name: t.value.trim().slice(0, 30) });
    }
  });
  $('#notify-card').addEventListener('click', async e => {
    const mute = e.target.closest('[data-mute]');
    if (mute) {
      const n = notifyPrefs();
      const id = mute.dataset.mute;
      const muted = n.muted.includes(id) ? n.muted.filter(x => x !== id) : [...n.muted, id];
      setNotify({ muted });
      return;
    }
    const g = e.target.closest('[data-gender]');
    if (g) {
      store.setPref('profile', { ...profile(), gender: g.dataset.gender });
      return;
    }
    if (e.target.closest('[data-act=push-test]')) {
      const b = $('#push-test');
      b.disabled = true;
      try {
        await push.sendTest();
        toast('Skúšobné upozornenie je na ceste.', { type: 'success' });
      } catch (err) {
        toast(err.message || 'Odoslanie zlyhalo.', { type: 'error' });
      } finally {
        renderDevice();
      }
    }
  });
  $('#profile-name').addEventListener('input', () => {
    const p = profile();
    const demo = self.RemNotify.build({ type: 'add', actor: $('#profile-name').value.trim() || $('#profile-name').placeholder, gender: p.gender, count: '3', names: JSON.stringify(['mlieko', 'chlieb', 'vajcia']) });
    $('#profile-preview').textContent = `Partner uvidí: „${demo.body}“`;
  });
  const onFocusBack = () => document.visibilityState === 'visible' && renderNotify();
  document.addEventListener('visibilitychange', onFocusBack);

  const NEED_BACKEND = [1, 8, 0];
  const backendOld = v => {
    const p = String(v || '0').split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((p[i] || 0) !== NEED_BACKEND[i]) return (p[i] || 0) < NEED_BACKEND[i];
    return false;
  };
  function renderSync(s = sync.getStatus()) {
    const el = $('#sync-info');
    if (!el) return;
    el.innerHTML = `
      <div class="sync-line" data-state="${s.state}"><span class="dot"></span>${escapeHtml(STATUS_TEXT[s.state] || '')}</div>
      ${s.message ? `<div class="sync-msg">${escapeHtml(s.message)}</div>` : ''}
      <div class="sync-meta">Posledná úspešná synchronizácia: ${escapeHtml(relativeTime(s.lastOkAt))}${s.pending ? ` · neodoslané: ${s.pending}` : ''}${s.backend ? ` · server v${escapeHtml(s.backend)}` : ''}</div>
      ${s.lastOkAt && backendOld(s.backend) ? `<div class="sync-warn">${icon('alert')} Na serveri beží starší backend${s.backend ? ` (v${escapeHtml(s.backend)})` : ''}. Niektoré nastavenia sa neuložia k účtu. Vlož nový <b>Code.gs</b> a nasaď novú verziu (README, krok 6).</div>` : ''}`;
  }

  function renderOrder() {
    const order = store.categoryOrder();
    $('#cat-order').innerHTML = order.map((k, i) => {
      const c = categoryOf(k);
      return `<li class="order-row" data-key="${k}">
          <span class="order-label"><span aria-hidden="true">${c.emoji}</span> ${escapeHtml(c.label)}</span>
          <button type="button" class="icon-btn" data-move="-1" aria-label="${escapeHtml(c.label)} vyššie" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
          <button type="button" class="icon-btn" data-move="1" aria-label="${escapeHtml(c.label)} nižšie" ${i === order.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
        </li>`;
    }).join('');
  }

  function renderHistory() {
    const q = normalize(historyQuery);
    const all = [...hidden.filterHistory(store.mergedHistory()).values()]
      .filter(h => !q || h.key.includes(q))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
    const shown = all.slice(0, 150);
    $('#hist-list').innerHTML = shown.length
      ? shown.map(h => {
        const shared = h.sources.some(s => s.owner === store.SHARED);
        return `<li class="hist-row">
            <span class="hist-text">
              <span class="hist-name">${escapeHtml(h.displayName)}</span>
              <span class="hist-meta">${h.count}× · ${shared ? 'spoločná' : 'súkromná'}${h.lastQty ? ' · ' + escapeHtml(h.lastQty) : ''}</span>
            </span>
            <button type="button" class="icon-btn" data-del="${escapeHtml(h.key)}" aria-label="Odstrániť ${escapeHtml(h.displayName)} z histórie">${icon('trash')}</button>
          </li>`;
      }).join('') + (all.length > shown.length ? `<li class="hist-more">…a ďalších ${all.length - shown.length}. Spresni hľadanie.</li>` : '')
      : `<li class="hist-empty">${q ? 'Nič sa nenašlo.' : 'História je zatiaľ prázdna. Naplní sa, keď začneš pridávať položky.'}</li>`;
  }

  async function renderHidden() {
    const has = hidden.hasPin();
    const bioOk = has && (await hidden.bioSupported());
    $('#hidden-card').innerHTML = `
      <h2 class="card-title">Skryté zoznamy</h2>
      <p class="card-help">Zoznam skryješ v jeho nastaveniach (⋮ → Skryť zoznam). V prehľade sa nezobrazí a jeho položky sa neukážu v návrhoch.
        Otvoríš ho <b>podržaním loga appky</b> na úvodnej obrazovke a PIN-om${bioOk ? ' alebo odtlačkom prsta' : ''}. Po zatvorení appky sa znova zamknú.</p>
      ${has ? `
        <div class="btn-row">
          <button type="button" class="btn btn-ghost" data-act="pin-change">${icon('lock')}<span>Zmeniť PIN</span></button>
          ${bioOk ? `<button type="button" class="btn btn-ghost" data-act="bio-toggle">${icon('finger')}<span>${hidden.bioEnabled() ? 'Vypnúť odtlačok' : 'Zapnúť odtlačok'}</span></button>` : ''}
        </div>` : ''}`;
    renderMenu();
  }
  $('#hidden-card').addEventListener('click', async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'pin-change') {
      if (!(await hidden.requestUnlock())) return;
      if (await hidden.setupPin({ title: 'Zmeniť PIN' })) toast('PIN je zmenený.', { type: 'success' });
    }
    if (act === 'bio-toggle') {
      if (hidden.bioEnabled()) {
        hidden.disableBio();
        toast('Odtlačok prsta je vypnutý.');
      } else {
        if (!(await hidden.requestUnlock())) return;
        try {
          await hidden.enableBio();
          toast('Odtlačok prsta je zapnutý.', { type: 'success' });
        } catch (_) {
          toast('Odtlačok sa nepodarilo zapnúť.', { type: 'error' });
        }
      }
      renderHidden();
    }
  });

  /* ---------------------------------------------------------- PREHĽAD NÁKUPOV */
  function renderStats() {
    if (sub !== 'stats') return;
    const DAY = 864e5;
    const hist = [...store.mergedHistory().values()];
    const recent = hist.filter(h => Date.now() - (h.lastUsedAt || 0) < 30 * DAY).length;
    const shopLists = store.sortedLists().filter(l => store.isShopping(l));
    const toBuy = shopLists.reduce((n, l) => n + store.itemsOf(l.id).filter(i => !i.checked).length, 0);
    const top = hist.filter(h => h.count > 0).sort((a, b) => b.count - a.count || b.lastUsedAt - a.lastUsedAt).slice(0, 10);
    const max = top.length ? top[0].count : 1;
    const byCat = new Map();
    for (const h of hist) byCat.set(h.category, (byCat.get(h.category) || 0) + (h.count || 0));
    const cats = [...byCat.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const catMax = cats.length ? cats[0][1] : 1;
    const bar = (label, n, m, aria) => `
      <li class="bar-row" aria-label="${escapeHtml(aria)}">
        <span class="bar-label">${label}</span>
        <span class="bar-track" aria-hidden="true"><span class="bar-fill" style="width:${Math.max(4, Math.round((n / m) * 100))}%"></span></span>
        <span class="bar-value" aria-hidden="true">${n}×</span>
      </li>`;
    $('#stats').innerHTML = `
      <div class="stat-tiles">
        <div class="stat-tile"><span class="stat-num">${hist.length}</span><span class="stat-label">rôznych položiek v histórii</span></div>
        <div class="stat-tile"><span class="stat-num">${recent}</span><span class="stat-label">kupovaných za 30 dní</span></div>
        <div class="stat-tile"><span class="stat-num">${toBuy}</span><span class="stat-label">čaká na kúpu teraz</span></div>
      </div>
      ${top.length ? `
        <h3 class="sub-title">Najčastejšie položky</h3>
        <ol class="bar-list">${top.map(h => bar(escapeHtml(h.displayName), h.count, max, `${h.displayName}: ${h.count}×`)).join('')}</ol>
        <h3 class="sub-title">Podľa oddelení</h3>
        <ol class="bar-list">${cats.map(([k, n]) => { const c = categoryOf(k); return bar(`<span aria-hidden="true">${c.emoji}</span> ${escapeHtml(c.label)}`, n, catMax, `${c.label}: ${n}×`); }).join('')}</ol>
        <p class="card-help">Počíta sa, koľkokrát ste položku pridali do nákupného zoznamu. Nenákupné zoznamy (darčeky, výlety, filmy) sa nepočítajú.</p>`
        : '<p class="card-help">Zatiaľ tu nič nie je. Prehľad sa naplní, keď začnete nakupovať.</p>'}`;
  }

  /* ---------------------------------------------------------- ONLINE ZÁLOHY (Google Drive) */
  let bk = null; // odpoveď backupList
  let bkBusy = '';
  const FREQS = [['off', 'Vypnutá'], ['daily', 'Denne'], ['weekly', 'Týždenne']];
  const KEEPS = [7, 14, 30];
  const fmtWhen = ts => new Date(ts).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const api = (action, payload, timeout) => call(action, payload, getToken(), timeout ? { timeout } : undefined);

  async function loadBackups() {
    if (sub !== 'backup') return;
    try {
      bk = await api('backupList');
    } catch (err) {
      bk = { error: backupErrorText(err) };
    }
    renderBackups();
  }

  /** Technickú chybu servera prelož na to, čo treba urobiť. */
  function backupErrorText(err) {
    const msg = String((err && err.message) || '');
    if (err && err.code === 'unknown_action') return 'Backend ešte nemá zálohy. Vlož nový Code.gs a nasaď novú verziu (README, krok 6d).';
    if (/DriveApp|auth\/drive|povolenie|permission|authoriz/i.test(msg)) {
      return 'Server ešte nemá povolený prístup ku Google Drive. Vlastník skriptu musí v Apps Scripte raz spustiť funkciu setup(), potvrdiť prístup ku Google Drive a potom nasadiť novú verziu (README, krok 6d).';
    }
    return msg || 'Zálohy sa nepodarilo načítať.';
  }

  function renderBackups() {
    const el = $('#backup-online');
    if (!el) return;
    if (!bk) {
      el.innerHTML = '<p class="card-help">Načítavam zálohy z Google Drive…</p>';
      return;
    }
    if (bk.error) {
      el.innerHTML = `<div class="info-row info-warn">${icon('alert')}<span>${escapeHtml(bk.error)}</span></div>
        <button type="button" class="btn btn-ghost btn-block" data-bk="reload">${icon('refresh')}<span>Skúsiť znova</span></button>`;
      return;
    }
    if (!bk.isAdmin) {
      el.innerHTML = `<div class="info-row">${icon('info')}<span>Zálohy v Google Drive spravuje <b>${escapeHtml(bk.admin)}</b>. Zálohuje sa celá appka, teda aj tvoje zoznamy.</span></div>`;
      return;
    }
    const st = bk.settings;
    const list = bk.backups || [];
    el.innerHTML = `
      <div class="field">
        <span class="field-label" id="bk-freq-l">Pravidelná záloha</span>
        <div class="chip-wrap" role="radiogroup" aria-labelledby="bk-freq-l">
          ${FREQS.map(([k, l]) => `<button type="button" class="chip chip-sm ${st.freq === k ? 'is-on' : ''}" role="radio" aria-checked="${st.freq === k}" data-freq="${k}" ${bkBusy ? 'disabled' : ''}>${l}</button>`).join('')}
        </div>
      </div>
      <div class="field" ${st.freq === 'off' ? 'hidden' : ''}>
        <span class="field-label" id="bk-keep-l">Uchovať automatických záloh</span>
        <div class="chip-wrap" role="radiogroup" aria-labelledby="bk-keep-l">
          ${KEEPS.map(k => `<button type="button" class="chip chip-sm ${st.keep === k ? 'is-on' : ''}" role="radio" aria-checked="${st.keep === k}" data-keep="${k}" ${bkBusy ? 'disabled' : ''}>${k}</button>`).join('')}
        </div>
      </div>
      <p class="card-help">${st.freq === 'off' ? 'Automatické zálohy sú vypnuté.' : `Zálohuje sa ${st.freq === 'daily' ? 'každý deň' : 'raz týždenne'} o 3:00 do tvojho Google Drive (priečinok „Zoznamy zálohy“). Staršie automatické sa zmažú samy, ručné ostávajú.`}
        Záloha obsahuje celú appku, teda zoznamy oboch.</p>
      <button type="button" class="btn btn-primary btn-block" data-bk="now" ${bkBusy ? 'disabled' : ''}>${icon(bkBusy === 'now' ? 'refresh' : 'download')}<span>${bkBusy === 'now' ? 'Zálohujem…' : 'Zálohovať teraz'}</span></button>
      <h3 class="sub-title">Zálohy v Google Drive${list.length ? ` <span class="group-count">${list.length}</span>` : ''}</h3>
      ${list.length ? `<ul class="bk-list">${list.map(b => `
        <li class="bk-row">
          <span class="bk-text">
            <span class="bk-when">${escapeHtml(fmtWhen(b.createdAt))}</span>
            <span class="bk-kind">${b.kind === 'auto' ? 'automatická' : /pred obnovou/.test(b.name) ? 'pred obnovou' : 'ručná'}</span>
          </span>
          <button type="button" class="btn btn-ghost btn-sm" data-restore="${escapeHtml(b.id)}" ${bkBusy ? 'disabled' : ''}>${bkBusy === b.id ? 'Obnovujem…' : 'Obnoviť'}</button>
          <button type="button" class="icon-btn" data-del="${escapeHtml(b.id)}" aria-label="Zmazať zálohu z ${escapeHtml(fmtWhen(b.createdAt))}" ${bkBusy ? 'disabled' : ''}>${icon('trash')}</button>
        </li>`).join('')}</ul>` : '<p class="card-help">Zatiaľ tu nie je žiadna záloha.</p>'}
      ${bk.folderUrl ? `<a class="link-btn" href="${escapeHtml(bk.folderUrl)}" target="_blank" rel="noopener">Otvoriť priečinok v Google Drive</a>` : ''}`;
  }

  $('#backup-online').addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t || bkBusy) return;
    const run = async (busy, action, payload, timeout) => {
      bkBusy = busy;
      renderBackups();
      try {
        const r = await api(action, payload, timeout);
        bk = { ...bk, ...r };
        return r;
      } catch (err) {
        toast(backupErrorText(err), { type: 'error' });
        return null;
      } finally {
        bkBusy = '';
        renderBackups();
      }
    };
    if (t.dataset.bk === 'reload') {
      bk = null;
      renderBackups();
      loadBackups();
    } else if (t.dataset.freq) {
      await run('set', 'backupSettings', { freq: t.dataset.freq, keep: bk.settings.keep });
    } else if (t.dataset.keep) {
      await run('set', 'backupSettings', { freq: bk.settings.freq, keep: Number(t.dataset.keep) });
    } else if (t.dataset.bk === 'now') {
      if (await run('now', 'backupNow', {}, 90_000)) toast('Záloha je uložená v Google Drive.', { type: 'success' });
    } else if (t.dataset.restore) {
      const b = bk.backups.find(x => x.id === t.dataset.restore);
      const ok = await confirmDialog({
        title: 'Obnoviť zálohu?',
        text: `Všetky zoznamy u teba aj u partnera sa vrátia do stavu z ${fmtWhen(b.createdAt)}. Zmeny od vtedy zmiznú. Aktuálny stav sa pred obnovou uloží ako záloha, takže sa dá vrátiť.`,
        confirmLabel: 'Obnoviť',
        danger: true
      });
      if (!ok) return;
      const r = await run(b.id, 'backupRestore', { id: b.id }, 120_000);
      if (r) {
        await sync.syncNow();
        toast(`Obnovené zo zálohy z ${fmtWhen(b.createdAt)}.`, { type: 'success' });
      }
    } else if (t.dataset.del) {
      const b = bk.backups.find(x => x.id === t.dataset.del);
      const ok = await confirmDialog({ title: 'Zmazať zálohu?', text: `Záloha z ${fmtWhen(b.createdAt)} sa presunie do koša v Google Drive.`, confirmLabel: 'Zmazať', danger: true });
      if (ok && await run('del', 'backupDelete', { id: b.id })) toast('Záloha je zmazaná.');
    }
  });
  renderBackups();
  loadBackups();

  /* ---------------------------------------------------------- ZÁLOHA */
  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  const stamp = () => new Date().toISOString().slice(0, 10);
  function backupData() {
    const lists = store.sortedLists();
    return {
      app: 'Zoznamy', version: self.APP_VERSION, exportedAt: new Date().toISOString(), account: ctx.session.email,
      lists: lists.map(l => ({ ...l, items: store.itemsOf(l.id) })),
      history: [...store.state.history.values()].filter(h => !h.deleted),
      prefs: [...store.state.prefs.values()]
    };
  }
  $('[data-act=backup-json]').addEventListener('click', () => {
    download(`Zoznamy-zaloha-${stamp()}.json`, JSON.stringify(backupData(), null, 2), 'application/json');
    toast('Záloha sa stiahla.', { type: 'success' });
  });
  $('[data-act=backup-txt]').addEventListener('click', () => {
    const lines = [`Zoznamy (${new Date().toLocaleString('sk-SK')})`, ''];
    for (const l of backupData().lists) {
      lines.push(`${l.name}${l.shared ? ' (zdieľaný)' : ''}`);
      for (const it of l.items) lines.push(`  [${it.checked ? 'x' : ' '}] ${it.name}${it.qty ? ` – ${it.qty}` : ''}${it.note ? ` (${it.note})` : ''}`);
      if (!l.items.length) lines.push('  (prázdny)');
      lines.push('');
    }
    download(`Zoznamy-${stamp()}.txt`, lines.join('\n'), 'text/plain;charset=utf-8');
    toast('Zoznamy sa stiahli ako text.', { type: 'success' });
  });

  const offStatus = sync.onStatus(s => {
    renderSync(s);
    renderMenu();
  });
  const update = () => {
    renderMenu();
    renderStats();
    renderHidden();
    renderNotify();
    renderOrder();
    renderHistory();
  };
  update();
  return {
    update,
    destroy() {
      offStatus();
      offWake();
      offTheme();
      document.removeEventListener('visibilitychange', onFocusBack);
    }
  };
}
