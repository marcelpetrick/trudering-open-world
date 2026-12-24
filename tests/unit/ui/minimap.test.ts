// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-054: the minimap draws the streets around the player from the road triangles, north up.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRoadGraph } from "../../../src/npc/graph";
import { createJunctionLights } from "../../../src/npc/lights";
import { parseStreetLife } from "../../../src/street";
import { parseRoads, type RoadMesh } from "../../../src/roads/format";
import {
  MAP_RADIUS,
  MAP_SIZE,
  canvasAngle,
  createMinimap,
  edgeMarker,
  isMinimapToggle,
  lightJunctions,
  minimapDefault,
  streetTiles,
  type MinimapOptions,
} from "../../../src/ui/minimap";
import { fixtureBuffer } from "../roads/fixture";

/** Records the calls and the fill colours of a 2D canvas context. */
class TestContext {
  readonly calls: [name: string, ...args: unknown[]][] = [];
  fillStyle = "";
  strokeStyle = "";
  lineWidth = 0;
  lineJoin = "";
  font = "";
  textAlign = "";
  textBaseline = "";

  private log(name: string, ...args: unknown[]) {
    this.calls.push([name, ...args]);
  }
  setTransform(...args: number[]) {
    this.log("setTransform", ...args);
  }
  clearRect(...args: number[]) {
    this.log("clearRect", ...args);
  }
  beginPath() {
    this.log("beginPath");
  }
  moveTo(...args: number[]) {
    this.log("moveTo", ...args);
  }
  lineTo(...args: number[]) {
    this.log("lineTo", ...args);
  }
  closePath() {
    this.log("closePath");
  }
  rect(...args: number[]) {
    this.log("rect", ...args);
  }
  arc(...args: number[]) {
    this.log("arc", ...args);
  }
  fill() {
    this.log("fill", this.fillStyle);
  }
  stroke() {
    this.log("stroke", this.strokeStyle, this.lineWidth);
  }
  fillText(...args: unknown[]) {
    this.log("fillText", ...args);
  }
  drawImage(...args: unknown[]) {
    this.log("drawImage", ...args);
  }

  named(name: string) {
    return this.calls.filter(([call]) => call === name).map(([, ...args]) => args);
  }
}

