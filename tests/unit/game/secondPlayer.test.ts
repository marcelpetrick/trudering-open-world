// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: one more player out of the parts of the first one: what is theirs, what both share, and what
// they do not have.
import { Group, PerspectiveCamera, Scene } from "three";
import { createReadings } from "../../../src/ui/gauges";
import { beforeEach, expect, it, vi } from "vitest";
import { bicycle } from "../../../src/car/bicycleSpec";
import { newCarSession } from "../../../src/car/session";
import { createFigurePose, type FigurePose } from "../../../src/character/pose";
import type { BodySources } from "../../../src/game/bodies";
import type { DrivingOptions } from "../../../src/game/driving";
import {
  createSecondPlayer,
  seatFirst,
  type Crew,
  type SecondOptions,
} from "../../../src/game/secondPlayer";
import { createLeftCars, type TakeOptions } from "../../../src/game/takeCar";
import {
  BEGIN,
  PICTURE_ORDER,
  STEP_ORDER,
  createFrame,
  type FrameOptions,
  type PlayerMoment,
} from "../../../src/game/frame";
import type { Mode } from "../../../src/game/mode";
import { STEP } from "../../../src/game/walker";
import type { FootOptions } from "../../../src/players/onFoot";
import { createPlayerList, type Player } from "../../../src/players/player";
import type { View } from "../../../src/views/view";
import { DRIVING, flatPerson } from "../players/people";
import { asVehicle, fakeVehicle } from "./flatGame";
import { NOTHING } from "./nothing";
import { fakeView, lawOf } from "./players";

const made = vi.hoisted(() => ({
  driving: vi.fn<(...given: unknown[]) => unknown>(),
  taking: vi.fn<(...given: unknown[]) => unknown>(),
  walking: vi.fn<(...given: unknown[]) => unknown>(),
  bodies: vi.fn<(sources: unknown) => void>(),
}));
vi.mock("../../../src/game/driving", () => ({ createDriving: made.driving }));
vi.mock("../../../src/game/takeCar", async (original) => ({
  ...(await original<object>()),
  createTakeCar: made.taking,
}));
vi.mock("../../../src/game/bodies", async (original) => {
  const real = await original<typeof import("../../../src/game/bodies")>();
  const createBodies = (sources: BodySources) => {
    made.bodies(sources);
    return real.createBodies(sources);
  };
  return { ...real, createBodies };
});
vi.mock("../../../src/players/onFoot", () => ({ createOnFoot: made.walking }));

const POSE = { x: 40, z: 9, heading: 1 };
const drivingParts = () => ({
  ...{ place: vi.fn(), reset: vi.fn(), move: vi.fn(), sound: vi.fn(), chase: vi.fn() },
});
const takingParts = () => ({
  ...{ step: vi.fn(), press: vi.fn(() => false), giveBack: vi.fn(), offers: false },
});
const walkingParts = () => ({
  ...{ read: vi.fn(), nearDoor: vi.fn(), walk: vi.fn(), strolls: true },
});

beforeEach(() => {
  made.driving.mockReset().mockImplementation(drivingParts);
  made.taking.mockReset().mockImplementation(takingParts);
  made.walking.mockReset().mockImplementation(walkingParts);
});

