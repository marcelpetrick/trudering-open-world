// SPDX-License-Identifier: GPL-3.0-or-later
import { reserveBoxes } from "./barrierMesh";
import { barrierPieces } from "./barriers";
import { MeshBuilder, yawFor } from "./geometry";
import type { Rgb, Vec3 } from "./geometry";
import type { LensKind, LensRecord } from "./lights";
import type { HeightAt, MarkingRecord, XZ } from "./markings";
import type { PlaySite } from "./play";
import { signSize, signUv } from "./signFaces";
import type { SpeedTrapRecord } from "./speedTrap";

export interface SignalRecord {
  readonly x: number;
  readonly z: number;
  /** The direction the lenses face, radians from +x toward +z. */
  readonly heading: number;
  readonly kind: "car" | "ped";
  readonly group: number;
  /** A second head hangs over the road, on an arm of the mast that reaches so far (m). */
  readonly arm?: number;
}

export interface BusStopRecord {
  readonly x: number;
  readonly z: number;
  /** Points away from the road. */
  readonly heading: number;
  readonly shelter: boolean;
  readonly bench: boolean;
  readonly bin: boolean;
}

/** x, z and heading in radians from +x toward +z. */
export type OrientedSite = readonly [number, number, number];

/** x, z and, where the map tells more, the heading that it faces. */
export type SeatSite = readonly [x: number, z: number, heading?: number];

/** x, z of the middle of the goal line, the heading into the pitch, and the width in metres. */
export type GoalSite = readonly [number, number, number, number];

/** The content of streetlife.json (see pipeline/streetlife.py). */
export interface StreetLifeData {
  markings: MarkingRecord[];
  manholes: XZ[];
  signals: SignalRecord[];
  /** OSM nodes at the ends of the controlled traffic lanes. */
  signalNodes: number[];
  /**
   * One record per controlled approach: the OSM node, the travel heading toward it (radians
   * from +x toward +z) and the signal group of its light.
   */
  signalApproaches: (readonly [number, number, number])[];
  /** x, z and the heading of the arm toward the road. */
  lamps: (readonly [number, number, number])[];
  /** x, z, the heading the face points to, and the sign code. */
  signs: (readonly [number, number, number, string])[];
  busStops: BusStopRecord[];
  hedges: BarrierRecord[];
  fences: BarrierRecord[];
  bollards: XZ[];
  benches: SeatSite[];
  bins: XZ[];
  bikeStands: OrientedSite[];
  postBoxes: OrientedSite[];
  parkedCars: OrientedSite[];
  speedTraps: SpeedTrapRecord[];
  /** The sports ground (REQ-069, pipeline/sports.py). */
  goals: GoalSite[];
  floodlights: OrientedSite[];
  hoops: OrientedSite[];
  /** Table tennis tables; the heading is that of the long side. */
  tables: OrientedSite[];
  /** The play equipment of the school yards (play.ts); an older world file has no such list. */
  play?: PlaySite[] | undefined;
}

/**
 * An open gate: its middle in metres along the line, its width, and the side on which its open
 * leaves stand (left 1, right -1, no leaf 0). At an end of the line only a part of it opens.
 */
export type GateRecord = readonly [along: number, width: number, side: number];

/** A mapped hedge or fence: its line and height in metres. */
export interface BarrierRecord {
  readonly p: readonly XZ[];
  readonly h: number;
  /**
   * What the map tells about a fence; without it the place of the line chooses. `bars` are of
   * metal: the pickets in a colour of the wire.
   */
  readonly look?: "mesh" | "pickets" | "boards" | "bars";
  /** The railing of a bridge: it also stops a walker, so nobody falls down (REQ-067). */
  readonly rail?: boolean;
  /** The openings, which a vehicle passes (pipeline/gates.py). */
  readonly gates?: readonly GateRecord[];
}

export function emptyStreetLife(): StreetLifeData {
  return {
    markings: [],
    manholes: [],
    signals: [],
    signalNodes: [],
    signalApproaches: [],
    lamps: [],
    signs: [],
    busStops: [],
    hedges: [],
    fences: [],
    bollards: [],
    benches: [],
    bins: [],
    bikeStands: [],
    postBoxes: [],
    parkedCars: [],
    speedTraps: [],
    goals: [],
    floodlights: [],
    hoops: [],
    tables: [],
    play: [],
  };
}

