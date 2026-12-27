// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: what is one incident and what is a new one: near misses, crashes and broken things.
import { describe, expect, it } from "vitest";
import {
  LOG_LENGTH,
  createIncidents,
  damageOf,
  type CrashCue,
  type Damage,
} from "../../../../src/npc/street/incidents";

const miss = (person: number, gap: number, due = 9999) => ({
  person,
  gap,
  due,
  x: person,
  z: -person,
});

describe("REQ-088 near misses", () => {
  it("of three people at once are one, and the nearest one speaks", () => {
    const log = createIncidents();
    const first = log.nearMiss(miss(1, 1.4, 2.2), 1);
    log.nearMiss(miss(2, 0.9, 2.5), 1);
    log.nearMiss(miss(3, 1.2, 2.3), 1.1);
    expect(log.all).toEqual([first]);
    expect(first).toEqual({
      ...{ id: 1, kind: "nearMiss", began: 1, last: 1.1, due: 2.5, x: 2, z: -2, who: 2 },
      ...{ again: false, spoken: false },
    });
  });

  it("are one up to 2 s after the last one", () => {
    const log = createIncidents();
    const ids = [0, 2, 4, 6.1].map((time, i) => log.nearMiss(miss(i, 1), time).id);
    expect(ids).toEqual([1, 1, 1, 2]);
  });

  it("keep the speaker once the line is due: they have asked for the floor", () => {
    const log = createIncidents();
    const first = log.nearMiss(miss(1, 1.4, 2.2), 1);
    log.nearMiss(miss(2, 1, 2.2), 2.2);
    expect(first).toMatchObject({ who: 2, x: 2 });
    log.nearMiss(miss(3, 0.2, 2.5), 2.3);
    expect(first).toMatchObject({ who: 2, x: 2, due: 2.2, last: 2.3 });
  });

  it("start with a new gap in each incident", () => {
    const log = createIncidents();
    log.nearMiss(miss(1, 0.2), 0);
    log.nearMiss(miss(2, 1.4), 10);
    expect(log.nearMiss(miss(3, 1.1), 10).who).toBe(3);
  });

  it("know somebody from an earlier incident, also when another person spoke then", () => {
    const log = createIncidents();
    log.nearMiss(miss(1, 1), 0);
    log.nearMiss(miss(2, 1.4), 0);
    expect(log.nearMiss(miss(2, 1), 10).again).toBe(true);
    expect(log.nearMiss(miss(3, 1), 20).again).toBe(false);
    // The same person twice in one pass is no old friend.
    expect(log.nearMiss(miss(3, 0.5), 21).again).toBe(false);
  });

  it("forget who has not been missed for a long time, and keep who is missed again", () => {
    const log = createIncidents();
    let time = 0;
    const next = (person: number) => log.nearMiss(miss(person, 1), (time += 10)).again;
    next(1);
    next(2);
    for (let person = 3; person <= 200; person++) next(person);
    expect(next(1)).toBe(true);
    next(201);
    expect([next(1), next(2)]).toEqual([true, false]);
  });
});

const cue = (kind: CrashCue["kind"], id = 5, again = false): CrashCue => ({
  ...{ kind, again, driver: { id, x: id, z: 1 } },
});

describe("REQ-088 crashes", () => {
  it("are one from the yell to the look at the dent, however long that takes", () => {
    const log = createIncidents();
    const crash = log.crash(cue("yell"), 3);
    log.crash(cue("aside"), 9);
    expect(log.crash(cue("look"), 20)).toBe(crash);
    log.crash(cue("aside"), 25);
    expect(log.all).toEqual([
      {
        ...{ id: 1, kind: "crash", began: 3, last: 25, due: 3, x: 5, z: 1, who: 5 },
        ...{ again: false, spoken: false },
      },
    ]);
  });

  it("begin anew with the next yell, and the driver knows the player", () => {
    const log = createIncidents();
    log.crash(cue("yell"), 0);
    log.crash(cue("look"), 5);
    expect(log.crash(cue("yell", 5, true), 30)).toMatchObject({ id: 2, again: true, began: 30 });
    expect(log.crash(cue("look", 5, true), 35)?.id).toBe(2);
  });

  it("begin with the look when the player was too far away for the yell", () => {
    const log = createIncidents();
    expect(log.crash(cue("look"), 0)?.id).toBe(1);
    expect(log.crash(cue("look", 5, true), 30)?.id).toBe(2);
  });

  it("are one for each car", () => {
    const log = createIncidents();
    log.crash(cue("yell", 5), 0);
    log.crash(cue("yell", 6), 1);
    expect([log.crash(cue("look", 5), 5)?.id, log.crash(cue("look", 6), 6)?.id]).toEqual([1, 2]);
  });

  it("do not begin with a driver who steps aside", () => {
    const log = createIncidents();
    expect(log.crash(cue("aside"), 0)).toBeUndefined();
    expect(log.all).toEqual([]);
  });
});

