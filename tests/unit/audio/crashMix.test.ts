// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: a crash of a traffic car sounds by its strength: a knock, crunching metal, metal and glass.
import { describe, expect, it } from "vitest";
import { crashMix } from "../../../src/audio/crashMix";

describe("REQ-068 the sound of a crash by its strength", () => {
  const metal = { kind: "metal", gain: 0.4 } as const;

  it("a slow hit is a dull knock, a faster one crunches, a hard one breaks glass too", () => {
    expect(crashMix(metal, 14.9 / 3.6)).toEqual([{ kind: "ground", gain: 0.4 }]);
    expect(crashMix(metal, 15 / 3.6)).toEqual([metal]);
    expect(crashMix(metal, 49.9 / 3.6)).toEqual([metal]);
    expect(crashMix(metal, 50 / 3.6)).toEqual([metal, { kind: "glass", gain: 0.2 }]);
  });

  it("leaves the other sounds as they are, and nothing silent", () => {
    const glass = { kind: "glass", gain: 0.7 } as const;
    expect(crashMix(glass, 0)).toEqual([glass]);
    expect(crashMix({ kind: "ground", gain: 0.3 }, 30)).toEqual([{ kind: "ground", gain: 0.3 }]);
    expect(crashMix(undefined, 30)).toEqual([]);
  });
});
