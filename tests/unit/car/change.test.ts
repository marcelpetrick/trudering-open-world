// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058, REQ-050, REQ-083: the vehicle of the player with its paint and decal, and another one in
// its place.
import { Scene, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import {
  createGarage,
  STORED_WAIT,
  createVehicleChange,
  ofMenu,
  type ChangeOptions,
} from "../../../src/car/change";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { DECAL_STORAGE_KEY } from "../../../src/car/decalChoice";
import type { LateCode } from "../../../src/car/lateVehicles";
import { newCarSession, type CarPose, type stepCarSession } from "../../../src/car/session";
import { bicycle } from "../../../src/car/bicycleSpec";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback, tank, vehicleSpec, type VehicleId } from "../../../src/car/spec";
import { takenSpec, type TakenType } from "../../../src/car/taken";
import { BUGGY, BUS, RED_CAR } from "../../../src/cars/carShapes";
import type { Play } from "../../../src/game/play";
import { isClearOf } from "../../../src/game/freePlace";
import { VEHICLE_STORAGE_KEY } from "../../../src/game/vehicleChoice";
import { CAR_COLOURS, PAINT_STORAGE_KEY } from "../../../src/missions/paint";
import { createParts } from "../../../src/guard/parts";
import { FREE_ROAM } from "../../../src/modes/rules";
import { MOVER_LAYER } from "../../../src/shadows";
import { withParkedCars } from "../../../src/street/parkedCars";
import { say } from "../../../src/text/language";
import { LONG_NOTE_MS } from "../../../src/ui/notes";
import { asVehicle, fakeVehicle, flatGame } from "../game/flatGame";
import { comingParking, loadedParking, ticking, type FlatField } from "../game/flatParking";
import { wordsOf } from "../text/lines";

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

/** The code of the late vehicles; that of the buggy and the tank comes with `soon`. */
function lateCode(soon: Promise<unknown> = Promise.resolve()) {
  const parts = createParts(() => undefined);
  const missing = vi.fn();
  const coming = (id: VehicleId) =>
    vi.fn<LateCode["bus"]>(async () => {
      if (id === "buggy" || id === "tank") await soon;
      // eslint-disable-next-line require-yield -- built in one step
      return vi.fn(function* () {
        return asVehicle(fakeVehicle(vehicleSpec(id)));
      });
    });
  const code = {
    ...{ buggy: coming("buggy"), tank: coming("tank") },
    ...{ bus: coming("bus"), bicycle: coming("bicycle") },
  };
  const page = { requestIdleCallback: vi.fn(), setTimeout: vi.fn() } as unknown as Window;
  return {
    late: {
      page,
      part: (...of: Parameters<typeof parts.part>) => parts.part(...of),
      missing,
      code,
    },
    parts,
    missing,
    code,
  };
}

/** With `soon` the code of the buggy and the tank is still on its way. */
async function garageOf(storage = store(), soon?: Promise<unknown>) {
  const audio = { vehicle: vi.fn(), ride: vi.fn() };
  const compile = vi.fn<(root: Object3D) => Promise<void>>(() => Promise.resolve());
  const { late, ...rest } = lateCode(soon);
  const garage = await createGarage({
    ...{ audio, compile, late, storage: () => storage },
    *build(id: VehicleId) {
      yield undefined;
      return asVehicle(fakeVehicle(vehicleSpec(id)));
    },
  });
  if (!soon) for (const spec of [buggy, tank]) await garage.load(spec);
  return { garage, audio, compile, storage, ...rest };
}

