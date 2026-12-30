// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090, REQ-080: the guests of the bus in the game: they load with the first bus, sit in the model,
// speak to the driver, and leave nothing behind when the vehicle, the people or the part goes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { bus as BUS } from "../../../src/car/busSpec";
import { redHatchback } from "../../../src/car/spec";
import type { Moment, Work } from "../../../src/game/frame";
import { seatOf } from "../../../src/game/play";
import type { People } from "../../../src/npc/scene";
import type { Player } from "../../../src/players/player";
import { createNpcSimulation, type Guest } from "../../../src/npc/simulation";
import * as late from "../../../src/riders/open";
import { busRiders } from "../../../src/riders/scene";
import { berthAt, type Berth } from "../../../src/riders/stops";
import { spoken as german } from "../../../src/text/de";
import { say, setLanguage } from "../../../src/text/language";
import { asVehicle, fakeVehicle, flatGame } from "../game/flatGame";
import { gameOfOne, lawOf } from "../game/players";
import { busAt, site, street } from "./street";

vi.mock("../../../src/riders/open", async (original) => {
  const real = await original<typeof late>();
  return { ...real, openRiders: vi.fn(real.openRiders) };
});
const openRiders = vi.mocked(late.openRiders);
beforeEach(() => void openRiders.mockClear());
afterEach(() => {
  setLanguage();
});

/** Other work may keep the machine busy. */
const SLOW = 60_000;
const PATH = { xz: [-60, 600, -60, 1900], e: [0, 1, 0] };
const graph = street(PATH);

const newBus = () => {
  const model = { ...fakeVehicle(BUS), doors: vi.fn(), riders: vi.fn() };
  const last = <T>(calls: T[][]) => calls.at(-1);
  return {
    model,
    vehicle: asVehicle(model),
    doors: () => last(model.doors.mock.calls),
    /** How many people the model shows. */
    seated: () => {
      const [seats = []] = (last(model.riders.mock.calls) ?? []) as unknown[][];
      return seats.filter((one) => one !== undefined).length;
    },
  };
};

/** A layer of the people with the real simulation, and what hangs on it. */
function newLayer() {
  const simulation = createNpcSimulation(graph, { seed: 1 });
  let hosted: (() => readonly Guest[]) | undefined;
  const layer = {
    simulation,
    host: (next: typeof hosted) => (hosted = next),
  } as unknown as People;
  return { layer, simulation, guests: () => hosted?.(), hosts: () => hosted !== undefined };
}

