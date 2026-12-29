// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-086, REQ-093: the key B and its touch button on the live table of the keys: which horn sounds in
// which seat, once for each press, and who takes notice of it.
import { describe, expect, it, vi } from "vitest";
import { takenSpec } from "../../../src/car/taken";
import type { VehicleSpec } from "../../../src/car/spec";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { ACTIONS, ALL_VEHICLES, SEATS } from "../../../src/game/actionTable";
import { createActions } from "../../../src/game/actions";
import type { Game } from "../../../src/game/features";
import { HORN_OF, installHonk } from "../../../src/game/honk";
import type { Seat } from "../../../src/game/play";
import { createParts } from "../../../src/guard/parts";
import { say } from "../../../src/text/language";
import { gameOfOne } from "./players";

function playing(seat: Seat, more: { readonly empty?: boolean; readonly scenes?: boolean } = {}) {
  const now = {
    ...{ seat, held: false, wreck: undefined as object | undefined },
    // What the vehicle is: a taken car (REQ-098) has the seat of the red car and its own horn.
    vehicle: {} as Pick<VehicleModel, "siren"> & { spec?: Partial<VehicleSpec> },
  };
  const calls = {
    ownHorn: vi.fn<Game["audio"]["ownHorn"]>(),
    ring: vi.fn(),
    honk: vi.fn(() => 0),
  };
  const actions = createActions({ seat: () => now.seat, held: () => now.held });
  const guard = createParts(() => undefined);
  const game = gameOfOne({
    ...{ scenes: more.scenes ?? false, seat: () => now.seat, actions, guard },
    ...{ audio: { ownHorn: calls.ownHorn }, place: () => ({ x: 3, z: -4, height: 5 }) },
    people: () => (more.empty ? undefined : { honk: calls.honk }),
    play: {
      get session() {
        return { wreck: now.wreck };
      },
      get vehicle() {
        return { spec: { id: now.seat }, ring: calls.ring, ...now.vehicle };
      },
    },
  });
  installHonk(game);
  const heard = () => calls.ownHorn.mock.calls.map(([horn]) => horn);
  return { ...calls, now, actions, guard, heard };
}
const HONKING = Object.keys(HORN_OF) as (keyof typeof HORN_OF)[];

describe("REQ-086 the horn of each vehicle", () => {
  it("is there for each vehicle, the airplane and the pogo stick, and no two are the same", () => {
    expect(HORN_OF).toEqual({
      ...Object.fromEntries(ALL_VEHICLES.map((id) => [id, id])),
      ...{ fly: "airplane", pogo: "pogo" },
    });
    expect([...HONKING].sort()).toEqual([...ACTIONS.honk.seats].sort());
  });

  it.each(HONKING)("in the seat %s: one press, one start, one end; repeats do nothing", (seat) => {
    const { actions, heard } = playing(seat);
    actions.down("KeyB", false, 0);
    for (let i = 0; i < 40; i++) actions.down("KeyB", true, i);
    actions.step(41);
    expect(heard()).toEqual([HORN_OF[seat]]);
    actions.up("KeyB", 42);
    expect(heard()).toEqual([HORN_OF[seat], undefined]);
  });

  it("is that of the vehicle of now: after a change the old one ends, and B plays the new one", () => {
    const { actions, heard, now } = playing("tank");
    actions.down("KeyB", false, 0);
    now.seat = "buggy";
    actions.step(1);
    actions.up("KeyB", 2);
    expect(heard()).toEqual(["tank", undefined]);
    actions.down("KeyB", false, 3);
    expect(heard()).toEqual(["tank", undefined, "buggy"]);
  });

  it.each(SEATS.filter((seat) => !(seat in HORN_OF)))("is not there in the seat %s", (seat) => {
    const { actions, heard } = playing(seat);
    actions.down("KeyB", false, 0);
    actions.touch("honk", true);
    expect(heard()).toEqual([]);
  });

  it("is silent while the police hold the player, and in a wreck", () => {
    const { actions, heard, now } = playing("hatchback");
    now.held = true;
    actions.down("KeyB", false, 0);
    now.held = false;
    now.wreck = {};
    actions.down("KeyB", false, 1);
    expect(heard()).toEqual([]);
    expect(actions.shown("car").map(({ button }) => button)).not.toContain("honk");
    now.wreck = undefined;
    actions.down("KeyB", false, 2);
    now.wreck = {};
    actions.step(3);
    expect(heard()).toEqual(["hatchback", undefined]);
  });

  it.each(["fly", "pogo"] as const)("sounds in the seat %s beside the wreck of the car", (seat) => {
    const { actions, heard, now } = playing(seat);
    now.wreck = {};
    actions.down("KeyB", false, 0);
    expect(heard()).toEqual([HORN_OF[seat]]);
  });

  it("stays out of the reference pictures", () => {
    const { actions, heard } = playing("hatchback", { scenes: true });
    actions.down("KeyB", false, 0);
    expect(heard()).toEqual([]);
  });
});

