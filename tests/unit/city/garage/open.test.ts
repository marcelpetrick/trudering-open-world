// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-105: the garage in the game, with the real rules of taking a vehicle, of what is solid and of
// the errors of a part: E at the door, the way out of the tank, and F.
import { Group, type Mesh, type MeshStandardMaterial, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid, isBlocked } from "../../../../src/car/collision";
import { tank } from "../../../../src/car/spec";
import type { Box } from "../../../../src/cars/collision";
import type { GarageHost } from "../../../../src/city/garage/desk";
import { tankGarage } from "../../../../src/city/garage/feature";
import { OLIVE, openGarage } from "../../../../src/city/garage/open";
import { DOOR_REACH, GARAGE, HOUSE, placeAt, TANK_OUT } from "../../../../src/city/garage/site";
import type { Moment, Work } from "../../../../src/game/frame";
import { createLeftCars, createTakeCar } from "../../../../src/game/takeCar";
import type { Player } from "../../../../src/players/player";
import { createBreakables } from "../../../../src/street/breakables";
import { emptyStreetLife, LENS_HEIGHT } from "../../../../src/street/furniture";
import { asVehicle, fakeVehicle, flatGame, GROUND, heightAt } from "../../game/flatGame";
import { fakePlayer, gameOfOne, lawOf } from "../../game/players";

type Shown = NonNullable<Window["__game"]>;
const FRONT = HOUSE.length / 2;
/** Beside the lane of the tank, within the reach of E. */
const BESIDE = placeAt(FRONT + 2, 3.2);
const BEFORE = placeAt(FRONT + 3, 0);
const FAR = placeAt(500, 0);

function setup({ compiled = Promise.resolve() } = {}) {
  const own = asVehicle(Object.assign(fakeVehicle(), { seat: vi.fn() }));
  const breakables = createBreakables({
    ...{
      grid: createCarCollisionGrid([]),
      street: emptyStreetLife(),
      trees: [],
      groundAt: heightAt,
    },
  });
  const others: { traffic: (Box & { speed: number })[] } = { traffic: [] };
  const base = flatGame(
    { bodies: { parked: breakables.standingCars, traffic: () => others.traffic } },
    { vehicle: own },
  );
  const { play } = base;
  const group = new Group();
  group.add(own.root);
  const state = { seat: "walk", held: false, view: {} as Shown };
  const taking = createTakeCar(
    { ...{ ...base, npcs: { now: undefined } }, sight: { canSee: () => false } },
    {
      ...{ on: true, group, breakables, streetLife: undefined, otherShapes: () => 0 },
      ...{ carSpawn: { x: 0, z: 0, heading: 0 }, porch: () => undefined, cancelCall: vi.fn() },
      placeCar: vi.fn(),
      makeOfMenu: () => undefined,
      ...{ who: base, players: [{ play } as Player], left: createLeftCars() },
      police: lawOf({
        ...{ holds: false, tookVehicle: false, empty: () => [], takeAway: vi.fn() },
        ...{ officers: () => [], alarm: vi.fn() },
      }),
      getIn: () => {
        play.mode = { ground: "car", flying: false };
        state.seat = "tank";
      },
    },
  );
  const host: GarageHost = {
    stand: (box) => breakables.standVehicle(box),
    arrive: (vehicle, pose) => {
      taking.arrive(vehicle, pose);
    },
    ...{ desk: undefined, lamp: undefined },
  };
  const slots = new Map<string, Work>();
  const scene = new Group();
  const burst = vi.fn();
  const late: (() => Promise<unknown>)[] = [];
  const game = {
    ...{ play, guard: base.parts, groundAt: heightAt, bodiesNow: base.bodiesNow, scenes: false },
    ...{ audio: { burst }, ear: () => ({ ...play.walker, y: GROUND }), tankGarage: host },
    ...{ seat: () => state.seat, held: () => state.held, place: base.player },
    compile: vi.fn(() => compiled),
    late: { add: (_name: string, load: () => Promise<unknown>) => late.push(load) },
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
  };
  const stand = (spot: { x: number; z: number }) => {
    play.mode = { ground: "walk", flying: false };
    state.seat = "walk";
    play.walker = { ...play.walker, ...spot };
  };
  stand(FAR);
  /** So many seconds of the game, `steps` in each picture. */
  async function run(seconds: number, steps = 1) {
    for (let done = 0; done < Math.round(seconds * 60); done += steps) {
      const work = slots.get("step garage");
      work?.guard?.run(() => {
        work.run({ steps } as Moment);
      }, undefined);
      if (done % 20 === 0) await Promise.resolve();
    }
    await new Promise((next) => setTimeout(next, 0));
  }
  const blockedAt = (along: number, across: number) =>
    isBlocked(
      breakables.grid,
      { ...placeAt(along, across), heading: 0, speed: 0, steerAngle: 0 },
      { length: 0.6, width: 0.6, crushes: false },
    );
  const all = { game: gameOfOne(game), host, state, play, own, scene, group, breakables };
  return {
    ...all,
    ...base.parts,
    taking,
    burst,
    others,
    late,
    slots,
    stand,
    run,
    blockedAt,
    compile: game.compile,
  };
}

