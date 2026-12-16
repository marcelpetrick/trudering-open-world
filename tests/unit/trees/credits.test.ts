// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { treeCredits } from "../../../src/trees/credits";
import { collectSources } from "../../../src/ui/sources";

describe("tree texture credits", () => {
  it("credits each ambientCG leaf scan in the atlases with a link to its page", () => {
    expect(treeCredits).toEqual(
      ["LeafSet014", "LeafSet019", "LeafSet024"].map((id) => ({
        what: `Leaf texture ${id}`,
        text: "ambientCG, Lennart Demes",
        licence: "CC0 1.0",
        url: `https://ambientcg.com/a/${id}`,
      })),
    );
  });

  it("fits the sources dialog: one entry per scan, sorted by name", () => {
    const names = collectSources({ attribution: treeCredits }).map(({ what }) => what);
    expect(names.filter((name) => name.startsWith("Leaf texture"))).toEqual([
      "Leaf texture LeafSet014",
      "Leaf texture LeafSet019",
      "Leaf texture LeafSet024",
    ]);
  });
});
