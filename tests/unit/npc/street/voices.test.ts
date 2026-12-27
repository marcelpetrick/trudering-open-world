// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: one voice at a time: who gets the floor, how long the others wait, and no repeats.
import { describe, expect, it } from "vitest";
import { createRng } from "../../../../src/rng";
import type { Damage } from "../../../../src/npc/street/incidents";
import { isPolish } from "../../../../src/npc/street/startRules";
import {
  createBag,
  createVoices,
  lineSeconds,
  type Line,
  type Lines,
  type Manner,
  type Pool,
  type Pools,
  type Wish,
} from "../../../../src/npc/street/voices";

const DT = 1 / 60;
const GERMAN = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((id) => !isPolish(id));
const POLE = Array.from({ length: 50 }, (_, id) => id).find(isPolish) as number;

/** Lines like "M0", "M1"; 13 of them if nothing else is said. Each lasts 2 s. */
const lines = (name: string, count = 13): Lines => {
  const line = (n: number): Line => ({ de: `${name}${n}`, pl: `${name}${n} pl` });
  return [line(0), ...Array.from({ length: count - 1 }, (_, n) => line(n + 1))];
};
const W: Record<Damage, Lines> = {
  ...{ hedge: lines("hedge", 4), fence: lines("fence", 3), sign: lines("sign", 2) },
  ...{ post: lines("post", 2), tree: lines("tree", 2), parked: lines("parked", 2) },
  other: lines("other", 3),
};
const POOLS: Pools = {
  ...{ M: lines("M"), D: lines("D"), R: lines("R"), C: lines("C", 12), T: lines("T") },
  ...{ S: lines("S", 1), A: lines("A", 4), W },
};

/** The voices with a clock and a list of what was heard. */
function street(seed = 1) {
  const heard: { at: number; line: string; seconds: number; polish: boolean; wish: Wish }[] = [];
  const hushed: number[] = [];
  let steps = 0;
  const voices = createVoices(seed, POOLS, {
    say: ({ de }, polish, seconds, wish) =>
      heard.push({ at: steps, line: de, seconds, polish, wish }),
    hush: () => hushed.push(steps),
  });
  const run = (seconds: number, quiet = false) => {
    for (let i = Math.round(seconds / DT); i > 0; i--) {
      steps += 1;
      voices.step(DT, quiet);
    }
  };
  const ask = (manner: Manner, pool: Pool, speaker = GERMAN[0] as number, more = {}) =>
    voices.ask({ manner, pool, speaker, at: () => ({ x: speaker, z: 0 }), ...more });
  return { voices, heard, hushed, run, ask, told: () => heard.map(({ line }) => line.charAt(0)) };
}
const steps = (seconds: number) => Math.round(seconds / DT);

describe("REQ-088 the floor", () => {
  it("has one long line at a time, with 0.5 s of silence after it", () => {
    const { ask, run, heard, hushed } = street();
    ask("dent", "T");
    ask("dent", "T");
    run(6);
    expect(heard.map(({ at }) => at)).toEqual([1, 1 + steps(2.5)]);
    expect(heard.map(({ seconds }) => seconds)).toEqual([2, 2]);
    expect(hushed).toEqual([]);
  });

  it("goes to the highest rank, and to the first of two equal ones", () => {
    const { ask, run, told, heard } = street();
    ask("yell", "R");
    run(1);
    ask("grumble", "C");
    ask("thought", "M");
    ask("dent", "T");
    ask("smoke", "S");
    ask("witness", "W", 3);
    ask("witness", "W", 4);
    run(1.6);
    expect(told()).toEqual(["R", "o"]);
    expect(heard[1]?.wish.speaker).toBe(3);
  });

  it.each([
    ["witness", 2],
    ["dent", 3],
    ["thought", 4],
    ["grumble", 2],
  ] as const)("is not given to a %s after more than %f s", (manner, wait) => {
    const late = (seconds: number) => {
      const { ask, run, told } = street();
      ask("yell", "R");
      run(DT);
      ask("yell", "R");
      // The first yell and its silence take 2.5 s, so do the second ones.
      run(5 - seconds);
      ask(manner, "M");
      run(10);
      return told();
    };
    expect(late(wait)).toEqual(["R", "R", "M"]);
    expect(late(wait + 0.05)).toEqual(["R", "R"]);
  });

  it("waits for the line of the cigarette however long it takes", () => {
    const { ask, run, told } = street();
    for (let i = 0; i < 4; i++) ask("yell", "R");
    ask("smoke", "S");
    run(20);
    expect(told()).toEqual(["R", "R", "R", "R", "S"]);
  });
});