function setup({
  scenes = false,
  roads = true,
  people = true,
  lanes = true,
}: { scenes?: boolean; roads?: boolean; people?: boolean; lanes?: boolean } = {}) {
  const bus = newBus();
  const flat = flatGame({}, { vehicle: bus.vehicle, mode: { ground: "car", flying: false } });
  const { play, parts } = flat;
  const slots = new Map<string, Work>();
  const queue: { name: string; load: () => unknown }[] = [];
  const now = {
    ...{ held: false, busy: false, sees: true, calm: false },
    people: people ? newLayer() : undefined,
  };
  let listener: (layer: People) => void = () => undefined;
  let view: Pick<NonNullable<Window["__game"]>, "riders"> = {};
  const notes = vi.fn<Player["notes"]["show"]>();
  const missing = vi.fn();
  const game = gameOfOne({
    ...{ scenes, play, place: flat.player, bodiesNow: flat.bodiesNow },
    seat: () => seatOf(flat.player().state, play.vehicle.spec.id),
    held: () => now.held,
    police: lawOf({
      get busy() {
        return now.busy;
      },
    }),
    calm: () => now.calm,
    canSee: () => now.sees,
    grid: () => createCarCollisionGrid([]),
    guard: Object.assign(Object.create(parts) as typeof parts, { missing }),
    late: { add: (name: string, load: () => unknown) => void queue.push({ name, load }) },
    notes: { show: notes },
    frame: {
      give(list: string, name: string, work: Work) {
        slots.set(`${list} ${name}`, work);
        return () => void slots.delete(`${list} ${name}`);
      },
    },
    view: { add: (more: typeof view) => (view = more) },
    people: () => now.people?.simulation,
    onPeople(next: typeof listener) {
      listener = next;
      if (now.people) next(now.people.layer);
    },
    lanes: lanes ? graph : undefined,
    street: { busStops: [site(80), site(150)] },
    world: {
      roads: roads && {
        surfaceAt: (x: number) => (Math.abs(x) < 3 ? "carriageway" : "sidewalk"),
      },
    },
  });
  play.session = { ...play.session, car: { ...play.car, ...busAt(-200), speed: 0 } };
  busRiders(game);

  function picture(steps = 1) {
    const work = slots.get("step riders");
    work?.guard?.run(() => {
      work.run({ steps, seconds: steps / 60 } as Moment);
    }, undefined);
  }
  const state = () => view.riders;
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 12; i++) picture(5);
  };
  function until(done: () => boolean, seconds = 60) {
    for (let i = 0; !done(); i++) {
      if (i > seconds * 12) throw new Error("it took too long");
      picture(5);
    }
  }
  const load = async () => {
    for (const { load: work } of queue.splice(0)) await work();
  };
  const place = (z: number, speed = 0) => {
    play.session = { ...play.session, car: { ...play.car, ...busAt(z), speed } };
  };
  /** The bus with its guests, and people at the stops. */
  async function started() {
    picture();
    await load();
    now.sees = false;
    while (!state()?.ready) picture();
    place(20);
    run(1);
    now.sees = true;
  }
  return {
    ...{ bus, play, parts, slots, queue, now, notes, missing, picture, run, until, load, place },
    ...{ started, state, game },
    texts: () =>
      notes.mock.calls.map(([id, text]) => `${id}: ${typeof text === "string" ? text : text()}`),
    /** The guard of the people has made a new layer. */
    renew() {
      const next = newLayer();
      now.people = next;
      listener(next.layer);
    },
    /** Rides from the first stop with somebody. */
    async rides() {
      await started();
      const [first] = state()?.waiting ?? [];
      if (!first) throw new Error("nobody waits");
      const { z } = berthAt(first.berth as Berth);
      place(z + BUS.exit.along);
      until(() => state()?.stage === "served");
      run(1);
      return first;
    },
  };
}

describe("the late part (REQ-080, REQ-090)", () => {
  it("loads once, with the first bus", { timeout: SLOW }, async () => {
    const scene = setup();
    scene.play.vehicle = asVehicle(fakeVehicle(redHatchback));
    scene.picture();
    expect(scene.queue).toEqual([]);
    expect(scene.state()).toEqual({ ready: false });
    scene.play.vehicle = scene.bus.vehicle;
    scene.picture();
    scene.picture();
    expect(scene.queue.map(({ name }) => name)).toEqual(["the passengers of the bus"]);
    await scene.load();
    scene.play.vehicle = asVehicle(fakeVehicle(redHatchback));
    scene.picture();
    scene.play.vehicle = scene.bus.vehicle;
    scene.picture();
    expect(scene.queue).toEqual([]);
    expect(openRiders).toHaveBeenCalledOnce();
    expect(scene.now.people?.hosts()).toBe(true);
  });

  it("says that it did not load, and the next bus asks again", { timeout: SLOW }, async () => {
    const scene = setup();
    openRiders.mockImplementationOnce(() => {
      throw new Error("offline");
    });
    scene.picture();
    await scene.load();
    expect(scene.missing).toHaveBeenCalledWith("The passengers of the bus do not load: offline");
    scene.picture();
    expect(scene.queue).toEqual([]);
    scene.play.vehicle = asVehicle(fakeVehicle(redHatchback));
    scene.picture();
    scene.play.vehicle = scene.bus.vehicle;
    scene.picture();
    expect(scene.queue).toHaveLength(1);
  });

  it.each([{ scenes: true }, { roads: false }, { people: false }, { lanes: false }])(
    "stays away with %o",
    (options) => {
      const scene = setup(options);
      expect(scene.slots.size).toBe(0);
      expect(scene.state()).toBeUndefined();
    },
  );
});

