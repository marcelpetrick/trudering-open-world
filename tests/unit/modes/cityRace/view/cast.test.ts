// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: both cars on the grid, the two players in them, and where the car goes of who is done.
import { Scene } from "three";
import { beforeEach, expect, it, vi } from "vitest";
import { redHatchback } from "../../../../../src/car/spec";
import type { Game } from "../../../../../src/game/features";
import { CITY_COURSE, gridOf } from "../../../../../src/modes/cityRace/course";
import { castRace } from "../../../../../src/modes/cityRace/view/cast";
import { asVehicle, fakeVehicle } from "../../../game/flatGame";
import { DRIVING, flatPerson } from "../../../players/people";

const made = vi.hoisted(() => ({
  models: vi.fn<(...given: unknown[]) => unknown>(),
  seatFirst: vi.fn<(...given: unknown[]) => void>(),
  second: vi.fn<(...given: unknown[]) => unknown>(),
  scene: vi.fn<(...given: unknown[]) => unknown>(),
  blocked: vi.fn<(...given: unknown[]) => boolean>(),
  police: vi.fn<(...given: unknown[]) => unknown>(),
}));
vi.mock("../../../../../src/car/ownModels", () => ({ createOwnModels: made.models }));
vi.mock("../../../../../src/game/secondPlayer", () => ({
  createSecondPlayer: made.second,
  seatFirst: made.seatFirst,
}));
vi.mock("../../../../../src/police/joinCase", () => ({ joinPolice: made.police }));
vi.mock("../../../../../src/modes/cityRace/view/scene", () => ({ openScene: made.scene }));
vi.mock("../../../../../src/car/collision", async (original) => ({
  ...(await original<object>()),
  isBlocked: made.blocked,
}));

beforeEach(() => {
  for (const one of Object.values(made)) one.mockReset();
  made.blocked.mockReturnValue(false);
});

/** A street along z, 8 m wide, on a map of 100 m to each side. */
const surfaceAt = vi.fn((x: number) => (Math.abs(x) < 4 ? "carriageway" : "grass"));

async function setup({ roads }: { roads?: object | undefined } = { roads: { surfaceAt } }) {
  const [first, second] = [0, 1].map((id) => {
    const { person, play } = flatPerson(id);
    play.mode = DRIVING;
    play.session = { ...play.session, car: { ...play.car, x: id === 0 ? 2 : -2, z: 0 } };
    return { person, play, driving: { place: vi.fn() } };
  }) as [Racer, Racer];
  const make = vi.fn((id: number, ...asked: unknown[]) =>
    Promise.resolve({ vehicle: asVehicle(fakeVehicle()), id, asked }),
  );
  made.models.mockReturnValue({ make });
  made.second.mockReturnValue(second);
  const scene = {};
  made.scene.mockReturnValue(scene);
  const meet = vi.fn();
  const crew = { first, garage: {}, vehicles: { meet }, night: () => true };
  const contains = (x: number, z: number) => Math.abs(x) < 100 && Math.abs(z) < 100;
  const riders: never[] = [];
  const game = {
    ...{ crew, compile: vi.fn(), groundAt: () => 0, frame: { own: vi.fn() }, join: vi.fn() },
    police: { leave: vi.fn() },
    ...{ scene: new Scene(), borrowing: { riders }, grid: () => ({}) },
    ...{ world: { area: { contains }, roads }, players: [first.person, second.person] },
  } as unknown as Game;
  const boxes = [{ id: "red" }, { id: "blue" }] as unknown as HTMLElement[];
  const cast = await castRace(game, boxes);
  return { cast, game, crew, first, second, make, meet, riders, boxes, scene };
}
type Racer = ReturnType<typeof flatPerson> & { driving: { place: ReturnType<typeof vi.fn> } };

it("puts a red and a blue car on the grid, and both players into them", async () => {
  const { cast, game, crew, first, second, make, meet, riders, boxes, scene } = await setup();
  const grid = gridOf(CITY_COURSE, redHatchback.length);
  expect(make.mock.calls).toEqual([
    [0, "hatchback", "red", grid[0]],
    [1, "hatchback", "blue", grid[1]],
  ]);
  const [red, blue] = await Promise.all(
    make.mock.results.map(({ value }) => value as ReturnType<typeof make>),
  );
  expect(made.seatFirst).toHaveBeenCalledExactlyOnceWith(crew, red);
  const [given, options] = made.second.mock.calls[0] as [object, Record<string, unknown>];
  expect(given).toBe(crew);
  expect(options).toMatchObject({ id: 1, vehicle: blue?.vehicle, pose: grid[1] });
  expect([options.page, options.riders, options.scene]).toEqual([boxes[1], riders, game.scene]);
  expect((options.gauges as { add: () => unknown }).add()).toBeUndefined();
  expect(meet).toHaveBeenCalledOnce();
  expect(made.scene.mock.calls[0]?.[0]).toMatchObject({
    ...{ gates: CITY_COURSE.gates, night: crew.night },
  });
  expect([cast.people, cast.scene]).toEqual([[first, second], scene]);
});

