// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: the model of the school bus: its size, doors, seats, passengers, decals and damage.
import {
  Box3,
  DoubleSide,
  InstancedMesh,
  Mesh,
  Raycaster,
  Vector3,
  type MeshStandardMaterial,
} from "three";
import { expect, it, describe, vi } from "vitest";
import { BUS_DECALS, BUS_SEATS, createBusModel, type RiderColours } from "../../../src/car/bus";
import { bus } from "../../../src/car/busSpec";
import { FULL_HEALTH } from "../../../src/car/damage";
import { MOST_MARKS } from "../../../src/car/decals";
import type { CarState } from "../../../src/car/physics";

// REQ-090. A loaded machine needs more than the usual 5 s for a model.
vi.setConfig({ testTimeout: 30_000 });

const DT = 1 / 60;
const GROUND = 530;
const flat = () => GROUND;
const state = (over: Partial<CarState> = {}): CarState => ({
  ...{ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 },
  ...over,
});
type Model = ReturnType<typeof createBusModel>;
const placed = (groundAt: (x: number, z: number) => number = flat, pose = state()) => {
  const model = createBusModel();
  model.place(pose, groundAt, 0);
  model.root.updateMatrixWorld(true);
  return model;
};
const meshesOf = (model: Model) => {
  const meshes: Mesh[] = [];
  model.root.traverse((part) => {
    if (part instanceof Mesh) meshes.push(part as Mesh);
  });
  return meshes;
};
const mesh = (model: Model, name: string) => {
  const found = meshesOf(model).find((part) => part.name === name);
  if (!found) throw new Error(`no mesh ${name}`);
  return found;
};
const boxOf = (part: Mesh | Model["root"]) => new Box3().setFromObject(part, true);
const materialOf = (part: Mesh) => part.material as MeshStandardMaterial;
/** The names of what a ray meets on its way, from a place in the bus along a direction. */
const seen = (model: Model, from: readonly [number, number, number], way: Vector3) =>
  new Raycaster(new Vector3(...from).setY(from[1] + GROUND), way.normalize())
    .intersectObject(model.root, true)
    .map(({ object }) => object.name);
const LEFT = () => new Vector3(1, 0, 0);
const RIGHT = () => new Vector3(-1, 0, 0);
const AHEAD = () => new Vector3(0, 0, 1);
const LOOK: RiderColours = { skin: 0xc89270, hair: 0x332211, top: 0x2255aa, legs: 0x445566 };

