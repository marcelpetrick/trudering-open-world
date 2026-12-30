// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-012, REQ-020, REQ-030, REQ-038, REQ-058, REQ-071, REQ-081: the steps of the player's vehicle in
// the game, in the order that the other parts count on, its sounds, the repair and the chase view.
import { describe, expect, it, vi } from "vitest";
import { createContacts } from "../../../src/car/contact";
import { newPress, pressUnder } from "../../../src/cars/press";
import { createBody } from "../../../src/cars/flight";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { CLEAN_WEAR, FULL_HEALTH, type WearState } from "../../../src/car/damage";
import { scrapeVoice } from "../../../src/car/scrape";
import { newCarSession, WRECK_SECONDS, type CarSession } from "../../../src/car/session";
import { bicycle } from "../../../src/car/bicycleSpec";
import { updateChaseCamera } from "../../../src/car/camera";
import { turnLook } from "../../../src/car/look";
import type { CarInput } from "../../../src/car/physics";
import { redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { GARAGE, placeAt, seenFromHouse, TANK_OUT } from "../../../src/city/garage/site";
import { createDriving, type DrivingGame, type DrivingOptions } from "../../../src/game/driving";
import type { Mode } from "../../../src/game/mode";
import {
  createVehicles,
  type VehiclesGame,
  type VehiclesOptions,
} from "../../../src/game/vehicles";
import type { Play } from "../../../src/game/play";
import { STEP } from "../../../src/game/walker";
import { FREE_ROAM } from "../../../src/modes/rules";
import type { Solids } from "../../../src/plane/solids";
import type { RoadSurface } from "../../../src/roads/height";
import { say } from "../../../src/text/language";
import type { RaceDesk } from "../../../src/race/desk";
import { asVehicle, fakeVehicle, flatGame, GROUND, heightAt } from "./flatGame";
import { lawOf } from "./players";
import { wordsOf } from "../text/lines";

type Touch = Solids["touch"];
const DRIVING: Play["mode"] = { ground: "car", flying: false };
/** In the air, `above` m over the ground. */
const flying = (above: number, climb: number) => ({
  ...{ y: GROUND + above, climb, above, top: above, seconds: 0.5, length: 0 },
});
const SEDAN = { length: 4, width: 1.8, height: 1.4, mass: 1200 };
const HOME = { x: 100, z: 100, heading: 1 };
/** A wall across the way, 10 m ahead. */
const WALL = createCarCollisionGrid([
  [
    [-5, 10],
    [5, 10],
    [5, 12],
    [-5, 12],
  ] as never,
]);

interface Setup {
  readonly spec?: VehicleSpec;
  readonly start?: Partial<Play>;
  readonly session?: Partial<CarSession>;
  readonly speed?: number;
  readonly keys?: readonly string[];
  readonly vehicle?: object;
  readonly people?: object | undefined;
  readonly options?: Partial<Record<keyof DrivingOptions | keyof VehiclesOptions, unknown>>;
  readonly surface?: RoadSurface | "none";
  readonly rules?: Partial<DrivingGame["rules"]>;
}

/** A vehicle at (0, 0) towards +z with the player in it; every part notes when it is called. */
function setup(from: Setup = {}) {
  const order: string[] = [];
  const note = <T>(name: string, answer?: T) =>
    vi.fn<(...given: unknown[]) => T | undefined>(() => {
      order.push(name);
      return answer;
    });
  const vehicle = Object.assign(fakeVehicle(from.spec ?? redHatchback), {
    ...{ panelsComeOff: true, seat: vi.fn(), restore: vi.fn(), ride: note("ride") },
    ...from.vehicle,
  });
  const session = newCarSession({ x: 0, z: 0, heading: 0 });
  const base = flatGame(
    {},
    {
      ...{ vehicle: asVehicle(vehicle), mode: DRIVING },
      session: {
        ...session,
        car: { ...session.car, speed: from.speed ?? 0 },
        ...from.session,
      },
      ...from.start,
    },
  );
  const people = "people" in from ? from.people : { wrecks: [], roofs: () => [] };
  const now = people && {
    ...{ collideCar: vi.fn((car: unknown) => car), overrun: vi.fn(), scatter: vi.fn() },
    ...{ landOn: vi.fn(), harm: vi.fn() },
    ...people,
    simulation: { roofs: () => [], wrecks: [], ...people },
  };
  const patrol = {
    ...{ places: [] as unknown[], boxes: [] as unknown[] },
    ...{ rollOver: vi.fn(), stopCar: vi.fn((): unknown => undefined) },
    takeKnocks: vi.fn((): unknown[] => []),
  };
  const law = {
    ...{ hit: vi.fn(), busy: false, holds: false, out: false, custody: undefined },
    ...{ stopped: false, atTank: undefined as string | undefined },
    ...{ patrol: patrol as typeof patrol | undefined, step: note("police") },
    get places() {
      return patrol.places;
    },
    ...{ part: base.guard.part("police", { off: vi.fn() }), land: vi.fn() },
  };
  const police = lawOf(law);
  const call = { cancel: vi.fn(), drives: vi.fn(() => false), step: note("called") };
  const keys = new Set(from.keys);
  const touch = { stick: { x: 0, y: 0 }, held: new Set<string>() };
  const who = { play: base.play, actions: { pressed: keys, touched: touch } };
  const surface = from.surface ?? "carriageway";
  const drive = vi.fn((wheels: object) => void Object.assign(wheels, { slide: "slide" }));
  const parts = {
    ...{ who, players: [who] },
    ...{ call, police, policeModel: { dent: vi.fn((): unknown => undefined) } },
    posts: { at: vi.fn(), knockByCar: vi.fn() },
    breakables: {
      ...{ grid: createCarCollisionGrid([]), roofs: () => [], shoved: (): unknown[] => [] },
      ...{ drop: vi.fn(), parkedCars: () => [] },
    },
    breaking: { press: vi.fn(), step: note("breaking"), breaks: vi.fn(() => undefined) },
    streetLife: { showShoved: vi.fn(), observeCar: note("trap") as ReturnType<typeof vi.fn> },
    panelDebris: { detach: vi.fn(), shatter: vi.fn(), step: note("debris") },
    scrape: { step: note("scrape") },
    stunts: { land: vi.fn(() => 0), follow: vi.fn(), step: note("tracks"), drive },
    id: 0,
    ...{ effectsPart: { on: true }, jumpNotice: { land: vi.fn() }, notes: { show: vi.fn() } },
    profile: { begin: vi.fn(), end: vi.fn() },
    ...{ home: HOME, carSpawn: HOME, observe: undefined, otherShapes: () => 0 },
    ...{ canStand: () => true, now: () => 1234, showKeys: vi.fn() },
    page: { dispatchEvent: vi.fn(), addEventListener: vi.fn() },
    ...{ readSoftGround: vi.fn(), stepErrands: note("errands") },
    ...{ setFov: vi.fn(), placeCamera: vi.fn(), calm: () => false },
    ...(from.options as object),
  };
  const audio = {
    ...base.audio,
    ...{ update: vi.fn(), scrape: vi.fn(), propeller: vi.fn(), tracks: vi.fn(), squeal: vi.fn() },
    rolling: vi.fn(),
  };
  const solids = {
    prepare: vi.fn(),
    touch: vi.fn<Touch>(() => 0),
    wall: vi.fn<Touch>(() => 0),
  };
  const game = {
    ...base,
    ...{ audio, solids },
    world: {
      ...base.world,
      roads: surface === "none" ? undefined : { surfaceAt: () => surface, groundAt: heightAt },
    },
    npcs: { now, of: (read: (all: unknown) => unknown[]) => (now ? read(now) : []) },
    gameOptions: { current: { carDamage: true } },
    rules: { ...FREE_ROAM, ...from.rules },
  };
  const driving = createDriving(game as unknown as DrivingGame, parts as unknown as DrivingOptions);
  const vehicles = createVehicles(
    game as unknown as VehiclesGame,
    parts as unknown as VehiclesOptions,
  );
  vehicles.join(driving);
  /** The frame runs both parts in each step, and in one pass without a step (src/game/frame.ts). */
  const move = (steps: number, view: Mode = "car") => {
    for (let pass = 0; pass < Math.max(1, steps); pass++) {
      driving.move({ steps: Math.min(1, steps), view });
      vehicles.step({ steps: Math.min(1, steps) });
    }
  };
  return {
    ...{
      ...game,
      ...parts,
      keys,
      touch,
      now,
      patrol,
      vehicle,
      driving,
      vehicles,
      move,
      order,
      audio,
    },
  };
}

const wearOf = (wear: Partial<WearState>) => ({ ...CLEAN_WEAR, ...wear });
const LOOSE = {
  damage: { ...FULL_HEALTH, wear: wearOf({ panels: { frontBumper: { dent: 1, hinge: 0.6 } } }) },
};

describe("a step of the vehicle", () => {
  it("moves it by the keys, and then everybody around it, in this order", () => {
    const all = setup({ keys: ["KeyW"] });
    all.move(2);
    expect(all.play.car.speed).toBeGreaterThan(0);
    const step = ["debris", "scrape", "trap", "ride", "breaking", "tracks", "police", "errands"];
    expect(all.order).toEqual([...step, ...step]);
    expect(all.breaking.step.mock.calls[0]).toEqual([
      STEP,
      expect.objectContaining({ width: redHatchback.width, length: redHatchback.length }),
    ]);
    expect(all.readSoftGround).toHaveBeenCalledTimes(2);
    expect(all.vehicle.place).toHaveBeenCalledTimes(2);
    expect(all.vehicle.place).toHaveBeenLastCalledWith(all.play.car, heightAt, STEP);
    expect(all.vehicle.showDamage).toHaveBeenLastCalledWith(
      ...[all.play.session.damage, STEP, all.driving.events.separation],
    );
    expect(all.vehicle.seat.mock.calls).toEqual([[true], [true]]);
    const named = all.profile.begin.mock.calls.flat();
    expect(named).toEqual(["breakables", "police", "breakables", "police"]);
    expect(all.profile.end.mock.calls.flat().sort()).toEqual(named.sort());
  });

  it("steers by the touch buttons too", () => {
    const { move, play, touch } = setup();
    touch.held.add("accelerate");
    move(3);
    expect(play.car.speed).toBeGreaterThan(0);
  });

  it("draws nothing new without a step, and no part has to be there", () => {
    const bare = setup({
      keys: ["KeyW"],
      people: undefined,
      surface: "none",
      vehicle: { ride: undefined },
      options: {
        ...{ stunts: undefined, streetLife: undefined, policeModel: undefined },
        profile: undefined,
      },
    });
    bare.police.patrol = undefined;
    bare.move(0);
    expect(bare.vehicle.place).not.toHaveBeenCalled();
    expect(bare.vehicle.showDamage).toHaveBeenCalledOnce();
    bare.move(1);
    expect(bare.vehicle.place).toHaveBeenCalledOnce();
    expect(bare.play.car.speed).toBeGreaterThan(0);
  });

  it("REQ-104 asks the police for the case of its own player, and of nobody else", () => {
    const { police, who } = setup();
    expect(new Set(police.of.mock.calls.flat())).toEqual(new Set([who]));
  });

  it("obeys nobody while the police hold the vehicle, or once the player is out (REQ-061)", () => {
    // REQ-099: the countdown of a race.
    const waits = setup({ keys: ["KeyW"] });
    const race = { holds: true };
    waits.play.race = race as RaceDesk;
    waits.move(5);
    expect(waits.play.car.speed).toBe(0);
    race.holds = false;
    waits.move(5);
    expect(waits.play.car.speed).toBeGreaterThan(0);
    const held = setup({ keys: ["KeyW"] });
    held.police.stopped = true;
    held.move(5);
    expect(held.play.car.speed).toBe(0);
    const out = setup({ keys: ["KeyW"], start: { mode: { ground: "walk", flying: false } } });
    out.move(5, "car");
    expect(out.play.car.speed).toBe(0);
  });

  it("drives half as hard off the carriageway (REQ-027)", () => {
    const speed = (surface: RoadSurface) => {
      const { move, play } = setup({ keys: ["KeyW"], surface });
      move(30);
      return play.car.speed;
    };
    expect(speed("other")).toBeLessThan(0.7 * speed("carriageway"));
  });

  it("rolls to a stop without its driver, and the errands step with the walker (REQ-012)", () => {
    const { move, play, order, vehicle, readSoftGround, streetLife } = setup({
      ...{ speed: 5, keys: ["KeyW"] },
      start: { mode: { ground: "walk", flying: false } },
    });
    move(1, "walk");
    expect(play.car.speed).toBeLessThan(5);
    move(300, "walk");
    expect(play.car.speed).toBe(0);
    expect(order).toContain("police");
    expect(order).not.toContain("errands");
    expect(streetLife.observeCar).not.toHaveBeenCalled();
    expect(readSoftGround).not.toHaveBeenCalled();
    expect(vehicle.seat).toHaveBeenLastCalledWith(false);
  });

  it("goes on in the air when the player is out", () => {
    const { move, vehicle, play } = setup({ start: { mode: { ground: "walk", flying: false } } });
    const { session } = play;
    play.session = { ...session, car: { ...session.car, flight: flying(1, 3) } };
    move(1, "walk");
    expect(vehicle.ride).toHaveBeenCalledOnce();
  });

  it("shows no driver while the player stands outside in the arrest scene", () => {
    const { move, police, vehicle } = setup();
    police.out = true;
    move(1);
    expect(vehicle.seat).toHaveBeenLastCalledWith(false);
  });
});

describe("a vehicle that stands", () => {
  const start = { mode: { ground: "walk", flying: false } } as const;

  it("has its loose pieces and everybody around stepped, but no step of its own", () => {
    const { move, order, vehicle } = setup({ start });
    move(1, "walk");
    expect(order).toEqual(["debris", "scrape", "breaking", "tracks", "police"]);
    expect(vehicle.ride).not.toHaveBeenCalled();
    expect(vehicle.place).toHaveBeenCalledOnce();
  });

  it("steps the errands of the airplane, and forgets the walls that it touched", () => {
    const damage = { ...FULL_HEALTH, contacts: new Map([["tree" as const, 5]]) };
    const { move, play, order } = setup({ start, session: { damage } });
    move(1, "fly");
    expect(order).toContain("errands");
    expect(play.session.damage.contacts.size).toBe(0);
    const { damage: kept } = play.session;
    move(1, "fly");
    expect(play.session.damage).toBe(kept);
  });
});

describe("a vehicle that the edge of the map throws back (REQ-102)", () => {
  it("takes its steps from the throw, and everybody else goes on", () => {
    const { move, order, play, police, vehicle } = setup({ keys: ["KeyW"] });
    const step = vi.fn(() => void order.push("thrown"));
    play.toss = { vehicle: { height: 20, step }, figure: undefined };
    move(2);
    const each = ["thrown", "debris", "scrape", "breaking", "tracks", "police", "errands"];
    expect(order).toEqual([...each, ...each]);
    // The keys do nothing, and no wall and no car is asked.
    expect(play.car).toMatchObject({ x: 0, z: 0, speed: 0 });
    expect(police.hit).not.toHaveBeenCalled();
    expect(vehicle.place).toHaveBeenCalledTimes(2);
    // Without a step it stays where it is.
    move(0);
    expect(order).toHaveLength(2 * each.length);
  });

  it("ends the drive of the called car when the player on foot is thrown", () => {
    const { move, call, play } = setup({ start: { mode: { ground: "walk", flying: false } } });
    move(1, "walk");
    expect(call.cancel).not.toHaveBeenCalled();
    play.toss = { vehicle: undefined, figure: {} as never };
    move(1, "walk");
    expect(call.cancel).toHaveBeenCalledOnce();
  });
});

describe("the called car (REQ-071)", () => {
  const start = { mode: { ground: "walk", flying: false } } as const;

  it("has its own steps while the player waits, and everybody else goes on", () => {
    const { move, call, order, vehicle } = setup({ start });
    call.drives.mockReturnValue(true);
    move(2, "walk");
    const step = ["called", "debris", "scrape", "breaking", "tracks", "police"];
    expect(order).toEqual([...step, ...step]);
    expect(vehicle.ride).not.toHaveBeenCalled();
    // The search for a way goes on also without a step.
    move(0, "walk");
    expect(order).toHaveLength(2 * step.length);
    expect(call.drives).toHaveBeenCalledTimes(3);
  });

  it("stops when the player drives, flies, falls or is caught, and when it is a wreck", () => {
    const cancelled = (more: Setup, view: Mode, holds = false) => {
      const { move, call, police } = setup({ start, ...more });
      police.holds = holds;
      move(1, view);
      return call.cancel.mock.calls.length;
    };
    expect(cancelled({}, "walk")).toBe(0);
    expect(cancelled({}, "car")).toBe(1);
    expect(cancelled({}, "fly")).toBe(1);
    expect(cancelled({}, "walk", true)).toBe(1);
    expect(cancelled({ start: { ...start, chute: {} as never } }, "walk")).toBe(1);
    expect(cancelled({ session: { wreck: 1 } }, "walk")).toBe(1);
  });
});

describe("what the vehicle runs into", () => {
  it("dents it, and scene tests see the contact", () => {
    const observe = vi.fn();
    const all = setup({ speed: 15, options: { observe } });
    all.breakables.grid = WALL;
    all.move(60);
    expect(all.vehicle.dent).toHaveBeenCalled();
    expect(all.play.session.damage.health).toBeLessThan(100);
    expect(observe.mock.calls[0]?.[0]).toBe("wall");
  });

  it("is a traffic car: the vehicle stays where that one leaves it room", () => {
    const { move, play, now } = setup({ speed: 5 });
    now?.collideCar.mockImplementation((car) => ({ ...(car as object), z: -1 }));
    move(1);
    expect(play.car.z).toBe(-1);
    expect(now?.overrun).not.toHaveBeenCalled();
  });

  it("is a police car: the way out never leads into a wall", () => {
    const { move, play, patrol, breakables } = setup({ speed: 5 });
    patrol.stopCar.mockImplementation((...[car]: unknown[]) => ({ ...(car as object), z: 0.5 }));
    move(1);
    expect(play.car.z).toBeCloseTo(0.5, 6);
    breakables.grid = WALL;
    patrol.stopCar.mockImplementation((...[car]: unknown[]) => ({ ...(car as object), z: 11 }));
    move(1);
    expect(play.car.z).toBeLessThan(10);
  });

  it("shows on the police car, and its pieces fly", () => {
    const { move, patrol, policeModel, now } = setup({ speed: 5 });
    const knock = { index: 2 };
    patrol.takeKnocks.mockReturnValueOnce([knock]);
    move(1);
    expect(policeModel.dent).toHaveBeenCalledExactlyOnceWith(2, knock);
    expect(now?.scatter).not.toHaveBeenCalled();
    policeModel.dent.mockReturnValue("pieces");
    patrol.takeKnocks.mockReturnValueOnce([knock]);
    move(1);
    expect(now?.scatter).toHaveBeenCalledExactlyOnceWith("pieces");
  });

  it("may be a roof: of a parked car, of the traffic or of the police (REQ-067)", () => {
    const at = { x: 0, z: 0.5, heading: 0, halfLength: 3, halfWidth: 3 };
    const still = {
      ...{ yawRate: 0, lateralAccel: 0, slipAngle: 0, frontSlip: 0, rearSlip: 0 },
      ...{ rearLocked: false, roadSteer: 0, loadShift: 0 },
    };
    const landing = (parked: unknown[], traffic: unknown[], boxes?: unknown[]) => {
      const all = setup({ people: { roofs: () => traffic } });
      all.breakables.roofs = () => parked as never[];
      if (boxes) all.patrol.boxes = boxes;
      else all.police.patrol = undefined;
      const { session } = all.play;
      all.play.session = {
        ...session,
        car: { ...session.car, speed: 9, tyres: still, flight: flying(1.55, -6) },
      };
      const hits: unknown[] = [];
      all.page.dispatchEvent.mockImplementation((event: CustomEvent) => {
        if ((event.detail as { type: string }).type === "roof") hits.push(event.detail);
      });
      all.move(10);
      return hits;
    };
    expect(landing([], [])).toEqual([]);
    const roof = (kind: string, id: number): unknown[] => [
      expect.objectContaining({ roof: expect.objectContaining({ kind, id }) as unknown }),
    ];
    expect(landing([{ ...at, height: 1.5, kind: "parked", id: 4 }], [], [])).toEqual(
      roof("parked", 4),
    );
    expect(landing([], [{ ...at, height: 1.5, kind: "traffic", id: 7 }], [])).toEqual(
      roof("traffic", 7),
    );
    expect(landing([], [], [{ ...at, height: 1.5 }])).toEqual(roof("police", 0));
  });

  it("passes no speed trap where the rules have no police (REQ-104)", () => {
    const { move, streetLife } = setup({ speed: 20, rules: { police: false } });
    move(1);
    expect(streetLife.observeCar).not.toHaveBeenCalled();
  });

  it("is told by the speed trap (REQ-043)", () => {
    const { move, streetLife, notes, play } = setup({ speed: 20 });
    const start = play.car;
    move(1);
    expect(streetLife.observeCar).toHaveBeenCalledExactlyOnceWith(
      ...[start, play.car, 20, 1234, play.car.speed],
    );
    expect(notes.show).not.toHaveBeenCalled();
    streetLife.observeCar.mockReturnValue({ kmh: 72, limit: 50 });
    move(1);
    expect(wordsOf(notes.show)).toEqual([["ticket", say().ticket.speed({ speed: 72, limit: 50 })]]);
  });
});

describe("the tank (REQ-058)", () => {
  it("tells the parts that it crushes, so that it presses cars flat (REQ-082)", () => {
    const { move, breaking, patrol, play } = setup({ spec: tank, speed: 4 });
    move(1);
    expect(breaking.step.mock.calls[0]?.[1]).toMatchObject({ crushes: true });
    expect(patrol.rollOver).toHaveBeenCalledOnce();
    expect(play.car.speed).toBeGreaterThan(0);
  });

  it("rolls on where no police car is there", () => {
    const all = setup({ spec: tank, speed: 4 });
    all.police.patrol = undefined;
    all.move(1);
    expect(all.patrol.rollOver).not.toHaveBeenCalled();
    expect(all.play.car.speed).toBeGreaterThan(0);
  });

  it("stands on the cars under it, turns its gun, and they crunch", () => {
    const press = newPress(1);
    const under = { x: 0, z: 0, heading: 0 };
    const aim = vi.fn();
    const all = setup({ spec: tank, vehicle: { aim } });
    all.breakables.shoved = () => [
      { body: createBody({ ...under, speed: 0 }, SEDAN, GROUND), press },
    ];
    all.driving.place(0);
    expect(all.audio.crash).not.toHaveBeenCalled();
    for (const x of [0, 1.4, -1.4]) pressUnder(press, under, { x, z: 0, heading: 0 });
    all.driving.place(0.5);
    expect(all.audio.crash.mock.calls).toEqual([["metal", 0.9]]);
    const [, ground, seconds] = all.vehicle.place.mock.calls[1] as [
      unknown,
      (x: number, z: number) => number,
      number,
    ];
    expect(ground).not.toBe(heightAt);
    expect(ground(30, 30)).toBe(GROUND);
    expect(seconds).toBe(0.5);
    expect(aim).toHaveBeenLastCalledWith(all.play.car, all.breakables.grid, 0.5);
  });
});

describe("the wheels", () => {
  const BENT = { damage: { ...FULL_HEALTH, wear: wearOf({ wheels: { frontLeft: 0.6 } }) } };
  const turn = (2 * Math.PI * redHatchback.wheelRadius) / STEP;

  it("thump once in each turn while one is bent", () => {
    const { move, audio } = setup({ session: BENT, speed: 0.6 * turn, keys: ["KeyW"] });
    move(1);
    expect(audio.wheelThump).not.toHaveBeenCalled();
    move(1);
    expect(audio.wheelThump).toHaveBeenCalledExactlyOnceWith(0.6);
  });

  it("are silent when they are whole, on tracks and in the air", () => {
    const thumps = (more: Setup) => {
      const { move, audio } = setup({ speed: 1.1 * turn, ...more });
      move(1);
      return audio.wheelThump.mock.calls.length;
    };
    expect(thumps({ session: {} })).toBe(0);
    const flight = flying(5, 9);
    const { car } = newCarSession({ x: 0, z: 0, heading: 0 });
    expect(thumps({ session: { ...BENT, car: { ...car, speed: 1.1 * turn } } })).toBe(1);
    expect(thumps({ session: { ...BENT, car: { ...car, speed: 1.1 * turn, flight } } })).toBe(0);
    expect(thumps({ session: BENT, spec: { ...redHatchback, tracks: true } as never })).toBe(0);
  });

  it("do not turn at the rear while the handbrake locks them", () => {
    const damage = { ...FULL_HEALTH, wear: wearOf({ wheels: { rearLeft: 0.6 } }) };
    const count = (keys: string[]) => {
      const { move, audio } = setup({ session: { damage }, speed: 14, keys });
      move(20);
      return audio.wheelThump.mock.calls.length;
    };
    expect(count([])).toBeGreaterThan(1);
    expect(count(["Space"])).toBeLessThan(count([]));
  });

  it("begin at 0 again with a fresh vehicle, which has full health and may roll", () => {
    const { driving, play, vehicle, move, audio } = setup({ session: BENT, speed: 0.6 * turn });
    move(1);
    driving.reset({ x: 7, z: 8, heading: 1 }, 3);
    expect(play.car).toMatchObject({ x: 7, z: 8, heading: 1, speed: 3 });
    expect(play.session.damage).toEqual(FULL_HEALTH);
    expect(vehicle.repair).toHaveBeenCalledOnce();
    play.session = { ...play.session, ...BENT, car: { ...play.car, speed: 0.6 * turn } };
    move(1);
    expect(audio.wheelThump).not.toHaveBeenCalled();
    driving.reset({ x: 1, z: 2, heading: 0 });
    expect(play.car.speed).toBe(0);
  });
});

describe("a loose bumper (REQ-038)", () => {
  const sources = ({ scrape }: ReturnType<typeof setup>) =>
    (scrape.step.mock.calls.at(-1)?.[1] as { surface: RoadSurface }[]).map((one) => one.surface);

  it("throws sparks by the ground under it, and is heard until it is off or mended", () => {
    const all = setup({ session: LOOSE, speed: 10 });
    all.move(1);
    expect(all.scrape.step.mock.calls[0]?.[0]).toBe(STEP);
    expect(sources(all)).toEqual(["carriageway"]);
    all.driving.sound({ steps: 1, view: "car" });
    expect(all.audio.scrape).toHaveBeenLastCalledWith(
      scrapeVoice(all.play.car.speed, "carriageway"),
    );
    all.play.session = { ...all.play.session, damage: FULL_HEALTH };
    all.move(1);
    expect(sources(all)).toEqual([]);
    all.driving.sound({ steps: 1, view: "car" });
    expect(all.audio.scrape).toHaveBeenLastCalledWith(scrapeVoice(0, "other"));
  });

  it("is on asphalt where no road is known", () => {
    const all = setup({ session: LOOSE, speed: 10, surface: "none" });
    all.move(1);
    expect(sources(all)).toEqual(["carriageway"]);
  });

  it("drags neither in the air, nor on a wreck, nor on a vehicle that keeps its panels", () => {
    const { car } = newCarSession({ x: 0, z: 0, heading: 0 });
    const flight = flying(5, 9);
    for (const more of [
      { session: { ...LOOSE, car: { ...car, flight } } },
      { session: { ...LOOSE, wreck: 1 } },
      { session: LOOSE, vehicle: { panelsComeOff: false } },
    ]) {
      const all = setup(more);
      all.move(1);
      expect(sources(all)).toEqual([]);
    }
  });
});

describe("tracks on soft ground (REQ-081)", () => {
  /** A hit car that rolls on its wheels at 1 m/s. */
  const rolling = (more: object = {}) =>
    Object.assign(createBody({ x: 5, z: 6, heading: 0.5, speed: 1 }, SEDAN, GROUND), more);
  const follows = (wrecks: unknown[]) => {
    const { move, stunts } = setup({ people: { wrecks } });
    move(1);
    return stunts.follow.mock.calls;
  };

  it("come from the police cars, each with its number", () => {
    const pose = { x: 1, z: 2, heading: 3 };
    const { move, patrol, stunts } = setup();
    patrol.places = [undefined, pose];
    move(1);
    expect(stunts.follow.mock.calls).toEqual([[1, pose]]);
  });

  it("come from hit cars that roll on their wheels, with numbers after those of the police", () => {
    const at = { x: 5, z: 6, heading: expect.closeTo(0.5, 6) as number };
    expect(
      follows([
        { id: 3, body: rolling() },
        { id: -2, body: rolling() },
      ]),
    ).toEqual([
      [13, at],
      [-2, at],
    ]);
  });

  it("do not come from cars that stand, lie on their side, or are in the air", () => {
    expect(follows([{ id: 1, body: rolling({ vx: 0.3, vz: 0 }) }])).toEqual([]);
    expect(follows([{ id: 1, body: rolling({ vx: 0.31, vz: 0 }) }])).toHaveLength(1);
    expect(follows([{ id: 1, body: rolling({ face: "side" }) }])).toEqual([]);
    const height = GROUND + SEDAN.height / 2;
    expect(follows([{ id: 1, body: rolling({ y: height + 0.13 }) }])).toEqual([]);
    expect(follows([{ id: 1, body: rolling({ y: height + 0.11 }) }])).toHaveLength(1);
  });
});

describe("two players, each with a driving of their own (REQ-104)", () => {
  /** Red drives at 12 m/s towards blue, who stands 5 m ahead; `turned`: blue is first in the list. */
  function ram(turned: boolean) {
    const red = setup({ speed: 12 });
    const { car } = newCarSession({ x: 0.3, z: 5, heading: 0 });
    const walks = { mode: { ground: "walk", flying: false } } as const;
    const blue = setup({ session: { car }, start: walks, options: { id: 1 } });
    const both = turned ? [blue, red] : [red, blue];
    const city = createVehicles(
      red as unknown as VehiclesGame,
      { ...red, page: { addEventListener: vi.fn() } } as unknown as VehiclesOptions,
    );
    for (const { driving } of both) city.join(driving);
    city.meet(createContacts({ grid: () => createCarCollisionGrid([]), contains: () => true }));
    red.order.length = 0;
    for (let step = 0; step < 60; step++) {
      for (const one of both) one.driving.move({ steps: 1, view: one === red ? "car" : "walk" });
      city.step({ steps: 1 });
    }
    return { red, blue };
  }

  it("a hit shoves the one that stands and dents both, and the city has one step", () => {
    const { red, blue } = ram(false);
    expect(blue.play.car.z).toBeGreaterThan(5.5);
    expect(red.play.car.z).toBeLessThan(blue.play.car.z - 3.5);
    for (const { play, vehicle } of [red, blue]) {
      expect(play.session.damage.health).toBeLessThan(100);
      expect(vehicle.dent).toHaveBeenCalledOnce();
    }
    expect(red.play.session.damage.health).toBe(blue.play.session.damage.health);
    for (const { step } of [red.breaking, red.police]) expect(step).toHaveBeenCalledTimes(60);
    expect(blue.breaking.step).not.toHaveBeenCalled();
    // Each has wheels of its own for the marks.
    const wheels = red.stunts.drive.mock.calls[0]?.[0];
    expect(wheels).toMatchObject({ first: 0 });
    expect(blue.stunts.drive.mock.calls[0]?.[0]).toMatchObject({ first: 4 });
  });

  it("the order of the list changes nothing", () => {
    const [one, other] = [ram(false), ram(true)];
    expect(other.red.play.session).toEqual(one.red.play.session);
    expect(other.blue.play.session).toEqual(one.blue.play.session);
  });
});

describe("a wreck (REQ-020)", () => {
  it("meets nobody, and a new vehicle stands at the start after its time", () => {
    const all = setup({ session: { wreck: WRECK_SECONDS - 2.4 * STEP } });
    all.move(1);
    expect(all.now?.collideCar).not.toHaveBeenCalled();
    expect(all.patrol.stopCar).not.toHaveBeenCalled();
    expect(all.streetLife.observeCar).not.toHaveBeenCalled();
    expect(all.vehicle.seat).toHaveBeenLastCalledWith(false);
    all.move(2);
    expect(all.play.car).toMatchObject(HOME);
    expect(all.driving.events.respawns).toBe(1);
    // The step that brings it is no step of the old car past the trap.
    expect(all.streetLife.observeCar).toHaveBeenCalledTimes(1);
  });

  it("waits while the player stands on the start", () => {
    const all = setup({ session: { wreck: WRECK_SECONDS } });
    all.play.walker = { ...all.play.walker, x: HOME.x, z: HOME.z };
    all.move(1, "walk");
    expect(all.driving.events.respawns).toBe(0);
    all.play.walker = { ...all.play.walker, x: 0 };
    all.move(1, "walk");
    expect(all.driving.events.respawns).toBe(1);
  });

  it("stays for good where the rules bring no new car, and the player goes on by foot (REQ-104)", () => {
    const rules = { newCarAfterWreck: false };
    const all = setup({ speed: 15, session: { damage: { ...FULL_HEALTH, health: 1 } }, rules });
    all.breakables.grid = WALL;
    all.move(60);
    expect(all.setMode).toHaveBeenCalledExactlyOnceWith({ ground: "walk", flying: false });
    const { x, z } = all.play.car;
    for (let i = 0; i < 2 * WRECK_SECONDS; i++) all.move(60, "walk");
    expect(all.driving.events.respawns).toBe(0);
    expect(all.play.session.wreck).toBeGreaterThan(WRECK_SECONDS);
    expect(all.play.car).toMatchObject({ x, z });
  });
});

describe("the sounds of the vehicle", () => {
  it("follow the keys on frames that step it", () => {
    const { driving, audio, move } = setup({ keys: ["KeyW"], speed: 5, surface: "other" });
    expect(driving.driving).toBe(false);
    driving.sound({ steps: 0, view: "car" });
    expect(driving.driving).toBe(true);
    for (const sound of [audio.update, audio.scrape, audio.tracks, audio.squeal])
      expect(sound).not.toHaveBeenCalled();
    expect(audio.propeller).toHaveBeenCalledExactlyOnceWith(undefined);
    driving.sound({ steps: 2, view: "car" });
    expect(audio.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ throttle: 1, speed: 5, surface: "other", handbrake: false }),
      2 * STEP,
    );
    expect(audio.squeal).toHaveBeenLastCalledWith(undefined);
    move(1);
    driving.sound({ steps: 1, view: "car" });
    expect(audio.squeal).toHaveBeenLastCalledWith("slide");
  });

  it("have the brakes on while the police hold it, or while another view shows", () => {
    const { driving, audio, police } = setup({ keys: ["KeyW"], speed: 5, surface: "none" });
    driving.sound({ steps: 1, view: "walk" });
    expect(audio.update.mock.calls[0]?.[0]).toMatchObject({ throttle: 0, handbrake: true });
    police.stopped = true;
    driving.sound({ steps: 1, view: "car" });
    expect(audio.update.mock.calls[1]?.[0]).toMatchObject({ throttle: 0, handbrake: true });
  });

  it("are off when the player is out, and the propeller has its own", () => {
    const plane = { power: 0.7 };
    const { driving, audio } = setup({ start: { flight: { plane } as never } });
    driving.sound({ steps: 1, view: "fly" });
    expect(driving.driving).toBe(false);
    expect(audio.propeller).toHaveBeenCalledExactlyOnceWith(0.7);
    expect(audio.update).not.toHaveBeenCalled();
    expect(audio.tracks).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(audio.squeal).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("have the tracks of a tank, and no slide after an error in the effects (REQ-080)", () => {
    const all = setup({ spec: tank, speed: 4 });
    all.driving.track();
    all.effectsPart.on = false;
    all.driving.sound({ steps: 1, view: "car" });
    expect(all.audio.tracks).toHaveBeenCalledExactlyOnceWith(4);
    expect(all.audio.squeal).toHaveBeenCalledExactlyOnceWith(undefined);
    const bare = setup({ options: { stunts: undefined } });
    bare.driving.sound({ steps: 1, view: "car" });
    expect(bare.audio.squeal).toHaveBeenCalledExactlyOnceWith(undefined);
  });
});

describe("the bicycle (REQ-093)", () => {
  it("rolls with the sound of its tyres and no engine; a car has none of its own", () => {
    const bike = setup({ spec: bicycle, speed: 5, surface: "carriageway" });
    bike.driving.sound({ steps: 1, view: "car" });
    const [[noise]] = bike.audio.rolling.mock.calls as [[{ gain: number }]];
    expect(noise.gain).toBeGreaterThan(0);
    const car = setup({ speed: 5, surface: "carriageway" });
    car.driving.sound({ steps: 1, view: "car" });
    expect(car.audio.rolling).toHaveBeenCalledExactlyOnceWith(undefined);
    const out = setup({ spec: bicycle, start: { mode: { ground: "walk", flying: false } } });
    out.driving.sound({ steps: 1, view: "walk" });
    expect(out.audio.rolling).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("drives as the vehicle makes of the keys", () => {
    const wish = vi.fn((input: object) => ({ ...input, throttle: 0 }));
    const { move, play } = setup({ keys: ["KeyW"], vehicle: { wish } });
    move(10);
    expect(wish.mock.calls[0]).toEqual([expect.objectContaining({ throttle: 1 }), 0]);
    expect(play.car.speed).toBe(0);
  });

  it("takes no harm, so there is nothing to repair", () => {
    const session = { damage: { ...FULL_HEALTH, health: 50 } };
    const { driving } = setup({ spec: bicycle, session, keys: ["KeyR"] });
    driving.repair({ seconds: 1, view: "car" });
    expect([driving.canBreak(), driving.repairing]).toEqual([false, false]);
    expect(setup().driving.canBreak()).toBe(true);
  });
});

describe("the boost (REQ-085)", () => {
  const boosted = (gas = false) => ({
    ...{ gas, reading: { share: 1, state: "ready" } as const },
    step: vi.fn((_car: unknown, input: CarInput) => ({ ...input, boost: true })),
  });

  it("goes into each step at the wheel, and the vehicle is faster by it", () => {
    const boost = boosted();
    const { move, play } = setup({ keys: ["KeyW"], start: { boost } });
    const { car } = play;
    move(1);
    expect(boost.step.mock.calls).toEqual([[car, expect.objectContaining({ throttle: 1 })]]);
    move(29);
    expect(boost.step).toHaveBeenCalledTimes(30);
    const plain = setup({ keys: ["KeyW"] });
    plain.move(30);
    expect(play.car.speed).toBeGreaterThan(2 * plain.play.car.speed);
  });

  it("asks about what the vehicle makes of the keys", () => {
    const boost = boosted();
    const wish = (input: object) => ({ ...input, throttle: 0 });
    const { move } = setup({ keys: ["KeyW"], start: { boost }, vehicle: { wish } });
    move(1);
    expect(boost.step.mock.calls[0]?.[1].throttle).toBe(0);
  });

  it("has no step in another view, where a vehicle only rolls on", () => {
    const boost = boosted();
    const { move } = setup({
      ...{ speed: 5, keys: ["KeyW"] },
      start: { boost, mode: { ground: "walk", flying: false } },
    });
    move(3, "walk");
    expect(boost.step).not.toHaveBeenCalled();
  });

  it("counts its touch button as full gas, for the engine sound too", () => {
    const { move, play, driving, audio, touch } = setup({ start: { boost: boosted(true) } });
    move(3);
    expect(play.car.speed).toBeGreaterThan(0);
    driving.sound({ steps: 1, view: "car" });
    expect(audio.update.mock.calls[0]?.[0]).toMatchObject({ throttle: 1 });
    expect(touch.held.size).toBe(0);
    const back = setup({ speed: -5, start: { boost: boosted(true) } });
    back.driving.sound({ steps: 1, view: "car" });
    expect(back.audio.update.mock.calls[0]?.[0]).toMatchObject({ throttle: 0, brake: 1 });
  });
});

describe("the repair (REQ-030)", () => {
  const HURT = { damage: { ...FULL_HEALTH, health: 50 } };

  it("gives 100 points in 3 s while R is held, and keeps the rest of a point", () => {
    const { driving, play, vehicle } = setup({ session: HURT, keys: ["KeyR"] });
    driving.repair({ seconds: 0.02, view: "car" });
    expect([play.session.damage.health, driving.repairing]).toEqual([50, true]);
    expect(vehicle.restore).not.toHaveBeenCalled();
    driving.repair({ seconds: 0.02, view: "car" });
    expect(play.session.damage.health).toBe(51);
    expect(vehicle.restore).toHaveBeenCalledExactlyOnceWith(1 / 50);
  });

  it("does not work without the key, far away, under the parachute, in an arrest or on a wreck", () => {
    const works = (more: Setup, view: Mode = "car", busy = false) => {
      const { driving, police } = setup({ session: HURT, keys: ["KeyR"], ...more });
      police.busy = busy;
      driving.repair({ seconds: 1, view });
      return driving.repairing;
    };
    expect(works({})).toBe(true);
    expect(works({ keys: [] })).toBe(false);
    expect(works({}, "walk")).toBe(false);
    expect(works({}, "car", true)).toBe(false);
    expect(works({ start: { chute: {} as never } })).toBe(false);
    expect(works({ session: { ...HURT, wreck: 1 } })).toBe(false);
    // REQ-104: a mode without repairs.
    expect(works({ rules: { repair: false } })).toBe(false);
  });
});

describe("the chase view", () => {
  it("stands behind the vehicle, widens with its speed and goes on from the last picture", () => {
    const { driving, play, setFov, placeCamera, vehicle } = setup();
    vehicle.root.position.y = GROUND;
    driving.chase({ seconds: 0.1 });
    const still = play.chase;
    expect(still?.position.z).toBeLessThan(play.car.z);
    expect(setFov).toHaveBeenCalledExactlyOnceWith(still?.fov);
    expect(placeCamera).toHaveBeenCalledExactlyOnceWith({
      eye: still?.position,
      target: still?.lookAt,
    });
    play.session = { ...play.session, car: { ...play.car, speed: 40 } };
    driving.chase({ seconds: 0.1 });
    expect(play.chase?.fov).toBeGreaterThan(still?.fov as number);
    // One slow picture does not jump to the wide view.
    const jumped = setup();
    jumped.play.session = play.session;
    jumped.driving.chase({ seconds: 0.1 });
    expect(play.chase?.position).not.toEqual(jumped.play.chase?.position);
  });

  /** The last place of the camera, seen from the car: how far ahead it stands. */
  const ahead = (placeCamera: ReturnType<typeof vi.fn>) =>
    (placeCamera.mock.lastCall as [{ eye: { z: number } }])[0].eye.z;

  it("is that of the chase camera to the last bit while nobody looks (REQ-061)", () => {
    const { driving, move, play, keys, placeCamera, setFov, vehicle } = setup();
    let before: Play["chase"];
    // Away, a drift to the left, reverse, and a stop; the pictures come at three speeds.
    const ways = [["KeyW"], ["KeyW", "KeyA"], ["KeyW", "KeyA", "Space"], ["KeyD"], ["KeyS"], []];
    let farthest = 0;
    for (let picture = 0; picture < 900; picture++) {
      keys.clear();
      for (const key of ways[Math.floor(picture / 150)] as string[]) keys.add(key);
      const steps = 1 + (picture % 3);
      move(steps);
      const seconds = steps * STEP;
      driving.chase({ seconds });
      const { car, vehicle: drawn } = play;
      before = updateChaseCamera(car, vehicle.root.position.y, seconds, before, drawn.spec);
      expect(placeCamera).toHaveBeenLastCalledWith({ eye: before.position, target: before.lookAt });
      expect(setFov).toHaveBeenLastCalledWith(before.fov);
      farthest = Math.max(farthest, Math.hypot(car.x, car.z));
    }
    expect(farthest).toBeGreaterThan(50);
  });

  it("goes by what the rules make of the vehicle (REQ-104)", () => {
    const chase = vi.fn<DrivingGame["rules"]["chase"]>(({ maxSpeed, camera }) => ({
      maxSpeed,
      camera: { ...camera, distance: 2 * camera.distance, height: camera.height + 1 },
    }));
    const [plain, other] = [setup(), setup({ rules: { chase } })];
    for (const { driving } of [plain, other]) driving.chase({ seconds: 0.1 });
    expect(chase).toHaveBeenCalledExactlyOnceWith(other.play.vehicle.spec);
    const [a, b] = [plain, other].map(({ play }) => play.chase?.position);
    expect(b?.y).toBeCloseTo((a?.y ?? 0) + 1, 9);
    expect(b?.z).toBeCloseTo(2 * (a?.z ?? 0), 9);
  });

  it("stands before the garage behind a tank there, and nowhere else (REQ-105)", () => {
    const seen = (spec: VehicleSpec, place: { x: number; z: number }) => {
      const session = newCarSession({ ...place, heading: GARAGE.heading });
      const { driving, play, placeCamera, vehicle } = setup({ spec, session });
      driving.chase({ seconds: 0 });
      const usual = updateChaseCamera(play.car, vehicle.root.position.y, 0, undefined, spec);
      // The usual view goes on behind it: the next picture starts from there.
      expect(play.chase).toMatchObject(usual);
      const [view] = placeCamera.mock.lastCall as [{ eye: object; target: object }];
      return { view, usual: { eye: usual.position, target: usual.lookAt } };
    };
    const door = placeAt(TANK_OUT, 0);
    const { view, usual } = seen(tank, door);
    expect(seenFromHouse(usual.eye).along).toBeLessThan(0);
    expect(seenFromHouse(view.eye as typeof usual.eye).along).toBeCloseTo(6.3, 9);
    for (const other of [seen(redHatchback, door), seen(tank, placeAt(60, 0))])
      expect(other.view).toEqual(other.usual);
  });

  it("looks round the vehicle after a drag, and goes on behind it from the same place (REQ-061)", () => {
    const { driving, play, placeCamera, solids } = setup();
    driving.chase({ seconds: 0.1 });
    // Without a look nobody asks for walls: the view is that of before.
    expect(solids.prepare).not.toHaveBeenCalled();
    const still = play.chase as NonNullable<Play["chase"]>;
    play.chase = { ...still, look: turnLook(still.look, Math.PI, 0) };
    driving.chase({ seconds: 0.1 });
    expect(ahead(placeCamera)).toBeCloseTo(6, 9);
    expect(play.chase.position).toEqual(still.position);
    expect(solids.prepare).toHaveBeenCalledWith(0, 0);
    // A wall right before the car: the camera stays over it.
    solids.wall.mockImplementation((_x, _y, z) => (z > 3 ? 1 : 0));
    for (let picture = 0; picture < 20; picture++) driving.chase({ seconds: 0.1 });
    expect(ahead(placeCamera)).toBeGreaterThan(2.5);
    expect(ahead(placeCamera)).toBeLessThanOrEqual(3);
    expect(solids.touch).not.toHaveBeenCalled();
  });

  it("sorts the houses for a look that goes only up, as it asks for walls too (REQ-061)", () => {
    const { driving, play, solids } = setup();
    driving.chase({ seconds: 0.1 });
    const still = play.chase as NonNullable<Play["chase"]>;
    play.chase = { ...still, look: turnLook(still.look, 0, 0.3) };
    driving.chase({ seconds: 0.1 });
    expect(solids.wall).toHaveBeenCalled();
    expect(solids.prepare).toHaveBeenCalledWith(0, 0);
  });

  it("looks back while Q is held, at once with reduced motion", () => {
    const { driving, placeCamera, keys } = setup({ options: { calm: () => true } });
    keys.add("KeyQ");
    driving.chase({ seconds: 0.1 });
    expect(ahead(placeCamera)).toBeCloseTo(6, 9);
    keys.clear();
    driving.chase({ seconds: 0.1 });
    expect(ahead(placeCamera)).toBeCloseTo(-6, 9);
  });

  it("goes to a side without leaves while an officer runs to the tank (REQ-095)", () => {
    const { driving, police, placeCamera, solids } = setup({
      spec: tank,
      options: { calm: () => true },
    });
    // A crown behind the tank.
    solids.touch.mockImplementation((_x, _y, z) => (z < -8 ? 1 : 0));
    const at = (state: string | undefined) => {
      Object.assign(police, { atTank: state });
      driving.chase({ seconds: 0.1 });
      return ahead(placeCamera);
    };
    expect(at(undefined)).toBeCloseTo(-12, 9);
    const free = at("run");
    expect(free).toBeGreaterThanOrEqual(-8);
    // It stays there up to the arrest scene, and asks only once.
    const { length } = solids.touch.mock.calls;
    expect(at("pull")).toBe(free);
    expect(solids.touch.mock.calls).toHaveLength(length);
    // The tank drives clear, and the officer goes back.
    expect(at("back")).toBeCloseTo(-12, 9);
  });
});
