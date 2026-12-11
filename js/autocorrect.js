// Oprava zle vyslovených / zle rozpoznaných názvov („korkuma“ → „kurkuma“, „saloma“ → „saláma“).
// Porovnáva so slovníkom bežných potravín a s históriou nákupov. Opravuje len slová, ktoré
// slovník ani história nepozná a ktoré sú veľmi blízko jednému známemu slovu.
import { normalize } from './util.js';

// Bežné názvy tak, ako sa píšu do nákupného zoznamu.
const WORDS = `
jablká jablko banány banán hrušky pomaranče citrón citróny limetka mandarínky grep hrozno jahody maliny čučoriedky
brusnice čerešne višne broskyne nektárinky marhule slivky kiwi ananás melón mango avokádo datle figy paradajky rajčiny
uhorka uhorky paprika papriky cibuľa cesnak zemiaky batáty mrkva petržlen zeler kapusta šalát rukola špenát brokolica
karfiol kaleráb cuketa baklažán reďkovky tekvica šampiňóny huby bylinky bazalka kôpor pažítka fazuľka pór cvikla zázvor
chlieb chleba rožky rožok bageta croissant vianočka buchty koláč toastový žemle pagáče tortilly štangle knedľa
mlieko jogurt jogurty syr syra tvaroh smotana maslo bryndza kefír acidko zakysanka mozzarella parmezán eidam gouda niva
hermelín cottage mascarpone ricotta feta halloumi vajcia vajíčka puding skyr lučina termix oštiepok korbáčik parenica
mäso kuracie kurča bravčové hovädzie teľacie jahňacie mleté saláma salámy šunka slanina párky klobása špekačky rezne
steak krkovička karé rebierka stehná prsia pečeň ryba ryby losos pstruh kapor treska krevety filé morčacie kačica hus
paštéta tlačenka jaternice hurky údené prosciutto chorizo pancetta gyros kebab čevapčiči
mrazená zmrzlina nanuk hranolky pizza ľad
cestoviny špagety penne fusilli lasagne rezance ryža kuskus bulgur quinoa múka krupica cukor soľ olej ocot konzerva
fazuľa šošovica cícer hrach kukurica tuniak sardinky kečup horčica majonéza tatárska dresing korenie oregano škorica
vanilka čaj káva kakao čokoláda sušienky keksy oblátky tyčinky čipsy lupienky orechy mandle arašidy kešu hrozienka
müsli ovsené vločky cornflakes med džem lekvár nutella nátierka polievka bujón omáčka droždie kypriaci prášok želatína
sirup kompót olivy nakladané kyslá pyré proteín kurkuma rasca majorán bobkový list klinčeky muškátový orech chilli
karí kari paprika sladká štipľavá údená tymián rozmarín petrželka kôpor zelerová vňať balzamiko sójová sója tofu
voda minerálka sóda sodovka džús džúsy nektár limonáda kofola cola fanta sprite tonik pivo víno prosecco sekt šampanské
rum vodka gin whisky borovička slivovica hruškovica likér radler cider smoothie
šampón mydlo zubná pasta kefka dezodorant sprchový gél krém balzam toaletný papier plienky vlhčené obrúsky vata
tampóny vložky holiaci žiletky parfum pleťový kondicionér lak vitamíny opaľovací krém náplasti vreckovky
prášok aviváž saponát čistiaci savo sáčky vrecia alobal potravinová fólia papierové utierky servítky hubky handra
mop batérie žiarovka sviečky tablety umývačku kapsule osviežovač odvápňovač rukavice zapaľovač zápalky krmivo granule
podstielka pásky odpad
`.trim().split(/\s+/);

const DICT = new Map(); // normalizované → zobrazené
for (const w of WORDS) if (!DICT.has(normalize(w))) DICT.set(normalize(w), w);

/** Vzdialenosť úprav (vloženie, zmazanie, zámena, prehodenie dvoch susedných písmen). */
export function distance(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// Koľko chýb pripustíme podľa dĺžky slova. Krátke slová sa neopravujú (príliš veľa omylov).
const allowed = len => (len < 4 ? 0 : len < 7 ? 1 : 2);

/** Najbližšie známe slovo, ak je jednoznačne najbližšie. Vráti [kľúč, vzdialenosť] alebo null. */
function nearest(key, candidates) {
  const max = allowed(key.length);
  if (!max) return null;
  let best = null;
  let bestD = max + 1;
  let tie = false;
  for (const c of candidates) {
    if (c[0] !== key[0] || Math.abs(c.length - key.length) > max) continue; // prvé písmeno sa zvyčajne počuje dobre
    const dd = distance(key, c, max);
    if (dd < bestD) {
      best = c;
      bestD = dd;
      tie = false;
    } else if (dd === bestD && best !== c) tie = true;
  }
  return best && !tie ? [best, bestD] : null;
}

/** Zachová veľké prvé písmeno pôvodného slova. */
const sameCase = (orig, word) => (orig[0] && orig[0] !== orig[0].toLowerCase() ? word[0].toLocaleUpperCase('sk') + word.slice(1) : word);

/**
 * Opraví názov. merged = Map(normalizovaný názov → položka histórie s displayName).
 * Vráti opravený názov alebo pôvodný, ak nebolo čo opraviť.
 */
export function autocorrect(name, merged = new Map()) {
  const key = normalize(name);
  if (!key || merged.has(key) || DICT.has(key)) return name;

  // 1) celý názov podobný niečomu, čo už bolo kúpené („korkuma“ → „Kurkuma mletá“ nie, ale „Kurkuma“ áno)
  const hist = nearest(key, [...merged.keys()].filter(k => k.split(' ').length === key.split(' ').length));
  if (hist) return merged.get(hist[0]).displayName;

  // 2) slovo po slove podľa slovníka a slov z histórie
  const known = new Map(DICT);
  for (const h of merged.values()) {
    for (const w of String(h.displayName).split(/\s+/)) if (w && !known.has(normalize(w))) known.set(normalize(w), w.toLowerCase());
  }
  const keys = [...known.keys()];
  let changed = false;
  const out = String(name).trim().split(/\s+/).map(w => {
    const k = normalize(w);
    if (known.has(k) || /\d/.test(k)) return w;
    // iný tvar známeho slova („mletá“ k „mleté“, „jabĺk“ k „jablká“) – neopravujeme
    const stem = k.slice(0, Math.max(3, k.length - 2));
    if (keys.some(x => x.startsWith(stem))) return w;
    const n = nearest(k, keys);
    if (!n) return w;
    changed = true;
    return sameCase(w, known.get(n[0]));
  });
  return changed ? out.join(' ') : name;
}