function open(options: Parameters<typeof setup>[0] = {}) {
  const all = setup(options);
  openGarage(all.game);
  /** The player walks to the garage; the tank is built in small steps meanwhile. */
  const come = async (spot: { x: number; z: number } = BESIDE) => {
    all.stand(spot);
    await all.run(1);
  };
  const desk = () => {
    if (!all.host.desk) throw new Error("no garage");
    return all.host.desk;
  };
  const now = () => all.state.view.garage;
  return { ...all, come, desk, now };
}

describe("REQ-105 the garage in the game", () => {
  it("stands as one group of two meshes, solid all round, with a lamp for the night", () => {
    const { scene, blockedAt, host, now, breakables } = open();
    expect(scene.children.map(({ name, children }) => [name, children.length])).toEqual([
      ["tank garage", 2],
    ]);
    const places = [
      ...[-3.1, 0, 3.1].flatMap((across) => [[FRONT, across] as const, [-FRONT, across] as const]),
      ...[-3, 0, 3].flatMap((along) => [[along, 3.1] as const, [along, -3.1] as const]),
    ];
    for (const [along, across] of places) expect(blockedAt(along, across)).toBe(true);
    // Whoever walks meets the same walls.
    expect(breakables.standingCars()).toHaveLength(6);
    expect(host.lamp?.y).toBeCloseTo(GROUND + LENS_HEIGHT, 9);
    expect(now()).toEqual({
      ...{ ready: true, phase: "shut", lift: 0, along: -1.49, waits: false, built: false },
    });
  });

  it("offers E on foot within 5 m of the door, and nowhere else", () => {
    const { desk, stand, state, play } = open();
    stand(placeAt(FRONT + DOOR_REACH - 0.01, 0));
    expect(desk().offers()).toBe(true);
    expect(desk().hint(false)).toBe("Press E to open the tank garage");
    expect(desk().hint(true)).toBe("Tap Garage to open the tank garage");
    // While an errand waits for E, the key is not for the garage; a finger has a button for each.
    expect([desk().hint(false, true), desk().hint(true, true)]).toEqual([
      ...["", "Tap Garage to open the tank garage"],
    ]);
    stand(placeAt(FRONT + DOOR_REACH + 0.01, 0));
    expect([desk().offers(), desk().press(), desk().hint(false)]).toEqual([false, false, ""]);
    stand(BESIDE);
    for (const seat of ["pogo", "tank", "fly", "inside", "chute"]) {
      state.seat = seat;
      expect([desk().offers(), desk().press(), desk().hint(false)], seat).toEqual([
        ...[false, false, ""],
      ]);
    }
    state.seat = "walk";
    state.held = true;
    expect([desk().offers(), desk().press()]).toEqual([false, false]);
    state.held = false;
    // The second player asks with a place of their own.
    play.walker = { ...play.walker, ...FAR };
    expect([desk().offers(), desk().offers(BESIDE), desk().offers(FAR)]).toEqual([
      ...[false, true, false],
    ]);
  });

  it("rolls one tank out after two presses in one step, and F drives it", async () => {
    const all = open();
    const { come, desk, run, now, burst, group, taking, play, scene, blockedAt } = all;
    await come();
    expect(now()?.built).toBe(true);
    // Nobody pays for a tank behind a closed door.
    const model = scene.children.find(({ name }) => name === "tank");
    expect(model?.visible).toBe(false);
    const { material } = model?.getObjectByName("paint") as Mesh;
    expect((material as MeshStandardMaterial).color.getHex()).toBe(OLIVE);
    expect([desk().press(), desk().press()]).toEqual([true, false]);
    expect(burst).toHaveBeenCalledExactlyOnceWith("shutter", 1);
    expect([desk().offers(), desk().hint(false)]).toEqual([false, ""]);
    await run(1);
    expect(model?.visible).toBe(true);
    expect(now()).toMatchObject({ phase: "opening" });
    expect(blockedAt(FRONT, 0)).toBe(true);
    await run(3);
    expect(now()?.phase).toBe("rolling");
    // The tank is solid where it is.
    const { along } = now() as { along: number };
    expect(blockedAt(along, 0)).toBe(true);
    await run(12);
    expect(now()).toMatchObject({ phase: "out", lift: 1, along: TANK_OUT });
    expect(blockedAt(FRONT, 0)).toBe(false);
    expect(blockedAt(0, 0)).toBe(false);
    expect([desk().press(), desk().offers()]).toEqual([false, false]);
    await run(10);
    expect(taking.left).toHaveLength(1);
    expect(group.children.filter(({ name }) => name === "tank")).toEqual([model]);
    expect(taking.state.left).toEqual([
      { ...placeAt(TANK_OUT, 0), heading: GARAGE.heading, vehicle: "tank", health: 100 },
    ]);
    // One solid box for it, five for the walls.
    expect(all.breakables.standingCars()).toHaveLength(6);
    all.stand(placeAt(TANK_OUT, 2.6));
    taking.step(1);
    expect(taking.state.offers).toBe("left");
    expect(taking.press()).toBe(true);
    expect([play.vehicle.root, play.vehicle.spec.id]).toEqual([model, "tank"]);
    // Nothing but the walls and the own car holds it on its way to the street.
    let car = play.car;
    for (let along = TANK_OUT; along < 40; along += 0.5) {
      const next = { ...car, ...placeAt(along, 0) };
      expect(isBlocked(all.breakables.grid, next, { ...tank, crushes: false })).toBe(false);
      car = next;
    }
  });

  it("waits for a person or a vehicle on its way, says so, and rolls on when it is free", async () => {
    const { come, desk, run, now, stand, others } = open();
    await come(BEFORE);
    desk().press();
    await run(6);
    expect(now()).toMatchObject({ phase: "rolling", along: -1.49, waits: true });
    expect(desk().hint(false)).toBe("Clear the way: the tank comes out");
    stand(FAR);
    expect(desk().hint(false)).toBe("");
    const car = { ...placeAt(FRONT + 10, 1), heading: 1, halfLength: 2, halfWidth: 1, speed: 0 };
    others.traffic = [car];
    await run(3);
    expect(now()).toMatchObject({ along: -1.49, waits: true });
    // Who stands beside it hears why nothing happens; a car stands in the way.
    stand(BESIDE);
    expect(desk().hint(true)).toBe("Clear the way: the tank comes out");
    others.traffic = [];
    stand(BESIDE);
    await run(4);
    const { along } = now() as { along: number };
    expect(along).toBeGreaterThan(-1);
    stand(placeAt(along + tank.length / 2 + 1.5, 0));
    await run(2);
    expect(now()).toMatchObject({ phase: "rolling", waits: true });
    expect((now() as { along: number }).along - along).toBeLessThan(1.5);
    stand(BESIDE);
    await run(15);
    expect(now()?.phase).toBe("out");
  });

  it("never waits for its own door, also when a slow picture has many steps", async () => {
    const { come, desk, slots, now } = open();
    await come();
    desk().press();
    // Seven steps for each picture: the door is open in the middle of one of them.
    const waited: boolean[] = [];
    while (now()?.phase !== "out") {
      slots.get("step garage")?.run({ steps: 7 } as Moment);
      waited.push(now()?.waits === true);
    }
    expect(waited.length).toBeGreaterThan(50);
    expect(waited).not.toContain(true);
  });

  it("does not wait for the figure of a player who drives: it stands where they got in", async () => {
    const { come, desk, run, now, stand, state } = open();
    await come(BEFORE);
    desk().press();
    state.seat = "hatchback";
    await run(16, 3);
    expect(now()?.phase).toBe("out");
    stand(FAR);
  });

  it("nor for the figure of red, who drives, while blue walks there (REQ-104)", async () => {
    const all = setup();
    const players = [
      ...all.game.players,
      fakePlayer(1, { seat: () => "walk", place: () => BESIDE, play: {} }),
    ];
    openGarage(Object.assign(all.game, { players }));
    all.stand(BEFORE);
    await all.run(1);
    all.host.desk?.press(BESIDE);
    all.state.seat = "hatchback";
    await all.run(16, 3);
    expect(all.state.view.garage?.phase).toBe("out");
  });

  it("opens at once for a press from afar in time, but the tank rolls only when it is built", async () => {
    let done: () => void = () => undefined;
    const { stand, desk, run, now, compile } = open({
      compiled: new Promise((resolve) => (done = resolve)),
    });
    stand(BESIDE);
    desk().press();
    await run(8);
    expect(compile).toHaveBeenCalledOnce();
    expect(now()).toMatchObject({ phase: "opening", lift: 1, built: false });
    done();
    await run(14);
    expect(now()).toMatchObject({ phase: "out", built: true });
  });

  it("builds nothing for a player who is far away", async () => {
    const { run, compile, now } = open();
    await run(5);
    expect(compile).not.toHaveBeenCalled();
    expect(now()?.built).toBe(false);
  });

  it("goes away after errors and leaves nothing solid; the garage closes for a new start (REQ-080)", async () => {
    const all = open();
    const { come, desk, run, now, host, scene, breakables, slots, breakNext, caught } = all;
    await come();
    desk().press();
    await run(5);
    expect(now()?.phase).toBe("rolling");
    breakNext("tank garage");
    await run(0.1);
    // It is there again, closed, with a new tank.
    expect(now()?.phase).toBe("shut");
    expect(breakables.standingCars()).toHaveLength(6);
    await run(1);
    expect(desk().press()).toBe(true);
    await run(16);
    expect([now()?.phase, all.taking.left.length]).toEqual(["out", 1]);
    // The tank belongs to the street now: the next start has an open and empty garage.
    breakNext("tank garage");
    await run(0.1);
    expect([now()?.phase, now()?.lift, all.taking.left.length]).toEqual(["out", 1, 1]);
    expect(breakables.standingCars()).toHaveLength(6);
    breakNext("tank garage");
    const last = host.desk;
    await run(0.1);
    expect([scene.children, slots.size, host.desk, host.lamp]).toEqual([
      [],
      0,
      undefined,
      undefined,
    ]);
    expect(now()).toEqual({
      ...{ ready: false, phase: "shut", lift: 0, along: 0, waits: false, built: false },
    });
    expect([last?.offers(BESIDE), last?.press(BESIDE), last?.hint(false)]).toEqual([
      ...[false, false, ""],
    ]);
    // Only the tank stands there still.
    expect(breakables.standingCars()).toHaveLength(1);
    expect(caught).toEqual([{ part: "tank garage", message: "broken on purpose", count: 3 }]);
  });

  it("throws the half-built tank of an earlier start away", async () => {
    let done: () => void = () => undefined;
    const { stand, run, now, breakNext, scene, compile } = open({
      compiled: new Promise((resolve) => (done = resolve)),
    });
    stand(BESIDE);
    await run(1);
    breakNext("tank garage");
    await run(1);
    expect(compile).toHaveBeenCalledTimes(2);
    done();
    await run(0.5);
    expect(now()?.built).toBe(true);
    expect(scene.children.map(({ name }) => name)).toEqual(["tank garage", "tank"]);
  });
});

describe("REQ-105 the garage as a feature", () => {
  it("loads after the first picture, and not in the scenes of the tests", async () => {
    const { game, late, host } = setup();
    tankGarage({ ...game, scenes: true });
    expect(late).toEqual([]);
    tankGarage(game);
    expect([late.length, host.desk]).toEqual([1, undefined]);
    await late[0]?.();
    expect(host.desk).toBeDefined();
  });
});