function setup() {
  const { flat, person: first, play: firstPlay } = flatPerson();
  const players = createPlayerList();
  players.join(first);
  const camera = new PerspectiveCamera();
  const setFov = vi.fn();
  const view = { camera, setFov } as unknown as View;
  const police = lawOf({
    ...{ busy: false, holds: false },
    arrested: undefined as { readonly pose: FigurePose } | undefined,
  });
  const left = createLeftCars();
  const garage = new Group();
  /** The sounds of the second player. */
  const sound = {
    ...{ vehicle: vi.fn(), setMode: vi.fn(), footstep: vi.fn(), impact: vi.fn(), crash: vi.fn() },
  };
  const crew = {
    host: {
      ...flat,
      audio: { ...flat.audio, of: vi.fn(() => sound), shout: vi.fn(), siren: vi.fn() },
    },
    streetParts: { police, breakables: {}, streetLife: {} },
    bodies: { ...NOTHING, others: () => [] },
    ground: { ...flat.world, contains: () => true },
    ...{ makeOfMenu: vi.fn(), players, garage, left, night: () => false },
    views: { join: vi.fn(() => view), all: [] },
    vehicles: { join: vi.fn(), meet: vi.fn() },
    first: { person: first, driving: drivingParts(), setMode: vi.fn(), taking: { offers: false } },
  };
  const vehicle = Object.assign(asVehicle(fakeVehicle()), { mount: undefined });
  const riders: SecondOptions["riders"] = [];
  const own = vi.fn<SecondOptions["frame"]["own"]>();
  const scene = new Scene();
  const page = {} as HTMLElement;
  const joinPolice = vi.fn<SecondOptions["joinPolice"]>();
  const second = createSecondPlayer(crew as unknown as Crew, {
    ...{ id: 1, vehicle, pose: POSE, gauges: createReadings(), scene, riders, page },
    ...{ frame: { own }, joinPolice },
  });
  const [, options] = made.driving.mock.calls[0] as [object, DrivingOptions];
  const [takeGame, take] = made.taking.mock.calls[0] as [
    { setMode: (mode: object) => void },
    TakeOptions,
  ];
  const [, , walk] = made.walking.mock.calls[0] as [object, object, FootOptions];
  const [, frame] = own.mock.calls[0] as Parameters<SecondOptions["frame"]["own"]>;
  return {
    ...{
      crew,
      second,
      sound,
      first,
      firstPlay,
      players,
      view,
      setFov,
      camera,
      police,
      left,
      garage,
    },
    ...{ joinPolice, vehicle, riders, own, scene, page, options, takeGame, take, walk, frame },
  };
}

it("joins with a figure, a view and a vehicle of their own, and sits in it", () => {
  const all = setup();
  const { second, players, crew, page, scene, vehicle, view, first } = all;
  const { person, driving, figure } = second;
  expect(players.all).toEqual([first, person]);
  expect([person.id, person.seat(), person.called(), person.held()]).toEqual([
    ...[1, "hatchback", false, false],
  ]);
  expect(person.play.car).toMatchObject(POSE);
  expect(person.play.keeps).toBe(vehicle);
  expect(crew.views.join).toHaveBeenCalledExactlyOnceWith({ player: person, page });
  expect(crew.vehicles.join).toHaveBeenCalledExactlyOnceWith(driving);
  expect(second.view).toBe(view);
  expect(scene.children).toEqual([figure.character.group]);
  expect(driving.place).toHaveBeenCalledExactlyOnceWith(0);
  // Notes of the game have no place in half a picture.
  expect(() => {
    person.notes.show("wreck" as never, {} as never);
  }).not.toThrow();
});

it("each of the two is in the way of the other, and nobody takes the other's vehicle", () => {
  const { crew, second, first, left, vehicle, firstPlay } = setup();
  const { person } = second;
  const boxes = crew.bodies.others as unknown as Crew["bodies"]["others"];
  // The first one walks beside their car, the second one sits in theirs.
  expect(boxes(person)).toHaveLength(2);
  expect(boxes(first)).toHaveLength(1);
  expect(left.mayTake(vehicle, first)).toBe(false);
  expect(left.mayTake(vehicle, person)).toBe(true);
  person.play.mode = { ground: "walk", flying: false };
  // They do not walk through the first one, nor through their own vehicle.
  const { walker } = firstPlay;
  const stopped = person.walkerWorld.resolve(walker.x - 1, walker.z, walker.x, walker.z);
  expect(Math.hypot(stopped.x - walker.x, stopped.z - walker.z)).toBeGreaterThan(0.3);
  const { x, z } = person.walkerWorld.resolve(POSE.x + 3, POSE.z, POSE.x, POSE.z);
  expect(Math.hypot(x - POSE.x, z - POSE.z)).toBeGreaterThan(0.5);
  const sources = made.bodies.mock.lastCall?.[0] as BodySources;
  expect([sources.walker(), sources.picnic().phase]).toEqual([person.play.walker, "idle"]);
});

