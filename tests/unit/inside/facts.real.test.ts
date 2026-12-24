// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: doors, facts and rooms of the shipped world.
import { describe, expect, it } from "vitest";
import { readDoors } from "../../../src/inside/doors";
import { readFacts } from "../../../src/inside/facts";
import { createPlan } from "../../../src/inside/plan";
import { loadHouses } from "./houses";
import { faults } from "./plans";

describe("the houses of Trudering (REQ-065)", async () => {
  const { mesh, ...rest } = await loadHouses();
  const doors = readDoors(mesh);

  it("have more than ten thousand doors", () => {
    expect(doors.length).toBeGreaterThan(10_000);
  });

  it("have rooms without a fault, and most kinds are there", () => {
    const facts = doors
      .filter((_, i) => i % 97 === 0)
      .map((door) => readFacts({ mesh, door, ...rest }));
    expect(facts.flatMap((one) => faults(createPlan(one)))).toEqual([]);
    const kinds = new Set(facts.map(({ kind }) => kind));
    for (const kind of ["home", "flats", "shed"] as const) expect(kinds).toContain(kind);
  }, 120_000);

  it("know the school at the start", () => {
    const door = doors.find(({ building }) => building === 165268);
    if (!door) throw new Error("The school has no door.");
    expect(readFacts({ mesh, door, ...rest })).toMatchObject({ kind: "school" });
  });
}, 120_000);
