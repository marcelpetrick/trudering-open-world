// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: two to four police cars in one chase, each from its own place and never through another.
// crowd.test.ts has the chases with up to ten.
import { describe, expect, it } from "vitest";
import { boxContact } from "../../../src/cars/collision";
import { createRng } from "../../../src/rng";
import type { ChasePhase } from "../../../src/police/chase";
import type { PolicePose } from "../../../src/police/drive";
import { POLICE, steps } from "../../../src/police/rules";
import { bodyOf, PARKED_SLOT, type Others } from "../../../src/police/slots";
import { createSquad } from "../../../src/police/squad";
import { distance, open, street, view } from "./street";

function squad() {
  const random = createRng(3);
  return createSquad({
    graph: street(),
    grid: () => open,
    heightAt: () => 0,
    contains: () => true,
    pick: (count) => random.int(count),
  });
}
const PLAYER = { x: -1.5, z: 0, heading: 0, speed: 0 };
/** No police car in any of the ten slots. */
const NOBODY = Array.from({ length: 10 }, () => undefined);
/** The player drives away at 90 km/h, so nobody arrives; back at the start after each 400 m. */
const fleeing = (step: number) => ({ ...PLAYER, z: ((step * 25) / 60) % 400, speed: 25 });

function chase(seconds: number, phase: ChasePhase = "chasing", police = squad()) {
  const all: (readonly (PolicePose | undefined)[])[] = [];
  for (let i = 0; i < steps(seconds); i++)
    all.push(police.step(phase, view({ player: fleeing(i), boxes: [] })));
  return { all, police };
}
const first = (all: readonly (readonly (PolicePose | undefined)[])[], car: number) =>
  all.findIndex((poses) => poses[car] !== undefined);