class TestNode {
  readonly children: TestNode[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, () => void>();
  readonly context = new TestContext();
  contextArgs: unknown[] = [];
  parent: TestNode | undefined;
  width = 0;
  height = 0;
  textContent = "";

  constructor(
    readonly tag: string,
    readonly page: { created: TestNode[]; has2d: boolean },
  ) {}

  get ownerDocument() {
    return {
      createElement: (tag: string) => {
        const node = new TestNode(tag, this.page);
        this.page.created.push(node);
        return node;
      },
    };
  }
  append(child: TestNode) {
    this.children.push(child);
    child.parent = this;
  }
  after(sibling: TestNode) {
    const siblings = this.parent?.children;
    siblings?.splice(siblings.indexOf(this) + 1, 0, sibling);
    sibling.parent = this.parent;
  }
  remove() {
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = undefined;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
  getContext(...args: unknown[]) {
    this.contextArgs = args;
    return this.page.has2d ? this.context : null;
  }
}

/** One asphalt triangle per tile with its corner 10 m, 20 m into the tile. */
function tile(x: number, z: number, halfWidth = 3): RoadMesh {
  return {
    x,
    z,
    material: "asphalt",
    positions: new Float32Array([x + 10, z + 20, x + 40, z + 20, x + 10, z + 80]),
    lifts: new Float32Array(3),
    indices: new Uint32Array([0, 1, 2]),
    across: new Float32Array([0, halfWidth, 0, halfWidth, 0, halfWidth]),
  };
}

function setup(
  options: Partial<Pick<MinimapOptions, "pixelRatio" | "shown" | "lights">> = {},
  meshes = [tile(-100, -100)],
  has2d = true,
) {
  const page = { created: [] as TestNode[], has2d };
  const container = new TestNode("header", page);
  const anchor = new TestNode("button", page);
  container.append(anchor);
  // The health bar stands behind the anchor in the HUD; the Map button goes between them.
  container.append(new TestNode("div", page));
  const minimap = createMinimap({
    roads: { tileSize: 200, meshes },
    container: container as unknown as HTMLElement,
    anchor: anchor as unknown as HTMLElement,
    pixelRatio: 1,
    shown: true,
    ...options,
  });
  const [button, canvas] = page.created as [TestNode, TestNode];
  return {
    minimap,
    container,
    button,
    canvas,
    /** The bitmaps of the tiles drawn so far. */
    bitmaps: () => page.created.slice(2),
    draws: () => canvas.context.named("drawImage"),
  };
}

const at = (x: number, z: number, heading = 0) => ({ x, z, heading });

describe("the N key (A-48)", () => {
  const press = {
    code: "KeyN",
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
  };

  it("toggles on a plain press only, so Ctrl+N stays with the browser", () => {
    expect(isMinimapToggle(press)).toBe(true);
    expect(isMinimapToggle({ ...press, code: "KeyM" })).toBe(false);
    for (const flag of ["repeat", "ctrlKey", "metaKey", "altKey"]) {
      expect(isMinimapToggle({ ...press, [flag]: true }), flag).toBe(false);
    }
  });
});

describe("whether the map shows at the start (A-48)", () => {
  it("is on with a mouse or trackpad and off on touch-only devices", () => {
    expect(minimapDefault("", true)).toBe(true);
    expect(minimapDefault("", false)).toBe(false);
  });

  it("is off for screenshots from a fixed camera and for the profiling run", () => {
    expect(minimapDefault("?view=1,2,3,4,5,6", true)).toBe(false);
    expect(minimapDefault("?npc=1&profile", true)).toBe(false);
    expect(minimapDefault("?quality=high", true)).toBe(true);
  });
});

describe("streetTiles", () => {
  it("keeps the carriageway triangles, in metres from the tile corner", () => {
    expect(streetTiles([tile(-1100, 300)])).toEqual([
      { x: -1100, z: 300, triangles: [10, 20, 40, 20, 10, 80] },
    ]);
  });

  it("leaves out sidewalks, paint, verges and asphalt for walking", () => {
    const plain = tile(0, 0);
    delete plain.across;
    expect(
      streetTiles([
        { ...tile(0, 0), material: "paving" },
        { ...tile(0, 0), material: "paint" },
        { ...tile(0, 0), material: "grass" },
        tile(0, 0, 0),
        plain,
      ]),
    ).toEqual([]);
  });

  it("finds the streets of a road file written by the pipeline", () => {
    const { meshes } = parseRoads(fixtureBuffer());
    const tiles = streetTiles(meshes);
    expect(tiles.length).toBeGreaterThan(0);
    for (const { triangles } of tiles) expect(triangles.length % 6).toBe(0);
  });
});

describe("north up", () => {
  /** Where the tip of an upward arrow points on the canvas (x right, y down). */
  const tip = (heading: number) => {
    const angle = canvasAngle(heading);
    return [Math.sin(angle), -Math.cos(angle)] as const;
  };

  it("turns the arrow to the walking direction: sin(heading) east, cos(heading) south", () => {
    for (const [heading, x, y] of [
      [0, 0, 1],
      [Math.PI / 2, 1, 0],
      [Math.PI, 0, -1],
      [-Math.PI / 2, -1, 0],
    ] as const) {
      expect(tip(heading)[0]).toBeCloseTo(x, 12);
      expect(tip(heading)[1]).toBeCloseTo(y, 12);
    }
  });
});

describe("edgeMarker", () => {
  it("keeps a point inside the limit, the limit included", () => {
    expect(edgeMarker(30, -90, 90)).toEqual({ x: 30, y: -90, inside: true });
  });

  it("moves a point outside to the edge in the same direction", () => {
    expect(edgeMarker(180, -90, 90)).toEqual({ x: 90, y: -45, inside: false });
    expect(edgeMarker(0, 91, 90)).toEqual({ x: 0, y: 90, inside: false });
  });
});

describe("the map", () => {
  it("covers about 300 m from the player to each edge", () => {
    expect(MAP_RADIUS).toBe(300);
    for (const pixelRatio of [1, 1.5, 2, 3]) {
      const { minimap, canvas } = setup({ pixelRatio });
      expect(canvas.width).toBe(MAP_SIZE * Math.min(pixelRatio, 2));
      expect(canvas.height).toBe(canvas.width);
      const metres = canvas.width / 2 / minimap.state.pixelsPerMetre;
      expect(metres).toBeGreaterThan(295);
      expect(metres).toBeLessThan(305);
    }
  });

  it("is a labelled picture beside a labelled button", () => {
    const { container, canvas, button } = setup();
    expect(container.children.map(({ tag }) => tag)).toEqual(["button", "button", "div", "canvas"]);
    expect(canvas.attributes.get("id")).toBe("minimap");
    expect(canvas.attributes.get("role")).toBe("img");
    expect(canvas.attributes.get("aria-label")).toBe("Map of the streets around you, north up");
    expect(button.attributes.get("id")).toBe("minimap-button");
    expect(button.attributes.get("type")).toBe("button");
    expect(button.textContent).toBe("Map");
  });

  it("draws the tile at its place: x to the right, z (south) downwards", () => {
    const { minimap, bitmaps, draws } = setup();
    minimap.update(at(-100, -100), at(-100, -100));
    // 200 m are 67 pixels; the tile corner is at the player, less the 2 pixel margin.
    expect(minimap.state.pixelsPerMetre).toBe(67 / 200);
    expect(draws()).toEqual([[bitmaps()[0], 98, 98]]);
    minimap.update(at(-40, -160), at(-100, -100));
    // 60 m east of the corner and 60 m north of it: 20 pixels left, 20 pixels down.
    expect(draws().at(-1)).toEqual([bitmaps()[0], 78, 118]);
  });

  it("fills and outlines the streets of a tile once and then reuses the bitmap", () => {
    const { minimap, bitmaps } = setup();
    minimap.update(at(0, 0), at(0, 0));
    minimap.update(at(50, 0), at(0, 0));
    const [bitmap, ...others] = bitmaps();
    expect(others).toEqual([]);
    expect([bitmap?.width, bitmap?.height]).toEqual([71, 71]);
    const context = bitmap?.context;
    expect(context?.named("setTransform")).toEqual([[67 / 200, 0, 0, 67 / 200, 2, 2]]);
    expect(context?.named("moveTo")).toEqual([[10, 20]]);
    expect(context?.named("lineTo")).toEqual([
      [40, 20],
      [10, 80],
    ]);
    expect(context?.named("fill")).toHaveLength(1);
    // The outline is one pixel wide, so narrow lanes stay visible.
    expect(context?.named("stroke")).toEqual([[context?.fillStyle, 1 / (67 / 200)]]);
  });

  it("draws on the CPU, so the map does not wait for the 3D frames on the graphics card", () => {
    const { minimap, canvas, bitmaps } = setup();
    minimap.update(at(0, 0), at(0, 0));
    for (const node of [canvas, ...bitmaps()]) {
      expect(node.contextArgs).toEqual(["2d", { willReadFrequently: true }]);
    }
  });

  it("draws only tiles in reach, in a world that is neither square nor centred", () => {
    // Tiles from x = 900 to 2900 m in one row, on a grid that is offset by half a tile.
    const row = Array.from({ length: 11 }, (_, column) => tile(900 + 200 * column, 5100));
    const { minimap, draws, bitmaps } = setup({}, row);
    minimap.update(at(990, 5200), at(990, 5200));
    // The map reaches from x = 691 to 1289 m: the tiles at 900 and 1100 m, not the one at 1300 m.
    expect(draws().map(([, x, y]) => [x, y])).toEqual([
      [68, 64],
      [135, 64],
    ]);
    expect(minimap.state.tiles).toBe(2);
    expect(bitmaps()).toHaveLength(2);
    minimap.update(at(9000, 5200), at(1000, 5200));
    expect(minimap.state.tiles).toBe(0);
    minimap.update(at(1000, -5200), at(1000, 5200));
    expect(minimap.state.tiles).toBe(0);
    expect(bitmaps()).toHaveLength(2);
  });

  it("puts neighbouring tiles edge to edge on a grid with a rounded scale", () => {
    const row = Array.from({ length: 4 }, (_, column) => tile(-1100 + 200 * column, -700));
    const { minimap, draws } = setup({ pixelRatio: 1.3 }, row);
    for (let x = -900; x < -600; x += 7.3) {
      const before = draws().length;
      minimap.update(at(x, -600), at(0, 0));
      const lefts = draws()
        .slice(before)
        .map(([, left]) => left as number);
      expect(lefts.length).toBeGreaterThan(1);
      const steps = lefts.slice(1).map((left, index) => left - (lefts[index] as number));
      expect(new Set(steps)).toEqual(new Set([87]));
    }
  });

  it("shows a map without streets when no tile has any", () => {
    const { minimap, draws } = setup({}, []);
    minimap.update(at(5, 5), at(0, 0));
    expect(draws()).toEqual([]);
    expect(minimap.state).toMatchObject({ shown: true, tiles: 0, player: { x: 5, z: 5 } });
  });

  it("draws the car, then the player's arrow in the middle, and N for north at the top", () => {
    const { minimap, canvas } = setup({ pixelRatio: 2 });
    minimap.update(at(0, 0, Math.PI), at(60, 30, Math.PI / 2));
    const { context } = canvas;
    const [player, reset] = context.named("setTransform").slice(-2);
    const car = context.named("setTransform").at(-3);
    // The car: 60 m east and 30 m south, 0.665 pixels per metre, turned a quarter clockwise.
    expect(car?.[4]).toBeCloseTo(200 + 60 * 0.665, 9);
    expect(car?.[5]).toBeCloseTo(200 + 30 * 0.665, 9);
    expect(car?.[0]).toBeCloseTo(0, 9);
    expect(car?.[1]).toBeCloseTo(2, 9);
    // The player faces north: the arrow is not turned, at two pixels per CSS pixel.
    expect(player?.[0]).toBeCloseTo(2, 9);
    expect(player?.[1]).toBeCloseTo(0, 9);
    expect(player?.slice(4)).toEqual([200, 200]);
    expect(reset).toEqual([1, 0, 0, 1, 0, 0]);
    expect(context.named("rect")).toHaveLength(1);
    expect(context.named("arc")).toEqual([]);
    expect(context.named("fillText")).toEqual([["N", 200, 8]]);
    const colours = context.named("fill").map(([colour]) => colour);
    expect(colours).toHaveLength(2);
    expect(colours[0]).not.toBe(colours[1]);
    expect(minimap.state.car).toEqual({
      x: expect.closeTo(100 + 60 * 0.3325, 9) as number,
      y: expect.closeTo(100 + 30 * 0.3325, 9) as number,
      inside: true,
    });
  });

  it("shows a car out of reach as a dot at the edge", () => {
    const { minimap, canvas } = setup();
    minimap.update(at(0, 0), at(1000, 0));
    expect(minimap.state.car).toEqual({ x: 194, y: 100, inside: false });
    expect(canvas.context.named("rect")).toEqual([]);
    expect(canvas.context.named("arc")).toHaveLength(1);
  });

  it("shows each police car as a blue dot during a chase, also at the edge (REQ-051, REQ-061)", () => {
    const { minimap, canvas } = setup();
    const { context } = canvas;
    const count = () => context.named("clearRect").length;
    minimap.update(at(0, 0), at(20, 0));
    expect(minimap.state.police).toEqual([]);
    const plain = new Set(context.named("fill").map(([colour]) => colour));
    context.calls.length = 0;

    minimap.update(at(0, 0), at(20, 0), [{ x: 100, z: -50 }]);
    expect(count()).toBe(1);
    expect(context.named("arc")).toEqual([[0, 0, 4, 0, 2 * Math.PI]]);
    // 0.335 pixels per metre; the dot is drawn after the car and before the player.
    const [, dot] = context.named("setTransform");
    expect(dot?.slice(4)).toEqual([expect.closeTo(133.5, 9), expect.closeTo(83.25, 9)]);
    const colours = context.named("fill").map(([colour]) => colour);
    expect(colours).toHaveLength(3);
    expect(plain.has(colours[1])).toBe(false);
    expect(minimap.state.police).toEqual([
      {
        x: expect.closeTo(133.5, 9) as number,
        y: expect.closeTo(83.25, 9) as number,
        inside: true,
      },
    ]);

    minimap.update(at(0, 0), at(20, 0), [{ x: 100, z: -50 }]);
    expect(count()).toBe(1);
    minimap.update(at(0, 0), at(20, 0), [{ x: 1000, z: 0 }]);
    expect(count()).toBe(2);
    expect(minimap.state.police).toEqual([{ x: 194, y: 100, inside: false }]);
    context.calls.length = 0;
    minimap.update(at(0, 0), at(20, 0), [{ x: 1000, z: 0 }, at(0, 30), at(0, -30)]);
    expect(context.named("arc")).toHaveLength(3);
    expect(minimap.state.police).toHaveLength(3);
    // The dot goes with the police car.
    context.calls.length = 0;
    minimap.update(at(0, 0), at(20, 0));
    expect(count()).toBe(1);
    expect(context.named("arc")).toEqual([]);
    expect(minimap.state.police).toEqual([]);
  });

  it("marks the junctions with traffic lights that lie on the map (REQ-021)", () => {
    const lights = [
      { x: 100, z: -50 },
      { x: 298, z: 0 },
      { x: 0, z: 300 },
    ];
    const { minimap, canvas } = setup({ lights });
    const { context } = canvas;
    expect(minimap.state.lights).toBe(0);
    minimap.update(at(0, 0), at(20, 0));
    expect(minimap.state.lights).toBe(2);
    // 0.335 pixels per metre: the mark stands at its junction, below the car and the player.
    const [first] = context.named("setTransform");
    expect(first?.slice(4)).toEqual([expect.closeTo(133.5, 9), expect.closeTo(83.25, 9)]);
    // Red over amber over green.
    expect(context.named("arc").slice(0, 3)).toEqual(
      [-4, 0, 4].map((y) => [0, y, 1.7, 0, 2 * Math.PI]),
    );
    const colours = context.named("fill").map(([colour]) => colour);
    expect(new Set(colours.slice(0, 4)).size).toBe(4);
    expect(colours.slice(4, 8)).toEqual(colours.slice(0, 4));
    minimap.update(at(1000, 0), at(20, 0));
    expect(minimap.state.lights).toBe(0);
  });

  it("puts one mark in the middle of the posts of a junction (REQ-021)", () => {
    expect(lightJunctions([], [])).toEqual([]);
    // The traffic says which junction a post belongs to, however far apart the posts stand.
    const posts = [at(0, 0), at(44, 0), at(10, 30), at(90, 0), at(46, 30)];
    expect(lightJunctions(posts, [0, 0, 0, 1, 0])).toEqual([
      { x: 25, z: 15 },
      { x: 90, z: 0 },
    ]);
    // A post without a junction has no mark.
    expect(lightJunctions(posts, [-1, -1, -1, 0, -1])).toEqual([{ x: 90, z: 0 }]);
    expect(lightJunctions(posts, [])).toEqual([]);
  });

  it("marks each of the 12 junctions of the shipped map once (REQ-021)", () => {
    const world = new URL("../../../web/public/world/turnerschule/", import.meta.url);
    const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, world), "utf8"));
    const { signals, signalApproaches } = parseStreetLife(read("streetlife.json"));
    const { junctionOfSignal } = createJunctionLights(
      parseRoadGraph(read("roadgraph.json")),
      signalApproaches.map(([node]) => node),
      signals,
      () => "off",
    );
    const marks = lightJunctions(signals, junctionOfSignal);
    expect(marks).toHaveLength(12);
    // The wide junction that had three marks, 32 to 41 m apart, has one.
    const near = marks.filter(({ x, z }) => Math.hypot(x - 123, z + 298) < 60);
    expect(near).toHaveLength(1);
  });

