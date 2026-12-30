// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051, REQ-061, REQ-080: the police in the game: a chase and an arrest from the first hit to the
// free player, and an error in the middle of it.
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { createFigurePose } from "../../../src/character/pose";
import { tank } from "../../../src/car/spec";
import type { Body } from "../../../src/game/bodies";
import { START_MODE } from "../../../src/game/mode";
import type { Play } from "../../../src/game/play";
import { STEP } from "../../../src/game/walker";
import { RESTARTS } from "../../../src/guard/parts";
import { SCENE, type Player3D } from "../../../src/police/arrest";
import { VIEW } from "../../../src/police/arrestView";
import type { PicnicSite } from "../../../src/picnic/placement";
import type { CheckNews, ChecksView, Motorist } from "../../../src/police/checks/checks";
import type { PolicePose } from "../../../src/police/drive";
import type { GrabState } from "../../../src/police/grab";
import { createPoliceScene, type OfficerView, type PoliceParts } from "../../../src/police/scene";
import { asVehicle, fakeVehicle, flatGame, GROUND } from "../game/flatGame";
import { lone, policeOfOne, type LoneView } from "./alone";

const AHEAD: PolicePose = { x: 0, z: 6.5, heading: 0, speed: 0, y: GROUND };
const FAR: PolicePose = { x: 0, z: 30, heading: 0, speed: 0, y: GROUND };
const DRIVING: Partial<Play> = { mode: { ground: "car", flying: false } };

interface Setup {
  readonly more?: Parameters<typeof flatGame>[0];
  readonly start?: Partial<Play>;
  readonly poses?: readonly PolicePose[];
  readonly squad?: boolean;
  readonly solid?: boolean;
  /** Called when the scene looks for its view, after it has looked for its room. */
  readonly prepare?: () => void;
}

/** The scene with two police cars that stand where the test has them. */
function setup({
  more,
  start = DRIVING,
  poses = [FAR, AHEAD],
  squad = true,
  solid,
  prepare,
}: Setup = {}) {
  const game = flatGame(more, start);
  const alarm = vi.fn();
  const wreckRoom = vi.fn(() => true);
  const overrun = vi.fn();
  const now = { simulation: { alarm, wreckRoom }, overrun };
  const options = { policeChases: true, arrestScene: true };
  const rules = { police: true, question: true };
  const cars = { step: vi.fn(), poses };
  cars.step.mockImplementation((phase: string) => (phase === "idle" ? [undefined] : cars.poses));
  const begin = vi.fn();
  const stage = { group: new Group(), update: vi.fn(), officers: ["officer"] };
  const model = { update: vi.fn(), clear: vi.fn() };
  const banner = { show: vi.fn() };
  const watched = vi.fn();
  const level = vi.fn(() => 0.5);
  const knock = vi.fn();
  const dismount = vi.fn();
  const canSee = () => true;
  const everybody = () => [{ x: 3, z: 40 }];
  const npcs = {
    part: game.guard.part("people", { off: () => undefined }),
    ...{ now, cars: () => [], everybody },
  };
  const parts = squad && {
    squad: { step: cars.step, begin, leave: vi.fn(), stall: vi.fn(), wanted: 2, warmUp: vi.fn() },
    ...{ model, stage, banner },
  };
  const city = createPoliceScene(
    {
      ...game,
      ...{ npcs, level, knock, dismount, watch: watched, sight: { canSee } },
      solids: { prepare: prepare ?? vi.fn(), touch: () => (solid ? 1 : 0) },
      ...{ gameOptions: { current: options }, rules },
    } as never,
    (parts || {}) as unknown as PoliceParts,
  );
  const police = policeOfOne(city);
  /** Four hits: the chase begins with the next step. */
  const alert = () => {
    for (const id of [1, 2, 3, 4]) police.hit("traffic", id);
  };
  /** Steps until something is true; the number of steps. */
  const until = (done: () => boolean, most = 3000) => {
    for (let step = 1; step <= most; step++) {
      police.step();
      if (done()) return step;
    }
    throw new Error("it never came");
  };
  return {
    ...{ ...game, police, alarm, options, cars, stage, model, banner, watched, level, knock },
    ...{ dismount, canSee, everybody, alert, until, begin, npcs, wreckRoom, overrun, rules },
  };
}

describe("REQ-104 the case of each player", () => {
  it("is for the first player what the police of the city do, at every moment", () => {
    const { police, play, alert, until } = setup();
    const own = police.of({ play });
    expect(own.stopped).toBe(false);
    alert();
    until(() => police.patrol?.held === true);
    expect([own.stopped, own.holds]).toEqual([true, true]);
  });

  it("is none for anybody else: nothing holds them, and what they do starts no chase", () => {
    const { police, play, until, alert } = setup();
    const other = police.of({ play: { ...play } });
    for (const id of [1, 2, 3, 4]) other.hit("traffic", id);
    other.alarm();
    other.land(0, 9);
    other.takeAway(0);
    expect(police.patrol?.phase).toBe("idle");
    alert();
    until(() => police.holds);
    expect([other.holds, other.busy, other.stopped, other.out, other.tookVehicle]).toEqual(
      new Array(5).fill(false),
    );
    expect([other.atTank, other.custody]).toEqual([undefined, undefined]);
    expect([other.empty(), other.officers()]).toEqual([[], []]);
  });

  it("chases nobody where the rules have no police", () => {
    const { police, alert, rules } = setup();
    rules.police = false;
    alert();
    police.step();
    police.alarm();
    expect(police.patrol?.phase).toBe("idle");
    rules.police = true;
    police.alarm();
    expect(police.patrol?.phase).toBe("chasing");
  });

  it("holds nobody without the lanes of the streets", () => {
    const { police } = setup({ squad: false });
    expect(police.stopped).toBe(false);
  });
});