describe("the body of the bus", () => {
  it("fills the box of its spec and stands on the ground", () => {
    const { min, max } = boxOf(placed().root);
    expect(max.x - min.x).toBeGreaterThan(bus.width);
    // The mirrors reach out as far as those of the other vehicles at most.
    expect(max.x - min.x).toBeLessThan(bus.width + 0.3);
    expect(min.y - GROUND).toBeCloseTo(0, 2);
    expect(max.y - GROUND).toBeCloseTo(bus.height, 2);
    expect(min.z).toBeCloseTo(-bus.length / 2, 1);
    expect(max.z).toBeCloseTo(bus.length / 2, 0);
    const shell = boxOf(mesh(placed(), "paint"));
    expect(shell.max.x).toBeCloseTo(bus.width / 2, 2);
    expect(shell.min.x).toBeCloseTo(-bus.width / 2, 2);
  });

  it("costs less than the red car: draw calls, triangles and shadows", () => {
    const meshes = meshesOf(placed());
    // 23 with the passengers, whose mesh is hidden while the bus is empty.
    expect(meshes.length).toBeLessThanOrEqual(23);
    const triangles = meshes.reduce(
      (sum, { geometry }) => sum + (geometry.index ?? geometry.getAttribute("position")).count / 3,
      0,
    );
    expect(triangles).toBeLessThan(26_000);
    const casters = meshes.filter(({ castShadow }) => castShadow);
    expect(casters.length).toBeLessThanOrEqual(14);
    // As the red car: the start of the game has compiled the shader for this shadow (REQ-073).
    for (const part of casters) {
      expect(part).not.toBeInstanceOf(InstancedMesh);
      expect(materialOf(part).side).toBe(DoubleSide);
    }
  });

  it("hides everything inside behind the round corners", () => {
    const model = placed();
    for (const [x, z] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ] as const)
      for (const up of [0.7, 0.9, 1.05])
        // Along the middle of the corner, from outside.
        expect(seen(model, [x * 2.03, up, z * 5.75], new Vector3(-x, 0, -z))[0]).toBe("paint");
  });

  it("is dark in its wheel arches: no light lining behind the tyres", () => {
    const model = placed();
    const trim = mesh(model, "trim").geometry.getAttribute("color");
    for (const side of [1, -1])
      for (const axle of [2.7, -2.5])
        for (const end of [1, -1])
          for (const up of [0.4, 0.8]) {
            // Into the arch beside the tyre, and on towards its edge.
            const from = new Vector3(
              side * 1.3,
              GROUND + up,
              axle + end * (up < 0.5 ? 0.46 : 0.36),
            );
            const way = new Vector3(-side * 0.6, 0, end).normalize();
            const [hit] = new Raycaster(from, way).intersectObject(model.root, true);
            expect(hit?.object.name).toBe("trim");
            expect(trim.getX(hit?.face?.a ?? NaN)).toBeLessThan(0.02);
          }
  });

  it("shows no picture, so no brand and no operator", () => {
    for (const part of meshesOf(placed())) expect(materialOf(part).map).toBeNull();
  });

  it("has real windows: a ray through one meets glass, and beside it paint", () => {
    const model = placed();
    // Into the left side at the second window, and below it.
    expect(seen(model, [3, 2.1, 2.4], RIGHT())[0]).toBe("glass");
    expect(seen(model, [3, 2.1, 2.4], RIGHT())).not.toContain("paint");
    expect(seen(model, [3, 0.8, 1.8], RIGHT())[0]).toBe("paint");
    // The driver looks through the windscreen only.
    expect(new Set(seen(model, [0.65, 1.72, 3.9], AHEAD()))).toEqual(new Set(["glass"]));
  });

  it("carries an orange sign with two dark children at both ends", () => {
    const { geometry } = mesh(placed(), "trim");
    const [at, colour] = [geometry.getAttribute("position"), geometry.getAttribute("color")];
    const orange = Array.from({ length: at.count }, (_, i) => i).filter(
      // The sign has a colour of its own: 0xf28c1a, in linear light.
      (i) => Math.abs(colour.getX(i) - 0.8879) < 0.002 && Math.abs(colour.getY(i) - 0.2623) < 0.002,
    );
    for (const end of [1, -1]) {
      const sign = new Box3().setFromPoints(
        orange.map((i) => new Vector3().fromBufferAttribute(at, i)).filter(({ z }) => z * end > 0),
      );
      expect(sign.max.x - sign.min.x).toBeCloseTo(0.47, 2);
      expect(sign.min.y).toBeGreaterThan(2.3);
      expect(sign.max.y).toBeLessThan(2.78);
      expect(Math.abs(end > 0 ? sign.max.z : sign.min.z)).toBeGreaterThan(4.8);
    }
  });
});