describe("REQ-098 the key B in a car of the street", () => {
  it("sounds the horn that its type has in the traffic", () => {
    const { actions, heard, now } = playing("hatchback");
    now.vehicle = { spec: takenSpec(3) };
    actions.down("KeyB", false, 0);
    actions.up("KeyB", 1);
    expect(heard()).toEqual(["street3", undefined]);
  });

  it("switches the siren of the police car on and off, and the people hear it", () => {
    const { actions, heard, honk, now } = playing("hatchback");
    const siren = { on: false };
    now.vehicle = { spec: takenSpec("police"), siren };
    const press = () => {
      actions.down("KeyB", false, 0);
      actions.up("KeyB", 1);
      return siren.on;
    };
    expect([press(), press(), press()]).toEqual([true, false, true]);
    expect(heard().filter(Boolean)).toEqual([]);
    expect(honk).toHaveBeenCalledTimes(3);
  });

  it("leaves the airplane its own horn while the police car stands on the ground", () => {
    const { actions, heard, now } = playing("fly");
    const siren = { on: false };
    now.vehicle = { spec: takenSpec("police"), siren };
    actions.down("KeyB", false, 0);
    expect([heard(), siren.on]).toEqual([["airplane"], false]);
  });
});

describe("REQ-086 the touch button", () => {
  it("does the same as the key", () => {
    const { actions, heard } = playing("bus");
    actions.touch("honk", true);
    actions.touch("honk", true);
    actions.touch("honk", false);
    expect(heard()).toEqual(["bus", undefined]);
  });

  it.each<[Seat, "car" | "fly" | "pogo", string]>([
    ["hatchback", "car", "honk"],
    ["bicycle", "car", "bell"],
    ["fly", "fly", "honk"],
    ["pogo", "pogo", "honk"],
  ])("in the seat %s of the group %s has the words of the %s", (seat, group, words) => {
    const { actions } = playing(seat);
    const button = actions.shown(group).find((one) => one.button === "honk");
    expect(button?.text).toEqual({ name: words, label: words });
  });

  it("has other words for the bell and for the siren than for the horn", () => {
    const { honk, bell, siren } = say();
    expect([honk, bell, siren]).toEqual(["Horn", "Bell", "Siren"]);
  });

  it.each<[Seat, "car" | "fly", "police" | number, string]>([
    ["hatchback", "car", "police", "siren"],
    ["hatchback", "car", 3, "honk"],
    // The police car only stands on the ground below.
    ["fly", "fly", "police", "honk"],
  ])("REQ-098 in the seat %s of the group %s with the car %s: %s", (seat, group, type, words) => {
    const { actions, now } = playing(seat);
    now.vehicle = { spec: takenSpec(type) };
    const button = actions.shown(group).find((one) => one.button === "honk");
    expect(button?.text).toEqual({ name: words, label: words });
  });
});

describe("REQ-086, REQ-093 who takes notice of a honk", () => {
  it("the people, once for each press, from the place and the height of the player", () => {
    const { actions, honk } = playing("fly");
    actions.down("KeyB", false, 0);
    actions.down("KeyB", true, 1);
    actions.up("KeyB", 2);
    expect(honk.mock.calls).toEqual([[3, -4, 5]]);
  });

  it("the bell of the bicycle moves and its cat listens, but no other vehicle has one", () => {
    const [bicycle, bus] = [playing("bicycle"), playing("bus")];
    for (const { actions } of [bicycle, bus]) {
      actions.down("KeyB", false, 0);
      actions.up("KeyB", 1);
    }
    expect([bicycle.ring.mock.calls.length, bus.ring.mock.calls.length]).toEqual([1, 0]);
  });

  it("sounds in a town without people", () => {
    const { actions, heard, guard } = playing("tank", { empty: true });
    actions.down("KeyB", false, 0);
    expect([heard(), guard.caught]).toEqual([["tank"], []]);
  });

  it("REQ-080 an error of the people does not take the horn away", () => {
    const { actions, heard, honk, guard } = playing("tank");
    honk.mockImplementation(() => {
      throw new Error("nobody there");
    });
    for (let i = 0; i < 5; i++) {
      actions.down("KeyB", false, i);
      actions.up("KeyB", i);
    }
    expect(heard().filter(Boolean)).toHaveLength(5);
    // The part tries again twice, and then leaves it.
    expect(guard.caught).toEqual([{ part: "honk", message: "nobody there", count: 3 }]);
    expect(honk).toHaveBeenCalledTimes(3);
  });
});