it("the police want each racer on their own, until that racer is done", async () => {
  const { cast, game, first, boxes } = await setup();
  // Before blue has a case, nobody has to leave one.
  expect(() => {
    cast.endChase(1);
  }).not.toThrow();
  const leave = vi.fn();
  made.police.mockReturnValue({ leave });
  const [, options] = made.second.mock.calls[0] as [object, { joinPolice: (host: object) => void }];
  const host = {};
  options.joinPolice(host);
  expect(made.police).toHaveBeenCalledExactlyOnceWith(game, host, boxes[1]);
  cast.endChase(0);
  expect(vi.mocked(game.police).leave.mock.calls).toEqual([[first.person]]);
  expect(leave).not.toHaveBeenCalled();
  cast.endChase(1);
  expect(leave).toHaveBeenCalledOnce();
});

it("knows the street, also before it has loaded", async () => {
  const { cast } = await setup();
  expect([cast.onStreet({ x: 0, z: 0 }), cast.onStreet({ x: 5, z: 0 })]).toEqual([true, false]);
  const { cast: early } = await setup({ roads: undefined });
  expect(early.onStreet({ x: 5, z: 0 })).toBe(false);
});

it("somebody on foot reaches their own car within a few steps, and never a wreck", async () => {
  const { cast, second } = await setup();
  const { person, play } = second;
  person.placeWalker({ x: play.car.x + 2, z: 0 }, 0);
  expect(cast.nearOwn(1)).toBe(true);
  play.session = { ...play.session, wreck: 3 };
  expect(cast.nearOwn(1)).toBe(false);
  play.session = { ...play.session, wreck: undefined };
  person.placeWalker({ x: 40, z: 0 }, 0);
  expect(cast.nearOwn(1)).toBe(false);
});

it("who is done stands beside the street, away from the other one, with a new camera", async () => {
  const { cast, first, second } = await setup();
  const { play, driving } = first;
  play.chase = {} as never;
  play.session = { ...play.session, car: { ...play.car, speed: 5, steerAngle: 0.2 } };
  // The other car stands where this one would go.
  const other = second.play;
  other.session = { ...other.session, car: { ...other.car, x: 6, z: 0 } };
  cast.leaveRoad(0);
  expect(play.car).toMatchObject({ speed: 0, steerAngle: 0, heading: 0 });
  expect(Math.abs(play.car.x) - redHatchback.width / 2).toBeGreaterThanOrEqual(4);
  expect(Math.hypot(play.car.x - 6, play.car.z)).toBeGreaterThan(redHatchback.length);
  expect(play.chase).toBeUndefined();
  expect(driving.place.mock.calls).toEqual([[0]]);
});

it("stays where it is when no place is free, or none is on the map", async () => {
  const { cast, first, second } = await setup();
  made.blocked.mockReturnValue(true);
  const before = first.play.session;
  cast.leaveRoad(0);
  expect(first.play.session).toBe(before);
  made.blocked.mockReturnValue(false);
  second.play.session = { ...second.play.session, car: { ...second.play.car, x: 300 } };
  const away = second.play.session;
  cast.leaveRoad(1);
  expect(second.play.session).toBe(away);
  expect(second.driving.place).not.toHaveBeenCalled();
});

it("no vehicle is left between the posts of an arch, where the other racer drives through", async () => {
  const [gate] = CITY_COURSE.gates as [(typeof CITY_COURSE.gates)[number]];
  const { cast, first, game } = await setup();
  Object.assign(game.world.area, { contains: () => true });
  first.play.session = { ...first.play.session, car: { ...first.play.car, ...gate } };
  // The street is narrower than the arch.
  surfaceAt.mockImplementation((x: number, z?: number) => {
    const [dx, dz] = [x - gate.x, (z as number) - gate.z];
    const across = dx * Math.cos(gate.heading) - dz * Math.sin(gate.heading);
    return Math.abs(across) < gate.road / 2 ? "carriageway" : "grass";
  });
  cast.leaveRoad(0);
  const { x, z } = first.play.car;
  const [dx, dz] = [x - gate.x, z - gate.z];
  const across = dx * Math.cos(gate.heading) - dz * Math.sin(gate.heading);
  const along = dx * Math.sin(gate.heading) + dz * Math.cos(gate.heading);
  const { length, width } = redHatchback;
  expect(Math.abs(across) >= (gate.width + width) / 2 || Math.abs(along) >= 3 + length / 2).toBe(
    true,
  );
  surfaceAt.mockImplementation((x: number) => (Math.abs(x) < 4 ? "carriageway" : "grass"));
});