const POLE: Rgb = [0.42, 0.44, 0.46];
const SIGNAL_POLE: Rgb = [0.3, 0.31, 0.32];
const HOUSING: Rgb = [0.05, 0.05, 0.05];
const WHITE_EDGE: Rgb = [0.85, 0.86, 0.86];
const SIGNAL_HEIGHT = { car: 3.9, ped: 2.9 } as const;
/** A mast with an arm: its height and the middle of the head on the arm. */
const MAST = { height: 6.1, middle: 5.4 };
/** The height of a signal post in metres. */
export const signalHeight = ({ kind, arm = 0 }: Pick<SignalRecord, "kind" | "arm">) =>
  arm > 0 ? MAST.height : SIGNAL_HEIGHT[kind];
const BUTTON: Rgb = [0.95, 0.75, 0.1];
const FRAME: Rgb = [0.25, 0.27, 0.3];
const GLASS: Rgb = [0.62, 0.72, 0.78];
const WOOD: Rgb = [0.55, 0.38, 0.22];
const BIN: Rgb = [0.3, 0.33, 0.3];
const BOLLARD_WHITE: Rgb = [0.85, 0.85, 0.83];
const COLLECTION_LABEL: Rgb = [0.85, 0.84, 0.77];
const POST_YELLOW: Rgb = [0.98, 0.67, 0.02];
const STAINLESS: Rgb = [0.56, 0.59, 0.61];
const CAMERA: Rgb = [0.6, 0.62, 0.63];
const NET: Rgb = [0.72, 0.74, 0.76];
const RING: Rgb = [0.85, 0.25, 0.05];
const TABLE_TOP: Rgb = [0.1, 0.24, 0.3];
const CONCRETE: Rgb = [0.5, 0.5, 0.48];

const LAMP = { height: 6.5, radius: 0.07, reach: 1.35, lensDrop: 0.205, lensRadius: 0.22 };
/** The glass of a lamp hangs so high (m) above the foot of its post (REQ-075). */
export const LENS_HEIGHT = LAMP.height - LAMP.lensDrop;
const SIGN_BOTTOM = 2.2;
/** Height under the bar and depth of the net at the ground, by the width of the goal (m). */
export const goalSize = (width: number) =>
  width > 6 ? { height: 2.44, depth: 2 } : { height: 2, depth: 1 };
export const FLOODLIGHT = { height: 16, radius: 0.16 };
export const HOOP = { height: 3.95, radius: 0.08 };
export const TABLE = { height: 0.91, length: 2.74, width: 1.525 };
const BOLLARD = { radius: 0.08, height: 0.9 };
const LITTER_BIN = { radius: 0.2, height: 0.8 };

/** Point `distance` along a heading from (x, z), at height y. */
const ahead = (x: number, z: number, heading: number, distance: number, y: number): Vec3 => [
  x + Math.cos(heading) * distance,
  y,
  z + Math.sin(heading) * distance,
];

/** The vertices of one traffic sign in the solid and the face mesh, as [first, end). */
export interface SignRange {
  readonly solid: readonly [number, number];
  readonly faces: readonly [number, number];
}

class Furniture {
  readonly solid = new MeshBuilder();
  readonly faces = new MeshBuilder();
  readonly lenses: LensRecord[] = [];
  readonly signRanges: SignRange[] = [];

  constructor(private readonly heightAt: HeightAt) {}

  private lens(
    at: Vec3,
    heading: number,
    radius: number,
    kind: LensKind,
    group: number,
    down = false,
  ) {
    this.lenses.push({ x: at[0], y: at[1], z: at[2], heading, down, radius, kind, group });
  }

  lamp([x, z, heading]: readonly [number, number, number]) {
    const y = this.heightAt(x, z);
    const top = y + LAMP.height;
    this.solid.cylinder([x, y, z], LAMP.radius, LAMP.height, POLE, 4);
    this.solid.box(
      ahead(x, z, heading, LAMP.reach / 2, top - 0.08),
      [0.07, 0.07, LAMP.reach],
      yawFor(heading),
      POLE,
      ["front", "back"],
    );
    this.solid.box(
      ahead(x, z, heading, LAMP.reach, top - 0.14),
      [0.32, 0.12, 0.6],
      yawFor(heading),
      FRAME,
    );
    this.lens(
      ahead(x, z, heading, LAMP.reach, top - LAMP.lensDrop),
      heading,
      LAMP.lensRadius,
      "lamp",
      0,
      true,
    );
  }

