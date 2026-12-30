// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: F takes a standing car of the street: from the traffic, from a parking place or from the
// police. The vehicle of the player stays behind.
import { Group, InstancedMesh, Mesh, type MeshStandardMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import { carAudioOptions } from "../../../src/audio/bridge";
import { pressSiren } from "../../../src/car/ownSiren";
import { newCarSession, WRECK_SECONDS } from "../../../src/car/session";
import { keepDamage } from "../../../src/car/swap";
import type { TakenCar } from "../../../src/car/taken";
import { takenSpec } from "../../../src/car/taken";
import { createTakenMenu } from "../../../src/car/takenMenu";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { plateOf } from "../../../src/cars/carFleet";
import { BUGGY, BUS, RED_CAR } from "../../../src/cars/carShapes";
import type { Box } from "../../../src/cars/collision";
import {
  createLeftCars,
  createTakeCar,
  type TakeGame,
  type TakeOptions,
} from "../../../src/game/takeCar";
import { createDoorIndex } from "../../../src/inside/doors";
import { createPorch, FADE, type PorchPhase } from "../../../src/inside/porch";
import { FREE_ROAM } from "../../../src/modes/rules";
import type { NpcSimulation, TakeableCar } from "../../../src/npc/simulation";
import type { Player } from "../../../src/players/player";
import { POUND } from "../../../src/police/quiz";
import { ONE } from "../npc/alone";
import { asVehicle, fakeVehicle, flatGame, GROUND, heightAt } from "./flatGame";
import { lawOf } from "./players";

const boxAt = (x: number, z = 0): Box => ({ x, z, heading: 0, halfLength: 2, halfWidth: 1 });
/** Somebody or something in the air at the edge of the map (REQ-102). */
const THROWN = { height: 9, x: 0, y: 9, z: 0, heading: 0, step: vi.fn(), pose: vi.fn() };
/** The number on the plate of a drawn car. */
function plateOn({ root }: VehicleModel): number | undefined {
  const mesh = root.getObjectByName("NPC wreck") as InstancedMesh | undefined;
  return mesh?.geometry.getAttribute("instancePlate").getX(0);
}
/** The player stands at x = 20 (flatGame), 1 m beside this car; their own is far away at x = 0. */
const NEXT = 22;
const SPAWN = { x: 60, z: 60, heading: 0 };

function setup(more: Partial<TakeOptions> = {}) {
  const vehicle = () => asVehicle(Object.assign(fakeVehicle(), { seat: vi.fn() }));
  const own = vehicle();
  const base = flatGame({}, { vehicle: own });
  const { play } = base;
  const street = {
    traffic: [] as TakeableCar[],
    parked: [] as Box[],
    police: [] as { slot: number; box: Box & { speed: number; height: number } }[],
    officers: [] as { x: number; z: number }[],
    out: false,
    seen: false,
    house: (() => false) as (x: number, z: number) => boolean,
    solid: new Set<Box>(),
    parkedHealth: 80,
    /** The parked car that slides or that a tank has pressed. */
    broken: undefined as number | undefined,
  };
  const simulation = {
    takeable: (x: number, z: number, reach: number) =>
      street.traffic.filter(({ box }) => Math.hypot(box.x - x, box.z - z) < reach),
    ...{ rob: vi.fn(() => true), letGo: vi.fn() },
    takeCar: vi.fn((id: number) => {
      street.traffic = street.traffic.filter((car) => car.id !== id);
    }),
    aftermath: { isOut: () => street.out },
  };
  const npcs = { now: { simulation: simulation as unknown as NpcSimulation } };
  const police = lawOf({
    ...{ holds: false, tookVehicle: false },
    empty: () => street.police,
    takeAway: vi.fn((slot: number) => {
      street.police = street.police.filter((car) => car.slot !== slot);
    }),
    officers: () => street.officers,
    alarm: vi.fn(),
  });
  const calls = {
    cancelCall: vi.fn(),
    placeCar: vi.fn(),
    hideParked: vi.fn(),
    showShoved: vi.fn(),
  };
  const door = { phase: "outside" as PorchPhase, dark: 0 };
  const game = {
    ...base,
    npcs: npcs as TakeGame["npcs"],
    sight: { canSee: () => street.seen },
    world: {
      heightAt,
      collider: { insideFootprint: (x: number, z: number) => street.house(x, z) },
    },
  };
  const group = new Group();
  group.add(own.root);
  const take = createTakeCar(game, {
    ...{ on: true, group, carSpawn: SPAWN, otherShapes: () => 0, porch: () => door },
    ...{ players: [{ play } as Player], left: createLeftCars() },
    ...{ who: base, police, cancelCall: calls.cancelCall, placeCar: calls.placeCar },
    makeOfMenu: () => undefined,
    breakables: {
      standVehicle(box) {
        street.solid.add(box);
        return () => street.solid.delete(box);
      },
      parkedCars: () => street.parked,
      parkedWhole: (id) => id !== street.broken,
      takeParked: vi.fn(() => (street.parked = [])),
      shoved: () => [],
      parkedHealth: () => street.parkedHealth,
    },
    streetLife: calls,
    getIn: () => (play.mode = { ground: "car", flying: false }),
    ...more,
  });
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) take.step(1);
  };
  /** The player gets out and stands somewhere. */
  const stand = (x: number, z = 0) => {
    play.mode = { ground: "walk", flying: false };
    play.walker = { ...play.walker, x, z };
  };
  const queue = (x = NEXT) =>
    street.traffic.push({ id: 7, variant: 2, paint: 0x123456, box: boxAt(x), health: 60 });
  const all = { ...game, ...calls, game, take, run, stand, queue, street, simulation, npcs };
  return { ...all, police, door, group, own, vehicle };
}

