// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-099: the races in the game: E at a start line, the hold, a full round, every way out, and what
// is left when the part breaks.
import { Object3D, Scene, type InstancedMesh, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RaceSound } from "../../../src/audio/raceSound";
import { bus } from "../../../src/car/busSpec";
import { newCarSession } from "../../../src/car/session";
import { redHatchback, type VehicleSpec } from "../../../src/car/spec";
import { takenSpec } from "../../../src/car/taken";
import { BUGGY, RED_CAR } from "../../../src/cars/carShapes";
import type { BodySources } from "../../../src/game/bodies";
import { createCarCollisionGrid } from "../../../src/car/collision";
import type { Game } from "../../../src/game/features";
import type { Moment, Work } from "../../../src/game/frame";
import type { Seat } from "../../../src/game/play";
import { RACE_TIMES_KEY } from "../../../src/race/best";
import { openRace, RESULT_STEPS, START_REACH, startPose } from "../../../src/race/open";
import { COUNTDOWN } from "../../../src/race/run";
import { races } from "../../../src/race/scene";
import { TRACKS, type Gate, type Track } from "../../../src/race/tracks";
import { setLanguage } from "../../../src/text/language";
import type { NoteText } from "../../../src/ui/notes";
import { asVehicle, fakeVehicle, flatGame } from "../game/flatGame";
import { fakePlayer, gameOfOne, lawOf } from "../game/players";
import { button, TestElement, textOf } from "../ui/testDom";

const short = TRACKS[0] as Track;
const line = short.gates[0] as Gate;

beforeEach(() => vi.stubGlobal("window", {}));
afterEach(() => {
  vi.unstubAllGlobals();
  setLanguage();
});

interface Setup {
  readonly spec?: VehicleSpec;
  readonly at?: { readonly x: number; readonly z: number };
  readonly bodies?: Partial<BodySources>;
  readonly walls?: Parameters<typeof createCarCollisionGrid>[0];
}

async function setup({ spec = redHatchback, at = line, bodies, walls = [] }: Setup = {}) {
  const vehicle = fakeVehicle(spec);
  const flat = flatGame(bodies && { bodies }, {
    session: newCarSession({ ...at, heading: 0 }),
    vehicle: asVehicle(vehicle),
    mode: { ground: "car", flying: false },
  });
  const { play, parts } = flat;
  const slots = new Map<string, Work>();
  const notes: string[] = [];
  const sounds: RaceSound[] = [];
  const now = { seat: spec.id as Seat, held: false, touch: false, busy: false };
  const law: { busy: boolean; patrol: { phase: string } | undefined } = {
    get busy() {
      return now.busy;
    },
    patrol: { phase: "idle" },
  };
  const police = lawOf(law);
  const view: { race?: NonNullable<Window["__game"]>["race"] } = {};
  const scene = new Scene();
  const header = new TestElement("header");
  const kept = new Map<string, string>();
  const compile = vi.fn<(group: Object3D) => Promise<void>>(() => Promise.resolve());
  const game = gameOfOne({
    ...{ play, police, scene, compile },
    guard: parts,
    seat: () => now.seat,
    held: () => now.held,
    grid: () => createCarCollisionGrid(walls),
    bodiesNow: flat.bodiesNow,
    groundAt: () => 2,
    camera: flat.camera,
    notes: { show: (_id: string, text: NoteText) => void notes.push(text()) },
    audio: { race: (sound: RaceSound) => void sounds.push(sound) },
    frame: {
      give(list: string, name: string, work: Work) {
        slots.set(list, work);
        expect(name).toBe("race");
        return () => void slots.delete(list);
      },
    },
    view: {
      add: (more: object) => Object.defineProperties(view, Object.getOwnPropertyDescriptors(more)),
    },
  });
  const page = {
    querySelector: () => header,
    body: { classList: { contains: () => now.touch } },
  } as unknown as Document;
  await openRace(game, page, () => ({
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
  }));

  function picture(steps = 1) {
    for (const list of ["step", "picture"]) {
      const work = slots.get(list);
      work?.guard?.run(() => {
        work.run({ steps } as Moment);
      }, undefined);
    }
  }
  /** The vehicle is at a place, one picture after it was at another one. */
  function put(x: number, z: number, heading = play.car.heading) {
    play.session = { ...play.session, car: { ...play.car, x, z, heading } };
    vehicle.root.position.set(x, 2, z);
  }
  /** Drives through a gate, or back through it, with `off` metres to its right. */
  function through({ x, z, heading }: Gate, off = 0, back = false) {
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    for (const along of back ? [0.5, -0.5] : [-0.5, 0.5]) {
      put(x + along * sin + off * cos, z + along * cos - off * sin);
      picture();
    }
  }
  const desk = () => {
    if (!play.race) throw new Error("no races");
    return play.race;
  };
  const start = () => {
    expect(desk().press()).toBe(true);
    picture(COUNTDOWN);
  };
  const round = () => {
    for (const gate of [...short.gates.slice(1), line]) through(gate);
  };
  const box = () => {
    const [found] = header.children as [TestElement];
    return found.hidden ? undefined : found.children.map(textOf);
  };
  const race = () => scene.getObjectByName("race");
  return {
    ...{ play, police, now, notes, sounds, view, scene, header, kept, compile, parts, slots },
    camera: flat.camera,
    ...{ picture, put, through, desk, start, round, box, race },
  };
}
type Setting = Awaited<ReturnType<typeof setup>>;