describe("the wheels of the bus", () => {
  it("stand on the axles of the spec, 2.7 m before and 2.5 m behind the middle", () => {
    expect(
      placed().wheels.map(({ name, steering: { position } }) => [name, position.x, position.z]),
    ).toEqual([
      ["rearRight", -1.025, -2.5],
      ["rearLeft", 1.025, -2.5],
      ["frontRight", -1.025, expect.closeTo(2.7, 9)],
      ["frontLeft", 1.025, expect.closeTo(2.7, 9)],
    ]);
  });

  it("are double at the rear, inside the body, and in no part of the body", () => {
    const model = placed();
    const widths = model.wheels.map(({ rolling }) => boxOf(rolling));
    for (const { min, max } of widths) {
      expect(Math.max(-min.x, max.x)).toBeLessThan(bus.width / 2);
      expect(min.y - GROUND).toBeCloseTo(0, 2);
    }
    const [rear, , front] = widths.map(({ min, max }) => max.x - min.x);
    expect(rear).toBeGreaterThan(0.55);
    expect(front).toBeLessThan(0.35);
    // The paint keeps 10 cm away from the tyre, all the way round the arch.
    const { geometry } = mesh(model, "paint");
    const at = geometry.getAttribute("position");
    const near = Array.from({ length: at.count }, (_, i) =>
      Math.min(...[2.7, -2.5].map((z) => Math.hypot(at.getY(i) - bus.wheelRadius, at.getZ(i) - z))),
    );
    expect(Math.min(...near)).toBeGreaterThan(bus.wheelRadius + 0.09);
  });

  it("steer in front and roll with the way of the bus", () => {
    const model = placed();
    model.place(state({ speed: 4.8, steerAngle: 0.3 }), flat, DT);
    expect(model.wheels.map(({ steering }) => steering.rotation.y)).toEqual([0, 0, 0.3, 0.3]);
    for (const { rolling } of model.wheels)
      expect(rolling.rotation.x).toBeCloseTo((4.8 * DT) / 0.48, 9);
    expect(model.steeringWheel.rotation.z).toBeCloseTo(-3.7 * 0.3, 9);
  });

  it("follow a slope with the whole bus", () => {
    const model = placed((x, z) => GROUND + 0.1 * z + 0.05 * x);
    expect(model.body.rotation.x).toBeCloseTo(-Math.atan(0.1), 6);
    expect(model.body.rotation.z).toBeCloseTo(Math.atan(0.05), 6);
    expect(model.root.position.y).toBe(GROUND);
  });

  it("light the brake lamps", () => {
    const model = placed();
    const dark = model.taillight.emissiveIntensity;
    const drive = { gear: 1, gearTime: 0, shiftTime: 0, rpm: 650, braking: true };
    model.place(state({ speed: 3, drive }), flat, DT);
    expect(model.taillight.emissiveIntensity).toBeGreaterThan(5 * dark);
  });
});

describe("the doors of the bus", () => {
  const leaves = (model: Model) => {
    model.root.updateMatrixWorld(true);
    return meshesOf(model)
      .filter(({ name }) => name === "leaf")
      .map(boxOf);
  };
  const across = ({ min, max }: Box3) => max.x - min.x;

  it("are two with two leaves each, on the right only, shut in the wall", () => {
    const shut = leaves(placed());
    expect(shut).toHaveLength(4);
    for (const leaf of shut) {
      expect(leaf.max.x).toBeLessThan(-1.2);
      expect(leaf.min.x).toBeGreaterThan(-1.26);
      expect(leaf.max.y - leaf.min.y).toBeCloseTo(2, 1);
      expect(leaf.min.y - GROUND).toBeCloseTo(0.35, 2);
    }
    const middle = (from: number) => {
      const [a, b] = shut.slice(from, from + 2) as [Box3, Box3];
      return (Math.min(a.min.z, b.min.z) + Math.max(a.max.z, b.max.z)) / 2;
    };
    // The driver gets out at the middle of the front door.
    expect(middle(0)).toBeCloseTo(bus.exit.along, 2);
    expect(middle(2)).toBeCloseTo(-0.3, 2);
  });

  it("swing outwards by 85° and leave the way in free", () => {
    const model = placed();
    const floor = 1.2;
    for (const z of [4.35, -0.3]) {
      expect(seen(model, [-3, floor, z + 0.2], LEFT())[0]).toMatch(/leaf|door glass/);
      model.doors(1);
      expect(leaves(model).every(({ max }) => max.x < -1.2)).toBe(true);
      // The first thing behind the open door is deeper in the bus than its wall.
      const [first] = new Raycaster(
        new Vector3(-3, GROUND + floor, z + 0.2),
        LEFT(),
      ).intersectObject(model.root, true);
      expect(first?.point.x).toBeGreaterThan(-1.1);
      model.doors(0);
      model.root.updateMatrixWorld(true);
    }
    model.doors(1);
    const wide = leaves(model).map(({ min }) => -1.25 - min.x);
    expect(wide[0]).toBeCloseTo(0.4 * Math.sin((85 * Math.PI) / 180), 1);
    expect(wide[2]).toBeCloseTo(0.6 * Math.sin((85 * Math.PI) / 180), 1);
  });

  it("start and end gently, and go no further than open and shut", () => {
    const model = placed();
    const angle = (open: number) => {
      model.doors(open);
      return model.root.getObjectByName("door")?.rotation.y ?? NaN;
    };
    const full = (85 * Math.PI) / 180;
    expect(angle(0)).toBe(0);
    expect(angle(0.1)).toBeCloseTo(0.028 * full, 9);
    expect(angle(0.5)).toBeCloseTo(0.5 * full, 9);
    expect(angle(1)).toBeCloseTo(full, 9);
    expect(angle(1.5)).toBeCloseTo(full, 9);
    expect(angle(-1)).toBe(0);
    model.doors(1);
    expect(leaves(model).map((leaf) => across(leaf) > 0.3)).toEqual([true, true, true, true]);
  });
});

