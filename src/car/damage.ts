// SPDX-License-Identifier: GPL-3.0-or-later
import type { CrashContact, CrashKind } from "./collision";

export const MIN_IMPACT_SPEED = 5 / 3.6;
export const REARM_SECONDS = 1;
const TOLERANCE = 1e-9;
export const DOOR_FRONT_Z = 0.78;
export const DOOR_SEAM_Z = -0.27;
/** A-38: a post hit below this speed (km/h) only scratches the car; other hits from 8 km/h. */
export const POST_SCRATCH_KMH = 15;

export const PANEL_NAMES = [
  "frontBumper",
  "rearBumper",
  "bonnet",
  "boot",
  "frontLeft",
  "frontRight",
  "rearLeft",
  "rearRight",
  "wingLeft",
  "wingRight",
  "mirrorLeft",
  "mirrorRight",
] as const;
export const GLASS_NAMES = [
  "windshield",
  "rear",
  "frontLeft",
  "frontRight",
  "rearLeft",
  "rearRight",
] as const;
export const WHEEL_NAMES = ["rearRight", "rearLeft", "frontRight", "frontLeft"] as const;

export type PanelName = (typeof PANEL_NAMES)[number];
export type GlassName = (typeof GLASS_NAMES)[number];
export type WheelName = (typeof WHEEL_NAMES)[number];
export type PanelState = "intact" | "dented" | "loose" | "torn-off";
export type GlassState = "intact" | "cracked" | "shattered";
export type WheelStage = "straight" | "bent" | "dangling";
type ContactKey = object | CrashKind;

export interface Scratch {
  readonly panel: PanelName;
  readonly at: number;
  readonly length: number;
}

export interface WearState {
  readonly panels: Partial<Record<PanelName, { readonly dent: number; readonly hinge: number }>>;
  readonly glass: Partial<Record<GlassName, number>>;
  readonly wheels: Partial<Record<WheelName, number>>;
  readonly scratches: readonly Scratch[];
}

export interface DamageState {
  readonly health: number;
  readonly contacts: ReadonlyMap<ContactKey, number>;
  readonly wear?: WearState | undefined;
}

export interface CrashEvent extends CrashContact {
  readonly cost: number;
  readonly health: number;
}

interface Pose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export const FULL_HEALTH: DamageState = { health: 100, contacts: new Map() };
export const CLEAN_WEAR: WearState = { panels: {}, glass: {}, wheels: {}, scratches: [] };
/** Wheel wear of a bent wheel (A-34) and of a dangling one (A-35); repair scales it to 0. */
export const BENT = 1;
export const DANGLING = 2;

export function impactCost(speedKmh: number): number {
  return speedKmh < 8 - TOLERANCE ? 0 : Math.min(100, Math.round(100 * (speedKmh / 180) ** 1.5));
}

export function dentDepth(speedKmh: number): number {
  return Math.min(0.45, speedKmh * 0.006);
}

export function panelState(panel: WearState["panels"][PanelName]): PanelState {
  if (!panel) return "intact";
  if (panel.hinge >= 0.85) return "torn-off";
  if (panel.hinge >= 0.5) return "loose";
  return panel.dent > 0 ? "dented" : "intact";
}

/** A-35: repair walks a dangling wheel (2) back through bent to straight (0). */
export function wheelStage(wear: number): WheelStage {
  return wear >= 1.5 ? "dangling" : wear > 0 ? "bent" : "straight";
}

/** A bending hit bends a straight wheel and makes a bent one dangle (A-35). */
function bendWheel(wear: number | undefined, dangle: boolean): number {
  return dangle || (wear ?? 0) > 0 ? DANGLING : BENT;
}

export function glassState(wear: number): GlassState {
  return wear >= 0.8 ? "shattered" : wear >= 0.4 ? "cracked" : "intact";
}

export function driveFactor({ wear }: DamageState): number {
  const front = Math.max(
    ...(["bonnet", "frontBumper", "wingLeft", "wingRight"] as const).map((name) => {
      const panel = wear?.panels[name];
      return panel ? Math.max(panel.hinge, panel.dent / 0.6) : 0;
    }),
  );
  return 1 - 0.6 * front;
}

