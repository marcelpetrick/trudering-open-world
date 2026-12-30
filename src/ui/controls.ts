// SPDX-License-Identifier: GPL-3.0-or-later
// The keys of the game (REQ-048, REQ-050, REQ-052 to REQ-055), one row for each key of the help, made
// from the table of the actions (src/game/actionTable.ts). The line of keys in the HUD reads them
// here; what they do is in src/text/enMenus.ts, and helpTables.ts puts both together for the help and
// the README. Unit tests keep them complete against the key handlers and the README.
import type { VehicleId } from "../car/spec";
import { ACTION_IDS, SEATS, rowOf, type ActionRow } from "../game/actionTable";
import type { Mode } from "../game/mode";
import type { Seat } from "../game/play";
import type { en } from "../text/en";

/** An entry of the line of keys; src/text has its words, and keyLine.ts its key cap. */
export type LineEntry = keyof (typeof en)["line"];

export interface KeyRow {
  /** The row with its words in the help. */
  readonly id: ActionRow["help"];
  /** KeyboardEvent.code values this row covers; empty for the mouse. */
  readonly codes: readonly string[];
  /** The columns of the help where the key does something. */
  readonly modes: readonly Mode[];
  /** Its entry in the line of keys, per mode. */
  readonly hud?: ActionRow["line"];
}

const FEET: readonly Seat[] = ["walk", "pogo", "chute", "inside"];
/** The column of the help for a seat. */
export const modeOf = (seat: Seat): Mode =>
  seat === "fly" ? seat : FEET.includes(seat) ? "walk" : "car";

/** Rows in HUD order: that of the first action with the key. */
export const KEY_ROWS: readonly KeyRow[] = (() => {
  const actions = ACTION_IDS.map(rowOf).filter(({ coming }) => !coming);
  return [...new Set(actions.map(({ help }) => help))].map((id) => {
    const same = actions.filter(({ help }) => help === id);
    const seats = same.flatMap((row) => row.seats);
    const hud = Object.assign({}, ...same.map(({ line }) => line)) as NonNullable<KeyRow["hud"]>;
    return {
      ...{ id, codes: [...new Set(same.flatMap(({ codes }) => codes))] },
      modes: [...new Set(SEATS.filter((seat) => seats.includes(seat)).map(modeOf))],
      ...(Object.keys(hud).length > 0 && { hud }),
    };
  });
})();

/** The entries of what the player can do there, in the order of the rows. */
const inOrder = (mode: Mode, seat: Seat) =>
  KEY_ROWS.flatMap(({ id }) => {
    const rows = ACTION_IDS.map(rowOf).filter(({ help, coming }) => help === id && !coming);
    return rows.find((row) => row.seats.includes(seat) && row.line?.[mode])?.line?.[mode] ?? [];
  });
/** The line of keys at the wheel: only the tank fires. */
export const driveLine = (vehicle: VehicleId): readonly LineEntry[] => inOrder("car", vehicle);
/** The line of keys in each state; `page` shows while the world loads. */
export const KEY_LINES = {
  walk: inOrder("walk", "walk"),
  fly: inOrder("fly", "fly"),
  pogo: ["hop", "bounce", "jump", "getOff", "enter", "vehicles", "picnic", "fly", "help"],
  inside: ["walk", "run", "look", "goOut", "map", "sound", "help"],
  page: ["walk", "run", "look", "enter", "fly", "help"],
} as const satisfies Readonly<Record<string, readonly LineEntry[]>>;
