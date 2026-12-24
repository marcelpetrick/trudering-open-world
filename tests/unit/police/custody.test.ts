// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061: when the arrest scene begins after a catch, and how it ends in every case.
import { describe, expect, it } from "vitest";
import type { ArrestCue, ArrestSetting } from "../../../src/police/arrest";
import { SCENE } from "../../../src/police/arrest";
import { createCustody } from "../../../src/police/custody";
import { steps } from "../../../src/police/rules";

const SETTING: ArrestSetting = {
  figure: { x: 3, z: 4, heading: 1 },
  cars: [{ x: 0, z: 9, heading: 0 }],
  free: () => true,
};
const CUE: ArrestCue = { kind: "thump", x: 3, z: 4 };

/** A scene that lasts `length` steps, or that no officer can reach. */
function setup({ length = 3, reached = true, room = true } = {}) {
  const setting = room ? SETTING : undefined;
  const world = { enabled: true, standing: true, left: 0, starts: 0 };
  const arrest = {
    get running() {
      return world.left > 0;
    },
    start(at: ArrestSetting) {
      expect(at).toBe(setting);
      world.starts += 1;
      if (reached) world.left = length;
      return reached;
    },
    step() {
      world.left -= 1;
      return [CUE];
    },
    stop() {
      world.left = 0;
    },
  };
  const custody = createCustody(arrest, () => world.enabled);
  const step = (phase: "chasing" | "caught" | "leaving" = "caught") =>
    custody.step({ phase, standing: () => world.standing, setting: () => setting });
  return { custody, world, step };
}

describe("the custody of the player (REQ-061)", () => {
  it("does nothing before a catch", () => {
    const { custody, world, step } = setup();
    expect(step("chasing")).toEqual([]);
    expect([custody.scene, custody.busy, world.starts]).toEqual([undefined, false, 0]);
  });

  it("starts the scene when everybody stands, plays it once and lets the player go beside the vehicle", () => {
    const { custody, world, step } = setup();
    world.standing = false;
    expect(step()).toEqual([]);
    expect([custody.scene, custody.busy, world.starts]).toEqual(["on", true, 0]);
    expect(custody.place).toBeUndefined();
    world.standing = true;
    expect(step()).toEqual([]);
    expect([custody.scene, world.starts, custody.place]).toEqual(["on", 1, SETTING.figure]);
    expect(step()).toEqual([CUE]);
    expect(step()).toEqual([CUE]);
    expect([custody.scene, custody.released]).toEqual(["on", undefined]);
    expect(step()).toEqual([CUE]);
    expect([custody.scene, custody.busy, custody.released]).toEqual([
      "over",
      false,
      SETTING.figure,
    ]);
    // It is released once, and there is no second scene in this catch.
    expect(step()).toEqual([]);
    expect([custody.scene, custody.released, world.starts]).toEqual(["over", undefined, 1]);
    step("leaving");
    expect(custody.scene).toBeUndefined();
    step();
    expect(world.starts).toBe(2);
  });

  it("waits at most 2 s for a car that still rolls", () => {
    const { world, step } = setup();
    world.standing = false;
    for (let i = 0; i < steps(SCENE.settle) - 1; i++) step();
    expect(world.starts).toBe(0);
    step();
    expect(world.starts).toBe(1);
  });

  it.each([
    ["no officer gets to the figure", { reached: false }, 1],
    ["there is no free place beside the vehicle", { room: false }, 0],
  ])("leaves the hold of 5 s when %s", (_why, options, starts) => {
    const { custody, world, step } = setup(options);
    step();
    step();
    expect([custody.scene, custody.busy, world.starts]).toEqual([undefined, false, starts]);
  });

  it("sets the player free where the figure stands when the chase ends first", () => {
    const { custody, world, step } = setup({ length: 100 });
    step();
    step();
    step("leaving");
    expect([custody.scene, custody.released, world.left]).toEqual([undefined, SETTING.figure, 0]);
    step("leaving");
    expect(custody.released).toBeUndefined();
  });

  it("shows no scene with the option off, and breaks a running one off", () => {
    const { custody, world, step } = setup({ length: 100 });
    world.enabled = false;
    step();
    expect([custody.scene, world.starts]).toEqual([undefined, 0]);
    world.enabled = true;
    step();
    // The option counts at the catch: this hold goes on without a scene.
    expect(world.starts).toBe(0);
    step("leaving");
    step();
    expect(custody.scene).toBe("on");
    world.enabled = false;
    step();
    expect([custody.scene, custody.released, world.left]).toEqual([undefined, SETTING.figure, 0]);
  });

  it("breaks off without a place for the player when the vehicle explodes", () => {
    const { custody, world, step } = setup({ length: 100 });
    custody.breakOff();
    step("chasing");
    step();
    step();
    custody.breakOff();
    expect([custody.scene, custody.released, world.left]).toEqual([undefined, undefined, 0]);
    step();
    expect([custody.released, world.starts]).toEqual([undefined, 1]);
  });
});
