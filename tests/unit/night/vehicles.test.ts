// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the lamps of the player's vehicle, on all five kinds.
import { Box3, Triangle, Vector3, type Mesh, type MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import { FULL_HEALTH, type DamageState } from "../../../src/car/damage";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback, VEHICLES } from "../../../src/car/spec";
import { createTakenModel, type TakenType } from "../../../src/car/taken";
import { TAKEN_TYPES } from "../../../src/car/takenSpecs";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { carForm } from "../../../src/cars/carForms";
import { PIECE } from "../../../src/cars/carMold";
import { POLICE_VARIANT } from "../../../src/cars/carShapes";
import { frontBroken, LAMPS_OF, lampsOf, playerLamps } from "../../../src/night/vehicles";
import { createAnyVehicle } from "../car/anyVehicle";

const IDS = VEHICLES.map(({ id }) => id);
const damaged = (hinge: number, health = 60): DamageState => ({
  ...FULL_HEALTH,
  health,
  wear: { panels: { frontBumper: { dent: 0.2, hinge } }, glass: {}, wheels: {}, scratches: [] },
});
const strengthOf = (root: { getObjectByName(name: string): unknown }, name: string) =>
  ((root.getObjectByName(name) as Mesh).material as MeshStandardMaterial).emissiveIntensity;

describe("REQ-075 where the lamps are", () => {
  it("knows every kind of vehicle", () => {
    expect(Object.keys(LAMPS_OF).sort()).toEqual([...IDS].sort());
  });

  it.each(IDS.filter((id) => id !== "bicycle"))("has them on the glass of the %s", (id) => {
    const { root } = createAnyVehicle(id);
    const { front, rear } = LAMPS_OF[id];
    for (const [names, [aside, high, ahead]] of [
      [["headlight", "lenses"], front],
      [["taillight"], rear],
    ] as const) {
      const mesh = names.map((name) => root.getObjectByName(name)).find(Boolean) as Mesh;
      const places = mesh.geometry.getAttribute("position");
      const lamp = new Box3();
      const point = new Vector3();
      // The corners of the glass around the left lamp.
      for (let i = 0; i < places.count; i++) {
        point.fromBufferAttribute(places, i);
        if (point.distanceTo(new Vector3(aside, high, ahead)) < 0.3) lamp.expandByPoint(point);
      }
      const middle = lamp.getCenter(new Vector3());
      expect(Math.abs(middle.x - aside), `${id} ${names[0]} x`).toBeLessThan(0.03);
      expect(Math.abs(middle.y - high), `${id} ${names[0]} y`).toBeLessThan(0.03);
      expect(Math.abs(middle.z - ahead), `${id} ${names[0]} z`).toBeLessThan(0.06);
    }
  });
});

describe("REQ-075 the lamps of a car of the street that the player drives", () => {
  const drive = { driven: true, broken: false, braking: false };
  const taken = (type: TakenType) => {
    const model = createTakenModel({ type, colour: 0x2f6aa8, health: 100 });
    model.place({ x: 100, z: -50, heading: Math.PI / 2, speed: 0, steerAngle: 0 }, () => 13, 0);
    return model;
  };
  /** What the shader makes of the glass in front: 1 as the driver has it, 0 dark. */
  const glassOf = ({ root }: ReturnType<typeof taken>) => {
    const { material } = root.getObjectByName("NPC wreck") as Mesh<never, MeshStandardMaterial>;
    return (material.userData.headlamps as { value: number }).value;
  };

  it.each(TAKEN_TYPES)("are on the glass of type %s", (type) => {
    const { front, rear } = lampsOf(type);
    const { positions, pieces } = carForm(type === "police" ? POLICE_VARIANT : type, 0);
    for (const [first, spot] of [
      [PIECE.lamp, front],
      [PIECE.lamp + 2, rear],
    ] as const) {
      const lamp = new Box3();
      pieces.forEach((piece, i) => {
        if (piece === first) lamp.expandByPoint(new Vector3().fromArray(positions, 3 * i));
      });
      // The halo hangs up to 8 cm before the glass.
      expect(lamp.distanceToPoint(new Vector3(...spot)), `${type} ${first}`).toBeLessThan(0.08);
    }
  });

  it.each(TAKEN_TYPES)("shine as those of the red car, from type %s", (type) => {
    const { root } = taken(type);
    const lamps = playerLamps().show(root, type, drive);
    const { front, rear } = lampsOf(type);
    // Heading a quarter turn: ahead is +x, and the left side is -z.
    expect(lamps?.at.x).toBeCloseTo(100 + front[2], 5);
    expect(lamps?.at.y).toBeCloseTo(13 + front[1], 5);
    expect(lamps?.at.z).toBeCloseTo(-50, 5);
    expect(lamps?.ahead.x).toBeGreaterThan(0.99);
    expect([lamps?.power, lamps?.wide]).toEqual([
      LAMPS_OF.hatchback.power,
      LAMPS_OF.hatchback.wide,
    ]);
    expect(lamps?.fronts.map(({ z }) => z + 50)).toEqual([
      expect.closeTo(-front[0], 5),
      expect.closeTo(front[0], 5),
    ]);
    expect(lamps?.rears.map(({ x }) => x - 100)).toEqual([
      expect.closeTo(rear[2], 5),
      expect.closeTo(rear[2], 5),
    ]);
  });

  it("have dark glass when the front is broken, only for the picture of the night", () => {
    const model = taken(1);
    const { show, rest } = playerLamps();
    const lamps = show(model.root, 1, { ...drive, broken: true });
    expect([lamps?.fronts.length, lamps?.rears.length, glassOf(model)]).toEqual([0, 2, 0]);
    rest();
    expect(glassOf(model)).toBe(1);
    show(model.root, 1, drive);
    expect(glassOf(model)).toBe(1);
  });

  it("REQ-104 go back to their day on both cars when two players have one each", () => {
    const [red, blue] = [taken(1), taken(6)];
    const { show, rest } = playerLamps();
    show(red.root, 1, { ...drive, broken: true });
    show(blue.root, 6, { ...drive, broken: true });
    expect([glassOf(red), glassOf(blue)]).toEqual([0, 0]);
    rest();
    expect([glassOf(red), glassOf(blue)]).toEqual([1, 1]);
  });

  it("follow the car also after a repair, which gives it a new mesh", () => {
    const model = taken(6);
    const { show, rest } = playerLamps();
    show(model.root, 6, drive);
    rest();
    model.repair();
    model.place({ x: 200, z: -50, heading: 0, speed: 0, steerAngle: 0 }, () => 13, 0);
    expect(show(model.root, 6, { ...drive, broken: true })?.at.x).toBeCloseTo(200, 5);
    expect(glassOf(model)).toBe(0);
  });

  it("are dark while nobody drives, and only the police car has blue lights", () => {
    const [van, police] = [taken(3), taken("police")];
    const { show } = playerLamps();
    expect(show(van.root, 3, { ...drive, driven: false })).toBeUndefined();
    expect(show(van.root, 3, drive)?.blue).toHaveLength(0);
    expect(show(police.root, "police", drive)?.blue).toHaveLength(2);
  });
});

