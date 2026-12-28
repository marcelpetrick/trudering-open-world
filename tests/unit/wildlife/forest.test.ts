// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092, REQ-080: the late part of the wild animals in a game that stands still but for them.
import { Matrix4, type InstancedMesh } from "three";
import { describe, expect, it, vi } from "vitest";
import type { Danger } from "../../../src/game/dangers";
import type { Game } from "../../../src/game/features";
import type { Moment, Work } from "../../../src/game/frame";
import type { Computer } from "../../../src/npc/governor";
import { createParts } from "../../../src/guard/parts";
import { makeHomes } from "../../../src/wildlife/homes";
import { openWildlife, type WildlifePage } from "../../../src/wildlife/forest";
import { parsePlaces, type Spot } from "../../../src/wildlife/places";
import { gridFile, trunksAt } from "./woods";

/** A wood of 1200 m x 1200 m round (0, 0) without a tree. */
const WOOD = gridFile([300, 300, -600, -600, 4], Array<number>(11_250).fill(255));
const STEP = 1 / 60;
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const homes = (seed: number) => makeHomes(parsePlaces(WOOD), seed, trunksAt());

interface Setting {
  readonly search?: string;
  readonly driven?: boolean;
  readonly calm?: boolean;
  readonly bytes?: ArrayBuffer;
}

async function open({ search = "", driven = true, calm = false, bytes = WOOD }: Setting = {}) {
  const page: WildlifePage = {
    location: { search },
    navigator: { webdriver: driven },
    localStorage: { getItem: () => null, setItem: () => undefined },
    matchMedia: (query) => ({ matches: query.includes("reduced-motion") ? calm : true }),
  };
  const [first] = homes(1);
  const player = { ...(first as Spot) };
  player.x += 60;
  const stats = { impacts: 0, ownHorns: 0, bursts: 0, lastBurst: undefined as string | undefined };
  const state = {
    ...{ player, stats, car: { x: 5000, z: 0 }, dangers: [] as Danger[], ground: 0 },
    slot: undefined as Work | undefined,
    mesh: undefined as InstancedMesh | undefined,
    view: {} as { readonly wildlife?: Shown | undefined },
  };
  const computer: Pick<Computer, "mood"> = {};
  const rustle = vi.fn<(level: number) => void>();
  const leave = vi.fn();
  const dangers = vi.fn(() => state.dangers);
  const file = { arrayBuffer: () => Promise.resolve(bytes) };
  const fetchFile = vi.fn<(url: URL) => Promise<typeof file>>(() => Promise.resolve(file));
  const log = vi.fn();
  const parts = createParts(log);
  const game = {
    ...{ play: { car: state.car }, computer },
    ...{ player: () => state.player, ear: () => ({ ...state.player, y: 0 }), dangers },
    ...{ groundAt: () => state.ground, canSee: () => false, collider: trunksAt() },
    audio: {
      // A new object after each change, as in src/audio/facade.ts.
      get stats() {
        return { ...stats };
      },
      rustle,
    },
    guard: parts,
    world: {
      ...{ files: { wildlife: "wildlife.bin.gz?v=1" }, fetchFile },
      manifestUrl: new URL("https://game.test/world/manifest.json"),
    },
    view: { add: (values: object) => (state.view = values) },
    frame: {
      give(list: string, name: string, work: Work) {
        expect([list, name]).toEqual(["step", "wildlife"]);
        expect(state.slot).toBeUndefined();
        state.slot = work;
        return () => (state.slot = undefined);
      },
    },
    join(mesh: InstancedMesh) {
      state.mesh = mesh;
      return leave;
    },
  };
  await openWildlife(game as unknown as Game, page);
  /** One picture with these steps. */
  const picture = (steps = 1, rest = 0) => {
    const { slot } = state;
    slot?.guard?.run(() => slot.run({ steps, rest } as Moment), undefined);
  };
  const seconds = (time: number) => {
    for (let step = 0; step < Math.round(time / STEP); step++) picture();
  };
  const shown = () => state.view.wildlife;
  const placeOf = (slot: number) => {
    const matrix = new Matrix4();
    state.mesh?.getMatrixAt(slot, matrix);
    const [x, y, z] = matrix.elements.slice(12) as [number, number, number];
    return { x, y, z };
  };
  return {
    ...{ state, stats, rustle, leave, dangers, fetchFile, log, parts, computer },
    picture,
    seconds,
    shown,
    placeOf,
  };
}
type Shown = NonNullable<NonNullable<Window["__game"]>["wildlife"]>;
const walkerAt = ({ x, z }: Spot): Danger => ({ kind: "walker", x, z, vx: 0, vz: 0 });

