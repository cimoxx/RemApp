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

/**
 * Spustí nepretržité počúvanie. onInterim(text) dostáva priebežný text už s čiarkami
 * medzi položkami. Počúvanie skončí ťukom (stop) alebo po chvíli ticha.
 * Vráti { promise (výsledný text s čiarkami), stop, abort }.
 */
export function listen({ onInterim, pauseMs = PAUSES[getVoicePause()][1], silenceMs = 2500, startTimeoutMs = 8000 } = {}) {
  const rec = new Recognition();
  rec.lang = 'sk-SK';
  rec.interimResults = true;
  rec.continuous = true;
  rec.maxAlternatives = 1;
  const seg = new PauseSegmenter(pauseMs);
  let full = '';
  let timer = null;
  let ended = false;

  const arm = ms => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!ended) rec.stop(); }, ms);
  };

  const promise = new Promise((resolve, reject) => {
    rec.onresult = e => {
      const parts = assembleResults([...e.results].map(r => r[0].transcript));
      full = parts.join(' ');
      // Hranica medzi samostatnými výsledkami je tiež pauza.
      let n = 0;
      parts.forEach((p, i) => {
        if (i > 0) seg.addBreak(n);
        n += words(p).length;
      });
      seg.update(full, Date.now());
      onInterim && onInterim(seg.apply(full));
      arm(silenceMs);
    };
    rec.onerror = e => {
      ended = true;
      clearTimeout(timer);
      // Ak už niečo zaznelo, chyba na konci (napr. no-speech) nevadí.
      if (full && e.error !== 'not-allowed') resolve(seg.apply(full));
      else reject(new Error(errorText(e.error)));
    };
    rec.onend = () => {
      ended = true;
      clearTimeout(timer);
      resolve(seg.apply(full));
    };
  });
  rec.start();
  arm(startTimeoutMs);
  return {
    promise,
    stop: () => rec.stop(),
    abort: () => {
      ended = true;
      clearTimeout(timer);
      rec.abort();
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