describe("REQ-098 a car of the traffic", () => {
  it("REQ-104 is a matter between its taker and the police, and of nobody else", () => {
    const { police, play } = setup();
    expect(police.of).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ play }));
  });

  it("is the player's once the driver is out, with its place, paint and damage", () => {
    const all = setup();
    const { take, run, play, street, simulation, own, queue, police } = all;
    queue();
    run(0.1);
    expect([take.offers, take.state.offers, take.hint(false)]).toEqual([
      true,
      "traffic",
      "Press F to take this car",
    ]);
    expect(take.hint(true)).toBe("Tap Take car to take this car");
    expect(take.text).toEqual({ name: "touch.takeCar.name", label: "touch.takeCar.label" });
    expect(take.press()).toBe(true);
    // A second press does nothing new.
    expect(take.press()).toBe(true);
    expect(simulation.rob).toHaveBeenCalledExactlyOnceWith(7, boxAt(NEXT), ONE);
    run(2);
    expect([play.vehicle, take.state.waits, take.offers]).toEqual([own, 7, true]);
    street.out = true;
    run(0.5);
    expect(play.vehicle).toBe(own);
    run(0.3);
    expect(simulation.takeCar).toHaveBeenCalledExactlyOnceWith(7);
    expect(play.mode.ground).toBe("car");
    expect(play.car).toMatchObject({ x: NEXT, z: 0, heading: 0, speed: 0 });
    expect(play.session.damage.health).toBe(60);
    // An estate; its paint is tested in taken.test.ts.
    expect(play.vehicle.spec.taken).toBe(2);
    expect(plateOn(play.vehicle)).toBeCloseTo(plateOf(7), 6);
    expect(take.state.left).toEqual([
      { x: 0, z: 0, heading: 0, vehicle: "hatchback", health: 100 },
    ]);
    expect(street.solid.size).toBe(1);
    // Nobody of the police was there.
    expect(police.alarm).not.toHaveBeenCalled();
  });

  it.each([
    ["the player walks away", (all: ReturnType<typeof setup>) => all.stand(10)],
    ["the police hold the player", (all) => (all.police.holds = true)],
    ["the player goes through a door", (all) => (all.door.phase = "entering")],
    [
      "the edge of the map throws the player back",
      (all) => (all.play.toss = { vehicle: undefined, figure: THROWN }),
    ],
    [
      "the edge of the map throws the player's own vehicle back",
      (all) => (all.play.toss = { vehicle: THROWN, figure: undefined }),
    ],
    ["the car is thrown away", (all) => (all.street.traffic = [])],
    ["the driver does not get out", (all) => all.run(5)],
  ] satisfies [string, (all: ReturnType<typeof setup>) => unknown][])(
    "stays with its driver when %s",
    (_name, happens) => {
      const all = setup();
      all.queue();
      all.take.press();
      all.run(0.5);
      happens(all);
      all.run(0.1);
      all.street.out = true;
      all.run(2);
      expect(all.simulation.letGo).toHaveBeenCalledExactlyOnceWith(7, ONE);
      expect([all.play.vehicle, all.take.state.waits]).toEqual([all.own, undefined]);
    },
  );

  it("stays with its driver after an error, and F works again (REQ-080)", () => {
    const { take, queue, run, simulation, play, own, parts, street } = setup();
    queue();
    take.press();
    parts.breakNext("taking cars");
    run(0.1);
    expect(simulation.letGo).toHaveBeenCalledExactlyOnceWith(7, ONE);
    expect([take.state.waits, play.vehicle]).toEqual([undefined, own]);
    take.press();
    street.out = true;
    run(1);
    expect(play.car.x).toBe(NEXT);
  });

  it("is not waited for while its driver gets out for another player (REQ-104)", () => {
    const { take, run, queue, street, simulation, play, own } = setup();
    queue();
    simulation.rob.mockReturnValueOnce(false);
    // The key has done its work: nothing else happens with it.
    expect(take.press()).toBe(true);
    expect(take.waits).toBe(false);
    street.out = true;
    run(1);
    expect(play.vehicle).toBe(own);
    expect(simulation.letGo).not.toHaveBeenCalled();
  });

  it("is forgotten when the people start anew", () => {
    const { take, run, queue, npcs, simulation, play, own } = setup();
    queue();
    take.press();
    npcs.now = { simulation: { ...simulation } as unknown as NpcSimulation };
    run(1);
    expect(simulation.letGo).not.toHaveBeenCalled();
    expect([take.state.waits, play.vehicle]).toEqual([undefined, own]);
  });
});

describe("REQ-103 a red car, a buggy or a bus of the traffic", () => {
  /** The player has one of the menu, and one of the same kind stands beside them. */
  function same(type: number, more: Partial<TakeOptions> = {}) {
    const made: { car: TakenCar; model: VehicleModel; dispose: () => void }[] = [];
    const makeOfMenu = (car: TakenCar) => {
      const dispose = vi.fn();
      const vehicle = Object.assign(fakeVehicle(takenSpec(type)), { seat: vi.fn(), dispose });
      made.push({ car, model: asVehicle(vehicle), dispose });
      return made.at(-1)?.model;
    };
    const all = setup({ makeOfMenu, ...more });
    all.street.out = true;
    all.street.traffic.push({
      ...{ id: 7, variant: type, paint: 0xf2c014, box: boxAt(NEXT), health: 60 },
    });
    return { ...all, made };
  }

  it.each([RED_CAR, BUGGY, BUS])(
    "is the one that the menu's maker gives for the type %s",
    (type) => {
      const { take, run, play, made, own, group, street } = same(type);
      run(0.1);
      expect(take.hint(false)).toBe("Press F to take this car");
      take.press();
      run(1);
      expect(made.map(({ car }) => car)).toEqual([
        { type, colour: 0xf2c014, plate: 7, health: 60 },
      ]);
      expect(play.vehicle).toBe(made[0]?.model);
      expect(play.vehicle.spec).toBe(takenSpec(type));
      expect(play.car).toMatchObject({ x: NEXT, z: 0, heading: 0, speed: 0 });
      expect(play.session.damage.health).toBe(60);
      // Both are in the street, and the own one is solid.
      expect(group.children).toEqual([own.root, play.vehicle.root]);
      expect(take.left.map(({ vehicle }) => vehicle)).toEqual([own]);
      expect(street.solid.size).toBe(1);
    },
  );

  it("can be changed for the own one of the same kind and back, with the damage of each", () => {
    const { take, run, play, made, own, stand } = same(RED_CAR);
    play.session = keepDamage(play.session, { ...play.session.damage, health: 90 });
    take.press();
    run(1);
    // F at the own one, which stands at x = 0.
    stand(1.8);
    run(0.1);
    expect(take.press()).toBe(true);
    expect([play.vehicle, play.session.damage.health]).toEqual([own, 90]);
    stand(NEXT - 2);
    run(0.1);
    expect(take.press()).toBe(true);
    expect([play.vehicle, play.session.damage.health]).toEqual([made[0]?.model, 60]);
    expect(made[0]?.dispose).not.toHaveBeenCalled();
  });

  it("is freed once when it is one too many, and the others of its kind are not", () => {
    const { take, run, play, made, own, stand, group, street } = same(BUS);
    /** The next one from the traffic stands so far away. */
    const next = (x: number) => {
      take.press();
      run(1);
      street.traffic.push({ id: x, variant: BUS, paint: 0, box: boxAt(x), health: 100 });
      stand(x - 2);
      run(0.1);
    };
    next(400);
    next(800);
    next(1200);
    // The own bus is the oldest: it goes out of the street, but the menu still has it.
    expect(group.children).not.toContain(own.root);
    expect(made.map(({ dispose }) => vi.mocked(dispose).mock.calls.length)).toEqual([0, 0, 0]);
    next(1600);
    next(2000);
    expect(made.map(({ dispose }) => vi.mocked(dispose).mock.calls.length)).toEqual([
      1, 1, 0, 0, 0,
    ]);
    expect(group.children).toEqual(made.slice(2).map(({ model }) => model.root));
    expect(play.vehicle).toBe(made[4]?.model);
  });
});

