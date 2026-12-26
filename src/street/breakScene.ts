// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: what a break looks and sounds like, and REQ-076: what a hit does that a tree survives.
 * It connects the state (breakables.ts) with the drawn world, the flying pieces, the dust and the
 * crash sounds. No three.js scene and no DOM.
 */
import { Matrix4 } from "three";
import type { CrashKind } from "../audio/crash";
import { crashLevel } from "../audio/crash";
import type { Breaks } from "../car/breakThrough";
import { SPLINTERS_FROM } from "../trees/woundMesh";
import type { Break, Breakables, Fallen, Wounded } from "./breakables";
import { BREAK_RULES } from "./breakRules";
import type { HurtTree } from "./breakTrees";
import type { Stretch } from "./barriers";
import { BARK, LEAVES, type Pieces, type Shape } from "./pieces";
import { fallMatrix, type Standing } from "./postPose";
import { LYING, UPRIGHT, type PointXZ } from "./posts";
import type { Knock } from "./shoved";
import type { Hull } from "./trunk";

export interface BreakSceneOptions {
  readonly breakables: Breakables;
  readonly pieces: Pick<Pieces, "burst" | "scatter" | "step">;
  readonly heightAt: (x: number, z: number) => number;
  setBarrier(ref: number, standing: readonly Stretch[]): void;
  setThingPose(name: string, pose: Matrix4): void;
  setTreePose(tree: number, pose: Matrix4): void;
  /** Draws the wounds of a tree (REQ-076). */
  setTreeWounds(tree: HurtTree): void;
  /** The walker and the cats walk through where a felled tree stood. */
  removeTrunk(x: number, z: number): void;
  dust(at: { x: number; y: number; z: number }, count: number): void;
  sound(kind: CrashKind, level: number): void;
  /** Draws the shoved cars where they are, and dents one of them. */
  showShoved(cars: ReturnType<Breakables["shoved"]>): void;
  dentShoved(knock: Knock): void;
  /** Draws the cached shadows again, once a tree or a shoved car lies still. */
  refreshShadows(): void;
  /** True where the camera sees a place: nothing is cleared away there. */
  canSee(x: number, z: number): boolean;
}

/** Even a slow break is heard; the level rises to 1 at 100 km/h. */
const QUIET = 0.25;
/** A landing slower than this (m/s at the top) makes neither dust nor a sound. */
const SOFT_LANDING = 1.5;
/** Pieces fly from a fence or hedge up to this height, and from the foot of other things (m). */
const PIECE_HEIGHT = 1.2;
/** The pose of a tree that was cleared away: it has no size. */
const GONE = new Matrix4().makeScale(0, 0, 0);
/** REQ-076: small chips of bark, and bright wood once the trunk splinters. */
const CHIPS = { ...BARK, size: [0.18, 0.025, 0.07] } as const;
const SPLINTERS = { color: 0xcfa468, size: [0.22, 0.02, 0.03] } as const;
/** The leaves come from this share of the height, over this width at the trunk (m). */
const CROWN_SHARE = 0.5;
const CROWN_WIDTH = 3;

/** What flies off a trunk that a hit with this damage has torn; `sum` is all its damage. */
function chips(added: number, sum: number): Shape[] {
  const bark = { ...CHIPS, count: Math.round(4 + 12 * added) };
  if (sum < SPLINTERS_FROM) return [bark];
  return [bark, { ...SPLINTERS, count: Math.round(4 + 8 * added) }];
}

/** Moves a tree about its foot to its lean; `share` is what is left of it. */
function leanMatrix(
  { x, z }: Pick<Standing, "x" | "z">,
  [leanX, leanZ]: PointXZ,
  share: number,
  groundAt: (x: number, z: number) => number,
  target: Matrix4,
) {
  const angle = Math.hypot(leanX, leanZ);
  const toward = angle > 0 ? ([leanX / angle, leanZ / angle] as const) : UPRIGHT.toward;
  const state = { ...UPRIGHT, stage: "bent", tilt: angle * share, toward } as const;
  return fallMatrix({ x, z, lift: 0 }, state, groundAt, target);
}