describe("REQ-051 the chase in the game", () => {
  it("begins with the fourth hit in the vehicle, and not on foot", () => {
    const { police, alert, play } = setup();
    for (const id of [1, 2, 3]) police.hit("traffic", id);
    expect(police.patrol?.phase).toBe("idle");
    police.hit("parked", 1);
    expect(police.patrol?.phase).toBe("chasing");
    const other = setup({ start: { mode: START_MODE } });
    other.alert();
    expect(other.police.patrol?.phase).toBe("idle");
    expect(play.mode.ground).toBe("car");
    alert();
    expect(police.patrol?.phase).toBe("chasing");
  });

  it("tells the police cars where the player and everybody else are", () => {
    const box = { x: 9, z: 9, heading: 0, halfLength: 2, halfWidth: 1, speed: 0 };
    const { police, alert, cars, canSee } = setup({ more: { bodies: { traffic: () => [box] } } });
    alert();
    police.step();
    const [phase, view] = cars.step.mock.calls.at(-1) as [string, Record<string, unknown>];
    expect(phase).toBe("chasing");
    expect(view).toMatchObject({ player: { x: 0, z: 0 }, longer: 0, canSee });
    // The own vehicle and the traffic; the person stands in the way too.
    expect(view.boxes).toHaveLength(2);
    expect(view.people).toHaveLength(1);
  });

  it("shows the cars, the banner and the siren, the nearest car first", () => {
    const { police, alert, model, banner, audio, camera } = setup();
    police.step();
    police.draw({ ticks: 2 });
    expect(police.drawn).toEqual([]);
    expect(banner.show).toHaveBeenLastCalledWith("idle", undefined);
    expect(audio.siren.mock.lastCall).toEqual([]);
    alert();
    police.step();
    police.draw({ ticks: 2 });
    expect(police.drawn).toEqual([AHEAD, FAR]);
    expect(model.update).toHaveBeenLastCalledWith(
      ...[[FAR, AHEAD], [camera.position], expect.any(Function), 2 * STEP],
    );
    const [, , flashes] = model.update.mock.lastCall as [unknown, unknown, (i: number) => boolean];
    expect(flashes(0)).toBe(true);
    expect(banner.show).toHaveBeenLastCalledWith("chasing", undefined);
    // The two nearest cars.
    expect(audio.siren).toHaveBeenLastCalledWith(6.5, 30);
  });

  it("knocks over the posts that a police car runs into (REQ-041)", () => {
    const post = { point: [1, 2], normal: [0, -1], impactSpeed: 5 } as const;
    const pose = { ...FAR, heading: Math.PI / 2, post } as unknown as PolicePose;
    const { police, alert, knock } = setup({ poses: [AHEAD, pose] });
    alert();
    police.step();
    expect(knock).toHaveBeenCalledOnce();
    const [point, normal, push, travel] = knock.mock.calls[0] as unknown[];
    expect([point, normal, push]).toEqual([post.point, post.normal, 5]);
    expect((travel as number[])[0]).toBeCloseTo(1, 9);
  });

  it("is not there without the lanes of the streets", () => {
    const { police, alert, audio } = setup({ squad: false });
    alert();
    police.step();
    police.draw({ ticks: 1 });
    expect(police.show({ rest: 0, ticks: 1 })).toEqual([]);
    expect([police.patrol, police.custody, police.busy, police.holds]).toEqual([
      ...[undefined, undefined, false, false],
    ]);
    expect(audio.siren).not.toHaveBeenCalled();
  });

  it("without the lanes an error of the police only shows the player again (REQ-080)", () => {
    const { police, parts, figure, audio } = setup({
      squad: false,
      start: { mode: START_MODE },
    });
    figure.visible = false;
    parts.breakNext("police");
    police.step();
    expect([figure.visible, police.patrol, police.part.on]).toEqual([true, undefined, true]);
    expect(audio.siren.mock.calls).toEqual([[undefined]]);
  });
});

describe("REQ-061 the player rams a police car", () => {
  /** The red car runs into the police car ahead at 50 km/h. */
  const RED = { x: 0, z: 2.5, heading: 0, speed: 14 };
  const rammed = (of: Setup = {}) => {
    const all = setup(of);
    all.alert();
    all.police.step();
    return all;
  };

  it("it is one of the wrecks when there is room, and the player reads that more come", () => {
    const { police, overrun, banner } = rammed();
    expect(police.patrol?.stopCar(RED)).toBeUndefined();
    expect(overrun.mock.calls).toEqual([[[AHEAD]]]);
    police.draw({ ticks: 2 });
    expect(banner.show).toHaveBeenLastCalledWith("chasing", "more");
  });

  it("asks for the room before each one, and leaves the wrecks alone without it", () => {
    const { police, wreckRoom, overrun } = rammed({ poses: [AHEAD, { ...AHEAD, x: 1.9 }] });
    wreckRoom.mockReturnValueOnce(true).mockReturnValueOnce(false);
    police.patrol?.rollOver({ ...RED, z: 3 }, tank);
    expect(wreckRoom).toHaveBeenCalledTimes(2);
    expect(overrun.mock.calls).toEqual([[[AHEAD]]]);
    expect(police.patrol?.incidents).toBe(2);
  });

  it("stops at it when there are no wrecks at all, or when their part breaks", () => {
    const none = rammed();
    Object.assign(none.npcs, { now: undefined });
    expect(none.police.patrol?.stopCar(RED)).toBeDefined();
    const broken = rammed();
    broken.overrun.mockImplementation(() => {
      throw new Error("broken");
    });
    expect(broken.police.patrol?.stopCar(RED)).toBeDefined();
    expect(broken.police.patrol?.phase).toBe("chasing");
  });

  it("counts a landing on it", () => {
    const { police } = rammed();
    police.land(1, 5);
    expect(police.patrol?.incidents).toBe(1);
    const none = setup({ squad: false });
    expect(() => {
      none.police.land(1, 5);
    }).not.toThrow();
  });
});

