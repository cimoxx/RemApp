// Zoznam zmien pre obrazovku Nastavenia. Najnovšia verzia hore, číslo musí sedieť s APP_VERSION.
export const CHANGELOG = [
  {
    version: '1.18.1',
    date: '2026-12-15',
    changes: [
      'Záloha: dlhá chybová hláška servera už neroztiahne stránku za okraj obrazovky.',
      'Keď server nemá povolený prístup ku Google Drive, appka namiesto technickej hlášky napíše, čo treba urobiť.'
    ]
  },
  {
    version: '1.18.0',
    date: '2026-12-14',
    changes: [
      'Úvodná obrazovka (Nastavenia → Aplikácia → Úvodná obrazovka): po otvorení appky môže naskočiť prehľad, posledný otvorený zoznam alebo vybraný zoznam, napr. nákup.',
      '„Späť“ z úvodného zoznamu vedie na prehľad, nie von z appky. Skratky na ikone, notifikácie a zdieľanie otvoria aj naďalej to, na čo ťukneš.',
      'Nastavenie sa ukladá k účtu, posledný otvorený zoznam si pamätá každé zariadenie zvlášť.'
    ]
  },
  {
    version: '1.17.1',
    date: '2026-12-13',
    changes: [
      'Nový slogan pod názvom: „Všetko na jednom mieste“. Na úzkych telefónoch sa zalomí do dvoch riadkov, aby sa neorezal.'
    ]
  },
  {
    version: '1.17.0',
    date: '2026-12-13',
    changes: [
      'Vzhľad (Nastavenia → Aplikácia → Vzhľad): vyber si farbu appky – azúrová, zelená, indigo, fialová, ružová alebo oranžová – a režim automaticky, svetlý alebo tmavý.',
      'Vzhľad sa ukladá k tvojmu účtu, takže ho máš na každom zariadení. Partner si nastavuje svoj.',
      'Logo v appke sa prefarbí podľa zvolenej farby. Ikona na ploche telefónu ostáva azúrová.',
      'Každá farba má overenú čitateľnosť v svetlom aj tmavom režime.',
      'Spodná lišta telefónu: po opätovnom pridaní appky na plochu už nebude zelená.'
    ]
  },
  {
    version: '1.16.0',
    date: '2026-12-13',
    changes: [
      'Celá appka v azúrovej farbe podľa nového loga: tlačidlá, odškrtnuté položky, záložky, výbery, potiahnutie na obnovenie aj ikonky skratiek.',
      'Farby spĺňajú pravidlá čitateľnosti: azúrový text má voči pozadiu kontrast aspoň 4,5 : 1, na azúrových tlačidlách je tmavý text.',
      'Zelená ostala iba pre potvrdenia (napr. „Uložené“), aby bolo jasné, že sa akcia podarila.'
    ]
  },
  {
    version: '1.15.2',
    date: '2026-12-13',
    changes: [
      'Logo v nových farbách: svietiace azúrové pozadie a tmavý zoznam. Na ploche ho uvidíš po odstránení a opätovnom pridaní appky.'
    ]
  },
  {
    version: '1.15.1',
    date: '2026-12-13',
    changes: [
      'Nové logo: neónový zoznam s dvoma odškrtnutými riadkami. Na ploche ho uvidíš po odstránení a opätovnom pridaní appky.'
    ]
  },
  {
    version: '1.15.0',
    date: '2026-12-13',
    changes: [
      'Appka sa volá Zoznamy – už nie je len na nákup, ale aj na darčeky, výlety, filmy a balenie.',
      'Priečinok so zálohami v Google Drive sa premenuje na „Zoznamy zálohy“, staré zálohy v ňom ostanú.',
      'Nový názov a ikonu na ploche uvidíš, keď appku z plochy odstrániš a znova pridáš.'
    ]
  },
  {
    version: '1.14.1',
    date: '2026-12-13',
    changes: [
      'Oprava: skryté zoznamy, PIN a ďalšie nastavenia, ktoré si nastavil ešte so starším serverom, sa neuložili k účtu (server ich vtedy potichu zahodil) a na inom zariadení chýbali. Appka ich teraz pri spustení sama znova pošle.',
      'V Nastavenia → Synchronizácia vidno verziu servera. Ak je starý, appka upozorní, že treba nasadiť nový Code.gs.'
    ]
  },
  {
    version: '1.14.0',
    date: '2026-12-13',
    changes: [
      'Všetky tvoje nastavenia sa ukladajú k účtu: aj hlasové zadávanie (režim, pauza), obrazovka počas nákupu a videné tipy, ktoré boli doteraz iba v telefóne.',
      'Po preinštalovaní appky alebo prihlásení na inom zariadení sa nastavenia dotiahnu samé. Čo si mal nastavené doteraz, appka pri prvej synchronizácii presunie na server.',
      'Každé nastavenie sa ukladá zvlášť, takže zmena na jednom zariadení neprepíše inú zmenu z druhého.',
      'Upozornenia: ak ich máš zapnuté na inom zariadení, prehľad ti ponúkne zapnúť ich aj tu jedným ťuknutím. Povolenie musí telefón dať sám, preto sa to nedá úplne automaticky.',
      'Oprava: keď telefón odmietol nechať obrazovku zapnutú (napr. úsporný režim), appka to skúšala dookola a zbytočne zaťažovala telefón.'
    ]
  },
  {
    version: '1.13.0',
    date: '2026-12-12',
    changes: [
      'Prehľad so záložkami: Všetko, podľa typu (Nákup, Darčeky, Balenie…) a tvoje vlastné skupiny. Každá záložka ukazuje počet zoznamov.',
      'Vlastné skupiny: „+ Skupina“ v riadku záložiek, zoznam do nej priradíš v jeho nastaveniach (⋮ → Skupina). Skupinu premenuješ alebo zmažeš pod záložkou.',
      'Archív: zoznam, ktorý už nepotrebuješ, archivuj v jeho nastaveniach. Zmizne z prehľadu a nájdeš ho v záložke Archív, odkiaľ ho jedným ťuknutím vrátiš.',
      'Vyhľadávanie (lupa hore): hľadá v názvoch zoznamov aj položiek, aj v archíve. Ťuknutím na výsledok otvoríš zoznam.',
      'Skupiny a archív si nastavuje každý sám, partnerovi sa nič nemení.'
    ]
  },
  {
    version: '1.12.0',
    date: '2026-12-12',
    changes: [
      'Import z Excelu a Google Sheets: označ bunky, skopíruj a vlož ich do poľa „Pridať položku“. Otvorí sa náhľad a appka pridá položky naraz.',
      'Appka rozpozná hlavičku a stĺpce (názov, množstvo, poznámka, oddelenie, pre koho, cena, dátum, hodnotenie). Ak sa pomýli, stĺpec prestavíš v náhľade.',
      'Import nájdeš aj v nastaveniach zoznamu (⋮ → Vložiť z Excelu) a v prázdnom zozname. Pri balení pribudnú nové mená zo stĺpca „Komu“ medzi osoby.'
    ]
  },
  {
    version: '1.11.0',
    date: '2026-12-12',
    changes: [
      'Nový typ zoznamu 🧳 Balenie na dovolenku: vyberieš typ dovolenky (more, hory, lyžovačka, tábor, mesto, kemping, služobka) a kto ide.',
      'Veci sú rozdelené podľa osôb (Spoločné, Ja, Zuzka…) a v nich podľa typu (doklady, oblečenie, hygiena, lieky…). Pri každej osobe vidíš, koľko má zbalené.',
      'Prázdny zoznam ponúkne šablónu pre daný typ dovolenky (napr. plavky pre každého, lekárnička spoločne, pri tábore všetko pre dieťa) alebo „Ako minule“ z poslednej dovolenky rovnakého typu.',
      'Pri pridávaní vyberieš, pre koho vec je. Pri písaní appka ponúka veci z minulých dovoleniek tohto typu.',
      'V nastaveniach zoznamu: Odznačiť všetko (baliť znova) a Kopírovať na ďalšiu dovolenku. Kópia sa dá vytvoriť aj z ostatných zoznamov.'
    ]
  },
  {
    version: '1.10.0',
    date: '2026-12-12',
    changes: [
      'Online zálohy do Google Drive (priečinok „RemApp zálohy“): Nastavenia → Dáta → Záloha.',
      'Pravidelná záloha denne alebo týždenne o 3:00, s výberom, koľko automatických záloh uchovať (7, 14, 30). Staršie sa mažú samy.',
      'Zoznam záloh s dátumom a typom, tlačidlá Zálohovať teraz, Obnoviť a Zmazať. Pred obnovou sa automaticky uloží aktuálny stav.',
      'Obnova vráti celú appku (zoznamy oboch) a oba telefóny si po nej stiahnu všetko nanovo. Zálohy spravuje iba správca.'
    ]
  },
  {
    version: '1.9.0',
    date: '2026-12-12',
    changes: [
      'Typy zoznamov: Nákup, Darčeky, Výlety, Filmy a Iný. Pri darčekoch zapíšeš, pre koho sú a cenu (súčet je v hlavičke), pri výletoch dátum (zoradené podľa neho), pri filmoch hodnotenie hviezdičkami.',
      'Kto čo pridal: pri položke, ktorú do zdieľaného zoznamu pridal partner, je jeho iniciála. Meno a čas sú aj v úprave položky.',
      'Skratky na ikone appky: podrž ikonu na ploche a vyber Posledný zoznam, Diktovať položky alebo Nový zoznam.',
      'Zdieľanie do RemApp: recept alebo správu zdieľaj z inej aplikácie cez „Zdieľať → RemApp“. Appka ju rozdelí na položky a vyberieš zoznam.',
      'Nastavenia → Dáta: Prehľad nákupov (najčastejšie položky a oddelenia) a Záloha (stiahnutie všetkých zoznamov do súboru).',
      'Oprava: úprava položky sa po ťuknutí niekedy hneď sama zavrela. Krúžok na odškrtnutie už nezasahuje do názvu položky.'
    ]
  },
  {
    version: '1.8.1',
    date: '2026-12-12',
    changes: [
      'Keď zoznam prepneš na nenákupný, jeho položky zmiznú aj z návrhov. Ostanú len tie, ktoré máš aj v inom nákupnom zozname (napr. mlieko v Lidli).'
    ]
  },
  {
    version: '1.8.0',
    date: '2026-12-12',
    changes: [
      'Nenákupné zoznamy: v nastaveniach zoznamu (aj pri vytváraní) vypni „Nákupný zoznam“. Hodí sa na darčeky, výlety či filmy.',
      'V takom zozname sú položky v poradí pridania, bez oddelení a ikon. Neukladajú sa do návrhov a nezobrazujú sa pri nich čipy ani návrhy z nákupov.',
      'Odškrtnuté sú v sekcii „Hotové“ a úprava položky nemá výber oddelenia.'
    ]
  },
  {
    version: '1.7.1',
    date: '2026-12-12',
    changes: [
      'Nový zoznam pridáš plávajúcim tlačidlom vpravo dole. Pri posúvaní nadol sa zmenší na „+“, takže nezaberá miesto.',
      'Oprava: v nastaveniach sa zobrazuje „Odhlásiť sa“ (na menších obrazovkách bolo zmačkané na tenkú čiaru).'
    ]
  },
  {
    version: '1.7.0',
    date: '2026-12-11',
    changes: [
      'Nové nastavenia ako v telefóne: hore účet, pod ním skupiny Nákup, Zdieľanie a súkromie, Dáta a Aplikácia.',
      'Pri každej položke vidíš aktuálnu hodnotu (napr. „Najprv skontrolovať · pauza stredná“). Ťuknutím otvoríš jej vlastnú stránku.',
      'Odhlásenie je úplne dole, oddelené od ostatných nastavení.'
    ]
  },
  {
    version: '1.6.0',
    date: '2026-12-11',
    changes: [
      'Čitateľnejšie farby: tmavý text na zelených tlačidlách, tmavšie odškrtnuté položky a upozornenie „už je v zozname“ (lepšie aj na slnku v obchode).',
      'Správy (toasty) sa pri otvorenom okne zobrazia hore, takže už nezakryjú PIN ani rozpoznané položky.',
      'Väčšia plocha krúžku na odškrtnutie.',
      'Pri prvom otvorení zoznamu krátka ukážka gest a tip. V Nastaveniach je nová sekcia „Ako ovládať“.',
      'Keď gesto od okraja obrazovky telefón vezme ako „Späť“, appka ponúkne návrat do zoznamu.',
      'Stav synchronizácie: keď je všetko v poriadku, iba ikonka obláčika. Text sa ukáže len pri čakaní, offline alebo chybe.',
      'Obnovenie potiahnutím nadol: pri úspechu iba fajka v krúžku, bez správy.',
      'Karta zoznamu na prehľade ukazuje, čo naposledy pribudlo a kedy.',
      'Nastavenia sú v rozbaľovacích sekciách.',
      'Kratšia lišta pri diktovaní (celý návod iba prvýkrát) a pri skrytí zoznamu už neprezradíme, ako sa otvára.'
    ]
  },
  {
    version: '1.5.1',
    date: '2026-12-11',
    changes: ['Ikona zmenená na neónové zelené „R“.']
  },
  {
    version: '1.5.0',
    date: '2026-12-11',
    changes: [
      'Nová neónová ikona.',
      'Skryté zoznamy (napr. darčeky): v nastaveniach zoznamu zapni „Skryť zoznam“ a nastav PIN. Zoznam zmizne z prehľadu a jeho položky sa neukážu v návrhoch ani v notifikáciách.',
      'Skryté zoznamy otvoríš podržaním loga RemApp na úvodnej obrazovke a PIN-om alebo odtlačkom prsta. Tlačidlom „Zamknúť“ alebo zatvorením appky sa znova schovajú.'
    ]
  },
  {
    version: '1.4.1',
    date: '2026-12-11',
    changes: [
      'Hlasové zadávanie automaticky opraví zle vyslovené alebo zle rozpoznané názvy („korkuma“ → kurkuma, „saloma“ → saláma) podľa slovníka bežných potravín a tvojej histórie nákupov.',
      'Pri kontrole pred pridaním vidíš pri opravenej položke „opravené z …“ a môžeš ju prepísať.'
    ]
  },
  {
    version: '1.4.0',
    date: '2026-12-11',
    changes: [
      'Nastavenia → Nechať obrazovku zapnutú: telefón sa počas nákupu nezamyká (vypnuté / v otvorenom zozname / vždy). Po 30 minútach bez dotyku obrazovka zhasne ako zvyčajne.',
      'Diktovanie už neskončí po tichu. Ukončíš ho slovom „ukončiť“, „koniec“, „hotovo“, frázou „to bude všetko“, „to je všetko“, „viac už nemám“, „už nič“ a podobne – alebo krížikom v lište „Počúvam…“.',
      'Keď prehliadač rozpoznávanie po tichu sám preruší, appka ho nenápadne spustí znova a text nadviaže ako novú položku.'
    ]
  },
  {
    version: '1.3.1',
    date: '2026-12-11',
    changes: [
      'Diktovanie po položkách: krátka pauza medzi slovami začne novú položku („chlieb … šunka … syr“ = 3 položky). Počas diktovania vidíš rozdelenie s čiarkami.',
      'Počúvanie už neskončí pri prvej pauze – skončí po chvíli ticha alebo ďalším ťukom na mikrofón.',
      'V Nastaveniach si zvolíš dĺžku pauzy medzi položkami: krátka, stredná alebo dlhá.'
    ]
  },
  {
    version: '1.3.0',
    date: '2026-12-11',
    changes: [
      'Hlasové zadávanie: ťukni na mikrofón a povedz napr. „mlieko, dva rožky, kilo jabĺk a šampón“. Appka vetu rozdelí na položky aj s množstvom.',
      'V Nastaveniach si vyberieš režim: „Najprv skontrolovať“ (rozpoznané položky opravíš a potvrdíš) alebo „Pridať hneď“ (s možnosťou Späť).',
      'Hlasom vyslovený tvar („kilo jabĺk“) sa spáruje s položkou z histórie („Jablká“), takže sa doplní oddelenie aj poznámka.'
    ]
  },
  {
    version: '1.2.1',
    date: '2026-12-11',
    changes: [
      'Ikona oddelenia je pri položke úplne vpravo (tam, kde bývala ceruzka), za množstvom.'
    ]
  },
  {
    version: '1.2.0',
    date: '2026-12-11',
    changes: [
      'Nové ovládanie položiek: ťuk na položku otvorí úpravu, potiahnutie doprava ju označí ako kúpenú (s jemnou animáciou), potiahnutie doľava ju zmaže.',
      'Ťuk na krúžok vľavo položku tiež odškrtne alebo vráti do zoznamu.',
      'Ikona oddelenia je pri každej položke vpravo od názvu. Ceruzka na úpravu zmizla, už ju netreba.',
      'Potiahnutím nadol (keď si úplne hore) sa appka obnoví: stiahne zmeny a ak je nová verzia, rovno ju načíta.',
      'Kompaktnejší zoznam: položky sú stále zoskupené podľa oddelení, ale bez nadpisov a s nižšími riadkami, takže sa ich na obrazovku zmestí viac.'
    ]
  },
  {
    version: '1.1.2',
    date: '2026-12-11',
    changes: [
      'Poistka štartu: ak sa appka nespustí (napr. kvôli starej verzii v pamäti telefónu), sama vyčistí cache a načíta sa znova.',
      'Nastavenie (config.js) sa vždy načíta najprv zo siete, takže opravy sa prejavia hneď.'
    ]
  },
  {
    version: '1.1.1',
    date: '2026-12-11',
    changes: [
      'Zapnuté push upozornenia (doplnené nastavenie Firebase).'
    ]
  },
  {
    version: '1.1.0',
    date: '2026-12-11',
    changes: [
      'Push upozornenia: keď partner pridá položky do zdieľaného zoznamu, príde jedno zhrnutie (nie za každú položku).',
      'Upozornenie aj na dokončený nákup a na nový zdieľaný zoznam. Zo súkromných zoznamov nechodí nič.',
      'Ťuknutie na upozornenie otvorí priamo daný zoznam. V otvorenej appke sa namiesto neho ukáže krátka správa.',
      'V Nastaveniach → Upozornenia: zapnutie pre toto zariadenie, typy upozornení, stlmenie zoznamov, tichý režim v noci a skúšobné upozornenie.',
      'Meno a tvar („pridal“ / „pridala“), pod ktorým ťa partner uvidí v upozorneniach.',
      'Odznak na ikone appky s počtom nových položiek. Po otvorení zoznamu zmizne.',
      'Oprava: keď si po ťuknutí na čip hneď začal písať ďalšiu položku, rozpísaný text sa niekedy zmazal.'
    ]
  },
  {
    version: '1.0.0',
    date: '2026-11-23',
    changes: [
      'Prvá verzia RemApp: viac nákupných zoznamov, zdieľané aj súkromné.',
      'Prihlásenie cez Google, prístup iba pre povolené účty.',
      'Položky s množstvom, poznámkou a oddelením, zoskupené podľa poradia v obchode.',
      'Ťuk odškrtne, potiahnutie doľava zmaže (s možnosťou Späť), podržanie otvorí úpravu.',
      'Návrhy pri písaní a rýchle čipy z histórie nákupov.',
      'Offline režim s frontou zmien a synchronizácia každých 10 sekúnd.',
      'Svetlý a tmavý režim podľa systému.'
    ]
  }
];
