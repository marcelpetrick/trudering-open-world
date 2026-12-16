// SPDX-License-Identifier: GPL-3.0-or-later
import type { SourceEntry } from "../ui/sources";

/** Leaf scans in the tree atlases (web/public/textures/trees/), for the sources dialog. */
export const treeCredits: readonly SourceEntry[] = ["LeafSet014", "LeafSet019", "LeafSet024"].map(
  (id) => ({
    what: `Leaf texture ${id}`,
    text: "ambientCG, Lennart Demes",
    licence: "CC0 1.0",
    url: `https://ambientcg.com/a/${id}`,
  }),
);