function readParts<Name extends string, Value>(
  names: readonly Name[],
  read: (name: Name) => Value,
): Record<Name, Value> {
  return Object.fromEntries(names.map((name) => [name, read(name)])) as Record<Name, Value>;
}

export function conditionOf(damage: DamageState) {
  const wear = damage.wear ?? CLEAN_WEAR;
  return {
    panels: readParts(PANEL_NAMES, (name) => panelState(wear.panels[name])),
    glass: readParts(GLASS_NAMES, (name) => glassState(wear.glass[name] ?? 0)),
    wheelBends: readParts(WHEEL_NAMES, (name) => wear.wheels[name] ?? 0),
    wheelStages: readParts(WHEEL_NAMES, (name) => wheelStage(wear.wheels[name] ?? 0)),
    scratchCount: wear.scratches.length,
    driveFactor: driveFactor(damage),
  };
}

function localContact(contact: CrashContact, pose: Pose) {
  const c = Math.cos(pose.heading);
  const s = Math.sin(pose.heading);
  const [x, z] = [contact.point[0] - pose.x, contact.point[1] - pose.z];
  return {
    x: c * x - s * z,
    z: s * x + c * z,
    side: Math.abs(c * contact.normal[0] - s * contact.normal[1]) > 0.55,
  };
}

function hitParts({ x, z, side }: ReturnType<typeof localContact>): {
  panels: readonly PanelName[];
  glass: GlassName;
  wheel: WheelName;
} {
  const left = x >= 0;
  const front = z >= 0;
  const wheel = front ? (left ? "frontLeft" : "frontRight") : left ? "rearLeft" : "rearRight";
  if (!side) {
    return {
      panels: front ? ["frontBumper", "bonnet"] : ["rearBumper", "boot"],
      glass: front ? "windshield" : "rear",
      wheel,
    };
  }
  const wing = left ? "wingLeft" : "wingRight";
  const mirror = left ? "mirrorLeft" : "mirrorRight";
  const glass =
    z >= DOOR_SEAM_Z ? (left ? "frontLeft" : "frontRight") : left ? "rearLeft" : "rearRight";
  const panels: PanelName[] = [z > DOOR_FRONT_Z ? wing : glass];
  if (z > 0.55 && z <= 1.0) panels.push(mirror);
  return { panels, glass, wheel };
}

function applyHit(wear: WearState, contact: CrashContact, pose: Pose, speed: number): WearState {
  const local = localContact(contact, pose);
  const hit = hitParts(local);
  const panels = { ...wear.panels };
  for (const name of hit.panels) {
    const before = panels[name] ?? { dent: 0, hinge: 0 };
    const dent = Math.min(0.6, before.dent + dentDepth(speed));
    const hard = speed >= 40 - TOLERANCE;
    const hinge =
      speed >= 80 - TOLERANCE || (hard && before.hinge >= 0.5)
        ? 1
        : hard || dent >= 0.25
          ? Math.max(0.68, before.hinge)
          : before.hinge;
    panels[name] = { dent, hinge };
  }
  const glass = { ...wear.glass };
  if (speed >= 15 - TOLERANCE) {
    glass[hit.glass] = speed >= 35 - TOLERANCE || (glass[hit.glass] ?? 0) >= 0.4 ? 1 : 0.6;
  }
  const wheels = { ...wear.wheels };
  if (local.side && Math.abs(Math.abs(local.z) - 1.3) <= 0.45 && speed >= 30 - TOLERANCE) {
    wheels[hit.wheel] = bendWheel(wheels[hit.wheel], speed >= 60 - TOLERANCE);
  }
  return { ...wear, panels, glass, wheels };
}

function scratchAt(wear: WearState, contact: CrashContact, pose: Pose, length: number): WearState {
  const local = localContact(contact, pose);
  if (contact.kind === "kerb") local.side = true;
  const [panel = "frontBumper"] = hitParts(local).panels;
  const at = local.side ? local.z : local.x;
  const previous = wear.scratches.at(-1);
  const extend = previous?.panel === panel && Math.abs(previous.at - at) < 0.5;
  const scratch = {
    panel,
    at: extend ? previous.at : at,
    length: Math.min(1.6, length + (extend ? previous.length : 0)),
  };
  return {
    ...wear,
    scratches: [...wear.scratches.slice(extend ? 0 : -23, extend ? -1 : undefined), scratch],
  };
}