describe("the police cars of a chase (REQ-061)", () => {
  it("come one after the other: two soon, the third and the fourth while the player gets away", () => {
    expect(POLICE.cars.map(({ after }) => after)).toEqual([0, 4, 25, 50]);
    const { all } = chase(56);
    expect(first(all, 0)).toBe(0);
    POLICE.cars.slice(1).forEach(({ after }, index) => {
      const came = first(all, index + 1) / 60;
      expect(came).toBeGreaterThanOrEqual(after);
      expect(came).toBeLessThan(after + 5);
    });
    expect(all[0]).toHaveLength(10);
    // Without a rammed police car nobody else comes.
    expect(all.every((poses) => poses.slice(4).every((pose) => pose === undefined))).toBe(true);
  });

  it("come from 80 to 150 m away, the second one from the other side", () => {
    const { all } = chase(10);
    const [one, two] = [first(all, 0), first(all, 1)];
    const [a, b] = [all[one]?.[0], all[two]?.[1]] as [PolicePose, PolicePose];
    for (const [pose, step] of [
      [a, one],
      [b, two],
    ] as const) {
      expect(distance(pose, fleeing(step))).toBeGreaterThanOrEqual(POLICE.spawnMin - 1);
      expect(distance(pose, fleeing(step))).toBeLessThanOrEqual(POLICE.spawnMax + 1);
    }
    const beside = all[two]?.[0] as PolicePose;
    const player = fleeing(two);
    expect(Math.sign(beside.z - player.z)).toBe(-Math.sign(b.z - player.z));
  });

  it("never drive through each other, also when all of them reach a player who stands", () => {
    const police = squad();
    let arrived = 0;
    for (let i = 0; i < steps(75); i++) {
      const bodies = police
        .step(
          "chasing",
          view({ player: PLAYER, boxes: [{ ...PLAYER, halfLength: 2, halfWidth: 0.9 }] }),
        )
        .filter((pose) => pose !== undefined)
        .map(bodyOf);
      bodies.forEach((one, k) =>
        bodies.slice(k + 1).forEach((two) => {
          expect(boxContact(one, two)?.depth ?? 0).toBeLessThan(0.01);
        }),
      );
      arrived = bodies.filter((body) => distance(body, PLAYER) < 25).length;
    }
    expect(arrived).toBe(4);
  });

  it("start again with the first car in the next chase, and none waits its turn while it leaves", () => {
    const { all, police } = chase(10);
    expect(all.at(-1)?.filter(Boolean)).toHaveLength(2);
    const leaving = chase(20, "leaving", police).all;
    expect(leaving.every((poses) => poses[2] === undefined && poses[3] === undefined)).toBe(true);
    expect(police.step("idle", view())).toEqual(NOBODY);
    const again = chase(5, "chasing", police).all;
    expect(first(again, 0)).toBe(0);
    expect(first(again, 1)).toBeGreaterThanOrEqual(steps(4));
  });

  it("a car waits for its officer, and drives on after that (REQ-095)", () => {
    const { police } = chase(12);
    const step = (phase: ChasePhase, waits?: number) =>
      police.step(phase, view({ player: { ...PLAYER, z: 190 } }), 0, waits)[0] as PolicePose;
    for (let i = 0; i < 240; i++) step("chasing", 0);
    const stood = step("chasing", 0);
    expect(stood.speed).toBe(0);
    for (const phase of ["chasing", "leaving"] as const) {
      for (let i = 0; i < 60; i++) expect(distance(step(phase, 0), stood)).toBeLessThan(0.01);
    }
    for (let i = 0; i < 120; i++) step("chasing");
    expect(distance(step("chasing"), stood)).toBeGreaterThan(5);
  });

  it("another car comes 3 s after one has gone, however many have (REQ-061)", () => {
    const { police } = chase(8);
    for (let lost = 0; lost < 6; lost++) {
      for (const car of [0, 1]) police.leave(car);
      const { all } = chase(6, "chasing", police);
      expect([first(all, 0), first(all, 1)]).toEqual([steps(3) - 1, steps(3) - 1]);
    }
    police.leave(0);
    // The next chase does not wait for it.
    chase(0.1, "idle", police);
    expect(first(chase(1, "chasing", police).all, 0)).toBe(0);
  });

  it("wants as many as come by time, and two more for each rammed one, at most ten", () => {
    const police = squad();
    police.step("idle", view());
    expect(police.wanted).toBe(0);
    const { all } = chase(5, "chasing", police);
    expect([all.at(-1)?.filter(Boolean).length, police.wanted]).toEqual([2, 2]);
    const wanted = [1, 2, 4, 40].map((incidents) => {
      police.step("chasing", view({ player: PLAYER }), incidents);
      return police.wanted;
    });
    expect(wanted).toEqual([4, 6, 10, 10]);
    police.step("idle", view(), 40);
    expect(police.wanted).toBe(0);
  });

  describe("with a car that cannot go on, and no room for one more wreck", () => {
    const seen = { player: PLAYER, boxes: [] };
    /** Two cars after 5 s; the first one stands dead from then on. */
    const stalled = () => {
      const { all, police } = chase(5);
      const pose = all.at(-1)?.[0] as PolicePose;
      police.stall(0);
      return { police, stands: { ...pose, speed: 0, dead: true } };
    };

    it("it stands where it was while anybody sees it, and fills its place", () => {
      const { police, stands } = stalled();
      expect(stands.speed).toBe(0);
      const poses = Array.from({ length: steps(20) }, () =>
        police.step("chasing", view({ ...seen, canSee: () => true }), 1),
      );
      for (const [one] of poses) expect(one).toEqual(stands);
      // Nobody else can come in view. Unseen it goes after 2 s, and another car takes its place.
      const later = Array.from({ length: steps(6) }, () => police.step("chasing", view(seen), 1));
      expect(later.findIndex(([one]) => !one?.dead)).toBe(steps(2) - 1);
      expect(later.at(-1)?.[0]).toMatchObject({ y: 0 });
      expect(later.at(-1)?.[0]?.dead).toBeUndefined();
    });

    it("others come for it, but never more than ten stand and drive", () => {
      const police = squad();
      const canSee = (x: number, z: number) => Math.hypot(x, z) < 60;
      const step = () => police.step("chasing", view({ player: PLAYER, canSee }), 9);
      for (let i = 0; i < steps(40); i++) step();
      const before = step();
      expect(before.filter(Boolean)).toHaveLength(10);
      const near = before.findIndex((pose) => pose && canSee(pose.x, pose.z));
      police.stall(near);
      police.stall(near);
      let most = 0;
      for (let i = 0; i < steps(10); i++) {
        const now = step();
        expect(now[near]).toMatchObject({ dead: true, speed: 0, x: before[near]?.x });
        most = Math.max(most, now.filter(Boolean).length);
      }
      expect(most).toBe(10);
    });

    it("the others drive round it as round any car", () => {
      const police = squad();
      const player = { ...PLAYER, z: 250 };
      const pose = { x: -1.5, z: 150, heading: 0, speed: 0, y: 0 };
      police.step("idle", view());
      police.begin({ pose, at: { x: -1.5, z: 150, ref: 0, at: 750 }, shift: 0 });
      police.stall(PARKED_SLOT);
      // The dead car is in view, so the others can come only from behind it.
      const seen = view({ player, boxes: [], canSee: (_, z) => z > 140 });
      let closest = Infinity;
      for (let i = 0; i < steps(30); i++) {
        const now = police.step("chasing", seen, 1);
        const dead = now[PARKED_SLOT] as PolicePose;
        expect(dead).toEqual({ ...pose, dead: true });
        for (const one of now.slice(0, PARKED_SLOT)) {
          if (!one) continue;
          expect(boxContact(bodyOf(one), bodyOf(dead))?.depth ?? 0).toBeLessThan(0.01);
          closest = Math.min(closest, distance(one, player));
        }
      }
      expect(closest).toBeLessThan(POLICE.catchRange);
    });

    it("goes when nobody looks while the police drive off, and at once without a chase", () => {
      const { police, stands } = stalled();
      const { all } = chase(3, "leaving", police);
      expect(
        first(
          all.map((poses) => [poses[0]]),
          0,
        ),
      ).toBe(0);
      expect(all.findIndex(([one]) => !one)).toBe(steps(2) - 1);
      expect(all[0]?.[0]).toEqual(stands);
      const other = stalled().police;
      expect(other.step("idle", view())).toEqual(NOBODY);
      expect(first(chase(1, "chasing", other).all, 0)).toBe(0);
    });

    it("the next chase counts from 0 while the player still looks at a dead car", () => {
      const { all, police } = chase(60);
      const pose = all.at(-1)?.[0] as PolicePose;
      police.stall(0);
      for (const slot of [1, 2, 3]) police.leave(slot);
      const canSee = (x: number, z: number) => distance({ x, z }, pose) < 1;
      const step = (phase: ChasePhase) =>
        police.step(phase, view({ player: fleeing(0), boxes: [], canSee }));
      const stands = { ...pose, speed: 0, dead: true };
      for (let i = 0; i < 60; i++) expect(step("leaving")[0]).toEqual(stands);
      const again = Array.from({ length: steps(30) }, () => step("chasing"));
      for (const poses of again) expect(poses[0]).toEqual(stands);
      const others = again.map((poses) => poses.slice(1).filter(Boolean).length);
      // As in every chase: one at once, the next ones after 4 s and 25 s.
      expect([others[0], others[steps(3.9)]]).toEqual([1, 1]);
      expect(others[steps(9)]).toBe(2);
      expect(others[steps(24.9)]).toBe(2);
      expect(others.at(-1)).toBe(3);
    });

    it.each([
      [1, 10],
      [1, 55],
      [2, 2],
      [2, 55],
      [4, 2],
      [4, 55],
    ])("%i dead ones that go after %i s bring no car too many", (count, watched) => {
      const police = squad();
      let clock = 0;
      const go = (phase: ChasePhase, seconds: number, seen: boolean, incidents = 0) =>
        Array.from({ length: steps(seconds) }, () => {
          const now = view({ player: fleeing(clock++), boxes: [], canSee: () => seen });
          const cars = police.step(phase, now, incidents).filter((pose) => pose !== undefined);
          const drive = cars.filter(({ dead }) => !dead).length;
          return { drive, lie: cars.length - drive, wanted: police.wanted };
        });
      // Rammed cars call others, so that all have come.
      const came = go("chasing", 30, false, 2).at(-1)?.drive ?? 0;
      expect(came).toBeGreaterThanOrEqual(count);
      for (let slot = 0; slot < POLICE.most; slot++)
        if (slot < count) police.stall(slot);
        else police.leave(slot);
      expect(go("leaving", 1, true).at(-1)).toMatchObject({ drive: 0, lie: count });
      const next = [...go("chasing", watched, true), ...go("chasing", 70, false)];
      expect(next.filter(({ drive, wanted }) => drive > wanted)).toEqual([]);
      expect(next.at(-1)).toEqual({ drive: 4, lie: 0, wanted: 4 });
    });

    it("the patrol car of a speed check takes the place of a dead one (REQ-094)", () => {
      const { police } = chase(1);
      const pose = { x: -4.3, z: -30, heading: 0, speed: 0, y: 0 };
      const parked = { pose, at: { x: -1.5, z: -30, ref: 0, at: 570 }, shift: -2.8 };
      police.begin(parked);
      police.stall(PARKED_SLOT);
      police.begin(parked);
      const { all } = chase(6, "chasing", police);
      expect(all.at(-1)?.[PARKED_SLOT]?.speed).toBeGreaterThan(5);
    });

    it("a car that is not there cannot stall, and a wreck takes a dead one away", () => {
      const { police } = stalled();
      police.stall(7);
      police.leave(0);
      const now = police.step("chasing", view({ ...seen, canSee: () => true }), 1);
      expect([now[0], now[7]]).toEqual([undefined, undefined]);
    });
  });

  describe("with the patrol car of a speed check (REQ-094)", () => {
    /** It stands 2.8 m to the right of the lane that leads to +z, 30 m behind the player. */
    const pose: PolicePose = { x: -4.3, z: -30, heading: 0, speed: 0, y: 0 };
    const parked = { pose, at: { x: -1.5, z: -30, ref: 0, at: 570 }, shift: -2.8 };
    const start = () => {
      const police = squad();
      police.step("idle", view());
      police.begin(parked);
      return police;
    };

    it("that car is the first one: it drives off from where it stands", () => {
      const { all } = chase(6, "chasing", start());
      const poses = all.map((some) => some[PARKED_SLOT] as PolicePose);
      expect(distance(poses[0] as PolicePose, pose)).toBeLessThan(0.01);
      // It never jumps, and after 3 s it is on its lane.
      poses.slice(1).forEach((one, i) => {
        expect(distance(one, poses[i] as PolicePose)).toBeLessThan(0.45);
      });
      expect(poses[180]?.x).toBeCloseTo(-1.5, 0);
      expect(poses.at(-1)?.speed).toBeGreaterThan(15);
      expect(first(all, 0)).toBe(-1);
      expect(first(all, 1)).toBeGreaterThanOrEqual(steps(4));
    });

    it("passes the speed camera 14 m ahead of it without a touch", () => {
      const { all } = chase(4, "chasing", start());
      const camera = { x: -4.1, z: -16, heading: 0, halfLength: 0.35, halfWidth: 0.35 };
      for (const some of all)
        expect(boxContact(bodyOf(some[PARKED_SLOT] as PolicePose), camera)).toBeUndefined();
    });

    it("the next chase begins as every other", () => {
      const { police } = chase(6, "chasing", start());
      chase(0.1, "idle", police);
      const { all } = chase(1, "chasing", police);
      expect([first(all, 0), first(all, PARKED_SLOT)]).toEqual([0, -1]);
    });
  });

  it("warms up with a trial chase and leaves the squad idle", () => {
    const police = squad();
    police.warmUp({ x: -1.5, z: 0 });
    expect(police.step("idle", view())).toEqual(NOBODY);
  });
});

