// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088: the lines that people say after a near miss, a crash, a broken thing and a second
 * meeting (A-88), in German and Polish, for all ages. The first line of the lists M, D, R and T, the
 * first one about a hedge and the one of the cigarette are the owner's words (CR-08): they stay as
 * they are, letter by letter. What each line means is in src/text/spoken. REQ-088: not used by the
 * game until the street life opens.
 */
import type { Damage } from "./incidents";
import { lineSeconds, type Line, type Pools } from "./voices";

/** When somebody says a line. Witnesses speak about what broke. */
export type Occasion =
  "nearMiss" | "dogNearMiss" | "rearEnd" | "crash" | "dent" | "smoke" | "again" | Damage;

interface Said<German extends string> extends Line {
  /** The occasion and a number that stays, so a sound file can have this name. */
  readonly id: string;
  readonly occasion: Occasion;
  /** The key of the subtitle. */
  readonly de: German;
  /** How long the line lasts in each language (s). */
  readonly seconds: Readonly<Record<keyof Line, number>>;
}

const on =
  (occasion: Occasion) =>
  <const German extends string>(n: number, de: German, pl: string): Said<German> => ({
    id: `${occasion}-${n}`,
    occasion,
    de,
    pl,
    seconds: { de: lineSeconds(de), pl: lineSeconds(pl) },
  });

const nearMiss = on("nearMiss");
const dogNearMiss = on("dogNearMiss");
const rearEnd = on("rearEnd");
const crash = on("crash");
const dent = on("dent");
const smoke = on("smoke");
const again = on("again");
const hedge = on("hedge");
const fence = on("fence");
const sign = on("sign");
const post = on("post");
const tree = on("tree");
const parked = on("parked");
const other = on("other");

