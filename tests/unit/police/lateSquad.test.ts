// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-080: the driving of the police cars loads beside the world. A chase waits for it.
import { describe, expect, it, vi } from "vitest";
import { createRng } from "../../../src/rng";
import { ASK_AGAIN, createLateSquad, loadSquad } from "../../../src/police/lateSquad";
import { steps } from "../../../src/police/rules";
import { PARKED_SLOT } from "../../../src/police/slots";
import * as squad from "../../../src/police/squad";
import { distance, open, street, view } from "./street";

const world = (seed = 3) => {
  const random = createRng(seed);
  return {
    ...{ graph: street(), grid: () => open, heightAt: () => 0, contains: () => true },
    pick: (count: number) => random.int(count),
  };
};
const AT = { x: -1.5, z: 0 };

describe("the police cars whose driving loads beside the world", () => {
  it("load at once and only once, and are those of the game, step by step", async () => {
    const [missing, load] = [vi.fn(), vi.fn(() => Promise.resolve(squad))];
    const code = await loadSquad(missing, load);
    const [late, real] = [createLateSquad(world(), code), squad.createSquad(world())];
    expect(late.ready).toBe(true);
    for (const one of [late, real]) one.warmUp(AT);
    for (let i = 0; i < steps(6); i++)
      expect(late.step("chasing", view(), 1, undefined)).toEqual(
        real.step("chasing", view(), 1, undefined),
      );
    expect([late.wanted, real.wanted]).toEqual([4, 4]);
    expect(load).toHaveBeenCalledOnce();
    expect(missing).not.toHaveBeenCalled();
  });

  it("take the file of the game when nobody gives another one", async () => {
    const code = await loadSquad(vi.fn());
    expect(code.now?.createSquad).toBe(squad.createSquad);
  });

  it("begin with the parked car, stand dead and go as those of the game do", async () => {
    const late = createLateSquad(world(), await loadSquad(vi.fn()));
    const pose = { x: -4.3, z: -60, heading: 0, speed: 0, y: 0 };
    late.begin({ pose, at: { x: -1.5, z: -60, ref: 0, at: 540 }, shift: -2.8 });
    const there = () => late.step("chasing", view())[PARKED_SLOT];
    expect(distance(there() ?? AT, pose)).toBeLessThan(1);
    late.stall(PARKED_SLOT);
    expect(there()?.dead).toBe(true);
    late.leave(PARKED_SLOT);
    expect(there()).toBeUndefined();
  });

  it("do not come without the file; each chase asks for it, and again after a while", async () => {
    const [missing, load] = [vi.fn(), vi.fn(() => Promise.resolve(squad))];
    load.mockRejectedValue(new Error("offline"));
    const code = await loadSquad(missing, load);
    expect(missing.mock.calls).toEqual([["The police cars do not load: offline"]]);
    const late = createLateSquad(world(), code);
    /** Some steps of a phase, with the time that a file needs after each. */
    const play = async (phase: "chasing" | "leaving" | "idle", count: number) => {
      for (let i = 0; i < count; i++) {
        expect(late.step(phase, view())).toEqual([]);
        await Promise.resolve();
        await Promise.resolve();
      }
    };
    expect([late.ready, late.wanted]).toEqual([false, 0]);
    // Nobody can lose a car that never came, and there is no trial chase.
    late.warmUp(AT);
    late.leave(0);
    late.stall(0);
    await play("idle", 5);
    expect(load).toHaveBeenCalledOnce();
    await play("chasing", steps(ASK_AGAIN));
    expect(load).toHaveBeenCalledTimes(2);
    await play("chasing", 1);
    expect(load).toHaveBeenCalledTimes(3);
    await play("leaving", 1);
    expect(load).toHaveBeenCalledTimes(3);
    // The next chase does not wait for the rest of the time.
    load.mockResolvedValue(squad);
    late.step("chasing", view());
    expect(load).toHaveBeenCalledTimes(4);
    await vi.waitFor(() => expect(late.ready).toBe(true));
    expect(late.step("chasing", view()).filter(Boolean)).toHaveLength(1);
    expect(missing).toHaveBeenCalledTimes(3);
  });
});