  it("shows the way of an errand and a mark at its goal (REQ-050)", () => {
    const { minimap, canvas } = setup({ pixelRatio: 2 });
    const { context } = canvas;
    const count = () => context.named("clearRect").length;
    minimap.update(at(0, 0), at(20, 0));
    expect(minimap.state.goal).toBeUndefined();
    const plain = context.calls.length;
    const colours = new Set(context.named("fill").map(([colour]) => colour));
    context.calls.length = 0;

    const route = [at(0, 0), at(0, 20), at(100, 20)];
    const errand = { goal: { x: 100, z: 20 }, route };
    minimap.update(at(0, 0), at(20, 0), undefined, errand);
    expect(count()).toBe(1);
    // 0.665 pixels per metre from the middle of the map; the route lies below every marker.
    expect(context.named("moveTo")[0]).toEqual([200, 200]);
    expect(context.named("lineTo").slice(0, 2)).toEqual([
      [200, 200 + 20 * 0.665],
      [200 + 100 * 0.665, 200 + 20 * 0.665],
    ]);
    const lines = context.calls.filter(([name]) => name === "stroke").slice(0, 2);
    expect(lines.map(([, , width]) => width)).toEqual([10, 6]);
    expect(lines[0]?.[1]).not.toBe(lines[1]?.[1]);
    const goal = context.named("setTransform").at(-4);
    expect(goal?.slice(4)).toEqual([expect.closeTo(266.5, 9), expect.closeTo(213.3, 9)]);
    const [mark] = context.named("fill").map(([colour]) => colour);
    expect(colours.has(mark)).toBe(false);
    expect(mark).toBe(lines[1]?.[1]);
    expect(minimap.state.goal).toEqual({
      x: expect.closeTo(133.25, 9) as number,
      y: expect.closeTo(106.65, 9) as number,
      inside: true,
    });

    // The same way in the same place is not drawn again; a new one is.
    minimap.update(at(0, 0), at(20, 0), undefined, { ...errand });
    expect(count()).toBe(1);
    minimap.update(at(0, 0), at(20, 0), undefined, { ...errand, route: [...route] });
    expect(count()).toBe(2);
    minimap.update(at(0, 0), at(20, 0), undefined, { ...errand, goal: { x: 1000, z: 0 } });
    expect(count()).toBe(3);
    expect(minimap.state.goal).toEqual({ x: 194, y: 100, inside: false });

    // Without a route only the goal shows; without an errand the map is as before.
    context.calls.length = 0;
    minimap.update(at(0, 0), at(20, 0), undefined, { goal: { x: 0, z: 0 }, route: undefined });
    expect(count()).toBe(1);
    expect(context.named("stroke").every(([, width]) => width === 1)).toBe(true);
    context.calls.length = 0;
    minimap.update(at(0, 0), at(20, 0));
    expect(context.calls).toHaveLength(plain);
    expect(minimap.state.goal).toBeUndefined();
  });

