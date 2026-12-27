// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: the stored vehicle, and when it can be changed.
import { describe, expect, it } from "vitest";
import { bicycle } from "../../../src/car/bicycleSpec";
import { createCarCollisionGrid, isBlocked } from "../../../src/car/collision";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { distanceToCar } from "../../../src/game/mode";
import {
  VEHICLE_STORAGE_KEY,
  createVehicleChoice,
  stepAside,
  swapProblem,
  type Surroundings,
} from "../../../src/game/vehicleChoice";

function store(value: string | null) {
  const saved = new Map(value === null ? [] : [[VEHICLE_STORAGE_KEY, value]]);
  return {
    saved,
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, next: string) => void saved.set(key, next),
  };
}

describe("the stored vehicle", () => {
  it("is the red car at first, and also for an unknown value", () => {
    expect(createVehicleChoice(() => store(null)).current).toBe(redHatchback);
    expect(createVehicleChoice(() => store("submarine")).current).toBe(redHatchback);
  });

  it("stays after a reload", () => {
    const storage = store(null);
    const choice = createVehicleChoice(() => storage);
    choice.set("tank");
    expect(choice.current).toBe(tank);
    expect(storage.saved.get("trudering-open-world.vehicle")).toBe("tank");
    expect(createVehicleChoice(() => storage).current).toBe(tank);
  });

  it("works without storage until the page closes", () => {
    const choice = createVehicleChoice(() => {
      throw new Error("blocked");
    });
    expect(choice.current).toBe(redHatchback);
    choice.set("buggy");
    expect(choice.current).toBe(buggy);
  });
});

describe("swapProblem", () => {
  const car = { x: 0, z: 0, heading: 0, speed: 0 };
  const free: Surroundings = {
    wrecked: false,
    blocked: () => false,
    others: [],
    walkerFits: () => true,
  };
  const stop = "moving";
  const room = "crowded";
  const other = (z: number) => ({ x: 0, z, heading: 0, halfLength: 2, halfWidth: 0.9 });
  // Half of the tank is 3.85 m, half of the other car 2 m.
  it.each<[string, Partial<typeof car>, Partial<Surroundings>, string | undefined]>([
    ["on free ground", {}, {}, undefined],
    ["while it rolls", { speed: 0.5 }, {}, stop],
    ["while it rolls back", { speed: -0.5 }, {}, stop],
    ["when it nearly stands", { speed: 0.49 }, {}, undefined],
    ["as a wreck", {}, { wrecked: true }, "wreck"],
    ["at a wall", {}, { blocked: () => true }, room],
    ["with a traffic car in the way", {}, { others: [other(20), other(5.8)] }, room],
    ["behind a traffic car", {}, { others: [other(5.9)] }, undefined],
    ["with no place for the player", {}, { walkerFits: (spec) => spec !== tank }, room],
    ["with a place for the player", {}, { walkerFits: (spec) => spec === tank }, undefined],
  ])("%s", (_name, pose, around, expected) => {
    expect(swapProblem({ ...car, ...pose }, tank, { ...free, ...around })).toBe(expected);
  });

  it("asks for the room of the new vehicle: a wall stops the tank, not the buggy", () => {
    const wall = createCarCollisionGrid([
      [
        [1.2, -9],
        [2, -9],
        [2, 9],
        [1.2, 9],
      ],
    ]);
    const blocked = (spec: VehicleSpec) => isBlocked(wall, { ...car, steerAngle: 0 }, spec);
    expect(swapProblem(car, tank, { ...free, blocked })).toBe(room);
    expect(swapProblem(car, buggy, { ...free, blocked })).toBeUndefined();
  });

  it("lets the tank stand on what it breaks", () => {
    const tree = createCarCollisionGrid([], [{ x: 1.5, z: 0, radius: 0.3 }]);
    const here = { ...car, steerAngle: 0 };
    expect(isBlocked(tree, here, tank, () => true)).toBe(false);
    expect(isBlocked(tree, here, tank, () => false)).toBe(true);
  });
});

describe("stepAside", () => {
  const car = { x: 0, z: 0, heading: 0 };
  const everywhere = () => true;

  it("leaves a player alone who has room", () => {
    const walker = { x: 0, z: -4.2 }; // 0.35 m behind the tank
    expect(stepAside(walker, car, tank, 0.35, everywhere)).toBe(walker);
  });

  it("moves a player beside the tank that would stand on them", () => {
    const walker = { x: 0, z: -4.1 };
    expect(stepAside(walker, car, redHatchback, 0.35, everywhere)).toBe(walker);
    const spot = stepAside(walker, car, tank, 0.35, everywhere);
    expect(spot?.x).toBeCloseTo(2.4, 9); // half the width, the player and a gap of 0.2 m
    expect(spot?.z).toBeCloseTo(0.4, 9);
  });

  it("brings a player beside a bicycle that is out of reach, when it is asked to", () => {
    const walker = { x: 0, z: -3.75 }; // 3 m behind the bicycle
    expect(stepAside(walker, car, bicycle, 0.35, everywhere, 3)).toBe(walker);
    const far = { x: 0, z: -3.76 };
    expect(stepAside(far, car, bicycle, 0.35, everywhere)).toBe(far);
    const spot = stepAside(far, car, bicycle, 0.35, everywhere, 3);
    expect(distanceToCar(spot ?? far, car, bicycle)).toBeCloseTo(0.55, 9);
  });

  it("finds no place where every side is blocked", () => {
    expect(stepAside({ x: 0, z: 0 }, car, tank, 0.35, () => false)).toBeUndefined();
  });
});