describe("REQ-080, REQ-103 an error in a school bus of the traffic", () => {
  const BROKEN = "taken school bus";
  /** With the real models, as in the game: the bus has a guard of its own. */
  async function depot(more: Partial<TakeOptions> = {}) {
    const page = { setTimeout: vi.fn() } as unknown as Window;
    const left = more.left ?? createLeftCars();
    const all = setup({ makeOfMenu: (car) => menu.make(car), ...more, left });
    const { parts, street, stand, take, run, play } = all;
    const menu = createTakenMenu({ page, sound: vi.fn(), part: (...of) => parts.part(...of) });
    await menu.load(BUS);
    street.out = true;
    /** The player takes the bus that stands there. */
    const board = (x: number, health = 60) => {
      street.traffic.push({ id: x, variant: BUS, paint: 0, box: boxAt(x), health });
      stand(x - 2);
      take.press();
      run(1);
      return play.vehicle;
    };
    /** The next thing that this bus does goes wrong. */
    const fail = (bus: VehicleModel) => {
      parts.breakNext(BROKEN);
      bus.place(play.car, heightAt, 0);
    };
    /** Which of these stand in the street without a player. */
    const waits = () => take.left.map(({ vehicle }) => vehicle);
    return { ...all, left, menu, board, fail, waits };
  }
  type Depot = Awaited<ReturnType<typeof depot>>;
  /** True once every geometry of it has left the graphics card. */
  function watchFree({ root }: VehicleModel) {
    const waiting = new Set<object>();
    root.traverse((one) => {
      if (!(one instanceof Mesh)) return;
      const { geometry } = one as Mesh;
      waiting.add(geometry);
      geometry.addEventListener("dispose", () => waiting.delete(geometry));
    });
    expect(waiting.size).toBeGreaterThan(5);
    return () => waiting.size === 0;
  }
  /** The very same things in the same order: a deep comparison would take one bus for another. */
  const same = (found: Iterable<unknown>, wanted: readonly unknown[]) => {
    const all = [...found];
    return all.length === wanted.length && all.every((one, i) => one === wanted[i]);
  };
  const isRed = ({ spec }: VehicleModel) => spec === takenSpec(RED_CAR);

  it("puts its driver into a red car at the same place with the same health", async () => {
    const all = await depot();
    const { board, fail, run, play, own, group, waits, street, left, cancelCall, audio } = all;
    const bus = board(NEXT);
    expect(play.vehicle.spec).toBe(takenSpec(BUS));
    const isFree = watchFree(bus);
    play.session = { ...play.session, car: { ...play.car, x: 70, z: 7, heading: 1, speed: 9 } };
    vi.mocked(cancelCall).mockClear();
    fail(bus);
    run(1 / 60);
    expect(isRed(play.vehicle)).toBe(true);
    expect(play.car).toMatchObject({ x: 70, z: 7, heading: 1, speed: 0 });
    expect([play.session.damage.health, play.session.wreck]).toEqual([60, undefined]);
    expect([play.mode.ground, cancelCall.mock.calls.length]).toEqual(["car", 1]);
    expect(audio.vehicle).toHaveBeenLastCalledWith(carAudioOptions(takenSpec(RED_CAR)));
    // Nothing of the bus is left, and the own vehicle stands where it was.
    expect([isFree(), bus.root.parent === null]).toEqual([true, true]);
    expect(same(group.children, [own.root, play.vehicle.root])).toBe(true);
    expect(same(left.made, [play.vehicle])).toBe(true);
    expect(same(waits(), [own])).toBe(true);
    expect(street.solid.size).toBe(1);
    const red = play.vehicle;
    run(0.5);
    expect(play.vehicle === red).toBe(true);
  });

  it("leaves the player on foot, with a red car in its place", async () => {
    const { board, fail, run, play, stand } = await depot();
    const bus = board(NEXT);
    stand(NEXT + 5);
    fail(bus);
    run(1 / 60);
    expect([isRed(play.vehicle), play.car.x, play.mode.ground]).toEqual([true, NEXT, "walk"]);
  });

  it("leaves a burnt one burnt, so that the new car comes as always", async () => {
    const { board, fail, run, play } = await depot();
    const bus = board(NEXT);
    const { damage } = play.session;
    play.session = { ...play.session, damage: { ...damage, health: 0 }, wreck: 3 };
    fail(bus);
    run(1 / 60);
    expect([isRed(play.vehicle), play.session.wreck, play.session.damage.health]).toEqual([
      ...[true, 3, 0],
    ]);
    const [paint] = play.vehicle.wear.looks;
    expect(paint?.material.color.getHex()).not.toBe(paint?.color.getHex());
  });

  it("takes an empty one out of the street with its solid box", async () => {
    const { board, fail, run, play, own, group, waits, street, left } = await depot();
    const [first, second] = [board(NEXT), board(NEXT + 40)];
    expect([same(waits(), [own, first]), street.solid.size]).toEqual([true, 2]);
    const isFree = watchFree(first);
    fail(first);
    run(1 / 60);
    expect([play.vehicle === second, same(waits(), [own])]).toEqual([true, true]);
    expect([...street.solid].map(({ x }) => x)).toEqual([0]);
    expect(same(group.children, [own.root, second.root])).toBe(true);
    expect([isFree(), same(left.made, [second])]).toEqual([true, true]);
  });

  it("does so too when it happens while the player changes to the next one", async () => {
    const { board, run, parts, play, own, take, waits, street, stand } = await depot();
    const first = board(NEXT);
    street.parked = [boxAt(NEXT + 40)];
    stand(NEXT + 38);
    // The driver leaves the seat of the bus.
    parts.breakNext(BROKEN);
    take.press();
    run(1 / 60);
    expect([play.car.x, same(waits(), [own])]).toEqual([NEXT + 40, true]);
    expect([street.solid.size, first.root.parent === null]).toEqual([1, true]);
  });

  /** The player rides a bicycle, and their bus waits. */
  function lend({ board, take, vehicle, run }: Depot) {
    const bus = board(NEXT);
    const bicycle = vehicle();
    take.borrow(bicycle, { x: 40, z: 0, heading: 1 }, vi.fn());
    run(1 / 60);
    return { bus, bicycle };
  }

  it("gives who rides a bicycle a red car where their bus stood", async () => {
    const all = await depot();
    const { fail, run, play, own, take, street, group, left } = all;
    const { bus, bicycle } = lend(all);
    const isFree = watchFree(bus);
    fail(bus);
    run(1 / 60);
    const red = all.waits().at(-1) as VehicleModel;
    expect([isRed(red), play.vehicle === bicycle]).toEqual([true, true]);
    // It is drawn there, and as long as it is it is solid.
    expect(red.root.position.toArray()).toEqual([NEXT, GROUND, 0]);
    // Nobody sits in it: the player is on the bicycle.
    expect(red.root.getObjectByName("driver")?.visible).toBe(false);
    expect(same(group.children, [own.root, bicycle.root, red.root])).toBe(true);
    expect([...street.solid].map(({ x, halfLength }) => [x, halfLength])).toEqual([
      ...[
        [0, own.spec.length / 2],
        [NEXT, red.spec.length / 2],
      ],
    ]);
    expect([isFree(), left.loans.size, play.parked?.damage.health]).toEqual([true, 1, 60]);
    take.giveBack();
    expect([play.vehicle === red, play.car.x, play.session.damage.health]).toEqual([
      ...[true, NEXT, 60],
    ]);
    expect(street.solid.size).toBe(1);
  });

  it("puts nothing into the street for a bus that the police have taken away", async () => {
    const all = await depot();
    all.board(NEXT);
    all.police.tookVehicle = true;
    const bus = all.play.vehicle;
    const bicycle = all.vehicle();
    all.take.borrow(bicycle, { x: 40, z: 0, heading: 1 }, vi.fn());
    all.fail(bus);
    all.run(1 / 60);
    expect(same(all.group.children, [all.own.root, bicycle.root])).toBe(true);
    expect(all.street.solid.size).toBe(1);
    all.take.giveBack();
    expect(isRed(all.play.vehicle)).toBe(true);
  });

  it("goes for one that came another way than with F", async () => {
    const { menu, group, play, fail, run, own } = await depot();
    const bus = menu.make({ type: BUS, colour: 0, health: 100 }) as VehicleModel;
    group.remove(own.root);
    group.add(bus.root);
    play.vehicle = bus;
    fail(bus);
    run(1 / 60);
    expect(isRed(play.vehicle)).toBe(true);
    expect(same(group.children, [play.vehicle.root])).toBe(true);
  });

  it("is one of its bus only: twenty of them leave nothing behind", async () => {
    const { board, fail, run, parts, play, own, group, take, street, left } = await depot();
    for (let i = 1; i <= 20; i++) {
      const bus = board(i * 200);
      expect(bus.spec).toBe(takenSpec(BUS));
      fail(bus);
      run(1 / 60);
      expect(isRed(play.vehicle)).toBe(true);
    }
    expect(parts.caught).toEqual([{ part: BROKEN, message: "broken on purpose", count: 20 }]);
    // Two that were left and the one of now, as always.
    expect([take.left.length, street.solid.size]).toEqual([2, 2]);
    expect([left.made.size, group.children.length]).toEqual([3, 3]);
    expect(group.children.includes(own.root)).toBe(false);
  }, 60_000);

  it("REQ-104 works for both players: each gets a car, and nobody the bus of the other", async () => {
    const [left, players] = [createLeftCars(), [] as Player[]];
    const red = await depot({ left, players });
    const blue = await depot({ left, players, group: red.group });
    red.group.add(blue.own.root);
    players.push({ play: red.play } as Player, { play: blue.play } as Player);
    const [mine, theirs] = [red.board(NEXT), blue.board(400)];
    blue.fail(theirs);
    red.run(1 / 60);
    // The step of red changes nothing for blue, who still sits in it.
    expect([red.play.vehicle === mine, blue.play.vehicle === theirs]).toEqual([true, true]);
    blue.run(1 / 60);
    expect([red.play.vehicle === mine, isRed(blue.play.vehicle)]).toEqual([true, true]);
    expect(blue.play.car.x).toBe(400);
    // What red leaves goes with the step of whoever comes first.
    red.street.parked = [boxAt(100)];
    red.stand(98);
    red.take.press();
    red.fail(mine);
    blue.run(1 / 60);
    expect(same(red.waits(), [red.own, blue.own])).toBe(true);
    expect(red.group.children.includes(mine.root)).toBe(false);
  });

  it("REQ-104 leaves a racer who has just got out their own car, and no red one", async () => {
    const { board, fail, run, play, own, waits, stand } = await depot();
    play.keeps = own;
    const bus = board(NEXT);
    stand(NEXT + 5);
    fail(bus);
    run(1 / 60);
    expect([play.vehicle === own, waits().length]).toEqual([true, 0]);
  });
});