describe("the start line", () => {
  it("offers the race within its reach, with the track and the best time", async () => {
    const { box, desk, picture, put, now, view } = await setup();
    picture();
    expect(box()).toEqual(["Short round · 1.1 km · 8 gates", "Press E to start the race"]);
    expect([desk().offer, view.race?.offer]).toEqual(["start", "start"]);
    put(line.x + START_REACH, line.z);
    expect(desk().offer).toBe("start");
    put(line.x + START_REACH + 0.1, line.z);
    picture();
    expect([desk().offer, desk().press(), box()]).toEqual([undefined, false, undefined]);
    put(line.x, line.z);
    now.touch = true;
    picture();
    expect(box()?.[1]).toBe("Tap Race to start");
  });

  it.each<[string, (all: Setting) => void]>([
    ["on foot", ({ now }) => (now.seat = "walk")],
    ["in the air", ({ now }) => (now.seat = "fly")],
    ["with a wreck", ({ play }) => (play.session = { ...play.session, wreck: 1 })],
    ["while the police hold the player", ({ now }) => (now.held = true)],
    ["in a chase", ({ police }) => (police.patrol = { phase: "chasing" })],
  ])("offers nothing %s", async (_name, change) => {
    const all = await setup();
    change(all);
    expect([all.desk().offer, all.desk().press()]).toEqual([undefined, false]);
  });

  it("offers a race without the police too", async () => {
    const { police, desk } = await setup();
    police.patrol = undefined;
    expect(desk().offer).toBe("start");
  });

  it("puts the vehicle before the line with its damage, and holds it until go", async () => {
    const { play, desk, picture, sounds, notes, view } = await setup({ spec: bus });
    const damage = { ...play.session.damage, health: 40 };
    play.session = { ...play.session, damage };
    play.chase = {} as NonNullable<typeof play.chase>;
    expect([desk().running, desk().holds]).toEqual([false, false]);
    desk().press();
    const { x, z, heading, speed } = play.car;
    expect({ x, z, heading, speed }).toEqual({ ...startPose(short, bus), speed: 0 });
    // The nose is 1.5 m before the line.
    expect(Math.hypot(x - line.x, z - line.z)).toBeCloseTo(bus.length / 2 + 1.5);
    expect([play.session.damage, play.chase]).toEqual([damage, undefined]);
    expect([desk().running, desk().holds, desk().offer]).toEqual([true, true, "stop"]);
    for (let step = 1; step < COUNTDOWN; step++) picture();
    expect(desk().holds).toBe(true);
    picture();
    expect(desk().holds).toBe(false);
    expect(sounds).toEqual(["count", "count", "count", "go"]);
    expect(notes).toEqual(["3", "2", "1", "Go!"]);
    expect(view.race).toMatchObject({ ready: true, track: "short", next: 1, seconds: 0 });
  });

  it.each<[string, Setup]>([
    [
      "another vehicle",
      {
        bodies: {
          traffic: () => [
            { x: line.x, z: line.z, heading: 0, speed: 0, halfLength: 2, halfWidth: 1 },
          ],
        },
      },
    ],
    [
      "a wall",
      {
        walls: [
          [
            [line.x - 3, line.z - 3],
            [line.x + 3, line.z - 3],
            [line.x + 3, line.z + 3],
            [line.x - 3, line.z + 3],
          ],
        ],
      },
    ],
  ])("says so when %s stands there", async (_name, setting) => {
    const { desk, notes, play, race } = await setup({ ...setting, spec: bus });
    const before = play.session;
    expect(desk().press()).toBe(true);
    expect(notes).toEqual(["The start is not free. Try again in a moment."]);
    expect([desk().running, play.session, race()]).toEqual([false, before, undefined]);
  });
});

