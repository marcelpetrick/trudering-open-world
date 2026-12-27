// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-020, REQ-036, REQ-041: what a crash costs, and when it counts as a new one.
import { expect, test } from "vitest";
import type { CrashContact, CrashKind } from "../../../src/car/collision";
import {
  CLEAN_WEAR,
  FULL_HEALTH,
  conditionOf,
  driveFactor,
  impactCost,
  panelState,
  restoreWear,
  stepDamage,
} from "../../../src/car/damage";
import { REPAIR_SECONDS, stepRepair } from "../../../src/car/repair";
import { bendFromDrift, wheelPull, wheelRotation } from "../../../src/car/wheelDamage";

const pose = { x: 0, z: 0, heading: 0 };
const kinds: CrashKind[] = ["tree", "building", "car", "fence"];
const hit = (speed: number, extra?: Partial<CrashContact>): CrashContact => ({
  kind: "tree",
  point: [0, 2.05],
  normal: [0, -1],
  impactSpeed: speed / 3.6,
  ...extra,
});
const strike = (contact: CrashContact, state = FULL_HEALTH) =>
  stepDamage(state, contact, 0, contact.kind, pose);
const clear = (state: typeof FULL_HEALTH, seconds = 1) =>
  stepDamage(state, undefined, seconds).state;
const side = { point: [0.9, 0.3], normal: [-1, 0] } as const;

test("the impact curve starts at 8 km/h and caps at 100 percent", () => {
  expect([7.99, 8, 180, 200].map(impactCost)).toEqual([0, 1, 100, 100]);
});

test("a panel with zero dent and zero hinge wear is intact", () => {
  expect(panelState({ dent: 0, hinge: 0 })).toBe("intact");
  expect(panelState({ dent: 0.01, hinge: 0 })).toBe("dented");
});

test.each(kinds)("A-32 uses one impact curve for %s", (kind) => {
  expect(
    [5, 7.99, 8, 30, 50, 100, 150, 180, 200].map(
      (speed) => strike(hit(speed, { kind })).state.health,
    ),
  ).toEqual([100, 100, 99, 93, 85, 59, 24, 0, 0]);
});

test("A-38 a post only scratches below 15 km/h and then follows the A-32 curve", () => {
  const post = (speed: number) => strike(hit(speed, { kind: "post" }));
  const scratched = post(14.99);
  expect(scratched.crash).toBeUndefined();
  expect(scratched.state.health).toBe(100);
  expect(conditionOf(scratched.state)).toMatchObject({
    scratchCount: 1,
    panels: { bonnet: "intact" },
  });
  expect(post(15).crash).toMatchObject({ kind: "post", cost: 2, health: 98 });
  expect(conditionOf(post(15).state)).toMatchObject({
    scratchCount: 0,
    panels: { bonnet: "dented" },
  });
  expect([30, 50, 69.99, 70, 100].map((speed) => post(speed).state.health)).toEqual([
    93, 85, 76, 76, 59,
  ]);
  // Below 5 km/h a touch is no bump at all.
  expect(conditionOf(post(4.99).state).scratchCount).toBe(0);
});

test("A-12 and A-22 wait one clear second, even across different kinds", () => {
  const first = strike(hit(50)).state;
  expect(strike(hit(50), clear(first, 59 / 60)).crash).toBeUndefined();
  const traffic = strike(hit(50, { kind: "car" }), clear(first, 59 / 60));
  expect(traffic.state.health).toBe(85);
  expect(strike(hit(50), clear(traffic.state, 1)).state.health).toBe(70);
});

test("A-33 dents at 39, loosens at 40 or .25 m of dents, tears on the next hard hit or at 80", () => {
  const dented = strike(hit(39)).state;
  expect(conditionOf(dented).panels.bonnet).toBe("dented");
  const accumulated = strike(hit(8), clear(dented)).state;
  expect(conditionOf(accumulated).panels.bonnet).toBe("loose");
  const loose = strike(hit(40)).state;
  expect(conditionOf(loose).panels.bonnet).toBe("loose");
  expect(conditionOf(strike(hit(39), clear(loose)).state).panels.bonnet).toBe("loose");
  expect(conditionOf(strike(hit(40), clear(loose)).state).panels.bonnet).toBe("torn-off");
  expect(conditionOf(strike(hit(79.99)).state).panels.bonnet).toBe("loose");
  expect(conditionOf(strike(hit(80)).state).panels.bonnet).toBe("torn-off");
});