/**
 * A continuous contact shares one cooldown across all obstacle types (A-12 and A-22). `share` is
 * the part of the damage that the vehicle takes (damageShare of its spec); a crash costs at least
 * one point.
 */
export function stepDamage(
  state: DamageState,
  contact: CrashContact | undefined,
  dt: number,
  key: ContactKey | undefined = contact?.kind,
  pose?: Pose,
  share = 1,
): { state: DamageState; crash?: CrashEvent } {
  const contacts = new Map<ContactKey, number>();
  const kerb = contact?.kind === "kerb";
  for (const [obstacle, elapsed] of state.contacts) {
    const age = contact && !kerb ? 0 : elapsed + dt;
    if (age < REARM_SECONDS - TOLERANCE) contacts.set(obstacle, age);
  }
  const aged = { ...state, contacts };
  if (!contact || key === undefined) return { state: aged };

  const speed = contact.impactSpeed * 3.6;
  const fresh = contacts.size === 0;
  const scrape = contact.kind === "building" || contact.kind === "fence" || kerb;
  const slide = scrape ? (contact.slideSpeed ?? 0) * dt : 0;
  const bump = !kerb && fresh && speed >= 5 - TOLERANCE;
  const harm = contact.kind === "post" ? POST_SCRATCH_KMH : 8;
  if (bump) contacts.set(key, 0);
  if (pose && (slide > 0.003 || (bump && speed < harm - TOLERANCE))) {
    aged.wear = scratchAt(
      state.wear ?? CLEAN_WEAR,
      contact,
      pose,
      Math.max(slide, bump ? 0.14 : 0),
    );
  }
  if (kerb && pose && speed >= 40 - TOLERANCE) {
    const wear = aged.wear ?? CLEAN_WEAR;
    const { wheel } = hitParts(localContact(contact, pose));
    aged.wear = {
      ...wear,
      wheels: { ...wear.wheels, [wheel]: bendWheel(wear.wheels[wheel], false) },
    };
  }
  const cost = bump && speed >= harm - TOLERANCE ? Math.ceil(impactCost(speed) * share) : 0;
  if (cost === 0) return { state: aged };
  const health = Math.max(0, state.health - cost);
  if (pose) aged.wear = applyHit(aged.wear ?? CLEAN_WEAR, contact, pose, speed * share);
  return { state: { ...aged, health }, crash: { ...contact, cost, health } };
}

/**
 * Car damage off (REQ-052): the hit of a step still counts as a crash and starts the cooldown,
 * but it costs nothing, and the car keeps the health and the wear it had before the step.
 */
export function withoutDamage(
  before: DamageState,
  { state, crash }: ReturnType<typeof stepDamage>,
): ReturnType<typeof stepDamage> {
  const kept = { ...before, contacts: state.contacts };
  return crash
    ? { state: kept, crash: { ...crash, cost: 0, health: before.health } }
    : { state: kept };
}

/** Moves components back through their damage stages as missing health is restored. */
export function restoreWear(wear: WearState | undefined, fraction: number): WearState | undefined {
  if (!wear || fraction >= 1) return undefined;
  const remaining = 1 - fraction;
  const panels = Object.fromEntries(
    Object.entries(wear.panels).map(([name, panel]) => [
      name,
      { dent: panel.dent * remaining, hinge: panel.hinge * remaining },
    ]),
  );
  const scale = (parts: Partial<Record<string, number>>) =>
    Object.fromEntries(
      Object.entries(parts).map(([name, value]) => [name, (value ?? 0) * remaining]),
    );
  const scratches = wear.scratches.map((scratch) => ({
    ...scratch,
    length: scratch.length * remaining,
  }));
  return { panels, glass: scale(wear.glass), wheels: scale(wear.wheels), scratches };
}