describe("the bus with guests (REQ-090)", () => {
  it("opens its doors, shows who sits in it, and tells the driver", { timeout: SLOW }, async () => {
    const scene = setup();
    const { ids } = await scene.rides();
    expect(scene.state()?.aboard?.slice().sort()).toEqual([...ids].sort());
    expect(scene.bus.seated()).toBe(ids.length);
    expect(scene.bus.doors()).toEqual([0, 0]);
    const fronts = scene.bus.model.doors.mock.calls.map(([front]) => front as number);
    expect(Math.max(...fronts)).toBe(1);
    expect(fronts.some((share) => share > 0 && share < 1)).toBe(true);
    const texts = scene.texts();
    expect(texts.some((text) => text.startsWith("bus: Next bus stop: "))).toBe(true);
    expect(texts).toContain(`bus: ${say().bus.doors}`);
    expect(texts.at(-1)).toBe(`bus: ${say().bus.riders({ riders: ids.length })}`);
    // The same note in the language that the player chooses now.
    setLanguage(german);
    expect(scene.texts()).toContain("bus: Türen offen. Bitte warten.");
  });

  it("tells a driver who rolls through the stop to stop", { timeout: SLOW }, async () => {
    const scene = setup();
    await scene.started();
    const [first] = scene.state()?.waiting ?? [];
    scene.place((first?.berth as Berth).z, 1);
    scene.run(2);
    expect(scene.texts().at(-1)).toBe(`bus: ${say().bus.stop}`);
  });

  it("with less motion a door is open or shut", { timeout: SLOW }, async () => {
    const scene = setup();
    scene.now.calm = true;
    await scene.rides();
    const fronts = scene.bus.model.doors.mock.calls.map(([front]) => front as number);
    expect(new Set(fronts)).toEqual(new Set([0, 1]));
  });

  it.each([
    ["the player gets out", { mode: { ground: "walk", flying: false } }, {}],
    ["the police hold the player", {}, { held: true }],
    ["the police stand at the bus", {}, { busy: true }],
  ] as const)(
    "the riders stay aboard and the doors shut when %s",
    { timeout: SLOW },
    async (_, play, now) => {
      const scene = setup();
      await scene.started();
      const [first] = scene.state()?.waiting ?? [];
      scene.place((first?.berth as Berth).z);
      scene.until(() => (scene.state()?.aboard?.length ?? 0) > 1);
      Object.assign(scene.play, play);
      Object.assign(scene.now, now);
      scene.run(3);
      const aboard = scene.state()?.aboard ?? [];
      expect(aboard.length).toBeGreaterThan(1);
      expect(scene.bus.seated()).toBe(aboard.length);
      expect(scene.bus.doors()).toEqual([0, 0]);
      scene.run(5);
      expect(scene.state()?.aboard).toEqual(aboard);
    },
  );
});