describe("the people in the bus", () => {
  it("has 12 seats in the bus, none in another", () => {
    expect(BUS_SEATS).toHaveLength(12);
    for (const [x, y, z] of BUS_SEATS) {
      expect(Math.abs(x)).toBeLessThan(1);
      expect(y).toBe(0.95);
      expect(Math.abs(z)).toBeLessThan(4);
    }
    const gaps = BUS_SEATS.flatMap((a, i) =>
      BUS_SEATS.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[2] - b[2])),
    );
    expect(Math.min(...gaps)).toBeCloseTo(0.45, 9);
  });

  it("is empty at first, shows who sits where, and forgets who got off", () => {
    const model = placed();
    const riders = mesh(model, "riders");
    expect(riders.visible).toBe(false);
    model.riders([undefined, LOOK, undefined, { ...LOOK, top: 0xff0000 }]);
    expect(riders.visible).toBe(true);
    const { count } = riders.geometry.drawRange;
    const at = riders.geometry.getAttribute("position");
    const boxes = [0, count / 2].map((from) => {
      const box = new Box3();
      for (let i = from; i < from + count / 2; i++)
        box.expandByPoint(new Vector3().fromBufferAttribute(at, i));
      return box;
    });
    // Seats 1 and 3 of the front row: they sit, with their heads at the windows.
    for (const [index, seat] of [1, 3].entries()) {
      const [x, y, z] = BUS_SEATS[seat] as (typeof BUS_SEATS)[number];
      const { min, max } = boxes[index] as Box3;
      expect((min.x + max.x) / 2).toBeCloseTo(x, 2);
      expect(max.y).toBeCloseTo(y + 0.82, 1);
      expect(min.y).toBeGreaterThan(0.5);
      expect(min.z).toBeGreaterThan(z - 0.25);
    }
    model.riders([]);
    expect(riders.visible).toBe(false);
    expect(riders.geometry.drawRange.count).toBe(0);
    model.riders(BUS_SEATS.map(() => LOOK));
    expect(riders.geometry.drawRange.count).toBe(6 * count);
    expect(at.count).toBe(6 * count);
  });

  it("gives each passenger the colours of their look", () => {
    const model = placed();
    const colours = () => {
      const { geometry } = mesh(model, "riders");
      const colour = geometry.getAttribute("color");
      return new Set(
        Array.from({ length: geometry.drawRange.count }, (_, i) =>
          [colour.getX(i), colour.getY(i), colour.getZ(i)].map((v) => v.toFixed(4)).join(),
        ),
      );
    };
    model.riders([LOOK]);
    const first = colours();
    expect(first.size).toBe(4);
    model.riders([{ ...LOOK, top: 0x00ff00 }]);
    expect(colours()).toContain("0.0000,1.0000,0.0000");
    expect([...colours()].filter((colour) => !first.has(colour))).toHaveLength(1);
  });

  it("shows its driver only while someone drives, on the left behind the windscreen", () => {
    const model = placed();
    const driver = mesh(model, "driver");
    const { min, max } = boxOf(driver);
    expect((min.x + max.x) / 2).toBeCloseTo(0.65, 2);
    expect(max.z).toBeLessThan(4.6);
    model.seat(false);
    expect(driver.visible).toBe(false);
    model.seat(true);
    expect(driver.visible).toBe(true);
  });
});