it("their driving moves their camera only", () => {
  const { options, setFov, camera } = setup();
  options.setFov(70);
  expect(setFov).toHaveBeenCalledExactlyOnceWith(70);
  options.placeCamera({ eye: { x: 1, y: 2, z: 3 }, target: { x: 1, y: 2, z: 9 } });
  expect(camera.position.toArray()).toEqual([1, 2, 3]);
  expect(camera.quaternion.y).toBeCloseTo(1, 6);
});

it("has no called car, no errands, no picnic and no house", () => {
  const { options, take, walk, crew } = setup();
  expect(options.call.drives()).toBe(false);
  expect([options.observe, walk.porch, take.porch()]).toEqual([undefined, undefined, undefined]);
  expect(options.canStand(POSE.x + 3, POSE.z)).toBe(true);
  expect([...walk.rules().seats]).toEqual([]);
  expect(take).toMatchObject({ on: true, players: crew.players.all, left: crew.left });
});

it("gets into a car that they take, and out again with their own keys", () => {
  const { second, take, takeGame, riders } = setup();
  const { person, driving, seats, taking } = second;
  const [rider] = riders as [SecondOptions["riders"][number]];
  expect([rider.player, rider.taking, rider.strolls()]).toEqual([person, taking, true]);
  rider.getOff();
  expect(person.play.mode.ground).toBe("walk");
  // On foot there is nothing to get off.
  rider.getOff();
  expect(person.play.mode.ground).toBe("walk");
  take.getIn();
  expect(person.play.mode).toEqual(DRIVING);
  vi.mocked(driving.place).mockClear();
  take.placeCar();
  expect(driving.place).toHaveBeenCalledExactlyOnceWith(0);
  takeGame.setMode({ ground: "walk", flying: false });
  expect(person.play.mode.ground).toBe("walk");
  seats.set(DRIVING);
  const press = vi.fn();
  person.actions.act("use", true);
  person.actions.act("use", false);
  person.play.race = { press } as never;
  person.actions.act("use", true);
  expect(press).toHaveBeenCalledOnce();
});

it("the frame moves them as the first one, and draws them on their saddle", () => {
  const { second, frame, own, vehicle } = setup();
  const { person, figure } = second;
  expect(own).toHaveBeenCalledExactlyOnceWith(person, frame);
  const { step, picture } = frame as unknown as {
    step: { car: unknown; solids: (now: object) => void; figure: () => void };
    picture: { pose: (now: object) => void };
  };
  const [driving] = made.driving.mock.results.map(({ value }) => value as { move: unknown });
  expect(step.car).toBe(driving?.move);
  const [taking] = made.taking.mock.results.map(({ value }) => value as { step: unknown });
  step.solids({ steps: 2 });
  expect(taking?.step).toHaveBeenCalledExactlyOnceWith(2);
  Object.assign(person.walkerFrame, { x: 7, y: 1, z: 8 });
  step.figure();
  expect(figure.character.group.position).toMatchObject({ x: 7, y: 1, z: 8 });
  const { rig } = figure.character;
  const pose = () => JSON.stringify(rig.mesh.skeleton.bones.map(({ rotation }) => rotation));
  const before = pose();
  Object.assign(person.walkerFrame, { pose: { ...person.walkerFrame.pose, phase: 1, blend: 1 } });
  picture.pose({ view: "walk" });
  expect(pose()).not.toBe(before);
  const mount = vi.fn();
  // Without a saddle nobody sits on it.
  picture.pose({ view: "car" });
  Object.assign(vehicle, { mount });
  picture.pose({ view: "walk" });
  expect(mount).not.toHaveBeenCalled();
  picture.pose({ view: "car" });
  expect(mount).toHaveBeenCalledExactlyOnceWith(figure.character);
});

