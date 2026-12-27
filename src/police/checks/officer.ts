// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The officer of a speed check (REQ-094): stands beside the speed camera, looks at the traffic that
 * comes, steps aside when a vehicle comes too near, goes back to the post, and talks into the radio.
 * They do not step onto the lane. Pure.
 */
import { createFigurePose, lerpPose, type FigurePose } from "../../character/pose";
import { nearestOnLane, type Lane, type RoadGraph } from "../../npc/graph";
import type { Player3D } from "../arrest";
import { smooth } from "../arrestPoses";
import { apart, findFootpath, type Spot } from "../footpath";
import { createOnFoot, ON_FOOT, type OnFootWorld } from "../onFoot";
import { steps } from "../rules";
import type { Solid } from "../space";
import type { CheckSite } from "./sites";

/** Lengths in metres, times in seconds, speeds in m/s; first guesses for the owner to judge (A-94). */
export const OFFICER = {
  /** They stay this far from the middle of the lane: the traffic needs 0.9 m, and they need 0.3 m. */
  offLane: 1.6,
  /** They walk back to the post, and look for a way this often. */
  back: 1.4,
  retry: 0.5,
  /** The hand with the radio goes up in this time. */
  raise: 0.3,
} as const;

/** A way is planned with this much more room (m), as in grab.ts. */
const WAY_MARGIN = 0.1;
/** They look at a place so far (m) up the street. */
const GAZE = 30;
const RAISE = steps(OFFICER.raise);

/** The left hand at the shoulder, where the radio is; the right one holds the baton. */
const RADIO = createFigurePose();
RADIO.arms[0] = { pitch: 0.75, roll: 0.3, elbow: 2.35, wrist: 0.2 };
RADIO.head = { pitch: 0.12, yaw: 0.3, roll: 0 };

/** Somebody who talks into the radio; `share` from 0 to 1 lifts the hand. */
export function radioPose(stand: FigurePose, share: number, out: FigurePose): FigurePose {
  lerpPose(stand, RADIO, share, out);
  // Only the left arm and the head take part.
  const { pelvis, spine, chest, arms, feet } = stand;
  Object.assign(out.pelvis, pelvis);
  Object.assign(out.spine, spine);
  Object.assign(out.chest, chest);
  Object.assign(out.arms[1], arms[1]);
  Object.assign(out.feet[0], feet[0]);
  Object.assign(out.feet[1], feet[1]);
  return out;
}

export interface OfficerWorld extends OnFootWorld {
  readonly graph: RoadGraph;
}

export function createCheckOfficer(
  { graph, free, heightAt }: OfficerWorld,
  { lane: ref, officer: post, facing }: Pick<CheckSite, "lane" | "officer" | "facing">,
) {
  const lane = graph.lanes[ref] as Lane;
  /** How far a place is to the right of the lane. */
  const right = ({ x, z }: Spot) => nearestOnLane(lane, x, z).offset;
  const face = { x: post.x + Math.sin(facing) * GAZE, z: post.z + Math.cos(facing) * GAZE };
  /** Not on the lane, or at least not nearer to its middle than they are now. */
  const hasRoom: OnFootWorld["free"] = (x, z, margin) =>
    right({ x, z }) >= Math.min(OFFICER.offLane, right(onFoot.spot)) && free(x, z, margin);
  const onFoot = createOnFoot({ free: hasRoom, heightAt }, { ...post, heading: facing });
  /** Steps in a row in which they were away from the post without a way. */
  let astray = 0;
  /** So far the radio is up, in steps, now and one step before. */
  let [up, upBefore] = [0, 0];
  const pose = createFigurePose();

  return {
    get spot(): Spot {
      return onFoot.spot;
    },
    /** One fixed step of 1/60 s among these vehicles. */
    step(vehicles: readonly Solid[], radio: boolean): void {
      const lost = !onFoot.leads && apart(onFoot.spot, post) > ON_FOOT.there;
      astray = lost ? astray + 1 : 0;
      if (astray % steps(OFFICER.retry) === 1)
        onFoot.lead(findFootpath(onFoot.spot, post, (x, z) => hasRoom(x, z, WAY_MARGIN)));
      onFoot.step({ speed: OFFICER.back, face, vehicles });
      upBefore = up;
      up = Math.min(RAISE, Math.max(0, up + (radio ? 1 : -1)));
    },
    /** Them as drawn, `t` of a step after the one before the last. */
    draw(t: number): Player3D {
      const { x, z, figureY: y, heading, pose: stand } = onFoot.draw(t);
      const share = smooth((upBefore + (up - upBefore) * t) / RAISE);
      radioPose(stand, share, pose);
      return { x, y, z, heading, pose, shown: true, dizzy: false, line: undefined };
    },
  };
}

export type CheckOfficer = ReturnType<typeof createCheckOfficer>;