describe("REQ-098 what F does not take", () => {
  it("nothing near, the own vehicle as near, in a house, in a car, or in the scenes", () => {
    const { take, run, queue, play, door, stand } = setup();
    run(0.1);
    expect([take.press(), take.offers, take.hint(false), take.text]).toEqual([
      ...[false, false, "", undefined],
    ]);
    queue();
    play.session = newCarSession({ x: 18.5, z: 0, heading: 0 });
    expect(take.press()).toBe(false);
    play.session = newCarSession({ x: 0, z: 0, heading: 0 });
    for (const phase of ["entering", "inside", "leaving"] as const) {
      door.phase = phase;
      expect([phase, take.press()]).toEqual([phase, false]);
    }
    door.phase = "outside";
    play.mode = { ground: "car", flying: false };
    expect(take.press()).toBe(false);
    stand(20);
    expect(take.press()).toBe(true);

    const scene = setup({ on: false });
    scene.queue();
    scene.run(0.1);
    expect([scene.take.press(), scene.take.offers]).toEqual([false, false]);
  });

  it("says nothing on the page from farther away, but F takes the car", () => {
    const { take, run, queue } = setup();
    queue(20 + 1 + 3);
    run(0.1);
    expect([take.hint(false), take.offers]).toEqual(["", true]);
  });
});