describe("REQ-058 the garage", () => {
  it("begins with the vehicle, the paint and the decal of the last visit", async () => {
    const { garage, audio } = await garageOf(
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

  it("has the plain red car where nobody chooses, as in the scenes of the tests", async () => {
    const compile = vi.fn();
    const garage = await createGarage({
      ...{
        storage: undefined,
        compile,
        audio: { vehicle: vi.fn(), ride: vi.fn() },
        late: lateCode().late,
      },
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
    await garage.load(tank);
    expect(garage.swap(first, tank).spec).toBe(tank);
  });

  it("compiles the shaders of the vehicles built ahead, but not those of the first one", async () => {
    const { garage, compile } = await garageOf();
    new Scene().add(garage.group);
    expect(compile).not.toHaveBeenCalled();
    for (let step = 0; step < 10; step++) garage.models.step();
    expect(compile.mock.calls).toEqual([
      [garage.models.take("buggy").root],
      [garage.models.take("tank").root],
    ]);
  });

  it("paints the vehicle and keeps the colour for the next one and the next visit", async () => {
    const { garage, storage } = await garageOf();
    expect(shown(garage.first).paint).toBe(colour("red"));
    garage.colour(garage.first, "blue");
    expect(shown(garage.first).paint).toBe(colour("blue"));
    expect(garage.carPaint.of(tank)?.id).toBe("blue");
    expect(storage.kept.get(PAINT_STORAGE_KEY)).toBe("blue");
    expect(shown(garage.swap(garage.first, buggy)).paint).toBe(colour("blue"));
  });

  it("keeps a decal for each vehicle", async () => {
    const { garage, storage } = await garageOf();
    garage.decal(garage.first, "stripes");
    expect(shown(garage.first).decal).toBe("stripes");
    expect(storage.kept.get(`${DECAL_STORAGE_KEY}.hatchback`)).toBe("stripes");
    const next = garage.swap(garage.first, buggy);
    expect(shown(next).decal).toBe("none");
    expect(shown(garage.swap(next, redHatchback)).decal).toBe("stripes");
  });

  it("gives the red car in blue its white stripes, and only that one (CR-11)", async () => {
    const hearts = { [`${DECAL_STORAGE_KEY}.hatchback`]: "hearts" };
    const { garage, storage } = await garageOf(store(hearts));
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
    expect(shown((await garageOf(storage)).garage.first).decal).toBe("none");
    storage.kept.delete(`${DECAL_STORAGE_KEY}.hatchback.blue`);
    expect(shown((await garageOf(storage)).garage.first).decal).toBe("stripes");
  });

  it("has one vehicle in the scene, and its sound", async () => {
    const { garage, audio, storage } = await garageOf();
    const next = garage.swap(garage.first, tank);
    expect(garage.group.children).toEqual([next.root]);
    expect(audio.vehicle).toHaveBeenCalledTimes(2);
    expect(storage.kept.get(VEHICLE_STORAGE_KEY)).toBe("tank");
  });
});

describe("the vehicles that load late (REQ-073, REQ-090, REQ-093)", () => {
  const chose = (id: string, more: Record<string, string> = {}) =>
    store({ [VEHICLE_STORAGE_KEY]: id, ...more });

  it("begins with the bus of the last visit, loaded before the first picture", async () => {
    const { garage, code } = await garageOf(chose("bus"));
    expect(code.bus).toHaveBeenCalledOnce();
    expect(code.bicycle).not.toHaveBeenCalled();
    expect(garage.first.spec).toBe(bus);
    expect(garage.first.root.layers.mask).toBe(1 << MOVER_LAYER);
  });

  it("begins with the red car when it does not load, and keeps the choice", async () => {
    const storage = chose("bus");
    const { late, code } = lateCode();
    code.bus.mockRejectedValueOnce(new Error("offline"));
    const garage = await createGarage({
      ...{
        storage: () => storage,
        late,
        compile: vi.fn(),
        audio: { vehicle: vi.fn(), ride: vi.fn() },
      },
      // eslint-disable-next-line require-yield -- built in one step
      *build(id) {
        return asVehicle(fakeVehicle(vehicleSpec(id)));
      },
    });
    expect(garage.first.spec).toBe(redHatchback);
    expect(storage.kept.get(VEHICLE_STORAGE_KEY)).toBe("bus");
  });

  it("begins with the red car when the file never answers (REQ-080)", async () => {
    vi.useFakeTimers();
    try {
      const storage = chose("bus");
      const { late, code } = lateCode();
      code.bus.mockReturnValueOnce(new Promise<never>(() => undefined));
      const made = createGarage({
        ...{ storage: () => storage, late, compile: vi.fn() },
        audio: { vehicle: vi.fn(), ride: vi.fn() },
        // eslint-disable-next-line require-yield -- built in one step
        *build(id) {
          return asVehicle(fakeVehicle(vehicleSpec(id)));
        },
      });
      await vi.advanceTimersByTimeAsync(STORED_WAIT);
      expect((await made).first.spec).toBe(redHatchback);
      expect(storage.kept.get(VEHICLE_STORAGE_KEY)).toBe("bus");
    } finally {
      vi.useRealTimers();
    }
  });

  it("paints each vehicle in the choice of the player, else in its own first colour", async () => {
    const { garage } = await garageOf(chose("bus"));
    expect(shown(garage.first).paint).toBe(colour("yellow"));
    expect([bus, bicycle, tank].map((spec) => garage.carPaint.of(spec)?.id)).toEqual([
      "yellow",
      "turquoise",
      "red",
    ]);
    garage.colour(garage.first, "blue");
    expect(shown(garage.first).paint).toBe(colour("blue"));
    expect(garage.carPaint.of(bicycle)?.id).toBe("blue");
  });

  it("compiles the shaders of one that comes later, before it can be taken", async () => {
    const { garage, compile } = await garageOf();
    new Scene().add(garage.group);
    let compiled: () => void = () => undefined;
    compile.mockReturnValueOnce(new Promise((done) => (compiled = done)));
    const there = garage.load(bus);
    await vi.waitFor(() => {
      expect(compile).toHaveBeenCalledOnce();
    });
    expect(garage.ready(bus)).toBe(false);
    compiled();
    expect(await there).toBe(true);
    expect(garage.ready(bus)).toBe(true);
    expect(garage.models.take("bus").root).toBe(compile.mock.calls[0]?.[0]);
  });

  it("lets the bus play its sounds through the sound of now", async () => {
    const { garage, code, audio } = await garageOf();
    await garage.load(bus);
    const build = (await code.bus.mock.results[0]?.value) as Awaited<ReturnType<LateCode["bus"]>>;
    expect(build).toHaveBeenCalledOnce();
    vi.mocked(build).mock.calls[0]?.[0]("airBrake");
    expect(audio.ride).toHaveBeenCalledExactlyOnceWith("airBrake");
  });

  it("loads ahead what nobody has chosen yet", async () => {
    let come: () => void = () => undefined;
    const { garage, code } = await garageOf(store(), new Promise<void>((done) => (come = done)));
    const ready = () => [redHatchback, buggy, tank, bus, bicycle].map((spec) => garage.ready(spec));
    expect(ready()).toEqual([true, false, false, false, false]);
    // The code of these two is on its way since the start (REQ-073).
    expect(Object.values(code).map(({ mock }) => mock.calls.length)).toEqual([1, 1, 0, 0]);
    come();
    await garage.ahead();
    expect(Object.values(code).map(({ mock }) => mock.calls.length)).toEqual([1, 1, 1, 1]);
    expect(ready()).toEqual([true, true, true, true, true]);
  });
});

type Step = ReturnType<typeof stepCarSession>;

describe("REQ-098 a car of the street in the garage", () => {
  function street(type: TakenType) {
    const dispose = vi.fn();
    const model = Object.assign(asVehicle(fakeVehicle(takenSpec(type))), { dispose });
    return { model, spies: { dispose, paint: vi.spyOn(model, "paint") } };
  }

  it("comes in with its own paint and sound, no choice changes, and it is freed at the end", async () => {
    const { garage, change, play, storage, audio, order } = await changeOf();
    const before = new Map(storage.kept);
    const [van, police] = [street(3), street("police")];
    change.take(van.model, 40);
    expect(play.vehicle).toBe(van.model);
    expect(play.session.damage.health).toBe(40);
    expect(order).toEqual(["cancel", "reset", "apply", "place", "now hatchback"]);
    expect(garage.group.children).toEqual([van.model.root]);
    expect(van.model.root.layers.mask).toBe(1 << MOVER_LAYER);
    expect(van.spies.paint).not.toHaveBeenCalled();
    const engine: unknown = expect.objectContaining({ timbre: takenSpec(3).sound });
    expect(audio.vehicle).toHaveBeenLastCalledWith(expect.objectContaining({ engine }));
    change.take(police.model, 100);
    expect(van.spies.dispose).toHaveBeenCalledOnce();
    expect(change("hatchback")).toBeUndefined();
    expect(police.spies.dispose).toHaveBeenCalledOnce();
    expect(play.vehicle.spec).toBe(redHatchback);
    before.set(VEHICLE_STORAGE_KEY, "hatchback");
    expect(storage.kept).toEqual(before);
  });

  it("shows no decal, and does not change that of the red car", async () => {
    const { garage, storage } = await garageOf();
    const { model: van } = street(3);
    garage.take(garage.first, van);
    garage.decal(van, "hearts");
    garage.colour(van, "blue");
    expect(shown(van)).toEqual({ paint: colour("blue"), decal: "none" });
    expect(garage.finish(van)).toBe(false);
    expect([...storage.kept.keys()]).toEqual([PAINT_STORAGE_KEY]);
  });
});

const breakables = { grid: createCarCollisionGrid([]), gives: () => false };

async function changeOf(
  start: Partial<Play> = {},
  more: Partial<ChangeOptions> = {},
  world?: Parameters<typeof flatGame>[0],
  rules = FREE_ROAM,
  soon?: Promise<unknown>,
  field: FlatField = {},
) {
  const { garage, ...late } = await garageOf(store(), soon);
  const game = { ...flatGame(world, { vehicle: garage.first, ...start }), rules };
  const { play } = game;
  const order: string[] = [];
  const applied: Step[] = [];
  const show = vi.fn();
  const grid = () => (more.breakables ?? breakables).grid;
  const change = createVehicleChange(game, {
    ...{ garage, police: { busy: false, impounded: false, patrol: undefined } },
    breakables,
    parking: loadedParking({ grid, show, ...field }),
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
    changed: () => order.push(`now ${play.vehicle.spec.id}`),
    ...more,
  });
  return { ...game, ...late, garage, change, order, applied, show };
}

describe("the vehicle that the menu marks and that gets its decal", () => {
  it("is that of the player, but no car of the street and no borrowed bicycle (REQ-098, REQ-101)", () => {
    const own = asVehicle(fakeVehicle(bicycle));
    const parked = newCarSession({ x: 0, z: 0, heading: 0 });
    expect(ofMenu({ vehicle: own })).toBe(own);
    expect(ofMenu({ vehicle: own, parked })).toBeUndefined();
    expect(ofMenu({ vehicle: asVehicle(fakeVehicle(takenSpec(0))) })).toBeUndefined();
  });
});

describe("REQ-103 two vehicles of one kind", () => {
  it.each([
    [RED_CAR, redHatchback],
    [BUGGY, buggy],
    [BUS, bus],
  ])(
    "the menu marks only the own one, and gives it when the player has %s from the traffic",
    async (type, own) => {
      const { change, play, garage, storage } = await changeOf();
      await change(own.id);
      const dispose = vi.fn();
      const taken = Object.assign(asVehicle(fakeVehicle(takenSpec(type))), { dispose });
      change.take(taken, 50);
      storage.kept.clear();
      // No mark in the menu, no decal, and no blue stripes of the red car.
      expect(ofMenu(play)).toBeUndefined();
      garage.decal(play.vehicle, "hearts");
      garage.colour(play.vehicle, "blue");
      expect(shown(taken)).toEqual({ paint: colour("blue"), decal: "none" });
      expect(garage.finish(play.vehicle)).toBe(false);
      expect([...storage.kept.keys()]).toEqual([PAINT_STORAGE_KEY]);
      // The same kind in the menu is another vehicle: whole, with the choices of the player.
      expect(await change(own.id)).toBeUndefined();
      expect(play.vehicle.spec).toBe(own);
      expect(ofMenu(play)).toBe(play.vehicle);
      expect(play.session.damage.health).toBe(100);
      expect(dispose).toHaveBeenCalledOnce();
      expect(garage.group.children).toEqual([play.vehicle.root]);
    },
  );
});

describe("REQ-058 another vehicle in place of the old one", () => {
  it("stands where the old one stood, whole, and the camera begins anew", async () => {
    const chase = {} as Play["chase"];
    const hurt = newCarSession({ x: 7, z: 8, heading: 1 });
    const session = { ...hurt, damage: { ...hurt.damage, health: 40 } };
    const { play, garage, change, order, placeWalker } = await changeOf({ session, chase });
    expect(change("buggy")).toBeUndefined();
    expect(play.vehicle.spec).toBe(buggy);
    expect(garage.group.children).toEqual([play.vehicle.root]);
    expect(play.car).toMatchObject({ x: 7, z: 8, heading: 1 });
    expect(play.session.damage.health).toBe(100);
    expect(play.chase).toBeUndefined();
    // The dressed model gets its place only after the new session.
    expect(order).toEqual(["cancel", "reset", "apply", "place", "now buggy"]);
    expect(placeWalker).not.toHaveBeenCalled();
  });

  it("does nothing for the vehicle that is there: a called car drives on", async () => {
    const { change, order, play } = await changeOf();
    const before = play.vehicle;
    expect(change("hatchback")).toBeUndefined();
    expect(order).toEqual([]);
    expect(play.vehicle).toBe(before);
  });

  it("is refused while the police hold the player", async () => {
    const { change, play, order } = await changeOf(
      {},
      { police: { busy: true, impounded: false, patrol: undefined } },
    );
    expect(change("buggy")).toBe("police");
    expect(play.vehicle.spec).toBe(redHatchback);
    expect(order).toEqual(["cancel"]);
  });

  it("is refused while the old one is impounded (REQ-100)", async () => {
    const { change, play } = await changeOf(
      {},
      { police: { busy: false, impounded: true, patrol: undefined } },
    );
    expect(change("buggy")).toBe("impounded");
    expect(play.vehicle.spec).toBe(redHatchback);
  });

  it.each([
    [true, 40],
    [false, 100],
  ])(
    "is no repair during a chase: with the blue lights %s the health is %d",
    async (flashing, health) => {
      const fresh = newCarSession({ x: 0, z: 0, heading: 0 });
      const session = { ...fresh, damage: { ...fresh.damage, health: 40 } };
      const patrol = { flashing } as ChangeOptions["police"]["patrol"];
      const { change, play } = await changeOf(
        { session },
        { police: { busy: false, impounded: false, patrol } },
      );
      void change("buggy");
      expect(play.session.damage.health).toBe(health);
    },
  );

  it("is no repair either where the rules know none (REQ-104)", async () => {
    const fresh = newCarSession({ x: 0, z: 0, heading: 0 });
    const session = { ...fresh, damage: { ...fresh.damage, health: 40 } };
    const { change, play } = await changeOf({ session }, {}, {}, { ...FREE_ROAM, repair: false });
    void change("buggy");
    expect(play.session.damage.health).toBe(40);
  });

  it("has the damage of the own vehicle in a chase, not that of a borrowed bicycle (REQ-101)", async () => {
    const fresh = newCarSession({ x: 0, z: 0, heading: 0 });
    const parked = { ...fresh, damage: { ...fresh.damage, health: 15 } };
    const patrol = { flashing: true } as ChangeOptions["police"]["patrol"];
    const { change, play } = await changeOf(
      { parked },
      { police: { busy: false, impounded: false, patrol } },
    );
    expect(play.session.damage.health).toBe(100);
    void change("buggy");
    expect(play.session.damage.health).toBe(15);
  });

  it("hurts no bicycle during a chase, but the next vehicle takes the damage over again (REQ-093)", async () => {
    const fresh = newCarSession({ x: 0, z: 0, heading: 0 });
    const session = { ...fresh, damage: { ...fresh.damage, health: 40 } };
    const patrol = { flashing: true };
    const police = { busy: false, impounded: false, patrol } as ChangeOptions["police"];
    const { change, play } = await changeOf({ session }, { police });
    const health = async (id: VehicleId) => {
      await change(id);
      return play.session.damage.health;
    };
    expect(await health("bicycle")).toBe(100);
    expect(await health("buggy")).toBe(40);
    expect(await health("tank")).toBe(40);
    // The chase ends while the player rides: nothing is owed any more.
    expect(await health("bicycle")).toBe(100);
    patrol.flashing = false;
    expect(await health("buggy")).toBe(100);
    patrol.flashing = true;
    expect(await health("tank")).toBe(100);
  });

  it("is refused where a wreck burns", async () => {
    const burning = { ...newCarSession({ x: 0, z: 0, heading: 0 }), wreck: { seconds: 1 } };
    const wreck = await changeOf({ session: burning as unknown as Play["session"] });
    expect(wreck.change("buggy")).toBe("wreck");
    expect(wreck.play.vehicle.spec).toBe(redHatchback);
  });

  const SIZE = { long: buggy.length / 2, wide: buggy.width / 2 };
  const van = { x: 1, z: 0, heading: 0, speed: 0, halfLength: 2, halfWidth: 1 };
  it.each([
    ["a car", { traffic: () => [van] }],
    ["somebody", { people: () => [{ x: 1, z: 0 }] }],
  ])("stands near by where %s is in the way, and the player stays", async (_, bodies) => {
    const game = await changeOf({}, {}, { bodies });
    const { change, play, bodiesNow, placeWalker, show, order } = game;
    expect(change("buggy")).toBeUndefined();
    expect(play.vehicle.spec).toBe(buggy);
    expect(isClearOf(bodiesNow({ without: ["vehicle"] }), play.car, SIZE)).toBe(true);
    const way = Math.hypot(play.car.x, play.car.z);
    expect(way).toBeGreaterThan(0.5);
    expect(way).toBeLessThan(6);
    expect(order).toEqual(["cancel", "reset", "apply", "place", "now buggy"]);
    expect(placeWalker).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it("keeps clear of a player on foot, but not of the figure of one who sits in it", async () => {
    const { play: other } = flatGame();
    const walker = { ...other.walker, x: 0, z: 0 };
    const more = { canStand: () => false };
    const walks = await changeOf({ walker }, more);
    void walks.change("buggy");
    const own = { x: 0, z: 0, heading: 0, speed: 0, halfLength: 0.35, halfWidth: 0.35 };
    expect(isClearOf([own], walks.play.car, SIZE)).toBe(true);
    const sits = { walker, mode: { ground: "car", flying: false } } as const;
    const traffic = () => [{ ...van, x: 1.7 }];
    const drives = await changeOf(sits, more, { bodies: { traffic } });
    void drives.change("buggy");
    expect(isClearOf([own], drives.play.car, SIZE)).toBe(false);
  });

  it("says where it stands when that is far, and stays there when the whole map is full", async () => {
    const inHouse = (x: number, z: number) => Math.hypot(x, z) < 20;
    const traffic = () => [van];
    const game = await changeOf({}, {}, { bodies: { traffic } }, FREE_ROAM, undefined, { inHouse });
    expect(game.change("buggy")).toBeUndefined();
    expect(Math.hypot(game.play.car.x, game.play.car.z)).toBeGreaterThan(20);
    expect(wordsOf(game.show)).toEqual([["call", say().call.onMap, LONG_NOTE_MS]]);
    const full = { inHouse: () => true };
    const none = await changeOf({}, {}, { bodies: { traffic } }, FREE_ROAM, undefined, full);
    expect(none.change("buggy")).toBeUndefined();
    expect(none.play.vehicle.spec).toBe(buggy);
    expect(none.play.car).toMatchObject({ x: 0, z: 0 });
    expect(none.show).not.toHaveBeenCalled();
  });

  describe("after a search over some pictures (REQ-073)", () => {
    /** A search that goes on until `go` lets the pictures come. */
    async function searching(breaks = false) {
      let go: () => void = () => undefined;
      const wait = new Promise<void>((done) => (go = done));
      const bodies = { traffic: vi.fn(() => [van]) };
      // The search itself throws in the picture after the first one.
      const picture = vi.fn(() => wait);
      if (breaks)
        picture.mockReturnValueOnce(wait.then(() => Promise.reject(new Error("no lanes"))));
      const field = { now: ticking(2), picture };
      const game = await changeOf({}, {}, { bodies }, FREE_ROAM, undefined, field);
      return { ...game, ...bodies, go: () => go() };
    }
    const at = (game: Awaited<ReturnType<typeof searching>>, x: number, speed = 0) => {
      game.play.session = { ...game.play.session, car: { ...game.play.car, x, speed } };
    };

    it("the old one stays until the place is found", async () => {
      const game = await searching();
      const answer = game.change("buggy");
      expect(answer).toBeInstanceOf(Promise);
      expect(game.play.vehicle.spec).toBe(redHatchback);
      game.go();
      expect(await answer).toBeUndefined();
      expect(game.play.vehicle.spec).toBe(buggy);
      expect(isClearOf([van], game.play.car, SIZE)).toBe(true);
    });

    it("ends a call that began meanwhile, as that looks for a place for the old one", async () => {
      const game = await searching();
      const answer = game.change("buggy");
      expect(game.order).toEqual(["cancel"]);
      game.go();
      await answer;
      expect(game.order.slice(0, 3)).toEqual(["cancel", "cancel", "reset"]);
      const { change, order } = await changeOf(); // The bus loads first.
      await change("bus");
      expect(order.slice(0, 3)).toEqual(["cancel", "cancel", "reset"]);
    });

    it("only the last wish counts, also for the vehicle of now", async () => {
      for (const later of ["tank", "buggy", "hatchback"] as const) {
        const game = await searching();
        const [first, last] = [game.change("buggy"), game.change(later)];
        game.go();
        expect([await first, await last]).toEqual([undefined, undefined]);
        expect(game.play.vehicle.spec.id).toBe(later);
        expect(game.order.filter((step) => step === "reset")).toHaveLength(
          later === "hatchback" ? 0 : 1,
        );
      }
    });

    it("it looks again where the old one stands then", async () => {
      const game = await searching();
      const answer = game.change("buggy");
      at(game, 200);
      game.go();
      expect(await answer).toBeUndefined();
      expect(game.play.car).toMatchObject({ x: 200, z: 0 });
      const drives = await searching();
      const none = drives.change("buggy");
      at(drives, 200, 9);
      drives.go();
      expect(await none).toBe("moving");
      expect(drives.play.vehicle.spec).toBe(redHatchback);
    });

    describe("that throws (REQ-080)", () => {
      const caught = [{ part: "free place", message: "no lanes", count: 1 }];
      const breaks = ({ traffic }: Awaited<ReturnType<typeof searching>>) =>
        traffic.mockImplementationOnce(() => {
          throw new Error("no lanes");
        });

      it("in a later picture: the menu hears it, the old one stays, and the next choice searches", async () => {
        const game = await searching(true);
        const answer = game.change("buggy");
        expect(answer).toBeInstanceOf(Promise);
        expect(game.guard.caught).toEqual([]);
        game.go();
        expect(await answer).toBe("notLoaded");
        expect(game.guard.caught).toEqual(caught);
        expect(game.play.vehicle.spec).toBe(redHatchback);
        expect(game.order).not.toContain("reset");
        expect(await game.change("buggy")).toBeUndefined();
        expect(game.play.vehicle.spec).toBe(buggy);
      });

      it("in the first picture: the same, at once", async () => {
        const game = await searching();
        game.traffic.mockReturnValueOnce([van]);
        breaks(game);
        expect(game.change("buggy")).toBe("notLoaded");
        expect(game.guard.caught).toEqual(caught);
        expect(game.play.vehicle.spec).toBe(redHatchback);
      });

      it("says nothing about a wish that is an old one by then", async () => {
        const game = await searching(true);
        const first = game.change("buggy");
        game.traffic.mockReturnValue([]);
        expect(game.change("tank")).toBeUndefined();
        game.go();
        expect(await first).toBeUndefined();
        expect(game.guard.caught).toEqual(caught);
        expect(game.play.vehicle.spec).toBe(tank);
      });
    });

    it("it stays in place when there is room by then", async () => {
      const game = await searching();
      const answer = game.change("buggy");
      game.traffic.mockReturnValue([]);
      game.go();
      expect(await answer).toBeUndefined();
      expect(game.play.car).toMatchObject({ x: 0, z: 0 });
    });
  });

  describe("before the search has loaded (REQ-073)", () => {
    async function early() {
      const { parking, come } = comingParking();
      const traffic = vi.fn(() => [van]);
      return { ...(await changeOf({}, { parking }, { bodies: { traffic } })), traffic, come };
    }

    it("the old one stays until then, and the new one finds its place", async () => {
      const game = await early();
      const answer = game.change("buggy");
      expect(answer).toBeInstanceOf(Promise);
      expect(game.play.vehicle.spec).toBe(redHatchback);
      await game.come();
      expect(await answer).toBeUndefined();
      expect(game.play.vehicle.spec).toBe(buggy);
      expect(isClearOf([van], game.play.car, SIZE)).toBe(true);
      expect(game.order.slice(0, 3)).toEqual(["cancel", "cancel", "reset"]);
    });

    it("the old one stays where it is when it does not load", async () => {
      const game = await early();
      const answer = game.change("buggy");
      await game.come(false);
      expect(await answer).toBe("notLoaded");
      expect(game.play.vehicle.spec).toBe(redHatchback);
      expect(game.play.car).toMatchObject({ x: 0, z: 0 });
      expect(game.order).not.toContain("reset");
    });

    it("only the last wish counts", async () => {
      const game = await early();
      const [first, last] = [game.change("buggy"), game.change("tank")];
      await game.come();
      expect([await first, await last]).toEqual([undefined, undefined]);
      expect(game.play.vehicle.spec).toBe(tank);
      expect(game.order.filter((step) => step === "reset")).toHaveLength(1);
    });

    it("a change with room for it does not wait", async () => {
      const game = await early();
      game.traffic.mockReturnValue([]);
      expect(game.change("buggy")).toBeUndefined();
      expect(game.play.vehicle.spec).toBe(buggy);
    });
  });

  it("asks what gives way only for the tank, which breaks it with its weight", async () => {
    const fence = [
      [0.4, -2],
      [0.6, -2],
      [0.6, 2],
      [0.4, 2],
    ] as const;
    const gives = vi.fn(() => true);
    const breakables = { grid: createCarCollisionGrid([fence]), gives };
    const small = await changeOf({}, { breakables });
    expect(small.change("buggy")).toBeUndefined();
    expect(Math.hypot(small.play.car.x, small.play.car.z)).toBeGreaterThan(0.5);
    expect(gives).not.toHaveBeenCalled();
    const big = await changeOf({}, { breakables });
    expect(big.change("tank")).toBeUndefined();
    expect(big.play.car).toMatchObject({ x: 0, z: 0 });
    expect(gives).toHaveBeenCalled();
  });

  it("presses a parked car flat at once under the tank", async () => {
    const grid = withParkedCars(createCarCollisionGrid([]), [[1.2, -2, 0]]);
    const { change, applied } = await changeOf({}, { breakables: { grid, gives: () => false } });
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

  it("moves a player on foot aside for a bigger one", async () => {
    const { change, placeWalker, play } = await changeOf(near());
    expect(change("tank")).toBeUndefined();
    expect(placeWalker).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ x: expect.any(Number) as number }),
      2,
    );
    expect(Math.abs(play.walker.x)).toBeGreaterThan(tank.width / 2);
  });

  it("moves nobody who sits in it, or who hangs under the parachute", async () => {
    const driving = await changeOf({ ...near(), mode: { ground: "car", flying: false } });
    expect(driving.change("tank")).toBeUndefined();
    expect(driving.placeWalker).not.toHaveBeenCalled();
    const chute = {} as Play["chute"];
    const hanging = await changeOf({ ...near(), chute });
    expect(hanging.change("tank")).toBeUndefined();
    expect(hanging.placeWalker).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<Play>, Partial<ChangeOptions>]>([
    ["from the pogo stick", { pogo: {} as Play["pogo"] }, {}],
    ["where every side is blocked", {}, { canStand: () => false }],
  ])("stands elsewhere when it would move the player %s", async (_, start, more) => {
    const { change, play, placeWalker } = await changeOf({ ...near(), ...start }, more);
    expect(change("tank")).toBeUndefined();
    expect(play.vehicle.spec).toBe(tank);
    expect(placeWalker).not.toHaveBeenCalled();
    const { long, wide } = { long: tank.length / 2, wide: tank.width / 2 };
    const own = { ...van, x: 1.3, halfLength: 0.35, halfWidth: 0.35 };
    expect(isClearOf([own], play.car, { long, wide })).toBe(true);
  });

  it("stands elsewhere when it would move the player from a picnic", async () => {
    const site = { x: 1.3, z: 20, yaw: 0 };
    const picnic = { phase: "sitting", tick: 0, pourOnPack: 0, site } as unknown as Play["picnic"];
    const sits = await changeOf({ ...near(), picnic });
    const walks = await changeOf(near());
    for (const { change } of [sits, walks]) expect(change("tank")).toBeUndefined();
    expect(sits.placeWalker).not.toHaveBeenCalled();
    expect(sits.play.car.x === 0 && sits.play.car.z === 0).toBe(false);
    expect(walks.play.car).toMatchObject({ x: 0, z: 0 });
  });
});

describe("a change to a vehicle that has not loaded yet (REQ-073)", () => {
  /** The code comes when `come` is called. */
  async function waiting(...more: Parameters<typeof changeOf>) {
    const game = await changeOf(...more);
    let come: () => void = () => undefined;
    const ready = new Promise<void>((done) => (come = done));
    const { bus: load } = game.code;
    const build = load.getMockImplementation() as LateCode["bus"];
    load.mockImplementation(async () => {
      await ready;
      return build();
    });
    return { ...game, come: () => come() };
  }

  it("keeps the old vehicle until the new one is there", async () => {
    const { change, come, play, order } = await waiting();
    const answer = change("bus");
    expect(answer).toBeInstanceOf(Promise);
    expect(play.vehicle.spec).toBe(redHatchback);
    expect(order).toEqual(["cancel"]);
    come();
    expect(await answer).toBeUndefined();
    expect(play.vehicle.spec).toBe(bus);
    // The second time it is there at once.
    expect(change("hatchback")).toBeUndefined();
    expect(change("bus")).toBeUndefined();
    expect(play.vehicle.spec).toBe(bus);
  });

  it.each([buggy, tank])(
    "keeps the old one in the first seconds until the $id is there",
    async (spec) => {
      let come: () => void = () => undefined;
      const soon = new Promise<void>((done) => (come = done));
      const { change, play, placeWalker } = await changeOf({}, {}, {}, FREE_ROAM, soon);
      const answer = change(spec.id);
      expect(answer).toBeInstanceOf(Promise);
      expect(play.vehicle.spec).toBe(redHatchback);
      expect(placeWalker).not.toHaveBeenCalled();
      come();
      expect(await answer).toBeUndefined();
      expect(play.vehicle.spec).toBe(spec);
      // From now on a choice counts at once.
      expect(change("hatchback")).toBeUndefined();
      expect(change(spec.id)).toBeUndefined();
      expect(play.vehicle.spec).toBe(spec);
    },
  );

  it("says at once why it cannot change, and loads nothing", async () => {
    const { change, code } = await waiting(
      {},
      { police: { busy: true, impounded: false, patrol: undefined } },
    );
    expect(change("bus")).toBe("police");
    expect(code.bus).not.toHaveBeenCalled();
  });

  it("looks again when the vehicle has come: the player may have driven off", async () => {
    const { change, come, play } = await waiting();
    const answer = change("bus");
    play.session = { ...play.session, car: { ...play.car, speed: 5 } };
    come();
    expect(await answer).toBe("moving");
    expect(play.vehicle.spec).toBe(redHatchback);
  });

  it.each(["hatchback", "buggy"])("gives way to a later choice: the %s", async (later) => {
    const { change, come, play } = await waiting();
    const answer = change("bus");
    expect(change(later)).toBeUndefined();
    come();
    expect(await answer).toBeUndefined();
    expect(play.vehicle.spec.id).toBe(later);
  });

  it("says that it did not load", async () => {
    const { change, code, missing, play } = await changeOf();
    code.bus.mockRejectedValueOnce(new Error("offline"));
    expect(await change("bus")).toBe("notLoaded");
    expect(missing).toHaveBeenCalledOnce();
    expect(play.vehicle.spec).toBe(redHatchback);
    expect(await change("bus")).toBeUndefined();
    expect(play.vehicle.spec).toBe(bus);
  });

  it("puts the red car in the place of a bus that has an error (REQ-080)", async () => {
    const { change, parts, play, garage, storage, order } = await changeOf();
    await change("bus");
    order.length = 0;
    parts.breakNext("school bus");
    play.vehicle.repair();
    expect(play.vehicle.spec).toBe(redHatchback);
    expect(garage.group.children).toEqual([play.vehicle.root]);
    expect(order).toEqual(["reset", "apply", "place", "now hatchback"]);
    expect(storage.kept.get(VEHICLE_STORAGE_KEY)).toBe("bus");
    expect(await change("bus")).toBe("notLoaded");
  });

  it("leaves a bus of the traffic when an error is in that of the menu (REQ-103)", async () => {
    const { change, parts, play, garage } = await changeOf();
    await change("bus");
    const taken = asVehicle(fakeVehicle(takenSpec(BUS)));
    change.take(taken, 100);
    parts.breakNext("school bus");
    garage.models.take("bus").repair();
    expect(play.vehicle).toBe(taken);
  });

  it("leaves the vehicle of the player when an error is in another one", async () => {
    const { change, parts, play, garage } = await changeOf();
    await change("bus");
    void change("buggy");
    parts.breakNext("school bus");
    garage.models.take("bus").repair();
    expect(play.vehicle.spec).toBe(buggy);
  });
});
