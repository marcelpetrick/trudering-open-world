// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: the doors of the bus open for the driver, and the air brake hisses at a full stop.
import { describe, expect, it, vi } from "vitest";
import type { RideSound } from "../../../src/audio/rideSound";
import { createBusModel, type BusModel } from "../../../src/car/bus";
import { buildBusRide, busRide } from "../../../src/car/busRide";
import { allSteps } from "../../../src/car/vehicleModel";

const DT = 1 / 60;
const flat = () => 0;

/** The bus with doors that only remember how far they are open. */
function ride() {
  const sounds: RideSound[] = [];
  let open = 0;
  const place = vi.fn();
  const seat = vi.fn();
  const model = { place, seat, doors: (share: number) => (open = share) } as unknown as BusModel;
  const bus = busRide(model, (sound) => sounds.push(sound));
  return {
    ...{ bus, sounds, place, seat },
    open: () => open,
    /** Drives at a speed (m/s) for some seconds. */
    drive: (speed: number, seconds = DT) => {
      const car = { x: 0, z: 0, heading: 0, speed, steerAngle: 0 };
      for (let step = 0; step < Math.round(seconds / DT); step++) bus.place(car, flat, DT);
    },
  };
}

describe("the front door for the driver", () => {
  it("opens when the driver gets in or out, waits, and shuts again, with a hiss each", () => {
    const { bus, sounds, drive, open, seat } = ride();
    bus.seat(false);
    drive(0, 1);
    expect([open(), sounds]).toEqual([0, []]);
    for (const seated of [true, false]) {
      sounds.length = 0;
      bus.seat(seated);
      expect(seat).toHaveBeenLastCalledWith(seated);
      drive(0, 0.4);
      expect(open()).toBeCloseTo(0.5, 9);
      expect(sounds).toEqual(["doors"]);
      drive(0, 0.6);
      expect(open()).toBe(1);
      expect(sounds).toEqual(["doors"]);
      drive(0, 2);
      expect(open()).toBe(0);
      expect(sounds).toEqual(["doors", "doors"]);
    }
  });

  it("stays shut when the player already sits in the bus that comes", () => {
    const { bus, sounds, drive, open } = ride();
    bus.seat(true);
    drive(0, 1);
    expect([open(), sounds]).toEqual([0, []]);
  });

  it("shuts quickly when the bus drives off", () => {
    const { bus, drive, open } = ride();
    bus.seat(false);
    bus.seat(true);
    drive(0, 0.8);
    expect(open()).toBe(1);
    drive(2, 0.2);
    expect(open()).toBeCloseTo(1 / 3, 9);
    drive(2, 0.2);
    expect(open()).toBe(0);
  });

  it("is as far open as the guests need it (R6), at the least", () => {
    const { bus, sounds, drive, open } = ride();
    bus.seat(true);
    bus.doors(0.3);
    drive(0);
    expect([open(), sounds]).toEqual([0.3, ["doors"]]);
    bus.doors(1);
    drive(0, 1);
    expect([open(), sounds]).toEqual([1, ["doors"]]);
    bus.doors(0.9);
    drive(0);
    expect([open(), sounds]).toEqual([0.9, ["doors", "doors"]]);
    bus.doors(0);
    drive(0);
    expect([open(), sounds]).toEqual([0, ["doors", "doors"]]);
  });
});

describe("the air brake", () => {
  it("hisses once at each full stop after a drive, and not after a small move", () => {
    const { sounds, drive } = ride();
    drive(0, 1);
    drive(1.9, 1);
    drive(0, 1);
    expect(sounds).toEqual([]);
    drive(-2.1, 1);
    drive(0.2, 1);
    expect(sounds).toEqual([]);
    drive(0, 1);
    expect(sounds).toEqual(["airBrake"]);
    drive(8, 1);
    drive(0, 1);
    expect(sounds).toEqual(["airBrake", "airBrake"]);
  });

  it("is silent when the bus is put on another place", () => {
    const { bus, sounds, drive } = ride();
    drive(8, 1);
    bus.place({ x: 9, z: 0, heading: 0, speed: 0, steerAngle: 0 }, flat, 0);
    drive(0, 1);
    expect(sounds).toEqual([]);
  });
});

it("builds the model of the bus, with the same parts", () => {
  const bus = allSteps(buildBusRide(() => undefined));
  const plain = createBusModel();
  expect(Object.keys(bus).sort()).toEqual(Object.keys(plain).sort());
  const doors = () => {
    const found: number[] = [];
    bus.root.traverse(({ name, rotation }) => {
      if (name === "door") found.push(rotation.y);
    });
    return found;
  };
  expect(doors()).toEqual([0, 0, 0, 0]);
  bus.doors(1, 0);
  bus.place({ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 }, flat, DT);
  // The leaves of the front door come first.
  expect(doors().map((turn) => Math.abs(turn) > 1.4)).toEqual([true, true, false, false]);
}, 30_000);
