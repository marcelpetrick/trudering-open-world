// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: the bicycles in the game, with the real rules of taking a vehicle and of what breaks. The
// town is one straight walk with three shops beside it: 15 bicycles, five at each shop.
import { Group, Mesh, Object3D, PerspectiveCamera } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid, collideCar, isBlocked } from "../../../src/car/collision";
import { redHatchback } from "../../../src/car/spec";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { createCharacter } from "../../../src/character";
import { openBikes, type BorrowHost, type Rider } from "../../../src/game/borrowBike";
import { bikesToBorrow } from "../../../src/game/borrowNear";
import type { Game } from "../../../src/game/features";
import type { PlayerMoment, Work } from "../../../src/game/frame";
import { START_MODE, type ModeState } from "../../../src/game/mode";
import { createLeftCars, createTakeCar } from "../../../src/game/takeCar";
import type { Play } from "../../../src/game/play";
import type { Place } from "../../../src/missions/places";
import { FREE_ROAM } from "../../../src/modes/rules";
import type { Player } from "../../../src/players/player";
import { createBreakables } from "../../../src/street/breakables";
import { createBreakScene } from "../../../src/street/breakScene";
import { emptyStreetLife } from "../../../src/street/furniture";
import { soloView, type View } from "../../../src/views/view";
import { DRIVING as RIDE, flatPerson } from "../players/people";
import { fakePlayer, gameOfOne, lawOf } from "./players";
import { asVehicle, fakeVehicle, flatGame, GROUND, heightAt } from "./flatGame";

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => vi.stubGlobal("matchMedia", () => ({ matches: false })));
afterEach(() => vi.unstubAllGlobals());

const SHOPS = [-120, 0, 120].map((x) => ({ kind: "bakery", x, z: 9, visit: { x, z: 9 } }));

