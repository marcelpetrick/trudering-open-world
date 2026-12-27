// SPDX-License-Identifier: GPL-3.0-or-later
// The keys of the game (REQ-048, REQ-050, REQ-052 to REQ-055), one row for each use. The line of
// keys in the HUD reads them here; what they do is in src/text/enMenus.ts, and helpTables.ts puts
// both together for the help and the README. Unit tests keep the table complete against the key
// handlers (game/input.ts, audio/settings.ts) and the README.
import type { Mode } from "../game/mode";
import type { en } from "../text/en";
import type { enMenus } from "../text/enMenus";

/** An entry of the line of keys; src/text has its key cap and its words. */
export type LineEntry = keyof (typeof en)["line"];

export interface KeyRow {
  /** The row with its words in the help. */
  readonly id: keyof (typeof enMenus)["help"]["rows"];
  /** KeyboardEvent.code values this row covers; empty for the mouse. */
  readonly codes: readonly string[];
  /** Its entry in the line of keys, per mode. */
  readonly hud?: Readonly<Partial<Record<Mode, LineEntry>>>;
}

/** Rows in HUD order. A new key code in game/input.ts needs a row here: a unit test checks it. */
export const KEY_ROWS: readonly KeyRow[] = [
  {
    id: "move",
    codes: ["KeyW", "KeyS", "ArrowUp", "ArrowDown"],
    hud: { walk: "walk", car: "drive", fly: "flight" },
  },
  { id: "call", codes: [] },
  { id: "turn", codes: ["KeyA", "KeyD", "ArrowLeft", "ArrowRight"], hud: { car: "steer" } },
  { id: "run", codes: ["ShiftLeft", "ShiftRight"], hud: { walk: "run", fly: "faster" } },
  { id: "look", codes: [], hud: { walk: "look", fly: "look" } },
  { id: "jump", codes: ["Space"], hud: { car: "handbrake", fly: "climb" } },
  { id: "repair", codes: ["KeyR"], hud: { car: "repair" } },
  { id: "enter", codes: ["KeyF", "Enter", "NumpadEnter"], hud: { walk: "enter", car: "leave" } },
  { id: "vehicles", codes: ["KeyG"], hud: { walk: "vehicles", car: "vehicles" } },
  { id: "pogo", codes: ["KeyJ"], hud: { walk: "pogo" } },
  { id: "picnic", codes: ["KeyP"], hud: { walk: "picnic" } },
  { id: "errand", codes: ["KeyE"] },
  { id: "paint", codes: ["KeyC"], hud: { fly: "sink" } },
  { id: "plane", codes: ["KeyV"], hud: { walk: "fly", car: "fly", fly: "land" } },
  { id: "sound", codes: ["KeyU"] },
  { id: "map", codes: ["KeyM"], hud: { walk: "map", car: "map" } },
  { id: "help", codes: ["KeyH"], hud: { walk: "help", car: "help", fly: "help" } },
  { id: "about", codes: ["KeyI"] },
  { id: "options", codes: ["KeyO"] },
  { id: "news", codes: ["KeyL"] },
  { id: "minimap", codes: ["KeyN"] },
];

const inOrder = (mode: Mode) => KEY_ROWS.flatMap((row) => row.hud?.[mode] ?? []);
/** The line of keys in each state; `page` shows while the world loads. */
export const KEY_LINES = {
  walk: inOrder("walk"),
  car: inOrder("car"),
  fly: inOrder("fly"),
  pogo: ["hop", "bounce", "jump", "getOff", "enter", "vehicles", "picnic", "fly", "help"],
  inside: ["walk", "run", "look", "goOut", "map", "sound", "help"],
  page: ["walk", "run", "look", "enter", "fly", "help"],
} as const satisfies Readonly<Record<string, readonly LineEntry[]>>;
