// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: German, in everyday words and with "du". The keys and the pattern are those of en.ts; the
 * texts of the dialogs are in deMenus.ts and load together with this file, when German is chosen.
 */
import { deMenus } from "./deMenus";
import type { Spoken, Texts } from "./language";
import { words } from "./words";

const german = words("de");
const { num, plural } = german;
const pointsOf = (points: number) => plural(points, { one: "# Punkt", other: "# Punkte" });

const start: Texts = {
  page: {
    title: "Trudering Open World – frühe Vorschau",
    help: "Hilfe",
    sources: "Quellen",
  },
  close: "Schließen",
  loading: {
    world: "Die Welt wird geladen …",
    houses: "Häuser und Bäume werden gebaut …",
    streets: "Straßen, Leute und Autos kommen dazu …",
    picture: "Das erste Bild wird vorbereitet …",
  },
  guard: {
    again: "Neu laden",
    lost: "Die Grafikkarte hat das Bild weggenommen. Das Spiel wartet darauf.",
    notBack: "Die Grafikkarte gibt das Bild nicht zurück. Lade das Spiel neu.",
    stopped: "Das Spiel ist wegen eines Fehlers stehen geblieben. Lade es neu.",
    slowStart:
      "Das Spiel lädt noch. Wenn nichts passiert, prüfe die Verbindung und lade die Seite neu.",
    newRelease: "Es gibt eine neue Version des Spiels. Lade die Seite neu.",
    menu: "Das Menü wurde nicht geladen. Prüfe die Verbindung und versuch es noch einmal, oder lade die Seite neu.",
    needed: {
      list: "Das Spiel kann nicht starten. Die Liste der Weltdateien wurde nicht geladen. Prüfe die Verbindung und lade dann neu.",
      ground:
        "Das Spiel kann nicht starten. Die Form des Bodens wurde nicht geladen. Prüfe die Verbindung und lade dann neu.",
      walls:
        "Das Spiel kann nicht starten. Die Wände der Häuser wurden nicht geladen. Prüfe die Verbindung und lade dann neu.",
      houses:
        "Das Spiel kann nicht starten. Die Häuser wurden nicht geladen. Prüfe die Verbindung und lade dann neu.",
    },
    noPicture:
      "Das Spiel kann nicht starten. Dieser Browser zeigt kein 3D-Bild (WebGL 2). Schalte die Hardwarebeschleunigung ein oder nimm einen anderen Browser und lade dann neu.",
    failed: "Das Spiel kann wegen eines Fehlers nicht starten. Lade es neu.",
  },
  mode: {
    walk: "Zu Fuß",
    fly: "Im Flug",
    pogo: "Pogostab",
    inside: "Drinnen",
    hatchback: "Auto",
    buggy: "Buggy",
    tank: "Panzer",
    speed: ({ kmh }) => `${num(kmh)} km/h`,
    repairing: "Reparatur",
  },
  line: {
    walk: { key: "WASD", words: "gehen" },
    drive: { key: "W/S", words: "fahren" },
    flight: { key: "WASD", words: "fliegen" },
    steer: { key: "A/D", words: "lenken" },
    run: { key: "Shift", words: "rennen" },
    faster: { key: "Shift", words: "schneller" },
    look: { key: "", words: "Maus ziehen: umsehen" },
    handbrake: { key: "Leertaste", words: "Handbremse" },
    climb: { key: "Leertaste", words: "hoch" },
    sink: { key: "C", words: "runter" },
    repair: { key: "R", words: "reparieren" },
    enter: { key: "F", words: "Auto" },
    leave: { key: "F", words: "aussteigen" },
    vehicles: { key: "G", words: "Fahrzeuge" },
    pogo: { key: "J", words: "Pogostab" },
    picnic: { key: "P", words: "Picknick" },
    fly: { key: "V", words: "fliegen" },
    land: { key: "V", words: "landen" },
    sound: { key: "U", words: "Ton" },
    map: { key: "M", words: "Karte" },
    help: { key: "H", words: "Hilfe" },
    hop: { key: "WASD", words: "lenken" },
    bounce: { key: "Shift", words: "schnell" },
    jump: { key: "", words: "Leertaste halten: großer Sprung" },
    getOff: { key: "J", words: "absteigen" },
    goOut: { key: "E", words: "an der Tür: hinausgehen" },
    boost: { key: "Shift", words: "Turbo" },
    honk: { key: "B", words: "Hupe" },
    fire: { key: "T", words: "Schuss" },
    drop: { key: "T", words: "Abwurf" },
    load: { key: "X", words: "Laden" },
  },
  health: {
    name: "Zustand des Autos",
    now: ({ percent }) => `Zustand ${num(percent)}\u00a0%`,
  },
  sound: {
    muted: ({ key }) => `Stumm (${key})`,
    on: ({ key }) => `Ton an (${key})`,
  },
  fps: {
    name: "Bilder pro Sekunde",
    unit: "fps",
    smooth: "flüssig",
    fair: "mittel",
    slow: "langsam",
  },
  dial: {
    unit: "km/h",
    airspeed: "Flugtempo",
    total: ({ km }) => `${num(km, 1)} km`,
    trip: ({ km }) => `Fahrt ${num(km, 1)}`,
  },
  jump: {
    longest: ({ length, seconds }) =>
      `Weitester Sprung: ${num(length, 1)} m in ${num(seconds, 1)} s`,
    next: ({ length, seconds, best, bestSeconds }) =>
      `Sprung: ${num(length, 1)} m in ${num(seconds, 1)} s · weitester: ${num(best, 1)} m in ${num(bestSeconds, 1)} s`,
  },
  police: {
    stop: "Polizei: Bitte anhalten!",
    caught: "Polizei: Angehalten!",
    more: "Verstärkung ist unterwegs.",
    tank: "Die Polizei holt dich aus dem Panzer.",
  },
  ticket: {
    speed: ({ speed, limit }) => `Strafzettel: ${num(speed)} km/h, erlaubt ${num(limit)}`,
  },
  call: {
    police: "Dein Auto kann nicht kommen, solange die Polizei dich festhält.",
    indoors: "Dein Auto kann nicht in ein Gebäude kommen. Geh erst hinaus.",
    air: "Komm erst herunter und ruf dann dein Auto.",
    towing: "Dein Auto kann nicht kommen, solange es etwas abschleppt.",
    wreck: "Dein Auto ist ein Wrack. Am Start wartet ein neues.",
    coming: "Dein Auto ist unterwegs.",
    near: "Dein Auto steht gleich hier.",
    asNear: "Dein Auto wartet so nah wie möglich.",
    nowhere: "Hier ist kein Platz für dein Auto.",
  },
  door: {
    in: { keys: "Drück E zum Hineingehen", touch: "Tipp auf Tür zum Hineingehen" },
    out: { keys: "Drück E zum Hinausgehen", touch: "Tipp auf Tür zum Hinausgehen" },
    inFirst: "Drück E zum Hineingehen · für den Auftrag geh von der Tür weg",
    outFirst: "Drück E zum Hinausgehen · für den Auftrag geh von der Tür weg",
    feed: {
      keys: "Drück E, um die Krähen zu füttern",
      touch: "Tipp auf Füttern: Futter für die Krähen",
    },
    stuck: "Die Tür klemmt. Versuch es noch einmal",
    notInside: "Nicht im Haus: Geh erst hinaus",
  },
  boost: { name: "Turbo", active: "Turbo!", empty: "Leer", charge: "Turbo-Ladung" },
  reload: { name: "Nachladen", busy: "Lädt nach …", ready: "Bereit" },
  honk: "Hupe",
  bell: "Klingel",
  fire: "Schuss",
  drop: "Abwurf",
  load: {
    water: "Wasser",
    paint: "Farbe",
    nowWater: "Wasserballons",
    nowPaint: "Farbballons",
    missing: "Die Ballons wurden nicht geladen. Versuch es noch einmal.",
  },
  chute: "A/D lenken · W/S schneller, langsamer",
  bus: {
    stop: "Halte ganz an, damit Leute einsteigen.",
    riders: ({ riders }) => plural(riders, { one: "# Fahrgast", other: "# Fahrgäste" }),
  },
  map: {
    title: "Karte",
    north: "N",
    around: "Karte der Straßen um dich herum, Norden oben",
    aroundTurned: "Karte der Straßen um dich herum, deine Richtung oben",
    zoomOut: "Verkleinern",
    zoomIn: "Vergrößern",
    centre: "Zu mir",
    canvas:
      "Karte, Norden oben. Die Pfeiltasten verschieben sie, Plus und Minus ändern die Größe, Pos1 zeigt dich in der Mitte, Enter setzt ein Ziel in der Mitte oder nimmt es weg.",
    credit:
      "Kartendaten: © OpenStreetMap contributors (ODbL), Bayerische Vermessungsverwaltung (CC BY 4.0)",
    marks: {
      you: "du",
      vehicle: "dein Fahrzeug",
      police: "Polizei",
      errand: "Auftrag",
      own: "dein Ziel",
      stop: "Bushaltestelle",
      bakery: "Bäckerei",
      supermarket: "Supermarkt",
      pharmacy: "Apotheke",
      car_repair: "Autowerkstatt",
      school: "Schule",
    },
    choose: "Klick oder tipp auf die Karte, um ein Ziel zu setzen.",
    yourGoal: "Dein Ziel",
    searching: ({ goal }) => `${goal}: Der Weg wird gesucht …`,
    way: ({ goal, length }) => `${goal}: ${length}`,
    nextNow: ({ street }) => `jetzt: ${street}`,
    nextIn: ({ street, length }) => `in ${length}: ${street}`,
    ownWaits: "dein eigenes Ziel wartet",
    goalSet: "Ziel gesetzt. Wähl es noch einmal, um es wegzunehmen.",
    goalAway: "Ziel weggenommen.",
    errandFirst:
      "Das Ziel ist jetzt der nächste Halt des Auftrags. Beende den Auftrag oder brich ihn ab.",
  },
  mission: {
    names: {
      bread: "Brot",
      groceries: "Einkauf",
      medicine: "Medizin",
      school: "Brotdose",
    },
    tasks: {
      bread: ({ place }) => `Kauf Brot bei ${place} und bring es nach Hause.`,
      groceries: ({ place }) => `Kauf Lebensmittel bei ${place} und bring sie nach Hause.`,
      medicine: ({ place }) => `Hol Medizin bei ${place} und bring sie nach Hause.`,
      school: ({ place }) => `Bring eine vergessene Brotdose hierher: ${place}.`,
    },
    home: "Zuhause",
    points: ({ points }) => pointsOf(points),
    accept: { keys: "Drück E zum Annehmen", touch: "Tipp auf Auftrag zum Annehmen" },
    stop: {
      keys: "Drück noch einmal E, um den Auftrag abzubrechen",
      touch: "Tipp noch einmal auf Stopp, um den Auftrag abzubrechen",
    },
    paint: {
      keys: "Drück C, um das Auto zu lackieren",
      touch: "Tipp auf Farbe, um das Auto zu lackieren",
    },
    news: {
      offer: {
        keys: ({ task }) => `Neuer Auftrag: ${task} Drück E zum Annehmen.`,
        touch: ({ task }) => `Neuer Auftrag: ${task} Tipp auf Auftrag zum Annehmen.`,
        door: ({ task }) => `Neuer Auftrag: ${task} Geh von der Tür weg und drück E zum Annehmen.`,
      },
      start: ({ next }) => `Der Auftrag läuft. Als Nächstes: ${next}.`,
      reached: ({ place, next }) => `${place} erreicht. Als Nächstes: ${next}.`,
      confirm: {
        keys: "Drück innerhalb von 3 Sekunden noch einmal E, um den Auftrag abzubrechen.",
        touch: "Tipp innerhalb von 3 Sekunden noch einmal auf Stopp, um den Auftrag abzubrechen.",
        door: "Geh von der Tür weg und drück innerhalb von 3 Sekunden noch einmal E, um den Auftrag abzubrechen.",
      },
      stopped: "Der Auftrag ist abgebrochen.",
      done: ({ time, points }) => `Auftrag erledigt in ${time}: ${pointsOf(points)}.`,
      workshop: {
        keys: ({ place }) => `${place} kann dein Auto lackieren. Drück C, um eine Farbe zu wählen.`,
        touch: ({ place }) =>
          `${place} kann dein Auto lackieren. Tipp auf Farbe, um eine Farbe zu wählen.`,
      },
    },
    result: {
      name: "Ergebnis des Auftrags",
      title: "Auftrag erledigt",
      points: "Punkte",
      time: "Zeit",
      target: "Zielzeit",
      best: "Beste Ergebnisse",
    },
  },
  touch: {
    fly: { name: "Fliegen", label: "Mit dem Spielzeugflugzeug starten" },
    land: { name: "Gehen", label: "Mit dem Spielzeugflugzeug landen" },
    picnic: { name: "Picknick", label: "Picknick" },
    pogo: { name: "Pogo", label: "Pogostab" },
    getOff: { name: "Gehen", label: "Vom Pogostab absteigen" },
    jump: { name: "Sprung", label: "Halten für einen großen Sprung" },
    ascend: { name: "▲", label: "Höher fliegen" },
    descend: { name: "▼", label: "Tiefer fliegen" },
    enterCar: { name: "Auto", label: "Ins Auto einsteigen" },
    exitCar: { name: "Raus", label: "Aus dem Auto aussteigen" },
    accelerate: { name: "Gas", label: "Gaspedal" },
    brake: { name: "Bremse", label: "Bremspedal" },
    handbrake: { name: "Hand\u00adbremse", label: "Handbremse" },
    repair: { name: "Repa\u00adrieren", label: "Halten, um das Auto zu reparieren" },
    accept: { name: "Auftrag", label: "Den Auftrag annehmen" },
    stop: { name: "Stopp", label: "Den Auftrag abbrechen" },
    door: { name: "Tür", label: "Durch die Tür gehen" },
    feed: { name: "Füttern", label: "Die Krähen füttern" },
    paint: { name: "Farbe", label: "Das Auto lackieren" },
    callCar: { name: "Auto rufen", label: "Dein Auto rufen" },
    fullscreen: "Vollbild",
    help: "Hilfe",
    settings: "Touch-Einstellungen",
    sensitivity: "Tempo beim Umsehen",
    opacity: "Deckkraft der Tasten",
    sound: "Ton",
    vibration: "Vibration",
    vehicles: "Fahr\u00adzeuge",
    options: "Spiel\u00adoptionen",
    install: "Für das Vollbild leg das Spiel über das Browsermenü auf den Startbildschirm.",
    groups: {
      walk: "Tasten zum Gehen",
      pogo: "Tasten für den Pogostab",
      inside: "Tasten im Haus",
      fly: "Tasten zum Fliegen",
      car: "Tasten zum Fahren",
    },
    rotate: "Dreh das Handy quer, dann siehst du mehr",
  },
};

export const spoken: Spoken = { language: "de", start, menus: deMenus, numbers: german };
