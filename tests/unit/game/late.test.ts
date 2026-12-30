// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-045, REQ-080: parts that load after the first picture, one after the other, and their meshes,
// which join the scene when their shaders are built.
import { Group, Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import { IDLE_WAIT } from "../../../src/guard/later";
import { createJoin, createLateQueue, MOST_WAIT } from "../../../src/game/late";

/** A page whose idle turns and timers the test runs by hand. */
function queue() {
  const idle: (() => void)[] = [];
  const timers: { work: () => void; ms: number }[] = [];
  const failed = vi.fn();
  const page = {
    requestIdleCallback: (work: () => void) => idle.push(work),
    setTimeout: (work: () => void, ms: number) => timers.push({ work, ms }),
  } as unknown as Window;
  const late = createLateQueue(page, failed);
  /** The page has nothing to do: what waits for that runs. */
  async function rest() {
    for (const work of idle.splice(0)) work();
    await settle();
  }
  return { late, failed, idle, timers, rest };
}
const settle = () => new Promise((done) => setTimeout(done, 0));
/** A load that the test ends by hand. */
function load() {
  let end: () => void = () => undefined;
  const work = vi.fn(() => new Promise<void>((done) => (end = done)));
  return { work, end: () => (end(), settle()) };
}

describe("REQ-045 the queue of the late parts", () => {
  it("waits for the start, and then for an idle turn", async () => {
    const { late, idle, rest } = queue();
    const work = vi.fn();
    late.add("menus", work);
    expect(idle).toHaveLength(0);
    late.start();
    expect(idle).toHaveLength(1);
    expect(work).not.toHaveBeenCalled();
    await rest();
    expect(work).toHaveBeenCalledOnce();
  });

  it("tells how much is still to come, also a mesh whose shaders are not built yet", async () => {
    const { late, rest } = queue();
    const [menus, shaders] = [load(), load()];
    late.add("menus", menus.work);
    expect(late.left).toBe(1);
    late.start();
    await rest();
    const built = late.during(shaders.work());
    const failed = late.during(Promise.reject(new Error("no card")));
    expect(late.left).toBe(3);
    await expect(failed).rejects.toThrow("no card");
    await menus.end();
    expect(late.left).toBe(1);
    await shaders.end();
    await built;
    expect(late.left).toBe(0);
  });

  it("work beside the game is still to come, but nothing waits for it (REQ-103)", async () => {
    const { late, failed, rest } = queue();
    late.start();
    const [traffic, menus] = [load(), vi.fn()];
    const done = late.beside("traffic", traffic.work);
    expect([late.left, late.toCome]).toEqual([0, 1]);
    // The shaders that it needs count as all others do.
    const shaders = load();
    const built = late.during(shaders.work());
    expect([late.left, late.toCome]).toEqual([1, 2]);
    await shaders.end();
    await built;
    late.add("menus", menus);
    await rest();
    expect(menus).toHaveBeenCalledOnce();
    expect([late.left, late.toCome]).toEqual([0, 1]);
    await traffic.end();
    await done;
    expect([late.left, late.toCome]).toEqual([0, 0]);

    const offline = new Error("offline");
    await late.beside("traffic", () => Promise.reject(offline));
    expect(failed.mock.calls).toEqual([["traffic", offline]]);
    expect(late.toCome).toBe(0);
  });

  it("loads one part per idle turn, in order, each after the one before", async () => {
    const { late, idle, rest } = queue();
    const [first, second] = [load(), load()];
    late.add("menus", first.work);
    late.add("bark", second.work);
    late.start();
    expect(idle).toHaveLength(1);
    await rest();
    expect(first.work).toHaveBeenCalledOnce();
    expect(idle).toHaveLength(0);
    await first.end();
    expect(idle).toHaveLength(1);
    expect(second.work).not.toHaveBeenCalled();
    await rest();
    expect(second.work).toHaveBeenCalledOnce();
  });

  it("takes a part that comes after the start, also when the queue was empty", async () => {
    const { late, idle, rest } = queue();
    late.start();
    expect(idle).toHaveLength(0);
    const [work, last] = [vi.fn(), vi.fn()];
    late.add("balloons", work);
    await rest();
    expect(work).toHaveBeenCalledOnce();
    late.add("animals", last);
    await rest();
    expect(last).toHaveBeenCalledOnce();
  });

  it("goes on after an error, and names the part that failed", async () => {
    const { late, failed, rest } = queue();
    const [offline, broken] = [new Error("offline"), new Error("broken")];
    const last = vi.fn();
    late.add("bark", () => Promise.reject(offline));
    late.add("balloons", () => {
      throw broken;
    });
    late.add("animals", last);
    late.start();
    await rest();
    await rest();
    await rest();
    expect(failed.mock.calls).toEqual([
      ["bark", offline],
      ["balloons", broken],
    ]);
    expect(last).toHaveBeenCalledOnce();
  });

  it("does not wait for ever for a load that hangs", async () => {
    const { late, idle, timers, rest } = queue();
    const [hangs, next] = [load(), vi.fn()];
    late.add("bark", hangs.work);
    late.add("balloons", next);
    late.start();
    await rest();
    expect(idle).toHaveLength(0);
    expect(timers.map(({ ms }) => ms)).toEqual([MOST_WAIT]);
    expect(MOST_WAIT).toBeGreaterThan(IDLE_WAIT);
    timers[0]?.work();
    await settle();
    await rest();
    expect(next).toHaveBeenCalledOnce();
    // The slow load ends at last: that starts nothing more.
    late.add("animals", vi.fn());
    late.add("bus", vi.fn());
    await hangs.end();
    expect(idle).toHaveLength(1);
  });
});

describe("REQ-045 a late mesh", () => {
  function place() {
    const built = load();
    const scene = new Scene();
    const join = createJoin(scene, built.work);
    return { built, scene, join, mesh: new Group() };
  }
  it("joins the scene when its shaders are built", async () => {
    const { built, scene, join, mesh } = place();
    join(mesh);
    expect(built.work).toHaveBeenCalledExactlyOnceWith(mesh);
    await settle();
    expect(scene.children).toEqual([]);
    await built.end();
    expect(scene.children).toEqual([mesh]);
  });

  it("joins the scene also when its shaders cannot be built", async () => {
    const scene = new Scene();
    const mesh = new Group();
    createJoin(scene, () => Promise.reject(new Error("no card")))(mesh);
    await settle();
    expect(scene.children).toEqual([mesh]);
  });

  it("goes when it is taken away, before and after it has joined", async () => {
    const { built, scene, join, mesh } = place();
    const away = join(mesh);
    away();
    await built.end();
    expect(scene.children).toEqual([]);

    const other = new Group();
    const otherAway = join(other);
    await built.end();
    expect(scene.children).toEqual([other]);
    otherAway();
    expect(scene.children).toEqual([]);
  });
});
