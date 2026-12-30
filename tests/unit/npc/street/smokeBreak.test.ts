// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: the driver who smokes after a crash: how often, what happens when, where the things are, and
// that nothing of it is left when somebody ends the scene.
import { Matrix4, type WebGLProgramParametersWithUniforms } from "three";
import { describe, expect, it } from "vitest";
import { unlit } from "../../../../src/look/light";
import type { Driver, DriverCue } from "../../../../src/npc/drivers";
import { MOUTH, handAt } from "../../../../src/npc/look";
import {
  LONGEST_WAIT,
  PIECES,
  SMOKE_LINE,
  createSmokeBreak,
  type SmokeOptions,
} from "../../../../src/npc/street/smokeBreak";
import { graphemes } from "../fixtures";
import { ONE } from "../alone";

const DT = 1 / 60;
const NEAR = { x: 10, z: 5 };

/** One driver at a crashed car, and the scene; the voice says the line after `delay` s. */
function scene(options: Partial<SmokeOptions> = {}, delay = 0) {
  const driver = {
    ...{ id: 3, x: 10, z: 20, heading: 1.2, stage: "look", seconds: 0, raise: 0, fold: 0 },
  } as unknown as Driver;
  let here: Driver | undefined = driver;
  const said: { at: number; about: { spoken: boolean } }[] = [];
  const clicks: [number, boolean][] = [];
  let time = 0;
  const smoke = createSmokeBreak({
    seed: 5,
    always: true,
    drivers: {
      smoke: () => (here ? Object.assign(here, { stage: "smoke", seconds: 0 }) : undefined),
      driverOf: () => here,
    },
    heightAt: () => 7,
    say: (_who, about) => said.push({ at: time, about }),
    click: ({ x, z }, flame) => {
      expect([x, z]).toEqual([driver.x, driver.z]);
      clicks.push([Number(time.toFixed(1)), flame]);
    },
    ...options,
  });
  const cue = (kind: DriverCue["kind"] = "look"): DriverCue => ({
    kind,
    driver,
    rear: false,
    again: false,
    who: ONE,
  });
  /** Steps until this many seconds of the scene, if nothing holds it. */
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      time += DT;
      driver.seconds += DT;
      for (const { at, about } of said) if (time - at >= delay) about.spoken = true;
      smoke.step(DT);
    }
  };
  const matrix = new Matrix4();
  /** The middle and the size of a piece in the frame of the driver, and how solid it is. */
  const piece = (index: number) => {
    smoke.mesh.getMatrixAt(index, matrix);
    const { elements } = matrix;
    const [wide, high, long, x, y, z] = [0, 5, 10, 12, 13, 14].map((i) => elements[i] ?? NaN) as [
      ...[number, number, number],
      ...[number, number, number],
    ];
    const fade = smoke.mesh.geometry.getAttribute("instanceFade").getX(index);
    return { at: [x, y, z] as const, size: [wide, high, long] as const, fade, shown: wide > 0 };
  };
  return {
    ...{ smoke, driver, cue, run, said, clicks, piece },
    begin: () => smoke.look(cue(), NEAR),
    leave: () => (here = undefined),
    /** The names of the things that are there now. */
    shown: () =>
      (Object.keys(PIECES) as (keyof typeof PIECES)[]).filter((name) => piece(PIECES[name]).shown),
    puffs: () => [5, 6, 7, 8, 9, 10].map(piece).filter(({ shown }) => shown),
  };
}

describe("REQ-088 how often a driver smokes", () => {
  it("is in one of five crashes, and only near the player", () => {
    const { smoke, cue, driver } = scene({ always: false });
    const smokes = (count: number, player = NEAR) =>
      Array.from({ length: count }, () => {
        const begins = smoke.look(cue(), player);
        driver.stage = "back";
        smoke.step(DT);
        return begins;
      }).filter(Boolean).length;
    expect(smokes(5)).toBe(1);
    // Neither a crash far away nor another line takes one of the five.
    expect(smokes(20, { x: 10, z: 60.1 })).toBe(0);
    expect(smoke.look(cue("yell"), NEAR)).toBe(false);
    expect(smoke.look(cue("aside"), NEAR)).toBe(false);
    expect(smokes(5)).toBe(1);
    expect(smokes(50)).toBe(10);
  });

  it("is always, for a look at it, but one driver at a time and not when they do not begin", () => {
    const { smoke, cue, begin, run, leave } = scene();
    expect(smoke.look(cue(), { x: 10, z: 60 })).toBe(true);
    expect(begin()).toBe(false);
    run(1);
    leave();
    run(DT);
    // Nobody is there who could begin.
    expect(begin()).toBe(false);
    expect(smoke.mesh.visible).toBe(false);
  });
});

