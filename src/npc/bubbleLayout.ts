// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * CR-08, REQ-088: where the speech bubbles stand in the picture. Each one belongs above the head of
 * whoever speaks. At the edge of the picture it moves back inside, and it shrinks away there when its
 * speaker leaves: no words are cut. One that would cover another moves up over it: who asks first in a
 * picture keeps the place, so the long lines and then the people in their order. The place on the screen changes
 * only as the speaker and the camera move, so nothing jumps from picture to picture. Pure.
 */
import { Matrix4, Vector3, type Camera } from "three";
import { worldText } from "../ui/worldText";

/** The middle of the plane of a bubble in the world, and its size: 1 is that of a shout. */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: number;
}

/** A bubble of size 1 with the normal text size, in metres. */
export interface Shape {
  /** Half the height of its plane. */
  readonly half: number;
  /** What is drawn on the plane: half its width, and its height from the foot of the plane. */
  readonly wide: number;
  readonly high: number;
}

/** Gives the place of a bubble in this picture. */
export type Fit = (at: Spot, shape: Shape) => Spot;

/** All lengths on the screen are shares of half the picture. The room at its edge ... */
const EDGE = 0.02;
/** ... and between two bubbles. */
const GAP = 0.015;
/** A bubble that has moved goes back only when there is so much more room: it does not flutter. */
const KEEP = 0.05;
/** So long (s) it takes for most of the way up or down; the rest of the way is too short to see. */
const EASE = 0.12;
const REST = 0.001;
/** So far (m) beyond the edge the bubble of a speaker is gone. The layer leaves them out at 1 m. */
const LEAVE = 0.95;
/** A speaker nearer than this (m), or behind the camera, is not in the picture. */
const NEAR = 0.2;

interface Box {
  readonly x: number;
  readonly wide: number;
  readonly bottom: number;
  readonly top: number;
}
interface Raise {
  /** How far it has moved up, and how far it wants to. */
  readonly by: number;
  readonly goal: number;
}

/** One for all bubbles of a picture. */
export function createBubbleLayout() {
  const [view, world, at] = [new Matrix4(), new Matrix4(), new Vector3()];
  let lens = { across: 1, down: 1 };
  let share = 1;
  let placed: Box[] = [];
  /** The bubbles of this picture and of the one before. */
  let raises = new Map<unknown, Raise>();
  let before = raises;

  /** The first free height from this one up. */
  function free({ x, wide, bottom, top }: Box, keep: number, most: number): number {
    const beside = placed.filter((one) => Math.abs(one.x - x) < one.wide + wide + GAP + keep);
    const high = top - bottom;
    let foot = bottom;
    for (let blocked = true; blocked && foot < most;) {
      const other = beside.find(
        (one) => foot < one.top + GAP && foot + high + GAP + keep > one.bottom,
      );
      blocked = other !== undefined;
      if (other) foot = other.top + GAP;
    }
    return Math.min(foot, most);
  }

  function fit(key: unknown, spot: Spot, { half, wide, high }: Shape): Spot {
    at.set(spot.x, spot.y, spot.z).applyMatrix4(view);
    const away = -at.z;
    if (away < NEAR) return spot;
    const [across, down] = [lens.across / away, lens.down / away];
    const width = wide * worldText.value * spot.size * across;
    const [ownX, ownFoot] = [at.x * across, (at.y - half * spot.size) * down];
    const beyond = Math.max(0, (Math.abs(ownX) - 1) / across, (-1 - ownFoot) / down);
    const smaller = Math.min(1, (1 - EDGE) / width) * Math.max(0, 1 - beyond / LEAVE);
    const size = spot.size * smaller;
    const side = 1 - EDGE - width * smaller;
    const x = Math.max(-side, Math.min(side, ownX));
    const tall = high * worldText.value * size * down;
    const most = 1 - EDGE - tall;
    const bottom = Math.min(Math.max(ownFoot, EDGE - 1), most);

    const last = before.get(key);
    const box = { x, wide: width * smaller, bottom, top: bottom + tall };
    // The nearest place, or the one with more room around it: that which is nearer to its last one.
    const near = free(box, 0, most) - bottom;
    let goal = near;
    if (last && last.goal !== near) {
      const roomy = free(box, KEEP, most) - bottom;
      if (Math.abs(last.goal - roomy) < Math.abs(last.goal - near)) goal = roomy;
    }
    // One that has shrunk away does not push the others.
    if (size > 0) placed.push({ ...box, bottom: bottom + goal, top: bottom + goal + tall });
    const left = last ? (last.by - goal) * share : 0;
    const by = goal + (Math.abs(left) < REST ? 0 : left);
    raises.set(key, { by, goal });

    if (x === ownX && bottom + by === ownFoot && smaller === 1) return spot;
    at.set(x / across, (bottom + by) / down + half * size, at.z).applyMatrix4(world);
    return { x: at.x, y: at.y, z: at.z, size };
  }

  return {
    /** A new picture, so many seconds after the last one. The matrices of the camera are up to date. */
    begin(camera: Camera, seconds: number) {
      view.copy(camera.matrixWorldInverse);
      world.copy(camera.matrixWorld);
      const { elements } = camera.projectionMatrix;
      lens = { across: elements[0], down: elements[5] };
      share = Math.exp(-seconds / EASE);
      placed = [];
      before = raises;
      raises = new Map();
    },
    /** For the bubble of this speaker or line. The first ones to ask keep their place. */
    fitFor:
      (key: unknown): Fit =>
      (spot, shape) =>
        fit(key, spot, shape),
  };
}

export type BubbleLayout = ReturnType<typeof createBubbleLayout>;
