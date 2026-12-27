// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-041: where the parts of a bent or fallen post go. One matrix per post moves every part
 * of it (pole, arm, head, lenses, plates) about the foot of the pole, so each instanced mesh
 * keeps its instances and only the matrix of that post changes.
 */
import { Matrix4, Vector3 } from "three";
import { LYING, type Post, type PointXZ, type PostKind, type PostState } from "./posts";

/** Half the thickness a lying post rests on, so it does not sink into the ground (m). */
const LIFT: Record<PostKind, number> = {
  lamp: 0.08,
  signal: 0.16,
  sign: 0.04,
  bollard: 0.08,
  streetName: 0.04,
};

/** So many times faster than a fall it is pressed flat: a vehicle that comes over it needs that. */
const PRESSING = 3;

function wrap(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** The smaller of two turns, the first one on a tie. */
function smaller(a: number, b: number): number {
  return Math.abs(a) <= Math.abs(b) ? a : b;
}

/**
 * The turn about the pole (three.js rotation about +y) that a fallen post makes, so a lamp
 * arm or a signal head lies flat across the fall and a sign face lies along it.
 */
export function postSpin(post: Pick<Post, "arm" | "face">, toward: PointXZ): number {
  const fall = Math.atan2(toward[1], toward[0]);
  if (post.arm !== undefined) {
    const turn = smaller(wrap(fall + Math.PI / 2 - post.arm), wrap(fall - Math.PI / 2 - post.arm));
    return -turn;
  }
  if (post.face !== undefined) {
    return -smaller(wrap(fall - post.face), wrap(fall + Math.PI - post.face));
  }
  return 0;
}

const axis = new Vector3();
const turn = new Matrix4();

/** Something that stands on its foot and can fall over it. */
export interface Standing extends Pick<Post, "x" | "z" | "arm" | "face"> {
  /** Height of its middle over the ground when it lies, in m. */
  readonly lift: number;
  /** Angle from the vertical at which it lies (rad); a quarter turn when missing. */
  readonly lying?: number;
  /** The share of its height that is left when it is broken: it is pressed flat (REQ-059). */
  readonly pressed?: number;
  /** How far its foot has moved from where it stood (m), beside the slide of its state. */
  readonly shift?: PointXZ;
}

/** The matrix that moves a post from where it stands to its pose in `state`. */
export function postMatrix(
  post: Post,
  state: PostState,
  groundAt: (x: number, z: number) => number,
  target = new Matrix4(),
): Matrix4 {
  return fallMatrix({ ...post, lift: LIFT[post.kind] }, state, groundAt, target);
}

/** The same for anything that falls by the rules of a post (REQ-059). */
export function fallMatrix(
  post: Standing,
  state: PostState,
  groundAt: (x: number, z: number) => number,
  target = new Matrix4(),
): Matrix4 {
  const [tx, tz] = state.toward;
  const fallen = state.stage === "broken" ? Math.min(1, state.tilt / LYING) : 0;
  const footY = groundAt(post.x, post.z);
  const [shiftX, shiftZ] = post.shift ?? [0, 0];
  const x = post.x + shiftX + tx * state.slide;
  const z = post.z + shiftZ + tz * state.slide;
  target.makeTranslation(x, groundAt(x, z) + post.lift * fallen, z);
  target.multiply(
    turn.makeRotationAxis(axis.set(tz, 0, -tx), (state.tilt * (post.lying ?? LYING)) / LYING),
  );
  target.multiply(turn.makeRotationY(postSpin(post, state.toward) * fallen));
  if (post.pressed !== undefined) {
    const share = state.landed ? 1 : Math.min(1, PRESSING * fallen);
    target.multiply(turn.makeScale(1, 1 - (1 - post.pressed) * share, 1));
  }
  return target.multiply(turn.makeTranslation(-post.x, -footY, -post.z));
}

/** Where the top of the post is over the ground, as [x, z]. */
export function postTip(post: Post, state: PostState): PointXZ {
  const reach = state.slide + post.height * Math.sin(state.tilt);
  return [post.x + state.toward[0] * reach, post.z + state.toward[1] * reach];
}
