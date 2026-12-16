// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { parseView } from "../../../src/look/view";

describe("parseView", () => {
  it("reads the camera position and target from ?view=x,y,z,tx,ty,tz", () => {
    expect(parseView("?view=1,2.5,-3,4,5,-6.25")).toEqual({
      position: [1, 2.5, -3],
      target: [4, 5, -6.25],
    });
  });

  it("ignores pages without a view parameter", () => {
    expect(parseView("")).toBeUndefined();
    expect(parseView("?other=1")).toBeUndefined();
  });

  it("rejects a view with the wrong count or a value that is not a finite number", () => {
    expect(parseView("?view=1,2,3,4,5")).toBeUndefined();
    expect(parseView("?view=1,2,3,4,5,6,7")).toBeUndefined();
    expect(parseView("?view=1,2,x,4,5,6")).toBeUndefined();
    expect(parseView("?view=1,2,,4,5,6")).toBeUndefined();
    expect(parseView("?view=1,2,Infinity,4,5,6")).toBeUndefined();
  });
});