describe("REQ-088 a driver who yells", () => {
  it.each([["witness"], ["dent"], ["smoke"], ["thought"], ["grumble"]] as const)(
    "ends the line of a %s at once",
    (manner) => {
      const { ask, run, told, heard, hushed } = street();
      ask(manner, "M");
      run(1);
      ask("yell", "R");
      run(DT);
      expect(told()).toEqual(["M", "R"]);
      expect(hushed).toEqual([steps(1) + 1]);
      expect(heard[1]?.at).toBe(steps(1) + 1);
    },
  );

  it("does not wait for the silence after a lower voice, and ends nothing then", () => {
    const { ask, run, heard, hushed } = street();
    ask("thought", "M");
    run(2.2);
    ask("yell", "R");
    run(DT);
    expect(heard).toHaveLength(2);
    expect(hushed).toEqual([]);
  });

  it("does not end another yell: they follow each other", () => {
    const { ask, run, heard, hushed } = street();
    ask("yell", "R");
    run(1);
    ask("yell", "C");
    run(4);
    expect(heard.map(({ at }) => at)).toEqual([1, 1 + steps(2.5)]);
    expect(hushed).toEqual([]);
  });

  it("is not ended by a witness", () => {
    const { ask, run, told } = street();
    ask("yell", "R");
    run(1);
    ask("witness", "W");
    run(1);
    expect(told()).toEqual(["R"]);
  });
});

describe("REQ-088 quiet: arrest, house, airplane, parachute", () => {
  it("ends the line, and nobody speaks of it afterwards", () => {
    const { ask, run, told, hushed, voices } = street();
    ask("thought", "M");
    run(1);
    ask("yell", "R");
    ask("smoke", "S");
    run(1, true);
    expect(hushed).toEqual([steps(1) + 1]);
    ask("yell", "R");
    run(DT, true);
    run(10);
    expect(told()).toEqual(["M"]);
    expect(voices.free).toBe(true);
  });

  it("ends nothing when nobody speaks", () => {
    const { ask, run, hushed } = street();
    run(1, true);
    ask("thought", "M");
    run(2.2);
    run(1, true);
    expect(hushed).toEqual([]);
  });
});

describe("REQ-088 the speaker", () => {
  it("has the floor until the silence is over, and is held while waiting", () => {
    const { ask, run, voices } = street();
    expect(voices.free).toBe(true);
    ask("yell", "R", 1);
    ask("dent", "T", 2);
    run(1);
    expect([1, 2, 3].map(voices.holds)).toEqual([true, true, false]);
    run(1.6);
    expect([1, 2].map(voices.holds)).toEqual([false, true]);
    run(2.4);
    expect(voices.free).toBe(false);
    run(0.2);
    expect([voices.free, voices.holds(2)]).toEqual([true, false]);
  });

  it("speaks German or Polish, always the same, for as long as the own words need", () => {
    const { ask, run, heard } = street();
    ask("dent", "T", POLE);
    run(3);
    ask("dent", "T", GERMAN[0]);
    run(3);
    expect(heard.map(({ polish }) => polish)).toEqual([true, false]);
  });

  it("takes 0.06 s for each visible character, from 2 s to 5 s", () => {
    expect(lineSeconds("Wolltest du mit? Ich hab auch Türen!")).toBeCloseTo(1.2 + 36 * 0.06, 9);
    expect(lineSeconds("Jo!")).toBe(2);
    expect(lineSeconds("x".repeat(80))).toBe(5);
    // A family, a flag and an u with two dots of its own are one character each.
    expect(lineSeconds("👨‍👩‍👧🇩🇪u\u0308" + "x".repeat(17))).toBeCloseTo(1.2 + 20 * 0.06, 9);
  });

  it("speaks as long as the Polish words need, not the German ones", () => {
    const T: Lines = [{ de: "Kurz", pl: "x".repeat(40) }];
    const seconds: number[] = [];
    const say = (_: Line, __: boolean, time: number) => seconds.push(time);
    const voices = createVoices(1, { ...POOLS, T }, { say, hush: () => undefined });
    const at = () => ({ x: 0, z: 0 });
    voices.ask({ manner: "dent", pool: "T", speaker: POLE, at });
    voices.step(DT, false);
    expect(seconds).toEqual([expect.closeTo(3.6, 9)]);
  });
});

