// SPDX-License-Identifier: GPL-3.0-or-later
import { isGameKey } from "../game/input";

/**
 * The button set shown: "pogo" is walking on the pogo stick (REQ-047), "chute" under the parachute
 * (REQ-071), where the stick steers, and "inside" in a house (REQ-065).
 */
export type TouchMode = "walk" | "pogo" | "chute" | "inside" | "car" | "fly";

/** True where the stick walks: a short push is gentle, a far push runs. */
export function afoot(mode: TouchMode): boolean {
  return mode !== "car" && mode !== "fly";
}
export type TouchDisplayMode = "Auto" | "Touch" | "Keyboard";
export type InputMode = "touch" | "keyboard";
export type StickVector = Readonly<{ x: number; y: number }>;
export type LookDelta = Readonly<{ yaw: number; pitch: number }>;

export const STICK_RADIUS = 56;
export const ZERO_STICK: StickVector = Object.freeze({ x: 0, y: 0 });
const DEAD_ZONE = 0.12;
/** Past this share of the stick radius the walker runs (REQ-015). */
const RUN_SHARE = 0.9;
/** The stick takes touches on the left part of the screen, the look drag the rest. */
export const MOVE_SHARE = 0.45;
/** Space between the controls and the HUD or other controls, in CSS px. */
const GAP = 12;
/** Wheel units per natural-log step of the pinch distance, matching orbitZoom's rate. */
const PINCH_RATE = 1000;
const LOOK_RATE = 0.005;
const MAX_PITCH = (80 * Math.PI) / 180;

export function touchEnabled(
  display: TouchDisplayMode,
  lastInput: InputMode | undefined,
  coarse: boolean,
): boolean {
  if (display !== "Auto") return display === "Touch";
  return lastInput === undefined ? coarse : lastInput === "touch";
}

export function switchesToKeyboard(
  {
    code,
    altKey,
    ctrlKey,
    metaKey,
  }: Pick<KeyboardEvent, "code" | "altKey" | "ctrlKey" | "metaKey">,
  inInterface: boolean,
): boolean {
  // Shift also starts reverse tab navigation. A movement key still switches input when held with Shift.
  return (
    !inInterface &&
    !altKey &&
    !ctrlKey &&
    !metaKey &&
    code !== "ShiftLeft" &&
    code !== "ShiftRight" &&
    isGameKey(code)
  );
}

/** The kinds of control in the touch overlay that can have the keyboard focus. */
export type FocusControl = "button" | "checkbox" | "range";

/** The game keys that work the focused control itself; the game gets all others. */
const CONTROL_KEYS: Readonly<Record<FocusControl, readonly string[]>> = {
  button: ["Space", "Enter", "NumpadEnter"],
  checkbox: ["Space"],
  range: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
};

export function controlKeeps(control: FocusControl, code: string): boolean {
  return CONTROL_KEYS[control].includes(code);
}

/** Converts a CSS-pixel offset to a vector with length at most one. */
export function clampStick({ x, y }: StickVector): StickVector {
  const divisor = Math.max(STICK_RADIUS, Math.hypot(x, y));
  return { x: x / divisor, y: y / divisor };
}

/** Rescales a clamped stick past the radial dead zone. */
export function applyDeadZone({ x, y }: StickVector): StickVector {
  const length = Math.hypot(x, y);
  if (length <= DEAD_ZONE) return ZERO_STICK;
  const scale = (length - DEAD_ZONE) / (1 - DEAD_ZONE) / length;
  return { x: x * scale, y: y * scale };
}

/** On foot (walking or on the pogo stick) a short push moves gently; car and fly stay linear. */
export function applyCurve(vector: StickVector, mode: TouchMode): StickVector {
  if (!afoot(mode)) return vector;
  const scale = Math.sqrt(Math.hypot(vector.x, vector.y));
  return { x: vector.x * scale, y: vector.y * scale };
}

/** Matches the desktop orbit signs. The active camera applies the pitch limit. */
export function lookDelta({ x, y }: StickVector, sensitivity: number): LookDelta {
  const rate = LOOK_RATE * Math.min(2, Math.max(0.5, sensitivity));
  return { yaw: 0 - x * rate, pitch: y * rate };
}

export function clampPitch(pitch: number): number {
  return Math.min(MAX_PITCH, Math.max(-MAX_PITCH, pitch));
}

/** Each control and pointer can have one owner at a time. */
export class PointerRegistry<Control extends string, Value> {
  private readonly pointers = new Map<number, { control: Control; value: Value }>();
  private readonly controls = new Set<Control>();