describe("REQ-094 the speed checks in the chase", () => {
  const PARKED: PolicePose = { x: 40, z: 0, heading: 0, speed: 0, y: GROUND };
  const TICKET = { kmh: 61, limit: 50, site: 0 };
  /** Speed checks that say what the test wants, and note what they are told. */
  function withChecks(of: Setup = {}) {
    const all = setup(of);
    const told: LoneView[] = [];
    const checks = {
      car: PARKED as PolicePose | undefined,
      news: undefined as Omit<CheckNews, "who"> | undefined,
      step: (view: ChecksView) => {
        told.push(lone(view));
        const { who } = view.players[0] as Motorist;
        return checks.news ? [{ who, ...checks.news }] : [];
      },
      takeCar: vi.fn(() => {
        checks.car = undefined;
        return { pose: PARKED, at: { x: 40, z: 0, ref: 0, at: 0 }, shift: -2.8 };
      }),
      flash: () => 0.4,
      clear: vi.fn(),
    };
    const detach = all.police.attach(checks);
    const now = () => told.at(-1) as LoneView;
    return { ...all, checks, detach, told, now };
  }

  it("are told where the vehicle is and was, and what stands in the streets", () => {
    const box = { x: 9, z: 9, heading: 0, halfLength: 2, halfWidth: 1, speed: 0 };
    const all = withChecks({ more: { bodies: { traffic: () => [box], police: () => [box] } } });
    const { police, play, now, everybody, camera, canSee } = all;
    police.step();
    const before = play.car;
    play.session = { ...play.session, car: { ...before, z: 0.5, speed: 20 } };
    police.step();
    expect(now().driven).toEqual({
      ...{ x: 0, z: 0.5, heading: 0, speed: 20 },
      ...{ halfLength: 2.05, halfWidth: expect.any(Number) as number, from: before },
    });
    expect(now()).toMatchObject({ phase: "idle", eye: camera.position, canSee });
    // The traffic once; neither the own vehicle nor the parked patrol car.
    expect(now().vehicles()).toEqual([box]);
    expect(now().people()).toEqual(everybody());
  });

  it("hear whether a dead car has the place of their patrol car", () => {
    const { police, checks, cars, now } = withChecks();
    checks.car = undefined;
    police.step();
    expect(now().hasPlace).toBe(true);
    // The chase is over, and the player still looks at a dead car.
    const dead = { ...FAR, dead: true };
    cars.step.mockReturnValue([...Array.from({ length: 9 }, () => undefined), dead]);
    police.step();
    police.step();
    expect(now()).toMatchObject({ phase: "idle", hasPlace: false });
    cars.step.mockReturnValue([dead]);
    police.step();
    police.step();
    expect(now()).toMatchObject({ phase: "idle", hasPlace: true });
  });

  it("have a car that the player can take, and an officer who sees it (REQ-098)", () => {
    const { police, checks, options } = withChecks();
    const at = { x: 44, z: 3 };
    Object.assign(checks, { officer: () => at });
    police.step();
    const [car, ...more] = police.empty();
    expect(car?.box).toMatchObject({ x: 40, z: 0, halfLength: 2.05 });
    expect(more).toEqual([]);
    // The parked car is no police car of a chase: nobody sits in it.
    expect(police.officers()).toEqual([at]);
    police.takeAway(car?.slot ?? NaN);
    expect([checks.car, police.empty()]).toEqual([undefined, []]);
    options.policeChases = false;
    police.alarm();
    expect(police.patrol?.phase).toBe("idle");
    options.policeChases = true;
    police.alarm();
    expect(police.patrol?.phase).toBe("chasing");
  });

  it("a mistake in the search for empty police cars leaves none to take (REQ-080)", () => {
    const { police, checks } = withChecks();
    police.step();
    expect(police.empty()).toHaveLength(1);
    Object.defineProperty(checks, "car", {
      get: () => {
        throw new Error("broken");
      },
    });
    expect(police.empty()).toEqual([]);
  });

  it("without the lanes of the streets there is no police car to take (REQ-098)", () => {
    const { police } = setup({ squad: false });
    police.takeAway(1);
    police.alarm();
    expect([police.empty(), police.officers(), police.patrol]).toEqual([[], [], undefined]);
  });

  it("measure nobody on foot, in the air or in a wreck; the left vehicle can touch the camera", () => {
    const { police, play, now } = withChecks();
    const { session } = play;
    play.session = { ...session, car: { ...play.car, flight: { above: 1 } as never } };
    police.step();
    expect(now().driven).toBeUndefined();
    play.session = { ...session, wreck: 3 };
    police.step();
    expect(now().driven).toBeUndefined();
    play.session = session;
    play.mode = START_MODE;
    police.step();
    expect(now().driven).toBeUndefined();
    expect(now().vehicles()).toMatchObject([{ x: 0, z: 0, halfLength: 2.05 }]);
  });

  it("start a chase with a ticket in the same step, from the place of the parked car", () => {
    const { police, checks, cars, begin, model, options, now } = withChecks();
    police.step();
    police.draw({ ticks: 1 });
    expect((model.update.mock.lastCall as unknown[][])[0]?.at(-1)).toBe(PARKED);
    expect(police.drawn).toEqual([]);
    checks.news = { ticket: TICKET, felled: false };
    options.policeChases = false;
    police.step();
    expect([police.patrol?.phase, begin.mock.calls]).toEqual(["idle", []]);
    options.policeChases = true;
    police.step();
    expect(cars.step.mock.lastCall?.[0]).toBe("chasing");
    expect(begin).toHaveBeenCalledExactlyOnceWith(checks.takeCar.mock.results[0]?.value);
    checks.news = undefined;
    police.step();
    // The police cars can touch the camera too.
    expect(now().phase).toBe("chasing");
    expect(now().vehicles()).toMatchObject([{ z: 30 }, { z: 6.5 }]);
  });

  it("count a speed camera that the player knocks over as one hit", () => {
    const { police, checks } = withChecks();
    checks.news = { ticket: undefined, felled: true };
    police.step();
    expect([police.patrol?.phase, police.patrol?.hits]).toEqual(["idle", 1]);
  });

  it("know where an officer has room, and look once in each step", () => {
    const bodies = vi.fn(() => []);
    const { police } = withChecks({ more: { bodies: { traffic: bodies } } });
    police.step();
    bodies.mockClear();
    expect([police.free(20, 20, 0), police.free(20, 21, 0), police.free(0, 0, 0)]).toEqual([
      ...[true, true, false],
    ]);
    expect(bodies).toHaveBeenCalledOnce();
    police.step();
    police.free(20, 20, 0);
    expect(bodies).toHaveBeenCalledTimes(2);
  });

  it("flash the screen, end with an error of the police, and can go", () => {
    const { police, checks, parts, detach, told } = withChecks();
    expect(police.flash).toBe(0.4);
    expect(police.officer).toBe("officer");
    parts.breakNext("police");
    police.step();
    expect(checks.clear).toHaveBeenCalledOnce();
    // The next life of the police has them again.
    police.step();
    expect(police.patrol?.places.at(-1)).toBe(PARKED);
    const steps = told.length;
    detach();
    police.step();
    expect([told.length, police.flash, police.patrol?.boxes]).toEqual([steps, 0, []]);
    expect(setup({ squad: false }).police.officer).toBeUndefined();
  });
});