describe("paint and damage of the bus", () => {
  const paintOf = (model: Model) => materialOf(mesh(model, "paint")).color.getHex();

  it("starts yellow, takes each paint, burns black and is as new after the repair", () => {
    const model = placed();
    expect(paintOf(model)).toBe(0xf2c014);
    model.paint(0x1f4fa3);
    expect(paintOf(model)).toBe(0x1f4fa3);
    expect(materialOf(mesh(model, "leaf")).color.getHex()).toBe(0x1f4fa3);
    model.burn();
    expect(paintOf(model)).not.toBe(0x1f4fa3);
    model.repair();
    expect(paintOf(model)).toBe(0x1f4fa3);
    expect(model.wear.burn).toBe(0);
  });

  it("gets darker with the damage and bends a hit wheel", () => {
    const model = placed();
    model.showDamage({ ...FULL_HEALTH, health: 50 }, DT);
    expect(model.wear.burn).toBe(0.25);
    expect(model.wheels[3]?.steering.rotation.z).toBe(0);
    const wear = { wheels: { frontLeft: 2 }, panels: {}, glass: {}, scratches: [] };
    model.showDamage({ ...FULL_HEALTH, health: 50, wear }, DT);
    expect(model.wheels[3]?.steering.rotation.z).toBeGreaterThan(0.1);
    model.repair();
    expect(model.wheels[3]?.steering.rotation.z).toBe(0);
  });

  it("dents where it is hit, with the glass and the leaves of a door there, and heals", () => {
    const model = placed();
    const depth = (name: string) => {
      const part = mesh(model, name);
      const original = model.wear.originals.get(part);
      const now = part.geometry.getAttribute("position").array;
      return Math.max(0, ...(original?.position ?? []).map((v, i) => Math.abs((now[i] ?? 0) - v)));
    };
    // From the right, at the front door.
    const hit = { point: [-1.25, 4.35] as const, normal: [1, 0] as const, impactSpeed: 15 };
    model.dent(state(), hit);
    for (const name of ["paint", "trim", "leaf", "door glass"])
      expect(depth(name)).toBeGreaterThan(0.05);
    const half = depth("paint") / 2;
    model.restore(0.5);
    expect(depth("paint")).toBeCloseTo(half, 3);
    model.restore(1);
    expect(model.wear.originals.size).toBe(0);
    expect(model.panelsComeOff).toBe(false);
    expect(model.spec).toBe(bus);
  });

  it("has corners all over its flat sides, so that a dent bends the paint around it", () => {
    const at = mesh(placed(), "paint").geometry.getAttribute("position");
    const lengths = Array.from({ length: at.count }, (_, i) => {
      const next = i % 3 === 2 ? i - 2 : i + 1;
      const [a, b] = [i, next].map((j) => new Vector3().fromBufferAttribute(at, j)) as [
        Vector3,
        Vector3,
      ];
      // The roof is out of reach of every dent.
      return a.y > 2.7 ? 0 : a.distanceTo(b);
    });
    expect(Math.max(...lengths)).toBeLessThan(0.45);
  });

  it("puts every heart and disc on paint, not on a window, a door or an arch", () => {
    const model = placed();
    const marks = [...BUS_DECALS.hearts, ...BUS_DECALS.number];
    expect(BUS_DECALS.hearts.length).toBeLessThanOrEqual(MOST_MARKS);
    for (const [face, across, up, size] of marks) {
      for (const [du, dv] of [
        [0, 0],
        [0.45, 0],
        [-0.45, 0],
        [0, 0.45],
        [0, -0.45],
      ] as const) {
        const [u, v] = [across + du * size, up + dv * size];
        const ray =
          face === "top"
            ? seen(model, [u, 5, v], new Vector3(0, -1, 0))
            : seen(model, [face === "left" ? 3 : -3, v, u], face === "left" ? RIGHT() : LEFT());
        expect([face, across, ray[0]]).toEqual([face, across, "paint"]);
      }
    }
  });
});
