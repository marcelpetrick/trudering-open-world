// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: the colours, the light, the textures and the words of the insides.
import { LinearFilter, RepeatWrapping } from "three";
import { describe, expect, it, vi } from "vitest";
import type { HouseKind } from "../../../src/inside/facts";
import { createLights, lampsOf } from "../../../src/inside/light";
import { LINES, PRESENCE } from "../../../src/inside/lines";
import { createPlan } from "../../../src/inside/plan";
import { createStyle } from "../../../src/inside/style";
import { createTextures, PAPERS, TILE_METRES } from "../../../src/inside/textures";
import { KINDS, someHouse } from "./plans";

// Many houses are made here; a loaded machine needs more than the usual 5 s.
vi.setConfig({ testTimeout: 60_000 });

const plans = (kind: HouseKind, count = 25) =>
  Array.from({ length: count }, (_, seed) => createPlan(someHouse(kind, seed)));

describe("the style of a house (REQ-065)", () => {
  it("has at least six wall colours and four floors in the homes", () => {
    const [walls, floors, woods] = [new Set<number>(), new Set<string>(), new Set<number>()];
    for (const plan of plans("home")) {
      const style = createStyle(plan);
      woods.add(style.look.wood);
      for (const room of plan.rooms) {
        const { wall, floor } = style.of(room);
        walls.add(wall);
        floors.add(`${floor.stuff} ${floor.colour}`);
      }
    }
    expect(walls.size).toBeGreaterThanOrEqual(6);
    expect(floors.size).toBeGreaterThanOrEqual(4);
    expect(woods.size).toBeGreaterThanOrEqual(4);
  });

  it("gives a room the same style each time, and the same house the same colours", () => {
    for (const kind of KINDS)
      for (const plan of plans(kind, 6)) {
        const [a, b] = [createStyle(plan), createStyle(plan)];
        for (const room of plan.rooms) {
          expect(a.of(room)).toBe(a.of(room));
          expect(b.of(room)).toEqual(a.of(room));
        }
      }
  });

  it("tiles the bath, and paints schools up to the height of the shoulders", () => {
    for (const plan of plans("home", 8)) {
      const style = createStyle(plan);
      for (const room of plan.rooms.filter(({ kind }) => kind === "bath"))
        expect(style.of(room)).toMatchObject({ floor: { stuff: "tile" }, band: { stuff: "tile" } });
    }
    const [school] = plans("school", 1);
    if (!school) throw new Error("no school");
    const style = createStyle(school);
    for (const room of school.rooms) expect(style.of(room).band?.high).toBe(1.2);
  });
});

describe("the light of a room (REQ-065)", () => {
  it("is bright enough in every room, also without a window, and never glaring", () => {
    for (const kind of KINDS)
      for (const plan of plans(kind, 5)) {
        const lights = createLights(plan);
        for (const room of plan.rooms) {
          const [x, z] = [(room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2];
          const out = [0, 0, 0];
          lights.get(room)?.(x, room.level * 3, z, 0, 1, 0, out);
          for (const value of out) {
            expect(value).toBeGreaterThan(0.6);
            expect(value).toBeLessThanOrEqual(1.35);
          }
        }
      }
  });

  it("is darker in a corner than in the middle of the floor", () => {
    const [plan] = plans("home", 1);
    const room = plan?.rooms[1];
    if (!plan || !room) throw new Error("no room");
    const light = createLights(plan).get(room);
    const [middle, corner] = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    light?.((room.x0 + room.x1) / 2, 0, (room.z0 + room.z1) / 2, 0, 1, 0, middle);
    light?.(room.x0 + 0.01, 0, room.z0 + 0.01, 0, 1, 0, corner);
    expect(corner[1]).toBeLessThan(middle[1] ?? 0);
  });

  it("hangs more lamps into a bigger room", () => {
    const [church] = plans("church", 1);
    const nave = church?.rooms[0];
    if (!nave) throw new Error("no nave");
    expect(lampsOf(nave).length).toBeGreaterThan(3);
  });
});

describe("the textures (REQ-065)", () => {
  const bytes = (texture: { image: unknown }) => (texture.image as { data: Uint8Array }).data;
  it("repeat, and are the same for the same house", () => {
    const [a, b, c] = [createTextures(5, 1), createTextures(5, 1), createTextures(6, 1)];
    for (const [name, texture] of Object.entries(a)) {
      expect(texture.wrapS).toBe(RepeatWrapping);
      expect(texture.magFilter).toBe(LinearFilter);
      expect(bytes(texture)).toEqual(bytes(b[name as keyof typeof b]));
      if (name !== "shade") expect(new Set(bytes(texture)).size, name).toBeGreaterThan(5);
    }
    expect(bytes(a.view)).not.toEqual(bytes(c.view));
    for (const name of Object.keys(TILE_METRES)) expect(a).toHaveProperty(name);
  });

  it("have a wallpaper for each pattern", () => {
    const papers = Array.from({ length: PAPERS }, (_, pattern) =>
      bytes(createTextures(1, pattern).paper).join(),
    );
    expect(new Set(papers).size).toBe(PAPERS);
  });
});

describe("what the people say (REQ-065)", () => {
  const lines = Object.values(LINES).flat();
  it("is short, composed Unicode with real umlauts", () => {
    for (const line of lines) {
      expect(line).toBe(line.normalize("NFC"));
      expect([...new Intl.Segmenter("de").segment(line)].length, line).toBeLessThanOrEqual(45);
      expect(line).not.toMatch(/\b(?:Tuer|fuer|Kuehl|Gruess|ueber|schoen)/i);
    }
    expect(lines).toContain("Schuhe aus!");
    expect(lines).toContain("Bier is im Kühlschrank.");
  });

  it("is there for each kind of house, and somebody is at home now and then", () => {
    for (const list of Object.values(LINES)) expect(list.length).toBeGreaterThanOrEqual(3);
    for (const kind of KINDS) expect(PRESENCE[kind]).toBeGreaterThan(0);
  });
});
