// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-083: the stored decal of each vehicle.
import { describe, expect, it } from "vitest";
import { createDecalChoice, DECAL_IDS, DECAL_STORAGE_KEY } from "../../../src/car/decalChoice";
import { EARLY_VEHICLES } from "../../../src/car/vehicles";
import { blocked, memory } from "../missions/fixtures";

const all = (choice: ReturnType<typeof createDecalChoice>) =>
  EARLY_VEHICLES.map((id) => choice.of(id));
/** The choices of a player whose paint is this one. */
const painted = (storage: Parameters<typeof createDecalChoice>[0], colour: string | undefined) =>
  createDecalChoice(storage, () => colour);
/** The key of the blue red-car model. */
const BLUE_CAR = "trudering-open-world.decal.hatchback.blue";

describe("the stored decals (REQ-083)", () => {
  it("has none and at least two more, and the ids never change", () => {
    expect(DECAL_IDS).toEqual(["none", "stripes", "hearts", "number"]);
    expect(DECAL_STORAGE_KEY).toBe("trudering-open-world.decal");
  });

  it("is none for each vehicle until the player chooses one", () => {
    const storage = memory();
    expect(all(painted(() => storage, "red"))).toEqual(["none", "none", "none"]);
    expect([...storage.values]).toEqual([]);
  });

  it("is kept for each vehicle by itself, also after a reload", () => {
    const storage = memory();
    const choice = painted(() => storage, "red");
    choice.set("hatchback", "stripes");
    choice.set("tank", "hearts");
    expect(all(choice)).toEqual(["stripes", "none", "hearts"]);
    expect([...storage.values]).toEqual([
      ["trudering-open-world.decal.hatchback", "stripes"],
      ["trudering-open-world.decal.tank", "hearts"],
    ]);
    const again = painted(() => storage, "red");
    expect(all(again)).toEqual(["stripes", "none", "hearts"]);
    again.set("tank", "none");
    expect(all(painted(() => storage, "red"))).toEqual(["stripes", "none", "none"]);
  });

  it.each(["", "Hearts", "💖", "null", '{"tank":"hearts"}', "constructor"])(
    "is none for the broken stored value %j, and the others keep theirs",
    (broken) => {
      const storage = memory({
        [`${DECAL_STORAGE_KEY}.tank`]: broken,
        [`${DECAL_STORAGE_KEY}.buggy`]: "number",
      });
      expect(all(painted(() => storage, "red"))).toEqual(["none", "number", "none"]);
    },
  );

  it("takes an unknown choice as none", () => {
    const storage = memory();
    const choice = painted(() => storage, "red");
    choice.set("buggy", "hearts");
    choice.set("buggy", "flames");
    expect(choice.of("buggy")).toBe("none");
    expect([...storage.values]).toEqual([["trudering-open-world.decal.buggy", "none"]]);
  });

  it("works with a blocked storage until the page closes", () => {
    const choice = painted(blocked, "red");
    expect(all(choice)).toEqual(["none", "none", "none"]);
    choice.set("tank", "hearts");
    expect(all(choice)).toEqual(["none", "none", "hearts"]);
  });
});

describe("the finish of the blue red-car model (REQ-083, CR-11)", () => {
  /** What each vehicle shows in blue and in another colour. */
  const both = (storage: ReturnType<typeof memory>) =>
    ["blue", "yellow"].map((colour) => all(painted(() => storage, colour)));

  it("is stripes at first, only for this car and this colour", () => {
    const storage = memory();
    expect(both(storage)).toEqual([
      ["stripes", "none", "none"],
      ["none", "none", "none"],
    ]);
    expect(all(painted(() => storage, "turquoise"))).toEqual(["none", "none", "none"]);
    expect(all(painted(() => storage, undefined))).toEqual(["none", "none", "none"]);
    expect([...storage.values]).toEqual([]);
  });

  it("starts also when hearts were stored for the other colours, and they stay there", () => {
    const storage = memory({ [`${DECAL_STORAGE_KEY}.hatchback`]: "hearts" });
    expect(both(storage)).toEqual([
      ["stripes", "none", "none"],
      ["hearts", "none", "none"],
    ]);
  });

  it("follows the paint while the game runs, and a choice counts for the paint of now", () => {
    const storage = memory();
    let colour = "blue";
    const choice = createDecalChoice(
      () => storage,
      () => colour,
    );
    choice.set("hatchback", "none");
    expect(choice.of("hatchback")).toBe("none");
    expect([...storage.values]).toEqual([[BLUE_CAR, "none"]]);
    colour = "red";
    choice.set("hatchback", "stripes");
    expect(choice.of("hatchback")).toBe("stripes");
    colour = "blue";
    expect(choice.of("hatchback")).toBe("none");
    // The other vehicles have one decal for every colour.
    choice.set("tank", "hearts");
    colour = "green";
    expect(choice.of("tank")).toBe("hearts");
    expect(both(storage)).toEqual([
      ["none", "none", "hearts"],
      ["stripes", "none", "hearts"],
    ]);
  });

  it.each(["", "Stripes", "💖", "constructor"])(
    "takes the broken stored value %j as none stored",
    (broken) => {
      const storage = memory({ [BLUE_CAR]: broken });
      expect(both(storage)[0]).toEqual(["stripes", "none", "none"]);
    },
  );

  it("holds with a blocked storage", () => {
    const choice = painted(blocked, "blue");
    expect(choice.of("hatchback")).toBe("stripes");
    choice.set("hatchback", "hearts");
    expect(choice.of("hatchback")).toBe("hearts");
  });

  it("tells the menus whether blue would show stripes, whatever the paint is now", () => {
    const storage = memory();
    const choice = painted(() => storage, "red");
    expect(EARLY_VEHICLES.map((id) => choice.finish(id))).toEqual([true, false, false]);
    choice.set("hatchback", "hearts");
    expect(choice.finish("hatchback")).toBe(true);
    painted(() => storage, "blue").set("hatchback", "number");
    expect(painted(() => storage, "red").finish("hatchback")).toBe(false);
  });
});
