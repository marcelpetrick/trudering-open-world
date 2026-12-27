// SPDX-License-Identifier: GPL-3.0-or-later
// The one table of controls (REQ-048, REQ-050, REQ-052 to REQ-055). The help overlay (help.ts), the HUD hint line
// (game/mode.ts) and the README controls tables all read it; unit tests keep it complete
// against the key handlers (game/input.ts, audio/settings.ts) and the README.
import type { Mode } from "../game/mode";
import { CROW_RULE, DOOR_RULE } from "../inside/doorKey";

export interface ControlRow {
  /** The key label shown to the player. */
  readonly keys: string;
  /** KeyboardEvent.code values this row covers; empty for the mouse. */
  readonly codes: readonly string[];
  /** What it does, per mode; a missing mode means nothing happens there. */
  readonly does: Readonly<Partial<Record<Mode, string>>>;
  /** Short text for the HUD hint line, per mode. */
  readonly hud?: Readonly<Partial<Record<Mode, string>>>;
}

/** Rows in HUD order. A new key code in game/input.ts needs a row here: a unit test checks it. */
export const CONTROL_ROWS: readonly ControlRow[] = [
  {
    keys: "W S ↑ ↓",
    codes: ["KeyW", "KeyS", "ArrowUp", "ArrowDown"],
    does: {
      walk: "walk forwards and backwards",
      car: "accelerate, brake and reverse",
      fly: "fly forwards and backwards",
    },
    hud: { walk: "WASD walk", car: "W/S drive", fly: "WASD fly" },
  },
  {
    keys: "S twice",
    codes: [],
    does: { walk: "call your car: it drives up to you" },
  },
  {
    keys: "A D ← →",
    codes: ["KeyA", "KeyD", "ArrowLeft", "ArrowRight"],
    does: { walk: "step left and right", car: "steer", fly: "turn left and right" },
    hud: { car: "A/D steer" },
  },
  {
    keys: "Shift",
    codes: ["ShiftLeft", "ShiftRight"],
    does: { walk: "run; on the pogo stick: bounce faster", fly: "fly faster" },
    hud: { walk: "Shift run", fly: "Shift faster" },
  },
  {
    keys: "Mouse drag, wheel",
    codes: [],
    does: { walk: "look around, zoom", fly: "look around, zoom" },
    hud: { walk: "drag to look", fly: "drag to look" },
  },
  {
    keys: "Space",
    codes: ["Space"],
    does: {
      walk: "on the pogo stick: hold to charge a big jump",
      car: "handbrake",
      fly: "climb (hold)",
    },
    hud: { car: "Space handbrake", fly: "Space up" },
  },
  {
    keys: "R (hold)",
    codes: ["KeyR"],
    does: { walk: "repair the car within 3 m", car: "repair the car, +10 % per second" },
    hud: { car: "R repair" },
  },
  {
    keys: "F or Enter",
    codes: ["KeyF", "Enter", "NumpadEnter"],
    does: { walk: "get in (within 3 m of the car, also from the pogo stick)", car: "get out" },
    hud: { walk: "F car", car: "F leave" },
  },
  {
    keys: "G",
    codes: ["KeyG"],
    does: {
      walk: "choose the red car, the buggy or the tank, and its colour (while it stands)",
      car: "choose the red car, the buggy or the tank, and its colour (while it stands)",
      fly: "choose the red car, the buggy or the tank, and its colour (while it stands)",
    },
    hud: { walk: "G vehicles", car: "G vehicles" },
  },
  {
    keys: "J",
    codes: ["KeyJ"],
    does: { walk: "get on or off the pogo stick" },
    hud: { walk: "J pogo" },
  },
  {
    keys: "P",
    codes: ["KeyP"],
    does: { walk: "set up or pack away a picnic (gets off the pogo stick first)" },
    hud: { walk: "P picnic" },
  },
  {
    keys: "E",
    codes: ["KeyE"],
    does: {
      // One rule for all meanings (REQ-065, REQ-070, A-64): src/inside/doorKey.ts.
      walk: `accept the offered errand; press it twice within 3 s to stop the running errand; when the errand is done, it closes the result; ${DOOR_RULE}; ${CROW_RULE}`,
      car: "accept the offered errand; press it twice within 3 s to stop the running errand; when the errand is done, it closes the result",
      fly: "press it twice within 3 s to stop the running errand; when the errand is done, it closes the result",
    },
  },
  {
    keys: "C",
    codes: ["KeyC"],
    does: { car: "paint the car at a car repair shop", fly: "sink (hold)" },
    hud: { fly: "C down" },
  },
  {
    keys: "V",
    codes: ["KeyV"],
    does: {
      walk: "start the toy airplane",
      car: "start the toy airplane",
      fly: "leave the airplane on foot: beside it on the ground, with a parachute from the air",
    },
    hud: { walk: "V fly", car: "V fly", fly: "V land" },
  },
  {
    keys: "U",
    codes: ["KeyU"],
    does: { walk: "sound off and on", car: "sound off and on", fly: "sound off and on" },
  },
  {
    keys: "M",
    codes: ["KeyM"],
    does: {
      walk: "show or hide the big map with the route; a click on it sets your goal",
      car: "show or hide the big map with the route; a click on it sets your goal",
      fly: "show or hide the big map with the route; a click on it sets your goal",
    },
    hud: { walk: "M map", car: "M map" },
  },
  {
    keys: "H or Esc",
    codes: ["KeyH"],
    does: {
      walk: "show or hide this help",
      car: "show or hide this help",
      fly: "show or hide this help",
    },
    hud: { walk: "H help", car: "H help", fly: "H help" },
  },
  {
    keys: "I",
    codes: ["KeyI"],
    does: {
      walk: "show or hide About: who made the game, the project link and the libraries",
      car: "show or hide About: who made the game, the project link and the libraries",
      fly: "show or hide About: who made the game, the project link and the libraries",
    },
  },
  {
    keys: "O",
    codes: ["KeyO"],
    does: {
      walk: "show or hide the options: text size, car damage, police chases, the arrest scene, the turning map, the speedometer and the technical details",
      car: "show or hide the options: text size, car damage, police chases, the arrest scene, the turning map, the speedometer and the technical details",
      fly: "show or hide the options: text size, car damage, police chases, the arrest scene, the turning map, the speedometer and the technical details",
    },
  },
  {
    keys: "L",
    codes: ["KeyL"],
    does: {
      walk: "show or hide What's new: every release with its date and time",
      car: "show or hide What's new: every release with its date and time",
      fly: "show or hide What's new: every release with its date and time",
    },
  },
  {
    keys: "N",
    codes: ["KeyN"],
    does: {
      walk: "show or hide the map of the streets around you",
      car: "show or hide the map of the streets around you",
      fly: "show or hide the map of the streets around you",
    },
  },
];