  it("redraws only when something on it moved", () => {
    const { minimap, canvas } = setup();
    const frames = () => canvas.context.named("clearRect").length;
    minimap.update(at(0, 0), at(20, 0));
    minimap.update(at(0, 0), at(20, 0));
    minimap.update(at(0.1, 0), at(20, 0));
    expect(frames()).toBe(1);
    minimap.update(at(0, 6), at(20, 0));
    expect(frames()).toBe(2);
    minimap.update(at(0, 6, 0.2), at(20, 0));
    expect(frames()).toBe(3);
    minimap.update(at(0, 6, 0.2), at(26, 0));
    expect(frames()).toBe(4);
    minimap.update(at(0, 6, 0.2), at(26, 0, 0.2));
    expect(frames()).toBe(5);
    // The state follows the player also between redraws.
    minimap.update(at(0.1, 6, 0.2), at(26, 0, 0.2));
    expect(frames()).toBe(5);
    expect(minimap.state.player).toEqual({ x: 0.1, z: 6 });
  });

  it("takes the canvas off the page while hidden, and shows the latest place again", () => {
    const { minimap, container, canvas, button } = setup();
    const frames = () => canvas.context.named("clearRect").length;
    minimap.update(at(0, 0), at(20, 0));
    expect(button.attributes.get("aria-pressed")).toBe("true");
    minimap.toggle();
    expect(minimap.state.shown).toBe(false);
    expect(button.attributes.get("aria-pressed")).toBe("false");
    expect(container.children).not.toContain(canvas);
    minimap.update(at(80, 0), at(20, 0));
    expect(frames()).toBe(1);
    // The touch button does the same as the key.
    button.listeners.get("click")?.();
    expect(minimap.state.shown).toBe(true);
    expect(button.attributes.get("aria-pressed")).toBe("true");
    expect(container.children.at(-1)).toBe(canvas);
    expect(frames()).toBe(2);
    expect(minimap.state.player).toEqual({ x: 80, z: 0 });
  });

  it("starts hidden on request and draws nothing before the first position", () => {
    const { minimap, container, canvas } = setup({ shown: false });
    expect(minimap.state).toMatchObject({ shown: false, player: undefined, car: undefined });
    expect(container.children).not.toContain(canvas);
    minimap.toggle();
    expect(container.children).toContain(canvas);
    expect(canvas.context.calls).toEqual([]);
  });

  it("says so when the browser has no 2D canvas", () => {
    expect(() => setup({}, [], false)).toThrow("The minimap needs a 2D canvas.");
  });
});
