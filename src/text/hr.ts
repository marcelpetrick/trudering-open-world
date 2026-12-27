// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: Croatian, in everyday words, with "ti" and without past forms that show a gender. The keys
 * and the pattern are those of en.ts; the texts of the dialogs are in hrMenus.ts and load together
 * with this file, when Croatian is chosen. The names of places are German and keep their form, so a
 * Croatian word such as "pekarnica" stands before them and takes the ending.
 */
import { hrMenus } from "./hrMenus";
import type { Spoken, Texts } from "./language";
import { words } from "./words";

const croatian = words("hr");
const { num, plural } = croatian;
const pointsOf = (points: number) =>
  plural(points, { one: "# bod", few: "# boda", other: "# bodova" });

const start: Texts = {
  page: {
    title: "Trudering Open World – rana verzija",
    help: "pomoć",
    sources: "Izvori",
  },
  close: "Zatvori",
  loading: {
    world: "Učitava se svijet…",
    houses: "Grade se kuće i drveće…",
    streets: "Dolaze ulice, ljudi i auti…",
    picture: "Priprema se prva slika…",
  },
  guard: {
    again: "Učitaj ponovno",
    lost: "Grafička kartica oduzela je sliku. Igra čeka na nju.",
    notBack: "Grafička kartica ne vraća sliku. Učitaj igru ponovno.",
    stopped: "Igra je stala zbog pogreške. Učitaj je ponovno.",
    slowStart:
      "Igra se još učitava. Ako se ništa ne događa, provjeri vezu i učitaj stranicu ponovno.",
    newRelease: "Postoji nova verzija igre. Učitaj stranicu ponovno.",
    menu: "Izbornik se nije učitao. Provjeri vezu i pokušaj opet ili učitaj stranicu ponovno.",
    needed: {
      list: "Igra se ne može pokrenuti. Popis datoteka svijeta nije se učitao. Provjeri vezu pa učitaj ponovno.",
      ground:
        "Igra se ne može pokrenuti. Oblik tla nije se učitao. Provjeri vezu pa učitaj ponovno.",
      walls:
        "Igra se ne može pokrenuti. Zidovi kuća nisu se učitali. Provjeri vezu pa učitaj ponovno.",
      houses: "Igra se ne može pokrenuti. Kuće se nisu učitale. Provjeri vezu pa učitaj ponovno.",
    },
    noPicture:
      "Igra se ne može pokrenuti. Ovaj preglednik ne daje 3D sliku (WebGL 2). Uključi hardversko ubrzanje ili uzmi drugi preglednik pa učitaj ponovno.",
    failed: "Igra se ne može pokrenuti zbog pogreške. Učitaj ponovno.",
  },
  mode: {
    walk: "Pješice",
    fly: "Let",
    pogo: "Pogo štap",
    inside: "Unutra",
    hatchback: "Auto",
    buggy: "Buggy",
    tank: "Tenk",
    speed: ({ kmh }) => `${num(kmh)} km/h`,
    repairing: "Popravak",
  },
  line: {
    walk: { key: "WASD", words: "hodaj" },
    drive: { key: "W/S", words: "vozi" },
    flight: { key: "WASD", words: "leti" },
    steer: { key: "A/D", words: "skreći" },
    run: { key: "Shift", words: "trči" },
    faster: { key: "Shift", words: "brže" },
    look: { key: "", words: "povuci mišem: pogled" },
    handbrake: { key: "Razmaknica", words: "ručna kočnica" },
    climb: { key: "Razmaknica", words: "gore" },
    sink: { key: "C", words: "dolje" },
    repair: { key: "R", words: "popravi" },
    enter: { key: "F", words: "auto" },
    leave: { key: "F", words: "izađi" },
    vehicles: { key: "G", words: "vozila" },
    pogo: { key: "J", words: "pogo štap" },
    picnic: { key: "P", words: "piknik" },
    fly: { key: "V", words: "leti" },
    land: { key: "V", words: "sleti" },
    sound: { key: "U", words: "zvuk" },
    map: { key: "M", words: "karta" },
    help: { key: "H", words: "pomoć" },
    hop: { key: "WASD", words: "skreći" },
    bounce: { key: "Shift", words: "brzo" },
    jump: { key: "", words: "drži razmaknicu: velik skok" },
    getOff: { key: "J", words: "siđi" },
    goOut: { key: "E", words: "na vratima: izađi" },
    boost: { key: "Shift", words: "turbo" },
    honk: { key: "B", words: "truba" },
    fire: { key: "T", words: "pucaj" },
    drop: { key: "T", words: "baci" },
    load: { key: "X", words: "napuni" },
  },
  health: {
    name: "Stanje auta",
    now: ({ percent }) => `Stanje ${num(percent)}\u00a0%`,
  },
  sound: {
    muted: ({ key }) => `Bez zvuka (${key})`,
    on: ({ key }) => `Zvuk uključen (${key})`,
  },
  fps: {
    name: "Slika u sekundi",
    unit: "fps",
    smooth: "glatko",
    fair: "srednje",
    slow: "sporo",
  },
  dial: {
    unit: "km/h",
    airspeed: "brzina leta",
    total: ({ km }) => `${num(km, 1)} km`,
    trip: ({ km }) => `vožnja ${num(km, 1)}`,
  },
  jump: {
    longest: ({ length, seconds }) => `Najduži skok: ${num(length, 1)} m za ${num(seconds, 1)} s`,
    next: ({ length, seconds, best, bestSeconds }) =>
      `Skok: ${num(length, 1)} m za ${num(seconds, 1)} s · najduži: ${num(best, 1)} m za ${num(bestSeconds, 1)} s`,
  },
  police: {
    stop: "Policija: Molimo, zaustavite se!",
    caught: "Policija: Kraj vožnje!",
    more: "Stiže pojačanje.",
    tank: "Policija te izvlači iz tenka.",
  },
  ticket: {
    speed: ({ speed, limit }) => `Kazna: ${num(speed)} km/h, dopušteno ${num(limit)}`,
  },
  call: {
    police: "Tvoj auto ne može doći dok te policija drži.",
    indoors: "Tvoj auto ne može u zgradu. Prvo izađi van.",
    air: "Prvo se spusti, a onda pozovi auto.",
    towing: "Tvoj auto ne može doći dok nešto vuče.",
    wreck: "Tvoj auto je olupina. Novi čeka na startu.",
    coming: "Tvoj auto je na putu.",
    near: "Tvoj auto je tu.",
    asNear: "Tvoj auto čeka što je bliže moguće.",
    nowhere: "Ovdje nema mjesta za tvoj auto.",
  },
  door: {
    in: { keys: "Pritisni E za ulaz", touch: "Dodirni Vrata za ulaz" },
    out: { keys: "Pritisni E za izlaz", touch: "Dodirni Vrata za izlaz" },
    inFirst: "Pritisni E za ulaz · za zadatak se odmakni od vrata",
    outFirst: "Pritisni E za izlaz · za zadatak se odmakni od vrata",
    feed: {
      keys: "Pritisni E i nahrani vrane",
      touch: "Dodirni Nahrani: hrana za vrane",
    },
    stuck: "Vrata su zapela. Pokušaj opet",
    notInside: "Ne u kući: prvo izađi",
  },
  boost: { name: "Turbo", active: "Turbo!", empty: "Prazno", charge: "Punjenje turba" },
  reload: { name: "Punjenje", busy: "Puni se …", ready: "Spremno" },
  honk: "Truba",
  bell: "Zvonce",
  fire: "Pucaj",
  drop: "Baci",
  load: {
    water: "Voda",
    paint: "Boja",
    nowWater: "Baloni s vodom",
    nowPaint: "Baloni s bojom",
    missing: "Baloni se nisu učitali. Pokušaj opet.",
  },
  chute: "A/D skreći · W/S brže, sporije",
  bus: {
    stop: "Zaustavi se do kraja da putnici uđu.",
    riders: ({ riders }) =>
      plural(riders, { one: "# putnik", few: "# putnika", other: "# putnika" }),
  },
  map: {
    title: "Karta",
    north: "N",
    around: "Karta ulica oko tebe, sjever je gore",
    aroundTurned: "Karta ulica oko tebe, tvoj smjer je gore",
    zoomOut: "Smanji",
    zoomIn: "Povećaj",
    centre: "Na mene",
    canvas:
      "Karta, sjever je gore. Strelice je pomiču, plus i minus mijenjaju veličinu, Home te stavlja u sredinu, Enter postavlja cilj u sredinu ili ga miče.",
    credit:
      "Podaci karte: © OpenStreetMap contributors (ODbL), Bayerische Vermessungsverwaltung (CC BY 4.0)",
    marks: {
      you: "ti",
      vehicle: "tvoje vozilo",
      police: "policija",
      errand: "zadatak",
      own: "tvoj cilj",
      stop: "autobusna stanica",
      bakery: "pekarnica",
      supermarket: "supermarket",
      pharmacy: "ljekarna",
      car_repair: "autoservis",
      school: "škola",
    },
    choose: "Klikni ili dodirni kartu i postavi cilj.",
    yourGoal: "Tvoj cilj",
    searching: ({ goal }) => `${goal}: traži se put …`,
    way: ({ goal, length }) => `${goal}: ${length}`,
    nextNow: ({ street }) => `sada: ${street}`,
    nextIn: ({ street, length }) => `za ${length}: ${street}`,
    ownWaits: "tvoj vlastiti cilj čeka",
    goalSet: "Cilj je postavljen. Odaberi ga opet da ga makneš.",
    goalAway: "Cilj je maknut.",
    errandFirst: "Cilj je sada sljedeća stanica zadatka. Prvo završi ili prekini zadatak.",
  },
  mission: {
    names: { bread: "Kruh", groceries: "Namirnice", medicine: "Lijek", school: "Kutija za užinu" },
    tasks: {
      bread: ({ place }) => `Kupi kruh u pekarnici ${place} i donesi ga kući.`,
      groceries: ({ place }) => `Kupi namirnice u trgovini ${place} i donesi ih kući.`,
      medicine: ({ place }) => `Uzmi lijek u ljekarni ${place} i donesi ga kući.`,
      school: ({ place }) => `Odnesi zaboravljenu kutiju za užinu u školu ${place}.`,
    },
    home: "Kuća",
    points: ({ points }) => pointsOf(points),
    accept: { keys: "Pritisni E i prihvati", touch: "Dodirni Zadatak i prihvati" },
    stop: {
      keys: "Pritisni E opet i prekini zadatak",
      touch: "Dodirni Stop opet i prekini zadatak",
    },
    paint: {
      keys: "Pritisni C i oboji auto",
      touch: "Dodirni Boja i oboji auto",
    },
    news: {
      offer: {
        keys: ({ task }) => `Novi zadatak: ${task} Pritisni E i prihvati.`,
        touch: ({ task }) => `Novi zadatak: ${task} Dodirni Zadatak i prihvati.`,
        door: ({ task }) => `Novi zadatak: ${task} Odmakni se od vrata, pritisni E i prihvati.`,
      },
      start: ({ next }) => `Zadatak je počeo. Sljedeće: ${next}.`,
      reached: ({ place, next }) => `Cilj ${place} je dosegnut. Sljedeće: ${next}.`,
      confirm: {
        keys: "Pritisni E opet u roku od 3 sekunde i prekini zadatak.",
        touch: "Dodirni Stop opet u roku od 3 sekunde i prekini zadatak.",
        door: "Odmakni se od vrata, pritisni E opet u roku od 3 sekunde i prekini zadatak.",
      },
      stopped: "Zadatak je prekinut.",
      done: ({ time, points }) => `Zadatak je gotov za ${time}: ${pointsOf(points)}.`,
      workshop: {
        keys: ({ place }) => `${place} može obojiti tvoj auto. Pritisni C i odaberi boju.`,
        touch: ({ place }) => `${place} može obojiti tvoj auto. Dodirni Boja i odaberi boju.`,
      },
    },
    result: {
      name: "Rezultat zadatka",
      title: "Zadatak je gotov",
      points: "Bodovi",
      time: "Vrijeme",
      target: "Ciljno vrijeme",
      best: "Najbolji rezultati",
    },
  },
  touch: {
    fly: { name: "Leti", label: "Poleti avionom igračkom" },
    land: { name: "Hodaj", label: "Sleti avionom igračkom" },
    picnic: { name: "Piknik", label: "Piknik" },
    pogo: { name: "Pogo", label: "Pogo štap" },
    getOff: { name: "Hodaj", label: "Siđi s pogo štapa" },
    jump: { name: "Skoči", label: "Drži za velik skok" },
    ascend: { name: "▲", label: "Leti gore" },
    descend: { name: "▼", label: "Leti dolje" },
    enterCar: { name: "Auto", label: "Uđi u auto" },
    exitCar: { name: "Izađi", label: "Izađi iz auta" },
    accelerate: { name: "Gas", label: "Papučica gasa" },
    brake: { name: "Koč\u00adnica", label: "Papučica kočnice" },
    handbrake: { name: "Ručna", label: "Ručna kočnica" },
    repair: { name: "Po\u00adpravi", label: "Drži i popravi auto" },
    accept: { name: "Zadatak", label: "Prihvati zadatak" },
    stop: { name: "Stop", label: "Prekini zadatak" },
    door: { name: "Vrata", label: "Prođi kroz vrata" },
    feed: { name: "Nahrani", label: "Nahrani vrane" },
    paint: { name: "Boja", label: "Oboji auto" },
    callCar: { name: "Zovi auto", label: "Pozovi svoj auto" },
    fullscreen: "Cijeli zaslon",
    help: "Pomoć",
    settings: "Postavke dodira",
    sensitivity: "Osjetljivost pogleda",
    opacity: "Vidljivost gumba",
    sound: "Zvuk",
    vibration: "Vibracija",
    vehicles: "Vozila",
    options: "Opcije igre",
    install: "Za cijeli zaslon dodaj igru na početni zaslon iz izbornika preglednika.",
    groups: {
      walk: "Gumbi za hodanje",
      pogo: "Gumbi za pogo štap",
      inside: "Gumbi u kući",
      fly: "Gumbi za letenje",
      car: "Gumbi za vožnju",
    },
    rotate: "Okreni mobitel za širi pogled",
  },
};

export const spoken: Spoken = { language: "hr", start, menus: hrMenus, numbers: croatian };