describe("REQ-095 an officer at a tank in the game", () => {
  const TANK: Partial<Play> = { ...DRIVING, vehicle: asVehicle(fakeVehicle(tank)) };
  const BESIDE: PolicePose = { x: 8, z: 0, heading: 0, speed: 0, y: GROUND };
  /** An officer who does what the test wants, and notes what they are told. */
  function withOfficer(of: Setup = {}) {
    const all = setup({ start: TANK, poses: [undefined as never, BESIDE], ...of });
    const at = { x: 2.3, z: 0.6, heading: -Math.PI / 2 };
    const told: { view: OfficerView; chased: boolean }[] = [];
    const officer = {
      state: "watch" as GrabState,
      from: 1 as number | undefined,
      holds: undefined as number | undefined,
      answer: "on" as "on" | "done" | undefined,
      step: vi.fn((view: OfficerView, chased: boolean) => {
        told.push({ view, chased });
        return officer.answer;
      }),
      drawOfficer: vi.fn(() =>
        officer.state === "watch"
          ? undefined
          : ({ ...at, y: GROUND, shown: true, pose: createFigurePose() } as unknown as Player3D),
      ),
      release: vi.fn(() => (officer.state = "back")),
      reset: vi.fn(() => (officer.state = "watch")),
    };
    const detach = all.police.attachOfficer(() => officer);
    /** The officer stands at the hull and has the player. */
    const grab = () => {
      officer.state = "pull";
      officer.answer = "done";
      all.police.step();
      officer.answer = undefined;
    };
    const drive = (z: number, more: object = {}) => {
      all.play.session = { ...all.play.session, car: { ...all.play.car, z, ...more } };
    };
    return { ...all, officer, told, at, detach, grab, drive };
  }

  it("hears of a tank in a chase only: its way on the ground, and who is around", () => {
    const box = { x: 9, z: 9, heading: 0, halfLength: 2, halfWidth: 1, speed: 0 };
    const { police, alert, told, officer, canSee, drive, cars } = withOfficer({
      more: { bodies: { traffic: () => [box] } },
    });
    police.step();
    expect([told, officer.reset.mock.calls.length > 0]).toEqual([[], true]);
    expect(police.atTank).toBeUndefined();
    alert();
    police.step();
    // The pedal is held against a wall: the tracks run at 5 m/s, and the tank turns a little.
    drive(0.05, { speed: 5, heading: 0.01 });
    police.step();
    const { view, chased } = told.at(-1) as (typeof told)[number];
    expect(chased).toBe(true);
    expect(view).toMatchObject({ tank: { z: 0.05, speed: 5 }, canSee });
    expect(view.yawRate).toBeCloseTo(0.6, 9);
    expect(view.vehicles).toEqual([box]);
    expect(view.cars).toEqual([undefined, BESIDE]);
    // The police see the speed over the ground.
    const [, seen] = cars.step.mock.lastCall as [string, { player: { speed: number } }];
    expect(seen.player.speed).toBeCloseTo(3, 9);
    drive(0.02, { speed: -5 });
    police.step();
    const [, back] = cars.step.mock.lastCall as [string, { player: { speed: number } }];
    expect(back.player.speed).toBeCloseTo(-1.8, 9);
  });

  it("leaves an empty car that the player can take; the other one stays theirs (REQ-098)", () => {
    const { police, alert, officer, at } = withOfficer({ poses: [FAR, BESIDE] });
    alert();
    police.step();
    expect(police.empty()).toEqual([]);
    officer.state = "run";
    expect(police.empty()).toMatchObject([{ slot: 1, box: { x: 8, z: 0 } }]);
    expect(police.officers()).toContainEqual(expect.objectContaining({ x: at.x, z: at.z }));
  });

  it("is not for the other vehicles, whose rule stays as it was", () => {
    const { police, alert, officer, cars, drive } = withOfficer({ start: DRIVING });
    alert();
    drive(0, { speed: 5 });
    police.step();
    expect(officer.step).not.toHaveBeenCalled();
    const [, seen] = cars.step.mock.lastCall as [string, { player: { speed: number } }];
    expect(seen.player.speed).toBe(5);
  });

  it("a dead police car sends nobody, and the car of the officer waits", () => {
    const dead: PolicePose = { ...BESIDE, x: -8, dead: true };
    const { police, alert, officer, told, cars } = withOfficer({ poses: [dead, BESIDE] });
    alert();
    police.step();
    officer.holds = 1;
    police.step();
    expect(told.at(-1)?.view.cars).toEqual([undefined, BESIDE]);
    expect(cars.step.mock.lastCall?.[3]).toBe(1);
  });

  it("is seen on the way, and the police cars and the traffic mind them", () => {
    const { police, alert, officer, stage, cars, at, figure } = withOfficer();
    alert();
    police.step();
    figure.visible = false;
    expect(police.show({ rest: 0, ticks: 1 })).toEqual([]);
    expect(stage.update).not.toHaveBeenCalled();
    officer.state = "run";
    expect(police.atTank).toBe("run");
    police.step();
    const [, seen] = cars.step.mock.lastCall as [string, { people: readonly { x: number }[] }];
    expect(seen.people).toHaveLength(2);
    expect(seen.people.some(({ x }) => x === at.x)).toBe(true);
    expect(police.show({ rest: STEP / 2, ticks: 6 })).toEqual([
      { ...at, speed: 0, halfLength: 0.35, halfWidth: 0.35 },
    ]);
    expect(officer.drawOfficer).toHaveBeenLastCalledWith(0.5);
    expect(stage.update.mock.lastCall).toMatchObject([[at], undefined, 6 * STEP]);
    // The player still sits in the tank.
    expect(figure.visible).toBe(false);
    officer.state = "watch";
    expect(police.show({ rest: 0, ticks: 7 })).toEqual([]);
    expect(stage.update.mock.lastCall).toEqual([[], undefined, 7 * STEP]);
    police.show({ rest: 0, ticks: 8 });
    expect(stage.update).toHaveBeenCalledTimes(2);
  });

  it("pulls the player out: one catch, and they are the first officer of the scene", () => {
    const { police, alert, grab, officer, banner, at, until, play } = withOfficer();
    alert();
    police.step();
    expect(police.patrol?.phase).toBe("chasing");
    grab();
    expect([police.patrol?.phase, police.arrest.running]).toEqual(["caught", true]);
    expect(officer.reset).toHaveBeenCalled();
    expect(officer.state).toBe("watch");
    expect(police.arrest.officers[0]).toMatchObject({ x: at.x, z: at.z, shown: true });
    const { x = 0, z = 0 } = police.custody?.place ?? {};
    expect(Math.hypot(x - at.x, z - at.z)).toBeCloseTo(0.85, 9);
    // The figure sits in the tank until they have pulled.
    until(() => police.out);
    expect(police.arrest.seconds).toBeCloseTo(SCENE.pull + STEP, 1);
    police.draw({ ticks: 1 });
    expect(banner.show).toHaveBeenLastCalledWith("caught", "tank");
    until(() => police.arrest.seconds > 3.1);
    police.draw({ ticks: 1 });
    expect(banner.show).toHaveBeenLastCalledWith("caught", undefined);
    until(() => police.patrol?.phase !== "caught");
    expect([police.patrol?.phase, police.busy, play.mode.ground]).toEqual([
      ...["leaving", false, "walk"],
    ]);
  });

  it("pulls the player out also when no police car is left: the camera looks at the player only", () => {
    const { police, alert, grab, cars, watched } = withOfficer();
    alert();
    police.step();
    cars.poses = [undefined as never, { ...BESIDE, dead: true }];
    grab();
    expect([police.patrol?.pose, police.arrest.running]).toEqual([undefined, true]);
    police.watch();
    const [{ target }] = watched.mock.calls[0] as [{ target: { x: number; z: number } }];
    expect(target).toMatchObject({ x: police.custody?.place?.x, z: police.custody?.place?.z });
  });

  it("without the scene they wait at the hull for the 5 s, and then go back", () => {
    const { police, alert, grab, officer, options, told, until } = withOfficer();
    options.arrestScene = false;
    alert();
    police.step();
    grab();
    const heard = told.length;
    until(() => police.patrol?.phase === "leaving");
    expect([told.length, officer.state, officer.release.mock.calls.length]).toEqual([
      ...[heard, "pull", 0],
    ]);
    police.step();
    expect([officer.release.mock.calls.length, told.at(-1)?.chased]).toEqual([1, false]);
    officer.state = "watch";
    police.step();
    expect(told).toHaveLength(heard + 1);
  });

  it("says nothing of a pull when the chases go off in that step", () => {
    const { police, alert, grab, options, banner } = withOfficer();
    alert();
    police.step();
    options.policeChases = false;
    grab();
    police.draw({ ticks: 1 });
    expect(banner.show).toHaveBeenLastCalledWith("idle", undefined);
  });

  it("they go back when the player is caught without them, or leaves", () => {
    const { police, alert, officer, options, told, play, at } = withOfficer();
    options.arrestScene = false;
    alert();
    police.step();
    officer.state = "run";
    play.mode = START_MODE;
    police.step();
    expect([police.patrol?.phase, told.at(-1)?.chased]).toEqual(["caught", false]);
    police.step();
    expect(told.at(-1)?.chased).toBe(false);
    expect(officer.release).toHaveBeenCalled();
    // With the scene the same officer takes part, and pulls nobody.
    const other = withOfficer();
    other.alert();
    other.police.step();
    other.officer.state = "run";
    other.play.mode = START_MODE;
    other.until(() => other.police.arrest.running);
    expect(other.police.arrest.officers[0]).toMatchObject({ x: at.x, z: at.z });
    other.police.step();
    expect(other.officer.state).toBe("watch");
  });

  it("an officer still in the door is not outside yet", () => {
    const car = { x: 8, z: 0, heading: 0, halfLength: 2.3, halfWidth: 0.9, speed: 0 };
    const { police, alert, officer, at, play } = withOfficer({
      more: { bodies: { police: () => [car] } },
    });
    alert();
    police.step();
    officer.state = "door";
    officer.drawOfficer.mockReturnValue({ ...at, x: 7.5, shown: true } as unknown as Player3D);
    play.mode = START_MODE;
    play.walker = { ...play.walker, x: 5, z: 5 };
    police.step();
    expect(police.arrest.running).toBe(true);
    expect(police.arrest.officers[0]?.shown).toBe(false);
  });

  it("is away after an error of the police, and can leave the game", () => {
    const { police, alert, officer, parts, detach, told } = withOfficer();
    alert();
    police.step();
    officer.state = "run";
    parts.breakNext("police");
    police.step();
    expect(officer.state).toBe("watch");
    detach();
    const heard = told.length;
    alert();
    police.step();
    expect([told.length, police.show({ rest: 0, ticks: 1 })]).toEqual([heard, []]);
  });
});