describe("REQ-098 parked cars and police cars", () => {
  it("a parked car has no driver: the player gets in at once, and its place is free", () => {
    const { take, play, street, hideParked, showShoved, police } = setup();
    street.parked = [boxAt(400), boxAt(NEXT)];
    street.officers = [{ x: NEXT, z: 10 }];
    street.house = (_x, z) => z > 4 && z < 6;
    expect(take.press()).toBe(true);
    expect([play.car.x, play.mode.ground]).toEqual([NEXT, "car"]);
    expect([hideParked.mock.calls, showShoved.mock.calls]).toEqual([[[1]], [[[], 0]]]);
    // The same number plate as at the kerb.
    expect(plateOn(play.vehicle)).toBeCloseTo(plateOf(1), 6);
    // It was hit before, and a house hides the player from the officer.
    expect(play.session.damage.health).toBe(80);
    expect(police.alarm).not.toHaveBeenCalled();
  });

  it("a parked car that many hits have finished still drives, with 1 % left", () => {
    const { take, play, street } = setup();
    street.parked = [boxAt(NEXT)];
    street.parkedHealth = -20;
    take.press();
    expect(play.session.damage.health).toBe(1);
  });

  it("one that slides after a hit or that a tank has pressed is not offered; the next one is", () => {
    const { take, play, street } = setup();
    street.parked = [boxAt(NEXT), boxAt(NEXT + 1)];
    street.broken = 0;
    expect(take.press()).toBe(true);
    expect(play.car.x).toBe(NEXT + 1);
  });

  it("can be taken also while there are no people in the streets", () => {
    const { take, play, street, npcs } = setup();
    Object.assign(npcs, { now: undefined });
    expect(take.press()).toBe(false);
    street.parked = [boxAt(NEXT)];
    expect(take.press()).toBe(true);
    expect(play.car.x).toBe(NEXT);
  });

  it("in view of an officer, a chase starts", () => {
    const { take, street, police } = setup();
    street.parked = [boxAt(NEXT)];
    street.officers = [{ x: NEXT, z: 10 }];
    take.press();
    expect(police.alarm).toHaveBeenCalledOnce();
  });

  it("a police car always starts a chase", () => {
    const { take, play, street, police } = setup();
    street.police = [{ slot: 9, box: { ...boxAt(NEXT), speed: 0, height: 1.5 } }];
    take.press();
    expect(police.takeAway).toHaveBeenCalledExactlyOnceWith(9);
    expect(police.alarm).toHaveBeenCalledOnce();
    expect(play.car.x).toBe(NEXT);
  });
});

describe("REQ-098 the vehicles that the player leaves", () => {
  /** Takes parked cars one after the other, each so far from the last one. */
  function takeMany(count: number, apart = 100) {
    const all = setup();
    for (let i = 1; i <= count; i++) {
      all.street.parked = [boxAt(i * apart)];
      all.stand(i * apart - 2);
      all.take.press();
      all.run(1 / 60);
    }
    return all;
  }

  it("can be taken back with F, with the same model", () => {
    const { take, play, own, stand, street, run } = takeMany(1);
    const taken = play.vehicle;
    stand(2);
    run(0.1);
    expect([take.state.offers, take.hint(false), take.text]).toEqual(["left", "", undefined]);
    expect(take.press()).toBe(true);
    expect([play.vehicle, play.car.x, play.mode.ground]).toEqual([own, 0, "car"]);
    expect(take.left.map(({ vehicle }) => vehicle)).toEqual([taken]);
    expect(street.solid.size).toBe(1);
  });

  it("are two at most: the oldest goes out of view", () => {
    const { take, group, own, street, run } = takeMany(2);
    expect(take.left).toHaveLength(2);
    const more = takeMany(3);
    expect(more.take.left.map(({ box }) => box.x)).toEqual([100, 200]);
    expect(more.street.solid.size).toBe(2);
    expect(more.group.children).not.toContain(more.own.root);
    // In view it stays.
    street.seen = true;
    street.parked = [boxAt(300)];
    take.press();
    run(0.1);
    expect(group.children).toContain(own.root);
  });

  it("are the player's again when the menu takes the same model", () => {
    const { take, play, own, street, run, group } = takeMany(1);
    const taken = play.vehicle;
    play.vehicle = own;
    run(1 / 60);
    // The taken one has nobody any more: its model is freed.
    expect([take.left, street.solid.size]).toEqual([[], 0]);
    expect(group.children).not.toContain(taken.root);
  });
});