describe("a round", () => {
  it("goes through every gate and ends with the time, which stays", async () => {
    const { start, round, box, view, notes, sounds, header, kept, picture, desk, race } =
      await setup();
    start();
    picture(600);
    expect(box()).toEqual(["Gate 1 of 8 · 0:10.0", "Press E to stop the race"]);
    round();
    // 600 steps, seven gates with two pictures each, and one and a half for the line.
    expect(view.race?.result).toEqual({
      ...{ track: "short", vehicle: "hatchback", seconds: 10.3, before: undefined },
    });
    expect(notes.at(-1)).toBe("Round done in 0:10.3.");
    expect(sounds).toEqual(["go", ...Array<RaceSound>(7).fill("gate"), "finish"]);
    expect(kept.get(RACE_TIMES_KEY)).toBe('{"short.hatchback":10.3}');
    const sheet = header.children[1] as TestElement;
    picture();
    expect([sheet.hidden, desk().running, race()]).toEqual([false, false, undefined]);
    expect(box()?.[1]).toBe("Press E to start the race · best time 0:10.3");
    // The result goes by itself.
    picture(RESULT_STEPS - 2);
    expect(sheet.hidden).toBe(false);
    picture(1);
    expect(sheet.hidden).toBe(true);
  });

  it("compares with the best time, and closes its result by the key or its button", async () => {
    const { start, round, view, header, picture, desk, kept } = await setup();
    kept.set(RACE_TIMES_KEY, '{"short.hatchback":0.1}');
    start();
    round();
    expect(view.race?.result).toMatchObject({ seconds: 0.3, before: 0.1 });
    expect([desk().close(), desk().close()]).toEqual([true, false]);
    start();
    round();
    picture();
    button(header, "Close").listeners.get("click")?.();
    expect(view.race?.result).toBeUndefined();
    start();
    round();
    // A new race takes the old result away.
    desk().press();
    expect(view.race?.result).toBeUndefined();
  });

  it.each(["police", 0] as const)(
    "keeps a best time of its own for the taken car %s, not that of the red car (REQ-098)",
    async (type) => {
      const { start, round, box, view, kept, picture } = await setup({ spec: takenSpec(type) });
      kept.set(RACE_TIMES_KEY, '{"short.hatchback":0.1}');
      start();
      round();
      expect(view.race?.result).toMatchObject({ seconds: 0.3, before: undefined });
      expect(JSON.parse(kept.get(RACE_TIMES_KEY) ?? "")).toEqual({
        ...{ "short.hatchback": 0.1, [`short.${type}`]: 0.3 },
      });
      picture();
      expect(box()?.[1]).toBe("Press E to start the race · best time 0:00.3");
      start();
      round();
      expect(view.race?.result).toMatchObject({ before: 0.3 });
    },
  );

  it.each([
    [RED_CAR, "hatchback"],
    [BUGGY, "buggy"],
  ])(
    "drives for the times of its kind in a vehicle of the menu from the traffic (REQ-103)",
    async (type, id) => {
      const { start, round, view, kept } = await setup({ spec: takenSpec(type) });
      kept.set(RACE_TIMES_KEY, `{"short.${id}":0.4}`);
      start();
      round();
      expect(view.race?.result).toMatchObject({ seconds: 0.3, before: 0.4 });
      expect(JSON.parse(kept.get(RACE_TIMES_KEY) ?? "")).toEqual({ [`short.${id}`]: 0.3 });
    },
  );

  it("tells a missed gate and the wrong side", async () => {
    const { start, through, notes, sounds, view } = await setup();
    const [, first, second] = short.gates as [Gate, Gate, Gate];
    start();
    through(first, 9);
    expect([notes.at(-1), sounds.at(-1)]).toEqual(["Missed gate 1", "missed"]);
    through(second);
    expect(notes.at(-1)).toBe("Missed gate 1");
    through(first, 0, true);
    expect([notes.at(-1), sounds.at(-1)]).toEqual([
      ...["Gate 1 counts only from the other side", "missed"],
    ]);
    expect(view.race?.next).toBe(1);
    through(first);
    expect([view.race?.next, sounds.at(-1)]).toEqual([2, "gate"]);
  });

  it("shows the gates from here on to the maps, with a new way for each", async () => {
    const { start, through, desk, picture } = await setup();
    expect(desk().map).toEqual({ starts: TRACKS.map(({ gates }) => gates[0]), round: undefined });
    start();
    const { starts, round } = desk().map;
    expect(starts).toEqual([]);
    expect(round).toEqual({
      goal: short.gates[1],
      route: [...short.gates.slice(1), line],
      text: "Gate 1 of 8",
    });
    picture();
    expect(desk().map.round?.route).toBe(round?.route);
    through(short.gates[1] as Gate);
    expect(desk().map.round?.goal).toBe(short.gates[2]);
    expect(desk().map.round?.route).toHaveLength(7);
  });

  it("points an arrow at a gate that is far, or near but out of the picture", async () => {
    const { start, put, picture, race, camera } = await setup();
    start();
    const { x, z } = short.gates[1] as Gate;
    const arrow = () => race()?.getObjectByName("arrow") as InstancedMesh;
    put(x, z - 119);
    camera.position.set(x, 5, z - 125);
    camera.lookAt(x, 5, z);
    camera.updateMatrixWorld();
    picture();
    expect(arrow().visible).toBe(false);
    put(x, z - 121);
    picture();
    expect(arrow().visible).toBe(true);
    expect(arrow().position.y).toBeCloseTo(2 + redHatchback.height + 1.6);
    // The gate lies ahead of the camera, so the arrow points up for the eye.
    const tip = () => new Vector3(0, 0, 1).applyQuaternion(arrow().quaternion).y;
    expect(tip()).toBeCloseTo(0.8);
    put(x, z - 40);
    camera.lookAt(x, 5, z - 200);
    camera.updateMatrixWorld();
    picture();
    expect(arrow().visible).toBe(true);
    expect(tip()).toBeCloseTo(-0.8);
  });
});

