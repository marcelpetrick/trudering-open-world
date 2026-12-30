// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: the parts of one step and one picture: their order, an error in one of them, and what runs
// in a house, in the scenes of the tests, while the game rests and after a lost graphics context.
import { describe, expect, it, vi } from "vitest";
import {
  BEGIN,
  PICTURE_ORDER,
  STEP_ORDER,
  createFrame,
  type FrameOptions,
  type Moment,
  type OwnWorks,
  type PlayerMoment,
  type Work,
} from "../../../src/game/frame";
import type { Mode } from "../../../src/game/mode";
import { STEP } from "../../../src/game/walker";
import { RESTARTS, createParts, type Part } from "../../../src/guard/parts";
import type { Player } from "../../../src/players/player";
import type { View } from "../../../src/views/view";
import { fakePlayer, fakeView } from "./players";

const GUARDED = ["police", "arrest", "crows", "errands", "maps", "dial"];

/** One piece of work for each of these names. */
const works = (slots: readonly { readonly name: string }[], work: (name: string) => object) =>
  Object.fromEntries(slots.map(({ name }) => [name, work(name)])) as never;
const STEP_PARTS = [...BEGIN, ...STEP_ORDER];
const ONE = fakePlayer(0);
const alone = { players: [ONE], views: [fakeView(ONE)] };
const quiet = {
  ...alone,
  ...{ scenes: false, view: () => "walk", indoors: () => false },
  loop: {
    ...{ most: 1, clock: () => 0, full: () => false },
    ...{ begin: vi.fn(), wind: vi.fn(), drawn: vi.fn() },
  },
} as const satisfies Partial<FrameOptions>;

/** A game whose parts only write their names down; `broken` parts throw. */
function game({ scenes = false }: { scenes?: boolean } = {}) {
  const ran: string[] = [];
  const broken = new Set<string>();
  const noted: string[] = [];
  const sections: string[] = [];
  const now = { view: "walk" as Mode, indoors: false, full: false };
  const parts = createParts((text) => noted.push(text));
  const guards = new Map<string, Part>(
    GUARDED.map((name) => [name, parts.part(name, { off: () => ran.push(`${name} off`) })]),
  );
  const moments: Record<string, PlayerMoment> = {};
  /** What a part does to the game beside its name. */
  const does: Record<string, () => void> = {};
  const work = (name: string): Work<"player"> => {
    const guard = guards.get(name);
    return {
      run(moment) {
        moments[name] = { ...moment };
        if (broken.has(name)) throw new Error(`${name} is broken`);
        ran.push(name);
        does[name]?.();
        if (name === "car") processor.time += moment.steps * processor.step;
      },
      ...(guard && { guard, instead: () => ran.push(`no ${name}`) }),
    };
  };
  /** The clock of the processor: a step takes `step` ms. */
  const processor = { time: 0, step: 0 };
  const loop = {
    most: 0.5,
    clock: () => processor.time,
    begin: vi.fn(),
    wind: vi.fn(),
    full: () => now.full,
    drawn: vi.fn(),
  };
  const frame = createFrame({
    ...{ ...alone, scenes },
    step: works(STEP_PARTS, work),
    picture: works(PICTURE_ORDER, work),
    view: () => now.view,
    indoors: () => now.indoors,
    loop,
    profile: {
      begin: (name) => sections.push(`+${name}`),
      end: (name) => sections.push(`-${name}`),
      count: (name) => sections.push(name),
    },
  });
  /** What ran since the last call. */
  const take = () => ran.splice(0);
  return { frame, now, ran, broken, does, noted, moments, processor, sections, loop, take };
}

type Game = ReturnType<typeof game>;

const BEGINNING = ["clock", "sight", "posts", "door", "input"];