/** What runs for whom when the real list of the second player is in the real frame. */
function realFrame() {
  const { second, players, view: camera, frame: works } = setup();
  const { person } = second;
  const [first] = players.all as readonly [Player];
  const ran: string[] = [];
  const work = (name: string) => ({
    run(_: PlayerMoment, whom?: Player | View) {
      if (!whom) return;
      const { id } = "player" in whom ? whom.player : whom;
      ran.push(`${name} ${id}`);
    },
  });
  const all = (slots: readonly { readonly name: string }[]) =>
    Object.fromEntries(slots.map(({ name }) => [name, work(name)])) as never;
  const now = { view: "walk" as Mode };
  const frame = createFrame({
    ...{ scenes: false, view: () => now.view, indoors: () => false },
    ...{ players: players.all, views: [fakeView(first), fakeView(person, camera)] },
    ...{ step: all([...BEGIN, ...STEP_ORDER]), picture: all(PICTURE_ORDER) },
    loop: {} as FrameOptions["loop"],
  });
  for (const { name, ...slot } of [...BEGIN, ...STEP_ORDER])
    if ("open" in slot) frame.give("step", name as "border", work(name));
  for (const { name, ...slot } of PICTURE_ORDER)
    if ("open" in slot) frame.give("picture", name as "gauges", work(name));
  frame.own(person, works);
  /** The works of the game that run for a player in a step or a picture. */
  const of = (id: number, part: "step" | "draw", view: Mode) => {
    now.view = view;
    ran.length = 0;
    if (part === "step") frame.step(STEP, 1, 0);
    else frame.draw();
    return ran.filter((one) => one.endsWith(` ${id}`)).map((one) => one.split(" ")[0]);
  };
  return { of };
}

it("REQ-104 the game does for them all that it does for the first one, but for what they do not have", () => {
  const { of } = realFrame();
  for (const view of ["walk", "car"] as const) {
    // Their own works of these names run in place of those of the first player.
    const own = ["input", "nearDoor", "solids", "car", "sounds", "figure"];
    own.push(view === "car" ? "chase" : "walker");
    const without = ["door", "honk", "picnic", "race", "repair", "line", "cats", "focus"];
    const second = of(1, "step", view);
    expect(second).toEqual(["boost", "arrestView", "border", "sun"]);
    expect(
      of(0, "step", view)
        .filter((name) => !second.includes(name))
        .sort(),
    ).toEqual([...own, ...without].sort());
  }
  expect(of(1, "draw", "car")).toEqual([
    ...["shake", "mode", "people", "streetView", "bikes", "contact", "world", "steady"],
  ]);
  expect(of(0, "draw", "car").filter((name) => !of(1, "draw", "car").includes(name))).toEqual([
    ...["pose", "errands", "buttons", "doorHint", "maps", "dial", "gauges", "subtitles", "race"],
  ]);
});

it("REQ-061, REQ-102 their figure is beaten and flies, as that of the first one", () => {
  const { second, frame, police, vehicle } = setup();
  const { person, figure } = second;
  const { pose } = frame.picture as unknown as { pose: (now: object) => void };
  const { rig } = figure.character;
  /** How far the pelvis is above the ground: each pose here has a height of its own. */
  const drawn = (view: Mode) => {
    pose({ view });
    return rig.pelvis.position.y;
  };
  const at = (y: number): FigurePose => {
    const made = createFigurePose();
    return { ...made, pelvis: { ...made.pelvis, y } };
  };
  const walks = drawn("walk");
  const flies = vi.fn(() => at(0.5));
  person.play.toss = { vehicle: undefined, figure: { pose: flies } as never };
  expect(drawn("walk")).toBeCloseTo(0.5, 6);
  expect(flies).toHaveBeenCalledExactlyOnceWith(person.walkerFrame.pose);
  police.arrested = { pose: at(0.3) };
  expect(police.of).toHaveBeenCalledWith(person);
  expect(drawn("walk")).toBeCloseTo(0.3, 6);
  // Out of the bicycle or the car that they still sit in by the rules.
  const mount = vi.fn();
  Object.assign(vehicle, { mount });
  expect(drawn("car")).toBeCloseTo(0.3, 6);
  expect(mount).not.toHaveBeenCalled();
  police.arrested = undefined;
  person.play.toss = { vehicle: undefined, figure: undefined };
  expect(drawn("walk")).toBeCloseTo(walks, 6);
});