async function open({ roads = true, calm = false } = {}) {
  const own = asVehicle(Object.assign(fakeVehicle(), { seat: vi.fn() }));
  const base = flatGame({}, { vehicle: own });
  const { play } = base;
  play.session = { ...play.session, car: { ...play.car, x: 0, z: 300 } };
  play.walker = { ...play.walker, x: 0, z: 400 };
  const breakables = createBreakables({
    ...{
      grid: createCarCollisionGrid([]),
      street: emptyStreetLife(),
      trees: [],
      groundAt: heightAt,
    },
  });
  const state = { strolls: true, seen: false, indoors: false, view: {} as Shown };
  const group = new Group();
  group.add(own.root);
  const setMode = (next: ModeState) => {
    if (next.ground === "walk") taking.giveBack();
    play.mode = next;
  };
  const taking = createTakeCar(
    {
      ...{ ...base, npcs: { now: undefined } },
      sight: { canSee: () => state.seen },
    },
    {
      makeOfMenu: () => undefined,
      ...{ on: true, group, breakables, streetLife: undefined, otherShapes: () => 0 },
      ...{ carSpawn: { x: 0, z: 300, heading: 0 }, porch: () => undefined, cancelCall: vi.fn() },
      placeCar: () => {
        play.vehicle.place(play.car, heightAt, 0);
      },
      ...{ who: base, players: [{ play } as Player], left: createLeftCars() },
      police: lawOf({
        holds: false,
        tookVehicle: false,
        empty: () => [],
        takeAway: vi.fn(),
        officers: () => [],
        alarm: vi.fn(),
      }),
      getIn: () => {
        setMode(RIDE);
      },
    },
  );
  const slots = new Map<string, Work>();
  const scene = new Group();
  const xs = Float64Array.of(-200, 200);
  const walk = {
    xs,
    zs: Float64Array.of(0, 0),
    edges: [{ a: 0, b: 1, crossing: false, length: 400 }],
  };
  const riders: Rider[] = [];
  const host: BorrowHost = {
    ...{ riders, breakables, places: SHOPS as unknown as Place[], start: { x: 0, z: 300 } },
    doors: () => [],
  };
  const ride = vi.fn();
  const compile = vi.fn(() => Promise.resolve());
  const game = gameOfOne({
    ...{ play, guard: base.parts, groundAt: heightAt, canSee: () => state.seen, calm: () => calm },
    ...{
      camera: new Object3D(),
      grid: () => breakables.grid,
      street: emptyStreetLife(),
      ramps: [],
    },
    ...{ lanes: { walk }, audio: { ride }, compile },
    place: () => ({
      ...(play.mode.ground === "car" ? play.car : play.walker),
      state: state.indoors ? "inside" : "foot",
    }),
    world: {
      trees: [],
      area: { contains: () => true },
      roads: roads && { surfaceAt: () => "other" },
    },
    view: { add: (view: Shown) => (state.view = view) },
    join: (mesh: Object3D) => {
      scene.add(mesh);
      return () => scene.remove(mesh);
    },
    frame: {
      give(list: string, name: string, work: Work) {
        slots.set(`${list} ${name}`, work);
        return () => slots.delete(`${list} ${name}`);
      },
    },
  });
  riders.push({
    player: game.players[0] as Player,
    taking,
    getOff: () => {
      play.walker = { ...play.walker, x: play.car.x, z: play.car.z };
      setMode(START_MODE);
    },
    strolls: () => state.strolls && play.mode.ground === "walk",
  });
  await openBikes(game, host);
  const run = (list: "step" | "picture", steps = 1, view = soloView(game)) => {
    const work = slots.get(`${list} bikes`) as Work<"view"> | undefined;
    work?.guard?.run(() => {
      work.run({ steps } as PlayerMoment, view);
    }, undefined);
  };
  const shown = () => {
    const { bikes } = state.view;
    if (!bikes) throw new Error("no bicycles");
    return bikes;
  };
  const bike = (index: number) => {
    const found = shown().places[index];
    if (!found) throw new Error("no such bicycle");
    return found;
  };
  /** The player stands so far (m) ahead of a bicycle, after a walk or put there. */
  const at = (index: number, metres: number) => {
    const { x, z, heading } = bike(index);
    const reach = metres + 0.75;
    play.walker = {
      ...play.walker,
      ...{ x: x + reach * Math.sin(heading), z: z + reach * Math.cos(heading) },
      ...{ heading: heading + Math.PI, speed: 1.4 },
    };
    run("step");
  };
  /** The player walks up to a bicycle and gets on. */
  const board = (index: number) => {
    for (const metres of [30, 5, 3.5, 0.8]) at(index, metres);
  };
  /** The player rides to a place and gets off beside the bicycle. */
  const leaveAt = (x: number, z: number) => {
    play.session = { ...play.session, car: { ...play.car, x, z, speed: 3 } };
    play.walker = { ...play.walker, x: x + 0.7, z };
    setMode(START_MODE);
    run("step");
  };
  return {
    ...{ ...base, own, breakables, taking, state, group, scene, slots, ride, setMode, game },
    ...{ run, shown, bike, at, board, leaveAt, host, compile },
  };
}
/** The own vehicle of a player stands here. */
const ownAt = ({ play }: Player, x: number, z: number) => {
  play.session = { ...play.session, car: { ...play.car, x, z } };
};
type Shown = Partial<Pick<NonNullable<Window["__game"]>, "bikes">>;
type All = Awaited<ReturnType<typeof open>>;

