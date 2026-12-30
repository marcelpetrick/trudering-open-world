// SPDX-License-Identifier: GPL-3.0-or-later
import type { CarInput } from "../car/physics";
import { ACTIVATE, HELP_KEY, TAB } from "../input/keys";
import { ownKeys } from "../input/keyStore";
import { STANDARD_KEYS, placesOf, type Keys, type OwnId } from "../input/keyTable";
import type { Actions } from "./actions";
import type { MoveInput } from "./walker";

/** Below this speed (m/s) the brake key drives the other way instead of braking. */
const STANDSTILL = 0.1;

/** The keys that the game reads; the menus and the sound read theirs, but the help opens here too. */
const gameKeys = (keys: Keys) => [
  ...new Set([...placesOf("alone").flatMap((place) => keys.at(place)), HELP_KEY]),
];
/** Every standard key code of the game; the help table must list each one (src/ui/controls.ts). */
export const GAME_KEY_CODES: readonly string[] = gameKeys(STANDARD_KEYS);

/** Touch controls (REQ-015): the stick (x right, y down, length up to 1) and held buttons. */
export interface TouchInput {
  readonly stick: Readonly<{ x: number; y: number }>;
  readonly held: ReadonlySet<string>;
}

export const NO_TOUCH: TouchInput = Object.freeze({
  stick: Object.freeze({ x: 0, y: 0 }),
  held: new Set<string>(),
});

/** REQ-104: whose keys and touch controls are read: a player (src/players/player.ts). */
export interface KeyHolder {
  readonly actions: Pick<Actions, "pressed" | "touched">;
}

const clampUnit = (value: number) => Math.min(1, Math.max(-1, value));

/**
 * True while a key of the action is down, one that the player chose or a standard one (REQ-106), or
 * while the race says so by its name (REQ-104).
 */
const any = (pressed: ReadonlySet<string>, id: OwnId) =>
  pressed.has(id) ||
  ownKeys()
    .keysOf("alone", id)
    .some((code) => pressed.has(code));

/** True for keys the game handles, so the page does not scroll on them. */
export function isGameKey(code: string): boolean {
  return gameKeys(ownKeys()).includes(code);
}

export function isMoveKey(code: string): boolean {
  return (["forward", "back", "left", "right"] as const).some((way) =>
    ownKeys().keysOf("alone", way).includes(code),
  );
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
 * Turns the pressed key codes (KeyboardEvent.code) and the touch stick of a player into a movement
 * request. The stick is analog; the walker caps a sum longer than 1 at full speed.
 */
export function moveInput({ actions: { pressed, touched: touch } }: KeyHolder): MoveInput {
  return {
    forward: Number(any(pressed, "forward")) - Number(any(pressed, "back")) - touch.stick.y,
    strafe: Number(any(pressed, "right")) - Number(any(pressed, "left")) + touch.stick.x,
    run: any(pressed, "run") || touch.held.has("run"),
  };
}

/** True while R or the touch repair button is held (REQ-030). */
export function repairPressed({ actions: { pressed, touched: touch } }: KeyHolder): boolean {
  return any(pressed, "repair") || touch.held.has("repair");
}

/** True while Q is held: from a vehicle the player looks straight back (REQ-061). */
export function looksBack({ actions: { pressed } }: KeyHolder): boolean {
  return any(pressed, "lookBack");
}

/** True while Space or the touch Jump button is held: charges the pogo jump (REQ-047). */
export function jumpHeld({ actions: { pressed, touched: touch } }: KeyHolder): boolean {
  return any(pressed, "jump") || touch.held.has("jump");
}

/** The airplane (REQ-057): 1 rises, -1 sinks (Space and C, or the touch up and down buttons). */
export function flyRise({ actions: { pressed, touched: touch } }: KeyHolder): number {
  return (
    Number(any(pressed, "climb") || touch.held.has("ascend")) -
    Number(any(pressed, "sink") || touch.held.has("descend"))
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
  if (code === TAB) return { navigating: true, toPage: false };
  const toPage = navigating && onControl && ACTIVATE.some((key) => key === code);
  return { navigating: toPage || (navigating && !isGameKey(code)), toPage };
}

/**
 * Turns the pressed keys and the touch controls into car input. A or the stick to the left
 * steers left (positive steer turns towards +x). A key or pedal against the direction of
 * travel brakes; at a standstill it drives that way. The gas pedal counts as W, the brake
 * pedal as S.
 */
export function carInput(
  { actions: { pressed, touched } }: KeyHolder,
  speed: number,
  touch: TouchInput = touched,
): CarInput {
  const pedal =
    Number(any(pressed, "forward") || touch.held.has("accelerate")) -
    Number(any(pressed, "back") || touch.held.has("brake"));
  const brake = pedal * speed < 0 && Math.abs(speed) > STANDSTILL;
  return {
    throttle: brake ? 0 : pedal,
    steer: clampUnit(Number(any(pressed, "left")) - Number(any(pressed, "right")) - touch.stick.x),
    brake,
    handbrake: any(pressed, "handbrake") || touch.held.has("handbrake"),
  };
}