/** A chase up to the first step of the arrest scene. */
function caught(of: Setup = {}) {
  const all = setup(of);
  all.alert();
  all.until(() => all.police.arrest.running);
  return all;
}

/** The police hold the player, who has left the vehicle; the police car still rolls. */
function heldOnFoot() {
  const rolling = { ...AHEAD, speed: 0.21 };
  const all = setup({ poses: [rolling] });
  all.alert();
  all.until(() => all.police.busy);
  all.play.mode = START_MODE;
  all.cars.poses = [AHEAD];
  return all;
}

describe("REQ-100 the question after a catch in the chase", () => {
  function withQuiz(of: Setup = {}) {
    const all = setup(of);
    const quiz = {
      ...{ open: false, still: false, away: false, impounded: false, reset: vi.fn() },
      ask: vi.fn(() => void (quiz.open = quiz.still = true)),
    };
    const detach = all.police.attachQuiz(quiz, all);
    return { ...all, quiz, detach };
  }

  it.each([true, false])("comes once, when the player is free (arrest scene %s)", (scene) => {
    const { police, options, alert, quiz, until } = withQuiz();
    options.arrestScene = scene;
    alert();
    until(() => police.patrol?.phase === "caught");
    police.step();
    expect(quiz.ask).not.toHaveBeenCalled();
    until(() => police.patrol?.phase === "leaving");
    expect(quiz.ask).toHaveBeenCalledOnce();
    expect([police.asks, police.busy, police.holds]).toEqual([true, true, true]);
    for (let step = 0; step < 100; step++) police.step();
    expect(quiz.ask).toHaveBeenCalledOnce();
    quiz.still = false;
    expect([police.asks, police.busy, police.holds]).toEqual([false, true, true]);
    quiz.open = false;
    expect([police.busy, police.holds]).toEqual([false, false]);
  });

  it("does not come when the player turns the chases off in the hold", () => {
    const { police, options, alert, quiz, until } = withQuiz();
    options.arrestScene = false;
    alert();
    until(() => police.patrol?.phase === "caught");
    options.policeChases = false;
    police.step();
    expect([police.patrol?.phase, quiz.ask.mock.calls.length]).toEqual(["idle", 0]);
  });

  it("tells who asks for the vehicle, and goes with an error of the police", () => {
    const { police, parts, quiz, detach } = withQuiz();
    expect([police.tookVehicle, police.impounded]).toEqual([false, false]);
    Object.assign(quiz, { away: true, impounded: true });
    expect([police.tookVehicle, police.impounded]).toEqual([true, true]);
    parts.breakNext("police");
    police.step();
    expect(quiz.reset).toHaveBeenCalledOnce();
    detach();
    expect([police.asks, police.tookVehicle, police.impounded]).toEqual([false, false, false]);
  });
});

