// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-106: the actions that have a key, in three sets: for a player alone, and for red and blue in the
 * race of two. The set of a player alone comes from the table of the game (src/game/actionTable.ts);
 * there the four ways are two rows, here each way is an action of its own. The keys that the player
 * chose lie on top (keyStore.ts). Codes are places on the keyboard (KeyboardEvent.code).
 */
import {
  ACTIONS,
  ACTION_IDS,
  SEATS,
  rowOf,
  type ActionId,
  type ActionRow,
} from "../game/actionTable";
import type { Seat } from "../game/play";
import { WAYS } from "./keys";

export const SETS = ["alone", "red", "blue"] as const;
export type SetId = (typeof SETS)[number];

/** The rows of the game that are several actions here, or have another name. */
const PARTS = {
  move: { forward: WAYS.forward, back: WAYS.back },
  turn: { left: WAYS.left, right: WAYS.right },
  back: { lookBack: ACTIONS.back.codes },
  /** The mouse does it. */
  look: {},
} as const;
type Parted = keyof typeof PARTS;
type MenuId = {
  [Id in ActionId]: (typeof ACTIONS)[Id]["press"] extends "menu" ? Id : never;
}[ActionId];

/** The actions of the race: red's key, and blue's (docs/split-screen-design.md, 5.1). */
const RACE = {
  forward: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  /** On foot it runs. */
  boost: ["KeyQ", "Slash"],
  handbrake: ["Space", "ShiftRight"],
  /** In the tank (REQ-097). */
  fire: ["KeyT", "Comma"],
  enter: ["KeyF", "Enter"],
  use: ["KeyE", "Backspace"],
  giveUp: ["KeyX", "Period"],
} as const;

/** An action whose key the player may choose. */
export type OwnId =
  | "forward"
  | "back"
  | "left"
  | "right"
  | "lookBack"
  | "giveUp"
  | Exclude<ActionId, Parted | MenuId>;
/** An action whose key stays: the menus, the sound, and Esc. */
export type FixedId = MenuId | "close" | "pause";
export type KeyId = OwnId | FixedId;

/** One action of one set. There is one object for each, so two of them are equal when they are the same. */
export interface Place {
  readonly set: SetId;
  readonly id: OwnId;
  readonly standard: readonly string[];
  /** Where it works; the race has one key for one action everywhere. */
  readonly seats: readonly Seat[];
  readonly press: ActionRow["press"];
  /** Its row in the table of the game; the race has rows of its own. */
  readonly row?: ActionId;
}

const alone = ACTION_IDS.flatMap((row): Place[] => {
  const { codes, press, seats } = rowOf(row);
  if (press === "menu") return [];
  const parts: Readonly<Record<string, readonly string[]>> =
    row in PARTS ? PARTS[row as Parted] : { [row]: codes };
  return Object.entries(parts).map(([id, standard]) => ({
    ...{ set: "alone", id: id as OwnId, standard, seats, press, row },
  }));
});
const race = (["red", "blue"] as const).flatMap((set, at) =>
  Object.entries(RACE).map(([id, codes]): Place => ({
    ...{ set, id: id as OwnId, standard: [codes[at] as string], seats: SEATS, press: "read" },
  })),
);
/** Every action of every set, in the order of the dialog. */
export const PLACES: readonly Place[] = [...alone, ...race];
export const placesOf = (set: SetId) => PLACES.filter((place) => place.set === set);

/** The keys that stay, with their action. */
const ALONE_FIXED: ReadonlyMap<string, FixedId> = new Map([
  ...ACTION_IDS.filter((id): id is MenuId => rowOf(id).press === "menu").map(
    (id) => [ACTIONS[id].codes[0], id] as const,
  ),
  ["Escape", "close"] as const,
]);
const RACE_FIXED: ReadonlyMap<string, FixedId> = new Map([
  ["Escape", "pause"],
  [ACTIONS.sound.codes[0], "sound"],
]);
export const fixedKeys = (set: SetId) => (set === "alone" ? ALONE_FIXED : RACE_FIXED);