  /** The housing and the lenses around `at`. */
  private signalHead([x, middle, z]: Vec3, heading: number, car: boolean, group: number) {
    // The lenses are 30 cm (cars) and 24 cm (walkers) wide, as on German main roads.
    const [size, pitch, radius] = car
      ? [[0.42, 1.2, 0.22] as Vec3, 0.37, 0.15]
      : [[0.32, 0.68, 0.2] as Vec3, 0.16, 0.12];
    const forward = car ? 0.19 : 0.16;
    if (car) {
      // The contrast board: black, with a white edge towards the traffic.
      for (const [offset, width, tall, colour] of [
        [0.09, 0.7, 1.5, HOUSING],
        [0.105, 0.7, 1.5, WHITE_EDGE],
        [0.12, 0.6, 1.4, HOUSING],
      ] as const)
        this.solid.box(
          ahead(x, z, heading, offset, middle),
          [width, tall, 0.02],
          yawFor(heading),
          colour,
        );
    }
    this.solid.box(ahead(x, z, heading, forward, middle), size, yawFor(heading), HOUSING);
    const front = forward + size[2] / 2 + 0.005;
    const kinds: LensKind[] = car ? ["red", "amber", "green"] : ["pedRed", "pedGreen"];
    kinds.forEach((lens, i) => {
      const offset = car ? (1 - i) * pitch : (0.5 - i) * 2 * pitch;
      this.lens(ahead(x, z, heading, front, middle + offset), heading, radius, lens, group);
    });
  }

  signal({ x, z, heading, kind, group, arm = 0 }: SignalRecord) {
    const y = this.heightAt(x, z);
    const car = kind === "car";
    this.solid.cylinder([x, y, z], 0.06, signalHeight({ kind, arm }), SIGNAL_POLE);
    this.signalHead([x, y + (car ? 3.25 : 2.45), z], heading, car, group);
    if (arm) {
      // The mast stands on the right of the lane, so its arm reaches to the left of the traffic.
      const side = heading + Math.PI / 2;
      this.solid.box(
        ahead(x, z, side, arm / 2, y + MAST.height - 0.05),
        [0.1, 0.1, arm],
        yawFor(side),
        SIGNAL_POLE,
      );
      const over = ahead(x, z, side, arm, y + MAST.middle);
      this.signalHead(over, heading, car, group);
    }
    if (!car)
      this.solid.box(
        ahead(x, z, heading, 0.08, y + 1.1),
        [0.13, 0.26, 0.1],
        yawFor(heading),
        BUTTON,
      );
  }

  sign([x, z, heading, code]: readonly [number, number, number, string]) {
    const start = [this.solid.vertexCount, this.faces.vertexCount] as const;
    const y = this.heightAt(x, z);
    const size = signSize(code);
    const centre = y + SIGN_BOTTOM + size / 2;
    this.solid.cylinder([x, y, z], 0.03, SIGN_BOTTOM + size, POLE, 4);
    this.faces.quad(
      ahead(x, z, heading, 0.045, centre),
      heading,
      [size, size],
      signUv(code, false),
    );
    this.faces.quad(
      ahead(x, z, heading, 0.035, centre),
      heading + Math.PI,
      [size, size],
      signUv(code, true),
    );
    this.signRanges.push({
      solid: [start[0], this.solid.vertexCount],
      faces: [start[1], this.faces.vertexCount],
    });
  }

  busStop(stop: BusStopRecord) {
    const { x, z, heading } = stop;
    const y = this.heightAt(x, z);
    const yaw = yawFor(heading);
    const side = heading - Math.PI / 2;
    const at = (forward: number, sideways: number, height: number): Vec3 => {
      const [px, , pz] = ahead(x, z, heading, forward, 0);
      return ahead(px, pz, side, sideways, y + height);
    };
    if (stop.shelter) {
      this.solid.box(at(0.2, 0, 2.45), [3.2, 0.08, 1.6], yaw, FRAME);
      this.solid.box(at(0.9, 0, 1.25), [3, 2.2, 0.04], yaw, GLASS);
      for (const end of [-1.5, 1.5])
        this.solid.box(at(0.25, end, 1.25), [0.04, 2.2, 1.3], yaw, GLASS);
    }
    if (stop.bench) this.solid.box(at(0.65, 0, 0.45), [1.8, 0.08, 0.4], yaw, WOOD);
    if (stop.bin) this.solid.cylinder(at(0, 2.2, 0), 0.22, 0.85, BIN);
  }

