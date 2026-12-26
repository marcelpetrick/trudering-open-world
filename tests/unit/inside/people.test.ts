// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: somebody at home turns to the player and says something.
import { BufferAttribute } from "three";
import { describe, expect, it, vi } from "vitest";
import { PALETTE } from "../../../src/character/cloth";
import type { HouseKind } from "../../../src/inside/facts";
import { furnish, type Stay } from "../../../src/inside/furnish";
import { LINES } from "../../../src/inside/lines";
import { createPerson, drawSpeech, recolour, SPEAK, whoIsHome } from "../../../src/inside/people";
import { createPlan } from "../../../src/inside/plan";
import { worldText } from "../../../src/ui/worldText";
import { speechCanvas } from "./fixtures";
import { KINDS, someHouse } from "./plans";

// Many houses are made here; a loaded machine needs more than the usual 5 s.
vi.setConfig({ testTimeout: 60_000 });

function atHome(kind: HouseKind, sits: boolean) {
  for (let seed = 0; seed < 200; seed++) {
    const plan = createPlan(someHouse(kind, seed));
    const stay = whoIsHome(plan, furnish(plan).stays);
    if (stay && stay.seat > 0 === sits) return { plan, stay };
  }
  throw new Error("Nobody is at home.");
}
const beside = ({ x, z, room }: Stay, dx = 2, dz = 0) => ({ x: x + dx, z: z + dz, room });
type Person = ReturnType<typeof createPerson>;
function wait(person: Person, seconds: number, player: Parameters<Person["update"]>[1]) {
  for (let i = 0; i < seconds * 20; i++) person.update(0.05, player);
}

describe("who is at home (REQ-065)", () => {
  it("is the same in each visit; in a shop somebody is always at the counter", () => {
    let [homes, empty] = [0, 0];
    for (const kind of KINDS)
      for (let seed = 0; seed < 12; seed++) {
        const plan = createPlan(someHouse(kind, seed));
        const { stays } = furnish(plan);
        const stay = whoIsHome(plan, stays);
        expect(whoIsHome(plan, stays)).toBe(stay);
        if (kind === "shop") expect(stay).toBe(stays[0]);
        if (stay) homes++;
        else empty++;
        // Nobody is upstairs or in bed, where the player would look for them.
        if (stay) expect([stay.room.level, stay.room.kind === "bedroom"]).toEqual([0, false]);
      }
    expect(homes).toBeGreaterThan(20);
    expect(empty).toBeGreaterThan(5);
  });
});

