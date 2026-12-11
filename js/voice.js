// Hlasové zadávanie: rozpoznanie reči (Web Speech API, slovenčina) a rozdelenie vety na položky.
// Rozpoznávanie robí prehliadač (v Chrome cez servery Google), preto potrebuje internet.
import { normalize, parseQuickInput } from './util.js';

const MODE_KEY = 'remapp_voice_mode';
export const MODES = {
  review: 'Najprv skontrolovať',
  direct: 'Pridať hneď'
};

/** Režim je uložený iba v tomto zariadení. */
export function getVoiceMode() {
  try {
    const m = localStorage.getItem(MODE_KEY);
    return m in MODES ? m : 'review';
  } catch (_) {
    return 'review';
  }
}

export function setVoiceMode(mode) {
  try {
    localStorage.setItem(MODE_KEY, mode in MODES ? mode : 'review');
  } catch (_) { /* súkromný režim – ostane predvolené */ }
}

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
export const voiceSupported = () => !!Recognition;

const NUMBERS = {
  jeden: 1, jedna: 1, jedno: 1, jednu: 1, dva: 2, dve: 2, dvoje: 2, tri: 3, troje: 3, styri: 4, pat: 5, sest: 6,
  sedem: 7, osem: 8, devat: 9, desat: 10, jedenast: 11, dvanast: 12, patnast: 15, dvadsat: 20
};
const UNIT_WORDS = [
  [/^(kil(o|a|á)?|kíl|kg)$/, 'kg'],
  [/^(lit(er|re|ra|rov|rík)|l)$/, 'l'],
  [/^(gram(y|ov)?|g)$/, 'g'],
  [/^(deka|dekagram(y|ov)?|dkg)$/, 'dkg'],
  [/^(balen(ie|ia|í)|bal(ík|íky|íkov)?)$/, 'bal'],
  [/^(kus(y|ov)?|ks)$/, 'ks']
];

/** „dva rožky“ → „2 rožky“, „kilo jabĺk“ → „1 kg jabĺk“, „pol kila syra“ → „0,5 kg syra“. */
export function spokenToQuick(chunk) {
  const words = chunk.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const n = normalize(w);
    const unit = UNIT_WORDS.find(([re]) => re.test(w.toLowerCase()));
    const prevIsNum = out.length && /^\d+(,\d+)?$/.test(out[out.length - 1]);
    if (n in NUMBERS && i < words.length - 1) out.push(String(NUMBERS[n]));
    else if (n === 'pol' && i < words.length - 1) out.push('0,5');
    else if (unit && (prevIsNum || i === 0) && i < words.length - 1) {
      if (!prevIsNum) out.push('1'); // „kilo jabĺk“ = 1 kg
      out.push(unit[1]);
    } else out.push(w);
  }
  return out.join(' ');
}

const FILLERS = new Set(['a', 'aj', 'este', 'potom', 'kup', 'kupit', 'treba', 'potrebujem', 'potrebujeme', 'prosim', 'nakup', 'do zoznamu']);

/**
 * Rozdelí vyslovenú vetu na položky: čiarky, bodky, „a“, „aj“, „potom“, „ešte“.
 * Vracia [{ name, qty }].
 */
export function parseSpoken(text) {
  return String(text || '')
    .replace(/[.;!?]+/g, ',')
    .split(/,|\s+(?:a|aj|potom|ešte|plus)\s+/i)
    .map(s => s.replace(/^((a|aj|ešte|potom|kúpiť|kúp|treba|potrebujem|potrebujeme|prosím)\s+)+/i, '').trim())
    .filter(s => s && !FILLERS.has(normalize(s)))
    .map(s => parseQuickInput(spokenToQuick(s)))
    .filter(x => x.name && /\p{L}/u.test(x.name));
}

/**
 * Hlas často dá iný pád („jabĺk“ namiesto „Jablká“). Ak história pozná položku s rovnakým
 * základom slova, použije jej názov, aby sa doplnilo oddelenie, množstvo a poznámka.
 */
export function resolveName(name, merged) {
  const key = normalize(name);
  const exact = merged.get(key);
  if (exact) return exact.displayName;
  if (key.length < 4) return name;
  const stem = key.slice(0, Math.max(3, key.length - 2));
  let best = null;
  for (const h of merged.values()) {
    if (h.key.startsWith(stem) && Math.abs(h.key.length - key.length) <= 3 && h.key.split(' ').length === key.split(' ').length) {
      if (!best || h.count > best.count) best = h;
    }
  }
  return best ? best.displayName : name;
}

