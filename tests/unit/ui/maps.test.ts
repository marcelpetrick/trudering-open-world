// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063, REQ-050: the goal of the route, what both maps show of it, and when it goes away.
import { afterEach, describe, expect, it } from "vitest";
import { GARAGE_MARK, POLICE, STOP } from "../../../src/map/markPen";
import type { MissionView } from "../../../src/missions/director";
import { setLanguage } from "../../../src/text/language";
import { createMaps, wayText, type MapsFrame, type MapsOptions } from "../../../src/ui/maps";
import type { Minimap } from "../../../src/ui/minimap";
import { graphOf, lane } from "../npc/fixtures";
import { MARKED, unmarked } from "../text/marked";
import { MapElement, mapPart } from "./mapDom";
import { all } from "./testDom";

afterEach(() => setLanguage());

const pose = (x: number, z: number, heading = 0) => ({ x, z, heading });
const BOUNDS = { xMin: -500, xMax: 500, zMin: -500, zMax: 500 };

/** One street from west to east; a car may only drive east. */
const graph = graphOf(
  [
    lane(
      [
        [-400, 0],
        [400, 0],
      ],
      30,
      [],
      { to: 0 },
    ),
  ],
  { xz: [], e: [] },
);

const checkpoint = { name: "Bäckerei Süß", x: 300, z: 0 };
const HOME = { x: -300, z: 0 };
const mission = (phase: MissionView["phase"]) =>
  ({
    phase,
    target: phase === "running" ? checkpoint : undefined,
    errand: { start: HOME, checkpoints: [checkpoint, { name: "Home", ...HOME }] },
  }) as unknown as MissionView;

function setup(shown = true, over: Partial<MapsOptions> = {}) {
  const container = new MapElement("div");
  const updates: Parameters<Minimap["update"]>[] = [];
  const maps = createMaps({
    minimap: {
      state: { shown } as Minimap["state"],
      update: (...args) => void updates.push(args),
    },
    container: container as unknown as HTMLElement,
    bounds: BOUNDS,
    clamp: (x, z) => ({ x: Math.min(x, 390), z }),
    inHouse: (_x, z) => z > 100,
    roads: { tileSize: 200, meshes: [] },
    houses: [
      [
        { x: 0, z: 10 },
        { x: 10, z: 10 },
        { x: 10, z: 20 },
      ],
    ],
    graph,
    streets: [
      {
        name: "Weststraße",
        points: [
          [-400, 0],
          [0, 0],
        ],
      },
      {
        name: "Oststraße",
        points: [
          [0, 0],
          [400, 0],
        ],
      },
    ],
    places: [],
    lights: [],
    pixelRatio: () => 1,
    now: () => 0,
    ...over,
  });
  const dialog = mapPart(container.children[0]);
  const canvas = mapPart(all(dialog, "canvas")[0]);
  canvas.clientWidth = 1000;
  canvas.clientHeight = 1000;
  const base: MapsFrame = {
    ...{ player: pose(-200, 0), car: pose(0, 0), police: [], mission: undefined },
    ...{ errand: undefined, travel: "car", up: 1 },
  };
  const frame = (over: Partial<MapsFrame> = {}) => {
    maps.frame({ ...base, ...over });
    return updates.at(-1)?.[3];
  };
  /** Opens the map and taps the place, at one pixel per metre around the middle of the view. */
  const choose = (x: number, z: number) => {
    dialog.open = true;
    frame();
    const view = maps.state.view ?? { x: 0, z: 0, scale: 1 };
    const at = {
      clientX: 510 + (x - view.x) * view.scale,
      clientY: 520 + (z - view.z) * view.scale,
      ...{ pointerId: 1, button: 0 },
    };
    canvas.send("pointerdown", at);
    canvas.send("pointerup", at);
    return all(dialog, "p")[1]?.textContent;
  };
  return { maps, dialog, container, updates, frame, choose };
}

