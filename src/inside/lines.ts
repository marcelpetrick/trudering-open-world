// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-065: what the people in the houses say, in German and Bavarian (NFC, for all ages). */
import type { Goods, HouseKind } from "./facts";

const HOME = [
  "Schuhe aus!",
  "Wer san Sie?",
  "Bier is im Kühlschrank.",
  "Des Bad is links. Oder rechts.",
  "Sie san aber ned der Pizzabote!",
  "Bring an Leberkäs mit!",
  "Tür zu, es zieht!",
  "I kauf nix!",
  "Pst! Die Kleine schläft.",
  "Magst an Kaffee?",
  "Endlich! Der Klempner!",
  "Des WLAN-Passwort sog i ned.",
  "Oma? Bist du's?",
  "Griaß di! Hock di her!",
  "Grod hob i gwischt!",
] as const;

export const LINES = {
  home: HOME,
  flats: [...HOME, "Ist die Miete schon wieder fällig?", "Bitte leise, sonst klopft Frau Huber!"],
  school: [
    "Setzen! Sechs!",
    "Wo ist deine Hausaufgabe?",
    "Handy weg!",
    "Nicht rennen im Gang!",
    "Zwei plus zwei? … Fast!",
    "Die Pause ist vorbei!",
  ],
  church: ["Grüß Gott!", "Psst!", "Eine Kerze kostet 50 Cent.", "Die Orgel wird grad gestimmt."],
  shed: [
    "Finger weg von meiner Säge!",
    "Des Radl is ned zum Verleihen!",
    "I such mein Zehner-Schlüssel.",
  ],
  office: [
    "Haben Sie einen Termin?",
    "Der Drucker geht wieder nicht!",
    "Das machen wir am Montag.",
    "Kaffee ist aus. Katastrophe!",
  ],
  bakery: [
    "A Brezn, bitte schön?",
    "Semmeln san aus!",
    "Darf's a bisserl mehr sein?",
    "Heut frisch: Zwetschgendatschi!",
  ],
  supermarket: [
    "Sammeln Sie Punkte?",
    "Kasse zwei macht gleich auf!",
    "Haben Sie's klein?",
    "Tüte brauchen S'?",
  ],
  pharmacy: ["Zu Risiken fragen Sie mich!", "Hatschi! … Gesundheit!", "Dreimal täglich lachen!"],
  workshop: ["Des wird teuer!", "Der TÜV war scho da …", "Morgen is er fertig. Vielleicht."],
} as const satisfies Readonly<Record<Exclude<HouseKind, "shop"> | Goods, readonly string[]>>;

/** How often somebody is there. */
export const PRESENCE: Readonly<Record<HouseKind, number>> = {
  home: 0.6,
  flats: 0.6,
  school: 0.8,
  shop: 1,
  church: 0.5,
  shed: 0.25,
  office: 0.85,
};
