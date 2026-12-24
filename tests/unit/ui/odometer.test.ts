// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-064, A-63: the driven distance: the stored total and the trip of this visit.
import { describe, expect, it, vi } from "vitest";
import { ODOMETER_STORAGE_KEY, createOdometer, kilometres } from "../../../src/ui/odometer";

function memory(value?: string) {
  const values = new Map(value === undefined ? [] : [[ODOMETER_STORAGE_KEY, value]]);
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: vi.fn((key: string, text: string) => void values.set(key, text)),
  };
}

const blocked = (): never => {
  throw new Error("SecurityError: storage is blocked");
};

describe("kilometres", () => {
  it("has one decimal and never shows more than was driven", () => {
    expect([0, 99.9, 100, 1234, 1299.9, 12_345_678].map(kilometres)).toEqual([
      "0.0",
      "0.0",
      "0.1",
      "1.2",
      "1.2",
      "12345.6",
    ]);
  });
});

describe("the odometer (REQ-064)", () => {
  it("counts the total and the trip, and writes only at each new tenth of a kilometre", () => {
    const storage = memory();
    const odometer = createOdometer(() => storage);
    expect([odometer.total, odometer.trip]).toEqual([0, 0]);
    odometer.drive(60);
    expect(storage.setItem).not.toHaveBeenCalled();
    odometer.drive(39.5);
    expect(storage.setItem).not.toHaveBeenCalled();
    odometer.drive(1);
    expect(storage.setItem).toHaveBeenCalledExactlyOnceWith("trudering-open-world.odometer", "100");
    odometer.drive(50);
    expect(storage.setItem).toHaveBeenCalledOnce();
    expect(odometer.total).toBeCloseTo(150.5, 6);
    expect(odometer.trip).toBeCloseTo(150.5, 6);
  });

  it("goes on from the stored total after a reload, with a new trip", () => {
    const storage = memory("4200");
    const first = createOdometer(() => storage);
    first.drive(50);
    first.save();
    expect(storage.values.get(ODOMETER_STORAGE_KEY)).toBe("4250");
    const second = createOdometer(() => storage);
    expect([second.total, second.trip]).toEqual([4250, 0]);
  });

  it("writes nothing without a drive", () => {
    const storage = memory("4200");
    createOdometer(() => storage).save();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("keeps what a second window drove in the meantime", () => {
    const storage = memory("1000");
    const here = createOdometer(() => storage);
    const there = createOdometer(() => storage);
    here.drive(300);
    there.drive(200);
    here.save();
    expect(storage.values.get(ODOMETER_STORAGE_KEY)).toBe("1500");
    expect(here.trip).toBe(300);
  });

  it("starts at 0 with a broken value", () => {
    for (const broken of ["", "-5", "1e400", "NaN", "12.5", "٣", "🚗", "9".repeat(20), " 7"]) {
      const storage = memory(broken);
      const odometer = createOdometer(() => storage);
      expect(odometer.total, broken).toBe(0);
      odometer.drive(150);
      expect(storage.values.get(ODOMETER_STORAGE_KEY), broken).toBe("150");
    }
  });

  it("keeps its own count when the stored value breaks or goes during the visit", () => {
    const storage = memory("5000");
    const odometer = createOdometer(() => storage);
    storage.values.set(ODOMETER_STORAGE_KEY, "broken");
    odometer.drive(100);
    expect(storage.values.get(ODOMETER_STORAGE_KEY)).toBe("5100");
    storage.values.clear();
    odometer.drive(100);
    expect(storage.values.get(ODOMETER_STORAGE_KEY)).toBe("5200");
  });

  it("counts on when the storage is blocked or full", () => {
    for (const storage of [blocked, () => ({ getItem: () => null, setItem: blocked })]) {
      const odometer = createOdometer(storage);
      odometer.drive(120);
      odometer.drive(120);
      expect([odometer.total, odometer.trip]).toEqual([240, 240]);
    }
  });
});