describe("the text about the way", () => {
  const guide = (metres: number, next?: { name: string; metres: number }) => ({
    ...{ metres, at: { x: 0, z: 0 }, points: [] },
    next,
  });
  it("has the goal, the length and the next street", () => {
    expect(wayText("Your goal", undefined)).toBe("Your goal: looking for the way …");
    expect(wayText("Bäckerei Süß", guide(1234, { name: "Truderinger Straße", metres: 312 }))).toBe(
      "Bäckerei Süß: 1.2 km · next: Truderinger Straße in 310 m",
    );
    expect(wayText("Your goal", guide(456))).toBe("Your goal: 460 m");
    expect(wayText("Your goal", guide(456, { name: "Weg", metres: 14 }))).toBe(
      "Your goal: 460 m · next: Weg now",
    );
  });

  it("comes from the language of now, apart from the names (REQ-084)", () => {
    setLanguage(MARKED);
    const near = guide(456, { name: "Weg", metres: 14 });
    const far = guide(1234, { name: "Weg", metres: 312 });
    for (const text of [undefined, near, far].map((way) => wayText("Süß", way)))
      expect([text, unmarked(text, ["Süß", "Weg"])]).toEqual([text, []]);
    const { maps, frame, choose } = setup();
    frame();
    expect(maps.state.text).toBe("⟦Click or tap the map to set a goal.⟧");
    expect(choose(100, 0)).toBe("⟦Goal set. Choose it again to take it away.⟧");
    frame();
    expect(maps.state.text).toMatch(/^⟦⟦Your goal⟧/);
    frame({ mission: mission("running") });
    expect(maps.state.text).toMatch(/⟦your own goal waits⟧$/);
    // "Home" is no name on the map.
    const target = { kind: "home", name: "Home", ...HOME } as MissionView["target"];
    frame({ mission: { ...mission("running"), target } });
    expect(maps.state.text).toMatch(/^⟦⟦Home⟧/);
  });

  it("goes from metres to kilometres without a gap", () => {
    expect(wayText("A", guide(994))).toBe("A: 990 m");
    expect(wayText("A", guide(996))).toBe("A: 1.0 km");
  });
});

describe("the goal", () => {
  it("is none at first; the minimap shows the place where an errand waits, without a way", () => {
    const { maps, frame, updates } = setup();
    expect(frame()).toBeUndefined();
    expect(updates[0]).toEqual([pose(-200, 0), pose(0, 0), [], undefined, 1, undefined]);
    expect(maps.state).toMatchObject({
      goal: undefined,
      own: false,
      guide: undefined,
      open: false,
    });
    expect(maps.state.text).toBe("Click or tap the map to set a goal.");
    const errand = { goal: HOME, route: undefined };
    expect(frame({ mission: mission("offered"), errand })).toBe(errand);
  });

  it("is the next stop of a running errand, with the shortest way", () => {
    const { maps, frame } = setup();
    const errand = { goal: checkpoint, route: [HOME, checkpoint] };
    const shown = frame({ mission: mission("running"), errand });
    expect(shown).toMatchObject({
      ...{ goal: checkpoint, own: false, from: { x: -200, z: 0 } },
      route: [{ x: 300, z: 0 }],
    });
    expect(maps.state).toMatchObject({ goal: checkpoint, own: false });
    frame({ mission: mission("running"), errand });
    // The names are read every 10 m; at the border the first street still counts.
    expect(maps.state.text).toBe("Bäckerei Süß: 500 m · next: Oststraße in 210 m");
  });

  it("shows the way of the errand itself until the shortest one is found", () => {
    // Without a map on the page nothing is searched.
    const { frame } = setup(false);
    const route = [HOME, checkpoint];
    const errand = { goal: checkpoint, route };
    expect(frame({ mission: mission("running"), errand })).toEqual({
      ...{ goal: checkpoint, route, from: undefined, own: false },
    });
  });

  it("is the place that the player chose, and a second tap takes it away", () => {
    const { maps, frame, choose } = setup();
    expect(choose(100, 20)).toBe("Goal set. Choose it again to take it away.");
    expect(frame()).toMatchObject({ goal: { x: 100, z: 20 }, own: true });
    expect(maps.state).toMatchObject({ own: true });
    expect(maps.state.text).toMatch(/^Your goal: 320 m/);
    expect(maps.state.guide?.points.at(-1)).toEqual({ x: 100, z: 20 });
    // Another place moves it; a place outside the world area is brought back.
    choose(450, 0);
    frame();
    expect(maps.state.goal).toMatchObject({ x: 390, z: 0 });
    expect(choose(395, 5)).toBe("Goal taken away.");
    expect(frame()).toBeUndefined();
  });

  it("waits while an errand runs, and a tap then changes nothing", () => {
    const { maps, frame, choose } = setup();
    choose(100, 0);
    const running = { mission: mission("running"), errand: { goal: checkpoint, route: undefined } };
    frame(running);
    expect(maps.state).toMatchObject({ goal: checkpoint, own: false });
    expect(maps.state.text).toMatch(/^Bäckerei Süß: .* · your own goal waits$/);
    // The player passes the own goal during the errand; it still waits.
    frame({ ...running, player: pose(100, 0) });
    expect(frame()).toMatchObject({ goal: { x: 100, z: 0 }, own: true });
  });

  it("REQ-099 is the next gate while a race runs, and the errand and the own goal wait", () => {
    const { maps, dialog, frame, choose, updates } = setup();
    choose(100, 0);
    const starts = [{ x: 5, z: 6 }];
    frame({ race: { starts, round: undefined } });
    expect(updates.at(-1)?.[5]).toBe(starts);
    expect(maps.state.own).toBe(true);
    const goal = { x: 20, z: 30 };
    const route = [goal, checkpoint];
    const race = { starts: [], round: { goal, route, text: "Gate 3 of 8" } };
    // The player drives over the own goal in the race; it still waits.
    const at = { player: pose(100, 0), race, mission: mission("running") };
    dialog.open = true;
    expect(frame(at)).toEqual({ goal, route, from: pose(100, 0), race: true });
    expect(maps.state).toMatchObject({ goal, own: false, guide: undefined, text: "Gate 3 of 8" });
    const canvas = mapPart(all(dialog, "canvas")[0]);
    const tap = { clientX: 500, clientY: 500, pointerId: 1, button: 0 };
    canvas.send("pointerdown", tap);
    canvas.send("pointerup", tap);
    expect(all(dialog, "p")[1]?.textContent).toMatch(/next gate of the race is the goal/);
    frame();
    expect(maps.state).toMatchObject({ goal: { x: 100, z: 0 }, own: true });
  });

  it("does not take a tap as a goal while an errand runs", () => {
    const { maps, dialog, frame, choose } = setup();
    choose(100, 0);
    const running = { mission: mission("running"), errand: { goal: checkpoint, route: undefined } };
    dialog.open = true;
    frame(running);
    const canvas = mapPart(all(dialog, "canvas")[0]);
    const at = { clientX: 500, clientY: 500, pointerId: 1, button: 0 };
    canvas.send("pointerdown", at);
    canvas.send("pointerup", at);
    expect(all(dialog, "p")[1]?.textContent).toMatch(/next stop of the errand is the goal/);
    frame();
    expect(maps.state.goal).toMatchObject({ x: 100, z: 0 });
  });

  it("goes away when the player gets there; a house counts from the street", () => {
    const { frame, choose } = setup();
    choose(100, 0);
    expect(frame({ player: pose(84, 0) })).toBeDefined();
    expect(frame({ player: pose(86, 0) })).toBeUndefined();
    choose(100, 140);
    expect(frame({ player: pose(100, 94) })).toBeDefined();
    expect(frame({ player: pose(100, 96) })).toBeUndefined();
  });

  it("finds the way on foot over the street in both directions", () => {
    const { frame, choose, maps } = setup();
    choose(-300, 0);
    frame({ travel: "foot" });
    expect(maps.state.guide?.metres).toBeCloseTo(100, 6);
  });
});

