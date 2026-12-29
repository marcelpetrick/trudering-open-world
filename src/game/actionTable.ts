// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-006, REQ-015, REQ-048: every key and every touch button of the game, in one table. The live part
 * (actions.ts), the rules of the pressed keys (input.ts), the help with the line of keys
 * (src/ui/controls.ts) and the touch layer (src/touch/dom.ts) all read it, so a key has one place.
 *
 * A feature adds a key like this: its row stands here, its texts stand in src/text, and its file calls
 * `game.actions.give(id, { press, release, allowed })`. A row that is `coming` has no feature yet and
 * shows nowhere; the task that brings the feature deletes the word, and a unit test then asks for the
 * row in the README.
 */
import { VEHICLES, type VehicleId } from "../car/spec";
import * as keys from "../input/keys";
import { SHIFT, SPACE, WAYS } from "../input/keys";
import type { enMenus } from "../text/enMenus";
import type { TouchMode } from "../touch/core";
import type { LineEntry } from "../ui/controls";
import type { Mode } from "./mode";
import type { Seat } from "./play";

export const ALL_VEHICLES: readonly VehicleId[] = VEHICLES.map(({ id }) => id);
/** What has a motor, and a body to repair. Nothing on the bicycle breaks (REQ-093). */
export const MOTOR_VEHICLES: readonly VehicleId[] = ["hatchback", "buggy", "tank", "bus"];
/** The figure goes on its own feet, or on the pogo stick. */
const AFOOT = ["walk", "pogo", "inside"] as const satisfies readonly Seat[];
export const SEATS: readonly Seat[] = ["walk", "pogo", "chute", "inside", "fly", ...ALL_VEHICLES];

export interface ActionRow {
  /** KeyboardEvent.code values; empty for the mouse. */
  readonly codes: readonly string[];
  /**
   * How it works: `once` at the press; `held` from the press to the release; `read` by input.ts from
   * the keys that are down; `menu` by the menus and the sound, in every seat; `tap` when a key that
   * is also `read` goes up at once (shortTap.ts).
   */
  readonly press: "once" | "held" | "read" | "menu" | "tap";
  /** Where the player must be; in another seat it does nothing. */
  readonly seats: readonly Seat[];
  /** Its row of the help (src/text/enMenus.ts). Rows with the same key share one. */
  readonly help: keyof (typeof enMenus)["help"]["rows"];
  /** Its entry of the line of keys (src/text/en.ts), per mode. */
  readonly line?: Readonly<Partial<Record<Mode, LineEntry>>>;
  /** Needs free hands: it does nothing while the police hold the player. */
  readonly free?: true;
  /** No feature does it yet. */
  readonly coming?: true;
}

const menu = <Code extends string>(code: Code) =>
  ({ codes: [code], press: "menu", seats: SEATS }) as const;

