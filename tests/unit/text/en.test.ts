// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: the English texts themselves: none is empty or broken, and the plurals are right.
import { expect, it } from "vitest";
import { en } from "../../../src/text/en";
import { enMenus } from "../../../src/text/enMenus";

function texts(part: unknown): string[] {
  if (typeof part === "string") return [part];
  if (part instanceof Function) return [];
  // An entry of the line of keys has no key cap where the words say what to press.
  return Object.entries(part as object).flatMap(([name, text]) =>
    name === "key" && text === "" ? [] : texts(text),
  );
}

it.each([
  ["the start", en],
  ["the dialogs", enMenus],
])("the texts of %s are filled, in one line and in the normal form of Unicode", (_name, all) => {
  const found = texts(all);
  expect(found.length).toBeGreaterThan(100);
  for (const text of found) {
    expect(text.trim()).not.toBe("");
    expect(text).not.toMatch(/\n| {2}|undefined/);
    expect(text).toBe(text.normalize("NFC"));
  }
});

it("names the measured speed and the limit on the ticket (REQ-022, REQ-094)", () => {
  expect(en.ticket.speed({ speed: 64, limit: 50 })).toBe("Ticket: 64 km/h, 50 allowed");
});

it("counts points and passengers in words", () => {
  expect([0, 1, 2].map((points) => en.mission.points({ points }))).toEqual([
    "0 points",
    "1 point",
    "2 points",
  ]);
  expect([1, 12].map((riders) => en.bus.riders({ riders }))).toEqual([
    "1 passenger",
    "12 passengers",
  ]);
  expect(en.bus.next.left({ metres: 240 })).toBe("Next bus stop: 240 m to the left");
});

it("has a sentence for each vehicle, also for those that come next (REQ-090, REQ-093)", () => {
  const { names, drives, loading } = enMenus.vehicles;
  expect(names).toMatchObject({ bus: "School bus", bicycle: "Kids’ bicycle" });
  for (const id of Object.keys(names) as (keyof typeof names)[]) {
    expect(drives[id]).toMatch(/^[A-Z].*\.$/u);
    expect(loading[id]).toMatch(/^The .+ is on its way …$/u);
  }
});
