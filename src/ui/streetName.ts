// SPDX-License-Identifier: GPL-3.0-or-later
// The street name in the HUD (REQ-016). The lookup is in src/signs/streetLookup.ts.
import type { ModeState } from "../game/mode";

export interface Position {
  readonly x: number;
  readonly z: number;
}

/** The text holder of the HUD line: an element in the page, any object in the tests. */
export interface TextLabel {
  textContent: string | null;
}

/** The street name follows the airplane in the air, else the car while driving or the walker. */
export function streetFocus(
  ground: ModeState["ground"],
  walker: Position,
  car: Position,
  plane: Position | undefined,
): Position {
  return plane ?? (ground === "car" ? car : walker);
}

/** Writes the name, or clears the line when no named road is near. */
export function showStreetName(label: TextLabel, name: string | null): void {
  const text = name ?? "";
  if (label.textContent !== text) label.textContent = text;
}
