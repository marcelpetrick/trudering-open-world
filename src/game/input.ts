// SPDX-License-Identifier: GPL-3.0-or-later
import type { MoveInput } from "./walker";

const FORWARD = ["KeyW", "ArrowUp"];
const BACK = ["KeyS", "ArrowDown"];
const LEFT = ["KeyA", "ArrowLeft"];
const RIGHT = ["KeyD", "ArrowRight"];
const RUN = ["ShiftLeft", "ShiftRight"];
/** Toggles the fly camera (debug view). */
export const FLY_KEY = "KeyV";

const GAME_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, ...RUN, FLY_KEY]);

const any = (pressed: ReadonlySet<string>, codes: string[]) =>
  codes.some((code) => pressed.has(code));

/** True for keys the game handles, so the page does not scroll on them. */
export function isGameKey(code: string): boolean {
  return GAME_KEYS.has(code);
}

/** Turns the pressed key codes (KeyboardEvent.code) into a movement request. */
export function moveInput(pressed: ReadonlySet<string>): MoveInput {
  return {
    forward: Number(any(pressed, FORWARD)) - Number(any(pressed, BACK)),
    strafe: Number(any(pressed, RIGHT)) - Number(any(pressed, LEFT)),
    run: any(pressed, RUN),
  };
}