test("A-33 cracks at 15, shatters at 35 or on a second crack, locally", () => {
  expect(conditionOf(strike(hit(14.99, side)).state).glass.frontLeft).toBe("intact");
  const cracked = strike(hit(15, side)).state;
  expect(conditionOf(cracked).glass.frontLeft).toBe("cracked");
  expect(conditionOf(cracked).glass.frontRight).toBe("intact");
  expect(conditionOf(strike(hit(34.99, side)).state).glass.frontLeft).toBe("cracked");
  expect(conditionOf(strike(hit(35, side)).state).glass.frontLeft).toBe("shattered");
  expect(conditionOf(strike(hit(15, side), clear(cracked)).state).glass.frontLeft).toBe(
    "shattered",
  );
});

test("side impacts follow the panel seams and front wing damage reduces drive force", () => {
  const door = conditionOf(strike(hit(35, { ...side, point: [0.9, -0.15] })).state);
  expect(door.panels.frontLeft).toBe("dented");
  expect(door.panels.rearLeft).toBe("intact");
  expect(door.glass.frontLeft).toBe("shattered");
  expect(door.glass.rearLeft).toBe("intact");
  expect(door.driveFactor).toBe(1);

  const wing = conditionOf(strike(hit(80, { ...side, point: [0.9, 0.9] })).state);
  expect(wing.panels.wingLeft).toBe("torn-off");
  expect(wing.panels.mirrorLeft).toBe("torn-off");
  expect(wing.panels.frontLeft).toBe("intact");
  expect(wing.driveFactor).toBe(0.4);
});

test("a hit behind the left door seam damages the rear door and its glass", () => {
  const { state } = strike(hit(35, { ...side, point: [0.9, -1.3] }));
  expect(state.wear).toEqual({
    panels: { rearLeft: { dent: 0.21, hinge: 0 } },
    glass: { rearLeft: 1 },
    wheels: { rearLeft: 1 },
    scratches: [],
  });
});

test("a crash without a car pose charges health and leaves the component wear alone", () => {
  const damaged = strike(hit(35, side)).state;
  const rearmed = clear(damaged);
  const contact = hit(50);
  const { crash, state } = stepDamage(rearmed, contact, 0);
  expect(crash).toEqual({ ...contact, cost: 15, health: 76 });
  expect(state.contacts).toEqual(new Map([[contact.kind, 0]]));
  expect(state.wear).toBe(damaged.wear);
});

test("a bump and a wall scrape mark the contacted side without health loss", () => {
  const bump = strike(hit(5)).state;
  expect(conditionOf(bump)).toMatchObject({ scratchCount: 1, driveFactor: 1 });
  const scrape = hit(2, { ...side, kind: "building", slideSpeed: 3 });
  const first = stepDamage(FULL_HEALTH, scrape, 0.1, "building", pose).state;
  const second = stepDamage(first, scrape, 0.1, "building", pose).state;
  expect(second.health).toBe(100);
  expect(second.wear?.scratches).toEqual([
    { panel: "frontLeft", at: 0.3, length: expect.closeTo(0.6) as number },
  ]);
  expect(conditionOf(strike(hit(4.99)).state).scratchCount).toBe(0);
});

test("A-34 bends the nearby wheel at 30 on the side or 40 at a kerb, and pulls up to 3 degrees", () => {
  const wheel = { ...side, point: [0.9, 1.3] as const };
  expect(conditionOf(strike(hit(29.99, wheel)).state).wheelBends.frontLeft).toBe(0);
  expect(conditionOf(strike(hit(30, wheel)).state).wheelBends.frontLeft).toBe(1);
  expect(
    conditionOf(strike(hit(39.99, { ...wheel, kind: "kerb" })).state).wheelBends.frontLeft,
  ).toBe(0);
  const bent = strike(hit(40, { ...wheel, kind: "kerb" })).state;
  expect(conditionOf(bent).wheelBends.frontLeft).toBe(1);
  expect(wheelPull(bent)).toBeCloseTo(Math.PI / 60, 12);
  expect(wheelPull(FULL_HEALTH)).toBe(0);
  expect(bent.health).toBe(100);
  expect(stepRepair(bent, 0, 0.1, false).damage).toBe(bent);
  const repaired = stepRepair(bent, 0, 0.1, true);
  expect(repaired).toMatchObject({ restored: 0, fraction: 1, damage: { health: 100 } });
  expect(conditionOf(repaired.damage)).toEqual(conditionOf(FULL_HEALTH));
});