describe("REQ-098, REQ-065 a door while the driver gets out", () => {
  /** The game with a real door beside the player, in the order of src/game/frame.ts. */
  async function atDoor() {
    const heading = 0;
    const porch = createPorch({
      doors: createDoorIndex([
        { building: 7, x: 20, y: 0, z: 1, heading, width: 1, height: 2.1, garage: false },
      ]),
      load: () =>
        Promise.resolve(() => ({
          atDoor: () => true,
          dispose: () => ({ geometries: 0, textures: 0 }),
        })),
      ...{ sound: vi.fn(), entered: vi.fn(), left: vi.fn(), now: () => 0, warn: vi.fn() },
    });
    const all = setup({ porch: () => porch });
    const { play, take } = all;
    /** One picture: the door, the player who walks, and outside also the cars. */
    const picture = () => {
      porch.tick(1 / 60);
      porch.look(play.mode.ground === "walk" ? play.walker : undefined);
      if (!porch.house) take.step(1);
    };
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) picture();
    };
    picture();
    await Promise.resolve();
    all.queue();
    all.street.out = true;
    return { ...all, porch, picture, run };
  }

  it.each([0.6, 0.3])(
    "E %d s after F: the player goes in, and the car drives on",
    async (after) => {
      const { porch, take, run, play, own, simulation } = await atDoor();
      expect(take.press()).toBe(true);
      run(after);
      expect([play.mode.ground, porch.press()]).toEqual(["walk", true]);
      run(0.5);
      expect([porch.phase, play.mode.ground, play.vehicle]).toEqual(["inside", "walk", own]);
      expect(simulation.letGo).toHaveBeenCalledExactlyOnceWith(7, ONE);
      porch.press();
      run(5);
      expect([porch.phase, play.mode.ground, play.vehicle]).toEqual(["outside", "walk", own]);
      expect(simulation.letGo).toHaveBeenCalledOnce();
    },
  );

  it("F takes no car until the picture is bright again, so no driver waits behind a door", async () => {
    const { porch, picture, take, run, simulation } = await atDoor();
    porch.press();
    expect([porch.phase, take.press()]).toEqual(["entering", false]);
    run(0.5);
    porch.press();
    expect([porch.phase, take.press()]).toEqual(["leaving", false]);
    while (porch.phase !== "outside") picture();
    // Out again, but it is still dark: E would open the door in the very next picture.
    expect([porch.dark, take.press()]).toEqual([1, false]);
    run(FADE + 0.02);
    expect([porch.dark, take.press()]).toEqual([0, true]);
    expect(simulation.rob).toHaveBeenCalledOnce();
  });
});

describe("REQ-100 an impounded vehicle", () => {
  /** The vehicle of the player is in the pound, and they take a parked car. */
  function withPound(all = setup()) {
    const { play, police, street, stand, take, run } = all;
    play.session = newCarSession(POUND);
    police.tookVehicle = true;
    stand(20);
    street.parked = [boxAt(NEXT)];
    take.press();
    police.tookVehicle = false;
    run(1 / 60);
    return all;
  }

  it("is none of the left cars, leaves no solid box, and is not drawn", () => {
    const { take, play, own, street, group } = withPound();
    expect([play.car.x, play.vehicle === own]).toEqual([NEXT, false]);
    expect([take.left, street.solid.size]).toEqual([[], 0]);
    expect(group.children).toEqual([play.vehicle.root]);
  });

  it("is gone when it was a car of the street, also after a second wrong answer", () => {
    const all = withPound();
    const first = all.play.vehicle;
    withPound(all);
    expect(all.play.vehicle).not.toBe(first);
    expect([all.take.left, all.street.solid.size]).toEqual([[], 0]);
    expect(all.group.children).toEqual([all.play.vehicle.root]);
  });
});

describe("REQ-098 a police car that the player leaves", () => {
  it("has no siren and no blue light, also when the player takes the next car at once", () => {
    const { take, play, street, stand } = setup();
    street.police = [{ slot: 9, box: { ...boxAt(NEXT), speed: 0, height: 1.5 } }];
    take.press();
    const { vehicle } = play;
    const lit = () => {
      const lights: number[] = [];
      vehicle.root.traverse((part) => {
        if (!(part instanceof InstancedMesh) || part.name !== "blue light") return;
        lights.push((part.material as MeshStandardMaterial).emissiveIntensity);
      });
      return lights;
    };
    pressSiren(vehicle);
    vehicle.place(play.car, () => 0, 1 / 60);
    expect([vehicle.siren?.on, lit()]).toEqual([true, [2, 0]]);
    stand(NEXT + 4);
    street.parked = [boxAt(NEXT + 6)];
    take.press();
    expect(play.car.x).toBe(NEXT + 6);
    expect([vehicle.siren?.on, lit()]).toEqual([false, [0, 0]]);
  });
});

describe("REQ-101 a borrowed bicycle", () => {
  it("does not cost the player a car that they have taken, nor one of the two left ones", () => {
    const all = setup();
    const { take, play, street, run, stand, vehicle, group } = all;
    street.parked = [boxAt(NEXT)];
    take.press();
    const taken = play.vehicle;
    const back = vi.fn();
    stand(NEXT);
    take.borrow(vehicle(), { x: 40, z: 0, heading: 1 }, back);
    expect(play.car).toMatchObject({ x: 40, heading: 1 });
    // Far away and unseen, where a third left car would go.
    stand(900);
    run(1);
    expect(group.children).toContain(taken.root);
    expect(take.state.left).toMatchObject([{ vehicle: "hatchback", x: 0 }]);
    play.session = { ...play.session, car: { ...play.car, x: 50 } };
    take.giveBack();
    expect([play.vehicle, play.car.x]).toEqual([taken, NEXT]);
    expect(back).toHaveBeenCalledExactlyOnceWith({ x: 50, z: 0, heading: 1 });
    // Nothing more to give back.
    take.giveBack();
    expect(back).toHaveBeenCalledOnce();
    run(1);
    expect(group.children).toContain(taken.root);
  });

  it("the vehicle in the pound comes back after the ride, and nothing solid stood for it", () => {
    const { take, play, police, street, own, vehicle } = setup();
    play.session = newCarSession(POUND);
    police.tookVehicle = true;
    take.borrow(vehicle(), { x: 40, z: 0, heading: 1 }, vi.fn());
    expect([play.car.x, street.solid.size]).toEqual([40, 0]);
    take.giveBack();
    expect([play.vehicle, play.car.x, play.car.z]).toEqual([own, POUND.x, POUND.z]);
    expect([take.left, street.solid.size]).toEqual([[], 0]);
  });

  it("waits while the driver of a car gets out", () => {
    const { take, queue } = setup();
    expect(take.waits).toBe(false);
    queue();
    take.press();
    expect(take.waits).toBe(true);
  });
});