describe("the end before the finish", () => {
  it.each<[string, (all: Setting) => void]>([
    ["E", ({ desk }) => void desk().press()],
    ["getting out", ({ now }) => (now.seat = "walk")],
    ["flying", ({ now }) => (now.seat = "fly")],
    ["another vehicle", ({ now }) => (now.seat = "tank")],
    ["a wreck", ({ play }) => (play.session = { ...play.session, wreck: 0 })],
    ["the police", ({ now }) => (now.busy = true)],
  ])("comes with %s, and frees the gates", async (_name, change) => {
    const all = await setup();
    all.start();
    expect(all.race()).toBeDefined();
    change(all);
    all.picture();
    expect([all.desk().running, all.race(), all.notes.at(-1)]).toEqual([
      ...[false, undefined, "The race has stopped."],
    ]);
    expect(all.view.race).toMatchObject({ result: undefined, track: undefined });
  });
});

describe("a taken car (REQ-098)", () => {
  it("ends its race when the player changes it for the red car, which has the same ID", async () => {
    const { start, play, picture, desk, notes, race } = await setup({ spec: takenSpec("police") });
    start();
    picture();
    expect(desk().running).toBe(true);
    play.vehicle = asVehicle(fakeVehicle(redHatchback));
    picture();
    expect([desk().running, race(), notes.at(-1)]).toEqual([
      ...[false, undefined, "The race has stopped."],
    ]);
  });
});

