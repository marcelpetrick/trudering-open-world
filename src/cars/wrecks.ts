// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Traffic cars thrown by the player's car (REQ-039): each wreck leaves the instanced batch and
 * becomes its own mesh (carWreck.ts) that follows its rigid body (pileup.ts), dented where it is hit
 * or lands, with broken glass and blinking hazard lights. The pile-up decides when a wreck goes.
 */
import type { Object3D } from "three";
import { UNSEEN } from "./carFleet";
import { sample } from "./carCurve";
import { FINISH, PANE, PIECE } from "./carMold";
import { createOwnCar, createOwnMaterial, type OwnCar } from "./carWreck";
import { newDamage, type CarDamage } from "./crashDamage";
import { bodyHeading, fromBodyFrame, toBodyFrame, type Body } from "./flight";
import { CAR_SHAPES, type CarShape } from "./carShapes";
import { crunchPoints, hitCrunch, newCrunch, type Crunch } from "./crunch";
import { flatten } from "./crumple";
import type { Wreck } from "./pileup";
import { gridAt, type Press } from "./press";
import { MAX_DENT, applyDent, dentDepth, hazardLit } from "./wreck";

export { MAX_WRECKS } from "./pileup";

/** A crash of the player's car into an NPC car, in the form of the player's damage model. */
export interface NpcCrash {
  readonly kind: "car";
  /** The hit car; a thrown car keeps its id (REQ-051 counts each car once in a while). */
  readonly id: number;
  /** World [x, z] of the contact on the NPC car. */
  readonly point: readonly [number, number];
  /** Unit [x, z] from the NPC car towards the player's car. */
  readonly normal: readonly [number, number];
  /** Closing speed along the normal in m/s. */
  readonly impactSpeed: number;
}

/** A hit on a wreck: the world point, the unit world direction it pushes the body in, m/s. */
export interface WreckHit {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dent: readonly [number, number, number];
  readonly speed: number;
}

/** A pane cracks from this hit speed (km/h) and shatters from SHATTER_KMH (as REQ-036). */
const CRACK_KMH = 15;
const SHATTER_KMH = 35;

/** Cracked glass: some corners of its splinters shine, at most this bright (linear). */
const CRAZE = 0.55;
const crazing = (corner: number) => ((Math.imul(corner + 1, 0x9e3779b1) >>> 16) / 65536) ** 4;

/**
 * Folded sheet is marked with at most this much; from HOLE on the shader leaves the sheet out where a
 * door was (carMaterial.ts). The mark goes this far (m) beyond the door.
 */
const FOLDED = 0.9;
const HOLE = 1;
const AROUND_DOOR = 0.25;
/** The mark of a lid goes this far (m) towards the cabin and this far out (share of the width). */
const AROUND_LID = [0.1, 0.3] as const;
const LID_SHARE = 0.475;

/** A hit this fast (m/s, 40 km/h as A-33) knocks off the lid at that end of the car. */
const LID_SPEED = 40 / 3.6;
/** The length of a lid as a share of the width of the car. */
const LID = 0.78;

/** Glass and lamps break where the car is pressed down by this share of its height (REQ-082). */
const BREAKS = 0.15;

/** A hanging bumper turns down this far (rad) about the side that still holds, and swings out. */
const HANG = 0.17;
const SWING_OUT = 0.12;
/** Height (m) of the middle of a bumper above the lower edge of the body. */
const BUMPER_MIDDLE = 0.19;
/** A car that moves up or down slower than this (m/s) for so long (s) stands on the ground. */
const STEADY = 0.5;
const SETTLED = 0.2;

/** Something that comes off a car: its place and heading in the world, its length or diameter (m). */
export interface Loose {
  readonly kind: "bumper" | "cap" | "glass" | "wheel" | "door" | "lid";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
  readonly length: number;
}

/** Steps and pictures from one new mesh to the next one of a pressed car: 15 a second at 60 pictures. */
const FLATTEN_EVERY = 8;