const harm = (what: Damage, z: number) => ({ what, x: 0, z, by: "vehicle" as const });

describe("REQ-088 broken things", () => {
  it("six pieces of three hedges in 5 s are one incident", () => {
    const log = createIncidents();
    for (let i = 0; i < 6; i++) log.harm(harm("hedge", 12 * i), i);
    expect(log.all).toEqual([
      {
        ...{ id: 1, kind: "property", began: 0, last: 5, due: 0, x: 0, z: 60 },
        ...{ again: false, spoken: false, what: "hedge", by: "vehicle" },
      },
    ]);
  });

  it.each([
    ["3 s later", 3, 0, 1],
    ["3.1 s later", 3.1, 0, 2],
    ["25 m on", 1, 25, 1],
    ["26 m on", 1, 26, 2],
  ])("%s", (_, time, z, id) => {
    const log = createIncidents();
    log.harm(harm("fence", 0), 0);
    expect(log.harm(harm("fence", z), time).id).toBe(id);
  });

  it("take the greatest damage until the witness speaks", () => {
    const log = createIncidents();
    const pass = (...parts: Damage[]) => parts.map((what) => log.harm(harm(what, 0), 0).what);
    expect(pass("hedge", "fence", "hedge", "sign", "post", "other", "tree", "parked")).toEqual([
      ...["hedge", "fence", "fence", "sign", "sign", "other", "tree", "parked"],
    ]);
    expect(log.harm(harm("tree", 0), 0).what).toBe("parked");
    const next = log.harm(harm("hedge", 0), 10);
    next.spoken = true;
    expect(log.harm(harm("tree", 1), 11)).toMatchObject({ id: 2, what: "hedge", z: 1, last: 11 });
  });

  it("happen on foot, too", () => {
    const log = createIncidents();
    const bin = { what: damageOf("bin"), x: 1, z: 2, by: "foot" as const };
    expect(log.harm(bin, 4)).toMatchObject({ kind: "property", what: "other", by: "foot" });
  });

  it("are not mixed up with near misses and crashes", () => {
    const log = createIncidents();
    log.harm(harm("hedge", 0), 0);
    log.nearMiss(miss(5, 1), 0.5);
    log.crash(cue("yell"), 1);
    expect(log.harm(harm("hedge", 0), 1).id).toBe(1);
    expect(log.nearMiss(miss(6, 2), 1).id).toBe(2);
    expect(log.crash(cue("look"), 2)?.id).toBe(3);
  });

  it("have a kind for each thing that breaks", () => {
    const kinds = ["hedge", "fence", "smallTree", "bigTree", "parkedCar", "sign"] as const;
    expect(kinds.map(damageOf)).toEqual(["hedge", "fence", "tree", "tree", "parked", "sign"]);
    const posts = ["streetName", "lamp", "signal", "bollard"] as const;
    expect(posts.map(damageOf)).toEqual(["sign", "post", "post", "post"]);
    expect((["wall", "bench", "goal"] as const).map(damageOf)).toEqual(Array(3).fill("other"));
  });
});

describe("REQ-088 the log", () => {
  it("keeps the latest 32 incidents with their numbers", () => {
    const log = createIncidents();
    for (let i = 0; i < LOG_LENGTH + 2; i++) log.crash(cue("look", i), i);
    expect(LOG_LENGTH).toBe(32);
    expect(log.all.map(({ id }) => id)).toEqual(Array.from({ length: 32 }, (_, i) => i + 3));
  });
});