describe("REQ-101 a bicycle to borrow", () => {
  it("takes the player who walks up to it, and their own vehicle waits", async () => {
    const all = await open();
    const { play, own, at, bike, shown, breakables, taking, group, ride } = all;
    expect(shown().places).toHaveLength(15);
    expect(
      new Set(
        shown()
          .places.slice(0, 5)
          .map(({ hex }) => hex),
      ).size,
    ).toBe(5);
    // The player is far away from all of them, so none is solid.
    expect(breakables.standingCars()).toEqual([]);
    // Nobody left them in the way, so the traffic does not look at them.
    expect(breakables.lying()).toEqual([]);
    at(1, 5);
    at(1, 2);
    at(1, 0.95);
    expect(play.mode.ground).toBe("walk");
    const place = bike(1);
    at(1, 0.85);
    expect(play.mode).toEqual(RIDE);
    expect(shown().riding).toBe(1);
    expect(play.vehicle.spec).toMatchObject({ id: "bicycle", maxSpeed: 22 / 3.6 });
    expect(play.car).toMatchObject({ x: place.x, z: place.z, heading: place.heading, speed: 0 });
    expect(play.vehicle.wear.looks[0]?.material.color.getHex()).toBe(place.hex);
    expect(ride).toHaveBeenCalledExactlyOnceWith("bump");
    // A bump of the wheel sounds as on the bicycle of the menu.
    play.vehicle.wish?.({ throttle: 0, steer: 0, brake: false, handbrake: false }, 5);
    play.vehicle.ride?.(play.car, heightAt);
    expect(ride).toHaveBeenCalledTimes(2);
    // The own vehicle stands there, solid, and is no car that was left for good.
    expect([group.children.length, taking.state.left]).toEqual([2, []]);
    expect(taking.left.map(({ vehicle }) => vehicle)).toEqual([own]);
    expect(breakables.standingCars()).toHaveLength(15);
    expect(play.parked?.car).toMatchObject({ x: 0, z: 300 });
  });

  it("keeps its rider beside the other bicycles", async () => {
    const { play, board, bike, shown, run, ride } = await open();
    board(1);
    const { x, z } = bike(2);
    for (const metres of [5, 1, 0]) {
      play.session = { ...play.session, car: { ...play.car, x, z: z + metres } };
      play.walker = { ...play.walker, x, z: z + metres };
      run("step");
    }
    expect([shown().riding, play.mode, shown().moved]).toEqual([1, RIDE, []]);
    expect(ride).toHaveBeenCalledOnce();
  });

  it("stays where the player gets off, and takes them again only after 3 m away", async () => {
    const all = await open();
    const { play, own, at, bike, shown, board, leaveAt, breakables, group, taking } = all;
    board(1);
    leaveAt(20, 60);
    expect([play.vehicle, play.car.z, play.parked, taking.left]).toEqual([own, 300, undefined, []]);
    expect(group.children).toEqual([own.root]);
    expect(bike(1)).toMatchObject({ x: 20, z: 60, home: false });
    expect(shown()).toMatchObject({ riding: undefined, moved: [1] });
    // It can lie on a street now, so the traffic goes round it.
    expect(breakables.lying()).toMatchObject([{ x: 20, z: 60 }]);
    at(1, 0.8);
    at(1, 2.9);
    at(1, 0.8);
    expect(play.mode.ground).toBe("walk");
    at(1, 3);
    at(1, 0.8);
    expect([play.mode.ground, shown().riding, shown().moved]).toEqual(["car", 1, []]);
  });

  it.each([
    ["a dialog, a picnic or the police", ({ state }: All) => (state.strolls = false)],
    ["a house", ({ state }: All) => (state.indoors = true)],
    [
      "the own vehicle that still rolls",
      ({ play }: All) => (play.session = { ...play.session, car: { ...play.car, speed: 2 } }),
    ],
    [
      "the own vehicle that has exploded",
      ({ play }: All) => (play.session = { ...play.session, wreck: 1 }),
    ],
  ])("does not take the player during or right after %s", async (_name, happens) => {
    const all = await open();
    const { play, state, at } = all;
    const { session } = play;
    at(1, 5);
    happens(all);
    at(1, 0.8);
    expect(play.mode.ground).toBe("walk");
    Object.assign(state, { strolls: true, indoors: false });
    play.session = session;
    at(1, 0.8);
    expect(play.mode.ground).toBe("walk");
    at(1, 3);
    at(1, 0.8);
    expect(play.mode.ground).toBe("car");
  });

  it("does not take a player who only walks past", async () => {
    const { play, run, bike } = await open();
    const { x, z, heading } = bike(0);
    // Along the walk, 1.15 m from its wheel, and then with a shoulder nearly at it.
    for (const beside of [1.15, 0.6])
      for (let along = -6; along <= 6; along += 0.5) {
        const ahead = 0.75 + beside;
        play.walker = {
          ...play.walker,
          x: x + ahead * Math.sin(heading) + along * Math.cos(heading),
          z: z + ahead * Math.cos(heading) - along * Math.sin(heading),
          ...{ heading: heading + Math.PI / 2, speed: 1.4 },
        };
        run("step");
        expect(play.mode.ground).toBe("walk");
      }
  });

  it("does not take the player who gets off beside others", async () => {
    const { play, at, board, bike, leaveAt } = await open();
    board(4);
    const { x, z } = bike(0);
    leaveAt(x, z + 1.6);
    at(0, 0.8);
    expect(play.mode.ground).toBe("walk");
    at(0, 3.1);
    at(0, 0.8);
    expect(play.mode.ground).toBe("car");
  });

  it("is solid only near a player, so nobody asks all of them", async () => {
    const { play, run, bike, breakables, board, leaveAt } = await open();
    const goTo = (x: number, z = 60) => {
      play.walker = { ...play.walker, x, z };
      run("step");
      return breakables.standingCars().length;
    };
    expect([goTo(-430), goTo(-390), goTo(-385), goTo(-270), goTo(270)]).toEqual([0, 5, 5, 10, 10]);
    // The one that somebody has left stays solid: the traffic goes round it wherever they are.
    board(0);
    leaveAt(-100, 30);
    expect(goTo(900)).toBe(1);
    expect(breakables.lying()).toMatchObject([{ x: bike(0).x, z: bike(0).z }]);
  });

  it("REQ-104 is solid round each of two players who are far from each other", async () => {
    const { play, run, breakables, game } = await open();
    play.walker = { ...play.walker, x: -390, z: 60 };
    const place = () => ({ x: 390, z: 60, state: "foot" });
    (game.players as Player[]).push(fakePlayer(1, { play: flatGame().play, place }));
    // The own vehicle of blue is out of the way.
    ownAt(game.players[1] as Player, 0, 5000);
    run("step");
    const sides = breakables.standingCars().map(({ x }) => Math.sign(x));
    expect(sides.filter((side) => side < 0)).toHaveLength(5);
    expect(sides.filter((side) => side > 0)).toHaveLength(5);
  });

  describe("is solid round the own vehicle too, which may be changed there (REQ-058)", () => {
    const xs = ({ breakables }: All) => breakables.standingCars().map(({ x }) => Math.sign(x + 60));

    it("on foot 400 m away from it: no other vehicle stands in a bicycle", async () => {
      const all = await open();
      const { play, run, bike, breakables, game } = all;
      play.walker = { ...play.walker, x: -390, z: 460 };
      ownAt(game.players[0] as Player, -390, 60);
      const { x, z, heading } = bike(1);
      const there = () =>
        isBlocked(breakables.grid, { x, z, heading, speed: 0, steerAngle: 0 }, redHatchback);
      expect(there()).toBe(false);
      run("step");
      expect(xs(all)).toEqual([-1, -1, -1, -1, -1]);
      expect(there()).toBe(true);
    });

    it("on a bicycle far away from the vehicle that waits", async () => {
      const all = await open();
      const { play, run, board, game } = all;
      ownAt(game.players[0] as Player, -390, 60);
      board(12);
      play.session = { ...play.session, car: { ...play.car, x: 0, z: 900 } };
      run("step");
      expect(play.parked?.car).toMatchObject({ x: -390, z: 60 });
      // The vehicle itself, and the five near it.
      expect(all.breakables.standingCars()[0]).toMatchObject({ x: -390, z: 60 });
      expect(xs(all)).toEqual([-1, -1, -1, -1, -1, -1]);
    });

    it("REQ-104 also round that of the second player", async () => {
      const all = await open();
      const { game, run } = all;
      const place = () => ({ x: 0, z: 5000, state: "foot" });
      (game.players as Player[]).push(fakePlayer(1, { play: flatGame().play, place }));
      ownAt(game.players[1] as Player, -390, 60);
      run("step");
      expect(xs(all)).toEqual([-1, -1, -1, -1, -1]);
    });
  });

  it("does not take a player who was put beside it", async () => {
    const { play, at } = await open();
    at(1, 30);
    at(1, 0.8);
    expect(play.mode.ground).toBe("walk");
  });

  it.each(["figure", "vehicle"] as const)(
    "does not take a player while the edge of the map throws the %s back (REQ-102)",
    async (kind) => {
      const { play, at, board } = await open();
      const flies = { height: 9, x: 0, y: 9, z: 0, heading: 0, step: vi.fn(), pose: vi.fn() };
      for (const metres of [30, 5]) at(1, metres);
      play.toss = { vehicle: undefined, figure: undefined, [kind]: flies };
      at(1, 0.8);
      expect(play.mode).toEqual(START_MODE);
      play.toss = { vehicle: undefined, figure: undefined };
      board(1);
      expect(play.mode).toEqual(RIDE);
    },
  );

  it("does nothing in a picture without a step", async () => {
    const { play, at, run, bike } = await open();
    at(1, 3);
    const { x, z } = bike(1);
    play.walker = { ...play.walker, x, z };
    run("step", 0);
    expect(play.mode.ground).toBe("walk");
  });

  it("goes home when the player takes another vehicle in the menu, which is the own one then", async () => {
    const { play, own, board, bike, shown, run, group, taking, breakables } = await open();
    board(1);
    const next = asVehicle(fakeVehicle());
    play.vehicle = next;
    group.add(next.root);
    taking.step(1);
    run("step");
    expect(shown().riding).toBeUndefined();
    expect(bike(1).home).toBe(true);
    expect(group.children).not.toContain(own.root);
    expect([taking.left, play.parked]).toEqual([[], undefined]);
    // Off the new vehicle nothing comes back.
    taking.giveBack();
    expect(play.vehicle).toBe(next);
    expect(breakables.standingCars()).toHaveLength(15);
  });

  it("keeps the own vehicle in the scene when the menu brings the same model", async () => {
    const { play, own, board, group, taking } = await open();
    board(1);
    play.vehicle = own;
    taking.step(1);
    expect(group.children).toContain(own.root);
  });

  it("goes back to its place when more than six are away, unseen and with room there", async () => {
    const { play, board, leaveAt, shown, bike, state, run, breakables } = await open();
    state.seen = true;
    for (let index = 0; index < 7; index++) {
      board(index);
      leaveAt(-150 + 40 * index, 400);
    }
    expect(shown().moved).toEqual([0, 1, 2, 3, 4, 5, 6]);
    state.seen = false;
    const { x, z } = shown().places[8] ?? { x: 0, z: 0 };
    play.walker = { ...play.walker, x: x + 300, z };
    const clear = breakables.standVehicle({
      ...{ x: -121, z: -2, heading: 0, halfLength: 4, halfWidth: 4, height: 1.4 },
    });
    run("step");
    expect(shown().moved).toHaveLength(7);
    clear();
    run("step");
    expect(shown().moved).toEqual([1, 2, 3, 4, 5, 6]);
    expect(bike(0).home).toBe(true);
  });
});