describe("REQ-088 the words", () => {
  it("of a witness fit the damage at the moment they start, and the incident is spoken of", () => {
    const { ask, run, heard } = street();
    const about: { what?: Damage; spoken: boolean } = { what: "hedge", spoken: false };
    ask("yell", "R");
    run(1);
    ask("witness", "W", 1, { about });
    run(0.5);
    about.what = "tree";
    expect(about.spoken).toBe(false);
    run(1.1);
    expect(heard[1]?.line).toMatch(/^tree/u);
    expect(about.spoken).toBe(true);
  });

  it("are the general ones when the damage has no name", () => {
    const { ask, run, heard } = street();
    ask("witness", "W");
    run(DT);
    expect(heard[0]?.line).toMatch(/^other/u);
  });

  it("come from the pool that was asked for", () => {
    for (const pool of ["M", "D", "R", "C", "T", "S", "A"] as const) {
      const { ask, run, told } = street();
      ask("dent", pool);
      run(DT);
      expect(told()).toEqual([pool]);
    }
  });

  it("of the cigarette are German, whoever says them", () => {
    const { ask, run, heard } = street();
    ask("smoke", "S", POLE);
    run(3);
    ask("dent", "T", POLE);
    run(DT);
    expect(heard.map(({ polish }) => polish)).toEqual([false, true]);
  });

  it("do not go by the order of the pools in their file", () => {
    const talk = (pools: Pools) => {
      const said: string[] = [];
      const say = ({ de }: Line) => said.push(de);
      const voices = createVoices(1, pools, { say, hush: () => undefined });
      for (let i = 0; i < 5; i++) {
        voices.ask({ manner: "dent", pool: "T", speaker: 1, at: () => ({ x: 0, z: 0 }) });
        for (let step = 0; step < 160; step++) voices.step(DT, false);
      }
      return said;
    };
    const turned = Object.fromEntries(Object.entries(POOLS).reverse()) as unknown as Pools;
    expect(talk(turned)).toEqual(talk(POOLS));
    expect(talk(POOLS)).toHaveLength(5);
  });

  it("differ with the seed and are the same for the same seed", () => {
    const talk = (seed: number) => {
      const { ask, run, heard } = street(seed);
      for (let i = 0; i < 8; i++) {
        ask("dent", "T");
        run(2.6);
      }
      return heard.map(({ line }) => line);
    };
    expect(talk(1)).toEqual(talk(1));
    expect(talk(1)).not.toEqual(talk(2));
  });
});

describe("REQ-088 no repeats", () => {
  it.each([[2], [3], [4], [13], [18]])("of %i lines, all come before one comes again", (count) => {
    for (let seed = 0; seed < 20; seed++) {
      const next = createBag(count, createRng(seed));
      const drawn = Array.from({ length: Math.ceil(200 / count) * count }, next);
      expect(drawn.filter((line, i) => line === drawn[i - 1])).toEqual([]);
      for (let i = 0; i < drawn.length; i += count) {
        expect(new Set(drawn.slice(i, i + count)).size).toBe(count);
      }
      expect(Math.min(...drawn)).toBe(0);
      expect(Math.max(...drawn)).toBe(count - 1);
    }
  });

  it("of one line, it comes each time", () => {
    const next = createBag(1, createRng(1));
    expect([next(), next(), next()]).toEqual([0, 0, 0]);
  });

  it("the order is another one each time", () => {
    const next = createBag(13, createRng(5));
    const round = () => Array.from({ length: 13 }, next).join();
    expect(round()).not.toBe(round());
  });
});