  post([x, z]: XZ, { radius, height }: { radius: number; height: number }, color: Rgb) {
    this.solid.cylinder([x, this.heightAt(x, z), z], radius, height, color, 6);
  }

  bench([x, z]: SeatSite) {
    const y = this.heightAt(x, z);
    this.solid.box([x, y + 0.45, z], [1.8, 0.08, 0.44], 0, WOOD);
    this.solid.box([x, y + 0.67, z + 0.18], [1.8, 0.36, 0.08], 0, WOOD);
    for (const side of [-0.65, 0.65])
      this.solid.box([x + side, y + 0.205, z], [0.09, 0.41, 0.38], 0, FRAME);
  }

  bikeStand([x, z]: OrientedSite) {
    const y = this.heightAt(x, z);
    for (const offset of [-0.23, 0.23]) {
      for (const end of [-0.38, 0.38])
        this.solid.cylinder([x + offset, y, z + end], 0.027, 0.76, STAINLESS, 6);
      this.solid.box([x + offset, y + 0.76, z], [0.054, 0.054, 0.814], 0, STAINLESS);
    }
  }

  postBox([x, z]: OrientedSite) {
    const y = this.heightAt(x, z);
    this.solid.box([x, y + 1.22, z], [0.35, 0.55, 0.52], 0, POST_YELLOW);
    this.solid.box([x, y + 0.47, z], [0.13, 0.94, 0.13], 0, FRAME);
    this.solid.box([x + 0.18, y + 1.37, z], [0.012, 0.036, 0.34], 0, HOUSING);
    this.solid.box([x + 0.18, y + 1.16, z], [0.012, 0.094, 0.22], 0, COLLECTION_LABEL);
  }

  /** Posts and a bar 0.12 m thick, and a net of strips, which the eye takes for its meshes. */
  goal([x, z, , width]: GoalSite) {
    const y = this.heightAt(x, z);
    const { height, depth } = goalSize(width);
    const half = width / 2;
    for (const side of [-1, 1]) {
      const at = z + side * (half + 0.06);
      this.solid.box([x, y + height / 2, at], [0.12, height, 0.12], 0, WHITE_EDGE);
      for (const [from, up, long, tall] of [
        [depth - 0.03, height / 2, 0.06, height],
        [depth / 2, 0.03, depth, 0.06],
        [depth / 2, height + 0.03, depth, 0.06],
      ] as const)
        this.solid.box([x - from, y + up, at], [long, tall, 0.06], 0, WHITE_EDGE);
      for (let up = 0.4; up < height; up += 0.4)
        this.solid.box([x - depth / 2, y + up, at], [depth, 0.02, 0.02], 0, NET, ["left", "right"]);
      for (let back = 0.4; back < depth - 0.1; back += 0.4)
        this.solid.box([x - back, y + height / 2, at], [0.02, height, 0.02], 0, NET, [
          "top",
          "bottom",
        ]);
    }
    this.solid.box([x, y + height + 0.06, z], [0.12, 0.12, width + 0.24], 0, WHITE_EDGE);
    const back = x - depth + 0.03;
    this.solid.box([back, y + 0.03, z], [0.06, 0.06, width], 0, WHITE_EDGE);
    this.solid.box([back, y + height + 0.03, z], [0.06, 0.06, width], 0, WHITE_EDGE);
    for (let up = 0.4; up < height; up += 0.4)
      this.solid.box([back, y + up, z], [0.02, 0.02, width], 0, NET, ["front", "back"]);
    for (let across = 0.4 - half; across < half; across += 0.4) {
      this.solid.box([back, y + height / 2, z + across], [0.02, height, 0.02], 0, NET, [
        "top",
        "bottom",
      ]);
      this.solid.box([x - depth / 2, y + height + 0.03, z + across], [depth, 0.02, 0.02], 0, NET, [
        "left",
        "right",
      ]);
    }
  }