describe("REQ-061 the arrest scene in the game", () => {
  it("begins when everybody stands: the engine stops, and nobody but the police acts", () => {
    const { police, audio, play } = caught();
    expect([police.busy, police.holds, police.out]).toEqual([true, true, false]);
    expect(audio.setMode.mock.calls).toEqual([["walk"]]);
    expect(play.mode.ground).toBe("car");
    expect(police.custody?.place).toBeDefined();
  });

  it("waits while the police car still rolls", () => {
    const rolling = { ...AHEAD, speed: 0.21 };
    const all = setup({ poses: [rolling] });
    all.alert();
    all.until(() => all.police.busy);
    all.police.step();
    expect(all.police.arrest.running).toBe(false);
    all.cars.poses = [{ ...rolling, speed: 0.19 }];
    all.police.step();
    all.police.step();
    expect(all.police.arrest.running).toBe(true);
  });

  it("has the camera of the scene, up to the picture in which it ends", () => {
    const { police, watched, until } = caught();
    police.watch();
    expect(watched).toHaveBeenCalledOnce();
    const [view] = watched.mock.calls[0] as [{ eye: { y: number }; target: { y: number } }];
    expect(view.target.y).toBeCloseTo(GROUND + VIEW.target, 9);
    expect(police.films).toBe(true);
    until(() => !police.busy);
    police.watch();
    // Nobody shows up before the camera in the last picture of the scene.
    expect(police.films).toBe(true);
    police.watch();
    expect(watched).toHaveBeenCalledTimes(2);
    expect(police.films).toBe(false);
  });

  it("has no camera any more after an error of the police (REQ-080)", () => {
    const { police } = caught();
    police.watch();
    police.part.run(() => {
      throw new Error("broken");
    }, undefined);
    expect(police.films).toBe(false);
  });

  it("looks from above when no side is free", () => {
    const { police, watched } = caught({ solid: true });
    police.watch();
    const [{ eye }] = watched.mock.calls[0] as [{ eye: { y: number } }];
    expect(eye.y).toBeCloseTo(GROUND + VIEW.above, 9);
  });

  it.each([
    ["over a low thing", 0.1, VIEW.target + VIEW.rise * VIEW.distances[0]],
    ["from above, as a thing without a height is as high as a car", undefined, VIEW.above],
  ])("looks %s", (_, height, above) => {
    const things: Body[] = [];
    const wide = { x: 0, z: 0, heading: 0, speed: 0, halfLength: 20, halfWidth: 20 };
    const { police, watched } = caught({
      more: { bodies: { traffic: () => things } },
      prepare: () => things.push(height === undefined ? wide : { ...wide, height }),
    });
    police.watch();
    const [{ eye }] = watched.mock.calls[0] as [{ eye: { y: number } }];
    expect(eye.y).toBeCloseTo(GROUND + above, 9);
  });

  it("moves the figure and the officers, whom the traffic and the people see", () => {
    const { police, figure, stage, until } = caught();
    figure.visible = false;
    until(() => police.out);
    expect(police.arrest.seconds).toBeGreaterThan(SCENE.figureOut);
    until(() => police.arrest.seconds > 2);
    const cast = police.show({ rest: STEP / 2, ticks: 3 });
    const { arrested } = police;
    if (!arrested) throw new Error("no figure");
    expect(figure.visible).toBe(true);
    expect(figure.position.toArray()).toEqual([arrested.x, arrested.y, arrested.z]);
    expect(figure.rotation.y).toBe(arrested.heading);
    // Two officers of the car ahead, and the figure as the last one.
    expect(cast).toHaveLength(3);
    expect(cast.at(-1)).toEqual({
      ...{ x: arrested.x, z: arrested.z, heading: arrested.heading },
      ...{ speed: 0, halfLength: 0.35, halfWidth: 0.35 },
    });
    expect(stage.update).toHaveBeenLastCalledWith(expect.any(Array), arrested, 3 * STEP);
  });

  it("is heard: the batons, the whistle, the shouts, and dust flies", () => {
    const { audio, effects, level, police, until } = caught();
    until(() => !police.busy);
    const kinds = new Set(audio.crash.mock.calls.map(([kind]) => kind as string));
    expect([...kinds].sort()).toEqual(["baton", "whistle"]);
    expect(audio.crash.mock.calls.every(([, loud]) => loud === 0.5)).toBe(true);
    expect(audio.shout).toHaveBeenCalledWith(0.3);
    expect(level).toHaveBeenCalled();
    const [at, count] = effects.dust.mock.calls[0] as [{ y: number }, number];
    expect([at.y, count]).toEqual([GROUND, 8]);
  });

  it("lets the people around look again every two seconds (REQ-028)", () => {
    const { alarm, police, until } = caught();
    const place = police.custody?.place;
    const seconds = until(() => !police.busy) * STEP;
    expect(alarm.mock.calls.length).toBe(Math.ceil(seconds / 2));
    expect(alarm).toHaveBeenLastCalledWith(place?.x, place?.z);
  });

  it("frees the player beside the vehicle, with the view from where the camera was", () => {
    const { play, police, placeWalker, setMode, watched, figure, until } = caught();
    const place = police.custody?.place;
    police.watch();
    police.show({ rest: 0, ticks: 1 });
    until(() => !police.busy);
    expect(placeWalker).toHaveBeenCalledExactlyOnceWith(
      { x: place?.x, z: place?.z },
      place?.heading,
    );
    expect(setMode).toHaveBeenCalledExactlyOnceWith(START_MODE);
    const [{ eye }] = watched.mock.calls[0] as [{ eye: { x: number; z: number } }];
    const { x = 0, z = 0 } = place ?? {};
    expect(play.orbit.yaw).toBeCloseTo(Math.atan2(x - eye.x, z - eye.z), 9);
    // The figure belongs to the walker again.
    figure.visible = false;
    expect(police.show({ rest: 0, ticks: 1 })).toEqual([]);
    expect(figure.visible).toBe(true);
    expect(police.arrested).toBeUndefined();
  });

  it("takes a player on foot off the pogo stick and from the picnic", () => {
    const all = heldOnFoot();
    all.play.walker = { ...all.play.walker, x: 3 };
    const site = { x: 3, z: 0, yaw: 0, heights: [] } as unknown as PicnicSite;
    all.play.picnic = { phase: "sitting", tick: 0, site, pourOnPack: 0 };
    all.until(() => all.police.arrest.running, 200);
    expect(all.dismount).toHaveBeenCalledOnce();
    expect(all.play.picnic.phase).not.toBe("sitting");
    // They were on foot already.
    expect(all.audio.setMode).not.toHaveBeenCalled();
    all.until(() => !all.police.busy);
    expect(all.setMode).not.toHaveBeenCalled();
  });

  it("is left out when the figure has no room to get out: the plain hold stays", () => {
    const all = setup({ more: { blocked: () => true } });
    all.alert();
    all.until(() => all.police.holds);
    expect([all.police.arrest.running, all.police.busy]).toEqual([false, false]);
    all.police.watch();
    expect(all.watched).not.toHaveBeenCalled();
  });

  it("is left out when the player does not want it (REQ-052)", () => {
    const all = setup();
    all.options.arrestScene = false;
    all.alert();
    all.until(() => all.police.patrol?.held === true, 600);
    expect([all.police.busy, all.police.holds]).toEqual([false, true]);
  });
});

