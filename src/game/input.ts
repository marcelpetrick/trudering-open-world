// SPDX-License-Identifier: GPL-3.0-or-later
import type { CarInput } from "../car/physics";
import { ACTIONS, ACTION_IDS, WAYS, rowOf } from "./actionTable";
import type { MoveInput } from "./walker";

/** Shows or hides the help overlay (REQ-048). Esc closes it too, by the dialog itself. */
export const [HELP_KEY] = ACTIONS.help.codes;
/** Opens the paint shop while the car stands at a car repair shop (REQ-050). */
export const [PAINT_KEY] = ACTIONS.paint.codes;
/** Keys that press a focused button or link. */
const ACTIVATE = ["Enter", "NumpadEnter", "Space"];
/** Below this speed (m/s) the brake key drives the other way instead of braking. */
const STANDSTILL = 0.1;

const MOVE_KEYS: ReadonlySet<string> = new Set(Object.values(WAYS).flat());

/** The menus and the sound read their own keys; the help opens from the game too. */
const GAME_KEYS = new Set([
  ...ACTION_IDS.map(rowOf).flatMap(({ codes, press, coming }) =>
    press === "menu" || coming ? [] : codes,
  ),
  HELP_KEY,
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

const any = (pressed: ReadonlySet<string>, codes: readonly string[]) =>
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
    forward: Number(any(pressed, WAYS.forward)) - Number(any(pressed, WAYS.back)) - touch.stick.y,
    strafe: Number(any(pressed, WAYS.right)) - Number(any(pressed, WAYS.left)) + touch.stick.x,
    run: any(pressed, ACTIONS.run.codes) || touch.held.has("run"),
  };
}

/** True while R or the touch repair button is held (REQ-030). */
export function repairPressed(pressed: ReadonlySet<string>, touch: TouchInput = NO_TOUCH): boolean {
  return any(pressed, ACTIONS.repair.codes) || touch.held.has("repair");
}

/** True while Q is held: from a vehicle the player looks straight back (REQ-061). */
export function looksBack(pressed: ReadonlySet<string>): boolean {
  return any(pressed, ACTIONS.back.codes);
}

/** True while Space or the touch Jump button is held: charges the pogo jump (REQ-047). */
export function jumpHeld(pressed: ReadonlySet<string>, touch: TouchInput = NO_TOUCH): boolean {
  return any(pressed, ACTIONS.jump.codes) || touch.held.has("jump");
}

/** The airplane (REQ-057): 1 rises, -1 sinks (Space and C, or the touch up and down buttons). */
export function flyRise(pressed: ReadonlySet<string>, touch: TouchInput = NO_TOUCH): number {
  return (
    Number(any(pressed, ACTIONS.climb.codes) || touch.held.has("ascend")) -
    Number(any(pressed, ACTIONS.sink.codes) || touch.held.has("descend"))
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
    Number(any(pressed, WAYS.forward) || touch.held.has("accelerate")) -
    Number(any(pressed, WAYS.back) || touch.held.has("brake"));
  const brake = pedal * speed < 0 && Math.abs(speed) > STANDSTILL;
  return {
    throttle: brake ? 0 : pedal,
    steer: clampUnit(
      Number(any(pressed, WAYS.left)) - Number(any(pressed, WAYS.right)) - touch.stick.x,
    ),
    brake,
    handbrake: any(pressed, ACTIONS.handbrake.codes) || touch.held.has("handbrake"),
  };
}