/** In the order of the help and of the line of keys. */
export const ACTIONS = {
  move: {
    codes: [...WAYS.forward, ...WAYS.back],
    ...{ press: "read", seats: SEATS, help: "move" },
    line: { walk: "walk", car: "drive", fly: "flight" },
  },
  /** S held walks backwards (REQ-071). */
  call: { codes: [keys.CALL_KEY], press: "tap", seats: ["walk"], help: "call" },
  turn: {
    codes: [...WAYS.left, ...WAYS.right],
    ...{ press: "read", seats: SEATS, help: "turn", line: { car: "steer" } },
  },
  run: { codes: SHIFT, press: "read", seats: AFOOT, help: "run", line: { walk: "run" } },
  boost: {
    ...{ codes: SHIFT, press: "held", seats: ALL_VEHICLES, help: "run" },
    ...{ line: { car: "boost" }, free: true },
  },
  faster: { codes: SHIFT, press: "read", seats: ["fly"], help: "run", line: { fly: "faster" } },
  look: {
    ...{ codes: [], press: "read", help: "look" },
    seats: [...AFOOT, "chute", "fly", ...ALL_VEHICLES],
    line: { walk: "look", fly: "look" },
  },
  /** On a touch screen the drag does it. */
  back: { codes: [keys.BACK_KEY], press: "read", seats: ALL_VEHICLES, help: "back" },
  jump: { codes: [SPACE], press: "read", seats: ["pogo"], help: "jump" },
  handbrake: {
    ...{ codes: [SPACE], press: "read", seats: ALL_VEHICLES, help: "jump" },
    line: { car: "handbrake" },
  },
  climb: { codes: [SPACE], press: "read", seats: ["fly"], help: "jump", line: { fly: "climb" } },
  repair: {
    ...{ codes: [keys.REPAIR_KEY], press: "read", seats: ["walk", "pogo", ...MOTOR_VEHICLES] },
    ...{ help: "repair", line: { car: "repair" } },
  },
  /** On the bicycle it is the bell. */
  honk: {
    ...{
      codes: [keys.HONK_KEY],
      press: "held",
      seats: [...ALL_VEHICLES, "fly", "pogo"],
      help: "honk",
    },
    ...{ line: { car: "honk", fly: "honk" }, free: true },
  },
  fire: {
    ...{ codes: [keys.FIRE_KEY], press: "once", seats: ["tank"], help: "fire" },
    ...{ line: { car: "fire" }, free: true },
  },
  drop: {
    ...{ codes: [keys.FIRE_KEY], press: "once", seats: ["fly"], help: "fire" },
    ...{ line: { fly: "drop" }, free: true },
  },
  load: {
    ...{ codes: [keys.LOAD_KEY], press: "once", seats: ["fly"], help: "load" },
    ...{ line: { fly: "load" }, free: true },
  },
  /** In a house it says why it does not work, as pogo, picnic and fly do. */
  enter: {
    ...{ codes: keys.ENTER_KEYS, press: "once" },
    ...{ seats: [...AFOOT, ...ALL_VEHICLES], help: "enter" },
    line: { walk: "enter", car: "leave" },
  },
  vehicles: {
    ...menu(keys.VEHICLES_KEY),
    help: "vehicles",
    line: { walk: "vehicles", car: "vehicles" },
  },
  pogo: {
    codes: [keys.POGO_KEY],
    press: "once",
    seats: AFOOT,
    help: "pogo",
    line: { walk: "pogo" },
  },
  picnic: {
    ...{ codes: [keys.PICNIC_KEY], press: "once", seats: AFOOT, help: "picnic" },
    line: { walk: "picnic" },
  },
  /**
   * The race in a vehicle at a start line and while one runs (REQ-099); else the door, the crows or the
   * errand: src/inside/doorKey.ts has the one rule.
   */
  use: { codes: [keys.USE_KEY], press: "once", seats: SEATS, help: "errand" },
  paint: { codes: [keys.PAINT_KEY], press: "once", seats: ALL_VEHICLES, help: "paint" },
  sink: {
    codes: [keys.PAINT_KEY],
    press: "read",
    seats: ["fly"],
    help: "paint",
    line: { fly: "sink" },
  },
  fly: {
    ...{ codes: [keys.PLANE_KEY], press: "once", seats: SEATS, help: "plane" },
    line: { walk: "fly", car: "fly", fly: "land" },
  },
  sound: { ...menu(keys.MUTE_KEY), help: "sound" },
  map: { ...menu(keys.BIG_MAP_KEY), help: "map", line: { walk: "map", car: "map" } },
  help: { ...menu(keys.HELP_KEY), help: "help", line: { walk: "help", car: "help", fly: "help" } },
  about: { ...menu(keys.ABOUT_KEY), help: "about" },
  options: { ...menu(keys.OPTIONS_KEY), help: "options" },
  news: { ...menu(keys.CHANGELOG_KEY), help: "news" },
  minimap: { ...menu(keys.MAP_KEY), help: "minimap" },
} as const satisfies Readonly<Record<string, ActionRow>>;

export type ActionId = keyof typeof ACTIONS;
/** The actions that a part of the game may give its work to: all that are not `coming`. */
export type BuiltId = {
  [Id in ActionId]: (typeof ACTIONS)[Id] extends { readonly coming: true } ? never : Id;
}[ActionId];

/** The row with the same shape for every action. */
export const rowOf = (id: ActionId): ActionRow => ACTIONS[id];
export const ACTION_IDS = Object.keys(ACTIONS) as readonly ActionId[];

/** What a key does in a seat. */
export const actionOf = (code: string, seat: Seat): ActionId | undefined =>
  ACTION_IDS.find((id) => {
    const { codes, press, seats } = rowOf(id);
    return press !== "tap" && codes.includes(code) && seats.includes(seat);
  });
