// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058, REQ-071, REQ-073: a search in the pictures of the game, and what the player reads.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { createParking, FAR, SLICE } from "../../../src/game/parking";
import type { Solid } from "../../../src/police/space";
import { say, setLanguage } from "../../../src/text/language";
import { LONG_NOTE_MS } from "../../../src/ui/notes";
import { straight } from "../npc/fixtures";
import { wordsOf } from "../text/lines";
import { flatParking, ticking } from "./flatParking";

const post: Solid = { x: 0, z: 0, heading: 0, speed: 0, halfLength: 0.3, halfWidth: 0.3 };
const wish = { from: { x: 0, z: 0 }, size: { long: 2, wide: 0.9 }, bodies: () => [post] };
const always = () => true;

describe("the search", () => {
  it("has its answer at once when one picture is enough", () => {
    const place = flatParking().find(wish, always);
    expect(place).not.toBeInstanceOf(Promise);
    expect(place).toMatchObject({ heading: expect.any(Number) as number });
  });

  it("works for a short time in each picture, and finds the same", async () => {
    let time = 0;
    const steps: number[] = [];
    const now = () => (time += 0.5);
    const picture = vi.fn(() => {
      steps.push(time);
      time += 100;
      return Promise.resolve();
    });
    const place = flatParking({ now, picture }).find(wish, always);
    expect(place).toBeInstanceOf(Promise);
    expect(await place).toEqual(flatParking().find(wish, always));
    expect(picture.mock.calls.length).toBeGreaterThan(2);
    steps.slice(1).forEach((end, i) => {
      expect(end - (steps[i] as number) - 100).toBeLessThanOrEqual(SLICE + 0.5);
    });
  });

  it("ends when nobody wants the place any more", async () => {
    let pictures = 0;
    const picture = () => Promise.resolve(pictures++);
    const parking = flatParking({ now: ticking(2), picture });
    expect(await parking.find(wish, () => false)).toBeUndefined();
    expect(pictures).toBe(1);
  });

  it("finds none when the whole map is full", async () => {
    const field = { inHouse: always, graph: straight() };
    expect(flatParking(field).find(wish, always)).toBeUndefined();
    expect(await flatParking({ ...field, now: ticking(0.1) }).find(wish, always)).toBeUndefined();
  });
});

describe("in the page", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("waits for the next picture and reads its clock", async () => {
    let time = 0;
    vi.stubGlobal("performance", { now: () => (time += SLICE) });
    const frame = vi.fn((done: () => void) => setTimeout(done));
    vi.stubGlobal("requestAnimationFrame", frame);
    const grid = createCarCollisionGrid([]);
    const world = {
      ...{ heightAt: () => 0, area: { circles: [[0, 0, 900]] as const } },
      collider: { insideFootprint: () => false },
    };
    const parking = createParking(
      { world },
      { graph: undefined, grid: () => grid, streets: [], notes: { show: vi.fn() } },
    );
    expect(await parking.find(wish, always)).toMatchObject({
      heading: expect.any(Number) as number,
    });
    expect(frame.mock.calls.length).toBeGreaterThan(2);
  });
});

describe("what the player reads", () => {
  afterEach(() => {
    setLanguage();
  });
  const streets = [
    {
      name: "Truderinger Straße",
      points: [
        [100, 0],
        [200, 0],
      ] as const,
    },
  ];

  it("is the street of a place that is far away, in the language of then", () => {
    const show = vi.fn<(id: string, text: () => string, ms?: number) => void>();
    const parking = flatParking({ show, streets });
    expect(parking.tell(post, { x: FAR, z: 0 })).toBe(false);
    expect(show).not.toHaveBeenCalled();
    expect(parking.tell(post, { x: 150, z: 20 })).toBe(true);
    expect(parking.tell(post, { x: 150, z: 30 })).toBe(true);
    expect(wordsOf(show)).toEqual([
      ["call", "Your vehicle stands nearby: Truderinger Straße.", LONG_NOTE_MS],
      ["call", "Your vehicle stands nearby. The map shows it.", LONG_NOTE_MS],
    ]);
    expect(say().call.onMap).toContain("map");
  });
});