describe("REQ-104 the cars of a case while another player has a case too", () => {
  const NONE: Others = { cars: [], taken: () => false, share: 5, first: 0, least: 0 };
  function beside(others: Partial<Others>, seconds: number, incidents = 0) {
    const police = squad();
    let poses: readonly (PolicePose | undefined)[] = [];
    for (let i = 0; i < steps(seconds); i++) {
      const now = view({ player: fleeing(i) });
      poses = police.step("chasing", now, incidents, undefined, { ...NONE, ...others });
    }
    return { police, slots: poses.flatMap((pose, slot) => (pose ? [slot] : [])) };
  }

  it("take the empty places from their own first one on, round the list, and no taken one", () => {
    expect(beside({}, 12).slots).toEqual([0, 1]);
    expect(beside({ first: 5 }, 12).slots).toEqual([5, 6]);
    expect(beside({ first: 8, taken: (slot) => slot === 9 }, 12).slots).toEqual([0, 8]);
    expect(beside({ taken: () => true }, 12).slots).toEqual([]);
  });

  it("are not more than the share, however many the player rams", () => {
    const { police, slots } = beside({ share: 3 }, 60, 9);
    const player = fleeing(steps(60));
    expect([police.wanted, slots]).toEqual([3, [0, 1, 2]]);
    // A dead car counts, as the city has only ten places.
    police.stall(1);
    const near = view({ player, canSee: () => true });
    const later = Array.from({ length: steps(6) }, () =>
      police.step("chasing", near, 9, undefined, { ...NONE, share: 3 }),
    );
    expect(Math.max(...later.map((poses) => poses.filter(Boolean).length))).toBe(3);
  });

  it("are at least so many for the worse one, one after the other, and within the share", () => {
    const { police, slots } = beside({ share: 7, least: 5 }, 12);
    expect([police.wanted, slots]).toEqual([5, [0, 1, 2, 3, 4]]);
    // They come one after the other, not all in one step.
    expect(beside({ share: 7, least: 5 }, 1).slots).toHaveLength(1);
    expect(beside({ share: 4, least: 9 }, 12).slots).toHaveLength(4);
    // Who rams more than that gets more.
    expect(beside({ share: 7, least: 5 }, 12, 2).police.wanted).toBe(6);
    // The rule ends with the chase: then only those count that came by time.
    const wanted = (["caught", "leaving", "idle"] as const).map((phase) => {
      const others = { ...NONE, share: 7, least: 7 };
      police.step(phase, view({ player: fleeing(steps(12)) }), 0, undefined, others);
      return police.wanted;
    });
    expect(wanted).toEqual([2, 2, 0]);
  });

  it("the first four for the worse one also come where the players see all; a fifth waits", () => {
    const police = squad();
    const run = (seconds: number, canSee: () => boolean) => {
      let poses: readonly (PolicePose | undefined)[] = [];
      for (let i = 0; i < steps(seconds); i++) {
        const others = { ...NONE, share: 7, least: 6 };
        poses = police.step("chasing", view({ player: PLAYER, canSee }), 0, undefined, others);
      }
      return poses.filter(Boolean).length;
    };
    expect(run(0.1, () => true)).toBe(1);
    expect(run(10, () => true)).toBe(4);
    expect(run(5, () => false)).toBe(6);
  });

  it("the ones beyond the share go once nobody looks, so the other player gets theirs", () => {
    const { police } = beside({ share: POLICE.most }, 30, 9);
    const player = fleeing(steps(30));
    const run = (canSee: () => boolean, waits?: number) =>
      police.step("chasing", view({ player, canSee }), 9, waits, NONE);
    const count = (poses: readonly unknown[]) => poses.filter(Boolean).length;
    const all = count(run(() => true));
    expect(all).toBeGreaterThan(5);
    // Nobody vanishes from a picture.
    expect(count(run(() => true))).toBe(all);
    // One in each step, and not the one whose officer is out.
    const last = run(() => true).findLastIndex(Boolean);
    const next = run(() => false, last);
    expect([count(next), next[last] !== undefined]).toEqual([all - 1, true]);
    for (let i = 0; i < POLICE.most; i++) run(() => false);
    expect(count(run(() => false))).toBe(5);
  });
});