test("A-40 a hard kerb strike bends only its wheel, and sliding scratches that side", () => {
  const kerb = hit(80, { kind: "kerb", point: [0.78, 1.3], normal: [0, -1] });
  const strikeAndSlide = stepDamage(FULL_HEALTH, { ...kerb, slideSpeed: 3 }, 0.1, "kerb", pose);
  expect(strikeAndSlide.crash).toBeUndefined();
  expect(strikeAndSlide.state).toMatchObject({
    health: 100,
    wear: {
      panels: {},
      glass: {},
      wheels: { frontLeft: 1 },
      scratches: [{ panel: "wingLeft", at: 1.3, length: expect.closeTo(0.3) as number }],
    },
  });
  expect(strike(kerb).state.wear?.scratches).toEqual([]);
});

test("A-40 kerb contact neither starts nor extends the crash cooldown", () => {
  const kerb = hit(80, { kind: "kerb", point: [-0.78, -1.3], normal: [1, 0] });
  const afterKerb = strike(kerb).state;
  expect(strike(hit(50), afterKerb).crash).toMatchObject({ cost: 15, health: 85 });
  const hitTree = strike(hit(50)).state;
  const stillCooling = stepDamage(hitTree, kerb, 59 / 60, "kerb", pose).state;
  expect(strike(hit(50), stillCooling).crash).toBeUndefined();
  const cooled = stepDamage(stillCooling, kerb, 1 / 60, "kerb", pose).state;
  expect(strike(hit(50), cooled).crash).toMatchObject({ cost: 15, health: 70 });
});

test("A-34 bends the outer rear tyre only beyond all three drift limits", () => {
  const bend = (speed: number, angle: number, duration: number) =>
    bendFromDrift(FULL_HEALTH, speed / 3.6, (angle * Math.PI) / 180, duration);
  expect(bend(60, 26, 1.51)).toBe(FULL_HEALTH);
  expect(bend(61, 25, 1.51)).toBe(FULL_HEALTH);
  expect(bend(61, 26, 1.5)).toBe(FULL_HEALTH);
  expect(conditionOf(bend(61, 26, 1.51)).wheelBends.rearRight).toBe(1);
  expect(conditionOf(bend(61, -26, 1.51)).wheelBends.rearLeft).toBe(1);
  expect(wheelRotation(0.9, 0.2)).toEqual({ phase: expect.closeTo(0.1) as number, turns: 1 });
  expect(wheelRotation(0.4, -0.5)).toEqual({ phase: expect.closeTo(0.9) as number, turns: 1 });
  expect(wheelRotation(0.4, 0)).toEqual({ phase: 0.4, turns: 0 });
});

/** R held as long as it takes to win back this many points (REQ-030). */
const repairBy = (damage: Parameters<typeof stepRepair>[0], points: number) =>
  stepRepair(damage, 0, (points * REPAIR_SECONDS) / 100, true);

test("front drive force reaches exactly 40 percent and repair restores components in stages", () => {
  expect(driveFactor(FULL_HEALTH)).toBe(1);
  expect(driveFactor(strike(hit(35, side)).state)).toBe(1);
  expect(driveFactor(strike(hit(40)).state)).toBeCloseTo(0.592, 12);
  const front = strike(hit(80)).state;
  expect(driveFactor(front)).toBe(0.4);
  const withSide = strike(hit(35, { ...side, point: [0.9, 1.2] }), clear(front)).state;
  const before = strike(hit(5, side), clear(withSide)).state;
  const first = repairBy(before, 8).damage;
  expect(conditionOf(first)).toMatchObject({
    panels: { bonnet: "loose" },
    glass: { windshield: "cracked" },
  });
  expect(conditionOf(first).wheelBends.frontLeft).toBeGreaterThan(0);
  expect(conditionOf(first).scratchCount).toBe(1);
  const later = repairBy(first, 17).damage;
  expect(conditionOf(later)).toMatchObject({
    panels: { bonnet: "dented" },
    glass: { windshield: "intact" },
  });
  expect(conditionOf(repairBy(later, 100).damage)).toEqual(conditionOf(FULL_HEALTH));
  expect(conditionOf(repairBy(strike(hit(5)).state, 1).damage).scratchCount).toBe(0);
});

test("restores a known glass damage value and resets a missing value to zero", () => {
  const glass = Object.fromEntries([
    ["windshield", 2],
    ["rear", undefined],
  ]);
  expect(restoreWear({ ...CLEAN_WEAR, glass }, 0.25)).toEqual({
    ...CLEAN_WEAR,
    glass: { windshield: 1.5, rear: 0 },
  });
});
