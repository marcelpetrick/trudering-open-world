// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-022, REQ-067, REQ-071, REQ-084, REQ-102: the short notes in the one lane of the page: their order, how
// long each stays, and that a note is a region that a screen reader hears.
import { afterEach, expect, it } from "vitest";
import { say, setLanguage } from "../../../src/text/language";
import { LONG_NOTE_MS, createNotes, type NoteId } from "../../../src/ui/notes";
import { MARKED } from "../text/marked";
import { TestElement } from "./testDom";

afterEach(() => setLanguage());

function setup() {
  const lane = new TestElement("div");
  let time = 5000;
  const notes = createNotes(lane as unknown as HTMLElement, () => time);
  const ids = () => lane.children.map(({ attributes }) => attributes.get("id"));
  const textOf = (id: string) =>
    lane.children.find(({ attributes }) => attributes.get("id") === id)?.textContent;
  /** The page is drawn again so many milliseconds later. */
  const after = (ms: number) => {
    time += ms;
    notes.update();
  };
  return { lane, notes, ids, textOf, after };
}

it("has an empty status region for each note, the most important one first", () => {
  const { lane, ids } = setup();
  expect(ids()).toEqual([
    ...["race-call", "ticket", "call-hint", "jump-notice", "load-notice", "bus-notice"],
    "border-notice",
  ]);
  for (const { attributes, textContent } of lane.children)
    expect([attributes.get("role"), textContent]).toEqual(["status", ""]);
});

it("keeps the place of the hint at a door between the car call and the jump", () => {
  const { notes, ids } = setup();
  const hint = new TestElement("div");
  hint.setAttribute("id", "door-hint");
  notes.door.append(hint as unknown as HTMLElement);
  expect(ids().slice(1, 5)).toEqual(["ticket", "call-hint", "door-hint", "jump-notice"]);
});

it.each<[NoteId, string, number]>([
  ["race", "race-call", 3000],
  ["ticket", "ticket", 3000],
  ["call", "call-hint", 3000],
  ["jump", "jump-notice", 4000],
  ["load", "load-notice", 3000],
  ["bus", "bus-notice", 4000],
  ["border", "border-notice", 4500],
])("shows the note %s and takes it away after its time", (id, element, ms) => {
  const { notes, textOf, after } = setup();
  notes.show(id, () => "Straße 🚗");
  expect(textOf(element)).toBe("Straße 🚗");
  after(ms - 1);
  expect(textOf(element)).toBe("Straße 🚗");
  after(1);
  expect(textOf(element)).toBe("");
});

it("counts from the latest text of a note, and each note for itself", () => {
  const { notes, textOf, after } = setup();
  notes.show("call", () => "Your car is right here.");
  notes.show("ticket", () => say().ticket.speed({ speed: 60, limit: 50 }));
  after(2000);
  notes.show("call", () => "Your car is on its way.");
  after(1000);
  expect([textOf("ticket"), textOf("call-hint")]).toEqual(["", "Your car is on its way."]);
  after(2000);
  expect(textOf("call-hint")).toBe("");
});

it("shows a note for as long as the caller says (REQ-080)", () => {
  const { notes, textOf, after } = setup();
  expect(LONG_NOTE_MS).toBe(10_000);
  notes.show("call", () => "There is a new version.", LONG_NOTE_MS);
  after(9999);
  expect(textOf("call-hint")).toBe("There is a new version.");
  after(1);
  expect(textOf("call-hint")).toBe("");
});

it("says every note at once in another language (REQ-084)", () => {
  const { notes, textOf, after } = setup();
  notes.show("call", () => say().call.near);
  notes.show("ticket", () => say().ticket.speed({ speed: 60, limit: 50 }));
  after(2000);
  setLanguage(MARKED);
  expect([textOf("call-hint"), textOf("ticket")]).toEqual([
    "⟦Your car is right here.⟧",
    "⟦Ticket: 60 km/h, 50 allowed⟧",
  ]);
  // Its time goes on, and what has gone does not come back.
  after(1000);
  setLanguage();
  expect([textOf("call-hint"), textOf("ticket")]).toEqual(["", ""]);
});

it("writes to the page only when a note comes or goes (REQ-073)", () => {
  const { lane, notes, after } = setup();
  const [, ticket] = lane.children as [TestElement, TestElement];
  const writes: string[] = [];
  let text = "";
  Object.defineProperty(ticket, "textContent", {
    get: () => text,
    set: (value: string) => void writes.push((text = value)),
  });
  after(4000);
  notes.show("ticket", () => "Ticket: 60 km/h, 50 allowed");
  for (let frame = 0; frame < 300; frame++) after(16);
  expect(writes).toEqual(["Ticket: 60 km/h, 50 allowed", ""]);
});