  /** A mast with four lamps on a cross bar; they look down at the pitch. */
  floodlight([x, z]: OrientedSite) {
    const y = this.heightAt(x, z);
    const { height, radius } = FLOODLIGHT;
    this.solid.cylinder([x, y, z], radius, height, POLE);
    this.solid.box([x, y + height - 0.3, z], [0.12, 0.12, 3.2], 0, POLE);
    for (const side of [-1.35, -0.5, 0.5, 1.35]) {
      this.solid.box([x + 0.1, y + height - 0.3, z + side], [0.22, 0.5, 0.6], 0, FRAME);
      this.solid.box([x + 0.215, y + height - 0.3, z + side], [0.02, 0.42, 0.52], 0, WHITE_EDGE);
    }
  }

  /** The ring hangs 3.05 m high, 1.2 m in front of the post. */
  hoop([x, z]: OrientedSite) {
    const y = this.heightAt(x, z);
    this.solid.cylinder([x, y, z], HOOP.radius, 3.3, POLE);
    this.solid.box([x + 0.5, y + 3.25, z], [1, 0.1, 0.1], 0, POLE);
    this.solid.box([x + 1.02, y + 3.425, z], [0.04, 1.05, 1.8], 0, WHITE_EDGE);
    for (const side of [-0.225, 0.225]) {
      this.solid.box([x + 1.265, y + 3.05, z + side], [0.47, 0.025, 0.025], 0, RING);
      this.solid.box([x + 1.265 + side, y + 3.05, z], [0.025, 0.025, 0.47], 0, RING);
      for (const other of [-0.12, 0.12])
        this.solid.box([x + 1.265 + side * 0.8, y + 2.85, z + other], [0.02, 0.4, 0.02], 0, NET);
    }
  }

  /** A concrete table tennis table with a steel net, as school yards have. */
  table([x, z]: OrientedSite) {
    const y = this.heightAt(x, z);
    const { length, width } = TABLE;
    this.solid.box([x, y + 0.72, z], [length, 0.08, width], 0, TABLE_TOP);
    this.solid.box([x, y + 0.835, z], [0.03, 0.15, width], 0, STAINLESS);
    for (const end of [-0.8, 0.8])
      this.solid.box([x + end, y + 0.34, z], [0.2, 0.68, width * 0.7], 0, CONCRETE);
  }

  camera({ heading, camera: [x, z] }: SpeedTrapRecord, index: number) {
    const y = this.heightAt(x, z);
    const facing = heading + Math.PI;
    this.solid.cylinder([x, y, z], 0.08, 2.2, POLE);
    this.solid.box([x, y + 2.6, z], [0.45, 0.8, 0.45], yawFor(facing), CAMERA);
    this.lens(ahead(x, z, facing, 0.23, y + 2.75), facing, 0.09, "flash", index);
  }
}

/** Poles, housings, shelters and hedges (one mesh), sign faces (one mesh) and the lenses. */
export function buildFurniture(data: StreetLifeData, heightAt: HeightAt) {
  const furniture = new Furniture(heightAt);
  data.signals.forEach((signal) => furniture.signal(signal));
  data.lamps.forEach((lamp) => furniture.lamp(lamp));
  data.signs.forEach((sign) => furniture.sign(sign));
  data.busStops.forEach((stop) => furniture.busStop(stop));
  // An empty box for each piece of a hedge or fence; createBarrierMesh fills it.
  reserveBoxes(furniture.solid, barrierPieces(data).length);
  data.bollards.forEach((bollard) => furniture.post(bollard, BOLLARD, BOLLARD_WHITE));
  data.benches.forEach((bench) => furniture.bench(bench));
  data.bins.forEach((bin) => furniture.post(bin, LITTER_BIN, BIN));
  data.bikeStands.forEach((stand) => furniture.bikeStand(stand));
  data.postBoxes.forEach((box) => furniture.postBox(box));
  data.speedTraps.forEach((trap, index) => furniture.camera(trap, index));
  data.goals.forEach((goal) => furniture.goal(goal));
  data.floodlights.forEach((mast) => furniture.floodlight(mast));
  data.hoops.forEach((hoop) => furniture.hoop(hoop));
  data.tables.forEach((table) => furniture.table(table));
  return {
    solid: furniture.solid,
    faces: furniture.faces,
    lenses: furniture.lenses,
    signRanges: furniture.signRanges,
  };
}