/** Every action of a player alone; the texts name their keys by it. */
const ALONE_IDS: ReadonlySet<string> = new Set([
  ...placesOf("alone").map(({ id }) => id),
  ...ALONE_FIXED.values(),
]);
export const isKeyId = (id: string): id is KeyId => ALONE_IDS.has(id);

/**
 * The one list of the keys that a player may choose. The browser or the system keeps all others: F1 to
 * F12, Tab, Alt, Ctrl, the Windows key and those that lock. Delete gives back the standard keys.
 */
const CHOICE =
  /^(Key[A-Z]|Digit\d|Numpad(\d|Add|Subtract|Multiply|Divide|Decimal|Comma|Equal|Enter)|Arrow(Up|Down|Left|Right)|Space|Enter|Backspace|Shift(Left|Right)|Minus|Equal|Bracket(Left|Right)|Semicolon|Quote|Backquote|Backslash|Slash|Comma|Period|Intl(Backslash|Ro|Yen)|Insert|Home|End|Page(Up|Down))$/;
export const mayChoose = (code: string) => CHOICE.test(code);

/** True when one key cannot do both: they work in the same seat, or belong to the two racers. */
export function meet(one: Place, other: Place): boolean {
  if (one === other) return false;
  if (one.set !== "alone" || other.set !== "alone")
    return one.set !== "alone" && other.set !== "alone";
  // A short tap is something else than the same key held down (src/game/shortTap.ts).
  const presses = [one.press, other.press];
  if (presses.includes("tap") && presses.includes("read")) return false;
  return one.seats.some((seat) => other.seats.includes(seat));
}

/** What the player chose, and only that. An empty list is an action without a key. */
export type OwnKeys = Readonly<
  Partial<Record<SetId, Readonly<Partial<Record<OwnId, readonly string[]>>>>>
>;

/** The keys of all sets, with the choices of the player on top of the standard. */
export function createKeys(own: OwnKeys) {
  const chosen = ({ set, id }: Place) => own[set]?.[id];
  const codes = new Map<Place, readonly string[]>();
  // The choice of the player wins: a standard key that it uses already leaves its old action.
  for (const place of PLACES.toSorted((a, b) => Number(!chosen(a)) - Number(!chosen(b)))) {
    const free = (code: string) =>
      ![...codes].some(([other, taken]) => taken.includes(code) && meet(place, other));
    codes.set(place, (chosen(place) ?? place.standard).filter(free));
  }
  const at = (place: Place) => codes.get(place) as readonly string[];
  const bySet = Object.fromEntries(
    SETS.map((set) => [set, new Map(placesOf(set).map((place) => [place.id as KeyId, at(place)]))]),
  ) as unknown as Readonly<Record<SetId, ReadonlyMap<KeyId, readonly string[]>>>;
  const find = (set: SetId, code: string, seat?: Seat) =>
    placesOf(set).find(
      (place) =>
        place.press !== "tap" &&
        (seat === undefined || place.seats.includes(seat)) &&
        at(place).includes(code),
    );
  return {
    own,
    at,
    /** The codes of the keys of an action; none when the set does not have it. */
    keysOf: (set: SetId, id: KeyId): readonly string[] => {
      const own = bySet[set].get(id);
      return own ?? [...fixedKeys(set)].flatMap(([code, fixed]) => (fixed === id ? [code] : []));
    },
    /** What a key does. For a player alone it depends on the seat; without one the first counts. */
    actionOf: (set: SetId, code: string, seat?: Seat): KeyId | undefined =>
      fixedKeys(set).get(code) ?? find(set, code, seat)?.id,
    /** The row of the game that a key works for in a seat, for a player alone. */
    rowAt: (code: string, seat: Seat): ActionId | undefined => find("alone", code, seat)?.row,
    /** The row of the game that a short tap of a key works for. */
    tapAt: (code: string): ActionId | undefined =>
      alone.find((place) => place.press === "tap" && at(place).includes(code))?.row,
  };
}
export type Keys = ReturnType<typeof createKeys>;
export const STANDARD_KEYS = createKeys({});
