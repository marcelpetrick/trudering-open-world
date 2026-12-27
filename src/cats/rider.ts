// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The grey cat on the rear rack of the bicycle (REQ-093): it sits, looks back at the street, bobs
 * its tail over bumps and perks up its ears at a ring of the bell. It never leaves the rack.
 * Not used by the game yet: the model of the bicycle (REQ-093) adds it.
 */
import { Bone, Matrix4, Skeleton, Vector3 } from "three";
import { type Coat, createCatModel } from "./model";

const GREY: Coat = [0x8d949c, 0x656c75, 0xd9a3a6, 0xd5d8db, 0.28, 0.135, 0.27, 0.042, 0.04, 0.043];
/** The corners of the round parts and of the cones of a cat (model.ts). */
const OVAL = 54;
const CONE = 15;

export interface RiderCat {
  /** Turn of the ears forward (rad). */
  readonly ears: number;
  /** Lift of the tail (rad) and its speed (rad/s). */
  readonly tail: number;
  readonly tailSpeed: number;
  /** 0 sits up, 1 ducks. */
  readonly duck: number;
  /** Seconds that the ears still stay up. */
  readonly held: number;
}

export interface RackMotion {
  /** Acceleration of the rack upwards (m/s²). Give 0 with reduced motion: the tail then rests. */
  readonly lift: number;
  /** True only in the step in which the bell rings, not while its key is held. */
  readonly ring: boolean;
  /** True as long as the bicycle stands after a bump. */
  readonly bump: boolean;
}

/** Turn of the ears (rad) while the cat watches the street, and while it listens. */
const EARS_REST = -0.25;
const EARS_UP = 0.15;
/** Speeds of the ears (rad/s): up in 0.08 s, back in 0.35 s. In between they stay up for 0.9 s. */
const EARS_RISE = (EARS_UP - EARS_REST) / 0.08;
const EARS_SINK = (EARS_UP - EARS_REST) / 0.35;
const EARS_HOLD = 0.9;
/** The nose goes up with the ears by 6°, and down in a duck (rad). */
const NOSE_UP = Math.PI / 30;
const NOSE_DOWN = 0.35;
/** The tail is a spring of 3 Hz with a damping of 0.25. */
const TAIL_RATE = 2 * Math.PI * 3;
const TAIL_DECAY = 0.25 * TAIL_RATE;
const TAIL_SWING = TAIL_RATE * Math.sqrt(1 - 0.25 ** 2);
/** From its root to its middle the tail is 0.15 m long, so the rack pulls it by this much (1/m). */
const TAIL_PULL = 1 / 0.15;
const TAIL_MOST = 0.5;
/** A duck takes 0.1 s, getting up 0.4 s; it lowers the back by this much (m, before scaling). */
const DUCK_RATE = 10;
const RISE_RATE = 2.5;
const DUCK_DEPTH = 0.05;

export const restingRiderCat: RiderCat = {
  ears: EARS_REST,
  tail: 0,
  tailSpeed: 0,
  duck: 0,
  held: 0,
};

/** The ears rise, stay up and sink; what is left of dt goes from one to the next. */
function stepEars(ears: number, held: number, dt: number): Pick<RiderCat, "ears" | "held"> {
  const rising = held > 0 ? Math.min(dt, (EARS_UP - ears) / EARS_RISE) : 0;
  const waiting = Math.min(held, dt - rising);
  const sinking = dt - rising - waiting;
  return {
    ears: Math.max(EARS_REST, ears + rising * EARS_RISE - sinking * EARS_SINK),
    held: held - waiting,
  };
}

/** The exact way of the damped spring under a steady pull, so a long picture is safe. */
function stepTail(cat: RiderCat, lift: number, dt: number): Pick<RiderCat, "tail" | "tailSpeed"> {
  const rest = (-lift * TAIL_PULL) / TAIL_RATE ** 2;
  const a = cat.tail - rest;
  const b = (cat.tailSpeed + TAIL_DECAY * a) / TAIL_SWING;
  const fade = Math.exp(-TAIL_DECAY * dt);
  const cos = Math.cos(TAIL_SWING * dt);
  const sin = Math.sin(TAIL_SWING * dt);
  const tail = rest + fade * (a * cos + b * sin);
  if (Math.abs(tail) >= TAIL_MOST) return { tail: Math.sign(tail) * TAIL_MOST, tailSpeed: 0 };
  const along = b * TAIL_SWING - TAIL_DECAY * a;
  const across = a * TAIL_SWING + TAIL_DECAY * b;
  return { tail, tailSpeed: fade * (along * cos - across * sin) };
}

