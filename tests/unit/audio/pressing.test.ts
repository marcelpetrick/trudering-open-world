// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-082: a car under the tank crunches as long as it gets flatter, louder than a crash at its speed.
import { describe, expect, it } from "vitest";
import { crashLevel, type CrashKind } from "../../../src/audio/crash";
import { createPressing } from "../../../src/audio/pressing";
import { newPress, pressUnder, type Press } from "../../../src/cars/press";

const DT = 1 / 60;
const car = { x: 0, z: 0, heading: 0 };

function listen() {
  const heard: { kind: CrashKind; gain: number; at: number }[] = [];
  let time = 0;
  const pressing = createPressing((kind, gain) => heard.push({ kind, gain, at: time }));
  const step = (presses: readonly (Press | undefined)[]) => {
    time += DT;
    pressing.step(
      presses.map((press) => ({ press })),
      DT,
    );
  };
  return { heard, step };
}

describe("the sound of a pressed car (REQ-082)", () => {
  it("crunches again and again while the tank rolls over it, with glass and dull knocks", () => {
    const { heard, step } = listen();
    const press = newPress(1);
    const speed = 3;
    for (let z = -8; z <= 8; z += speed * DT) {
      pressUnder(press, car, { x: 0, z, heading: 0 });
      step([press]);
    }
    expect(heard.length).toBeGreaterThanOrEqual(6);
    expect(heard.slice(0, 4).map(({ kind }) => kind)).toEqual([
      "metal",
      "glass",
      "ground",
      "metal",
    ]);
    // It lasts longer than one crash of 0.6 s and is much louder than a crash at this speed.
    const [first, last] = [heard[0], heard.at(-1)];
    expect((last?.at ?? 0) - (first?.at ?? 0)).toBeGreaterThan(1);
    for (const { gain } of heard) expect(gain).toBeGreaterThan(5 * crashLevel(speed, 0));
    // Never two in the same moment.
    const gaps = heard.slice(1).map(({ at }, i) => at - (heard[i]?.at ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0.12 - 1e-9);
  });

  it("is silent for whole cars, and for a wreck that stays as it is", () => {
    const { heard, step } = listen();
    const press = newPress(1);
    step([press, undefined]);
    expect(heard).toEqual([]);
    for (const x of [0, 1.4, -1.4]) pressUnder(press, car, { x, z: 0, heading: 0 });
    step([press]);
    expect(heard).toHaveLength(1);
    for (let i = 0; i < 60; i++) step([press]);
    expect(heard).toHaveLength(1);
  });
});
