// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-085: the boost in the game: Shift or the touch button, the charge in every step, the bar beside
// the dial, the word on the button, and what is left when the part goes.
import { describe, expect, it, vi } from "vitest";
import { bicycle } from "../../../src/car/bicycleSpec";
import { BOOST } from "../../../src/car/boost";
import { boost } from "../../../src/car/boostFeature";
import { bus } from "../../../src/car/busSpec";
import type { CarInput } from "../../../src/car/physics";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { createActions } from "../../../src/game/actions";
import type { Game } from "../../../src/game/features";
import type { Moment, Work } from "../../../src/game/frame";
import { seatOf, type Play } from "../../../src/game/play";
import { RESTARTS } from "../../../src/guard/parts";
import type { GaugeReading } from "../../../src/ui/gauges";
import { asVehicle, fakeVehicle, flatGame } from "../game/flatGame";

const DRIVING: Play["mode"] = { ground: "car", flying: false };
const WALKING: Play["mode"] = { ground: "walk", flying: false };
const GAS: CarInput = { throttle: 1, steer: 0, brake: false, handbrake: false };
const full = { share: 1, state: "ready" };

function setup(spec: VehicleSpec = redHatchback, scenes = false) {
  const flat = flatGame({}, { vehicle: asVehicle(fakeVehicle(spec)), mode: DRIVING });
  const { play, parts } = flat;
  const police = { hold: false };
  const seat = () => seatOf(flat.player().state, play.vehicle.spec.id);
  const actions = createActions({ seat, held: () => police.hold });
  const slots = new Map<string, Work>();
  const gauge = vi.fn<(id: string, read: () => GaugeReading | undefined) => void>();
  boost({
    ...{ scenes, play, actions, seat, held: () => police.hold, guard: parts },
    frame: {
      give(list: string, name: string, work: Work) {
        const slot = `${list} ${name}`;
        if (slots.has(slot)) throw new Error(`${slot} has work already`);
        slots.set(slot, work);
        return () => void slots.delete(slot);
      },
    },
    gauges: { add: gauge },
  } as unknown as Game);
  const shift = (down: boolean) => {
    if (down) actions.down("ShiftLeft", false, 0);
    else actions.up("ShiftLeft", 0);
  };
  /** So many steps at the wheel; the result counts those with a boost. */
  const drive = (steps: number, input = GAS) => {
    let active = 0;
    for (let i = 0; i < steps; i++) if (play.boost?.step(play.car, input).boost) active += 1;
    return active;
  };
  /** One picture with so many steps, before the car has its own. */
  const picture = (steps: number, view: Moment["view"]) => {
    const work = slots.get("step boost");
    work?.guard?.run(() => {
      work.run({ steps, view } as Moment);
    }, undefined);
  };
  const reading = () => gauge.mock.calls[0]?.[1]();
  const button = () => actions.shown("car").find((one) => one.button === "boost");
  return { play, parts, police, actions, slots, gauge, shift, drive, picture, reading, button };
}

describe("the key", () => {
  it.each([redHatchback, buggy, tank, bus])("boosts $id while Shift is down", (spec) => {
    const { shift, drive, reading } = setup(spec);
    expect([drive(10), reading()]).toEqual([0, full]);
    shift(true);
    expect([drive(150), reading()]).toEqual([150, { share: 0.5, state: "active" }]);
    shift(false);
    expect([drive(1), reading()]).toEqual([0, { share: 601 / BOOST.full, state: "ready" }]);
  });

  it("changes nothing else of the input, and nothing at all without a boost", () => {
    const { shift, play } = setup();
    const input = { ...GAS, throttle: 0.4, steer: -1 };
    expect(play.boost?.step(play.car, input)).toBe(input);
    shift(true);
    expect(play.boost?.step(play.car, input)).toEqual({ ...input, boost: true });
    expect(play.boost?.gas).toBe(false);
  });

  it("does nothing on the brakes, but the charge comes back meanwhile", () => {
    const { shift, drive, reading } = setup();
    shift(true);
    drive(100);
    expect(drive(40, { ...GAS, brake: true })).toBe(0);
    expect(reading()).toEqual({ share: 840 / BOOST.full, state: "ready" });
  });

  it("lasts 5 s, says so when it is empty, and starts again only after the key was up", () => {
    const { shift, drive, reading } = setup();
    shift(true);
    expect(drive(400)).toBe(300);
    expect(reading()).toEqual({ share: 100 / BOOST.full, state: "empty" });
    shift(false);
    expect([drive(1), reading()?.state]).toEqual([0, "ready"]);
    shift(true);
    expect(drive(1)).toBe(1);
  });

  it("gives the bicycle neither a boost nor a bar (REQ-093)", () => {
    const { shift, drive, reading, button } = setup(bicycle);
    shift(true);
    expect([drive(10), reading(), button()]).toEqual([0, undefined, undefined]);
  });

  it("ends when the police hold the player, and the bar goes with the dial (REQ-061)", () => {
    const { shift, drive, police, actions, reading, button } = setup();
    shift(true);
    drive(1);
    police.hold = true;
    expect([drive(1), reading(), button()]).toEqual([0, undefined, undefined]);
    actions.step(0);
    police.hold = false;
    // The key is still down; that is no new press.
    expect([drive(1), reading()?.state]).toEqual([0, "ready"]);
  });

  it("ends when the vehicle is a wreck; the next one keeps the charge", () => {
    const { shift, drive, play, reading, button } = setup();
    shift(true);
    drive(100);
    const { session } = play;
    play.session = { ...session, wreck: 1 };
    expect([drive(1), reading(), button()]).toEqual([0, undefined, undefined]);
    play.session = session;
    play.vehicle = asVehicle(fakeVehicle(buggy));
    expect(reading()).toEqual({ share: 801 / BOOST.full, state: "ready" });
  });
});