describe("REQ-088 the cigarette", () => {
  it("has its line, two clicks, a flame, a glowing tip and smoke at their times", () => {
    const { begin, run, said, clicks, shown, puffs, smoke } = scene();
    expect(begin()).toBe(true);
    run(1.1);
    // The mesh stands where the driver stands.
    expect(smoke.mesh.position.toArray()).toEqual([10, 7, 20]);
    expect(smoke.mesh.rotation.y).toBe(1.2);
    expect([said.length, shown()]).toEqual([0, []]);
    run(0.2);
    expect(said.map(({ at }) => Number(at.toFixed(1)))).toEqual([1.2]);
    run(1.6);
    expect(shown()).toEqual([]);
    expect(smoke.mesh.visible).toBe(false);
    run(0.2); // 3.1 s
    expect(shown()).toEqual(["paper", "filter"]);
    expect(smoke.mesh.visible).toBe(true);
    run(1); // 4.1 s
    expect([shown(), clicks]).toEqual([["paper", "filter", "lighter"], []]);
    run(0.4); // 4.5 s: the first click gives no flame
    expect([shown(), clicks]).toEqual([["paper", "filter", "lighter"], [[4.2, false]]]);
    run(0.4); // 4.9 s
    expect(shown()).toEqual(["paper", "filter", "lighter", "flame"]);
    run(0.2); // 5.1 s
    expect(shown()).toEqual(["paper", "filter", "ember", "lighter", "flame"]);
    run(0.6); // 5.7 s
    expect(shown()).toEqual(["paper", "filter", "ember", "lighter"]);
    run(0.45); // 6.15 s
    expect([shown(), puffs()]).toEqual([["paper", "filter", "ember"], []]);
    run(0.95); // 7.1 s
    expect(puffs()).toHaveLength(6);
    run(2.3); // 9.4 s
    expect(puffs()).toEqual([]);
    run(1.7); // 11.1 s
    expect(puffs()).toHaveLength(6);
    // At a car that cannot drive they go on.
    run(3.9); // 15 s
    expect(puffs()).toEqual([]);
    run(4.1); // 19.1 s
    expect(puffs()).toHaveLength(6);
    expect(said).toHaveLength(1);
    expect(clicks).toEqual([
      [4.2, false],
      [4.7, true],
    ]);
  });

  it("moves the hand to the pocket, to the mouth, to the tip and down again", () => {
    const { begin, run, driver, piece } = scene();
    begin();
    const hand = () => handAt(driver.raise, driver.fold);
    const toMouth = () => Math.hypot(...hand().map((value, i) => value - (MOUTH[i] ?? 0)));
    run(2);
    expect([driver.raise, driver.fold]).toEqual([0, 0]);
    run(0.5); // 2.5 s: at the pocket
    expect(hand()[1]).toBeLessThan(0.95);
    expect(driver.fold).toBeGreaterThan(0.2);
    run(0.5); // 3 s
    expect(toMouth()).toBeLessThan(0.12);
    run(0.5);
    expect(hand()[1]).toBeLessThan(0.95);
    run(1.4); // 4.9 s: the flame is at the tip of the cigarette, 0.1 m high
    const flame = piece(PIECES.flame);
    const tip = [0, MOUTH[1], MOUTH[2] + 0.14];
    expect(flame.size[1]).toBeCloseTo(0.1, 6);
    expect(Math.hypot(...flame.at.map((value, i) => value - (tip[i] ?? 0)))).toBeLessThan(0.05);
    const lighter = piece(PIECES.lighter);
    expect(Math.hypot(...lighter.at.map((value, i) => value - (hand()[i] ?? 0)))).toBeLessThan(
      0.09,
    );
    run(2); // 6.9 s
    expect([driver.raise, driver.fold]).toEqual([0, 0]);
    run(2.6); // 9.5 s: the second drag
    expect(toMouth()).toBeLessThan(0.12);
    run(1.2);
    expect([driver.raise, driver.fold]).toEqual([0, 0]);
    run(6.8); // 17.5 s: one more
    expect(toMouth()).toBeLessThan(0.12);
  });

  it("holds the cigarette between the lips, 0.14 m long, and its smoke grows to 0.25 m and fades", () => {
    const { begin, run, piece } = scene();
    begin();
    run(5.5);
    const [paper, filter, ember] = [PIECES.paper, PIECES.filter, PIECES.ember].map(piece) as [
      ReturnType<typeof piece>,
      ReturnType<typeof piece>,
      ReturnType<typeof piece>,
    ];
    const end = (one: typeof paper, side: number) => one.at[2] + (side * one.size[2]) / 2;
    expect(end(filter, -1)).toBeCloseTo(MOUTH[2], 6);
    expect(end(filter, 1)).toBeCloseTo(end(paper, -1), 6);
    expect(end(paper, 1)).toBeCloseTo(MOUTH[2] + 0.14, 6);
    expect(ember.at[2]).toBeCloseTo(MOUTH[2] + 0.14, 2);
    for (const one of [paper, filter, ember]) {
      expect(one.at[1]).toBeCloseTo(MOUTH[1], 6);
      expect(one.fade).toBe(1);
    }
    let [largest, before] = [0, Infinity];
    run(0.8);
    for (let i = 0; i < 110; i++) {
      run(DT);
      const first = piece(5);
      if (!first.shown) break;
      expect(first.fade).toBeLessThan(before);
      expect(first.fade).toBeGreaterThan(0);
      before = first.fade;
      largest = Math.max(largest, first.size[0]);
    }
    expect(largest).toBeGreaterThan(0.23);
    expect(largest).toBeLessThanOrEqual(0.25);
  });

  it("waits with the hand for the voice, but not for ever", () => {
    const late = scene({}, 3);
    late.begin();
    late.run(4.1);
    // The voice begins only at 4.2 s; until then they stand there.
    expect([late.driver.raise, late.driver.seconds]).toEqual([0, 2.2]);
    late.run(1.3);
    expect(late.shown()).toEqual(["paper", "filter"]);
    const never = scene({}, Infinity);
    never.begin();
    never.run(2.2 + LONGEST_WAIT - 0.1);
    expect(never.driver.seconds).toBe(2.2);
    never.run(1.1);
    expect(never.shown()).toEqual(["paper", "filter"]);
  });

  it("is gone at once when the driver runs, is gone or gets in, and the next one can begin", () => {
    const run = scene();
    run.begin();
    run.run(5);
    expect(run.smoke.mesh.visible).toBe(true);
    run.driver.stage = "out";
    run.run(DT);
    expect([run.smoke.mesh.visible, run.shown(), run.clicks.length]).toEqual([false, [], 2]);
    expect(run.begin()).toBe(true);
    run.run(5);
    expect(run.said).toHaveLength(2);
    expect(run.smoke.mesh.visible).toBe(true);
    run.leave();
    run.run(DT);
    expect(run.smoke.mesh.visible).toBe(false);
    // Without a scene a step does nothing.
    run.run(1);
    expect(run.said).toHaveLength(2);
  });

  it("stays with a driver who is pushed aside, and turns with them", () => {
    const { begin, run, driver, smoke } = scene();
    begin();
    run(5);
    Object.assign(driver, { x: 10.6, z: 19.8, heading: 1.5 });
    run(DT);
    expect(smoke.mesh.position.toArray()).toEqual([10.6, 7, 19.8]);
    expect(smoke.mesh.rotation.y).toBe(1.5);
  });

  it("says its line in one dialect, whoever smokes (CR-08)", () => {
    expect(SMOKE_LINE).toEqual({
      id: "driver.smoke",
      ...{ de: "erstmal eene rochn", pl: "erstmal eene rochn" },
    });
    expect(graphemes(SMOKE_LINE.de)).toBe(18);
  });
});

