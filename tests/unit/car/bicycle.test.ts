// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-093: the model of the kids' bicycle: its parts, the places of the rider and the cat, and how
// it moves.
import {
  Box3,
  DoubleSide,
  InstancedMesh,
  Mesh,
  Raycaster,
  Vector3,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { BICYCLE_DECALS, MOST_STEER, createBicycleModel } from "../../../src/car/bicycle";
import { bicycle } from "../../../src/car/bicycleSpec";
import { FULL_HEALTH } from "../../../src/car/damage";
import type { CarState } from "../../../src/car/physics";
import { barTurn, bumpHop, restingPedal, ridePose, type Pedal } from "../../../src/car/pedal";
import { createRiderCat, restingRiderCat } from "../../../src/cats/rider";
import { ANKLE_HEIGHT } from "../../../src/character/dimensions";
import { applyPose } from "../../../src/character/ik";
import { createRig } from "../../../src/character/rig";

// REQ-093. A loaded machine needs more than the usual 5 s for a model.
vi.setConfig({ testTimeout: 30_000 });

const DT = 1 / 60;
const GROUND = 530;
const flat = () => GROUND;
const state = (over: Partial<CarState> = {}): CarState => ({
  ...{ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 },
  ...over,
});
type Model = ReturnType<typeof createBicycleModel>;
const placed = (groundAt: (x: number, z: number) => number = flat, pose = state()) => {
  const model = createBicycleModel();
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
const materialOf = (part: Mesh) => part.material as MeshStandardMaterial;
const boxOf = (part: Object3D) => new Box3().setFromObject(part, true);
/** Where a part is: above the ground, and from the middle of the bicycle. */
const at = (part: Object3D) => {
  part.updateWorldMatrix(true, false);
  const { x, y, z } = part.getWorldPosition(new Vector3());
  return [x, y - GROUND, z] as const;
};
const near = (...values: number[]) => values.map((value): unknown => expect.closeTo(value, 6));

describe("the bicycle", () => {
  it("fills the box of its spec and stands on both wheels", () => {
    const { min, max } = boxOf(placed().root);
    expect(max.x - min.x).toBeCloseTo(bicycle.width, 2);
    expect(max.z - min.z).toBeGreaterThan(bicycle.length - 0.1);
    expect(max.z - min.z).toBeLessThan(bicycle.length + 0.01);
    expect(max.y - GROUND).toBeGreaterThan(0.95);
    expect(max.y - GROUND).toBeLessThan(bicycle.height);
    expect(min.y - GROUND).toBeCloseTo(0, 3);
  });

  it("costs at most 10 draw calls and 8,500 triangles, and its shadow needs no new shader", () => {
    const meshes = meshesOf(placed());
    expect(meshes).toHaveLength(10);
    const triangles = meshes.reduce(
      (sum, { geometry }) => sum + (geometry.index ?? geometry.getAttribute("position")).count / 3,
      0,
    );
    expect(triangles).toBeLessThan(8500);
    // As the red car (REQ-073).
    for (const part of meshes.filter(({ castShadow }) => castShadow)) {
      expect(part).not.toBeInstanceOf(InstancedMesh);
      expect(materialOf(part).side).toBe(DoubleSide);
    }
    for (const part of meshes) expect(materialOf(part).map).toBeNull();
  });

  it("has a basket in front of the handlebar, higher than the wheel", () => {
    const model = placed();
    const basket = (y: number, z: number) =>
      new Raycaster(new Vector3(1, GROUND + y, z), new Vector3(-1, 0, 0)).intersectObject(
        mesh(model, "handlebar"),
      );
    // Both walls at both ends of the basket, and nothing between it and the wheel.
    expect(basket(0.818, 0.38).length).toBeGreaterThanOrEqual(2);
    expect(basket(0.818, 0.46).length).toBeGreaterThanOrEqual(2);
    expect(basket(0.818, 0.38)[0]?.point.x).toBeCloseTo(0.15, 1);
    expect(basket(0.55, 0.46)).toHaveLength(0);
    expect(at(model.grips[0])[2]).toBeLessThan(0.3);
  });

  it("has the bell on the left grip side, its lever moves at a ring and comes back", () => {
    const model = placed();
    const bell = model.root.getObjectByName("bell") as Object3D;
    expect(at(bell)[0]).toBeGreaterThan(0.12);
    const lever = mesh(model, "bell lever");
    const turns = (steps: number) =>
      Array.from({ length: steps }, () => {
        model.place(state(), flat, DT);
        return lever.rotation.y;
      });
    expect(turns(3)).toEqual([0, 0, 0]);
    model.ring();
    const first = turns(20);
    expect(Math.max(...first)).toBeCloseTo((25 * Math.PI) / 180, 2);
    expect(first.at(-1)).toBe(0);
    model.ring();
    expect(turns(8).at(-1)).toBeGreaterThan(0.3);
  });
});

describe("how the bicycle moves", () => {
  it("goes to its place and turns with its heading", () => {
    const model = placed(flat, state({ x: 10, z: 20, heading: Math.PI / 2 }));
    expect(at(model.root)).toEqual(near(10, 0, 20));
    // It looks along +x now.
    expect(at(model.wheels.front)).toEqual(near(10.46, 0.25, 20));
    expect(at(model.wheels.rear)).toEqual(near(9.54, 0.25, 20));
  });

  it("rolls both wheels with its way, and not the crank", () => {
    const model = placed();
    model.pose({ crank: 1, lean: 0 });
    for (let i = 0; i < 10; i++) model.place(state({ speed: 3 }), flat, DT);
    for (const wheel of [model.wheels.front, model.wheels.rear])
      expect(wheel.rotation.x).toBeCloseTo((3 * 10 * DT) / 0.25, 9);
    expect(model.root.getObjectByName("crank")?.rotation.x).toBeCloseTo(1 - Math.PI / 2, 9);
  });

  it("steers with the handlebar, basket and front wheel, at most as far as the arms reach", () => {
    const model = placed();
    const turned = (steerAngle: number, tyres?: CarState["tyres"]) => {
      model.place(state({ steerAngle, ...(tyres && { tyres }) }), flat, DT);
      return model.bars.rotation.y;
    };
    expect(turned(0.3)).toBe(0.3);
    // To the left: the left grip goes back and the right one ahead.
    expect(at(model.grips[0])[2]).toBeLessThan(at(model.grips[1])[2] - 0.1);
    expect(turned(0.7)).toBe(MOST_STEER);
    expect(turned(-0.7)).toBe(-MOST_STEER);
    const tyres = { roadSteer: -0.2 } as NonNullable<CarState["tyres"]>;
    expect(turned(0.3, tyres)).toBe(-0.2);
    // The wheel keeps its place on the ground.
    const [x, y, z] = at(model.wheels.front);
    expect(Math.hypot(x, z - 0.46)).toBeLessThan(0.02);
    expect(y).toBeCloseTo(0.25, 2);
  });

  it("leans about the line of its tyres, to the left for a positive angle", () => {
    const model = placed();
    model.pose({ crank: 0, lean: 0.4 });
    const [x, y] = at(model.saddle);
    expect(x).toBeCloseTo(0.74 * Math.sin(0.4), 9);
    expect(y).toBeCloseTo(0.74 * Math.cos(0.4), 9);
    // The place of a new picture does not set it upright.
    model.place(state(), flat, DT);
    expect(at(model.saddle)[0]).toBeCloseTo(0.74 * Math.sin(0.4), 9);
  });

  it("hops with everything on it, and stays up when it comes to its next place", () => {
    const model = placed();
    const parts = [model.wheels.front, model.wheels.rear, model.saddle, model.cat, model.grips[0]];
    const before = parts.map(at);
    const hop = bumpHop({ ...restingPedal, bump: 0.85 });
    expect(hop).toBeCloseTo(0.06, 12);
    model.pose({ crank: 0, lean: 0, hop });
    const up = before.map(([x, y, z]) => near(x, y + 0.06, z));
    expect(parts.map(at)).toEqual(up);
    model.place(state(), flat, DT);
    expect(parts.map(at)).toEqual(up);
    // A pose without a hop puts it down again.
    model.pose({ crank: 0, lean: 0 });
    expect(parts.map(at)).toEqual(before.map((place) => near(...place)));
  });

  it("turns bar and front wheel by 20° in a bump, whether the pose or the place comes first", () => {
    const model = placed();
    const DEG = Math.PI / 180;
    const bump = { ...restingPedal, bump: 0.5 };
    const shown = (steerAngle: number, first: "pose" | "place", bar?: number) => {
      const steps = {
        pose: () => model.pose({ crank: 0, lean: 0, ...(bar !== undefined && { bar }) }),
        place: () => model.place(state({ steerAngle }), flat, DT),
      };
      steps[first]();
      steps[first === "pose" ? "place" : "pose"]();
      return model.bars.rotation.y;
    };
    for (const first of ["pose", "place"] as const) {
      expect(shown(0, first, barTurn(bump, 0))).toBeCloseTo(20 * DEG, 12);
      // The turn of the pose has the steering in it, so that does not count twice.
      expect(shown(0.05, first, barTurn(bump, 0.05))).toBeCloseTo(20 * DEG + 0.05, 12);
      expect(shown(0.3, first, 1)).toBe(MOST_STEER);
      expect(shown(0.3, first, -1)).toBe(-MOST_STEER);
      expect(shown(0.3, first, 0)).toBe(0);
      // Without one, the bar follows the steering as before.
      expect(shown(0.3, first)).toBe(0.3);
    }
  });

  it("stands upright across a slope and lies on it along the way, both wheels on the ground", () => {
    const across = placed((x) => GROUND + 0.2 * x);
    expect(across.root.position.y).toBe(GROUND);
    expect([across.root.rotation.z, across.motion.body.pitch]).toEqual([0, 0]);
    const uphill = placed((_, z) => GROUND + 0.2 * z);
    expect(uphill.motion.body.pitch).toBeCloseTo(Math.atan(0.2), 9);
    const slope = Math.atan(0.2);
    for (const [wheel, end] of [
      [uphill.wheels.front, 1],
      [uphill.wheels.rear, -1],
    ] as const) {
      const [, y, z] = at(wheel);
      expect(y).toBeCloseTo(end * 0.46 * Math.sin(slope) + 0.25 * Math.cos(slope), 2);
      expect(z).toBeCloseTo(end * 0.46 * Math.cos(slope) - 0.25 * Math.sin(slope), 2);
    }
  });

  it("climbs a kerb within a quarter of a second, without a jump of the picture", () => {
    const kerb = (_: number, z: number) => GROUND + (z > 5 ? 0.12 : 0);
    const model = placed(kerb);
    const heights = [model.root.position.y];
    for (let i = 0; i < 30; i++) {
      model.place(state({ z: 5.6 }), kerb, DT);
      heights.push(model.root.position.y);
    }
    const rises = heights.slice(1).map((y, i) => y - (heights[i] as number));
    expect(Math.max(...rises)).toBeLessThan(0.05);
    expect(heights[15]).toBeCloseTo(GROUND + 0.12, 2);
  });

  it("flies on its path with its nose along the way, and lands on its wheels", () => {
    const model = placed();
    const fly = (speed: number, climb: number) => {
      const flight = { y: GROUND + 1, climb } as NonNullable<CarState["flight"]>;
      for (let i = 0; i < 120; i++) model.place(state({ speed, flight }), flat, DT);
      return [model.root.position.y - GROUND, model.motion.body.pitch] as const;
    };
    const [up, nose] = fly(4, 2);
    expect(up).toBeGreaterThan(0.9);
    expect(up).toBeLessThan(1.3);
    expect(nose).toBeCloseTo(Math.atan2(2, 8), 3);
    expect(fly(-4, 2)[1]).toBeCloseTo(-Math.atan2(2, 8), 3);
    for (let i = 0; i < 60; i++) model.place(state(), flat, DT);
    expect(model.root.position.y).toBeCloseTo(GROUND, 3);
    expect(model.motion.body.pitch).toBeCloseTo(0, 3);
  });
});

describe("the places of the rider", () => {
  it("are at the saddle, the grips and the pedals, the left one first", () => {
    const model = placed();
    expect(at(model.saddle)).toEqual(near(0, 0.74, -0.2));
    expect(at(model.grips[0])).toEqual(near(0.24, 0.93, 0.25));
    expect(at(model.grips[1])).toEqual(near(-0.24, 0.93, 0.25));
    expect(at(model.pedals[0])).toEqual(near(0.125, 0.27, -0.11));
    expect(at(model.pedals[1])).toEqual(near(-0.125, 0.27, 0.15));
    // Each grip is in the middle of a dark grip of the handlebar.
    for (const grip of model.grips)
      expect(
        boxOf(mesh(model, "handlebar")).containsPoint(grip.getWorldPosition(new Vector3())),
      ).toBe(true);
  });

  it("keeps the pedals level and on opposite sides through a whole turn", () => {
    const model = placed();
    for (let step = 0; step < 12; step++) {
      const crank = (step * Math.PI) / 6;
      model.pose({ crank, lean: 0 });
      const [left, right] = model.pedals.map(at) as [ReturnType<typeof at>, ReturnType<typeof at>];
      expect(left[1] + right[1]).toBeCloseTo(0.54, 9);
      expect(left[2] + right[2]).toBeCloseTo(0.04, 9);
      // The right pedal goes from the top to the front.
      expect(right[1]).toBeCloseTo(0.27 + 0.13 * Math.cos(crank), 9);
      expect(right[2]).toBeCloseTo(0.02 + 0.13 * Math.sin(crank), 9);
      for (const pedal of model.pedals) {
        expect(new Vector3(0, 1, 0).transformDirection(pedal.matrixWorld).y).toBeCloseTo(1, 9);
        expect(boxOf(pedal).min.y - GROUND).toBeGreaterThan(0.1);
      }
    }
  });
});

describe("the rider on the bicycle", () => {
  const riding: Pedal = { ...restingPedal, state: "pedal", left: 0, right: 0 };

  it("keeps both feet on the pedals through a whole turn", () => {
    const model = placed();
    for (let step = 0; step < 12; step++) {
      const crank = (step * Math.PI) / 6;
      model.pose({ crank, lean: 0 });
      const { feet } = ridePose({ ...riding, crank }, 0, 0);
      model.pedals.map(at).forEach(([x, y, z], side) => {
        const foot = feet[side as 0 | 1];
        expect(Math.sign(foot.x)).toBe(Math.sign(x));
        // The ankle is above the pedal, and the ball of the foot is on it.
        expect(foot.y - y).toBeCloseTo(ANKLE_HEIGHT + 0.02, 9);
        expect(foot.z - z).toBeCloseTo(-0.09, 9);
      });
    }
  });
});

describe("the seat of the cat", () => {
  const DEG = Math.PI / 180;
  const withCat = () => {
    const model = placed();
    const cat = createRiderCat();
    model.cat.add(cat.mesh);
    model.root.updateMatrixWorld(true);
    return { model, cat };
  };
  /** Every corner of a mesh in the leaning frame of the bicycle: x to the left, y up, z ahead. */
  const cornersIn = (model: Model, part: Mesh) => {
    model.root.updateMatrixWorld(true);
    const body = model.root.getObjectByName("body") as Object3D;
    const toBody = body.matrixWorld.clone().invert().multiply(part.matrixWorld);
    return Array.from({ length: part.geometry.getAttribute("position").count }, (_, i) =>
      part.getVertexPosition(i, new Vector3()).applyMatrix4(toBody),
    );
  };

  it("puts the cat on the rack, and the cat looks ahead", () => {
    const { model, cat } = withCat();
    expect(new Vector3(0, 0, 1).transformDirection(model.cat.matrixWorld).z).toBeCloseTo(1, 9);
    // The paws stand on the rack, which has its top there.
    for (const z of [-0.12, 0.09]) {
      const hit = new Raycaster(
        new Vector3(0, GROUND + 0.7, at(model.cat)[2] + z),
        new Vector3(0, -1, 0),
      ).intersectObject(mesh(model, "fittings"))[0];
      expect(hit?.point.y).toBeCloseTo(GROUND + 0.577, 2);
    }
    // Not higher than the numbers say, also with its ears up: the airplane starts above it.
    for (const ears of [-0.25, 0.15]) {
      cat.show({ ...restingRiderCat, ears }, 0);
      expect(boxOf(model.root).max.y - GROUND).toBeLessThan(bicycle.height);
    }
  });

  it("keeps the cat clear of rack, wheel, saddle and rider in all that it does", () => {
    const { model, cat } = withCat();
    // Where the saddle and the back of the rider end, at the height of the cat.
    const { mesh: figure, ...rig } = createRig();
    model.root.getObjectByName("body")?.add(figure);
    const riding: Pedal = { ...restingPedal, state: "pedal", left: 0, right: 0 };
    let back = Infinity;
    for (const pedal of [riding, { ...riding, crank: 0 }, { ...restingPedal, right: 1 }]) {
      applyPose({ mesh: figure, ...rig }, ridePose(pedal, 0, 0));
      for (const { y, z } of cornersIn(model, figure)) if (y > 0.6) back = Math.min(back, z);
    }
    expect(back).toBeCloseTo(-0.34, 2);
    for (const { y, z } of cornersIn(model, mesh(model, "fittings")))
      if (y > 0.65) back = Math.min(back, z);
    expect(back).toBeGreaterThan(-0.345);

    for (const lean of [-25, -12, 0, 12, 25])
      for (const duck of [0, 0.5, 1])
        for (const tail of [-0.5, 0, 0.5])
          for (const ears of [-0.25, 0.15]) {
            cat.show({ ...restingRiderCat, duck, tail, ears }, lean * DEG);
            for (const { x, y, z } of cornersIn(model, cat.mesh)) {
              // The rack ends 0.097 m from the middle; the wheel and its guard are below it.
              if (Math.abs(x) < 0.097) expect(y).toBeGreaterThan(0.576);
              expect(z).toBeLessThan(back - 0.015);
            }
          }
  });

  it("leans with the bicycle, so the paws stay on the rack, and does not steer", () => {
    const { model } = withCat();
    for (const lean of [-0.436, 0.436]) {
      model.pose({ crank: 0, lean });
      model.place(state({ steerAngle: 0.4 }), flat, DT);
      const [x, y, z] = at(model.cat);
      expect(Math.hypot(x - 0.58 * Math.sin(lean), y - 0.58 * Math.cos(lean))).toBeLessThan(1e-9);
      expect(z).toBeCloseTo(-0.55, 9);
    }
  });
});

describe("paint and damage of the bicycle", () => {
  const paintOf = (model: Model, name = "paint") => materialOf(mesh(model, name)).color.getHex();

  it("starts turquoise and takes each paint on the frame and the fork", () => {
    const model = placed();
    expect(paintOf(model)).toBe(0x1f9e9a);
    model.paint(0xe0661a);
    expect([paintOf(model), paintOf(model, "fork")]).toEqual([0xe0661a, 0xe0661a]);
    model.burn();
    expect(paintOf(model)).not.toBe(0xe0661a);
    model.repair();
    expect(paintOf(model)).toBe(0xe0661a);
  });

  it("takes no damage: no dent, no soot, no loose part, and no driver of its own", () => {
    const model = placed();
    model.dent(state(), { point: [0, 0.7], normal: [0, -1], impactSpeed: 6 });
    model.showDamage({ ...FULL_HEALTH, health: 40 }, DT);
    model.restore(0.5);
    model.seat(true);
    expect(model.wear.originals.size).toBe(0);
    expect(model.wear.burn).toBe(0);
    expect(model.panelsComeOff).toBe(false);
    expect(model.root.getObjectByName("driver")).toBeUndefined();
    expect(model.spec).toBe(bicycle);
  });

  it("carries its hearts and discs on painted plates, and nothing on its tubes", () => {
    const model = placed();
    const marks = [...BICYCLE_DECALS.hearts, ...BICYCLE_DECALS.number];
    for (const [face, across, up] of marks) {
      const [from, way] =
        face === "right"
          ? [new Vector3(-1, GROUND + up, across), new Vector3(1, 0, 0)]
          : [new Vector3(across, GROUND + up, 2), new Vector3(0, 0, -1)];
      // The crank turns in front of the chain guard.
      const [first] = new Raycaster(from, way)
        .intersectObject(model.root, true)
        .filter(({ object }) => !/crankset|pedal/.test(object.name));
      expect([face, first?.object.name]).toEqual([face, face === "right" ? "paint" : "fork"]);
    }
    // The left side has tubes only, so no corner of it has a place in the plan.
    const { geometry } = mesh(model, "paint");
    const [places, plan] = [geometry.getAttribute("position"), geometry.getAttribute("uv")];
    for (let i = 0; i < places.count; i++)
      if (places.getX(i) > 0.03 && places.getY(i) < 0.4 && places.getZ(i) > -0.15)
        expect(plan.getX(i)).toBe(0);
  });
});