interface Shown extends OwnCar {
  readonly id: number;
  readonly glass: Map<number, number>;
  readonly shape: CarShape;
  /** How deep the hits went (REQ-082), and how much that folds the sheet at each vertex. */
  readonly crunch: Crunch;
  readonly folds: Float32Array;
  /** What a tank has pressed down (REQ-082), and which of its changes the mesh shows. */
  press: Press | undefined;
  pressedAt: number;
  /** A hit has changed its form, and the mesh does not show it yet. */
  stale: boolean;
  /** Its turn to be made anew; the lowest one is the next. */
  turn: number;
  /** The damage as drawn (REQ-068). */
  damage: CarDamage;
  body: Body;
  time: number;
  /** For so long (s) it has stood on its wheels; the ground under it is dark from SETTLED on. */
  settled: number;
}

const showGlass = (item: Shown) => {
  item.showPanes((pane) => item.glass.get(pane) !== 2, item.settled >= SETTLED);
};

/** Shows the lamps, the driver and the turn of the wheels where they have changed. */
function show(item: Shown, next: Partial<OwnCar["pose"]>) {
  const { pose } = item;
  const names = Object.keys(next) as (keyof typeof pose)[];
  if (names.every((name) => pose[name] === next[name])) return;
  Object.assign(pose, next);
  item.showPose();
}

/** The mesh stands on its bottom centre; the body turns about the centre of its box. */
function place({ mesh }: Shown, body: Body) {
  const [x, y, z] = fromBodyFrame(body, 0, -body.halfHeight, 0);
  mesh.position.set(x, y, z);
  mesh.quaternion.set(body.qx, body.qy, body.qz, body.qw);
}

/** The pane a push hits, from its direction and place in the mesh frame; 0 for none. */
export function paneOf(direction: readonly number[], point: readonly number[]): number {
  const [dx = 0, dy = 0, dz = 0] = direction;
  if (Math.abs(dy) > Math.max(Math.abs(dx), Math.abs(dz))) {
    // From above (the roof pushed down) the front or rear window breaks; never from below.
    if (dy > 0) return 0;
    return (point[2] ?? 0) >= 0 ? PANE.front : PANE.rear;
  }
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? PANE.lowX : PANE.highX;
  return dz < 0 ? PANE.front : PANE.rear;
}

/**
 * Keeps the wrecks as children of `parent`. New wrecks copy the shadow settings and layers of
 * `template` (the batch of NPC cars). `onShatter` hears the world centre of each pane that
 * shatters, for the falling glass. Without `hazards` the lamps stay dark: nobody is in the car.
 */
