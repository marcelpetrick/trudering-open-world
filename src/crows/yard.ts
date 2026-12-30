// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: the sports ground from the view of the game. This small part is in the start of the game:
 * it knows how far away the crows are and when E throws peanuts. The crows themselves (open.ts) load
 * when the player first comes near.
 */
import { createFigurePose, type FigurePose } from "../character/pose";
import { useKey } from "../inside/doorKey";
import type { Call } from "./flock";
import type { Hand } from "./peanuts";
import { onSportsGround, type Pitch, type Spot } from "./pitches";
import type { Neighbours } from "./scares";
import { openHand, THROW, throwPose } from "./throw";

/** Farther than this from the pitches (m) there are no crows: no steps, no picture, no sound. */
export const CROW_RANGE = 250;

/** What the loaded part gives (open.ts). */
export interface Crows {
  readonly group: { visible: boolean };
  /** One fixed step. */
  step(dt: number, around: Neighbours): void;
  feed(hand: Hand): void;
  /** Once per drawn frame, `lead` seconds after the last step. */
  show(lead: number): void;
  takeCalls(): Call[];
}

export interface YardOptions<C extends Crows> {
  readonly pitches: readonly Pitch[];
  readonly load: () => Promise<C>;
  readonly warn: (error: unknown) => void;
  /** Takes the crows of a closed yard away. */
  readonly free: (crows: C) => void;
}

/** Metres from a place to the nearest pitch; 0 on it. */
export function pitchDistance(pitches: readonly Pitch[], { x, z }: Spot): number {
  const gaps = pitches.map((pitch) => {
    const [dx, dz] = [x - pitch.x, z - pitch.z];
    const along = Math.abs(dx * pitch.ax + dz * pitch.az) - pitch.half;
    const across = Math.abs(dz * pitch.ax - dx * pitch.az) - pitch.wide;
    return Math.hypot(Math.max(0, along), Math.max(0, across));
  });
  return Math.min(...gaps);
}

export function createYard<C extends Crows>({ pitches, load, warn, free }: YardOptions<C>) {
  let crows: C | undefined;
  let asked = false;
  let loading = false;
  let closed = false;
  let distance = Infinity;
  let feeds = false;
  /** Seconds since the throw began. */
  let throwing: number | undefined;
  let throws = 0;
  const pose = createFigurePose();
  const here = () => (distance < CROW_RANGE ? crows : undefined);

  function open() {
    asked = true;
    loading = true;
    load().then(
      (loaded) => {
        if (closed) free(loaded);
        else crows = loaded;
        loading = false;
      },
      (error: unknown) => {
        loading = false;
        warn(error);
      },
    );
  }

  return {
    get crows() {
      return crows;
    },
    /** Metres to the crows; undefined while there are none. */
    get distance() {
      return here() && distance;
    },
    /** E would throw peanuts here, if no errand waits for it. */
    get feeds() {
      return feeds;
    },
    get throws() {
      return throws;
    },
    /** Once per step: from where the players see the game, and who can feed the crows: they walk outside. */
    look(from: readonly Spot[], walker: Spot | undefined) {
      distance = Math.min(...from.map((spot) => pitchDistance(pitches, spot)));
      // After a failed try the next visit loads again; a load on its way counts for that visit too.
      if (distance >= CROW_RANGE) asked = loading || crows !== undefined;
      else if (!asked) open();
      if (crows) crows.group.visible = distance < CROW_RANGE;
      feeds =
        here() !== undefined && walker !== undefined && onSportsGround(pitches, walker.x, walker.z);
      if (!walker) throwing = undefined;
    },
    /** E or the Feed button. False when E means something else here (inside/doorKey.ts). */
    press(errand: boolean): boolean {
      if (useKey({ door: undefined, crows: feeds, errand }) !== "crows") return false;
      throwing ??= 0;
      return true;
    },
    /** One fixed step; `figure` is where the player's figure stands and looks. */
    step(dt: number, figure: Hand, around: Neighbours) {
      const present = here();
      if (!present) return;
      if (throwing !== undefined) {
        const before = throwing;
        throwing += dt;
        if (before < THROW.opens && throwing >= THROW.opens) {
          present.feed(openHand(figure));
          throws++;
        }
        if (throwing >= THROW.time) throwing = undefined;
      }
      present.step(dt, around);
    },
    show(lead: number) {
      here()?.show(lead);
    },
    /** The pose of the figure: that of the gait, with the throwing arm while it throws. */
    pose(gait: FigurePose): FigurePose {
      return throwing === undefined ? gait : throwPose(gait, throwing, pose);
    },
    takeCalls: () => here()?.takeCalls() ?? [],
    /** REQ-080: the end of this yard; crows that are still on their way go when they arrive. */
    close() {
      closed = true;
      if (crows) free(crows);
      crows = undefined;
    },
  };
}