/** For `createVoices`. A long bubble holds 50 characters in three rows of 22. */
export const STREET_LINES = {
  M: [
    nearMiss(
      1,
      "Und ich zahl sonst Eintritt für die Achterbahn.",
      "A ja jeszcze płacę za kolejkę górską…",
    ),
    nearMiss(2, "Jetzt bin ich wach. Kaffee gespart.", "No, już nie śpię. Kawa niepotrzebna."),
    nearMiss(3, "Mein Schrittzähler hat grad applaudiert.", "Mój krokomierz właśnie bije brawo."),
    nearMiss(4, "Sport für heute: erledigt.", "Sport na dziś: odhaczony."),
    nearMiss(5, "Des war knapper als mei Hosn.", "Ciaśniej niż w moich spodniach."),
    nearMiss(6, "Der Gehweg war gestern no breiter.", "Wczoraj ten chodnik był szerszy."),
    nearMiss(7, "Der Sprung war geplant. Ehrlich.", "Ten skok był w planie. Serio."),
    nearMiss(8, "Haltungsnote: neun Komma fünf.", "Nota za styl: dziewięć i pół."),
    nearMiss(9, "Und dafür bin ich heut aufgestanden.", "I po to się dziś wstaje z łóżka."),
    nearMiss(10, "Meine Socken san no da. Beide.", "Skarpetki są. Obie."),
    nearMiss(11, "Des erzähl i daheim. Glaubt ma koana.", "Nikt w domu mi nie uwierzy."),
    nearMiss(12, "Blinken wär auch ganz nett gewesen.", "Kierunkowskaz też byłby miły."),
    nearMiss(13, "Morgen geh ich mit Helm spazieren.", "Jutro spacer tylko w kasku."),
  ],
  D: [
    dogNearMiss(
      1,
      "Alles dran, Waldi? Gut. Bei mir auch.",
      "Wszystkie łapy całe, Fafik? U mnie też.",
    ),
    dogNearMiss(2, "Waldi, sogar du fährst besser.", "Fafik, nawet ty lepiej prowadzisz."),
    dogNearMiss(3, "Brav, Waldi! Autos werden nicht gejagt.", "Dobry Fafik! Aut nie gonimy."),
    dogNearMiss(4, "Da jagt ja das Auto den Hund!", "Teraz to auto goni psa!"),
    dogNearMiss(5, "Komm, Waldi, wir nehmen den Wald.", "Chodź, Fafik, idziemy do lasu."),
    dogNearMiss(6, "Sitz! Nein, nicht du. Das Auto!", "Siad! Nie ty, Fafik. Auto!"),
    dogNearMiss(7, "Der Hund hat Vorfahrt. Schon immer.", "Pies ma pierwszeństwo. Od zawsze."),
    dogNearMiss(8, "Nicht bellen, Waldi. Nummer merken!", "Nie szczekaj, Fafik. Zapamiętaj numer!"),
    dogNearMiss(
      9,
      "So flott rennt er sonst nur vorm Tierarzt.",
      "Tak zwiewa tylko przed weterynarzem.",
    ),
    dogNearMiss(10, "Extra Leckerli. Für uns beide.", "Należy się smakołyk. Mnie też."),
    dogNearMiss(11, "Waldi, du zitterst. Oder bin das ich?", "Fafik, to ty drżysz czy ja?"),
    dogNearMiss(12, "Gassi mit Action. Auch mal schön.", "Spacer z akcją. Też miło."),
    dogNearMiss(13, "Vier Pfoten, zwei Schuhe. Vollzählig.", "Cztery łapy, dwa buty. Komplet."),
  ],
  R: [
    rearEnd(1, "Wolltest du mit? Ich hab auch Türen!", "Podwieźć cię? Przecież mam drzwi!"),
    rearEnd(2, "Die roten Lichter heißen: bremsen!", "Czerwone światła znaczą: hamuj!"),
    rearEnd(
      3,
      "Der Kofferraum geht auch mit Schlüssel auf!",
      "Bagażnik otwiera się też kluczykiem!",
    ),
    rearEnd(4, "Abstand! Kennst du das Wort?", "Odstęp! Znasz takie słowo?"),
    rearEnd(5, "Anschieben? Der läuft doch!", "Pchać? Przecież on jedzie!"),
    rearEnd(6, "Des is ka Autoscooter!", "To nie są autka w wesołym miasteczku!"),
    rearEnd(7, "Einparken geht anders, weißt?", "Parkuje się inaczej, wiesz?"),
    rearEnd(8, "Hast du so mein Nummernschild lesen wollen?", "Tak czytasz tablice rejestracyjne?"),
    rearEnd(9, "Eine Hupe hätt's auch getan!", "Klakson by wystarczył!"),
    rearEnd(10, "Kuscheln? Frag halt vorher!", "Przytulanie? Najpierw zapytaj!"),
    rearEnd(11, "Mein Auto braucht keinen Rucksack!", "Moje auto nie potrzebuje plecaka!"),
    rearEnd(12, "Überholen geht links, nicht mittendurch!", "Wyprzedza się z lewej, nie środkiem!"),
    rearEnd(13, "War des a Hallo? Dann: Servus!", "To było „cześć”? No to cześć!"),
  ],
  // The complaints of DRIVER_LINES (src/npc/drivers.ts), in their order.
  C: [
    crash(1, "Mein Auto!", "Moje auto!"),
    crash(2, "So ein Mist!", "A niech to!"),
    crash(3, "Na super!", "No super!"),
    crash(4, "Mein Lack!", "Mój lakier!"),
    crash(5, "Zefix!", "O rany!"),
    crash(6, "Des zahlst du!", "Ty za to płacisz!"),
    crash(7, "Frisch poliert!", "Świeżo po polerce!"),
    crash(8, "Augen auf, ey!", "Oczy otwarte, ej!"),
    crash(9, "Mir geht's gut!", "Nic mi nie jest!"),
    crash(10, "Wo schaust hin?", "Gdzie patrzysz?"),
    crash(11, "Leasingwagen!", "Auto w leasingu!"),
    crash(12, "Bro, mein Auto!", "Stary, moje auto!"),
  ],
  T: [
    dent(
      1,
      "Mei. Jetzt ist die andere Seite zu glatt.",
      "No pięknie. Teraz z drugiej strony jest za gładko.",
    ),
    dent(2, "Passt. Da kommt ein Blumentopf rein.", "W sam raz na doniczkę."),
    dent(3, "Des is koa Delle, des is Charakter.", "To nie wgniecenie, to charakter."),
    dent(4, "Frisch gewaschen. Natürlich.", "Prosto z myjni. Oczywiście."),
    dent(5, "Das polier ich raus. In zehn Jahren.", "Wypoleruję to. Za dziesięć lat."),
    dent(6, "Von weitem sieht man's kaum. Vom Mond.", "Z daleka nie widać. Z Księżyca."),
    dent(7, "Der Lack hieß eh „Abenteuer“.", "Lakier i tak nazywał się „Przygoda”."),
    dent(8, "Weniger Auto, weniger putzen.", "Mniej auta, mniej mycia."),
    dent(9, "Die Werkstatt lädt mich bald zum Grillen ein.", "Warsztat zaprosi mnie na grilla."),
    dent(10, "Windschnittig. Wenigstens rückwärts.", "Opływowy. Przynajmniej tyłem."),
    dent(11, "Des Radio geht no. Ois guad.", "Radio gra. Jest dobrze."),
    dent(
      12,
      "Und wo häng ich jetzt den Duftbaum hin?",
      "I gdzie teraz powieszę choinkę zapachową?",
    ),
    dent(13, "Der TÜV wird Augen machen.", "Diagnosta zrobi wielkie oczy."),
  ],
  // In dialect, also when the speaker is Polish.
  S: [smoke(1, "erstmal eene rochn", "erstmal eene rochn")],
  A: [
    again(1, "Du schon wieder!", "To znowu ty!"),
    again(2, "Samma jetzt verabredet?", "Mamy umówione spotkanie?"),
    again(3, "Hab i di abonniert?", "Mam na ciebie abonament?"),
    again(4, "Dich kenn ich doch!", "Ja cię skądś znam!"),
  ],
  W: {
    hedge: [
      hedge(1, "Die Hecke hat dir doch nix getan!", "Co ci ten żywopłot zrobił?!"),
      hedge(2, "Zum Schneiden nimmt man a Schere!", "Żywopłot tnie się nożycami!"),
      hedge(3, "Der Igel zieht jetzt bei dir ein!", "Jeż zamieszka teraz u ciebie!"),
      hedge(4, "Abkürzung? Des is a Garten!", "Skrót? To jest ogród!"),
    ],
    fence: [
      fence(1, "Der Zaun stand da schon vor dir!", "Ten płot stał tu przed tobą!"),
      fence(2, "Zäune haben Türen, gell?", "Płoty mają furtki, wiesz?"),
      fence(3, "Und wer nagelt des wieder zam?", "A kto to teraz pozbija?"),
    ],
    sign: [
      sign(1, "Des Schild war zum Lesen da!", "Znak jest do czytania!"),
      sign(2, "Jetzt findt keiner mehr heim!", "Teraz nikt nie trafi do domu!"),
    ],
    post: [
      post(1, "Der Mast war ned zu übersehen!", "Tego słupa nie dało się przeoczyć!"),
      post(2, "Des zahlt jetzt die Stadt. Also ich!", "Zapłaci miasto. Czyli ja!"),
    ],
    tree: [
      tree(1, "Der Baum war älter als du!", "To drzewo było starsze od ciebie!"),
      tree(2, "Und wo sitzen jetzt die Vögel?", "A gdzie teraz usiądą ptaki?"),
    ],
    parked: [
      parked(1, "Der hat doch bloß geparkt!", "On tylko parkował!"),
      parked(2, "Zettel dranmachen! Mit Nummer!", "Zostaw kartkę! Z numerem!"),
    ],
    other: [
      other(1, "Des war öffentliches Eigentum!", "To była własność miasta!"),
      other(2, "So räumt man ned auf!", "Tak się nie sprząta!"),
      other(3, "Stehen lassen wär a Option gwesn!", "Można było to zostawić!"),
    ],
  },
} as const satisfies Pools;

type Witnessed = (typeof STREET_LINES)["W"];
/** The German words of each line; also a Polish speaker's line goes by them. */
export type StreetLine =
  | (typeof STREET_LINES)[Exclude<keyof Pools, "W">][number]["de"]
  | Witnessed[keyof Witnessed][number]["de"];

/** What Polish speakers shout when they jump aside, for the small bubbles of REQ-031. */
export const POLISH_SHOUTS = [
  "Ej!",
  "Uważaj!",
  "Powoli!",
  "Ojej!",
  "Gdzie się pali?!",
  "No halo?!",
] as const;
export type PolishShout = (typeof POLISH_SHOUTS)[number];