export function createBreakScene(options: BreakSceneOptions) {
  const { breakables, pieces, heightAt } = options;
  const pose = new Matrix4();
  const lean = new Matrix4();
  /** True while a trunk or a shoved car moves. */
  let stirred = false;
  const level = (speed: number) => QUIET + (1 - QUIET) * crashLevel(speed, 0);
  const ground = (x: number, z: number) => ({ x, y: heightAt(x, z), z });

  function show({ kind, point, speed, travel, barrier, fallen, knock }: Break) {
    const { from, to } = barrier ?? { from: point, to: point };
    pieces.burst(kind, { from, to, height: PIECE_HEIGHT, travel, speed });
    options.dust(ground(...point), Math.min(12, Math.round(3 + speed / 3)));
    options.sound(BREAK_RULES[kind].sound, level(speed));
    if (barrier) options.setBarrier(barrier.ref, barrier.standing);
    if (fallen?.tree !== undefined) options.removeTrunk(fallen.x, fallen.z);
    if (knock) dent(knock);
  }

  /** REQ-076: torn bark, a few leaves and a crack; the tree stands. */
  function wound({ kind, point, speed, travel, tree, added, height }: Wounded) {
    const flying = { travel, speed };
    const bark = { from: point, to: point, height: height + 0.2, ...flying };
    pieces.scatter(chips(added, tree.damage), bark);
    const [x, z] = [(travel[1] * CROWN_WIDTH) / 2, (travel[0] * CROWN_WIDTH) / 2];
    pieces.scatter([{ ...LEAVES, count: Math.round(3 + 12 * added) }], {
      from: [tree.x - x, tree.z + z],
      to: [tree.x + x, tree.z - z],
      height: CROWN_SHARE * tree.height,
      ...flying,
      speed: 0,
    });
    options.sound(BREAK_RULES[kind].sound, level(speed));
  }

  function dent(knock: Knock) {
    options.showShoved(breakables.shoved());
    options.dentShoved(knock);
    options.refreshShadows();
  }

  function place(fallen: Fallen) {
    fallMatrix(fallen, fallen.state, heightAt, pose);
    if (fallen.lean) {
      const left = 1 - Math.min(1, fallen.state.tilt / LYING);
      pose.multiply(leanMatrix(fallen, fallen.lean, left, heightAt, lean));
    }
    if (fallen.tree !== undefined) options.setTreePose(fallen.tree, pose);
    else options.setThingPose(fallen.name as string, pose);
  }

  function land({ x, z, height, tree, state: { toward } }: Fallen, rate: number) {
    const speed = rate * height;
    if (tree !== undefined) options.refreshShadows();
    if (speed < SOFT_LANDING) return;
    const share = tree === undefined ? 1 : 0.65;
    const [tipX, tipZ] = [x + toward[0] * height * share, z + toward[1] * height * share];
    options.dust(ground(tipX, tipZ), Math.min(20, Math.round(4 + speed)));
    options.sound(tree === undefined ? "ground" : "leaves", level(speed));
  }

  /** The rule for the player's car (stepCarSession): breaks an obstacle or lets it hold. */
  const breaks: Breaks = (obstacle, contact, car, earlier, { mass, width }) => {
    const done = breakables.strike(obstacle, contact, { ...car, mass, width }, earlier);
    for (const wounded of breakables.takeWounds()) {
      options.setTreeWounds(wounded.tree);
      if (!done) wound(wounded);
    }
    if (done) show(done);
    return done;
  };

  return {
    breaks,
    /** REQ-067: a vehicle comes down on a parked car (see createParkedField). */
    press: (...hit: Parameters<Breakables["press"]>) => dent(breakables.press(...hit)),
    /** One fixed step of everything that falls, slides or flies; `hull` is the player's vehicle. */
    step(dt: number, hull?: Hull) {
      const { moved, leaning, landed, slid, knocks } = breakables.step(dt, hull);
      moved.forEach(place);
      for (const one of leaning)
        options.setTreePose(one.tree, leanMatrix(one, one.lean, 1, heightAt, pose));
      for (const { fallen, rate } of landed) land(fallen, rate);
      if (slid.length > 0) options.showShoved(breakables.shoved());
      for (const knock of knocks) {
        options.dentShoved(knock);
        options.sound("metal", level(knock.speed));
      }
      const cleared = breakables.clearTrunks((x, z) => options.canSee(x, z));
      for (const { tree } of cleared) options.setTreePose(tree as number, GONE);
      const towed = breakables.towCars((x, z) => options.canSee(x, z));
      if (towed.length > 0) options.showShoved(breakables.shoved());
      const stirs =
        slid.length + leaning.length > 0 || moved.some(({ tree }) => tree !== undefined);
      if ((stirred && !stirs) || cleared.length + towed.length > 0) options.refreshShadows();
      stirred = stirs;
      pieces.step(dt);
    },
  };
}
