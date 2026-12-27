// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051, REQ-061, REQ-080: the police in the game: a chase and an arrest from the first hit to the
// free player, and an error in the middle of it.
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { tank } from "../../../src/car/spec";
import type { Body } from "../../../src/game/bodies";
import { START_MODE } from "../../../src/game/mode";
import type { Play } from "../../../src/game/play";
import { STEP } from "../../../src/game/walker";
import { RESTARTS } from "../../../src/guard/parts";
import { SCENE } from "../../../src/police/arrest";
import { VIEW } from "../../../src/police/arrestView";
import type { PicnicSite } from "../../../src/picnic/placement";
import type { CheckNews, ChecksView } from "../../../src/police/checks/checks";
import type { PolicePose } from "../../../src/police/drive";
import { createPoliceScene, type PoliceParts } from "../../../src/police/scene";
import { flatGame, GROUND } from "../game/flatGame";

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
  const police = createPoliceScene(
    {
      ...game,
      ...{ npcs, level, knock, dismount, watch: watched, sight: { canSee } },
      solids: { prepare: prepare ?? vi.fn(), touch: () => (solid ? 1 : 0) },
      gameOptions: { current: options },
    } as never,
    (parts || {}) as unknown as PoliceParts,
  );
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
    ...{ dismount, canSee, everybody, alert, until, begin, npcs, wreckRoom, overrun },
  };
}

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
    expect(model.update).toHaveBeenLastCalledWith([FAR, AHEAD], camera.position, true, 2 * STEP);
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
    const told: ChecksView[] = [];
    const checks = {
      car: PARKED as PolicePose | undefined,
      news: undefined as CheckNews | undefined,
      step: (view: ChecksView) => {
        told.push(view);
        return checks.news;
      },
      takeCar: vi.fn(() => {
        checks.car = undefined;
        return { pose: PARKED, at: { x: 40, z: 0, ref: 0, at: 0 }, shift: -2.8 };
      }),
      flash: () => 0.4,
      clear: vi.fn(),
    };
    const detach = all.police.attach(checks);
    const now = () => told.at(-1) as ChecksView;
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
    until(() => !police.busy);
    police.watch();
    police.watch();
    expect(watched).toHaveBeenCalledTimes(2);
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