describe("REQ-092 the animals in the game", () => {
  it("reads the woods of the map, and draws the herds round the player", async () => {
    const { state, fetchFile, picture, shown, placeOf } = await open();
    expect(fetchFile.mock.calls.map(([url]) => url.href)).toEqual([
      "https://game.test/world/wildlife.bin.gz?v=1",
    ]);
    expect(shown()).toEqual({ animals: [], drawn: 0 });
    picture();
    const { animals, drawn } = shown() as Shown;
    expect(animals.length).toBeGreaterThan(2);
    expect(drawn).toBe(animals.length);
    expect(state.mesh).toMatchObject({ visible: true, count: drawn });
    const [home] = homes(1);
    const nearest = Math.min(...animals.map((animal) => apart(animal, home as Spot)));
    expect(nearest).toBeLessThan(0.1);
    expect(animals[0]).toMatchObject({ kind: "fawn", state: "graze", y: 0 });
    expect(apart(placeOf(0), animals[0] as Spot)).toBeLessThan(0.05);
  });

  it("takes them away when the player is far", async () => {
    const { state, picture, seconds, shown } = await open();
    picture();
    state.player = { x: 3000, z: 0 };
    seconds(0.3);
    expect(shown()).toEqual({ animals: [], drawn: 0 });
    expect(state.mesh?.visible).toBe(false);
  });

  it.each([
    ["the address", { search: "?seed=7" }, 7],
    ["a browser that a test drives", {}, 1],
  ])("takes the seed of the visit from %s", async (_name, setting, seed) => {
    const { state, picture, shown } = await open(setting);
    const [home] = homes(seed);
    state.player = { ...(home as Spot) };
    picture();
    const nearest = Math.min(...(shown() as Shown).animals.map((one) => apart(one, home as Spot)));
    expect(nearest).toBeLessThan(0.1);
  });

  it("wakes them within 160 m, and on low quality within 110 m", async () => {
    const reach = async (search: string) => {
      const { state, picture, shown } = await open({ search });
      picture();
      return Math.max(...(shown() as Shown).animals.map((one) => apart(one, state.player)));
    };
    expect(await reach("?quality=high")).toBeGreaterThan(115);
    expect(await reach("?quality=low")).toBeLessThan(115);
  });

  it("lets no new ones come while the computer has no time, and those who are there stay", async () => {
    const { state, computer, picture, seconds, shown } = await open();
    computer.mood = () => "pause";
    seconds(2);
    expect(shown()).toEqual({ animals: [], drawn: 0 });
    computer.mood = () => "hold";
    seconds(0.3);
    const awake = (shown() as Shown).animals.length;
    expect(awake).toBeGreaterThan(2);
    // The first ten seconds belong to the fawns.
    expect(new Set((shown() as Shown).animals.map(({ kind }) => kind))).toEqual(new Set(["fawn"]));
    computer.mood = () => "pause";
    seconds(1);
    expect((shown() as Shown).animals).toHaveLength(awake);
    // Without the part that watches the time there is no limit.
    state.player = { x: 3000, z: 0 };
    seconds(0.3);
    expect((shown() as Shown).animals).toHaveLength(0);
    computer.mood = undefined;
    state.player = { ...(homes(1)[0] as Spot) };
    seconds(0.3);
    picture();
    expect((shown() as Shown).animals.length).toBeGreaterThan(2);
  });

  it("draws them between two steps, and moves them only with a step", async () => {
    const { state, seconds, picture, shown, placeOf } = await open();
    picture();
    state.dangers = [walkerAt((shown() as Shown).animals[0] as Spot)];
    seconds(1);
    const { x, z } = (shown() as Shown).animals[0] as Spot;
    picture(1);
    const now = (shown() as Shown).animals[0] as Spot;
    // 9 m/s for a sixtieth of a second.
    expect(apart(now, { x, z })).toBeCloseTo(0.15, 2);
    expect(apart(placeOf(0), { x, z })).toBeLessThan(0.001);
    picture(0, STEP / 2);
    expect((shown() as Shown).animals[0]).toMatchObject({ x: now.x, z: now.z });
    const drawn = placeOf(0);
    expect(drawn.x).toBeCloseTo((x + now.x) / 2, 4);
    expect(drawn.z).toBeCloseTo((z + now.z) / 2, 4);
  });

  it("asks for the dangers once for a picture, and only while an animal is awake", async () => {
    const { state, dangers, picture } = await open();
    picture(4);
    expect(dangers).not.toHaveBeenCalled();
    picture(4);
    expect(dangers).toHaveBeenCalledOnce();
    picture(0);
    expect(dangers).toHaveBeenCalledOnce();
    state.player = { x: 3000, z: 0 };
    picture(20);
    picture(20);
    dangers.mockClear();
    picture();
    expect(dangers).not.toHaveBeenCalled();
  });

  it.each([
    [false, 0.25, 0.36],
    [true, 0.05, 0.101],
  ])("bounds lower for players who ask for calm: %s", async (calm, least, most) => {
    const { state, picture, shown, placeOf } = await open({ calm });
    picture();
    state.dangers = [walkerAt((shown() as Shown).animals[0] as Spot)];
    let highest = 0;
    for (let step = 0; step < 90; step++) {
      picture();
      highest = Math.max(highest, placeOf(0).y);
    }
    expect(highest).toBeGreaterThan(least);
    expect(highest).toBeLessThan(most);
  });
});