describe("REQ-104 two players in one city", () => {
  /** Red and blue with the same street; blue is far away at first. */
  function two() {
    const [left, players] = [createLeftCars(), [] as Player[]];
    const red = setup({ left, players });
    const blue = setup({ left, players, group: red.group });
    red.group.add(blue.own.root);
    players.push({ play: red.play } as Player, { play: blue.play } as Player);
    blue.stand(900);
    return { left, red, blue };
  }
  /** The player gets into a parked car of the street here. */
  function park({ street, stand, take, play }: ReturnType<typeof setup>, x: number) {
    street.parked = [boxAt(x)];
    stand(x - 2);
    take.press();
    const dispose = vi.fn();
    return { model: Object.assign(play.vehicle, { dispose }), dispose };
  }

  it("what one leaves in the street is there for the other, whose model it is then", () => {
    const { red, blue } = two();
    const { model, dispose } = park(red, NEXT);
    park(red, NEXT + 30);
    expect(red.play.vehicle).not.toBe(model);
    blue.stand(NEXT + 2);
    blue.run(0.1);
    expect(blue.take.offers).toBe(true);
    blue.take.press();
    expect(blue.play.vehicle).toBe(model);
    red.run(0.1);
    blue.run(0.1);
    expect([dispose.mock.calls.length, red.group.children.includes(model.root)]).toEqual([0, true]);
  });

  /** As in the race: each keeps the car of the start, and no vehicle goes away. */
  function racers() {
    const all = two();
    for (const { play, own, game } of [all.red, all.blue]) {
      play.keeps = own;
      Object.assign(game, { rules: { ...FREE_ROAM, clearsCars: false, newCarAfterWreck: false } });
    }
    return all;
  }

  it.each([
    ["whole", undefined],
    ["burnt", 9],
  ])(
    "an empty one is nobody's: red only gets out, and blue takes it; the own one is %s",
    (_, wreck) => {
      const { red, blue, left } = racers();
      red.play.session = { ...red.play.session, wreck };
      const { model, dispose } = park(red, NEXT);
      // While red sits in it, it is not there for blue.
      blue.stand(NEXT + 2);
      red.run(0.1);
      blue.run(0.1);
      expect([blue.take.offers, left.cars.map(({ vehicle }) => vehicle)]).toEqual([
        false,
        [red.own],
      ]);
      red.stand(NEXT + 20);
      red.run(0.1);
      // The own car is that of red again, where and how it stood.
      expect([red.play.vehicle, red.play.car.x, red.play.session.wreck]).toEqual([
        red.own,
        0,
        wreck,
      ]);
      expect(red.play.mode.ground).toBe("walk");
      expect(left.cars).toMatchObject([{ vehicle: model, box: { x: NEXT } }]);
      blue.run(0.1);
      expect(blue.take.offers).toBe(true);
      expect(blue.take.press()).toBe(true);
      expect([blue.play.vehicle, blue.play.mode.ground]).toEqual([model, "car"]);
      red.run(0.1);
      expect(dispose).not.toHaveBeenCalled();
    },
  );

  it("who got out gets in again, when nobody was faster", () => {
    const { red } = racers();
    const { model } = park(red, NEXT);
    red.stand(NEXT + 2);
    red.run(0.1);
    expect([red.play.vehicle, red.take.offers]).toEqual([red.own, true]);
    red.take.press();
    expect([red.play.vehicle, red.play.mode.ground]).toEqual([model, "car"]);
  });

  it("an empty one that still rolls, flies or burns waits with its last driver", () => {
    const { red } = racers();
    const { model } = park(red, NEXT);
    red.stand(NEXT + 20);
    const { car } = red.play;
    const flight = {} as NonNullable<typeof car.flight>;
    for (const session of [
      { car: { ...car, speed: -0.3 } },
      { car: { ...car, flight } },
      { car, wreck: 1 },
    ]) {
      red.play.session = { ...red.play.session, wreck: undefined, ...session };
      red.run(0.1);
      expect(red.play.vehicle).toBe(model);
    }
    red.play.session = { ...red.play.session, wreck: undefined, car: { ...car, speed: -0.29 } };
    red.run(0.1);
    expect(red.play.vehicle).toBe(red.own);
  });

  it("in the game for one player the vehicle stays that of the player who got out", () => {
    const { red } = two();
    const { model } = park(red, NEXT);
    red.stand(NEXT + 20);
    red.run(0.1);
    expect(red.play.vehicle).toBe(model);
  });

  it("who is done in the race gets no car that they waited for; a pause changes nothing", () => {
    const { take, play, queue, street, run, simulation } = setup();
    let holds = false;
    play.race = {
      get holds() {
        return holds;
      },
    } as NonNullable<typeof play.race>;
    queue();
    take.press();
    run(0.1);
    // The race stands still: its pictures have no step.
    holds = true;
    take.step(0);
    expect(take.waits).toBe(true);
    holds = false;
    run(0.1);
    expect(take.waits).toBe(true);
    street.out = true;
    holds = true;
    run(2);
    expect([take.waits, play.mode.ground]).toEqual([false, "walk"]);
    expect(simulation.letGo).toHaveBeenCalledOnce();
  });

  it("nobody takes one that belongs to the other", () => {
    const { red, blue, left } = two();
    park(red, NEXT);
    blue.stand(1);
    // The own one of blue stands there too, but it is a wreck.
    blue.play.session = { ...blue.play.session, wreck: 9 };
    left.mayTake = vi.fn<typeof left.mayTake>((_vehicle, who) => who.play === red.play);
    expect(blue.take.press()).toBe(false);
    expect(left.mayTake).toHaveBeenCalledWith(
      red.own,
      expect.objectContaining({ play: blue.play }),
    );
    red.stand(1);
    expect(red.take.press()).toBe(true);
    expect(red.play.vehicle).toBe(red.own);
  });

  it("the own vehicle of who rides a bicycle keeps its model, whoever looks", () => {
    const { red, blue, left } = two();
    const { model, dispose } = park(red, NEXT);
    red.take.borrow(red.vehicle(), { x: 40, z: 0, heading: 0 }, vi.fn());
    blue.run(0.1);
    expect([dispose.mock.calls.length, left.loans.size]).toEqual([0, 1]);
    // The shade under it, for both.
    expect(blue.take.left.map(({ vehicle }) => vehicle)).toEqual([red.own, model]);
    red.take.giveBack();
    expect([red.play.vehicle, left.loans.size]).toEqual([model, 0]);
  });

  it("no vehicle goes away where the rules keep them all", () => {
    const leaves = (clearsCars: boolean) => {
      const all = setup();
      Object.assign(all.game, { rules: { ...FREE_ROAM, clearsCars } });
      for (const x of [NEXT, NEXT + 30, NEXT + 60, NEXT + 90]) park(all, x);
      all.stand(5000);
      all.run(0.1);
      return all.take.state.left.length;
    };
    expect([leaves(true), leaves(false)]).toEqual([2, 4]);
  });
});