describe("REQ-104 two riders", () => {
  /** Blue joins when the bicycles are there already. */
  function join({ game, host, own, group }: All) {
    const { play, flat } = flatPerson(1);
    const taking = {
      ...{ waits: false, giveBack: vi.fn() },
      borrow: vi.fn<Rider["taking"]["borrow"]>((bicycle) => {
        play.vehicle = bicycle;
        play.mode = RIDE;
      }),
    };
    const place = () => ({ ...play.walker, state: "foot" });
    const player = fakePlayer(1, { play, place });
    const strolls = vi.fn(() => play.mode.ground === "walk");
    const getOff = vi.fn();
    (game.players as Player[]).push(player);
    const rider: Rider = { player, taking, getOff, strolls };
    host.riders.push(rider);
    return { play, flat, taking, getOff, strolls, own, group };
  }
  const walkTo = (all: All, play: Play, index: number, metres: number) => {
    const { x, z, heading } = all.bike(index);
    const reach = metres + 0.75;
    play.walker = {
      ...play.walker,
      ...{ x: x + reach * Math.sin(heading), z: z + reach * Math.cos(heading) },
      ...{ heading: heading + Math.PI, speed: 1.4 },
    };
    all.run("step");
  };
  /** The bicycle of blue is built in turns. */
  const built = async (all: All, compile: ReturnType<typeof vi.fn>) => {
    all.run("step");
    await vi.waitFor(() => expect(compile).toHaveBeenCalledOnce());
    await Promise.resolve();
  };

  /** Counts the shapes of a model that are still on the graphics card. */
  function freedOf(root: Object3D) {
    const shapes = new Set<object>();
    root.traverse((one) => {
      if (!(one instanceof Mesh)) return;
      const { geometry } = one as Mesh;
      shapes.add(geometry);
      geometry.addEventListener("dispose", () => shapes.delete(geometry));
    });
    expect(shapes.size).toBeGreaterThan(0);
    return () => shapes.size;
  }

  it("each sits on a model of their own, and both ride at once", async () => {
    const all = await open();
    const blue = join(all);
    all.compile.mockClear();
    await built(all, all.compile);
    all.board(1);
    for (const metres of [30, 5, 3.5, 0.8]) walkTo(all, blue.play, 4, metres);
    expect(blue.taking.borrow).toHaveBeenCalledOnce();
    const [bicycle, at, back] = blue.taking.borrow.mock.calls[0] ?? [];
    expect(at).toMatchObject({ x: all.bike(4).x, z: all.bike(4).z });
    expect(bicycle).not.toBe(all.play.vehicle);
    expect([bicycle?.spec.id, all.play.vehicle.spec.id]).toEqual(["bicycle", "bicycle"]);
    expect([all.shown().riding, all.breakables.standingCars().length]).toEqual([1, 14]);
    // It stands where blue leaves it.
    back?.({ x: 30, z: 60, heading: 0 });
    expect(all.bike(4)).toMatchObject({ x: 30, z: 60, home: false });
  });

  it("nobody takes the bicycle under the other one, and a new rider waits for the model", async () => {
    const all = await open();
    const blue = join(all);
    all.compile.mockClear();
    for (const metres of [30, 5, 3.5, 0.8]) walkTo(all, blue.play, 4, metres);
    expect(blue.taking.borrow).not.toHaveBeenCalled();
    await built(all, all.compile);
    all.board(1);
    for (const metres of [30, 5, 3.5, 0.8]) walkTo(all, blue.play, 1, metres);
    // The next one in the row is free.
    const [, at] = blue.taking.borrow.mock.calls[0] ?? [];
    expect(all.shown().riding).toBe(1);
    expect(Math.hypot((at?.x ?? 0) - all.bike(1).x, (at?.z ?? 0) - all.bike(1).z)).toBeGreaterThan(
      0.3,
    );
  });

  it("a model that does not load comes at a later try, and red rides meanwhile (REQ-080)", async () => {
    const all = await open();
    const blue = join(all);
    const { compile, game } = all;
    const missing = vi.fn();
    Object.assign(game.guard, { missing });
    compile.mockClear();
    compile.mockRejectedValueOnce(new Error("no shader"));
    await built(all, compile);
    await vi.waitFor(() => expect(missing).toHaveBeenCalledOnce());
    expect(missing).toHaveBeenCalledWith("A bicycle to borrow does not load: no shader");
    all.board(1);
    expect(all.shown().riding).toBe(1);
    // The steps up to here are less than a second. It waits for 10 s and does not try in each step.
    all.run("step", 9 * 60);
    await Promise.resolve();
    expect(compile).toHaveBeenCalledOnce();
    all.run("step", 60);
    await vi.waitFor(() => expect(compile).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    for (const metres of [30, 5, 3.5, 0.8]) walkTo(all, blue.play, 4, metres);
    expect(blue.taking.borrow).toHaveBeenCalledOnce();
    expect(missing).toHaveBeenCalledOnce();
  });

  it("an error puts those on foot who ride, and only them (REQ-080)", async () => {
    const all = await open();
    const blue = join(all);
    all.board(1);
    all.parts.breakNext("bicycles to borrow");
    all.run("step");
    expect([all.play.mode, blue.getOff.mock.calls.length]).toEqual([START_MODE, 0]);
  });

  it("an error takes the model of each rider away, whether they ride or not (REQ-080)", async () => {
    const all = await open();
    const [red] = all.compile.mock.calls[0] as unknown as [Object3D];
    join(all);
    all.compile.mockClear();
    await built(all, all.compile);
    const [blue] = all.compile.mock.calls[0] as unknown as [Object3D];
    all.board(1);
    expect(all.play.vehicle.root).toBe(red);
    const freed = [red, blue].map(freedOf);
    all.parts.breakNext("bicycles to borrow");
    all.run("step");
    expect(freed.map((left) => left())).toEqual([0, 0]);
    expect(red.parent).toBeNull();
  });

  it("a model that comes after an error goes at once (REQ-080)", async () => {
    const all = await open();
    join(all);
    all.compile.mockClear();
    let compiled: () => void = () => undefined;
    all.compile.mockReturnValueOnce(new Promise((done) => (compiled = done)));
    await built(all, all.compile);
    const [blue] = all.compile.mock.calls[0] as unknown as [Object3D];
    const left = freedOf(blue);
    all.parts.breakNext("bicycles to borrow");
    all.run("step");
    expect(left()).toBeGreaterThan(0);
    compiled();
    await vi.waitFor(() => expect(left()).toBe(0));
  });

  it("who has a wreck may ride where no new car comes", async () => {
    const all = await open();
    all.play.session = { ...all.play.session, wreck: 1 };
    all.board(1);
    expect(all.play.mode.ground).toBe("walk");
    Object.assign(all.game, { rules: { ...FREE_ROAM, newCarAfterWreck: false } });
    all.board(1);
    expect(all.play.mode).toEqual(RIDE);
  });
});

describe("REQ-101 a car hits a standing bicycle", () => {
  /** Drives into a row and returns the number of the bicycle that falls. */
  function crash({ breakables, bike, shown }: All, index: number) {
    const scene = createBreakScene({
      ...{ breakables, heightAt, pieces: { burst: vi.fn(), tear: vi.fn(), step: vi.fn() } },
      ...{
        setBarrier: vi.fn(),
        setThingPose: vi.fn(),
        setTreePose: vi.fn(),
        setTreeWounds: vi.fn(),
      },
      ...{ removeTrunk: vi.fn(), dust: vi.fn(), sound: vi.fn(), showShoved: vi.fn() },
      ...{ dentShoved: vi.fn(), refreshShadows: vi.fn(), canSee: () => true },
    });
    const { x: middle, z } = bike(index);
    // It touches only the outer one of the row.
    const x = middle + 0.9 * Math.sign(middle - bike(index + 1).x);
    const from = { x, z: z - 6, heading: 0, speed: 12, steerAngle: 0 };
    const { obstacle, contact, car } = collideCar(breakables.grid, from, { ...from, z });
    if (!contact) throw new Error("no hit");
    scene.breaks(obstacle, contact, { ...car, speed: 12 }, 1, redHatchback);
    for (let step = 0; step < 240; step++) scene.step(1 / 60);
    return shown().places.findIndex(({ down }) => down);
  }

  it("lies on its side, takes nobody, and stands at its place again later", async () => {
    const all = await open();
    const { breakables, bike, shown, at, play, run, state } = all;
    // Those that are far from everybody are not solid.
    at(0, 20);
    const hit = crash(all, 0);
    expect(hit).toBe(0);
    expect(bike(hit).down).toBe(true);
    expect(shown().moved).toEqual([hit]);
    expect(breakables.standingCars()).toHaveLength(14);
    expect(breakables.breaks).toMatchObject([{ kind: "bicycle" }]);
    state.strolls = false;
    at(hit, 1);
    expect(play.mode.ground).toBe("walk");
    play.walker = { ...play.walker, x: 1000 };
    run("step", 60);
    expect(bike(hit).down).toBe(true);
    run("step", 301);
    expect(bike(hit)).toMatchObject({ down: false, home: true });
    expect(breakables.standingCars()).toMatchObject([{ x: bike(hit).x, z: bike(hit).z }]);
    // A second hit replaces the first one in the list of what broke.
    expect(crash(all, 0)).toBe(hit);
    expect(breakables.breaks).toHaveLength(1);
  });
});

describe("REQ-101 the picture", () => {
  const mounted = (vehicle: VehicleModel, figure = createCharacter()) => {
    vehicle.place({ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 }, heightAt, 0.2);
    vehicle.mount?.(figure);
    return figure.group.position.clone();
  };

  it("moves the player onto the saddle in a short time, and at once for a calm player", async () => {
    const { play, board } = await open();
    board(1);
    const halfway = mounted(play.vehicle);
    const seated = mounted(play.vehicle);
    expect(mounted(play.vehicle)).toEqual(seated);
    expect(halfway.distanceTo(seated)).toBeGreaterThan(0.2);
    const calm = await open({ calm: true });
    calm.board(1);
    expect(mounted(calm.play.vehicle)).toEqual(mounted(calm.play.vehicle));
  });

  /** Looks from so far (m) south of a bicycle, through the camera of one view. */
  function looks({ run, shown, bike, game }: All) {
    return (away: number, view = soloView(game)) => {
      const { x, z } = bike(4);
      view.camera.position.set(x, GROUND + 1, z + away);
      run("picture", 1, view);
      return shown().drawn;
    };
  }

  it("draws the near ones in full and the far ones simply, and none beyond", async () => {
    const all = await open();
    const look = looks(all);
    all.state.seen = true;
    expect(look(10)).toEqual({ near: 2, far: 8 });
    expect(look(60)).toEqual({ near: 0, far: 10 });
    expect(look(600)).toEqual({ near: 0, far: 0 });
    all.state.seen = false;
    expect(look(10)).toEqual({ near: 0, far: 0 });
    // Its shadow may be in the picture.
    expect(look(3)).toEqual({ near: 2, far: 0 });
  });

  it("draws at most four in full, the nearest ones", async () => {
    const all = await open();
    all.state.seen = true;
    // All five of this shop are within 14 m from here.
    const drawn = looks(all)(-5);
    expect(drawn).toEqual({ near: 4, far: 6 });
  });

  it("REQ-104 keeps what each of two views shows", async () => {
    const all = await open();
    const look = looks(all);
    all.state.seen = true;
    const other = { ...soloView(all.game), camera: new PerspectiveCamera() } as View;
    for (let turn = 0; turn < 2; turn++) {
      expect(look(10)).toEqual({ near: 2, far: 8 });
      expect(look(600, other)).toEqual({ near: 0, far: 0 });
    }
  });

  it("shows a bicycle in its new place, and none under a rider", async () => {
    const all = await open();
    const look = looks(all);
    all.state.seen = true;
    expect(look(10)).toEqual({ near: 2, far: 8 });
    all.board(4);
    expect(look(10)).toEqual({ near: 1, far: 8 });
    all.leaveAt(all.bike(3).x, all.bike(3).z + 6);
    // All ten are there again; from here four of them are near.
    expect(look(0)).toEqual({ near: 4, far: 6 });
  });

  it("goes away after an error, the player is on foot with their own vehicle (REQ-080)", async () => {
    const { board, parts, run, play, own, scene, slots, breakables } = await open();
    expect(scene.children).toHaveLength(1);
    // The simple shape far away has no shadow.
    const [mesh] = scene.children;
    expect(mesh?.children.map(({ castShadow }) => castShadow)).toEqual([true, false]);
    board(1);
    parts.breakNext("bicycles to borrow");
    run("step");
    expect([scene.children.length, slots.size, play.vehicle]).toEqual([0, 0, own]);
    // Beside the bicycle, not in the own vehicle far away.
    expect(play.mode).toEqual(START_MODE);
    expect(play.walker.z).toBeLessThan(10);
    expect(breakables.standingCars()).toEqual([]);
  });

  it("goes away after an error while nobody rides, and the player stays where they are (REQ-080)", async () => {
    const { parts, run, play, own, scene, slots, breakables } = await open();
    const { walker, mode } = play;
    parts.breakNext("bicycles to borrow");
    run("step");
    expect([scene.children.length, slots.size, play.vehicle]).toEqual([0, 0, own]);
    expect([play.walker, play.mode]).toEqual([walker, mode]);
    expect(breakables.standingCars()).toEqual([]);
  });

  it("is not there without the ground of the roads, nor in the scenes of the tests", async () => {
    const { slots } = await open({ roads: false });
    expect(slots.size).toBe(0);
    const add = vi.fn<(name: string, load: () => unknown) => void>();
    bikesToBorrow({ scenes: true, late: { add } } as unknown as Game);
    expect(add).not.toHaveBeenCalled();
    bikesToBorrow(gameOfOne({ late: { add }, world: {}, lanes: undefined }));
    expect(add.mock.calls[0]?.[0]).toBe("bicycles to borrow");
    await add.mock.calls[0]?.[1]();
  });
});