it("has an engine, a crash and steps of their own, also after a new sound has begun", () => {
  const { crew, second, sound, takeGame } = setup();
  expect(crew.host.audio.of).toHaveBeenCalledWith(second.person);
  expect(sound.vehicle).toHaveBeenCalledOnce();
  expect(sound.setMode).toHaveBeenCalled();
  expect(crew.host.audio.vehicle).not.toHaveBeenCalled();
  const later = { ...sound };
  crew.host.audio.of.mockReturnValue(later);
  const [walking] = made.walking.mock.calls.map(([, game]) => game as { audio: unknown });
  const [driving] = made.driving.mock.calls.map(([game]) => game as { audio: unknown });
  expect([walking?.audio, driving?.audio]).toEqual([later, later]);
  expect((takeGame as unknown as { audio: unknown }).audio).toBe(later);
});

it("the police meet them with their own car, figure, camera and voice", () => {
  const { crew, second, sound, joinPolice, camera, setFov } = setup();
  const [host] = joinPolice.mock.calls[0] as Parameters<SecondOptions["joinPolice"]>;
  // The driving asks for their case as soon as it is made.
  expect(joinPolice.mock.invocationCallOrder[0]).toBeLessThan(
    made.driving.mock.invocationCallOrder[0] as number,
  );
  const { person, figure } = second;
  expect(host).toMatchObject({ who: person, play: person.play });
  expect([host.camera, host.figure]).toEqual([camera, figure.character.group]);
  expect(host.player()).toEqual(person.place());
  expect(host.bodiesNow({ without: ["parked"] })).toContainEqual(
    expect.objectContaining({ x: POSE.x, z: POSE.z }),
  );
  host.audio.shout(0.5);
  host.audio.siren(3, 4);
  expect(crew.host.audio.shout).toHaveBeenCalledExactlyOnceWith(0.5);
  expect(crew.host.audio.siren).toHaveBeenCalledExactlyOnceWith(3, 4);
  sound.setMode.mockClear();
  host.audio.crash("baton", 0.4);
  host.audio.setMode("walk");
  expect(sound.crash).toHaveBeenCalledExactlyOnceWith("baton", 0.4, undefined);
  expect(sound.setMode).toHaveBeenCalledExactlyOnceWith("walk");
  host.watch({ eye: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 } });
  expect(setFov).toHaveBeenCalledOnce();
  expect(camera.position).toMatchObject({ x: 1, y: 2, z: 3 });
  host.dismount();
  host.placeWalker({ x: 5, z: 6 }, 0);
  host.setMode({ ground: "walk", flying: false });
  expect(person.place()).toMatchObject({ state: "foot", x: 5, z: 6 });
});

it("puts the first player into the car of the race, and the menu car goes off the road", () => {
  const { crew, firstPlay, first } = setup();
  const garage = new Group();
  const old = firstPlay.vehicle;
  garage.add(old.root);
  firstPlay.chase = {} as never;
  const vehicle = asVehicle(fakeVehicle(bicycle));
  const session = newCarSession(POSE);
  seatFirst(crew as unknown as Crew, { vehicle, session, keeps: vehicle });
  expect(garage.children).toEqual([]);
  expect(first.play).toMatchObject({ vehicle, session, keeps: vehicle, chase: undefined });
  expect(crew.host.audio.vehicle).toHaveBeenCalledOnce();
  expect(crew.first.setMode).toHaveBeenCalledExactlyOnceWith(DRIVING);
  expect(crew.first.driving.place).toHaveBeenCalledExactlyOnceWith(0);
});
