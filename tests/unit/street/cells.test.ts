// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: the list that finds what is near a place without a look at everything.
import { describe, expect, it } from "vitest";
import { createCells } from "../../../src/street/cells";

const spot = (x: number, z: number) => ({ x, z });

describe("REQ-101 things in squares on the ground", () => {
  it("finds what is near, also in the next squares, and up to the metre", () => {
    const cells = createCells<string>(16);
    cells.add("here", spot(-1, -1));
    cells.add("same square", spot(-2, -2));
    cells.add("next square", spot(3, -1));
    cells.add("far", spot(100, 0));
    expect(cells.near(spot(-1, -1), 0)).toEqual(["here"]);
    expect(cells.near(spot(-1, -1), 3.9).sort()).toEqual(["here", "same square"]);
    expect(cells.near(spot(-1, -1), 4).sort()).toEqual(["here", "next square", "same square"]);
  });

  it("forgets what was taken out, and only that", () => {
    const cells = createCells<string>(16);
    cells.add("one", spot(1, 1));
    cells.add("two", spot(1, 1));
    cells.remove("one", spot(1, 1));
    // It is not there, and nothing ever was.
    cells.remove("one", spot(1, 1));
    cells.remove("one", spot(500, 500));
    expect(cells.near(spot(0, 0), 5)).toEqual(["two"]);
  });
});
