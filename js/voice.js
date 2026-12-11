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

/**
 * Spustí počúvanie. onInterim(text) dostáva priebežný text, vráti Promise s výsledným textom.
 * Objekt má stop() na predčasné ukončenie.
 */
export function listen({ onInterim } = {}) {
  const rec = new Recognition();
  rec.lang = 'sk-SK';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = '';
  const promise = new Promise((resolve, reject) => {
    rec.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      onInterim && onInterim((finalText + interim).trim());
    };
    rec.onerror = e => reject(new Error(errorText(e.error)));
    rec.onend = () => resolve(finalText.trim());
  });
  rec.start();
  return { promise, stop: () => rec.stop(), abort: () => rec.abort() };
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
