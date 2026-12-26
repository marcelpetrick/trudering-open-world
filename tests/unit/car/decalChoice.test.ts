// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-083: the stored decal of each vehicle.
import { describe, expect, it } from "vitest";
import { createDecalChoice, DECAL_IDS, DECAL_STORAGE_KEY } from "../../../src/car/decalChoice";
import { VEHICLES } from "../../../src/car/spec";
import { blocked, memory } from "../missions/fixtures";

const all = (choice: ReturnType<typeof createDecalChoice>) =>
  VEHICLES.map(({ id }) => choice.of(id));

describe("the stored decals (REQ-083)", () => {
  it("has none and at least two more, and the ids never change", () => {
    expect(DECAL_IDS).toEqual(["none", "stripes", "hearts", "number"]);
    expect(DECAL_STORAGE_KEY).toBe("trudering-open-world.decal");
  });

  it("is none for each vehicle until the player chooses one", () => {
    const storage = memory();
    expect(all(createDecalChoice(() => storage))).toEqual(["none", "none", "none"]);
    expect([...storage.values]).toEqual([]);
  });

  it("is kept for each vehicle by itself, also after a reload", () => {
    const storage = memory();
    const choice = createDecalChoice(() => storage);
    choice.set("hatchback", "stripes");
    choice.set("tank", "hearts");
    expect(all(choice)).toEqual(["stripes", "none", "hearts"]);
    expect([...storage.values]).toEqual([
      ["trudering-open-world.decal.hatchback", "stripes"],
      ["trudering-open-world.decal.tank", "hearts"],
    ]);
    const again = createDecalChoice(() => storage);
    expect(all(again)).toEqual(["stripes", "none", "hearts"]);
    again.set("tank", "none");
    expect(all(createDecalChoice(() => storage))).toEqual(["stripes", "none", "none"]);
  });

  it.each(["", "Hearts", "💖", "null", '{"tank":"hearts"}', "constructor"])(
    "is none for the broken stored value %j, and the others keep theirs",
    (broken) => {
      const storage = memory({
        [`${DECAL_STORAGE_KEY}.tank`]: broken,
        [`${DECAL_STORAGE_KEY}.buggy`]: "number",
      });
      expect(all(createDecalChoice(() => storage))).toEqual(["none", "number", "none"]);
    },
  );

  it("takes an unknown choice as none", () => {
    const storage = memory();
    const choice = createDecalChoice(() => storage);
    choice.set("buggy", "hearts");
    choice.set("buggy", "flames");
    expect(choice.of("buggy")).toBe("none");
    expect([...storage.values]).toEqual([["trudering-open-world.decal.buggy", "none"]]);
  });

  it("works with a blocked storage until the page closes", () => {
    const choice = createDecalChoice(blocked);
    expect(all(choice)).toEqual(["none", "none", "none"]);
    choice.set("tank", "hearts");
    expect(all(choice)).toEqual(["none", "none", "hearts"]);
  });
});