describe("REQ-075, REQ-036 the lamps of a dented vehicle", () => {
  const SPECS = { hatchback: redHatchback, buggy, bus } as const;
  type Dented = keyof typeof SPECS;
  const drive = { driven: true, broken: false, braking: false };
  const lit = ({ root }: VehicleModel, id: Dented, lamps = playerLamps()) => {
    const now = lamps.show(root, id, drive);
    lamps.rest();
    if (!now) throw new Error("no lamps");
    return now;
  };
  const crash = (model: VehicleModel, id: Dented, end: 1 | -1, kmh: number) => {
    const point = [0.4, (end * SPECS[id].length) / 2] as const;
    const pose = { x: 0, z: 0, heading: 0 };
    model.dent(pose, { point, normal: [0, -end], impactSpeed: kmh / 3.6 });
  };
  /** How far (m) a lamp is from the nearest face of its glass; the vehicle stands at 0. */
  const gapOf = ({ root }: VehicleModel, end: 1 | -1, lamp: Vector3) => {
    const names = end > 0 ? ["headlight", "lenses"] : ["taillight"];
    const glass = names.map((name) => root.getObjectByName(name)).find(Boolean) as Mesh;
    const places = glass.geometry.getAttribute("position");
    const [face, near] = [new Triangle(), new Vector3()];
    let gap = Infinity;
    for (let i = 0; i < places.count; i += 3) {
      face.setFromAttributeAndIndices(places, i, i + 1, i + 2);
      gap = Math.min(gap, face.closestPointToPoint(lamp, near).distanceTo(lamp));
    }
    return gap;
  };

  const HITS = (["hatchback", "buggy", "bus"] as const).flatMap((id) =>
    ([1, -1] as const).flatMap((end) =>
      [[39], [60], [60, 60]].map((all) => [id, end, all] as const),
    ),
  );

  it.each(HITS)("move with the glass of the %s, end %i, after hits of %j km/h", (id, end, hits) => {
    const model = createAnyVehicle(id);
    const lamps = playerLamps();
    const whole = lit(model, id, lamps);
    for (const kmh of hits) crash(model, id, end, kmh);
    // By day nobody asks for the lamps: the first night may come after the dent.
    for (const now of [lit(model, id, lamps), lit(model, id)]) {
      const [own, before] = end > 0 ? [now.fronts, whole.fronts] : [now.rears, whole.rears];
      expect(own).toHaveLength(2);
      for (const lamp of own) expect(gapOf(model, end, lamp)).toBeLessThan(0.05);
      expect(end * ((before[0] as Vector3).z - (own[0] as Vector3).z)).toBeGreaterThan(0.05);
      // The beam comes from the middle between the two.
      const [left, right] = now.fronts as [Vector3, Vector3];
      expect(now.at.distanceTo(left.clone().add(right).multiplyScalar(0.5))).toBeLessThan(1e-9);
      // The other end keeps its lamps.
      const others = end > 0 ? "rears" : "fronts";
      expect(now[others]).toEqual(whole[others]);
    }
    model.repair();
    expect(lit(model, id, lamps)).toEqual(whole);
  });

  it("stay two, each in its glass, after hits at the side of the front of the buggy", () => {
    const model = createAnyVehicle("buggy");
    const whole = lit(model, "buggy");
    for (let i = 0; i < 4; i++)
      model.dent(
        { x: 0, z: 0, heading: 0 },
        { point: [0.6, 1.5], normal: [-1, 0], impactSpeed: 60 / 3.6 },
      );
    const [left, right] = lit(model, "buggy").fronts as [Vector3, Vector3];
    expect(left.x).toBeLessThan((whole.fronts[0] as Vector3).x - 0.2);
    expect(left.x - right.x).toBeGreaterThan(0.15);
    for (const lamp of [left, right]) expect(gapOf(model, 1, lamp)).toBeLessThan(0.05);
  });

  it.each(["hatchback", "buggy", "bus"] as const)(
    "are where the design has them on a whole %s",
    (id) => {
      const { fronts, rears } = lit(createAnyVehicle(id), id);
      const { front, rear } = LAMPS_OF[id];
      for (const [lamps, [aside, high, ahead]] of [
        [fronts, front],
        [rears, rear],
      ] as const)
        [aside, -aside].forEach((x, i) => {
          expect(lamps[i]?.distanceTo(new Vector3(x, high, ahead))).toBeLessThan(0.02);
        });
    },
  );
});