describe("when the ride ends early (REQ-090)", () => {
  it("another vehicle: they walk on, and the old model is empty", { timeout: SLOW }, async () => {
    const scene = setup();
    const { ids } = await scene.rides();
    const people = scene.now.people as ReturnType<typeof newLayer>;
    scene.play.vehicle = asVehicle(fakeVehicle(redHatchback));
    scene.picture();
    expect(scene.bus.seated()).toBe(0);
    expect(scene.bus.doors()).toEqual([0, 0]);
    expect(scene.state()?.aboard).toEqual([]);
    const outside = () => people.guests()?.map(({ id }) => id) ?? [];
    expect(outside()).toEqual(expect.arrayContaining([...ids]));
    scene.until(() => ids.every((id) => !outside().includes(id)));
    // Each of them is now one of the crowd, once.
    const crowd = people.simulation.pedestrians.map(({ id }) => id);
    expect(crowd.filter((id) => ids.includes(id)).sort()).toEqual([...ids].sort());
    expect(scene.state()?.adopted?.slice().sort()).toEqual([...ids].sort());
  });

  it.each([1, 5])(
    "another bus: they walk on from the first one and do not jump into it (%s steps)",
    { timeout: SLOW },
    async (steps) => {
      const scene = setup();
      const { ids } = await scene.rides();
      const { x, z } = scene.play.car;
      const other = newBus();
      const nextStops = () => scene.texts().filter((text) => text.includes("Next bus stop")).length;
      const told = nextStops();
      scene.play.vehicle = other.vehicle;
      scene.place(z - 60);
      // A picture without a step moves nobody.
      scene.picture(0);
      expect(other.seated()).toBe(0);
      expect(scene.state()?.aboard).toHaveLength(ids.length);
      scene.picture(steps);
      expect(scene.bus.seated()).toBe(0);
      expect(scene.bus.doors()).toEqual([0, 0]);
      expect(scene.state()?.aboard).toEqual([]);
      const out = scene.state()?.guests?.filter(({ id }) => ids.includes(id)) ?? [];
      expect(out).toHaveLength(ids.length);
      for (const one of out) expect(Math.hypot(one.x - x, one.z - z)).toBeLessThan(12);
      scene.run(1);
      expect(other.seated()).toBe(0);
      expect(other.doors()).toEqual([0, 0]);
      expect(nextStops()).toBe(told);
      // Once people wait again, the driver of the new bus hears where.
      scene.now.sees = false;
      scene.until(() => nextStops() > told, 300);
    },
  );

  it("the bus explodes: everybody stands outside, away from it", { timeout: SLOW }, async () => {
    const scene = setup();
    const { ids } = await scene.rides();
    scene.play.session = { ...scene.play.session, wreck: 0 };
    scene.picture();
    expect(scene.bus.seated()).toBe(0);
    const { x, z } = scene.play.car;
    const out = scene.state()?.guests?.filter(({ id }) => ids.includes(id)) ?? [];
    expect(out).toHaveLength(ids.length);
    for (const one of out) expect(Math.hypot(one.x - x, one.z - z)).toBeGreaterThanOrEqual(8);
  });

  it(
    "new people in the streets: the bus is empty, with new numbers",
    { timeout: SLOW },
    async () => {
      const scene = setup();
      const { ids } = await scene.rides();
      const old = scene.now.people as ReturnType<typeof newLayer>;
      scene.renew();
      scene.picture();
      expect(old.hosts()).toBe(false);
      expect(scene.now.people?.hosts()).toBe(true);
      expect(scene.bus.seated()).toBe(0);
      expect(scene.state()?.aboard).toEqual([]);
      scene.run(1);
      const waiting = scene.state()?.waiting?.flatMap((group) => group.ids) ?? [];
      expect(waiting.length).toBeGreaterThan(0);
      expect(Math.min(...waiting)).toBeGreaterThan(Math.max(...ids));
    },
  );

  it("no people any more: nobody is in the bus or at the stops", { timeout: SLOW }, async () => {
    const scene = setup();
    await scene.rides();
    scene.now.people = undefined;
    scene.run(1);
    expect(scene.state()).toMatchObject({ aboard: [], waiting: [], guests: [] });
    expect(scene.bus.seated()).toBe(0);
  });

  it(
    "an error of its own: it starts again twice, and then stays away",
    { timeout: SLOW },
    async () => {
      const scene = setup();
      await scene.rides();
      for (const left of [1, 1, 0]) {
        scene.parts.breakNext("bus riders");
        scene.picture();
        expect(scene.bus.seated()).toBe(0);
        expect(scene.now.people?.hosts()).toBe(false);
        expect(scene.slots.size).toBe(left);
        scene.picture();
        await scene.load();
        scene.picture();
        expect(scene.now.people?.hosts()).toBe(left === 1);
      }
      expect(scene.state()).toEqual({ ready: false });
      expect(scene.parts.caught).toMatchObject([{ part: "bus riders", count: 3 }]);
    },
  );

  it("an error while it still loads: only the new one comes", { timeout: SLOW }, async () => {
    const scene = setup();
    scene.picture();
    const [first] = scene.queue.splice(0);
    scene.parts.breakNext("bus riders");
    scene.picture();
    await first?.load();
    expect(openRiders).not.toHaveBeenCalled();
    scene.picture();
    await scene.load();
    expect(openRiders).toHaveBeenCalledOnce();
  });
});