export interface TouchRow {
  readonly gesture: string;
  readonly effect: string;
}

export const TOUCH_ROWS: readonly TouchRow[] = [
  {
    gesture: "Stick on the left",
    effect: "walk, steer or fly; push it far to run or to fly faster",
  },
  { gesture: "Drag on the right", effect: "look around" },
  { gesture: "Pinch", effect: "zoom" },
  {
    gesture: "Walk buttons",
    effect: "Car (get in), Call car (when the car is farther than 8 m), Fly, Picnic, Pogo",
  },
  { gesture: "Pogo buttons", effect: "Jump (hold for a big jump), Walk (get off)" },
  {
    gesture: "Car buttons",
    effect: "Gas, Brake, Handbrake, Exit, Fix (hold to repair), Paint (at a car repair shop)",
  },
  { gesture: "Fly buttons", effect: "▲ and ▼ fly up and down, Walk leaves the airplane on foot" },
  {
    gesture: "Errand button",
    effect: "accept the offered errand; Stop, tapped twice within 3 s, ends the running one",
  },
  {
    gesture: "Door button",
    effect: "at a house door you face: go in, or out again; it stands in the place of Picnic",
  },
  {
    gesture: "Feed button",
    effect: "on the sports ground: throw peanuts to the crows; it stands in the place of Pogo",
  },
  { gesture: "Map button", effect: "show or hide the map of the streets around you" },
  {
    gesture: "Tap on the map",
    effect: "open the big map with the route; drag and pinch it, and tap a place to set your goal",
  },
  {
    gesture: "⚙ button",
    effect:
      "look sensitivity, button opacity, sound and vibration; Vehicles opens the choice of the vehicle and its colour; Game options opens the options: text size, car damage, police chases, the arrest scene, the turning map, the speedometer and the technical details",
  },
  {
    gesture: "? button",
    effect:
      "show or hide this help; its About button shows who made the game, its Map button opens the big map, its Vehicles button opens the choice of the vehicle, its Options button opens the options, its What's new button lists the releases",
  },
];

export interface SettingRow {
  readonly setting: string;
  readonly effect: string;
}

export const SETTING_ROWS: readonly SettingRow[] = [
  {
    setting: "?quality=low",
    effect: "a flat sky and simpler light for slow devices; the browser remembers it",
  },
  {
    setting: "?quality=high",
    effect:
      "sky dome, sky light and ground detail; the browser remembers it; with no choice, desktops get high and phones low",
  },
];

/** The HUD hint line of a mode, for example "WASD walk · Shift run · … · H help". */
export function hudHint(mode: Mode): string {
  return CONTROL_ROWS.flatMap((row) => row.hud?.[mode] ?? []).join(" · ");
}

/** One table row; an empty value leaves a single space between its pipes. */
const cells = (...values: readonly string[]) =>
  `|${values.map((value) => (value ? ` ${value} ` : " ")).join("|")}|`;

/** The three controls tables of the README (Controls section), without a trailing newline. */
export function controlsMarkdown(): string {
  const keys = CONTROL_ROWS.map((row) =>
    cells(row.keys, row.does.walk ?? "", row.does.car ?? "", row.does.fly ?? ""),
  );
  const touch = TOUCH_ROWS.map((row) => cells(row.gesture, row.effect));
  const settings = SETTING_ROWS.map((row) => cells(row.setting, row.effect));
  return [
    "| Key | Walking | Driving | Flying |",
    "|---|---|---|---|",
    ...keys,
    "",
    "| Touch | What it does |",
    "|---|---|",
    ...touch,
    "",
    "| Setting | What it does |",
    "|---|---|",
    ...settings,
  ].join("\n");
}