/* ------------------------------------------------------------ PAUZY */

const PAUSE_KEY = 'remapp_voice_pause';
export const PAUSES = { short: ['Krátka', 600], medium: ['Stredná', 900], long: ['Dlhá', 1300] };

export function getVoicePause() {
  try {
    const p = localStorage.getItem(PAUSE_KEY);
    return p in PAUSES ? p : 'medium';
  } catch (_) {
    return 'medium';
  }
}

export function setVoicePause(p) {
  try {
    localStorage.setItem(PAUSE_KEY, p in PAUSES ? p : 'medium');
  } catch (_) { /* ostane predvolené */ }
}

const words = text => String(text || '').trim().split(/\s+/).filter(Boolean);

/**
 * Zloží výsledky rozpoznávania do častí. Chrome na Androide ich v nepretržitom režime
 * niekedy posiela kumulatívne („chleba“, „chleba šunka“) – také sa nahradia, nie zdvoja.
 */
export function assembleResults(transcripts) {
  const parts = [];
  for (const raw of transcripts) {
    const t = String(raw || '').trim();
    if (!t) continue;
    const last = parts[parts.length - 1];
    if (last && normalize(t).startsWith(normalize(last))) parts[parts.length - 1] = t;
    else if (last && normalize(last).startsWith(normalize(t))) continue;
    else parts.push(t);
  }
  return parts;
}

/**
 * Sleduje, kedy pribúdajú slová. Keď medzi zmenami textu uplynie aspoň `pauseMs`,
 * nasledujúce slovo začína novú položku. apply(text) vloží čiarky na miesta páuz.
 */
export class PauseSegmenter {
  constructor(pauseMs = PAUSES.medium[1]) {
    this.pauseMs = pauseMs;
    this.breaks = new Set();
    this.lastText = '';
    this.lastCount = 0;
    this.lastAt = 0;
  }

  update(text, now) {
    const t = String(text || '').trim();
    if (t === this.lastText) return;
    const count = words(t).length;
    if (count > this.lastCount && this.lastCount > 0 && now - this.lastAt >= this.pauseMs) this.breaks.add(this.lastCount);
    if (count < this.lastCount) for (const b of [...this.breaks]) if (b >= count) this.breaks.delete(b);
    this.lastText = t;
    this.lastCount = count;
    this.lastAt = now;
  }

  addBreak(wordIndex) {
    if (wordIndex > 0) this.breaks.add(wordIndex);
  }

  apply(text) {
    return words(text).map((w, i) => (i === 0 ? '' : this.breaks.has(i) ? ', ' : ' ') + w).join('');
  }
}

// Frázy, ktorými sa diktovanie ukončí (bez diakritiky, malými písmenami).
const STOP_PHRASES = [
  'ukoncit', 'ukonci', 'ukoncime', 'ukoncujem', 'koniec', 'hotovo', 'stop', 'dost',
  'to je (asi )?(uz )?(vsetko|koniec|vsjo)', 'to bude (asi )?(uz )?vsetko', 'to by bolo (asi )?(uz )?vsetko',
  'to (mi )?staci', 'staci', 'viac (uz )?nemam', 'uz (viac )?nemam', 'uz nic( viac)?', 'nic viac',
  'uz (je )?vsetko', 'a je to', 'to je (asi )?(uz )?vsetko',
];
const STOP_RE = new RegExp(`(?:^| )(?:${STOP_PHRASES.join('|')})(?= |$)`);

/**
 * Nájde ukončovaciu frázu („ukončiť“, „koniec“, „to bude všetko“, „viac už nemám“…).
 * Vráti text pred ňou, alebo null.
 */
export function cutAtStopWord(text) {
  const w = words(text);
  const n = w.map(x => normalize(x).replace(/[^a-z0-9]/g, ''));
  const joined = n.join(' ');
  const m = STOP_RE.exec(joined);
  if (!m) return null;
  const start = m.index + (m[0].startsWith(' ') ? 1 : 0);
  const idx = joined.slice(0, start).split(' ').filter(Boolean).length;
  return w.slice(0, idx).join(' ').replace(/[\s,.;]+$/, '');
}

