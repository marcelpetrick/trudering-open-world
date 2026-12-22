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
/** Starts and lands the toy airplane (REQ-057). */
export const FLY_KEY = "KeyV";
/** Sets up or packs away a picnic on foot (REQ-035). */
export const PICNIC_KEY = "KeyP";
/** Gets on and off the pogo stick on foot (REQ-047). */
export const POGO_KEY = "KeyJ";
/** Held to repair the car (REQ-030). */
export const REPAIR_KEY = "KeyR";
/** Shows or hides the help overlay (REQ-048). Esc closes it too, by the dialog itself. */
export const HELP_KEY = "KeyH";
/** Accepts the offered errand; twice within 3 s it stops the running one (REQ-050). */
export const ERRAND_KEY = "KeyE";
/** Opens the paint shop while the car stands at a car repair shop (REQ-050); sinks in fly. */
export const PAINT_KEY = "KeyC";
/** Keys that press a focused button or link. */
const ACTIVATE = ["Enter", "NumpadEnter", "Space"];
/** Below this speed (m/s) the brake key drives the other way instead of braking. */
const STANDSTILL = 0.1;

const MOVE_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT]);

const GAME_KEYS = new Set([
  ...MOVE_KEYS,
  ...RUN,
  ...HANDBRAKE,
  ...USE,
  FLY_KEY,
  PICNIC_KEY,
  POGO_KEY,
  REPAIR_KEY,
  HELP_KEY,
  ERRAND_KEY,
  PAINT_KEY,
]);

/** Every key code the game handles; the help table must list each one (src/ui/controls.ts). */
export const GAME_KEY_CODES: readonly string[] = [...GAME_KEYS];

/** Touch controls (REQ-015): the stick (x right, y down, length up to 1) and held buttons. */
export interface TouchInput {
  readonly stick: Readonly<{ x: number; y: number }>;
  readonly held: ReadonlySet<string>;
}

export const NO_TOUCH: TouchInput = Object.freeze({
  stick: Object.freeze({ x: 0, y: 0 }),
  held: new Set<string>(),
});

const clampUnit = (value: number) => Math.min(1, Math.max(-1, value));

const any = (pressed: ReadonlySet<string>, codes: string[]) =>
  codes.some((code) => pressed.has(code));

/** True for keys the game handles, so the page does not scroll on them. */
export function isGameKey(code: string): boolean {
  return GAME_KEYS.has(code);
}

export function isMoveKey(code: string): boolean {
  return MOVE_KEYS.has(code);
}

/** A plain press of H (no repeat, no modifier: Ctrl+H and Cmd+H belong to the browser). */
export function isHelpToggle(key: {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return key.code === HELP_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}

/**
 * Turns the pressed key codes (KeyboardEvent.code) and the touch stick into a movement
 * request. The stick is analog; the walker caps a sum longer than 1 at full speed.
 */
export function moveInput(pressed: ReadonlySet<string>, touch: TouchInput = NO_TOUCH): MoveInput {
  return {
    forward: Number(any(pressed, FORWARD)) - Number(any(pressed, BACK)) - touch.stick.y,
    strafe: Number(any(pressed, RIGHT)) - Number(any(pressed, LEFT)) + touch.stick.x,
    run: any(pressed, RUN) || touch.held.has("run"),
  };
}

/** True while R or the touch repair button is held (REQ-030). */
export function repairPressed(pressed: ReadonlySet<string>, touch: TouchInput = NO_TOUCH): boolean {
  return pressed.has(REPAIR_KEY) || touch.held.has("repair");
}

/** True while Space or the touch Jump button is held: charges the pogo jump (REQ-047). */
export function jumpHeld(pressed: ReadonlySet<string>, touch: TouchInput = NO_TOUCH): boolean {
  return pressed.has("Space") || touch.held.has("jump");
}

/** The airplane (REQ-057): 1 rises, -1 sinks (Space and C, or the touch up and down buttons). */
export function flyRise(pressed: ReadonlySet<string>, touch: TouchInput = NO_TOUCH): number {
  return (
    Number(pressed.has("Space") || touch.held.has("ascend")) -
    Number(pressed.has(PAINT_KEY) || touch.held.has("descend"))
  );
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
 * Turns the pressed keys and the touch controls into car input. A or the stick to the left
 * steers left (positive steer turns towards +x). A key or pedal against the direction of
 * travel brakes; at a standstill it drives that way. The gas pedal counts as W, the brake
 * pedal as S.
 */
export function carInput(
  pressed: ReadonlySet<string>,
  speed: number,
  touch: TouchInput = NO_TOUCH,
): CarInput {
  const pedal =
    Number(any(pressed, FORWARD) || touch.held.has("accelerate")) -
    Number(any(pressed, BACK) || touch.held.has("brake"));
  const brake = pedal * speed < 0 && Math.abs(speed) > STANDSTILL;
  return {
    throttle: brake ? 0 : pedal,
    steer: clampUnit(Number(any(pressed, LEFT)) - Number(any(pressed, RIGHT)) - touch.stick.x),
    brake,
    handbrake: any(pressed, HANDBRAKE) || touch.held.has("handbrake"),
  };
}