describe("REQ-080 an error in the police", () => {
  it("frees the player, takes everything away and starts again", () => {
    const { police, parts, audio, banner, model, stage, figure, watched } = caught();
    const { patrol, custody } = police;
    police.show({ rest: 0, ticks: 1 });
    // The scene shows both.
    stage.group.visible = figure.visible = true;
    audio.setMode.mockClear();
    parts.breakNext("police");
    police.step();
    expect(police.patrol).toBeDefined();
    expect(police.patrol).not.toBe(patrol);
    expect(police.custody).not.toBe(custody);
    expect(police.patrol?.phase).toBe("idle");
    expect([police.busy, police.holds, police.arrest.running]).toEqual([false, false, false]);
    expect([police.drawn, police.arrested]).toEqual([[], undefined]);
    expect(audio.siren).toHaveBeenLastCalledWith(undefined);
    expect(banner.show).toHaveBeenLastCalledWith("idle");
    expect(model.clear).toHaveBeenCalledOnce();
    // In the vehicle no figure stands in the street, and the engine runs again.
    expect([stage.group.visible, figure.visible]).toEqual([false, false]);
    expect(audio.setMode.mock.calls).toEqual([["car"]]);
    police.watch();
    expect(watched).not.toHaveBeenCalled();
  });

  it("ends the scene that an error interrupts while it begins", () => {
    const all = heldOnFoot();
    all.dismount.mockImplementationOnce(() => {
      throw new Error("broken");
    });
    all.until(() => all.parts.caught.length > 0, 200);
    expect(all.police.arrest.running).toBe(false);
    expect(all.police.busy).toBe(false);
    all.police.watch();
    expect(all.watched).not.toHaveBeenCalled();
  });

  it("lets the vehicle pass where the police cars of the old chase were", () => {
    const { police, parts, alert, play } = setup();
    alert();
    police.step();
    const { patrol } = police;
    if (!patrol) throw new Error("no police");
    expect(patrol.sirens({ x: 0, z: 0 })).toEqual([6.5, 30]);
    expect(patrol.stopCar({ ...play.car, z: 5, speed: 9 })).toBeDefined();
    parts.breakNext("police");
    police.step();
    expect(patrol.sirens({ x: 0, z: 0 })).toEqual([]);
    expect(patrol.stopCar({ ...play.car, z: 5, speed: 9 })).toBeUndefined();
    expect(patrol.nearestTo({ x: 0, z: 0 })).toEqual([]);
    patrol.rollOver({ ...play.car, z: 5, speed: 9 }, tank);
    expect(patrol.incidents).toBe(0);
    expect(patrol.takeKnocks()).toEqual([]);
  });

  it("goes off for good after the last restart, and the game goes on without police", () => {
    const { police, cars, parts, alert } = setup();
    cars.step.mockImplementation(() => {
      throw new Error("broken");
    });
    for (let i = 0; i < RESTARTS + 3; i++) police.step();
    expect(parts.caught).toMatchObject([{ part: "police", count: RESTARTS + 1 }]);
    expect([police.patrol, police.custody, police.part.on]).toEqual([undefined, undefined, false]);
    alert();
    police.draw({ ticks: 1 });
    expect(police.holds).toBe(false);
  });
});