describe("REQ-088 the picture of the cigarette", () => {
  it("is one unlit mesh of 11 boxes that fade one by one, with a program of its own", () => {
    const { smoke } = scene();
    const { mesh } = smoke;
    expect([mesh.count, mesh.visible, mesh.frustumCulled]).toEqual([11, false, false]);
    expect(mesh.castShadow).toBe(false);
    const material = mesh.material;
    expect([material.type, material.transparent, material.depthWrite]).toEqual([
      ...["MeshBasicMaterial", true, false],
    ]);
    const shader = {
      vertexShader: "#include <common>\n#include <begin_vertex>",
      fragmentShader: "#include <common>\n#include <color_fragment>",
      uniforms: {},
    } as unknown as WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as never);
    expect(shader.vertexShader).toContain("attribute float instanceFade;");
    expect(shader.vertexShader).toContain("vFade = instanceFade;");
    expect(shader.fragmentShader).toContain("diffuseColor.a *= vFade;");
    expect(material.customProgramCacheKey()).toBe("NPC cigarette");
    // REQ-075: at night all of it is dark but the glow and the flame.
    expect(shader.uniforms).toEqual({ unlit });
    expect(shader.uniforms.unlit).toBe(unlit);
    expect([PIECES.ember, PIECES.flame]).toEqual([2, 4]);
    expect(shader.vertexShader).toContain(
      "vLight = gl_InstanceID == 2 || gl_InstanceID == 4 ? 1.0 : unlit;",
    );
    expect(shader.fragmentShader).toContain("diffuseColor.rgb *= vLight;");
  });

  it("lets the arm down and frees the graphics card at the end", () => {
    const { smoke, begin, run, driver } = scene();
    const freed: string[] = [];
    smoke.mesh.geometry.addEventListener("dispose", () => freed.push("geometry"));
    smoke.mesh.material.addEventListener("dispose", () => freed.push("material"));
    smoke.mesh.addEventListener("dispose", () => freed.push("mesh"));
    begin();
    run(4.5);
    expect(driver.fold).toBeGreaterThan(1);
    smoke.dispose();
    expect([driver.raise, driver.fold]).toEqual([0, 0]);
    expect(freed.sort()).toEqual(["geometry", "material", "mesh"]);
    smoke.dispose();
  });
});
