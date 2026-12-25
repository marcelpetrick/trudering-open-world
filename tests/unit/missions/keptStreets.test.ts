// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the missions search the street network once per place and keep the result.
import { describe, expect, it } from "vitest";
import { createKeptStreets } from "../../../src/missions/keptStreets";
import type { StreetField, StreetSearches } from "../../../src/missions/streets";

const at = (x: number) => ({ x, z: 0 });

/** Each search takes three parts; `whole` and `begun` count them by the x of their target. */
function counted() {
  const whole: number[] = [];
  const begun: number[] = [];
  const field = (): StreetField => ({ from: () => undefined });
  const streets: StreetSearches = {
    toward({ x }) {
      whole.push(x);
      return field();
    },
    search({ x }) {
      begun.push(x);
      let parts = 0;
      return { run: () => (++parts === 3 ? field() : undefined) };
    },
  };
  return { streets, whole, begun };
}

describe("the kept searches", () => {
  it("search the fixed places at once and never again", () => {
    const { streets, whole } = counted();
    const kept = createKeptStreets(streets, [at(1), at(2)]);
    expect(whole).toEqual([1, 2]);
    const first = kept.toward(at(1));
    for (const x of [7, 8, 9]) kept.toward(at(x));
    expect(kept.toward(at(1))).toBe(first);
    expect(kept.prepare(at(2))(1)).toBe(true);
    expect(whole).toEqual([1, 2, 7, 8, 9]);
  });

  it("keep the last two other places", () => {
    const { streets, whole } = counted();
    const kept = createKeptStreets(streets, []);
    for (const x of [1, 2, 1, 2, 3, 2, 3, 1]) kept.toward(at(x));
    expect(whole).toEqual([1, 2, 3, 1]);
  });

  it("prepare a place in parts; after the last one it is known", () => {
    const { streets, whole, begun } = counted();
    const kept = createKeptStreets(streets, []);
    const goOn = kept.prepare(at(5));
    expect([goOn(10), goOn(10), goOn(10)]).toEqual([false, false, true]);
    const field = kept.toward(at(5));
    expect(kept.toward(at(5))).toBe(field);
    expect(whole).toEqual([]);
    expect(begun).toEqual([5]);
  });
});
