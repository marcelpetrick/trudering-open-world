// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { noticesText } from "../../../src/ui/notices";

const licenceOf = (path: string) =>
  readFileSync(new URL(`../../../node_modules/${path}`, import.meta.url), "utf8");
const three = {
  name: "three.js",
  version: "0.1.0",
  url: "https://example.org/three",
  licence: licenceOf("three/LICENSE"),
};

describe("the licence texts beside the game (REQ-009)", () => {
  it("hold the copyright line and the full text of each library", () => {
    const text = noticesText([
      three,
      { ...three, name: "meshoptimizer", licence: licenceOf("meshoptimizer/LICENSE.md") },
    ]);
    expect(text).toMatch(/three\.js 0\.1\.0\nhttps:/);
    expect(text).toMatch(/Copyright .*three\.js authors/);
    expect(text).toMatch(/Copyright .*Arseny Kapoulkine/);
    expect(text.match(/Permission is hereby granted/g)).toHaveLength(2);
    expect(text.match(/WITHOUT WARRANTY OF ANY KIND/g)).toHaveLength(2);
  });

  it("hold the ISC text and the texts of the code that three.js copied", () => {
    const own = (name: string) =>
      readFileSync(new URL(`../../../src/ui/licences/${name}.txt`, import.meta.url), "utf8");
    const text = noticesText([
      { ...three, name: "earcut", licence: own("earcut") },
      { ...three, name: "quickhull3d", licence: own("quickhull3d") },
      { ...three, name: "gl-matrix", licence: own("gl-matrix") },
      { ...three, name: "GeometricTools", licence: own("geometrictools") },
      { ...three, name: "CubicPoly", licence: own("cubic-poly") },
      { ...three, name: "generateUUID", licence: own("uuid") },
      { ...three, name: "atmospheric-scattering", licence: own("atmospheric-scattering") },
    ]);
    expect(text).toMatch(/Copyright .*Mapbox/);
    expect(text).toMatch(/Copyright .*Mauricio Poppe/);
    expect(text).toMatch(/Copyright .*Brandon Jones, Colin MacKenzie IV/);
    expect(text).toMatch(/Copyright .*David Eberly/);
    expect(text).toMatch(/Copyright .*Simon Wallner/);
    expect(text).toMatch(/Copyright .*cfh/);
    expect(text).toMatch(/Copyright .*Jeff Ward/);
    expect(text).toContain("Boost Software License - Version 1.0");
  });

  it("name a library also without its version", () => {
    const { name, url, licence } = three;
    expect(noticesText([{ name, url, licence }])).toContain("three.js\nhttps:");
  });

  it.each(["", "Copyright 2026 somebody", "Permission is hereby granted"])(
    "stop the build when a text is not complete: %j",
    (licence) => {
      expect(() => noticesText([{ ...three, licence }])).toThrow("three.js is not complete");
    },
  );
});
