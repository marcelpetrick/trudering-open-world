// SPDX-License-Identifier: GPL-3.0-or-later
// Owner 2026-12-15: the HUD shows the car's health as a bar.
import { expect, test } from "vitest";
import { damageRates } from "../../../src/fx/explosion";
import { createHealthBar, healthColour } from "../../../src/ui/healthBar";

// Vitest runs in Node, so these tests record the DOM calls.
class TestElement {
  readonly children: TestElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, string> = {};
  readonly ownerDocument = { createElement: (tag: string) => new TestElement(tag) };
  textContent = "";
  className = "";
  writes = 0;

  constructor(readonly tag: string) {}

  append(...children: TestElement[]) {
    this.children.push(...children);
  }

  setAttribute(name: string, value: string) {
    this.writes += 1;
    this.attributes.set(name, value);
  }
}

test("the colour is green, amber when the car smokes and red when it burns (REQ-036)", () => {
  for (let health = 0; health <= 100; health++) {
    const { smoke, fire } = damageRates(health, false);
    const colour = fire > 0 ? "#e53935" : smoke > 0 ? "#f0a830" : "#4caf50";
    expect(healthColour(health), `${health} %`).toBe(colour);
  }
});

test("builds a labelled meter that shows the health and hides while walking", () => {
  const container = new TestElement("header");
  const bar = createHealthBar(container as unknown as HTMLElement);
  const meter = container.children[0];
  if (!meter) throw new Error("no meter");
  expect(meter.attributes.get("role")).toBe("meter");
  expect(meter.attributes.get("aria-label")).toBe("Car health");
  expect(meter.attributes.get("aria-valuemin")).toBe("0");
  expect(meter.attributes.get("aria-valuemax")).toBe("100");
  expect(meter.attributes.get("id")).toBe("car-health");
  expect(meter.style.display).toBe("none");
  const [track, label] = meter.children;
  const fill = track?.children[0];

  bar.set(90, true);
  expect(meter.style.display).toBe("flex");
  expect(meter.attributes.get("aria-valuenow")).toBe("90");
  expect(fill?.style.width).toBe("90%");
  expect(fill?.style.background).toBe("#4caf50");
  expect(label?.textContent).toBe("Health 90 %");

  bar.set(10, true);
  expect(fill?.style.width).toBe("10%");
  expect(fill?.style.background).toBe("#e53935");
  expect(label?.textContent).toBe("Health 10 %");

  bar.set(10, false);
  expect(meter.style.display).toBe("none");
});

test("is there for screen readers alone while the car is whole, and shows the first damage (REQ-079)", () => {
  const container = new TestElement("header");
  const bar = createHealthBar(container as unknown as HTMLElement);
  const [meter] = container.children;
  bar.set(100, true);
  // The class hides it from the eye (index.html).
  expect([meter?.style.display, meter?.className]).toEqual(["flex", "whole"]);
  expect(meter?.attributes.get("aria-valuenow")).toBe("100");
  bar.set(99, true);
  expect([meter?.style.display, meter?.className]).toEqual(["flex", ""]);
  bar.set(100, true);
  expect(meter?.className).toBe("whole");
  bar.set(100, false);
  expect(meter?.style.display).toBe("none");
});

test("writes to the page only when the health changes", () => {
  const container = new TestElement("header");
  const bar = createHealthBar(container as unknown as HTMLElement);
  const meter = container.children[0];
  bar.set(100, true);
  const writes = meter?.writes;
  bar.set(100, true);
  expect(meter?.writes).toBe(writes);
  bar.set(95, true);
  expect(meter?.writes).toBe((writes ?? 0) + 1);
});
