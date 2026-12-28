// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The grey cat on the rear rack of the bicycle (REQ-093): it sits, looks ahead past the rider, bobs
 * its tail over bumps and perks up its ears at a ring of the bell. It never leaves the rack.
 * bicycleRide.ts puts it there.
 */
import {
  Bone,
  Box3,
  CatmullRomCurve3,
  Euler,
  Matrix3,
  Matrix4,
  Quaternion,
  Skeleton,
  Vector3,
  type BufferAttribute,
} from "three";
import { CONE, type Coat, createCatModel, OVAL } from "./model";

const GREY: Coat = [0x8d949c, 0x656c75, 0xd9a3a6, 0xd5d8db, 0.28, 0.135, 0.27, 0.042, 0.04, 0.043];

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
/** A duck takes 0.1 s, getting up 0.4 s; it lowers the back by this share of its height. */
const DUCK_RATE = 10;
const RISE_RATE = 2.5;
const DUCK_DEPTH = 0.18;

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

type Place = readonly [x: number, y: number, z: number];

/**
 * The sitting shape, in m before scaling: the rack is at y = 0, the cat looks along +z and its left
 * is +x. First the corner where each part begins, in the order of model.ts.
 */
const HEAD = OVAL;
const EARS = 4 * OVAL;
const TAIL = EARS + 2 * (2 * CONE + OVAL);
const LEGS = TAIL + 2 * OVAL;
/** The head goes up and back by this much from its place on the standing cat. */
const HEAD_MOVE = new Vector3(0, 0.07, -0.13);
/** The head turns to its left by this angle (rad), to look past the rider. */
const LOOK_ASIDE = 0.45;
/** The back leans with the bicycle about this place in the rump, so the rump stays on the rack. */
const RUMP: Place = [0, 0.082, -0.1];
/** The back: its half size, how far it is tipped up (rad) and its middle. */
const BACK: Place = [0.135, 0.145, 0.28];
const BACK_UP = 0.96;
const BACK_AT: Place = [0, 0.256, -0.07];
/** The back is this much narrower at the shoulders, and wider at the rump. */
const TAPER = 0.2;
/** The top of a front leg in the chest and the middle of its paw, on the left side. */
const SHOULDER: Place = [0.05, 0.35, 0.045];
const FRONT_PAW: Place = [0.058, 0.031, 0.125];
/** The tail bobs about this place at the corner of the rack. */
const TAIL_ROOT: Place = [0.17, 0.07, -0.21];
/** The way of the tail: out of the rump, around the left side and down beside the rack. */
const TAIL_WAY: readonly Place[] = [
  [0.02, 0.1, -0.18],
  [0.13, 0.075, -0.24],
  [0.21, 0.06, -0.15],
  [0.225, 0.03, 0.01],
  [0.22, -0.02, 0.16],
  [0.215, -0.02, 0.27],
];
/** The rings of the stem and of the darker tip: how far along the tail, and how thick. */
const STEM = [
  [0, 0],
  [0.03, 0.7],
  [0.08, 0.95],
  [0.2, 1],
  [0.32, 1],
  [0.44, 1],
  [0.56, 1],
  [0.67, 1],
  [0.7, 0],
] as const;
const TIP = [
  [0.62, 0],
  [0.65, 1.02],
  [0.71, 1.02],
  [0.78, 1.02],
  [0.85, 1],
  [0.91, 0.9],
  [0.96, 0.7],
  [0.99, 0.4],
  [1, 0],
] as const;

/** The places of the corners and the directions that they face. */
type Shape = Record<"position" | "normal", BufferAttribute>;

/** Gives the oval that begins at a corner a new half size, tilt about x (rad) and middle. */
function mould(shape: Shape, first: number, half: Place, tilt: number, middle: Place) {
  const { position: at, normal } = shape;
  const corner = new Vector3();
  const corners = Array.from({ length: OVAL }, (_, i) => first + i);
  const box = new Box3();
  for (const i of corners) box.expandByPoint(corner.fromBufferAttribute(at, i));
  const from = box.getCenter(new Vector3());
  const size = new Vector3(...half).divide(box.getSize(new Vector3()).divideScalar(2));
  const turn = new Quaternion().setFromEuler(new Euler(tilt, 0, 0));
  const to = new Matrix4().compose(new Vector3(...middle), turn, size);
  const facing = new Matrix3().getNormalMatrix(to);
  for (const i of corners) {
    at.setXYZ(i, ...corner.fromBufferAttribute(at, i).sub(from).applyMatrix4(to).toArray());
    normal.setXYZ(i, ...corner.fromBufferAttribute(normal, i).applyNormalMatrix(facing).toArray());
  }
}

/** Bends the oval that begins at a corner into a piece of the tail: its rows become the rings. */
function bend({ position, normal }: Shape, first: number, rings: typeof STEM | typeof TIP) {
  const way = new CatmullRomCurve3(TAIL_WAY.map((place) => new Vector3(...place)));
  const around = OVAL / rings.length;
  rings.forEach(([along, thick], row) => {
    const middle = way.getPoint(along);
    const ahead = way.getTangent(along);
    const up = new Vector3(0, 1, 0).projectOnPlane(ahead).normalize();
    const side = new Vector3().crossVectors(ahead, up);
    for (let i = 0; i < around; i++) {
      const angle = (i * 2 * Math.PI) / (around - 1);
      const out = up
        .clone()
        .multiplyScalar(-Math.cos(angle))
        .addScaledVector(side, Math.sin(angle));
      const corner = middle.clone().addScaledVector(out, thick * GREY[7]);
      position.setXYZ(first + row * around + i, ...corner.toArray());
      // The ends are round: there it faces along the tail.
      out.multiplyScalar(thick).addScaledVector(ahead, Math.sign(row - 1) * (1 - thick) ** 2);
      normal.setXYZ(first + row * around + i, ...out.normalize().toArray());
    }
  });
}