describe("the order of the parts", () => {
  it("is that of one step on foot, in the car and in the air", () => {
    const { frame, now, take } = game();
    frame.step(STEP, 1, 0);
    const common = [
      ...["sounds", "police", "repair", "line", "figure", "arrest", "cats", "streets", "focus"],
      ...["sun", "crows", "people", "mix"],
    ];
    expect(take()).toEqual([
      ...BEGINNING,
      ...["nearDoor", "picnic", "solids", "car", "vehicles", "walker"],
      "arrestView",
      ...common,
    ]);
    now.view = "car";
    frame.step(STEP, 1, 0);
    expect(take()).toEqual([
      ...BEGINNING,
      ...["nearDoor", "picnic", "solids", "car", "vehicles", "chase"],
      "arrestView",
      ...common,
    ]);
    now.view = "fly";
    frame.step(STEP, 1, 0);
    expect(take()).toEqual([
      ...BEGINNING,
      ...["nearDoor", "picnic", "plane", "solids", "car", "vehicles"],
      "arrestView",
      ...common,
    ]);
  });

  it("is that of one picture", () => {
    const { frame, take } = game();
    frame.draw();
    expect(take()).toEqual([
      ...["effects", "shake", "trees", "roads", "pose", "errands", "buttons", "doorHint"],
      ...["maps", "dial", "people", "streetView", "contact", "world", "counts", "steady"],
    ]);
  });

  it("REQ-104 fills the buffers for a view right before its picture, and then for the next one", () => {
    const seen: string[] = [];
    const two = [fakePlayer(0), fakePlayer(1)];
    const work = (name: string) => ({
      run: (_: Moment, whom?: Player | View) => {
        const player = whom && "player" in whom ? whom.player : undefined;
        seen.push(player ? `${name} ${player.id}` : name);
      },
    });
    const frame = createFrame({
      ...quiet,
      ...{ players: two, views: two.map((player) => fakeView(player)) },
      step: works(STEP_PARTS, work),
      picture: works(PICTURE_ORDER, work),
    });
    frame.give("picture", "bikes", work("bikes"));
    frame.draw();
    expect(seen.slice(seen.indexOf("people 0"))).toEqual([
      ...["people 0", "streetView 0", "bikes 0", "contact 0", "world 0"],
      ...["people 1", "streetView 1", "bikes 1", "contact 1", "world 1"],
      ...["counts", "steady 0", "steady 1"],
    ]);
    // The other slots go on in turns, one after the other for all views.
    expect(seen.slice(0, 4)).toEqual(["effects", "shake 0", "shake 1", "trees"]);
  });

  it("does not depend on the order in which the game gives the work", () => {
    const seen: string[] = [];
    const work = (name: string) => ({ run: () => seen.push(name) });
    const frame = createFrame({
      ...quiet,
      step: works(STEP_PARTS.toReversed(), work),
      picture: works(PICTURE_ORDER.toReversed(), work),
    });
    frame.step(0, 0, 0);
    expect(seen.slice(0, 6)).toEqual([...BEGINNING, "nearDoor"]);
    expect(seen.at(-1)).toBe("mix");
    seen.length = 0;
    frame.draw();
    expect(seen.slice(0, 2)).toEqual(["effects", "shake"]);
  });

  it("has each name once", () => {
    for (const slots of [STEP_PARTS, PICTURE_ORDER]) {
      const names = slots.map(({ name }) => name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("is a shorter one in a house, from the step in which the door opens", () => {
    const { frame, now, moments, take } = game();
    now.indoors = true;
    frame.step(STEP, 1, 0);
    expect(take()).toEqual([
      ...BEGINNING,
      ...["car", "vehicles", "rooms", "police", "crowsRest", "lineInside", "mix"],
    ]);
    expect([moments.door?.indoors, moments.car?.indoors]).toEqual([false, true]);
    frame.draw();
    expect(take()).toEqual([
      ...["effects", "arrival", "errands", "buttons", "doorHint", "maps", "dial", "house"],
    ]);
  });
});

describe("what the parts read", () => {
  it("is the time, the steps, the view and the place of this picture", () => {
    const { frame, now, moments } = game();
    now.view = "car";
    frame.step(0.05, 3, 0.004);
    frame.step(0.02, 1, 0.007);
    expect(moments.chase).toEqual({
      ...{ seconds: 0.02, steps: 1, rest: 0.007, ticks: 4 },
      ...{ view: "car", indoors: false, first: true },
    });
    expect(frame.drawn).toEqual({ frames: 0, ticks: 0 });
    frame.draw();
    frame.step(0, 0, 0);
    expect(frame.drawn).toEqual({ frames: 1, ticks: 4 });
    expect(frame.now.ticks).toBe(4);
  });

  it("keeps the view of the step when a part changes it, and the picture has the new one", () => {
    const { frame, now, does, moments, take } = game();
    now.view = "car";
    // The car explodes and throws the player out.
    does.car = () => (now.view = "walk");
    frame.step(STEP, 1, 0);
    frame.draw();
    expect(moments.line?.view).toBe("car");
    expect(moments.pose?.view).toBe("walk");
    expect(take()).not.toContain("walker");
  });

  it("is one object for the whole game", () => {
    const { frame } = game();
    const { now } = frame;
    frame.step(STEP, 1, 0);
    frame.draw();
    expect(frame.now).toBe(now);
  });
});

describe("a part that throws", () => {
  it("does not stop the others, and says what holds without it", () => {
    const { frame, broken, noted, take } = game();
    broken.add("police").add("errands");
    frame.step(STEP, 1, 0);
    const step = take();
    expect(step).toContain("no police");
    expect(step.slice(step.indexOf("no police"))).toEqual([
      ...["no police", "repair", "line", "figure", "arrest", "cats", "streets", "focus", "sun"],
      ...["crows", "people", "mix"],
    ]);
    frame.draw();
    expect(take()).toEqual([
      ...["effects", "shake", "trees", "roads", "pose", "errands off", "no errands", "buttons"],
      ...[
        "doorHint",
        "maps",
        "dial",
        "people",
        "streetView",
        "contact",
        "world",
        "counts",
        "steady",
      ],
    ]);
    expect(noted).toHaveLength(2);
  });

  it("stays off without a restart, and the picture goes on", () => {
    const { frame, broken, noted, take } = game();
    broken.add("maps");
    frame.draw();
    broken.clear();
    take();
    frame.draw();
    expect(take()).toContain("no maps");
    expect(noted).toHaveLength(1);
  });

  it("starts again when it can", () => {
    const police = vi.fn(() => {
      if (police.mock.calls.length <= RESTARTS) throw new Error("not yet");
    });
    const instead = vi.fn();
    const guard = createParts(vi.fn()).part("police", { off: vi.fn(), restart: vi.fn() });
    const work = (name: string) =>
      name === "police" ? { guard, run: police, instead } : { run: vi.fn() };
    const frame = createFrame({
      ...quiet,
      step: works(STEP_PARTS, work),
      picture: works(PICTURE_ORDER, work),
    });
    for (let step = 0; step < RESTARTS + 2; step++) frame.step(0, 0, 0);
    expect(police).toHaveBeenCalledTimes(RESTARTS + 2);
    expect(instead).toHaveBeenCalledTimes(RESTARTS);
  });

  it("is seen when it belongs to the core: no part follows, and the loop gets the error", () => {
    const { frame, broken, noted, loop, take } = game();
    broken.add("car");
    const next = frame.loop(0);
    expect(() => {
      next(16);
    }).toThrow("car is broken");
    expect(take().at(-1)).toBe("solids");
    expect(noted).toEqual([]);
    expect(loop.drawn).not.toHaveBeenCalled();
    expect(frame.drawn.frames).toBe(0);
  });
});

describe("the scenes of the tests", () => {
  it("have no door, police, crows, errands and maps", () => {
    const { frame, take } = game({ scenes: true });
    frame.step(STEP, 1, 0);
    expect(take()).toEqual([
      ...["clock", "sight", "posts", "input", "picnic", "solids", "car"],
      ...[
        "vehicles",
        "walker",
        "sounds",
        "repair",
        "line",
        "figure",
        "cats",
        "streets",
        "focus",
        "sun",
        "people",
        "mix",
      ],
    ]);
    frame.draw();
    expect(take()).toEqual([
      ...[
        "effects",
        "shake",
        "trees",
        "roads",
        "pose",
        "buttons",
        "people",
        "streetView",
        "contact",
      ],
      ...["world", "counts", "steady"],
    ]);
  });
});

describe("the loop", () => {
  it("plays the steps that fit into the time, and keeps the rest", () => {
    const { frame, loop, moments } = game();
    const next = frame.loop(1000);
    next(1000 + 2.5 * STEP * 1000);
    expect(moments.clock).toMatchObject({ steps: 2, ticks: 2 });
    expect(moments.clock?.seconds).toBeCloseTo(2.5 * STEP, 9);
    expect(moments.clock?.rest).toBeCloseTo(0.5 * STEP, 9);
    next(1000 + 3.25 * STEP * 1000);
    expect(moments.clock).toMatchObject({ steps: 1, ticks: 3 });
    expect(frame.drawn).toEqual({ frames: 2, ticks: 3 });
    const times = [1000 + 2.5 * STEP * 1000, 1000 + 3.25 * STEP * 1000];
    for (const work of [loop.begin, loop.wind, loop.drawn]) {
      expect(work.mock.calls).toEqual(times.map((time) => [time]));
    }
  });

  it("runs every part without a step when the pictures come faster than the steps", () => {
    const { frame, moments, take } = game();
    frame.loop(0)(1);
    expect(moments.car).toMatchObject({ steps: 0, ticks: 0, seconds: 0.001 });
    expect(take()).toContain("world");
  });

  it("goes on without a picture while the graphics card is behind", () => {
    const { frame, now, loop, sections, take } = game();
    now.full = true;
    frame.loop(0)(20);
    expect(take().at(-1)).toBe("mix");
    expect(loop.drawn).not.toHaveBeenCalled();
    expect(sections.at(-1)).toBe("skipped");
    expect(sections).not.toContain("+draw");
    expect(frame.now.first).toBe(true);
  });

  it("rests while nobody calls it, and does not catch up with that time", () => {
    const { frame, moments, take } = game();
    frame.loop(0)(20);
    const { ticks } = frame.now;
    take();
    // A lost graphics context or a hidden tab: the browser asks for no picture for an hour.
    expect(take()).toEqual([]);
    expect(frame.now.ticks).toBe(ticks);
    frame.loop(3_600_000)(3_600_000 + 20);
    expect(moments.clock?.steps).toBeLessThanOrEqual(2);
  });

  it("catches up with half a second at most when the time jumps", () => {
    const { frame, moments } = game();
    frame.loop(0)(3_600_000);
    expect(moments.clock).toMatchObject({ seconds: 0.5, steps: 30 });
  });
});

describe("REQ-073 a processor that is slowed down by heat", () => {
  /** Plays pictures of `draw` ms after each other; returns the steps of each one. */
  function pictures(count: number, draw: number, { frame, moments, processor }: Game) {
    const next = frame.loop(0);
    let time = draw;
    return Array.from({ length: count }, () => {
      const start = processor.time;
      next(time);
      time += processor.time - start + draw;
      return moments.clock?.steps;
    });
  }

  it("does not make the next picture late as well: the steps of one take 150 ms at most", () => {
    const of = game();
    of.processor.step = 15;
    // A picture of 200 ms: its steps take 150 ms, and the game is a little slower than the clock.
    expect(pictures(8, 50, of)).toEqual([3, 5, 8, 10, 10, 10, 10, 10]);
    expect(of.moments.clock?.seconds).toBeCloseTo(10 * STEP, 9);
  });

  it("plays 9 steps in a picture, however long they take", () => {
    const of = game();
    // Longer than the 16.7 ms that a step plays: with all steps every picture would have 30.
    of.processor.step = 40;
    expect(pictures(6, 20, of)).toEqual([1, 3, 9, 9, 9, 9]);
  });

  it("is soon on time again after a long stop", () => {
    const { frame, moments, processor } = game();
    processor.step = 10;
    const next = frame.loop(0);
    next(20);
    // Pictures without a step say nothing about the cost of one.
    next(21);
    next(1021);
    expect(moments.clock).toMatchObject({ steps: 15, seconds: 15 * STEP });
    expect(processor.time).toBe(16 * 10);
  });

  it("plays up to 30 steps in a picture when only the graphics card is slow", () => {
    const { frame, moments, processor } = game();
    processor.step = 1;
    const next = frame.loop(0);
    next(20);
    next(1020);
    expect(moments.clock?.steps).toBe(30);
  });
});

describe("a lost graphics context", () => {
  it("makes the next picture the first one again", () => {
    const { frame, moments } = game();
    expect(frame.now.first).toBe(true);
    frame.draw();
    expect(moments.world?.first).toBe(true);
    frame.draw();
    expect(moments.world?.first).toBe(false);
    frame.renew();
    frame.draw();
    expect(moments.world?.first).toBe(true);
    expect(frame.now.first).toBe(false);
  });

  it("stays a first picture in a house, which draws nothing of the world", () => {
    const { frame, now } = game();
    now.indoors = true;
    frame.draw();
    expect(frame.now.first).toBe(true);
    now.indoors = false;
    frame.draw();
    expect(frame.now.first).toBe(false);
  });
});

describe("the profile", () => {
  it("has one section for parts of the same name that follow each other", () => {
    const { frame, now, sections } = game();
    frame.loop(0)(20);
    expect(sections).toEqual([
      ...["+update", "+car", "-car", "+walker", "-walker", "+cats", "-cats"],
      ...["+streets", "-streets", "+crows", "-crows", "+npc", "-npc", "-update", "+draw"],
      ...["+trees", "-trees", "+roads", "-roads", "+figure", "-figure", "+map", "-map"],
      ...["+npc", "-npc", "+streetView", "-streetView", "+contact", "-contact"],
      ...["+render", "-render", "-draw"],
    ]);
    sections.length = 0;
    now.view = "car";
    frame.step(0, 0, 0);
    expect(sections).not.toContain("+walker");
  });

  it("needs a last part without a section, so that each section ends", () => {
    for (const slots of [STEP_ORDER, PICTURE_ORDER] as (readonly { section?: string }[])[]) {
      expect(slots.at(-1)?.section).toBeUndefined();
    }
    expect(PICTURE_ORDER.findLast(({ name }) => name === "house")).not.toHaveProperty("section");
  });
});

describe("REQ-045 the open slots, which a feature fills from its own file", () => {
  const STEP_SLOTS = [
    "honk",
    "boost",
    "riders",
    "throws",
    "race",
    "checks",
    "wildlife",
    "governor",
    "mode",
  ] as const;
  const PICTURE_SLOTS = ["throws", "gauges", "subtitles", "race", "mode"] as const;

  /** A game in which every open slot has work. */
  function full(options?: { scenes?: boolean }) {
    const of = game(options);
    const note = (name: string) => ({ run: () => of.ran.push(`(${name})`) });
    for (const name of STEP_SLOTS) of.frame.give("step", name, note(name));
    for (const name of PICTURE_SLOTS) of.frame.give("picture", name, note(name));
    return of;
  }
  /** Each open slot that ran, with the part before it. */
  const places = (ran: readonly string[]) =>
    ran.flatMap((name, at) => (name.startsWith("(") ? [`${ran[at - 1] ?? ""} ${name}`] : []));

  it("lie at their places in the step and in the picture", () => {
    const { frame, take } = full();
    frame.step(STEP, 1, 0);
    expect(places(take())).toEqual([
      ...["input (honk)", "solids (boost)", "vehicles (riders)", "(riders) (throws)"],
      ...["(throws) (race)", "arrestView (mode)", "police (checks)"],
      ...["people (wildlife)", "mix (governor)"],
    ]);
    frame.draw();
    const picture = take();
    expect(places(picture)).toEqual([
      ...[
        "effects (throws)",
        "dial (gauges)",
        "(gauges) (subtitles)",
        "(subtitles) (race)",
        "(race) (mode)",
      ],
    ]);
    // The contact shade needs the figure where it is drawn.
    expect(picture.indexOf("contact")).toBeGreaterThan(picture.indexOf("pose"));
  });

  it("run in a house only when they have to do with the player or the police", () => {
    const { frame, now, take } = full();
    now.indoors = true;
    frame.step(STEP, 1, 0);
    expect(places(take())).toEqual([
      ...[
        "input (honk)",
        "(honk) (boost)",
        "vehicles (race)",
        "rooms (mode)",
        "police (checks)",
        "mix (governor)",
      ],
    ]);
    frame.draw();
    expect(places(take())).toEqual([
      ...["dial (gauges)", "(gauges) (subtitles)", "(subtitles) (race)", "(race) (mode)"],
    ]);
  });

  it("leave the scenes of the tests as they are, but for the keys of the player", () => {
    const { frame, take } = full({ scenes: true });
    frame.step(STEP, 1, 0);
    expect(places(take())).toEqual(["input (honk)", "solids (boost)"]);
    // Work for a slot that is not there is not kept, and its owner may still take it back.
    const [run, away] = [vi.fn(), vi.fn()];
    away.mockImplementation(frame.give("picture", "gauges", { run }));
    expect(away).not.toThrow();
    frame.draw();
    expect(places(take())).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it("take their work late, and give it back", () => {
    const { frame, moments, take } = game();
    frame.step(STEP, 1, 0);
    expect(take()).not.toContain("late");
    const seen: Moment[] = [];
    const away = frame.give("step", "boost", { run: (now) => seen.push({ ...now }) });
    frame.step(STEP, 2, 0.001);
    // Once in each of the two steps, as the car after it.
    expect(seen).toHaveLength(2);
    expect(seen.at(-1)).toEqual(moments.car);
    away();
    frame.step(STEP, 1, 0);
    expect(seen).toHaveLength(2);
  });

  it("refuse a second work, and keep that of the next owner", () => {
    const { frame } = game();
    const [first, second] = [vi.fn(), vi.fn()];
    const away = frame.give("step", "boost", { run: first });
    expect(() => frame.give("step", "boost", { run: second })).toThrow(
      'The slot "boost" has work already.',
    );
    away();
    frame.give("step", "boost", { run: second });
    // The first owner is told to go twice, by its own end and by the guard.
    away();
    frame.step(STEP, 1, 0);
    expect([first, second].map(({ mock }) => mock.calls.length)).toEqual([0, 1]);
  });

  it("have a guard as every other part", () => {
    const { frame, take } = game();
    const guard = createParts(vi.fn()).part("balloons", { off: vi.fn() });
    const instead = vi.fn();
    const run = () => {
      throw new Error("a hole");
    };
    frame.give("picture", "throws", { guard, run, instead });
    frame.draw();
    expect(instead).toHaveBeenCalledOnce();
    expect(take()).toContain("world");
  });

  it("have a section of the profile only while they have work", () => {
    const { frame, sections } = game();
    frame.draw();
    const before = sections.splice(0);
    const away = frame.give("picture", "throws", { run: vi.fn() });
    frame.draw();
    expect(sections.splice(0)).toEqual(["+throws", "-throws", ...before]);
    away();
    frame.draw();
    expect(sections).toEqual(before);
  });
});

describe("REQ-045 the load of the computer", () => {
  it("adds up the work of each call, the pictures and the refused calls", () => {
    const { frame, now, processor } = game();
    processor.step = 2;
    const next = frame.loop(0);
    expect(frame.load).toEqual({ busy: 0, drawn: 0, refused: 0, intervals: [] });
    next(20);
    expect(frame.load).toMatchObject({ busy: 2, drawn: 1, refused: 0 });
    now.full = true;
    next(60);
    // Two more steps of 2 ms, and no picture.
    expect(frame.load).toMatchObject({ busy: 6, drawn: 1, refused: 1 });
  });

  it("counts the picture as work", () => {
    const { frame, does, processor } = game();
    does.world = () => (processor.time += 5);
    frame.loop(0)(1);
    expect(frame.load.busy).toBe(5);
  });

  it("keeps the last 120 times between two calls, without the way into the loop", () => {
    const { frame } = game();
    const next = frame.loop(0);
    next(1000);
    expect(frame.load.intervals).toEqual([]);
    next(1016);
    next(1050);
    expect(frame.load.intervals).toEqual([16, 34]);
    for (let call = 1; call <= 119; call++) next(1050 + call * 10);
    // The oldest one makes room.
    expect(frame.load.intervals).toHaveLength(120);
    expect(frame.load.intervals.filter((time) => time !== 10)).toEqual([34]);
    // A rest is no slow picture.
    frame.loop(9000)(9016);
    expect(frame.load.intervals).not.toContain(9016 - 1050 - 1190);
    expect(frame.load.intervals).toHaveLength(120);
  });
});

describe("REQ-104 one pass of the list for each step", () => {
  /** Writes down what each part gets. */
  function passes(steps: number, seconds = steps * STEP) {
    const seen: Record<string, Pick<Moment, "steps" | "seconds" | "rest" | "ticks">[]> = {};
    const order: string[] = [];
    const work = (name: string): Work => ({
      run({ steps, seconds, rest, ticks }) {
        (seen[name] ??= []).push({ steps, seconds, rest, ticks });
        order.push(name);
      },
    });
    const frame = createFrame({
      ...quiet,
      step: works(STEP_PARTS, work),
      picture: works(PICTURE_ORDER, work),
    });
    frame.step(STEP, 1, 0);
    for (const name of Object.keys(seen)) seen[name] = [];
    order.length = 0;
    frame.step(seconds, steps, 0.004);
    return { frame, seen, order };
  }

  it("the parts take turns after each step, and what is asked once has its place at the edges", () => {
    const { order } = passes(3);
    const each = [
      "posts",
      "input",
      "nearDoor",
      "picnic",
      "solids",
      "car",
      "vehicles",
      "walker",
      "repair",
    ];
    const last = ["focus", "crows", "people"];
    expect(order).toEqual([
      ...["clock", "sight", "posts", "door", ...each.slice(1), ...last],
      ...[...each, ...last],
      ...[...each.slice(0, 8), "arrestView", "sounds", "police", "repair", "line", "figure"],
      ...["arrest", "cats", "streets", "focus", "sun", "crows", "people", "mix"],
    ]);
  });

  it("a part of a step gets one step and its share of the time; the others get the whole", () => {
    const { frame, seen } = passes(3, 0.06);
    const whole = { steps: 3, seconds: 0.06, rest: 0.004, ticks: 4 };
    expect(seen.car).toEqual(
      [2, 3, 4].map((ticks) => ({ steps: 1, seconds: 0.06 / 3, rest: 0.004, ticks })),
    );
    expect([seen.clock, seen.streets, seen.line]).toEqual([[whole], [whole], [whole]]);
    // The picture that follows reads the whole, too.
    expect(frame.now).toMatchObject(whole);
  });

  it.each([0, 1])("%i steps are one pass, in which every part gets the same", (steps) => {
    const { order, seen } = passes(steps, 0.0123);
    const all = { steps, seconds: 0.0123, rest: 0.004, ticks: 1 + steps };
    expect(new Set(order).size).toBe(order.length);
    for (const name of order) expect(seen[name]).toEqual([all]);
  });

  it("two steps in one picture lead to the same as one step in each of two pictures", () => {
    /** A car and a walker who follow each other: each looks where the other one is now. */
    const play = (pictures: readonly number[]) => {
      const at = { car: 0, walker: 10 };
      const work = (name: string): Work => ({
        run({ steps }) {
          for (let i = 0; i < steps; i++) {
            if (name === "car") at.car += (at.walker - at.car) / 4;
            if (name === "walker") at.walker += 1 + at.car / 8;
          }
        },
      });
      const frame = createFrame({
        ...quiet,
        step: works(STEP_PARTS, work),
        picture: works(PICTURE_ORDER, work),
      });
      for (const steps of pictures) frame.step(steps * STEP, steps, 0);
      return at;
    };
    expect(play([2, 2, 3])).toEqual(play([1, 1, 1, 1, 1, 1, 1]));
  });

  it("asks for the view again before each step: who is thrown out of the car walks in the next", () => {
    const { frame, now, does, moments, take } = game();
    now.view = "car";
    does.car = () => (now.view = "walk");
    frame.step(2 * STEP, 2, 0);
    const ran = take();
    expect(ran.filter((name) => name === "car" || name === "walker")).toEqual([
      ...["car", "car", "walker"],
    ]);
    expect(ran).not.toContain("chase");
    expect(moments.line?.view).toBe("walk");
  });

  it("closes the last section of each pass", () => {
    const { frame, sections } = game();
    frame.step(2 * STEP, 2, 0);
    for (const name of ["walker", "crows", "npc"]) {
      expect(sections.filter((one) => one.endsWith(name))).toEqual([
        ...[`+${name}`, `-${name}`, `+${name}`, `-${name}`],
      ]);
    }
  });
});

describe("REQ-104 for whom a part runs", () => {
  /** The answer of a player who does without all of these. */
  const none = (slots: readonly { readonly name: string }[]) =>
    Object.fromEntries(slots.map(({ name }) => [name, "not here"]));

  it("a player who joined later runs works of their own, and those of the game that they name", () => {
    const { frame, players, blue, take } = two();
    const second = players[1] as Player;
    const [seen, world] = [vi.fn(), vi.fn()];
    // The moment is one object whose values change.
    const car = (now: PlayerMoment, whom: Player) => void seen({ ...now }, whom);
    // The race of the steps is another slot than that of the picture.
    const race = vi.fn();
    frame.own(second, {
      step: { ...none(STEP_PARTS), car, solids: true } as OwnWorks["step"],
      picture: {
        ...none(PICTURE_ORDER),
        world,
        pose: true,
        race,
      } as unknown as OwnWorks["picture"],
    });
    blue.view = "car";
    frame.step(STEP, 1, 0);
    const stepped = take();
    expect(stepped.filter((name) => name.endsWith(" 1"))).toEqual(["solids 1"]);
    expect(stepped).toEqual(expect.arrayContaining(["car 0", "solids 0", "walker 0", "people"]));
    expect(seen.mock.calls).toEqual([[expect.objectContaining({ steps: 1, view: "car" }), second]]);
    expect(race).not.toHaveBeenCalled();
    frame.draw();
    expect(race).toHaveBeenCalledOnce();
    const drawn = take();
    expect(drawn.filter((name) => name.endsWith(" 1"))).toEqual(["pose 1"]);
    expect(drawn).toContain("world 0");
    expect(world).toHaveBeenCalledOnce();
  });

  /** Two people, each with a view of their own. Every part writes down whom it gets. */
  function two() {
    const [red, blue] = [fakePlayer(0), fakePlayer(1)];
    const now = new Map<Player, { view: Mode; indoors: boolean }>(
      [red, blue].map((player) => [player, { view: "walk", indoors: false }]),
    );
    const of = (player: Player) => now.get(player) as { view: Mode; indoors: boolean };
    const players = [red, blue];
    const views = [fakeView(red), fakeView(blue)];
    const ran: string[] = [];
    const scopes = new Map<string, string>();
    for (const { name, scope } of [...STEP_PARTS, ...PICTURE_ORDER]) scopes.set(name, scope);
    const work = (name: string) => ({
      run(moment: PlayerMoment, whom?: Player | View) {
        const player = whom && "player" in whom ? whom.player : whom;
        // The door is asked after the parts of BEGIN.
        const now = player && of(player);
        const begins = BEGIN.some((slot) => slot.name === name);
        if (now) expect(moment).toMatchObject(begins ? { view: now.view } : now);
        ran.push(player ? `${name} ${player.id}` : name);
      },
    });
    const frame = createFrame({
      ...{ ...quiet, players, views },
      ...{ view: (player) => of(player).view, indoors: (player) => of(player).indoors },
      step: works(STEP_PARTS, work),
      picture: works(PICTURE_ORDER, work),
    });
    const take = () => ran.splice(0);
    return { ...{ frame, red: of(red), blue: of(blue), players, views, scopes, take, work } };
  }

  it("a part of the city runs once in each step, whatever the number of players", () => {
    const { frame, scopes, take } = two();
    frame.step(3 * STEP, 3, 0);
    const ran = take();
    const count = (name: string) => ran.filter((one) => one === name).length;
    expect(scopes.get("posts")).toBe("city");
    expect([count("posts"), count("crows"), count("people"), count("clock")]).toEqual([3, 3, 3, 1]);
    // The people have a slot in the steps for the city, and one in the picture for each view.
    const once = STEP_PARTS.filter(({ scope }) => scope === "city").map(({ name }) => name);
    for (const name of ran) if (!/ \d$/.test(name)) expect(once).toContain(name);
  });

  it("a part of the player runs once for each player, and one of the view for each view", () => {
    const { frame, take } = two();
    frame.step(2 * STEP, 2, 0);
    const ran = take();
    const cars = ran.filter((name) => /^(car|walker) /.test(name));
    const one = ["car 0", "car 1", "walker 0", "walker 1"];
    expect(cars).toEqual([...one, ...one]);
    expect(ran.filter((name) => name.startsWith("line"))).toEqual(["line 0", "line 1"]);
    frame.draw();
    const drawn = take();
    expect(drawn.filter((name) => name.startsWith("world"))).toEqual(["world 0", "world 1"]);
    expect(drawn.filter((name) => name.startsWith("people"))).toEqual(["people 0", "people 1"]);
    expect(drawn.filter((name) => name === "effects")).toHaveLength(1);
  });

  it("each player has a view of their own: one drives, and one walks", () => {
    const { frame, red, take } = two();
    red.view = "car";
    frame.step(STEP, 1, 0);
    const ran = take();
    expect(ran.filter((name) => /^(chase|walker)/.test(name))).toEqual(["chase 0", "walker 1"]);
  });

  it("the city outside goes on until everybody is in a house", () => {
    const { frame, red, blue, take } = two();
    red.indoors = true;
    frame.step(STEP, 1, 0);
    frame.draw();
    const some = take();
    expect(some).toEqual(expect.arrayContaining(["rooms 0", "walker 1", "people", "world 1"]));
    expect(some).not.toContain("crowsRest");
    expect(some).not.toContain("walker 0");
    expect(some).not.toContain("world 0");
    expect(frame.now.first).toBe(false);
    blue.indoors = true;
    frame.step(STEP, 1, 0);
    const all = take();
    expect(all).toContain("crowsRest");
    expect(all).not.toContain("people");
  });

  it("who joins plays from the next step on", () => {
    const { frame, players, views, take } = two();
    const [blue, half] = [players.pop() as Player, views.pop() as View];
    frame.step(STEP, 1, 0);
    expect(take()).not.toContain("car 1");
    // The view is there before its player: nothing is drawn for it yet.
    views.push(half);
    frame.draw();
    expect(take()).not.toContain("world 1");
    players.push(blue);
    frame.step(STEP, 1, 0);
    expect(take()).toContain("car 1");
  });

  it("a feature gets the player or the view of its slot, also after an error", () => {
    const { frame, players, views } = two();
    const run = vi.fn<(now: PlayerMoment, player: Player) => void>();
    const instead = vi.fn<(now: PlayerMoment, view: View) => void>();
    frame.give("step", "boost", { run });
    const guard = { run: <T>(_: () => T, fallback: T) => fallback };
    frame.give("picture", "gauges", { guard, run: vi.fn(), instead });
    frame.step(STEP, 1, 0);
    frame.draw();
    expect(run.mock.calls.map(([, player]) => player)).toEqual(players);
    expect(instead.mock.calls.map(([, view]) => view)).toEqual(views);
  });
});