/**
 * Spustí diktovanie. Počúva, kým používateľ nepovie „ukončiť“ alebo nezavolá stop()
 * (krížik / mikrofón). Keď prehliadač rozpoznávanie po tichu sám ukončí, spustí sa znova
 * a text pokračuje. Poistka: po `maxIdleMs` bez reči sa diktovanie ukončí.
 * onInterim(text) dostáva priebežný text s čiarkami medzi položkami.
 * Vráti { promise (výsledný text s čiarkami), stop, abort }.
 */
export function listen({ onInterim, pauseMs = PAUSES[getVoicePause()][1], maxIdleMs = 5 * 60 * 1000 } = {}) {
  const seg = new PauseSegmenter(pauseMs);
  let committed = ''; // text z predchádzajúcich relácií rozpoznávania
  let current = '';   // text aktuálnej relácie
  let rec = null;
  let finished = false;
  let idleTimer = null;
  let quickFails = 0;
  let resolveP, rejectP;
  const promise = new Promise((res, rej) => { resolveP = res; rejectP = rej; });
  const full = () => [committed, current].filter(Boolean).join(' ');
  const emit = () => onInterim && onInterim(seg.apply(full()));

  const finish = err => {
    if (finished) return;
    finished = true;
    clearTimeout(idleTimer);
    try { rec && rec.abort(); } catch (_) { /* už skončené */ }
    if (err && !full()) rejectP(err);
    else resolveP(seg.apply(full()));
  };

  const armIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => finish(), maxIdleMs);
  };

  function session() {
    const r = new Recognition();
    rec = r;
    r.lang = 'sk-SK';
    r.interimResults = true;
    r.continuous = true;
    r.maxAlternatives = 1;
    const base = words(committed).length;
    const startedAt = Date.now();
    let gotResult = false;
    if (base) seg.addBreak(base); // nová relácia = nová položka

    r.onresult = e => {
      if (finished || r !== rec) return;
      gotResult = true;
      quickFails = 0;
      const parts = assembleResults([...e.results].map(x => x[0].transcript));
      let text = parts.join(' ');
      const cut = cutAtStopWord(text);
      if (cut !== null) text = cut;
      current = text;
      let n = base;
      parts.forEach((p, i) => {
        if (i > 0) seg.addBreak(n);
        n += words(p).length;
      });
      seg.update(full(), Date.now());
      emit();
      armIdle();
      if (cut !== null) finish();
    };
    r.onerror = e => {
      if (finished || r !== rec) return;
      if (e.error === 'no-speech' || e.error === 'aborted') return; // ticho nevadí, pokračujeme
      finish(new Error(errorText(e.error)));
    };
    r.onend = () => {
      if (finished || r !== rec) return;
      committed = full();
      current = '';
      // Ochrana proti nekonečnému reštartu, keď rozpoznávanie hneď padá.
      quickFails = !gotResult && Date.now() - startedAt < 1000 ? quickFails + 1 : 0;
      if (quickFails >= 5) return finish(new Error('Rozpoznávanie reči sa nedá spustiť. Skús to znova.'));
      try {
        session();
      } catch (err) {
        finish(err);
      }
    };
    r.start();
  }

  session();
  armIdle();
  return {
    promise,
    stop: () => finish(),
    abort: () => {
      if (finished) return;
      finished = true;
      clearTimeout(idleTimer);
      try { rec && rec.abort(); } catch (_) { /* nič */ }
      resolveP('');
    }
  };
}

function errorText(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Mikrofón je zablokovaný. Povoľ ho pre RemApp v nastaveniach prehliadača.';
    case 'no-speech':
      return 'Nič som nepočul. Skús to znova a hovor bližšie k telefónu.';
    case 'audio-capture':
      return 'Mikrofón sa nedá použiť. Nepoužíva ho iná aplikácia?';
    case 'network':
      return 'Hlasové zadávanie potrebuje internet.';
    case 'language-not-supported':
      return 'Prehliadač nepodporuje rozpoznávanie slovenčiny.';
    case 'aborted':
      return '';
    default:
      return 'Hlasové zadávanie zlyhalo. Skús to znova.';
  }
}