/** Folds the standing cat into the sitting one. */
function fold(shape: Shape) {
  const at = shape.position;
  mould(shape, 0, BACK, -BACK_UP, BACK_AT);
  const axis = new Vector3(0, Math.sin(BACK_UP), Math.cos(BACK_UP));
  const middle = new Vector3(...BACK_AT);
  const corner = new Vector3();
  for (let i = 0; i < OVAL; i++) {
    corner.fromBufferAttribute(at, i);
    // From -1 at the rump to 1 at the shoulders.
    const along = corner.clone().sub(middle).dot(axis) / BACK[2];
    at.setX(i, corner.x * (1 - TAPER * along));
  }
  for (let i = HEAD; i < TAIL; i++)
    at.setXYZ(i, ...corner.fromBufferAttribute(at, i).add(HEAD_MOVE).toArray());
  bend(shape, TAIL, STEM);
  bend(shape, TAIL + OVAL, TIP);
  [-1, 1].forEach((side, index) => {
    const front = LEGS + 2 * index * OVAL;
    const rear = front + 4 * OVAL;
    const [top, paw] = [SHOULDER, FRONT_PAW];
    const length = Math.hypot(top[1] - paw[1], top[2] - paw[2]);
    const middle: Place = [side * 0.056, (top[1] + paw[1]) / 2, (top[2] + paw[2]) / 2];
    const tilt = Math.atan2(top[2] - paw[2], top[1] - paw[1]);
    mould(shape, front, [0.042, length / 2 + 0.01, 0.045], tilt, middle);
    mould(shape, front + OVAL, [0.041, 0.031, 0.06], 0, [side * paw[0], paw[1], paw[2] + 0.02]);
    // The thigh and the shin lie folded at the side of the rump, on a long flat foot.
    mould(shape, rear, [0.055, 0.105, 0.15], 0.25, [side * 0.108, 0.125, -0.06]);
    mould(shape, rear + OVAL, [0.04, 0.028, 0.1], 0, [side * 0.132, 0.028, 0.035]);
  });
}

/**
 * The grey cat, sitting. Put its mesh on the rack, looking ahead, at the size of a cat for a
 * child's bicycle (0.6). show draws a state for a lean of the bicycle (rad, to the left).
 */
export function createRiderCat() {
  const { mesh, perk } = createGreyCat();
  // In the order of the model: the body, the tail, the front and the rear legs, then the head.
  const { bones } = mesh.skeleton;
  const [body, tail, right, left, still, , head] = bones as [
    Bone,
    Bone,
    Bone,
    Bone,
    Bone,
    Bone,
    Bone,
  ];
  const { geometry } = mesh;
  fold(geometry.attributes as Shape);

  // Only the back with the head leans and ducks. All paws and the folded legs stay on the rack.
  const skin = geometry.getAttribute("skinIndex");
  for (const part of [1, 3, 4, 5, 6, 7])
    for (let i = 0; i < OVAL; i++) skin.setX(LEGS + part * OVAL + i, bones.indexOf(still));
  for (const bone of [tail, right, left, still]) mesh.add(bone);
  still.position.set(0, 0, 0);
  tail.position.set(...TAIL_ROOT);
  body.position.set(...RUMP);
  head.position.add(HEAD_MOVE).sub(body.position);
  head.rotation.order = "YXZ";
  body.updateMatrix();
  const legs = [right, left].map((bone, index) => {
    const side = 2 * index - 1;
    bone.position.set(side * FRONT_PAW[0], FRONT_PAW[1], FRONT_PAW[2]);
    const shoulder = new Vector3(side * SHOULDER[0], SHOULDER[1], SHOULDER[2]);
    const straight = shoulder.clone().sub(bone.position);
    const length = straight.length();
    return { bone, shoulder: shoulder.sub(body.position), length, straight: straight.normalize() };
  });
  mesh.bind(new Skeleton(bones));
  const way = new Vector3();

  function show(cat: RiderCat, lean: number) {
    const listening = (cat.ears - EARS_REST) / (EARS_UP - EARS_REST);
    // The tail points ahead here, so it goes up with a turn to the other side.
    perk(cat.ears, -cat.tail, NOSE_UP * listening - NOSE_DOWN * cat.duck);
    head.rotation.y = LOOK_ASIDE;
    const height = 1 - DUCK_DEPTH * cat.duck;
    body.scale.y = height;
    head.scale.y = 1 / height;
    body.position.y = RUMP[1] * height;
    // The bicycle turns the cat by -lean about z, and the cat takes half of it back.
    body.rotation.z = lean / 2;
    body.updateMatrix();
    // Each front leg turns and stretches a little from its paw to the shoulder.
    for (const { bone, shoulder, length, straight } of legs) {
      way.copy(shoulder).applyMatrix4(body.matrix).sub(bone.position);
      const reach = way.length();
      bone.quaternion.setFromUnitVectors(straight, way.divideScalar(reach));
      bone.scale.setScalar(reach / length);
    }
  }

  show(restingRiderCat, 0);
  return { mesh, show };
}