describe("REQ-098 after an explosion", () => {
  const explode = (all: ReturnType<typeof setup>, wreck: number) => {
    all.play.session = { ...all.play.session, wreck };
    all.run(1 / 60);
  };
  /** The own vehicle stands where new cars appear, and the player drives another one. */
  function atSpawn(burnt = false) {
    const all = setup();
    const { play, street, stand, take } = all;
    play.session = newCarSession(SPAWN);
    if (burnt) play.session = { ...play.session, wreck: WRECK_SECONDS };
    street.parked = [boxAt(NEXT)];
    stand(20);
    take.press();
    return all;
  }

  it("the car that the player left at the start is the new car", () => {
    const all = atSpawn();
    const { play, own, take } = all;
    const burnt = play.vehicle;
    explode(all, 1);
    expect(play.vehicle).toBe(burnt);
    explode(all, WRECK_SECONDS - 0.1);
    expect([play.vehicle, play.car.x]).toEqual([own, SPAWN.x]);
    // The burnt one stays, and nobody can take it.
    expect(take.left.map(({ vehicle }) => vehicle)).toEqual([burnt]);
    all.stand(20);
    expect(take.press()).toBe(false);
  });

  it("stays where it is while the rules bring no new car, and so does the burnt one (REQ-104)", () => {
    const all = atSpawn();
    const burnt = all.play.vehicle;
    all.game.rules = { ...FREE_ROAM, newCarAfterWreck: false };
    explode(all, WRECK_SECONDS + 9);
    expect(all.play.vehicle).toBe(burnt);
    expect(all.take.left.map(({ vehicle }) => vehicle)).toEqual([all.own]);
  });

  it("a burnt one makes room for the new car", () => {
    const all = atSpawn(true);
    const taken = all.play.vehicle;
    explode(all, WRECK_SECONDS - 0.1);
    expect([all.play.vehicle, all.take.left]).toEqual([taken, []]);
    expect(all.group.children).not.toContain(all.own.root);
  });

  it("with nothing there the new car comes as before", () => {
    const all = takeOne();
    const taken = all.play.vehicle;
    explode(all, WRECK_SECONDS - 0.1);
    expect([all.play.vehicle, all.take.left.length]).toEqual([taken, 1]);
  });

  function takeOne() {
    const all = setup();
    all.street.parked = [boxAt(NEXT)];
    all.take.press();
    return all;
  }
});

describe("REQ-105 a vehicle that comes from outside", () => {
  const PLACE = { x: 22, z: 0, heading: 0.5 };
  function arrived() {
    const all = setup();
    const dispose = vi.fn();
    const tank = Object.assign(all.vehicle(), { dispose });
    all.take.arrive(tank, PLACE);
    return { ...all, tank, dispose };
  }

  it("stands in the street without a driver, solid, and F drives it from its place", () => {
    const { take, run, play, group, own, tank, street } = arrived();
    expect(group.children).toContain(tank.root);
    expect([...street.solid]).toEqual([
      { ...PLACE, halfLength: 2.05, halfWidth: 0.9, height: tank.spec.height },
    ]);
    expect(play.vehicle).toBe(own);
    run(0.1);
    // It is a left vehicle: the page has the words of the own one.
    expect([take.state.offers, take.text, take.hint(false)]).toEqual(["left", undefined, ""]);
    expect(take.press()).toBe(true);
    expect([play.vehicle, play.mode.ground]).toEqual([tank, "car"]);
    expect(play.car).toMatchObject({ ...PLACE, speed: 0 });
    // The own one stands where it was left, and only it is solid now.
    expect([...street.solid].map(({ x }) => x)).toEqual([0]);
  });

  it("stays, and costs the player no left car, until they have driven it", () => {
    const { take, run, play, street, stand, tank, group, dispose } = arrived();
    /** Takes a parked car there and gets out of it. */
    const next = (x: number) => {
      street.parked = [boxAt(x)];
      stand(x - 2);
      take.press();
      run(0.1);
    };
    for (const x of [300, 340, 380]) next(x);
    stand(1000);
    run(0.1);
    // The own vehicle has gone as the oldest, the tank not.
    expect(take.left).toHaveLength(3);
    expect(take.left[0]?.vehicle).toBe(tank);
    stand(20);
    take.press();
    expect(play.vehicle).toBe(tank);
    for (const x of [420, 460, 500]) next(x);
    stand(1000);
    run(0.1);
    expect(take.left).toHaveLength(2);
    expect(take.left.some(({ vehicle }) => vehicle === tank)).toBe(false);
    expect(group.children).not.toContain(tank.root);
    expect(dispose).toHaveBeenCalledOnce();
  });
});