/** Advance the cat by dt seconds. */
export function stepRiderCat(cat: RiderCat, at: RackMotion, dt: number): RiderCat {
  return {
    ...stepEars(cat.ears, at.ring ? EARS_HOLD : cat.held, dt),
    ...stepTail(cat, at.lift, dt),
    duck: at.bump ? Math.min(1, cat.duck + DUCK_RATE * dt) : Math.max(0, cat.duck - RISE_RATE * dt),
  };
}

/**
 * The grey cat with three joints more than the others: the head turns at the neck and each ear at its
 * root. They stand here, because the start code needs neither them nor the coat.
 */
export function createGreyCat() {
  const { mesh, pose } = createCatModel(GREY);
  const { bones } = mesh.skeleton;
  const [body, tail] = bones as [Bone, Bone];
  const legHeight = GREY[6];
  /** A joint at this place of the standing cat. */
  function joint(x: number, y: number, z: number, parent: Bone) {
    const bone = new Bone();
    bone.position.set(x, y, z).sub(parent.position);
    parent.add(bone);
    return bone;
  }
  const head = joint(0, legHeight + 0.12, 0.17, body);
  const ears = [-1, 1].map((side) => joint(side * 0.075, legHeight + 0.21, 0.24, head));
  const all = [...bones, head, ...ears];

  const skin = mesh.geometry.getAttribute("skinIndex");
  // The body comes first, then the head, the muzzle and the nose.
  let corner = OVAL;
  const give = (count: number, bone: Bone) => {
    for (const end = corner + count; corner < end; corner++) skin.setX(corner, all.indexOf(bone));
  };
  give(3 * OVAL, head);
  for (const ear of ears) {
    // The ear and its pink inside, then the eye.
    give(2 * CONE, ear);
    give(OVAL, head);
  }
  mesh.bind(new Skeleton(all));

  /** Angles (rad) on top of the pose: the ears forward, the tail up and the nose up. */
  function perk(ear: number, tailUp: number, nose: number) {
    for (const bone of ears) bone.rotation.x = ear;
    tail.rotation.x = tailUp;
    head.rotation.x = -nose;
  }

  return { mesh, pose, perk };
}

/**
 * The grey cat, sitting. Put its mesh on the rack, turned by π around y, at the size of a cat for
 * a child's bicycle (0.6). show draws a state for a lean of the bicycle (rad, to the left).
 */
export function createRiderCat() {
  const { mesh, pose, perk } = createGreyCat();
  // In the order of the model: the body, the tail, then the four legs.
  const [body, , ...others] = mesh.skeleton.bones as [Bone, Bone, ...Bone[]];
  const inverse = new Matrix4();
  const way = new Vector3();

  pose(0, true);
  body.updateMatrix();
  // The back leans around the length of the cat after it tipped back, so z comes last.
  body.rotation.order = "ZYX";
  const legs = others.slice(0, 4).map((bone) => {
    // The middle of the paw, seen from the hip, and its place on the rack.
    const paw = new Vector3(0, 0.031 - bone.position.y, 0.024);
    bone.updateMatrix();
    const place = paw.clone().applyMatrix4(bone.matrix).applyMatrix4(body.matrix);
    return { bone, place, length: paw.length(), straight: paw.normalize() };
  });

  function show(cat: RiderCat, lean: number) {
    const listening = (cat.ears - EARS_REST) / (EARS_UP - EARS_REST);
    pose(0, true);
    perk(cat.ears, cat.tail, NOSE_UP * listening - NOSE_DOWN * cat.duck);
    body.position.y -= DUCK_DEPTH * cat.duck;
    // The cat looks back, so half the lean of the bicycle goes away with a turn to the same side.
    body.rotation.z = -lean / 2;
    body.updateMatrix();
    inverse.copy(body.matrix).invert();
    // Each leg turns and stretches a little, so its paw stays where it is on the rack.
    for (const { bone, place, length, straight } of legs) {
      way.copy(place).applyMatrix4(inverse).sub(bone.position);
      const reach = way.length();
      bone.quaternion.setFromUnitVectors(straight, way.divideScalar(reach));
      bone.scale.setScalar(reach / length);
    }
  }

  show(restingRiderCat, 0);
  return { mesh, show };
}