describe("REQ-075 a badly damaged front", () => {
  it("is one with a bumper that has come loose, or a wreck", () => {
    expect(frontBroken(FULL_HEALTH)).toBe(false);
    expect(frontBroken(damaged(0))).toBe(false);
    expect(frontBroken(damaged(0.49))).toBe(false);
    expect(frontBroken(damaged(0.5))).toBe(true);
    expect(frontBroken({ ...FULL_HEALTH, health: 0 })).toBe(true);
  });
});

describe("REQ-075 the lamps of the player", () => {
  const drive = { driven: true, broken: false, braking: false };

  it.each(IDS)("shine ahead of the %s, wherever it stands", (id) => {
    const { root } = createAnyVehicle(id);
    root.position.set(100, 13, -50);
    root.rotation.y = Math.PI / 2;
    const { show } = playerLamps();
    const lamps = show(root, id, drive);
    const { front } = LAMPS_OF[id];
    // Heading a quarter turn: ahead is +x.
    expect(lamps?.at.x).toBeCloseTo(100 + front[2], 1);
    expect(lamps?.at.y).toBeCloseTo(13 + front[1], 1);
    expect(lamps?.at.z).toBeCloseTo(-50, 1);
    expect(lamps?.ahead.x).toBeGreaterThan(0.99);
    expect(lamps?.ahead.length()).toBeCloseTo(1, 6);
    expect(lamps?.fronts).toHaveLength(id === "bicycle" ? 1 : 2);
    expect(lamps?.rears).toHaveLength(id === "bicycle" ? 1 : 2);
    for (const { x } of lamps?.rears ?? []) expect(x).toBeLessThan(100);
  });

  it("light their glass while somebody drives, and leave it as it was", () => {
    const { root } = createAnyVehicle("hatchback");
    const day = ["headlight", "taillight"].map((name) => strengthOf(root, name));
    const { show, rest } = playerLamps();
    show(root, "hatchback", drive);
    const [front, rear] = ["headlight", "taillight"].map((name) => strengthOf(root, name));
    expect(front).toBeGreaterThan(5 * (day[0] as number));
    expect(rear).toBeGreaterThan(2 * (day[1] as number));
    // The fog lamps have the same glass, so it is written once and comes back.
    rest();
    expect(["headlight", "taillight"].map((name) => strengthOf(root, name))).toEqual(day);
    rest();
    expect(["headlight", "taillight"].map((name) => strengthOf(root, name))).toEqual(day);
  });

  it("have brighter tail lamps while the driver brakes", () => {
    const { root } = createAnyVehicle("buggy");
    const { show, rest } = playerLamps();
    show(root, "buggy", drive);
    const rolling = strengthOf(root, "taillight");
    rest();
    show(root, "buggy", { ...drive, braking: true });
    expect(strengthOf(root, "taillight")).toBeGreaterThan(2 * rolling);
  });

  it("go dark in front when that is broken, and the tail lamps stay", () => {
    const { root } = createAnyVehicle("bus");
    const { show } = playerLamps();
    const lamps = show(root, "bus", { ...drive, broken: true });
    expect(lamps?.fronts).toEqual([]);
    expect(lamps?.rears).toHaveLength(2);
    expect(strengthOf(root, "lenses")).toBeLessThan(0.05);
    expect(strengthOf(root, "taillight")).toBeGreaterThan(1);
  });

  it("are dark while the vehicle is parked", () => {
    const { root } = createAnyVehicle("tank");
    const { show } = playerLamps();
    expect(show(root, "tank", { ...drive, driven: false })).toBeUndefined();
    expect(strengthOf(root, "lenses")).toBeLessThan(0.05);
    expect(strengthOf(root, "taillight")).toBeLessThan(0.05);
  });
});