export function createWrecks(
  parent: Object3D,
  template: Object3D,
  onShatter?: (at: { x: number; y: number; z: number }, body: Body, id: number) => void,
  hazards = true,
) {
  const material = createOwnMaterial();
  const shown = new Map<number, Shown>();
  /** The steps and pictures since the last new mesh of a pressed car, and how many meshes were made. */
  let waited = FLATTEN_EVERY;
  let turns = 0;

  function add(mesh: OwnCar["mesh"]) {
    mesh.name = "NPC wreck";
    mesh.castShadow = template.castShadow;
    mesh.receiveShadow = true;
    mesh.layers.mask = template.layers.mask;
    parent.add(mesh);
  }

  function drop(mesh: OwnCar["mesh"]) {
    parent.remove(mesh);
    mesh.dispose();
    mesh.geometry.dispose();
  }

  function create(wreck: Wreck): Shown {
    const own = createOwnCar(wreck, material);
    const item: Shown = {
      ...own,
      ...{ shape: CAR_SHAPES[wreck.variant] as CarShape, crunch: newCrunch() },
      folds: new Float32Array(own.form.pieces.length),
      ...{ id: wreck.id, body: wreck.body, damage: newDamage() },
      ...{ glass: new Map(), time: 0, settled: SETTLED, press: undefined, pressedAt: 0, turn: 0 },
      stale: false,
    };
    add(item.mesh);
    const lit = hazards ? 1 : 0;
    show(item, { left: lit, right: lit });
    shown.set(wreck.id, item);
    return item;
  }

  function remove(item: Shown) {
    drop(item.mesh);
    shown.delete(item.id);
  }

  /** The world centre of a pane of the wreck. */
  function paneCentre(item: Shown, pane: number) {
    const sum = [0, 0, 0];
    let count = 0;
    item.form.panes.forEach((at, i) => {
      if (at !== pane) return;
      for (let k = 0; k < 3; k++) sum[k] = (sum[k] as number) + (item.rest[i * 3 + k] as number);
      count += 1;
    });
    const [x, y, z] = sum.map((value) => value / count) as [number, number, number];
    const [wx, wy, wz] = fromBodyFrame(item.body, x, y - item.body.halfHeight, z);
    return { x: wx, y: wy, z: wz };
  }

  function breakGlass(item: Shown, pane: number, kmh: number) {
    if (pane === 0 || kmh < CRACK_KMH - 1e-9) return;
    const previous = item.glass.get(pane) ?? 0;
    if (previous === 2) return;
    const state = kmh >= SHATTER_KMH - 1e-9 || previous === 1 ? 2 : 1;
    item.glass.set(pane, state);
    if (state === 1) {
      item.mark((at) => (item.form.panes[at] === pane ? CRAZE * crazing(at) : undefined));
      return;
    }
    showGlass(item);
    onShatter?.(paneCentre(item, pane), item.body, item.id);
  }

  /** What is lost shrinks to a point inside the car. */
  function leaveOut(points: Float32Array, item: Shown) {
    const { bumpers, wheels } = item.damage;
    const gone = new Set<number>();
    bumpers.forEach((bumper, end) => bumper === "lost" && gone.add(PIECE.bumper + end));
    wheels.forEach((lost, wheel) => lost && gone.add(PIECE.wheel + wheel));
    if (gone.size === 0) return;
    item.form.pieces.forEach((piece, i) => {
      if (gone.has(piece)) points.set([0, 0.2, 0], 3 * i);
    });
  }

  /**
   * Puts every vertex at its place: after the dents the crumpled ends and sides, then the bumpers that
   * hang, then what a tank has pressed. What is lost goes last.
   */
  function reshape(item: Shown) {
    const { form, design, damage, shape, folds, crunch } = item;
    const { halfLength, halfWidth } = item.body;
    const { bumpers, hinges, wheels } = damage;
    const middle = design.sill + BUMPER_MIDDLE;
    item.reshape((points) => {
      crunchPoints(points, folds, form, shape, design, crunch, wheels);
      bumpers.forEach((bumper, end) => {
        if (bumper !== "hanging") return;
        const hinge = (hinges[end] as number) * halfWidth;
        const nose = (end === 0 ? 1 : -1) * halfLength;
        const drop = Math.sign(hinge) * HANG;
        const [cos, sin] = [Math.cos(drop), Math.sin(drop)];
        form.pieces.forEach((piece, i) => {
          if (piece !== PIECE.bumper + end) return;
          const at = 3 * i;
          const [x, y, z] = points.subarray(at, at + 3) as unknown as [number, number, number];
          const [dx, dy] = [x - hinge, y - middle];
          const out = (Math.abs(dx) * SWING_OUT * nose) / halfLength;
          points.set([hinge + dx * cos - dy * sin, middle + dx * sin + dy * cos, z + out], at);
        });
      });
      if (item.press) flatten(points, form, design, item.press);
      leaveOut(points, item);
    });
  }

  /** How flat a tank has pressed the car at a point: 0 as it was, 1 on the road. */
  function flatAt({ press, rest }: Shown, i: number) {
    if (!press) return 0;
    const x = rest[3 * i] as number;
    const z = rest[3 * i + 2] as number;
    return 1 - gridAt(press, press.low, x, z) / gridAt(press, press.whole, x, z);
  }

  /** Tells whether the sheet at a vertex belongs to a door that is gone, or is just beside it. */
  function tornDoors({ damage, design, rest, shape, form }: Shown) {
    const { doors } = damage;
    if (!doors.includes(true)) return () => false;
    const [front, back] = design.doors;
    const shoulder = sample(design.shoulder);
    return (i: number) => {
      const [x, y, z] = rest.subarray(3 * i, 3 * i + 3) as unknown as [number, number, number];
      if (!doors[x > 0 ? 0 : 1] || form.pieces[i] !== PIECE.body) return false;
      // Beside the bonnet the mark stays on the wing.
      const inside = z > design.cowl - AROUND_LID[0] ? LID_SHARE : 0.25;
      const beside = Math.abs(x) > inside * shape.width && y < shoulder(z) + 0.02;
      return beside && z < front + AROUND_DOOR && z > back - AROUND_DOOR;
    };
  }

  /** Tells whether the sheet at a vertex belongs to a lid that is gone, or is just beside it. */
  function tornLids({ crunch, design, rest, shape, form }: Shown) {
    const [bonnet, boot] = crunch.lids;
    if (!bonnet && !boot) return () => false;
    return (i: number) => {
      const [x, , z] = rest.subarray(3 * i, 3 * i + 3) as unknown as [number, number, number];
      if (form.pieces[i] !== PIECE.body || Math.abs(x) > LID_SHARE * shape.width) return false;
      const [front, back] = [design.cowl - AROUND_LID[0], design.base + AROUND_LID[1]];
      return (bonnet && z > front) || (boot && z < back);
    };
  }

  /** The dented paint folds and is scraped, the more the deeper the dent is; pressed lamps break. */
  function crumple(item: Shown) {
    const { form, offsets, folds } = item;
    const torn = tornDoors(item);
    const open = tornLids(item);
    item.mark((i) => {
      const flat = flatAt(item, i);
      const piece = form.pieces[i] as number;
      if (piece >= PIECE.lamp && piece < PIECE.lamp + 4) return flat > BREAKS ? 1 : undefined;
      const finish = form.finishes[i];
      // The number plate on a boot lid goes with it.
      if ((finish === FINISH.paint || finish === FINISH.plate) && open(i)) return HOLE;
      if (finish !== FINISH.paint) return undefined;
      if (torn(i)) return HOLE;
      const [x, y, z] = [offsets[3 * i], offsets[3 * i + 1], offsets[3 * i + 2]] as [
        number,
        number,
        number,
      ];
      const dent = Math.sqrt(x * x + y * y + z * z) / MAX_DENT;
      return Math.min(FOLDED, Math.max(flat, folds[i] as number, dent));
    });
  }

  /** REQ-082: makes the mesh anew: the hits, and what the tank has pressed down. */
  function renew(item: Shown) {
    const { press } = item;
    const pressed = press !== undefined && press.version !== item.pressedAt;
    item.stale = false;
    // The shader turns the wheels about their axles, but these lie on the road.
    if (pressed) show(item, { turn: 0, steer: 0 });
    reshape(item);
    crumple(item);
    if (!pressed) return;
    item.pressedAt = press.version;
    const broken = new Set(
      Array.from(item.form.panes, (pane, i) => (pane !== 0 && flatAt(item, i) > BREAKS ? pane : 0)),
    );
    for (const pane of broken) breakGlass(item, pane, SHATTER_KMH);
  }

  /** A place of the car (its own frame, from the ground up) in the world. */
  function at({ body }: Shown, x: number, y: number, z: number) {
    const [wx, wy, wz] = fromBodyFrame(body, x, y - body.halfHeight, z);
    return { x: wx, y: wy, z: wz };
  }

  return {
    get size() {
      return shown.size;
    },
    has(id: number) {
      return shown.has(id);
    },
    /**
     * REQ-073: shows a hit car deep below the ground until the returned function runs, so that the
     * first crash finds the shader ready.
     */
    rehearse(): () => void {
      const { mesh } = createOwnCar({ id: 0, variant: 0, paint: 0 }, material);
      mesh.position.y = UNSEEN;
      mesh.frustumCulled = false;
      add(mesh);
      return () => {
        drop(mesh);
      };
    },
    /** Takes all meshes away and frees them and their material (REQ-080). */
    dispose() {
      for (const item of [...shown.values()]) remove(item);
      material.dispose();
    },
    /** One mesh per wreck, at the pose of its body; meshes of wrecks that went are dropped. */
    sync(wrecks: readonly Wreck[]) {
      waited += 1;
      for (const item of [...shown.values()]) {
        if (!wrecks.some(({ id }) => id === item.id)) remove(item);
      }
      for (const wreck of wrecks) {
        const before = shown.get(wreck.id);
        const item = before ?? create(wreck);
        item.body = wreck.body;
        item.press = wreck.press;
        place(item, item.body);
        if (!before && item.press && item.press.version > 0) renew(item);
      }
    },
    /** REQ-104: draws each one at the body that `bodyOf` gives for its own, until the next `sync`. */
    stand(bodyOf: (id: number, body: Body) => Body) {
      for (const item of shown.values()) place(item, bodyOf(item.id, item.body));
    },
    /**
     * REQ-082: call it once for each picture. It shows the hits and what the tank has pressed, but
     * for one car at most, because a new mesh takes some milliseconds. They take turns. The tank
     * changes a car in nearly every step, so what it presses does not show in every picture.
     */
    refresh() {
      waited += 1;
      let next: Shown | undefined;
      const isPressed = ({ press, pressedAt }: Shown) => press && press.version !== pressedAt;
      for (const item of shown.values()) {
        const late = waited >= FLATTEN_EVERY && isPressed(item);
        if ((item.stale || late) && (!next || item.turn < next.turn)) next = item;
      }
      if (!next) return;
      if (isPressed(next)) waited = 0;
      next.turn = turns += 1;
      renew(next);
    },
    /** Dents the wreck at the hit (refresh shows it) and cracks or shatters the pane there. */
    dent(id: number, hit: WreckHit) {
      const item = shown.get(id);
      if (!item) return;
      const { body } = item;
      const [x, y, z] = toBodyFrame(body, hit.x, hit.y, hit.z);
      const [dx, dy, dz] = toBodyFrame(
        body,
        body.x + hit.dent[0],
        body.y + hit.dent[1],
        body.z + hit.dent[2],
      );
      const lift = body.halfHeight;
      hitCrunch(item.crunch, item.shape, item.design, {
        x,
        z,
        dent: [dx, dy, dz],
        speed: hit.speed,
      });
      applyDent(item.rest, item.offsets, {
        x,
        y: y + lift,
        z,
        dx,
        dy,
        dz,
        depth: dentDepth(hit.speed),
      });
      item.stale = true;
      breakGlass(item, paneOf([dx, dy, dz], [x, y, z]), hit.speed * 3.6);
    },
    /** REQ-098: the wheels, the lean and the lamps of the car that the player drives. */
    pose(id: number, next: Partial<OwnCar["pose"]>) {
      const item = shown.get(id);
      if (item) show(item, next);
    },
    paint: (id: number, hex: number) => shown.get(id)?.repaint(hex),
    /** REQ-098: takes a share of the dents out again, as the repair does. */
    mend(id: number, share: number) {
      const item = shown.get(id);
      if (!item) return;
      const { offsets, crunch } = item;
      const left = 1 - share;
      offsets.forEach((offset, i) => (offsets[i] = offset * left));
      crunch.ends.forEach((depth, i) => (crunch.ends[i] = depth * left));
      for (const side of crunch.sides) side.depth *= left;
      crunch.roof *= left;
      item.stale = true;
    },
    /** REQ-082: a hard hit knocks off the lid at that end of the car, the bonnet or the boot. */
    unlid(id: number, { x, y, z, speed }: Omit<WreckHit, "dent">): Loose[] {
      const item = shown.get(id);
      if (!item || speed < LID_SPEED - 1e-9) return [];
      const { body, crunch } = item;
      const end = toBodyFrame(body, x, y, z)[2] > 0 ? 0 : 1;
      if (crunch.lids[end]) return [];
      crunch.lids[end] = true;
      item.stale = true;
      const length = 2 * LID * body.halfWidth;
      return [{ kind: "lid", x, y, z, heading: bodyHeading(body), length }];
    },
    /**
     * REQ-068: shows the damage of a car: broken lamps, a bumper that hangs or is lost, a wheel or
     * a door that is gone (REQ-082). Returns what has come off since the last call.
     */
    wear(id: number, damage: CarDamage): Loose[] {
      const item = shown.get(id);
      if (!item) return [];
      const before = item.damage;
      item.damage = {
        ...damage,
        ...{ bumpers: [...damage.bumpers], hinges: [...damage.hinges] },
        ...{ lamps: [...damage.lamps], caps: [...damage.caps] },
        ...{ wheels: [...damage.wheels], doors: [...damage.doors] },
      };
      const loose: Loose[] = [];
      const { halfLength, halfWidth } = item.body;
      const heading = bodyHeading(item.body);
      const { design, form } = item;
      const middle = design.sill + BUMPER_MIDDLE;
      const drop = (
        kind: Loose["kind"],
        corner: number,
        x: number,
        y: number,
        z: number,
        length = 0,
      ) => {
        const [side, end] = [corner % 2 === 0 ? 1 : -1, corner < 2 ? 1 : -1];
        loose.push({ kind, ...at(item, side * x, y, end * z), heading, length });
      };
      for (let corner = 0; corner < 4; corner++) {
        const axle = corner < 2 ? design.front : -design.rear;
        if (damage.caps[corner] && !before.caps[corner])
          drop("cap", corner, halfWidth + 0.1, design.wheel, axle);
        if (damage.wheels[corner] && !before.wheels[corner])
          drop("wheel", corner, halfWidth + 0.15, design.wheel, axle, 2 * design.wheel);
        if (!damage.lamps[corner] || before.lamps[corner]) continue;
        const lamp = corner < 2 ? design.headlamp : design.taillamp;
        drop("glass", corner, halfWidth - 0.26, lamp.low[0], halfLength + 0.1);
        item.mark((i) => (form.pieces[i] === PIECE.lamp + corner ? 1 : undefined));
      }
      damage.bumpers.forEach((bumper, end) => {
        if (bumper === "lost" && before.bumpers[end] !== "lost")
          drop("bumper", 2 * end, 0, middle, halfLength + 0.1, 2 * halfWidth);
      });
      const [front, back] = design.doors;
      damage.doors.forEach((torn, side) => {
        if (torn && !before.doors[side])
          drop("door", side, halfWidth + 0.15, 0.6, (front + back) / 2, front - back);
      });
      const changed = (["bumpers", "wheels", "doors"] as const).some((part) =>
        damage[part].some((state, i) => state !== before[part][i]),
      );
      if (changed) item.stale = true;
      return loose;
    },
    /**
     * Blinks the hazard lights of the cars that nobody drives, turns the wheels of those that roll,
     * and shows who sits in them: `driver` of CarPose, 0 for nobody.
     */
    update(
      seconds: number,
      waits: (id: number) => boolean = () => hazards,
      driver: (id: number) => number = () => 0,
    ) {
      for (const item of shown.values()) {
        const { id, body, design } = item;
        item.time += seconds;
        const lit = waits(id) && hazardLit(item.time) ? 1 : 0;
        const heading = bodyHeading(body);
        const ahead = body.vx * Math.sin(heading) + body.vz * Math.cos(heading);
        const before = item.settled;
        const stands = body.face === "wheels" && Math.abs(body.vy) < STEADY;
        item.settled = stands ? before + seconds : 0;
        const rolls = stands && item.pressedAt === 0;
        const turn = rolls ? item.pose.turn + (ahead * seconds) / design.wheel : item.pose.turn;
        show(item, { left: lit, right: lit, driver: driver(id), turn });
        if (before >= SETTLED !== item.settled >= SETTLED) showGlass(item);
      }
    },
  };
}

export type Wrecks = ReturnType<typeof createWrecks>;