describe("the late part", () => {
  it("builds the shader before the first race, and adds nothing to the scene", async () => {
    const { compile, scene } = await setup();
    expect(compile).toHaveBeenCalledOnce();
    expect(compile.mock.calls[0]?.[0].children).toHaveLength(3);
    expect(scene.children).toEqual([]);
  });

  it("ends the race when it breaks once, and the next one starts", async () => {
    const { start, police, picture, race, view, header, parts } = await setup();
    start();
    vi.spyOn(police, "busy", "get").mockImplementationOnce(() => {
      throw new Error("broken on purpose");
    });
    picture();
    expect(race()).toBeUndefined();
    expect(view.race).toMatchObject({ ready: true, track: undefined });
    expect(header.children).toHaveLength(2);
    expect(parts.caught).toEqual([{ part: "race", message: "broken on purpose", count: 1 }]);
    start();
    expect(view.race?.track).toBe("short");
  });

  it("goes away when it breaks again and again, and the game goes on without it", async () => {
    const { start, now, picture, play, race, view, header, slots } = await setup();
    start();
    Object.defineProperty(now, "seat", {
      get() {
        throw new Error("broken on purpose");
      },
    });
    for (let i = 0; i < 3; i++) picture();
    expect([play.race, race(), header.children, slots.size]).toEqual([undefined, undefined, [], 0]);
    expect(view.race).toMatchObject({ ready: false, track: undefined, offer: undefined });
  });

  it("loads after the first picture, and not in the scenes of the tests", async () => {
    const add = vi.fn();
    races({ scenes: true, late: { add } } as unknown as Game);
    expect(add).not.toHaveBeenCalled();
    const part = vi.fn(() => ({ run: vi.fn() }));
    const compile = vi.fn(() => Promise.resolve());
    const game = {
      ...{ scenes: false, late: { add }, guard: { part }, compile, view: { add: vi.fn() } },
      ...{ groundAt: () => 0, players: [fakePlayer(0, { play: {} })], views: [{}] },
      rules: { races: false },
    };
    races(game as unknown as Game);
    expect(add.mock.calls[0]?.[0]).toBe("races");
    expect(compile).not.toHaveBeenCalled();
    const getItem = vi.fn(() => null);
    vi.stubGlobal("window", { document: {}, localStorage: { getItem } });
    const load = add.mock.calls[0]?.[1] as () => Promise<void>;
    // REQ-104: a mode may have no races.
    await load();
    expect(part).not.toHaveBeenCalled();
    game.rules.races = true;
    await load();
    expect(part).toHaveBeenCalledOnce();
    expect(getItem).toHaveBeenCalledWith(RACE_TIMES_KEY);
  });
});
