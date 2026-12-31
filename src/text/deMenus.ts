// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-084: the German texts of the dialogs, in the pattern of enMenus.ts. */
import type { MenuTexts } from "./language";
import { words } from "./words";

const { list, num } = words("de");

const errand =
  "zweimal innerhalb von 3 s drücken bricht den laufenden Auftrag ab; ist der Auftrag erledigt, schließt es das Ergebnis";
const vehicles =
  "das rote Auto, den Buggy, den Panzer, den Schulbus oder das Kinderrad und die Farbe wählen (solange das Fahrzeug steht)";
const options =
  "Sprache, Textgröße, Tageszeit, Schäden am Auto, Verfolgungsjagden, Festnahme-Szene, drehende Karte, Tacho, flüssiges Bild und technische Angaben";
const everywhere = (text: string) => ({ walk: text, car: text, fly: text });

export const deMenus: MenuTexts = {
  help: {
    title: "Hilfe",
    summary:
      "Trudering Open World ist ein Browserspiel mit offener Welt in München-Trudering und " +
      "Waldtrudering. Häuser, Bäume, Gelände und Straßen sind aus offenen Kartendaten der " +
      "Bayerischen Vermessungsverwaltung und von OpenStreetMap gebaut.",
    buttons: {
      about: "Über",
      map: "Karte",
      vehicles: "Fahrzeuge",
      options: "Optionen",
      news: "Neuigkeiten",
      sources: "Quellen und Lizenzen",
    },
    keys: "Tasten",
    keyHeads: ["Taste", "Gehen", "Fahren", "Fliegen"],
    or: "oder",
    touch: "Touchscreen",
    touchHeads: ["Berührung", "Was passiert"],
    settings: "Einstellungen",
    settingHeads: ["Einstellung", "Was passiert"],
    decals:
      "Im Fahrzeugmenü ({vehicles}) und beim Lackieren ({paint}, an einer Autowerkstatt) gibt es auch ein " +
      "Muster für das Fahrzeug: Rennstreifen, Herzen oder eine Nummer. Jedes Fahrzeug behält seines.",
    rows: {
      move: {
        keys: "{keys}",
        walk: "vorwärts und rückwärts gehen",
        car: "Gas geben, bremsen und rückwärts fahren",
        fly: "vorwärts und rückwärts fliegen",
      },
      call: {
        keys: "{keys} (kurz)",
        walk: "dein Auto rufen: Es fährt zu dir; {back} halten: rückwärts gehen",
      },
      turn: {
        keys: "{keys}",
        walk: "nach links und rechts gehen",
        car: "lenken",
        fly: "nach links und rechts drehen",
      },
      run: {
        keys: "{keys}",
        walk: "rennen; auf dem Pogostab: schneller hüpfen",
        car: "Turbo (halten): fünffache Beschleunigung, bis zu 5 s",
        fly: "schneller fliegen",
      },
      look: {
        keys: "Maus ziehen, Mausrad",
        walk: "umsehen, zoomen",
        car: "umsehen (ziehen); während der Fahrt schwenkt die Sicht nach 2 s zurück",
        fly: "umsehen, zoomen",
      },
      back: { keys: "{keys} (halten)", car: "direkt nach hinten schauen" },
      jump: {
        keys: "{keys}",
        walk: "auf dem Pogostab: halten für einen großen Sprung",
        car: "Handbremse",
        fly: "steigen (halten)",
      },
      repair: {
        keys: "{keys} (halten)",
        walk: "das Auto reparieren, höchstens 4 m entfernt",
        car: "das Auto reparieren: von 0 auf 100\u00a0% in 3 s",
      },
      honk: {
        keys: "{keys}",
        walk: "hupen, auf dem Pogostab",
        car: "hupen; auf dem Fahrrad: klingeln",
        fly: "hupen",
      },
      fire: {
        keys: "{keys}",
        car: "im Panzer: eine Farbkugel abschießen",
        fly: "einen Ballon abwerfen",
      },
      load: { keys: "{keys}", fly: "Wasser oder Farbe in den Ballons" },
      enter: {
        keys: "{keys}",
        walk: "einsteigen (höchstens 4 m vom Auto, auch vom Pogostab aus); ein stehendes Auto nehmen; ein Fahrrad ausleihen: geh einfach hin",
        car: "aussteigen",
      },
      vehicles: { keys: "{keys}", ...everywhere(vehicles) },
      pogo: { keys: "{keys}", walk: "auf den Pogostab steigen oder absteigen" },
      picnic: {
        keys: "{keys}",
        walk: "Picknick aufbauen oder einpacken (steigt vorher vom Pogostab ab)",
      },
      errand: {
        keys: "{keys}",
        walk: `den angebotenen Auftrag annehmen; ${errand}; vor einer Haustür: hineingehen oder wieder hinaus; dort ist {use} nur die Tür, also geh für einen Auftrag ein Stück weg; auf dem Sportplatz: den Krähen Erdnüsse zuwerfen, außer ein Auftrag ist angeboten oder erledigt; um einen laufenden Auftrag abzubrechen, geh erst vom Platz`,
        car: `den angebotenen Auftrag annehmen; ${errand}; am Start eines Rennens: es starten, und im Rennen: es abbrechen, jeweils vor jedem Auftrag`,
        fly: errand,
      },
      paint: {
        keys: "{keys}",
        car: "das Auto an einer Autowerkstatt lackieren",
        fly: "sinken (halten)",
      },
      plane: {
        keys: "{keys}",
        walk: "mit dem Spielzeugflugzeug starten",
        car: "mit dem Spielzeugflugzeug starten",
        fly: "aus dem Flugzeug aussteigen: am Boden daneben, in der Luft mit dem Fallschirm",
      },
      sound: { keys: "{keys}", ...everywhere("Ton aus und an") },
      map: {
        keys: "{keys}",
        ...everywhere(
          "die große Karte mit dem Weg zeigen oder schließen; ein Klick darauf setzt dein Ziel",
        ),
      },
      help: { keys: "{keys} oder Esc", ...everywhere("diese Hilfe zeigen oder schließen") },
      about: {
        keys: "{keys}",
        ...everywhere(
          "„Über“ zeigen oder schließen: wer das Spiel gemacht hat, der Link zum Projekt und die Bibliotheken",
        ),
      },
      options: { keys: "{keys}", ...everywhere(`die Optionen zeigen oder schließen: ${options}`) },
      news: {
        keys: "{keys}",
        ...everywhere("die Neuigkeiten zeigen oder schließen: jede Version mit Datum und Uhrzeit"),
      },
      minimap: {
        keys: "{keys}",
        ...everywhere("die Karte der Straßen um dich herum zeigen oder ausblenden"),
      },
    },
    gestures: {
      stick: {
        gesture: "Stick links",
        effect: "gehen, lenken oder fliegen; weit schieben: rennen oder schneller fliegen",
      },
      drag: { gesture: "Rechts ziehen", effect: "umsehen" },
      pinch: { gesture: "Zwei Finger", effect: "zoomen" },
      walk: {
        gesture: "Tasten zu Fuß",
        effect:
          "Auto (einsteigen), Nehmen (neben einem stehenden Auto), Auto rufen (wenn es weiter als 8 m weg ist), Fliegen, Picknick, Pogo",
      },
      pogo: {
        gesture: "Tasten auf dem Pogostab",
        effect: "Sprung (halten für einen großen Sprung), Hupe, Gehen (absteigen)",
      },
      car: {
        gesture: "Tasten im Auto",
        effect:
          "Gas, Bremse, Turbo (halten), Handbremse, Raus, Hupe (auf dem Fahrrad: Klingel), Reparieren (halten), Farbe (an einer Autowerkstatt), Schuss (im Panzer)",
      },
      fly: {
        gesture: "Tasten im Flug",
        effect:
          "▲ und ▼ fliegen höher und tiefer, Abwurf wirft einen Ballon ab, Wasser oder Farbe wechselt die Füllung, Hupe hupt, Gehen verlässt das Flugzeug",
      },
      errand: {
        gesture: "Taste Auftrag",
        effect:
          "den angebotenen Auftrag annehmen; Stopp, zweimal innerhalb von 3 s, bricht den laufenden ab; am Start eines Rennens heißt sie Rennen",
      },
      door: {
        gesture: "Taste Tür",
        effect:
          "vor einer Haustür: hineingehen oder wieder hinaus; sie steht an der Stelle von Picknick",
      },
      feed: {
        gesture: "Taste Füttern",
        effect:
          "auf dem Sportplatz: den Krähen Erdnüsse zuwerfen; sie steht an der Stelle von Pogo",
      },
      minimap: {
        gesture: "Taste Karte",
        effect: "die Karte der Straßen um dich herum zeigen oder ausblenden",
      },
      map: {
        gesture: "Auf die Karte tippen",
        effect:
          "die große Karte mit dem Weg öffnen; zieh und zoome sie mit den Fingern und tipp auf einen Ort, um dein Ziel zu setzen",
      },
      settings: {
        gesture: "Taste ⚙",
        effect: `Tempo beim Umsehen, Deckkraft der Tasten, Ton und Vibration; Fahrzeuge öffnet die Wahl des Fahrzeugs und seiner Farbe; Spieloptionen öffnet die Optionen: ${options}`,
      },
      help: {
        gesture: "Taste ?",
        effect:
          "diese Hilfe zeigen oder schließen; ihre Taste Über zeigt, wer das Spiel gemacht hat, Karte öffnet die große Karte, Fahrzeuge die Wahl des Fahrzeugs, Optionen die Optionen, und Neuigkeiten zeigt alle Versionen",
      },
    },
    quality: {
      low: "flacher Himmel und einfacheres Licht für langsame Geräte; der Browser merkt es sich",
      high: "Himmel, Himmelslicht und Boden mit mehr Einzelheiten; der Browser merkt es sich; ohne Wahl bekommen Computer „high“ und Handys „low“",
    },
    next: {
      repair: "das Auto reparieren: von 0 auf 100\u00a0% in 3 s",
      chute: "den Fallschirm lenken",
    },
  },
  about: {
    title: "Über",
    who: "Wer es gemacht hat",
    maker: "Gemacht von ",
    mail: "E-Mail: ",
    project: "Projekt: ",
    version: "Version: ",
    licence: "Lizenz: ",
    corrections: "Klingt ein Wort falsch? Sag es uns auf der Projektseite.",
    libraries: "Bibliotheken",
    tools: "Gebaut mit",
  },
  news: {
    title: "Neuigkeiten",
    unreleased: "noch nicht veröffentlicht",
    older: "Ältere Versionen sind nur auf Englisch beschrieben.",
    time: ({ day, month, year, clock, zone }) => `${day}. ${month} ${year}, ${clock} ${zone}`,
  },
  sources: { title: "Quellen und Lizenzen" },
  options: {
    title: "Optionen",
    carDamage: {
      label: "Schäden am Auto",
      note: "Aus: Unfälle schaden deinem Auto nicht mehr. Vorhandene Schäden bleiben, bis du es reparierst.",
    },
    policeChases: {
      label: "Verfolgungsjagden",
      note: ({ hits, seconds }) =>
        `${num(hits)} Zusammenstöße mit Autos, Schildern, Laternen oder Ampeln innerhalb von ${num(seconds)} s starten eine Verfolgungsjagd. Aus: Es beginnt keine, und eine laufende endet.`,
    },
    arrestScene: {
      label: "Festnahme-Szene",
      note: ({ seconds }) =>
        `Wenn sie dich haben, steigen Polizisten aus und verhauen dich wie im Zeichentrickfilm. Aus: Du wirst nur ${num(seconds)} s festgehalten.`,
    },
    mapTurns: {
      label: "Karte dreht sich mit",
      note: "Auf der kleinen Karte ist deine Richtung oben. Aus: Norden bleibt oben.",
    },
    speedometer: {
      label: "Tacho",
      note: "Eine Anzeige beim Fahren und Fliegen. Aus: Das Tempo steht im Text oben.",
    },
    smoothPicture: {
      label: "Flüssiges Bild",
      note: "Mit einer langsamen Grafikkarte wird das Bild unterwegs weniger scharf. Wenn du stehst, ist es immer scharf. Aus: Es ist die ganze Zeit scharf.",
    },
    textSize: "Textgröße",
    size: {
      tooLarge: ({ choice, shown }) =>
        `${num(choice)}\u00a0% passen nicht in dieses Fenster. Es zeigt ${num(shown)}\u00a0%, mehr passt hier nicht.`,
      automatic: ({ shown }) => `Automatisch nimmt ${num(shown)}\u00a0% für dieses Fenster.`,
      automaticLimited: ({ shown, largest }) =>
        `Automatisch nimmt ${num(shown)}\u00a0% für dieses Fenster. Höchstens passen hier ${num(largest)}\u00a0%.`,
      chosen: ({ shown }) => `Der Text hat ${num(shown)}\u00a0%.`,
      chosenLimited: ({ shown, largest }) =>
        `Der Text hat ${num(shown)}\u00a0%. Höchstens passen hier ${num(largest)}\u00a0%.`,
    },
    fpsBox: "Technische Angaben zeigen",
    details: ({ version }) =>
      `Oben rechts die Bilder pro Sekunde mit einer Kurve der letzten 10 s, dazu der Titel des Spiels. Ein schmales oder niedriges Fenster zeigt die Bildrate klein. Ein niedriges Fenster und ein Touchscreen lassen den Titel weg. Das ist Version ${version}.`,
    choices: {
      auto: "Automatisch",
      off: "Aus",
      small: "Klein",
      large: "Groß",
      day: "Tag",
      night: "Nacht",
    },
    percent: ({ percent }) => `${num(percent)}\u00a0%`,
    time: "Tageszeit",
    timeFailed:
      "Die Nacht wurde nicht geladen, deshalb bleibt es Tag. Prüfe die Verbindung und wähle sie noch einmal.",
    language: "Sprache",
    languageFailed:
      "Die Sprache wurde nicht geladen. Prüfe die Verbindung und wähle sie noch einmal.",
  },
  paint: {
    title: "Auto lackieren",
    colour: "Farbe",
    colours: {
      red: "Rot",
      yellow: "Gelb",
      orange: "Orange",
      green: "Grün",
      turquoise: "Türkis",
      blue: "Blau",
      violet: "Violett",
      white: "Weiß",
      silver: "Silber",
      black: "Schwarz",
    },
    decal: "Muster",
    decals: { none: "Keins", stripes: "Streifen", hearts: "Herzen", number: "Nummer 7" },
  },
  vehicles: {
    title: "Fahrzeuge",
    legend: "Fahrzeug",
    names: {
      hatchback: "Rotes Auto",
      buggy: "Buggy",
      tank: "Panzer",
      bus: "Schulbus",
      bicycle: "Kinderrad",
    },
    drives: {
      hatchback: "Schnell auf der Straße, auf Gras nur halb so viel Halt.",
      buggy:
        "Langsamer auf der Straße, aber flink auf Gras, an steilen Hängen und über Bordsteine.",
      tank: "Langsam und schwer; dreht auf der Stelle und überrollt alles außer Häuser.",
      bus: "Lang und langsam, mit 12 Sitzen; hol in Kurven weit aus.",
      bicycle: "Klein und leise, mit Klingel; fährt durch Hecken, aber nicht durch Zäune.",
    },
    problems: {
      wreck: "Warte, bis das Wrack ausgebrannt ist, und wähle dann noch einmal.",
      moving: "Halte erst an und wähle dann noch einmal.",
      police: "Nicht jetzt: Die Polizei hält dich fest. Wähle noch einmal, wenn sie weg ist.",
      impounded: "Dein Auto ist beschlag\u00adnahmt. Wähle etwas später noch einmal.",
    },
    noRoom: {
      hatchback:
        "Hier ist kein Platz für das rote Auto. Such eine freie Stelle und wähle noch einmal.",
      buggy: "Hier ist kein Platz für den Buggy. Such eine freie Stelle und wähle noch einmal.",
      tank: "Hier ist kein Platz für den Panzer. Such eine freie Stelle und wähle noch einmal.",
      bus: "Hier ist kein Platz für den Schulbus. Such eine freie Stelle und wähle noch einmal.",
      bicycle:
        "Hier ist kein Platz für das Kinderrad. Such eine freie Stelle und wähle noch einmal.",
    },
    loading: {
      buggy: "Der Buggy kommt gleich …",
      tank: "Der Panzer kommt gleich …",
      bus: "Der Schulbus kommt gleich …",
      bicycle: "Das Fahrrad kommt gleich …",
    },
    notLoaded: {
      buggy: "Der Buggy wurde nicht geladen. Prüfe die Verbindung und wähle noch einmal.",
      tank: "Der Panzer wurde nicht geladen. Prüfe die Verbindung und wähle noch einmal.",
      bus: "Der Schulbus wurde nicht geladen. Prüfe die Verbindung und wähle noch einmal.",
      bicycle: "Das Kinderrad wurde nicht geladen. Prüfe die Verbindung und wähle noch einmal.",
    },
  },
  police: {
    title: "Verfolgungsjagd",
    heads: ["Verfolgungsjagd", "Regel"],
    note: "Drück O und schalte Verfolgungsjagden aus, dann gibt es keine mehr. Ohne Festnahme-Szene wirst du nur festgehalten.",
    start: {
      when: "Beginn der Jagd",
      rule: ({ hits, seconds }) =>
        `${num(hits)} Treffer an Autos, Schildern, Laternen oder Ampeln innerhalb von ${num(seconds)} s oder ein Strafzettel für zu hohes Tempo`,
    },
    cars: {
      when: "Polizeiautos",
      rule: ({ first, later, more, most }) =>
        `${num(first)} sofort, weitere nach ${list(later.map((after) => num(after)))} s; dazu ${num(more)} weitere für jedes Polizeiauto, das du rammst, höchstens ${num(most)}`,
    },
    caught: {
      when: "Erwischt",
      rule: ({ metres, kmh, seconds }) =>
        `die Polizei ist höchstens ${num(metres)} m entfernt, während du ${num(seconds)} s lang langsamer als ${num(kmh)} km/h bist, oder du steigst in ihrer Nähe aus`,
    },
    tank: {
      when: "Im Panzer",
      rule: "bleib stehen, und ein Polizist läuft zu dir und zieht dich heraus",
    },
    airplane: {
      when: "Im Flugzeug",
      rule: "die Polizei folgt dir, kann dich aber nicht fangen; du entkommst wie am Boden",
    },
    held: {
      when: "Wenn sie dich haben",
      rule: ({ most, hold }) =>
        `Polizisten steigen aus und verhauen dich wie im Zeichentrickfilm, höchstens ${num(most)} s lang; ohne Festnahme-Szene wirst du ${num(hold)} s festgehalten`,
    },
    escape: {
      when: "Du entkommst",
      rule: ({ metres, seconds, minutes }) =>
        `${num(seconds)} s lang mehr als ${num(metres)} m von allen entfernt oder ${num(minutes)} Minuten nach dem Beginn oder deinem letzten Treffer an einem Polizeiauto`,
    },
  },
  twoPlayers: {
    legend: "Zu zweit",
    open: "Stadtrennen für zwei",
    note: "Rot und Blau fahren an einer Tastatur im geteilten Bild. Die Seite lädt dafür neu.",
  },
  keys: {
    title: "Eigene Tasten",
    legend: "Tasten",
    open: "Tasten ändern",
    failed:
      "Die Seite mit den Tasten wurde nicht geladen. Prüfe die Verbindung und öffne sie noch einmal.",
    how: "Wähle eine Aktion und drück dann ihre neue Taste. Esc behält die alte, Entf holt die Standardtaste zurück.",
    set: "Tasten für",
    sets: { alone: "Allein", red: "Rot", blue: "Blau" },
    race: "Für das Rennen zu zweit an einer Tastatur. Jede Taste gehört zu einer Aktion von einem Spieler.",
    press: "Taste drücken",
    none: "keine Taste",
    waiting: ({ action }) => `Drück die neue Taste für „${action}“. Esc behält die alte.`,
    done: ({ action, keys }) => `${action}: ${keys}.`,
    browser: "Diese Taste braucht der Browser oder das System. Nimm eine andere.",
    fixed: ({ key, action }) => `${key} ist immer für „${action}“. Nimm eine andere Taste.`,
    taken: ({ key, actions }) => `${key} ist schon vergeben: ${actions}. Tasten tauschen?`,
    blocked: ({ key, actions, others }) =>
      `${key} ist schon vergeben: ${actions}. Tauschen geht nicht, denn die alte Taste ist auch für: ${others}. Nimm eine andere Taste.`,
    swap: "Tasten tauschen",
    leave: "So lassen",
    notKept: "Der Browser speichert deine Tasten nicht. Sie gelten, bis du die Seite schließt.",
    reset: ({ action }) => `Standardtaste für „${action}“`,
    resetSet: "Standardtasten hier",
    resetAll: "Alle Standardtasten",
    standard: "Die Standardtasten sind wieder da.",
    always: "Diese Tasten bleiben immer gleich",
    arrows: { up: "Pfeil hoch", down: "Pfeil runter", left: "Pfeil links", right: "Pfeil rechts" },
    actions: {
      ...{ forward: "Vorwärts", back: "Zurück", left: "Links", right: "Rechts" },
      call: "Auto rufen (kurz drücken)",
      run: "Rennen",
      boost: "Turbo",
      faster: "Schneller fliegen",
      lookBack: "Nach hinten schauen",
      jump: "Großer Sprung mit dem Pogostab",
      handbrake: "Handbremse",
      climb: "Höher fliegen",
      repair: "Auto reparieren",
      honk: "Hupe",
      fire: "Schuss im Panzer",
      drop: "Ballon abwerfen",
      load: "Wasser oder Farbe in den Ballons",
      enter: "Ein- und aussteigen",
      pogo: "Pogostab",
      picnic: "Picknick",
      use: "Aufträge, Türen und Rennen",
      paint: "Auto lackieren",
      sink: "Tiefer fliegen",
      fly: "Starten und landen",
      giveUp: "Aufgeben",
      vehicles: "Fahrzeuge",
      sound: "Ton",
      map: "Große Karte",
      help: "Hilfe",
      about: "Über das Spiel",
      options: "Optionen",
      news: "Neuigkeiten",
      minimap: "Kleine Karte",
      close: "Schließen",
      pause: "Pause",
    },
  },
  quiz: {
    title: "Die Polizei hat eine Frage",
    lines: [
      "Heute kein Bußgeld. Nur Mathe!",
      "Lös das, und ich hab dich nie gesehen.",
      "Der Taschenrechner bleibt im Handschuhfach!",
      "Einatmen, ausatmen, malnehmen.",
      "Mein Kollege wettet eine Breze, dass du das weißt.",
      "Finger sind erlaubt. Zehen auch.",
      "Du fährst wie eine Rakete. Rechnest du auch so?",
      "Das kann meine Oma im Schlaf.",
    ],
    how: ({ a, b }) => `Wie viel ist ${num(a)} × ${num(b)}?`,
    answer: "Antworten",
    erase: "Letzte Ziffer löschen",
    again: "Gib bitte eine Zahl ein.",
    right: "Richtig! Gut gemacht. Fahr vorsichtig!",
    wrong: ({ a, b, result, seconds }) =>
      `Nicht ganz: ${num(a)} × ${num(b)} = ${num(result)}. Du bist wieder am Start, zu Fuß, und dein Auto ist ${num(seconds)} s lang beschlag\u00adnahmt.`,
  },
};
