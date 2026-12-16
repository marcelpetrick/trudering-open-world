// SPDX-License-Identifier: GPL-3.0-or-later
import type { CarInput } from "../car/physics";
import type { MoveInput } from "./walker";

const FORWARD = ["KeyW", "ArrowUp"];
const BACK = ["KeyS", "ArrowDown"];
const LEFT = ["KeyA", "ArrowLeft"];
const RIGHT = ["KeyD", "ArrowRight"];
const RUN = ["ShiftLeft", "ShiftRight"];
const HANDBRAKE = ["Space"];
/** Get in and out of the car. */
const USE = ["KeyF", "Enter", "NumpadEnter"];
/** Toggles the fly camera (debug view). */
export const FLY_KEY = "KeyV";
/** Held to repair the car (REQ-030). */
export const REPAIR_KEY = "KeyR";
/** Keys that press a focused button or link. */
const ACTIVATE = ["Enter", "NumpadEnter", "Space"];
/** Below this speed (m/s) the brake key drives the other way instead of braking. */
const STANDSTILL = 0.1;

const GAME_KEYS = new Set([
  ...FORWARD,
  ...BACK,
  ...LEFT,
  ...RIGHT,
  ...RUN,
  ...HANDBRAKE,
  ...USE,
  FLY_KEY,
  REPAIR_KEY,
]);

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

/**
 * Tab starts keyboard navigation of the page's buttons; any other game key ends it. While
 * navigating, Enter and Space on a focused button or link press it (toPage) instead of
 * playing. So Space and Enter drive again once focus stays on the Sources button by accident.
 */
export function routeKey(
  navigating: boolean,
  code: string,
  onControl: boolean,
): { navigating: boolean; toPage: boolean } {
  if (code === "Tab") return { navigating: true, toPage: false };
  const toPage = navigating && onControl && ACTIVATE.includes(code);
  return { navigating: toPage || (navigating && !isGameKey(code)), toPage };
}

/** True for the keys that get in or out of the car. */
export function isUseKey(code: string): boolean {
  return USE.includes(code);
}

/**
 * Turns the pressed keys into car input. A steers left (positive steer turns towards +x).
 * A key against the direction of travel brakes; at a standstill it drives that way.
 */
export function carInput(pressed: ReadonlySet<string>, speed: number): CarInput {
  const pedal = Number(any(pressed, FORWARD)) - Number(any(pressed, BACK));
  const brake = pedal * speed < 0 && Math.abs(speed) > STANDSTILL;
  return {
    throttle: brake ? 0 : pedal,
    steer: Number(any(pressed, LEFT)) - Number(any(pressed, RIGHT)),
    brake,
    handbrake: any(pressed, HANDBRAKE),
  };
}