describe("the charge while nobody drives", () => {
  it("comes back on foot, where Shift runs", () => {
    const { shift, drive, play, picture, reading, actions } = setup();
    shift(true);
    drive(300);
    play.mode = WALKING;
    expect([reading(), play.boost?.gas]).toEqual([undefined, false]);
    picture(599, "walk");
    picture(1, "fly");
    expect(actions.pressed.has("ShiftLeft")).toBe(true);
    play.mode = DRIVING;
    expect(reading()).toEqual({ share: 0.5, state: "ready" });
  });

  it("is not counted twice at the wheel: there each step of the car does it", () => {
    const { shift, drive, picture, reading } = setup();
    shift(true);
    drive(150);
    picture(100, "car");
    expect(reading()?.share).toBe(0.5);
  });
});

describe("the touch button", () => {
  it("is full gas too, as one thumb cannot hold two buttons", () => {
    const { actions, play, drive } = setup();
    actions.touch("boost", true);
    expect(play.boost?.gas).toBe(true);
    // Also when it is empty: the vehicle goes on as with the gas pedal.
    drive(400);
    expect(play.boost?.gas).toBe(true);
    actions.touch("boost", false);
    expect(play.boost?.gas).toBe(false);
  });

  it("is a pedal only while the finger may drive", () => {
    const { actions, play, police } = setup();
    actions.touch("boost", true);
    police.hold = true;
    expect(play.boost?.gas).toBe(false);
  });

  it("says that the boost runs or is empty, as a bar above the number has no room for it", () => {
    const { actions, drive, button } = setup();
    const name = (key: string) => ({
      button: "boost",
      text: { name: `boost.${key}`, label: "boost.name" },
    });
    expect(button()).toEqual(name("name"));
    actions.touch("boost", true);
    drive(1);
    expect(button()).toEqual(name("active"));
    drive(300);
    expect(button()).toEqual(name("empty"));
    actions.touch("boost", false);
    // From 5 % on it can start again.
    drive(58);
    expect(button()).toEqual(name("empty"));
    drive(1);
    expect(button()).toEqual(name("name"));
  });
});

describe("the part (REQ-080)", () => {
  it("starts again after an error, with the charge that it had", () => {
    const { parts, shift, drive, picture, reading } = setup();
    shift(true);
    drive(150);
    parts.breakNext("boost");
    expect(drive(1)).toBe(0);
    expect(reading()?.share).toBe(0.5);
    // The old key is let go; a new press works.
    expect(drive(1)).toBe(0);
    shift(false);
    shift(true);
    expect(drive(1)).toBe(1);
    picture(1, "walk");
    expect(reading()?.share).toBe(598 / BOOST.full);
  });

  it("takes its key, its button, its bar and its slot away when it goes for good", () => {
    const { parts, play, picture, slots, button, reading, gauge } = setup();
    for (let i = 0; i <= RESTARTS; i++) {
      parts.breakNext("boost");
      picture(1, "walk");
    }
    expect([play.boost, button(), reading(), slots.size]).toEqual([
      undefined,
      undefined,
      undefined,
      0,
    ]);
    expect(gauge).toHaveBeenCalledOnce();
  });

  it("is in no reference picture", () => {
    const { play, gauge, slots } = setup(redHatchback, true);
    expect([play.boost, gauge.mock.calls.length, slots.size]).toEqual([undefined, 0, 0]);
  });
});
