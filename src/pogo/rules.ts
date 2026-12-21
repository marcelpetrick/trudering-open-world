// SPDX-License-Identifier: GPL-3.0-or-later
/** When J gets on or off the pogo stick, and which touch buttons show (REQ-047). */
import type { Mode } from "../game/mode";
import type { TouchMode } from "../touch/core";

/**
 * J on foot gets on the stick, or off it again. It does not get on while a picnic is out
 * (P or a move key packs it up first). In the car and the fly view J changes nothing.
 */
export function pressPogo(on: boolean, view: Mode, picnicIdle: boolean): boolean {
  if (view !== "walk") return on;
  return !on && picnicIdle;
}

/** The touch button set: the pogo set while on the stick on foot, else the mode's own set. */
export function touchView(view: Mode, on: boolean): TouchMode {
  return on && view === "walk" ? "pogo" : view;
}