/** What a short tap of a key does. */
export const tapOf = (code: string): ActionId | undefined =>
  ACTION_IDS.find((id) => rowOf(id).press === "tap" && rowOf(id).codes.includes(code));

/** The keys of src/text/en.ts for the word on a button and for its name for screen readers. */
export interface ButtonText {
  readonly name: string;
  readonly label: string;
}
interface Spot<Button extends string = string> {
  /** The name of the button in the page (data-touch-button) and in `touched.held`. */
  readonly button: Button;
  readonly action: ActionId;
  /** The place in the grid of the group (touch.css). In a shared one the first that works shows. */
  readonly cell: string;
  readonly text: ButtonText;
  /** Larger, under the thumb. */
  readonly primary?: true;
}

const words = (key: string): ButtonText => ({
  name: `touch.${key}.name`,
  label: `touch.${key}.label`,
});
/** A button with a place of its own. */
const spot = <Button extends string>(button: Button, action: ActionId, text = words(button)) => ({
  ...{ button, action, text },
  cell: button as string,
});
const HONK = spot("honk", "honk", { name: "honk", label: "honk" });
const primary = { primary: true } as const;

/** The errand button while an errand runs, and the race button while a race runs. */
export const STOP_ERRAND = words("stop");
export const STOP_RACE = words("stopRace");
/** The door button at the tank garage (REQ-105). */
export const OPEN_GARAGE = words("garage");

/** The buttons of each touch mode in reading order; `top` is the row at the upper right. */
export const TOUCH_GROUPS = {
  walk: [
    spot("callCar", "call"),
    // The door and the crows take the place of a neighbour, so the row keeps its width.
    { ...spot("door", "use"), cell: "aside" },
    { ...spot("picnic", "picnic"), cell: "aside" },
    { ...spot("feed", "use"), cell: "play" },
    { ...spot("pogo", "pogo"), cell: "play" },
    spot("fly", "fly"),
    { ...spot("enterCar", "enter"), ...primary },
  ],
  pogo: [
    spot("pogo", "pogo", words("getOff")),
    spot("fly", "fly"),
    HONK,
    { ...spot("jump", "jump"), ...primary },
  ],
  /** The stick steers. */
  chute: [],
  inside: [{ ...spot("door", "use"), ...primary }],
  fly: [
    spot("fly", "fly", words("land")),
    HONK,
    spot("load", "load", { name: "load.water", label: "load.nowWater" }),
    spot("descend", "sink"),
    spot("ascend", "climb"),
    { ...spot("drop", "drop", { name: "drop", label: "drop" }), ...primary },
  ],
  car: [
    spot("repair", "repair"),
    HONK,
    spot("handbrake", "handbrake"),
    spot("exitCar", "enter"),
    { ...spot("paint", "paint"), cell: "context" },
    { ...spot("fire", "fire", { name: "fire", label: "fire" }), cell: "context" },
    spot("boost", "boost", { name: "boost.name", label: "boost.name" }),
    { ...spot("brake", "move"), ...primary },
    { ...spot("accelerate", "move"), ...primary },
  ],
  // In a race the errand waits, so its button makes room (REQ-099).
  top: [{ ...spot("race", "use"), cell: "errand" }, spot("errand", "use", words("accept"))],
} as const satisfies Readonly<Record<TouchMode | "top", readonly Spot[]>>;

export type TouchGroup = keyof typeof TOUCH_GROUPS;
type ButtonOf<Group extends TouchGroup> = (typeof TOUCH_GROUPS)[Group][number]["button"];
/** `run` has no button: the stick pushed far runs. */
export type TouchButton = ButtonOf<TouchGroup> | "run";
export type TouchSpot = Spot<TouchButton>;

export const spotsOf = (group: TouchGroup): readonly TouchSpot[] => TOUCH_GROUPS[group];
const BUTTONS = new Map<TouchButton, ActionId>([
  ["run", "run"],
  ...(Object.keys(TOUCH_GROUPS) as TouchGroup[]).flatMap((group) =>
    spotsOf(group).map(({ button, action }) => [button, action] as const),
  ),
]);
export const actionOfButton = (button: TouchButton) => BUTTONS.get(button) as ActionId;
