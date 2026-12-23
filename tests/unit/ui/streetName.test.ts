// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { showStreetName, streetFocus } from "../../../src/ui/streetName";

const walker = { x: 1, z: 2 };
const car = { x: 30, z: -40 };

describe("HUD street name", () => {
  it("follows the walker on foot and the car while driving", () => {
    expect(streetFocus("walk", walker, car, undefined)).toBe(walker);
    expect(streetFocus("car", walker, car, undefined)).toBe(car);
  });

  it("follows the airplane in the air, wherever the player took off (REQ-057)", () => {
    const plane = { x: -7, z: 9 };
    expect(streetFocus("walk", walker, car, plane)).toBe(plane);
    expect(streetFocus("car", walker, car, plane)).toBe(plane);
  });

  it("shows the name, and nothing when no named road is near", () => {
    const label = { textContent: "old" as string | null };
    showStreetName(label, "Reiherweg");
    expect(label.textContent).toBe("Reiherweg");
    showStreetName(label, null);
    expect(label.textContent).toBe("");
  });

  it("does not write the label again for the same name", () => {
    const writes: (string | null)[] = [];
    const label = {
      get textContent() {
        return "Reiherweg";
      },
      set textContent(value: string | null) {
        writes.push(value);
      },
    };
    showStreetName(label, "Reiherweg");
    expect(writes).toEqual([]);
    showStreetName(label, "Turnerstraße");
    expect(writes).toEqual(["Turnerstraße"]);
  });
});