describe("REQ-092 what frightens them, and what is heard", () => {
  async function near(metres: number) {
    const world = await open();
    world.picture();
    const [fawn] = (world.shown() as Shown).animals;
    const { x, z } = fawn as Spot;
    world.state.player = { x: x + metres, z };
    const flees = () => (world.shown() as Shown).animals[0]?.state === "flee";
    return { ...world, flees };
  }

  it("runs from a person, and the leaves rustle once for the herd", async () => {
    const { state, rustle, seconds, flees } = await near(13);
    state.dangers = [walkerAt(state.player)];
    seconds(0.1);
    expect(flees()).toBe(true);
    const near8 = rustle.mock.calls.map(([level]) => level);
    expect(near8).toHaveLength(1);
    // 13 m away: 1 / (1 + 13 / 8); it stood still but for some centimetres.
    expect(near8[0]).toBeCloseTo(8 / 21, 2);
  });

  it("makes no sound beyond 40 m", async () => {
    const { state, stats, rustle, seconds, flees } = await near(41);
    stats.ownHorns = 1;
    seconds(0.1);
    expect(flees()).toBe(true);
    expect(rustle).not.toHaveBeenCalled();
    expect(state.dangers).toEqual([]);
  });

  it("runs from a horn and a shot of the player, and from a crash of the vehicle", async () => {
    for (const change of [{ ownHorns: 1 }, { bursts: 1, lastBurst: "shot" }]) {
      const { stats, seconds, flees } = await near(50);
      seconds(0.1);
      expect(flees()).toBe(false);
      Object.assign(stats, change);
      seconds(0.1);
      expect(flees()).toBe(true);
    }
    const far = await near(50);
    far.stats.impacts = 1;
    far.seconds(0.1);
    expect(far.flees()).toBe(false);
    Object.assign(far.state.car, far.state.player);
    far.stats.impacts = 2;
    far.seconds(0.1);
    expect(far.flees()).toBe(true);
  });
});

describe("REQ-080 an error of the animals", () => {
  it("takes them out, frees the mesh and makes new ones, and at the third time none", async () => {
    const { state, leave, dangers, log, picture, shown } = await open();
    for (const time of [1, 2, 3]) {
      picture();
      const { mesh } = state;
      const freed = vi.fn();
      mesh?.geometry.addEventListener("dispose", freed);
      dangers.mockImplementationOnce(() => {
        throw new Error("no list");
      });
      picture();
      expect(freed).toHaveBeenCalledOnce();
      expect(leave).toHaveBeenCalledTimes(time);
      if (time < 3) {
        expect(state.mesh).not.toBe(mesh);
        expect(shown()).toEqual({ animals: [], drawn: 0 });
      }
    }
    expect(state.slot).toBeUndefined();
    expect(shown()).toEqual({ animals: [], drawn: 0 });
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]?.[0]).toBe('An error in the part "wildlife"; the game goes on.');
  });

  it("says that a broken map has no woods, and changes nothing", async () => {
    await expect(open({ bytes: new ArrayBuffer(4) })).rejects.toThrow("Wildlife: bad header");
  });
});