  claim(id: number, control: Control, value: Value): boolean {
    if (this.pointers.has(id) || this.controls.has(control)) return false;
    this.pointers.set(id, { control, value });
    this.controls.add(control);
    return true;
  }

  get(id: number): { control: Control; value: Value } | undefined {
    return this.pointers.get(id);
  }

  ids(): number[] {
    return [...this.pointers.keys()];
  }

  release(id: number): { control: Control; value: Value } | undefined {
    const pointer = this.pointers.get(id);
    if (pointer) {
      this.pointers.delete(id);
      this.controls.delete(pointer.control);
    }
    return pointer;
  }
}

/** True when the clamped stick is pushed past 90 % of its radius. */
export function stickRuns({ x, y }: StickVector): boolean {
  return Math.hypot(x, y) > RUN_SHARE;
}

/**
 * Wheel delta for a pinch from one finger distance to the next: spreading zooms in
 * (negative), and the camera distance scales with the finger distance.
 */
export function pinchZoom(previous: number, next: number): number {
  if (previous <= 0 || next <= 0) return 0;
  return PINCH_RATE * Math.log(previous / next);
}

export type Box = Readonly<{ left: number; top: number; right: number; bottom: number }>;
export type Point = Readonly<{ x: number; y: number }>;

/** The floating stick appears where the thumb lands, moved into the stick zone. */
export function stickOrigin({ x, y }: Point, zone: Box): Point {
  return {
    x: Math.min(zone.right, Math.max(zone.left, x)),
    y: Math.min(zone.bottom, Math.max(zone.top, y)),
  };
}

export interface LayoutInput {
  width: number;
  height: number;
  /** Safe-area insets (notch, home bar) plus the screen margin, in CSS px. */
  safe: Readonly<{ top: number; right: number; bottom: number; left: number }>;
  /** Boxes of the HUD text; empty boxes (hidden elements) do not count. */
  hud: readonly Box[];
  /** Width of the top-right button row. */
  column: number;
  /** Box of the visible bottom-right button group. */
  arc: Box;
  /** Box of the speedometer (REQ-064). It follows the buttons, so only the stick gives way. */
  dial?: Box | undefined;
  /** Box of the credit at the foot of the screen (REQ-009). */
  foot?: Box | undefined;
}

export interface TouchLayout {
  portrait: boolean;
  /** Top of the top-right button row. */
  columnTop: number;
  /** How far the bottom-right buttons move up to stand above the credit. */
  lift: number;
  /** Where the centre of the floating stick may stand, so it covers neither HUD nor buttons. */
  stickZone: Box;
}

/** Lowest bottom of the HUD boxes that reach into the span from left to right. */
function hudBottom(hud: readonly Box[], left: number, right: number): number {
  let bottom = -Infinity;
  for (const box of hud) {
    const visible = box.right > box.left && box.bottom > box.top;
    if (visible && box.right > left && box.left < right) bottom = Math.max(bottom, box.bottom);
  }
  return bottom + GAP;
}

/** Places the touch controls clear of the HUD text and the safe-area edges (REQ-015, A-27). */
export function layoutTouch(input: LayoutInput): TouchLayout {
  const { width, height, safe, hud, column, arc, dial, foot } = input;
  const columnRight = width - safe.right;
  const moveRight = width * MOVE_SHARE;
  const left = safe.left + STICK_RADIUS;
  const right = Math.max(left, Math.min(moveRight, arc.left - GAP) - STICK_RADIUS);
  const floor = height - safe.bottom;
  const aboveFoot = Math.min(floor, foot ? foot.top - GAP : floor);
  const bottom = aboveFoot - STICK_RADIUS;
  const top = Math.min(
    bottom,
    Math.max(safe.top, hudBottom(dial ? [...hud, dial] : hud, safe.left, moveRight)) + STICK_RADIUS,
  );
  return {
    portrait: height > width,
    columnTop: Math.max(safe.top, hudBottom(hud, columnRight - column, columnRight)),
    lift: foot && foot.right + GAP > arc.left ? floor - aboveFoot : 0,
    stickZone: { left, top, right, bottom },
  };
}

/** The landscape hint shows on an iPhone held upright until the player dismisses it. */
export function rotateHint(portrait: boolean, iphone: boolean, dismissed: boolean): boolean {
  return portrait && iphone && !dismissed;
}

/**
 * The Sound checkbox of the touch settings (REQ-015, REQ-019) is checked while the sound is on.
 * A change toggles the mute state only when the box and the state disagree, so a change that
 * matches the state already (U pressed in between) changes nothing.
 */
export function soundToggles(checked: boolean, muted: boolean): boolean {
  return checked === muted;
}
