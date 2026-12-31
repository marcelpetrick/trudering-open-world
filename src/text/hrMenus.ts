// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-084: the Croatian texts of the dialogs, in the pattern of enMenus.ts. */
import type { MenuTexts } from "./language";
import { words } from "./words";

const { list, num, plural } = words("hr");

const errand =
  "dva pritiska u roku od 3 s prekidaju zadatak koji traje; kad je zadatak gotov, pritisak zatvara rezultat";
const vehicles =
  "odaberi crveni auto, buggy, tenk, školski autobus ili bicikl i boju (dok vozilo stoji)";
const options =
  "jezik, veličina teksta, doba dana, šteta na autu, policijske potjere, scena uhićenja, karta koja se okreće, brzinomjer, glatka slika i tehnički podaci";
const everywhere = (text: string) => ({ walk: text, car: text, fly: text });

export const hrMenus: MenuTexts = {
  help: {
    title: "Pomoć",
    summary:
      "Trudering Open World je igra s otvorenim svijetom u pregledniku, smještena u " +
      "minhenskim četvrtima Trudering i Waldtrudering. Zgrade, drveće, teren i ulice " +
      "napravljeni su iz otvorenih podataka bavarske geodetske uprave i OpenStreetMapa.",
    buttons: {
      about: "O igri",
      map: "Karta",
      vehicles: "Vozila",
      options: "Opcije",
      news: "Novosti",
      sources: "Izvori i licence",
    },
    keys: "Tipke",
    keyHeads: ["Tipka", "Hodanje", "Vožnja", "Letenje"],
    or: "ili",
    touch: "Dodir",
    touchHeads: ["Dodir", "Što radi"],
    settings: "Postavke",
    settingHeads: ["Postavka", "Što radi"],
    decals:
      "Izbornik vozila ({vehicles}) i lakirnica ({paint}, kod autoservisa) stavljaju na vozilo i naljepnicu: " +
      "trkaće pruge, srca ili broj. Svako vozilo zadržava svoju.",
    rows: {
      move: {
        keys: "{keys}",
        walk: "hodaj naprijed i natrag",
        car: "dodaj gas, koči i vozi unatrag",
        fly: "leti naprijed i natrag",
      },
      call: {
        keys: "{keys} (kratko)",
        walk: "pozovi auto: dolazi do tebe; drži {back} za hod unatrag",
      },
      turn: {
        keys: "{keys}",
        walk: "korak lijevo i desno",
        car: "skreći",
        fly: "okreni se lijevo i desno",
      },
      run: {
        keys: "{keys}",
        walk: "trči; na pogo štapu: skači brže",
        car: "turbo (drži): pet puta jače ubrzanje, do 5 s",
        fly: "leti brže",
      },
      look: {
        keys: "Povlačenje mišem, kotačić",
        walk: "gledaj oko sebe, zumiraj",
        car: "gledaj oko sebe (povuci); u vožnji se pogled vraća nakon 2 s",
        fly: "gledaj oko sebe, zumiraj",
      },
      back: { keys: "{keys} (drži)", car: "gledaj ravno unatrag" },
      jump: {
        keys: "{keys}",
        walk: "na pogo štapu: drži za velik skok",
        car: "ručna kočnica",
        fly: "gore (drži)",
      },
      repair: {
        keys: "{keys} (drži)",
        walk: "popravi auto, najviše 4 m od tebe",
        car: "popravi auto: od 0 do 100\u00a0% za 3 s",
      },
      honk: {
        keys: "{keys}",
        walk: "zatrubi, na pogo štapu",
        car: "zatrubi; na biciklu: zazvoni",
        fly: "zatrubi",
      },
      fire: { keys: "{keys}", car: "u tenku: ispali kuglu boje", fly: "baci balon" },
      load: { keys: "{keys}", fly: "voda ili boja u balonima" },
      enter: {
        keys: "{keys}",
        walk: "uđi u auto (najviše 4 m od njega, i s pogo štapa); uzmi auto koji stoji; za posudbu bicikla samo mu priđi",
        car: "izađi",
      },
      vehicles: { keys: "{keys}", ...everywhere(vehicles) },
      pogo: { keys: "{keys}", walk: "stani na pogo štap ili siđi s njega" },
      picnic: {
        keys: "{keys}",
        walk: "pripremi ili pospremi piknik (prije toga silaziš s pogo štapa)",
      },
      errand: {
        keys: "{keys}",
        walk: `prihvati ponuđeni zadatak; ${errand}; pred kućnim vratima: uđi ili izađi; tamo je {use} samo za vrata, pa se za zadatak odmakni; na sportskom terenu: baci vranama kikiriki, osim ako je zadatak ponuđen ili gotov; za prekid zadatka koji traje prvo izađi s terena`,
        car: `prihvati ponuđeni zadatak; ${errand}; na startu utrke: kreni, a u utrci: prekini je, prije svakog zadatka`,
        fly: errand,
      },
      paint: { keys: "{keys}", car: "oboji auto kod autoservisa", fly: "dolje (drži)" },
      plane: {
        keys: "{keys}",
        walk: "poleti avionom igračkom",
        car: "poleti avionom igračkom",
        fly: "izađi iz aviona: na tlu pokraj njega, iz zraka s padobranom",
      },
      sound: { keys: "{keys}", ...everywhere("isključi i uključi zvuk") },
      map: {
        keys: "{keys}",
        ...everywhere("pokaži ili sakrij veliku kartu s putom; klik na nju postavlja tvoj cilj"),
      },
      help: { keys: "{keys} ili Esc", ...everywhere("pokaži ili sakrij ovu pomoć") },
      about: {
        keys: "{keys}",
        ...everywhere("pokaži ili sakrij „O igri”: autor igre, poveznica na projekt i biblioteke"),
      },
      options: { keys: "{keys}", ...everywhere(`pokaži ili sakrij opcije: ${options}`) },
      news: {
        keys: "{keys}",
        ...everywhere("pokaži ili sakrij novosti: svaka verzija s datumom i vremenom"),
      },
      minimap: { keys: "{keys}", ...everywhere("pokaži ili sakrij kartu ulica oko tebe") },
    },
    gestures: {
      stick: {
        gesture: "Palica lijevo",
        effect: "hodaj, skreći ili leti; gurni je daleko za trčanje ili brži let",
      },
      drag: { gesture: "Povlačenje desno", effect: "gledaj oko sebe" },
      pinch: { gesture: "Dva prsta", effect: "zumiraj" },
      walk: {
        gesture: "Gumbi pješice",
        effect:
          "Auto (uđi), Uzmi (kraj auta koji stoji), Zovi auto (kad je auto dalje od 8 m), Leti, Piknik, Pogo",
      },
      pogo: {
        gesture: "Gumbi na pogo štapu",
        effect: "Skoči (drži za velik skok), Truba, Hodaj (siđi)",
      },
      car: {
        gesture: "Gumbi u autu",
        effect:
          "Gas, Kočnica, Turbo (drži), Ručna, Izađi, Truba (na biciklu: Zvonce), Popravi (drži), Boja (kod autoservisa), Pucaj (u tenku)",
      },
      fly: {
        gesture: "Gumbi u letu",
        effect:
          "▲ i ▼ dižu i spuštaju avion, Baci izbacuje balon, Voda ili Boja mijenja punjenje, Truba trubi, Hodaj napušta avion",
      },
      errand: {
        gesture: "Gumb Zadatak",
        effect:
          "prihvati ponuđeni zadatak; Stop, dodirnut dvaput u roku od 3 s, prekida onaj koji traje; na startu utrke zove se Utrka",
      },
      door: {
        gesture: "Gumb Vrata",
        effect: "pred kućnim vratima: uđi ili izađi; stoji na mjestu gumba Piknik",
      },
      feed: {
        gesture: "Gumb Nahrani",
        effect: "na sportskom terenu: baci vranama kikiriki; stoji na mjestu gumba Pogo",
      },
      minimap: { gesture: "Gumb Karta", effect: "pokaži ili sakrij kartu ulica oko tebe" },
      map: {
        gesture: "Dodir na karti",
        effect:
          "otvori veliku kartu s putom; pomiči je i zumiraj prstima, a dodir nekog mjesta postavlja tvoj cilj",
      },
      settings: {
        gesture: "Gumb ⚙",
        effect: `osjetljivost pogleda, vidljivost gumba, zvuk i vibracija; Vozila otvara izbor vozila i njegove boje; Opcije igre otvara opcije: ${options}`,
      },
      help: {
        gesture: "Gumb ?",
        effect:
          "pokaži ili sakrij ovu pomoć; njezin gumb O igri pokazuje autora igre, Karta otvara veliku kartu, Vozila izbor vozila, Opcije otvara opcije, a Novosti popis verzija",
      },
    },
    quality: {
      low: "jednolično nebo i jednostavnije svjetlo za spore uređaje; preglednik to pamti",
      high: "nebeski svod, svjetlo neba i detalji na tlu; preglednik to pamti; ako ništa ne odabereš, računala dobivaju „high”, a mobiteli „low”",
    },
    next: {
      repair: "popravi auto: od 0 do 100\u00a0% za 3 s",
      chute: "upravljaj padobranom",
    },
  },
  about: {
    title: "O igri",
    who: "Tko je napravio igru",
    maker: "Autor: ",
    mail: "E-pošta: ",
    project: "Projekt: ",
    version: "Verzija: ",
    licence: "Licenca: ",
    corrections: "Neka riječ zvuči pogrešno? Javi nam na stranici projekta.",
    libraries: "Biblioteke",
    tools: "Alati",
  },
  news: {
    title: "Novosti",
    unreleased: "još nije objavljeno",
    older: "Starije verzije opisane su samo na engleskom.",
    time: ({ day, month, year, clock, zone }) => `${day}. ${month} ${year}., ${clock} ${zone}`,
  },
  sources: { title: "Izvori i licence" },
  options: {
    title: "Opcije",
    carDamage: {
      label: "Šteta na autu",
      note: "Isključeno: sudari više ne štete tvom autu. Postojeća šteta ostaje dok ga ne popraviš.",
    },
    policeChases: {
      label: "Policijske potjere",
      note: ({ hits, seconds }) =>
        `Potjera počinje nakon ${num(hits)} sudara s autima, znakovima, uličnim svjetiljkama ili semaforima u roku od ${num(seconds)} s. Isključeno: nijedna ne počinje, a ona koja traje završava.`,
    },
    arrestScene: {
      label: "Scena uhićenja",
      note: ({ seconds }) =>
        `Kad te uhvate, policajci izlaze i mlate te kao u crtiću. Isključeno: samo te drže ${num(seconds)} s.`,
    },
    mapTurns: {
      label: "Karta se okreće sa mnom",
      note: "Na maloj karti tvoj je smjer gore. Isključeno: sjever ostaje gore.",
    },
    speedometer: {
      label: "Brzinomjer",
      note: "Brojčanik dok voziš ili letiš. Isključeno: brzina stoji u tekstu na vrhu.",
    },
    smoothPicture: {
      label: "Glatka slika",
      note: "Na sporoj grafičkoj kartici slika je manje oštra dok se krećeš. Dok stojiš, uvijek je oštra. Isključeno: oštra je cijelo vrijeme.",
    },
    textSize: "Veličina teksta",
    size: {
      tooLarge: ({ choice, shown }) =>
        `${num(choice)}\u00a0% ne stane u ovaj prozor. Prikazuje se ${num(shown)}\u00a0%, najviše što ovdje stane.`,
      automatic: ({ shown }) => `Automatski je odabrano ${num(shown)}\u00a0% za ovaj prozor.`,
      automaticLimited: ({ shown, largest }) =>
        `Automatski je odabrano ${num(shown)}\u00a0% za ovaj prozor. Ovdje stane najviše ${num(largest)}\u00a0%.`,
      chosen: ({ shown }) => `Tekst se prikazuje na ${num(shown)}\u00a0%.`,
      chosenLimited: ({ shown, largest }) =>
        `Tekst se prikazuje na ${num(shown)}\u00a0%. Ovdje stane najviše ${num(largest)}\u00a0%.`,
    },
    fpsBox: "Pokaži tehničke podatke",
    details: ({ version }) =>
      `Slike u sekundi gore desno, s grafom zadnjih 10 s, i naslov igre. Uzak ili nizak prozor pokazuje broj slika sitnim slovima. Nizak prozor i zaslon na dodir izostavljaju naslov. Ovo je verzija ${version}.`,
    choices: {
      auto: "Automatski",
      off: "Isključeno",
      small: "Malo",
      large: "Veliko",
      day: "Dan",
      night: "Noć",
    },
    percent: ({ percent }) => `${num(percent)}\u00a0%`,
    time: "Doba dana",
    timeFailed: "Noć se nije učitala, pa ostaje dan. Provjeri vezu i odaberi je ponovno.",
    language: "Jezik",
    languageFailed: "Jezik se nije učitao. Provjeri vezu i odaberi ga ponovno.",
  },
  paint: {
    title: "Oboji auto",
    colour: "Boja",
    colours: {
      red: "Crvena",
      yellow: "Žuta",
      orange: "Narančasta",
      green: "Zelena",
      turquoise: "Tirkizna",
      blue: "Plava",
      violet: "Ljubičasta",
      white: "Bijela",
      silver: "Srebrna",
      black: "Crna",
    },
    decal: "Naljepnica",
    decals: { none: "Bez", stripes: "Pruge", hearts: "Srca", number: "Broj 7" },
  },
  vehicles: {
    title: "Vozila",
    legend: "Vozilo",
    names: {
      hatchback: "Crveni auto",
      buggy: "Buggy",
      tank: "Tenk",
      bus: "Školski autobus",
      bicycle: "Dječji bicikl",
    },
    drives: {
      hatchback: "Brz na cesti, na travi upola slabije drži.",
      buggy: "Sporiji na cesti, ali brz na travi, uz strme padine i preko rubnika.",
      tank: "Spor i težak; okreće se na mjestu i gazi sve osim kuća.",
      bus: "Dug i spor, s 12 sjedala; u zavojima skreći široko.",
      bicycle: "Malen i tih, sa zvoncem; prolazi kroz živice, ali ne i kroz ograde.",
    },
    problems: {
      wreck: "Pričekaj da olupina izgori pa odaberi ponovno.",
      moving: "Prvo stani pa odaberi ponovno.",
      police: "Ne sada: policija te drži. Odaberi ponovno kad ode.",
      impounded: "Tvoj auto je zaplijenjen. Odaberi ponovno malo kasnije.",
    },
    noRoom: {
      hatchback: "Ovdje nema mjesta za crveni auto. Nađi slobodno mjesto i odaberi ponovno.",
      buggy: "Ovdje nema mjesta za buggy. Nađi slobodno mjesto i odaberi ponovno.",
      tank: "Ovdje nema mjesta za tenk. Nađi slobodno mjesto i odaberi ponovno.",
      bus: "Ovdje nema mjesta za školski autobus. Nađi slobodno mjesto i odaberi ponovno.",
      bicycle: "Ovdje nema mjesta za dječji bicikl. Nađi slobodno mjesto i odaberi ponovno.",
    },
    loading: {
      buggy: "Buggy stiže …",
      tank: "Tenk stiže …",
      bus: "Školski autobus stiže …",
      bicycle: "Bicikl stiže …",
    },
    notLoaded: {
      buggy: "Buggy se nije učitao. Provjeri vezu i odaberi ponovno.",
      tank: "Tenk se nije učitao. Provjeri vezu i odaberi ponovno.",
      bus: "Školski autobus nije se učitao. Provjeri vezu i odaberi ponovno.",
      bicycle: "Bicikl se nije učitao. Provjeri vezu i odaberi ponovno.",
    },
  },
  police: {
    title: "Policijska potjera",
    heads: ["Policijska potjera", "Pravilo"],
    note: "Pritisni O i isključi Policijske potjere pa ih više nema. Bez opcije Scena uhićenja policija te samo drži.",
    start: {
      when: "Početak potjere",
      rule: ({ hits, seconds }) =>
        `${plural(hits, { one: "# udarac", few: "# udarca", other: "# udaraca" })} u aute, znakove, ulične svjetiljke ili semafore u roku od ${num(seconds)} s, ili kazna za brzinu`,
    },
    cars: {
      when: "Policijski auti",
      rule: ({ first, later, more, most }) =>
        `${num(first)} odmah, ostali nakon ${list(later.map((after) => num(after)))} s; još ${num(more)} za svaki policijski auto u koji se zabiješ, najviše ${num(most)}`,
    },
    caught: {
      when: "Uhićenje",
      rule: ({ metres, kmh, seconds }) =>
        `policija je najviše ${num(metres)} m od tebe dok se ${num(seconds)} s krećeš sporije od ${num(kmh)} km/h, ili ako izađeš blizu nje`,
    },
    tank: {
      when: "U tenku",
      rule: "ako stojiš, policajac dotrči do tebe i izvuče te iz tenka",
    },
    airplane: {
      when: "U avionu",
      rule: "policija te prati, ali te ne može uhvatiti; bježiš joj kao na tlu",
    },
    held: {
      when: "Kad te uhvate",
      rule: ({ most, hold }) =>
        `policajci izlaze i mlate te kao u crtiću, najviše ${num(most)} s; bez scene uhićenja drže te ${num(hold)} s`,
    },
    escape: {
      when: "Kako pobjeći",
      rule: ({ metres, seconds, minutes }) =>
        `${num(seconds)} s na više od ${num(metres)} m od svih, ili nakon ${plural(minutes, { one: "# minute", few: "# minute", other: "# minuta" })} od početka ili od tvog zadnjeg udarca u policijski auto`,
    },
  },
  twoPlayers: {
    legend: "Za dvoje",
    open: "Gradska utrka za dvoje",
    note: "Crveni i Plavi voze za jednom tipkovnicom u podijeljenoj slici. Stranica se za to ponovno učita.",
  },
  keys: {
    title: "Vlastite tipke",
    legend: "Tipke",
    open: "Promijeni tipke",
    failed: "Stranica s tipkama nije se učitala. Provjeri vezu i otvori je ponovno.",
    how: "Odaberi radnju, pa pritisni njezinu novu tipku. Esc zadržava staru, a Delete vraća standardnu.",
    set: "Tipke za",
    sets: { alone: "Jedan igrač", red: "Crveni", blue: "Plavi" },
    race: "Za utrku udvoje na jednoj tipkovnici. Svaka tipka pripada jednoj radnji jednog igrača.",
    press: "pritisni tipku",
    none: "bez tipke",
    waiting: ({ action }) => `Pritisni novu tipku za „${action}”. Esc zadržava staru.`,
    done: ({ action, keys }) => `${action}: ${keys}.`,
    browser: "Tu tipku treba preglednik ili sustav. Odaberi drugu.",
    fixed: ({ key, action }) => `${key} je uvijek za „${action}”. Odaberi drugu tipku.`,
    taken: ({ key, actions }) => `${key} je zauzeta: ${actions}. Zamijeniti tipke?`,
    blocked: ({ key, actions, others }) =>
      `${key} je zauzeta: ${actions}. Zamjena nije moguća jer je stara tipka i za: ${others}. Odaberi drugu tipku.`,
    swap: "Zamijeni tipke",
    leave: "Ostavi tako",
    notKept: "Preglednik ne čuva tvoje tipke. Vrijede dok ne zatvoriš stranicu.",
    reset: ({ action }) => `Standardna tipka za „${action}”`,
    resetSet: "Standardne tipke ovdje",
    resetAll: "Sve standardne tipke",
    standard: "Standardne tipke su vraćene.",
    always: "Ove se tipke nikad ne mijenjaju",
    arrows: {
      ...{ up: "strelica gore", down: "strelica dolje" },
      ...{ left: "strelica lijevo", right: "strelica desno" },
    },
    actions: {
      ...{ forward: "Naprijed", back: "Natrag", left: "Lijevo", right: "Desno" },
      call: "Pozovi auto (kratko)",
      run: "Trčanje",
      boost: "Turbo",
      faster: "Brži let",
      lookBack: "Pogled unatrag",
      jump: "Velik skok na pogo štapu",
      handbrake: "Ručna kočnica",
      climb: "Let gore",
      repair: "Popravi auto",
      honk: "Truba",
      fire: "Pucanj u tenku",
      drop: "Baci balon",
      load: "Voda ili boja u balonima",
      enter: "Ulazak i izlazak",
      pogo: "Pogo štap",
      picnic: "Piknik",
      use: "Zadaci, vrata i utrke",
      paint: "Oboji auto",
      sink: "Let dolje",
      fly: "Polijetanje i slijetanje",
      giveUp: "Odustani",
      vehicles: "Vozila",
      sound: "Zvuk",
      map: "Velika karta",
      help: "Pomoć",
      about: "O igri",
      options: "Opcije",
      news: "Novosti",
      minimap: "Mala karta",
      close: "Zatvori",
      pause: "Pauza",
    },
  },
  quiz: {
    title: "Policija ima pitanje",
    lines: [
      "Danas nema kazne. Samo matematika!",
      "Riješi ovo i nikad te nisam vidio.",
      "Kalkulator ostaje u pretincu!",
      "Udahni, izdahni, pomnoži.",
      "Kolega se kladi u perec da ovo znaš.",
      "Smiješ računati na prste. I na nožne.",
      "Voziš kao raketa. Računaš li isto tako?",
      "Moja baka ovo zna i u snu.",
    ],
    how: ({ a, b }) => `Koliko je ${num(a)} × ${num(b)}?`,
    answer: "Odgovori",
    erase: "Izbriši zadnju znamenku",
    again: "Upiši broj, molim.",
    right: "Točno! Bravo. Vozi oprezno!",
    wrong: ({ a, b, result, seconds }) =>
      `Nije točno: ${num(a)} × ${num(b)} = ${num(result)}. Opet si na početku, pješice, a auto ti je zaplijenjen na ${num(seconds)} s.`,
  },
};