describe("the big map in the game", () => {
  it("passes every police car of a chase to both maps (REQ-061)", () => {
    const { dialog, frame, updates } = setup();
    const police = [pose(10, 0), pose(20, 0), pose(30, 0)];
    dialog.open = true;
    frame({ police });
    expect(updates.at(-1)?.[2]).toBe(police);
    const canvas = mapPart(all(dialog, "canvas")[0]);
    expect(canvas.named("fill").filter(([colour]) => colour === POLICE)).toHaveLength(3);
  });

  it("shows the bus stops of the street data, and asks for less motion", () => {
    let asked = 0;
    const { dialog, frame } = setup(true, {
      stops: [{ x: -200, z: 50 }],
      garages: [{ x: 100, z: 50 }],
      calm: () => (asked += 1) > 0,
      textScale: () => 1,
    });
    dialog.open = true;
    frame();
    const canvas = mapPart(all(dialog, "canvas")[0]);
    frame();
    expect(canvas.named("fill").filter(([colour]) => colour === STOP)).toHaveLength(1);
    expect(canvas.named("fill").filter(([colour]) => colour === GARAGE_MARK)).toHaveLength(1);
    expect(asked).toBeGreaterThan(0);
  });

  it("makes its pictures when it opens, and shows both ends of the errand", () => {
    const { maps, dialog, container, frame } = setup();
    const canvases = () => container.made.filter(({ tag }) => tag === "canvas").length;
    frame();
    const before = canvases();
    dialog.open = true;
    const stops = (phase: MissionView["phase"]) => {
      const canvas = mapPart(all(dialog, "canvas")[0]);
      canvas.calls.length = 0;
      frame({ mission: mission(phase) });
      return canvas.named("rect").filter(([x]) => x === -9.75).length;
    };
    expect(stops("offered")).toBe(2);
    expect(canvases()).toBeGreaterThan(before);
    expect(stops("running")).toBe(2);
    expect(stops("finished")).toBe(0);
    expect(maps.dialog).toBe(dialog);
    expect(maps.state).toMatchObject({ open: true, sharp: true });
  });
});
