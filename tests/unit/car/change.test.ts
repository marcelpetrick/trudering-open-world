// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058, REQ-050, REQ-083: the vehicle of the player with its paint and decal, and another one in
// its place.
import { Scene, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { createGarage, createVehicleChange, type ChangeOptions } from "../../../src/car/change";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { DECAL_STORAGE_KEY } from "../../../src/car/decalChoice";
import { newCarSession, type CarPose, type stepCarSession } from "../../../src/car/session";
import { buggy, redHatchback, tank, vehicleSpec, type VehicleId } from "../../../src/car/spec";
import type { Play } from "../../../src/game/play";
import { VEHICLE_STORAGE_KEY } from "../../../src/game/vehicleChoice";
import { CAR_COLOURS, PAINT_STORAGE_KEY } from "../../../src/missions/paint";
import { MOVER_LAYER } from "../../../src/shadows";
import { withParkedCars } from "../../../src/street/parkedCars";
import { asVehicle, fakeVehicle, flatGame } from "../game/flatGame";

const colour = (id: string) => CAR_COLOURS.find((one) => one.id === id)?.hex;
type Fake = ReturnType<typeof fakeVehicle>;
const shown = (model: object) => (model as Fake).shown;

/** A storage of the page with these values. */
function store(values: Record<string, string> = {}) {
  const kept = new Map(Object.entries(values));
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

function garageOf(storage = store()) {
  const audio = { vehicle: vi.fn() };
  const compile = vi.fn<(root: Object3D) => void>();
  const garage = createGarage({
    ...{ audio, compile, storage: () => storage },
    *build(id: VehicleId) {
      yield undefined;
      return asVehicle(fakeVehicle(vehicleSpec(id)));
    },
  });
  return { garage, audio, compile, storage };
}

describe("REQ-058 the garage", () => {
  it("begins with the vehicle, the paint and the decal of the last visit", () => {
    const { garage, audio } = garageOf(
      store({
        [VEHICLE_STORAGE_KEY]: "buggy",
        [PAINT_STORAGE_KEY]: "green",
        [`${DECAL_STORAGE_KEY}.buggy`]: "hearts",
      }),
    );
    expect(garage.first.spec).toBe(buggy);
    expect(shown(garage.first)).toEqual({ paint: colour("green"), decal: "hearts" });
    expect(garage.group.children).toEqual([garage.first.root]);
    expect(audio.vehicle).toHaveBeenCalledOnce();
    expect(garage.first.root.layers.mask).toBe(1 << MOVER_LAYER);
  });

  it("has the plain red car where nobody chooses, as in the scenes of the tests", () => {
    const compile = vi.fn();
    const garage = createGarage({
      ...{ storage: undefined, compile, audio: { vehicle: vi.fn() } },
      // eslint-disable-next-line require-yield -- built in one step
      *build(id) {
        return asVehicle(fakeVehicle(vehicleSpec(id)));
      },
    });
    const { first } = garage;
    expect(first.spec).toBe(redHatchback);
    expect(garage.carPaint.of(redHatchback)).toBeUndefined();
    garage.colour(first, "green");
    garage.decal(first, "hearts");
    expect(shown(first)).toEqual({ paint: 0, decal: "none" });
    expect(garage.finish(first)).toBe(false);
    expect(garage.swap(first, tank).spec).toBe(tank);
  });

  it("compiles the shaders of the vehicles built ahead, but not those of the first one", () => {
    const { garage, compile } = garageOf();
    new Scene().add(garage.group);
    expect(compile).not.toHaveBeenCalled();
    for (let step = 0; step < 10; step++) garage.models.step();
    expect(compile.mock.calls).toEqual([
      [garage.models.take("buggy").root],
      [garage.models.take("tank").root],
    ]);
  });

  it("paints the vehicle and keeps the colour for the next one and the next visit", () => {
    const { garage, storage } = garageOf();
    expect(shown(garage.first).paint).toBe(colour("red"));
    garage.colour(garage.first, "blue");
    expect(shown(garage.first).paint).toBe(colour("blue"));
    expect(garage.carPaint.of(tank)?.id).toBe("blue");
    expect(storage.kept.get(PAINT_STORAGE_KEY)).toBe("blue");
    expect(shown(garage.swap(garage.first, buggy)).paint).toBe(colour("blue"));
  });

  it("keeps a decal for each vehicle", () => {
    const { garage, storage } = garageOf();
    garage.decal(garage.first, "stripes");
    expect(shown(garage.first).decal).toBe("stripes");
    expect(storage.kept.get(`${DECAL_STORAGE_KEY}.hatchback`)).toBe("stripes");
    const next = garage.swap(garage.first, buggy);
    expect(shown(next).decal).toBe("none");
    expect(shown(garage.swap(next, redHatchback)).decal).toBe("stripes");
  });

  it("gives the red car in blue its white stripes, and only that one (CR-11)", () => {
    const hearts = { [`${DECAL_STORAGE_KEY}.hatchback`]: "hearts" };
    const { garage, storage } = garageOf(store(hearts));
    const { first } = garage;
    expect([shown(first).decal, garage.finish(first)]).toEqual(["hearts", true]);
    garage.colour(first, "blue");
    expect(shown(first).decal).toBe("stripes");
    garage.decal(first, "none");
    expect([shown(first).decal, garage.finish(first)]).toEqual(["none", false]);
    garage.colour(first, "yellow");
    expect(shown(first).decal).toBe("hearts");
    garage.colour(first, "blue");
    const next = garage.swap(first, buggy);
    expect([shown(next), garage.finish(next)]).toEqual([
      { paint: colour("blue"), decal: "none" },
      false,
    ]);
    // The next visit begins as this one ended.
    storage.kept.set(VEHICLE_STORAGE_KEY, "hatchback");
    expect(shown(garageOf(storage).garage.first).decal).toBe("none");
    storage.kept.delete(`${DECAL_STORAGE_KEY}.hatchback.blue`);
    expect(shown(garageOf(storage).garage.first).decal).toBe("stripes");
  });

  it("has one vehicle in the scene, and its sound", () => {
    const { garage, audio, storage } = garageOf();
    const next = garage.swap(garage.first, tank);
    expect(garage.group.children).toEqual([next.root]);
    expect(audio.vehicle).toHaveBeenCalledTimes(2);
    expect(storage.kept.get(VEHICLE_STORAGE_KEY)).toBe("tank");
  });
});

type Step = ReturnType<typeof stepCarSession>;

function changeOf(
  start: Partial<Play> = {},
  more: Partial<ChangeOptions> = {},
  world?: Parameters<typeof flatGame>[0],
) {
  const { garage } = garageOf();
  const game = flatGame(world, { vehicle: garage.first, ...start });
  const { play } = game;
  const order: string[] = [];
  const applied: Step[] = [];
  const change = createVehicleChange(game, {
    ...{ garage, police: { busy: false, patrol: undefined } },
    breakables: { grid: createCarCollisionGrid([]), gives: () => false },
    breaking: { breaks: () => undefined },
    canStand: () => true,
    cancelCall: () => order.push("cancel"),
    resetCar(pose: CarPose) {
      order.push("reset");
      play.session = newCarSession(pose);
    },
    applySession(step) {
      order.push("apply");
      applied.push(step);
      play.session = step.session;
    },
    placeCar: () => order.push("place"),
    ...more,
  });
  return { ...game, garage, change, order, applied };
}

describe("REQ-058 another vehicle in place of the old one", () => {
  it("stands where the old one stood, whole, and the camera begins anew", () => {
    const chase = {} as Play["chase"];
    const hurt = newCarSession({ x: 7, z: 8, heading: 1 });
    const session = { ...hurt, damage: { ...hurt.damage, health: 40 } };
    const { play, garage, change, order, placeWalker } = changeOf({ session, chase });
    expect(change("buggy")).toBeUndefined();
    expect(play.vehicle.spec).toBe(buggy);
    expect(garage.group.children).toEqual([play.vehicle.root]);
    expect(play.car).toMatchObject({ x: 7, z: 8, heading: 1 });
    expect(play.session.damage.health).toBe(100);
    expect(play.chase).toBeUndefined();
    // The dressed model gets its place only after the new session.
    expect(order).toEqual(["cancel", "reset", "apply", "place"]);
    expect(placeWalker).not.toHaveBeenCalled();
  });

  it("does nothing for the vehicle that is there: a called car drives on", () => {
    const { change, order, play } = changeOf();
    const before = play.vehicle;
    expect(change("hatchback")).toBeUndefined();
    expect(order).toEqual([]);
    expect(play.vehicle).toBe(before);
  });

  it("is refused while the police hold the player", () => {
    const { change, play, order } = changeOf({}, { police: { busy: true, patrol: undefined } });
    expect(change("buggy")).toBe("police");
    expect(play.vehicle.spec).toBe(redHatchback);
    expect(order).toEqual(["cancel"]);
  });

  it.each([
    [true, 40],
    [false, 100],
  ])(
    "is no repair during a chase: with the blue lights %s the health is %d",
    (flashing, health) => {
      const fresh = newCarSession({ x: 0, z: 0, heading: 0 });
      const session = { ...fresh, damage: { ...fresh.damage, health: 40 } };
      const patrol = { flashing } as ChangeOptions["police"]["patrol"];
      const { change, play } = changeOf({ session }, { police: { busy: false, patrol } });
      change("buggy");
      expect(play.session.damage.health).toBe(health);
    },
  );

  it("is refused where a wreck burns, and where something stands in the way", () => {
    const burning = { ...newCarSession({ x: 0, z: 0, heading: 0 }), wreck: { seconds: 1 } };
    const wreck = changeOf({ session: burning as unknown as Play["session"] });
    expect(wreck.change("buggy")).toBe("wreck");
    expect(wreck.play.vehicle.spec).toBe(redHatchback);
    const traffic = () => [{ x: 1, z: 0, heading: 0, speed: 0, halfLength: 2, halfWidth: 1 }];
    const crowded = changeOf({}, {}, { bodies: { traffic } });
    expect(crowded.change("buggy")).toBe("crowded");
  });

  it("asks what gives way only for the tank, which breaks it with its weight", () => {
    const fence = [
      [0.4, -2],
      [0.6, -2],
      [0.6, 2],
      [0.4, 2],
    ] as const;
    const gives = vi.fn(() => true);
    const breakables = { grid: createCarCollisionGrid([fence]), gives };
    expect(changeOf({}, { breakables }).change("buggy")).toBe("crowded");
    expect(gives).not.toHaveBeenCalled();
    expect(changeOf({}, { breakables }).change("tank")).toBeUndefined();
    expect(gives).toHaveBeenCalled();
  });

  it("presses a parked car flat at once under the tank", () => {
    const grid = withParkedCars(createCarCollisionGrid([]), [[1.2, -2, 0]]);
    const { change, applied } = changeOf({}, { breakables: { grid, gives: () => false } });
    expect(change("tank")).toBeUndefined();
    expect(applied.map(({ events }) => events)).toMatchObject([
      [{ type: "crush", kind: "parked", speed: 0 }],
    ]);
  });

  /** On foot right beside the red car, where the tank would stand on them. */
  const near = () => {
    const { play } = flatGame();
    return { walker: { ...play.walker, x: 1.3, z: 0, heading: 2 } };
  };

  it("moves a player on foot aside for a bigger one", () => {
    const { change, placeWalker, play } = changeOf(near());
    expect(change("tank")).toBeUndefined();
    expect(placeWalker).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ x: expect.any(Number) as number }),
      2,
    );
    expect(Math.abs(play.walker.x)).toBeGreaterThan(tank.width / 2);
  });

  it("moves nobody who sits in it, or who hangs under the parachute", () => {
    const driving = changeOf({ ...near(), mode: { ground: "car", flying: false } });
    expect(driving.change("tank")).toBeUndefined();
    expect(driving.placeWalker).not.toHaveBeenCalled();
    const chute = {} as Play["chute"];
    const hanging = changeOf({ ...near(), chute });
    expect(hanging.change("tank")).toBeUndefined();
    expect(hanging.placeWalker).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<Play>, Partial<ChangeOptions>]>([
    ["from the pogo stick", { pogo: {} as Play["pogo"] }, {}],
    ["where every side is blocked", {}, { canStand: () => false }],
  ])("is refused when it would move the player %s", (_, start, more) => {
    const { change, play } = changeOf({ ...near(), ...start }, more);
    expect(change("tank")).toBe("crowded");
    expect(play.vehicle.spec).toBe(redHatchback);
  });

  it("is refused when it would move the player from a picnic", () => {
    const site = { x: 1.3, z: 20, yaw: 0 };
    const picnic = { phase: "sitting", tick: 0, pourOnPack: 0, site } as unknown as Play["picnic"];
    expect(changeOf({ ...near(), picnic }).change("tank")).toBe("crowded");
    expect(changeOf(near()).change("tank")).toBeUndefined();
  });
});