describe("a person at home (REQ-065)", () => {
  it("says a line after a moment, then another one after a pause", () => {
    const { plan, stay } = atHome("home", false);
    const person = createPerson(plan, stay, speechCanvas);
    expect(person.says).toBeUndefined();
    wait(person, SPEAK.first + 0.1, beside(stay));
    const first = person.says;
    expect(LINES.home).toContain(first);
    expect(person.bubble.visible).toBe(true);
    wait(person, SPEAK.shown + 0.1, beside(stay));
    expect(person.says).toBeUndefined();
    wait(person, SPEAK.pause + 0.1, beside(stay));
    expect(LINES.home).toContain(person.says);
    expect(person.says).not.toBe(first);
  });

  it("does not talk through a wall or over a long way", () => {
    const { plan, stay } = atHome("home", false);
    const person = createPerson(plan, stay, speechCanvas);
    wait(person, 5, { ...beside(stay), room: undefined });
    wait(person, 5, beside(stay, SPEAK.near + 0.1));
    expect(person.says).toBeUndefined();
    wait(person, SPEAK.first + 0.1, beside(stay));
    expect(person.says).toBeDefined();
    // The player leaves the room: the bubble goes at once.
    person.update(0.05, { ...beside(stay), room: undefined });
    expect(person.says).toBeUndefined();
  });

  it("finishes its line when the player steps back in the room, and then stays quiet", () => {
    const { plan, stay } = atHome("home", false);
    const person = createPerson(plan, stay, speechCanvas);
    wait(person, SPEAK.first + 0.1, beside(stay));
    const line = person.says;
    expect(line).toBeDefined();
    const back = beside(stay, SPEAK.near + 0.1);
    wait(person, SPEAK.shown - 0.3, back);
    expect(person.says).toBe(line);
    wait(person, 0.4, back);
    expect(person.says).toBeUndefined();
    wait(person, SPEAK.pause + 1, back);
    expect(person.says).toBeUndefined();
  });

  it("turns to the player when standing, and only the head when sitting", () => {
    for (const sits of [false, true]) {
      const { plan, stay } = atHome("home", sits);
      const person = createPerson(plan, stay, speechCanvas);
      const before = person.figure.rotation.y;
      const behind = beside(stay, -2 * Math.sin(stay.heading), -2 * Math.cos(stay.heading));
      wait(person, 3, behind);
      const turned = Math.abs(person.figure.rotation.y - before);
      if (sits) expect(turned).toBe(0);
      else expect(turned).toBeGreaterThan(2);
    }
  });

  it("speaks as the people of its shop do, and stays quiet without a canvas", () => {
    const { plan, stay } = atHome("shop", false);
    const person = createPerson(plan, stay, speechCanvas);
    wait(person, 1, beside(stay));
    expect(LINES[plan.facts.goods ?? "supermarket"]).toContain(person.says);
    const quiet = createPerson(plan, stay, () => ({ width: 0, height: 0, getContext: () => null }));
    wait(quiet, 5, beside(stay));
    expect(quiet.says).toBeUndefined();
    const plain = { ...plan, facts: { ...plan.facts, goods: undefined } };
    const other = createPerson(plain, stay, speechCanvas);
    wait(other, 1, beside(stay));
    expect(LINES.supermarket).toContain(other.says);
  });
});

describe("the speech bubble", () => {
  it("grows with the text size and keeps its lower edge (REQ-072)", () => {
    const { plan, stay } = atHome("home", false);
    const sizes = [1, 2].map((factor) => {
      worldText.value = factor;
      const person = createPerson(plan, stay, speechCanvas);
      wait(person, SPEAK.first + 0.1, beside(stay));
      const { scale, position } = person.bubble;
      return { width: scale.x, height: scale.y, bottom: position.y - scale.y / 2 };
    });
    worldText.value = 1;
    const [normal, large] = sizes;
    expect(large?.width).toBeCloseTo(2 * (normal?.width ?? 0), 9);
    expect(large?.height).toBeCloseTo(2 * (normal?.height ?? 0), 9);
    expect(large?.bottom).toBeCloseTo(normal?.bottom ?? 0, 9);
  });

  it("is as wide as its line", () => {
    const canvas = speechCanvas();
    const context = canvas.getContext();
    drawSpeech(canvas, context, "Pst!");
    const short = canvas.width;
    drawSpeech(canvas, context, "Bier is im Kühlschrank.");
    expect(canvas.width).toBeGreaterThan(short + 100);
    expect(context.calls.filter(([name]) => name === "fillText").map(([, text]) => text)).toEqual([
      ...["Pst!", "Bier is im Kühlschrank."],
    ]);
  });
});

describe("the clothes of a person", () => {
  it("get another colour, and all else stays", () => {
    const eye = [0.02, 0.9, 0.02] as const;
    const colours = new BufferAttribute(
      new Float32Array([...PALETTE.jacket, ...PALETTE.jacket.map((c) => c * 0.8), ...eye]),
      3,
    );
    recolour(colours, { skin: 0xffffff, hair: 0, top: 0xff0000, legs: 0x0000ff });
    expect(colours.getX(0)).toBeCloseTo(1, 2);
    expect(colours.getY(0)).toBeCloseTo(0, 5);
    expect(colours.getX(1)).toBeCloseTo(0.8, 2);
    expect(colours.getY(2)).toBeCloseTo(0.9, 5);
  });
});
