// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-054: the minimap draws the streets around the player from the road triangles, north up.
// REQ-062: it turns so that the way ahead is up.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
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
  markSize,
  minimapDefault,
  streetTiles,
  turnTowards,
  type MinimapOptions,
} from "../../../src/ui/minimap";
import { setLanguage } from "../../../src/text/language";
import { OWN_GOAL, POLICE, RACE } from "../../../src/map/markPen";
import { CAR, ERRAND, OUTLINE, PLAYER, TEXT } from "../../../src/ui/mapInk";
import { fixtureBuffer } from "../roads/fixture";
import { MARKED } from "../text/marked";

afterEach(() => setLanguage());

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
  roundRect(...args: number[]) {
    this.log("roundRect", ...args);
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
  options: Partial<
    Pick<
      MinimapOptions,
      "pixelRatio" | "textScale" | "shown" | "lights" | "now" | "onOpen" | "watchSide"
    >
  > = {},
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
    pixelRatio: () => 1,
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

/** Where the marks with this fill, or the letters, stand on the canvas. */
function placesOf(context: TestContext, name: "fill" | "fillText", colour?: string) {
  return context.calls.flatMap(([call, ink], index) => {
    if (call !== name || (colour !== undefined && ink !== colour)) return [];
    const place = context.calls.slice(0, index).findLast(([before]) => before === "setTransform");
    return [place?.slice(5)];
  });
}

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

describe("the turn of the map (REQ-062)", () => {
  it("takes the short way round, also over the seam at 180 degrees", () => {
    expect(turnTowards(3.1, -3.1, 0.05)).toBeGreaterThan(3.1);
    expect(turnTowards(-3.1, 3.1, 0.05)).toBeLessThan(-3.1);
    expect(turnTowards(0, 1, 0.05)).toBeGreaterThan(0);
    expect(turnTowards(0, -1, 0.05)).toBeLessThan(0);
  });

  it("covers the same turn in the same time at every frame rate, then stands still", () => {
    let slow = 0;
    let fast = 0;
    for (let k = 0; k < 6; k++) slow = turnTowards(slow, 1, 1 / 30);
    for (let k = 0; k < 24; k++) fast = turnTowards(fast, 1, 1 / 120);
    expect(fast).toBeCloseTo(slow, 9);
    expect(slow).toBeGreaterThan(0.5);
    for (let k = 0; k < 60; k++) slow = turnTowards(slow, 1, 1 / 30);
    expect(slow).toBe(1);
  });

  it("never swings more than a little per frame when the heading jumps to the other side", () => {
    const step = Math.abs(turnTowards(0, Math.PI - 0.01, 1 / 60));
    expect(step).toBeGreaterThan(0.1);
    expect(step).toBeLessThan(0.5);
  });
});

describe("the map with the way ahead up (REQ-062)", () => {
  const EAST = Math.PI / 2;
  const NORTH = Math.PI;
  /** Where a point of the unturned picture lands with a transform. */
  const placed = ([a, b, c, d, e, f]: number[], x: number, y: number) => [
    (a as number) * x + (c as number) * y + (e as number),
    (b as number) * x + (d as number) * y + (f as number),
  ];

  it("shows more of the way ahead: the arrow stands still below the middle and points up", () => {
    const { minimap, canvas } = setup();
    for (const heading of [0, EAST, NORTH, -EAST]) {
      canvas.context.calls.length = 0;
      minimap.toggle();
      minimap.toggle();
      minimap.update(at(0, 0, heading), at(0, 0), undefined, undefined, undefined);
      minimap.update(at(0, 0, 0.7), at(0, 0), undefined, undefined, heading);
      const arrow = canvas.context.named("setTransform").at(-3);
      expect(arrow).toEqual([1, 0, -0, 1, 100, 124]);
      expect(minimap.state.up).toBe(heading);
    }
  });

  it("puts what lies ahead above the player and what lies to the right on the right", () => {
    const { minimap } = setup();
    // Driving east: north lies to the left, south to the right.
    minimap.update(at(0, 0, EAST), at(100, 0), [{ x: 0, z: 100 }], undefined, EAST);
    const { car, police } = minimap.state;
    expect(car).toEqual({
      x: expect.closeTo(100, 9) as number,
      y: expect.closeTo(124 - 33.5, 9) as number,
      inside: true,
    });
    expect(police).toEqual([
      {
        x: expect.closeTo(133.5, 9) as number,
        y: expect.closeTo(124, 9) as number,
        inside: true,
      },
    ]);
  });

  it("shows all three police cars of a chase, turned with the map (REQ-061)", () => {
    const { minimap, canvas } = setup();
    const { context } = canvas;
    // Driving east: one ahead, one to the right, and one behind and out of reach.
    const cars = [
      { x: 100, z: 0 },
      { x: 0, z: 100 },
      { x: -5000, z: 0 },
    ];
    const spots = [
      [100, 90.5],
      [133.5, 124],
      [100, 188],
    ] as const;
    minimap.update(at(0, 0, EAST), at(0, 0), cars, undefined, EAST);
    expect(minimap.state.police).toEqual(
      spots.map(([x, y], index) => ({
        x: expect.closeTo(x, 9) as number,
        y: expect.closeTo(y, 9) as number,
        inside: index < 2,
      })),
    );
    // Each has a blue disc there: the place of the last transform before its fill.
    const blue = () => placesOf(context, "fill", POLICE);
    expect(blue()).toEqual(
      spots.map(([x, y]) => [expect.closeTo(x, 9) as number, expect.closeTo(y, 9) as number]),
    );
    // The map draws again when only the last car moves, and when it goes.
    const frames = () => context.named("clearRect").length;
    const drawn = frames();
    const [first, second] = cars;
    if (!first || !second) throw new Error("no cars");
    minimap.update(at(0, 0, EAST), at(0, 0), [first, second, { x: 0, z: -100 }], undefined, EAST);
    expect(frames()).toBe(drawn + 1);
    context.calls.length = 0;
    minimap.update(at(0, 0, EAST), at(0, 0), [first, second], undefined, EAST);
    expect(blue()).toHaveLength(2);
  });

  it("keeps marks out of reach at the edge in their direction, also above and below", () => {
    const { minimap } = setup();
    const edge = (x: number, z: number) => {
      minimap.update(at(0, 0, NORTH), at(x, z), undefined, undefined, NORTH);
      return minimap.state.car;
    };
    expect(edge(0, -5000)).toEqual({ x: 100, y: expect.closeTo(12, 9) as number, inside: false });
    expect(edge(0, 5000)).toEqual({ x: 100, y: expect.closeTo(188, 9) as number, inside: false });
    expect(edge(5000, 0)).toMatchObject({ x: 188, inside: false });
    expect(edge(0, -330)).toMatchObject({ inside: true });
    expect(edge(0, 200)).toMatchObject({ inside: false });
  });

  it("turns one sheet of streets about the player, and copies the tiles only for a new field", () => {
    const { minimap, canvas, bitmaps, draws } = setup();
    minimap.update(at(-100, -100), at(0, 0), undefined, undefined, EAST);
    const [first] = canvas.context.named("setTransform") as number[][];
    if (!first) throw new Error("nothing is turned");
    // The player is in the middle of the unturned picture; 10 pixels further east is up.
    expect(placed(first, 100, 100)).toEqual([
      expect.closeTo(100, 9) as number,
      expect.closeTo(124, 9) as number,
    ]);
    expect(placed(first, 110, 100)).toEqual([
      expect.closeTo(100, 9) as number,
      expect.closeTo(114, 9) as number,
    ]);
    // The sheet has three tiles of 67 pixels to each side of the corner nearest to the player.
    const [sheet, bitmap] = bitmaps();
    expect([sheet?.width, sheet?.height]).toEqual([402, 402]);
    expect(draws()).toEqual([[sheet, -101, -101]]);
    const copies = () => sheet?.context.named("drawImage");
    expect(copies()).toEqual([[bitmap, 199, 199]]);
    // Half a pixel (1.5 m) is enough for the turning map to follow.
    minimap.update(at(-98.4, -100), at(0, 0), undefined, undefined, EAST);
    expect(draws().at(-1)).toEqual([sheet, -101.5, -101]);
    minimap.update(at(-1, -100), at(0, 0), undefined, undefined, 0);
    expect(copies()).toHaveLength(1);
    // Nearer to the next corner, 200 m to the east, the tile lies one farther to the left.
    minimap.update(at(1, -100), at(0, 0), undefined, undefined, 0);
    expect(copies()?.at(-1)).toEqual([bitmap, 132, 199]);
    expect(sheet?.context.named("clearRect")).toHaveLength(2);
    expect(bitmaps()).toHaveLength(2);
    // To the south too.
    minimap.update(at(1, 1), at(0, 0), undefined, undefined, 0);
    expect(copies()?.at(-1)).toEqual([bitmap, 132, 132]);
  });

  it("covers the whole picture with the sheet at every place and heading", () => {
    const { minimap, canvas, draws, bitmaps } = setup();
    for (let k = 0; k < 200; k++) {
      canvas.context.calls.length = 0;
      minimap.toggle();
      minimap.toggle();
      const heading = k * 0.37;
      minimap.update(at(k * 13.7, k * -8.3), at(0, 0));
      canvas.context.calls.length = 0;
      minimap.update(at(k * 13.7, k * -8.3), at(0, 0), undefined, undefined, heading);
      const turned = canvas.context.named("setTransform")[0] as number[];
      const [, left, top] = draws()[0] as [unknown, number, number];
      const width = bitmaps().find((one) => one === draws()[0]?.[0])?.width ?? 0;
      const [a, b, , , e, f] = turned as [number, number, number, number, number, number];
      for (const [x, y] of [
        [0, 0],
        [200, 0],
        [0, 200],
        [200, 200],
      ] as const) {
        // The place on the sheet that lies in this corner of the picture.
        const sheetX = a * (x - e) + b * (y - f) - left;
        const sheetY = -b * (x - e) + a * (y - f) - top;
        expect(Math.min(sheetX, sheetY)).toBeGreaterThanOrEqual(0);
        expect(Math.max(sheetX, sheetY)).toBeLessThanOrEqual(width);
      }
    }
  });

  it("puts only the tiles in reach on the sheet, and counts them", () => {
    const row = Array.from({ length: 21 }, (_, column) => tile(-2100 + 200 * column, -100));
    const { minimap, bitmaps } = setup({}, row);
    minimap.update(at(0, 0), at(0, 0), undefined, undefined, EAST);
    expect(minimap.state.tiles).toBe(6);
    expect(bitmaps()).toHaveLength(7);
    minimap.update(at(0, 0, 1), at(0, 0), undefined, undefined, undefined);
    expect(minimap.state.tiles).toBe(3);
    minimap.update(at(0, 0), at(0, 0), undefined, undefined, EAST);
    expect(minimap.state.tiles).toBe(6);
    minimap.update(at(0, 900), at(0, 0), undefined, undefined, EAST);
    expect(minimap.state.tiles).toBe(0);
  });

  it("moves the N round the edge in the direction of north", () => {
    const { minimap, canvas } = setup();
    const north = (up: number) => {
      minimap.update(at(0, 0), at(0, 0), undefined, undefined, undefined);
      minimap.update(at(0, 0), at(0, 0), undefined, undefined, up);
      expect(canvas.context.named("fillText").at(-1)).toEqual(["N", 0, 0.5]);
      return placesOf(canvas.context, "fillText").at(-1);
    };
    const near = (x: number, y: number) => [
      expect.closeTo(x, 6) as number,
      expect.closeTo(y, 6) as number,
    ];
    expect(north(NORTH)).toEqual(near(100, 12));
    expect(north(EAST)).toEqual(near(12, 124));
    expect(north(-EAST)).toEqual(near(188, 124));
    expect(north(0)).toEqual(near(100, 188));
  });

  it("turns the car with the map and leaves the traffic lights upright", () => {
    const { minimap, canvas } = setup({ lights: [{ x: 50, z: 0 }] });
    minimap.update(at(0, 0), at(60, 0, EAST), undefined, undefined, EAST);
    const transforms = canvas.context.named("setTransform");
    // The turned canvas, then the light, then the car that heads the same way as the player: up.
    expect(transforms[1]?.slice(0, 4)).toEqual([1, 0, -0, 1]);
    expect(transforms[2]?.[0]).toBeCloseTo(1, 9);
    expect(transforms[2]?.[1]).toBeCloseTo(0, 9);
    expect(minimap.state.lights).toBe(1);
  });

  it("turns the way too, starts it beside the player, and gives the own goal its colour", () => {
    const { minimap, canvas } = setup();
    const { context } = canvas;
    const errand = { goal: { x: 90, z: 0 }, route: [{ x: 90, z: 0 }], from: { x: 0, z: 3 } };
    const colours = (own: boolean) => {
      context.calls.length = 0;
      minimap.update(at(0, 0), at(0, 0), undefined, { ...errand, own }, EAST);
      return context.named("stroke").map(([colour]) => colour)[1];
    };
    const violet = colours(false);
    expect(context.named("moveTo")[0]).toEqual([100, 100 + 3 * 0.335]);
    expect(context.named("lineTo")[0]).toEqual([100 + 90 * 0.335, 100]);
    const own = colours(true);
    expect(own).not.toBe(violet);
    expect(context.named("fill").map(([colour]) => colour)).toContain(own);
  });

  it("REQ-099 has a flag at the next gate of a race, and one for each start line in reach", () => {
    const { minimap, canvas } = setup();
    const { context } = canvas;
    const flags = () => placesOf(context, "fill", RACE);
    const errand = { goal: { x: 90, z: 0 }, route: [{ x: 90, z: 0 }], race: true };
    minimap.update(at(0, 0), at(0, 0), undefined, errand);
    expect(flags()).toEqual([[100 + 90 * 0.335, 100]]);
    expect(context.named("stroke").map(([ink]) => ink)).toContain(RACE);
    // The flag stands alone; only the goal of an errand has the diamond, and has it once.
    expect(placesOf(context, "fill", ERRAND)).toEqual([]);
    context.calls.length = 0;
    minimap.update(at(0, 0), at(0, 0), undefined, { ...errand, race: false, route: [] });
    expect([flags(), placesOf(context, "fill", ERRAND)]).toEqual([[], [[100 + 90 * 0.335, 100]]]);
    context.calls.length = 0;
    const starts = [
      { x: 60, z: 0 },
      { x: 900, z: 0 },
    ];
    minimap.update(at(0, 0), at(0, 0), undefined, undefined, undefined, starts);
    expect(flags()).toEqual([[100 + 60 * 0.335, 100]]);
    context.calls.length = 0;
    minimap.update(at(0, 0), at(0, 0), undefined, undefined, undefined, starts);
    expect(context.calls).toEqual([]);
    minimap.update(at(0, 0), at(0, 0));
    expect(context.named("clearRect").length).toBeGreaterThan(0);
    expect(flags()).toEqual([]);
  });

  it("swings to a new heading over some frames, then stops drawing", () => {
    let time = 0;
    const { minimap, canvas } = setup({ now: () => time });
    const frames = () => canvas.context.named("clearRect").length;
    minimap.update(at(0, 0), at(0, 0), undefined, undefined, 3);
    const seen: number[] = [];
    for (let k = 0; k < 120; k++) {
      time += 1000 / 60;
      minimap.update(at(0, 0), at(0, 0), undefined, undefined, -3);
      seen.push(minimap.state.up ?? NaN);
    }
    expect(seen[0]).toBeGreaterThan(3);
    expect(seen[0]).toBeLessThan(3.1);
    expect(seen.at(-1)).toBe(-3);
    const drawn = frames();
    expect(drawn).toBeGreaterThan(5);
    minimap.update(at(0, 0, 1), at(0, 0), undefined, undefined, -3);
    expect(frames()).toBe(drawn);
  });

  it("says which way is up, and goes back to north up at once", () => {
    const { minimap, canvas } = setup();
    const label = () => canvas.attributes.get("aria-label");
    minimap.update(at(0, 0), at(0, 0), undefined, undefined, EAST);
    expect(label()).toBe("Map of the streets around you, the way ahead up");
    minimap.update(at(0, 0), at(0, 0));
    expect(label()).toBe("Map of the streets around you, north up");
    expect(minimap.state.up).toBeUndefined();
    expect(minimap.state.car).toMatchObject({ x: 100, y: 100 });
  });

  it("says it in the language of now, with its letter for north (REQ-084)", () => {
    const { minimap, canvas, button } = setup();
    const north = () => canvas.context.named("fillText").map(([letter]) => letter);
    const frame = () => minimap.update(at(0, 0), at(0, 0), undefined, undefined, EAST);
    frame();
    setLanguage(MARKED);
    expect(button.textContent).toBe("⟦Map⟧");
    expect(canvas.attributes.get("aria-label")).toBe(
      "⟦Map of the streets around you, the way ahead up⟧",
    );
    // Nothing moved, but the mark of north is new.
    frame();
    expect(north()).toEqual(["N", "⟦N⟧"]);
  });

  it("opens the big map on a tap (REQ-063)", () => {
    let opened = 0;
    const { canvas } = setup({ onOpen: () => (opened += 1) });
    canvas.listeners.get("click")?.();
    expect(opened).toBe(1);
    expect(() => setup().canvas.listeners.get("click")?.()).not.toThrow();
  });
});

describe("the size of the marks for the size of the map (REQ-054)", () => {
  /** A map that shows `side` pixels wide, as the page tells it. */
  function shown(side: number, options: Parameters<typeof setup>[0] = {}) {
    let tell: ((pixels: number) => void) | undefined;
    const made = setup({ watchSide: (_, told) => (tell = told), ...options });
    tell?.(side);
    return { ...made, tell: (pixels: number) => tell?.(pixels) };
  }

  it("is full on a desktop and at least four fifths of it on a phone, as seen", () => {
    const seen = (side: number) => (markSize(side) * side) / MAP_SIZE;
    expect([250, 200, 160, 120, 112, 96].map(seen)).toEqual(
      [1, 1, 0.9, 0.8, 0.8, 0.8].map((share) => expect.closeTo(share, 9) as number),
    );
  });

  it.each([200, 112, 96])("draws each mark for a map of %d pixels", (side) => {
    const { minimap, canvas } = shown(side, { lights: [at(0, 60)] });
    const { context } = canvas;
    const errand = { goal: { x: 60, z: 60 }, route: undefined };
    minimap.update(at(0, 0), at(60, 0), [{ x: -60, z: 0 }], errand);
    const pixel = MAP_SIZE / side;
    const size = side === 200 ? 1 : 0.8;
    /** The largest reach of a form from its middle, in pixels as seen. */
    const wide = (name: string, index: number, value: number) =>
      Math.abs(context.named(name)[index]?.[value] as number) / pixel;
    expect(wide("rect", 0, 2), "traffic light").toBeCloseTo(7 * size, 9);
    expect(wide("rect", 1, 2), "goal").toBeCloseTo(13 * size, 9);
    expect(wide("roundRect", 0, 3), "vehicle").toBeCloseTo(19 * size, 9);
    // After the three lamps.
    expect(2 * wide("arc", 3, 2), "police").toBeCloseTo(12 * size, 9);
    expect(2 * wide("lineTo", 0, 0), "player").toBeCloseTo(12 * size, 9);
    expect(2 * wide("arc", 4, 2), "north").toBeCloseTo(18 * size, 9);
    // The edge is one dark and one light pixel at every size; the fill hides the inner half.
    const edges = new Set(
      context
        .named("stroke")
        .map(([ink, width]) => `${ink as string} ${((width as number) / pixel).toFixed(3)}`),
    );
    expect(edges).toEqual(new Set([`${OUTLINE} 2.000`, `${TEXT} 4.000`]));
  });

  it.each([200, 160, 112, 96])("keeps marks at the edge whole on %d pixels", (side) => {
    const { minimap, canvas } = shown(side);
    const { context } = canvas;
    for (const up of [undefined, 0, 0.8, Math.PI]) {
      minimap.update(at(0, 0), at(0, 0));
      context.calls.length = 0;
      const far = (angle: number) => ({ x: 5000 * Math.sin(angle), z: 5000 * Math.cos(angle) });
      const errand = { goal: far(1), route: undefined };
      minimap.update(at(0, 0), at(5000, 300), [far(2), far(3), far(4), far(5)], errand, up);
      let place = [0, 0];
      let reach = 0;
      let marks = 0;
      for (const [name, ...values] of context.calls) {
        const [a, , width] = values as number[] as [number, number, number];
        if (name === "setTransform") place = (values as number[]).slice(4);
        if (name === "beginPath") reach = 0;
        if (name === "arc") reach = width;
        if (name === "rect") reach = Math.hypot(a, a);
        if (name !== "fill") continue;
        marks += 1;
        const [x = 0, y = 0] = place;
        // One pixel of each line stands outside of the form.
        const outer = reach + (2 * MAP_SIZE) / side;
        expect(Math.min(x, y, MAP_SIZE - x, MAP_SIZE - y)).toBeGreaterThanOrEqual(outer - 1e-9);
      }
      expect(marks).toBeGreaterThan(6);
    }
  });

  it("follows the page: a turned phone, the text size, and not a hidden map", () => {
    let factor = 1;
    const { minimap, canvas, tell } = shown(200, { textScale: () => factor });
    const edge = () => {
      minimap.update(at(0, 0), at(5000, 0));
      return MAP_SIZE - (minimap.state.car?.x ?? NaN);
    };
    expect(edge()).toBeCloseTo(12, 9);
    tell(96);
    canvas.context.calls.length = 0;
    // Nothing moved, but it draws again.
    expect(edge()).toBeCloseTo(20, 9);
    expect(canvas.context.named("clearRect")).toHaveLength(1);
    expect(edge()).toBeCloseTo(20, 9);
    expect(canvas.context.named("clearRect")).toHaveLength(1);
    // A canvas that is off the page has no width.
    tell(0);
    expect(edge()).toBeCloseTo(20, 9);
    // The map and its marks grow with the text.
    factor = 2;
    tell(400);
    expect(edge()).toBeCloseTo(12, 9);
  });

  it("has the colours of the big map for the police and the own goal", () => {
    const { minimap, canvas } = setup();
    const errand = { goal: { x: 60, z: 0 }, route: [at(0, 0), at(60, 0)], own: true };
    minimap.update(at(0, 0), at(0, 0), [{ x: 90, z: 0 }], errand);
    expect(canvas.context.named("fill")).toEqual(expect.arrayContaining([[OWN_GOAL], [POLICE]]));
    expect(canvas.context.named("stroke").map(([ink]) => ink)).toContain(OWN_GOAL);
  });
});

describe("the map", () => {
  it("covers about 300 m from the player to each edge", () => {
    expect(MAP_RADIUS).toBe(300);
    for (const pixelRatio of [1, 1.5, 2, 3]) {
      const { minimap, canvas } = setup({ pixelRatio: () => pixelRatio });
      expect(canvas.width).toBe(MAP_SIZE * Math.min(pixelRatio, 2));
      expect(canvas.height).toBe(canvas.width);
      const metres = canvas.width / 2 / minimap.state.pixelsPerMetre;
      expect(metres).toBeGreaterThan(295);
      expect(metres).toBeLessThan(305);
    }
  });

  it("is drawn as sharp as it shows at the text size, and again after a change (REQ-072)", () => {
    let factor = 1;
    const { minimap, canvas } = setup({ textScale: () => factor });
    minimap.update(at(0, 0), at(100, 50));
    expect(canvas.width).toBe(200);
    const before = minimap.state.car;
    factor = 1.5;
    // Nothing moved: it draws again for the new size.
    canvas.context.calls.length = 0;
    minimap.update(at(0, 0), at(100, 50));
    expect(canvas.width).toBe(300);
    expect(canvas.height).toBe(300);
    expect(canvas.context.calls.length).toBeGreaterThan(0);
    // The places are those on the map of 200 units, at every size.
    expect(minimap.state.car?.x).toBeCloseTo(before?.x ?? NaN, 0);
    expect(minimap.state.car?.y).toBeCloseTo(before?.y ?? NaN, 0);
    factor = 2;
    minimap.update(at(0, 0), at(100, 50));
    expect(canvas.width).toBe(400);
    // The cap of two device pixels per unit holds.
    const sharp = setup({ pixelRatio: () => 2, textScale: () => 2 });
    expect(sharp.canvas.width).toBe(400);
  });

  it("is sharp again after a zoom of the browser or on another monitor", () => {
    let pixels = 1;
    const { minimap, canvas } = setup({ pixelRatio: () => pixels });
    minimap.update(at(0, 0), at(100, 50));
    pixels = 1.5;
    minimap.update(at(0, 0), at(100, 50));
    expect([canvas.width, canvas.height]).toEqual([300, 300]);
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
    const { minimap, draws } = setup({ pixelRatio: () => 1.3 }, row);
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
    const { minimap, canvas } = setup({ pixelRatio: () => 2 });
    minimap.update(at(0, 0, Math.PI), at(60, 30, Math.PI / 2));
    const { context } = canvas;
    const [car, player, north, reset] = context.named("setTransform").slice(-4);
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
    // The box and the windscreen of the car, the arrow, and the disc below the N.
    expect(context.named("fill").map(([colour]) => colour)).toEqual([
      CAR,
      OUTLINE,
      PLAYER,
      OUTLINE,
    ]);
    expect(context.named("roundRect")).toHaveLength(1);
    expect(north).toEqual([2, 0, -0, 2, 200, expect.closeTo(24, 9)]);
    expect(context.named("fillText")).toEqual([["N", 0, 0.5]]);
    expect(minimap.state.car).toEqual({
      x: expect.closeTo(100 + 60 * 0.3325, 9) as number,
      y: expect.closeTo(100 + 30 * 0.3325, 9) as number,
      inside: true,
    });
  });

  it("shows a car out of reach as a dot at the edge", () => {
    const { minimap, canvas } = setup();
    minimap.update(at(0, 0), at(1000, 0));
    expect(minimap.state.car).toEqual({ x: 188, y: 100, inside: false });
    expect(canvas.context.named("roundRect")).toEqual([]);
    expect(placesOf(canvas.context, "fill", CAR)).toEqual([[188, 100]]);
  });

  it("shows no car and no dot while the vehicle is impounded (REQ-100)", () => {
    const { minimap, canvas } = setup();
    const { context } = canvas;
    const red = () => placesOf(context, "fill", CAR).length;
    minimap.update(at(0, 0), at(1000, 0));
    expect(red()).toBe(1);
    context.calls.length = 0;
    minimap.update(at(0, 0), undefined);
    expect([red(), minimap.state.car]).toEqual([0, undefined]);
    expect(context.named("clearRect")).toHaveLength(1);
    // Nothing moved, so it is not drawn again.
    minimap.update(at(0, 0), undefined);
    expect(context.named("clearRect")).toHaveLength(1);
    minimap.update(at(0, 0), at(20, 0));
    expect([red(), minimap.state.car?.inside]).toEqual([1, true]);
  });

  it("shows each police car as a blue disc during a chase, also at the edge (REQ-051, REQ-061)", () => {
    const { minimap, canvas } = setup();
    const { context } = canvas;
    const count = () => context.named("clearRect").length;
    minimap.update(at(0, 0), at(20, 0));
    expect(minimap.state.police).toEqual([]);
    const blue = () => placesOf(context, "fill", POLICE);
    expect(blue()).toEqual([]);
    context.calls.length = 0;

    minimap.update(at(0, 0), at(20, 0), [{ x: 100, z: -50 }]);
    expect(count()).toBe(1);
    expect(context.named("arc")[0]).toEqual([0, 0, 6, 0, 2 * Math.PI]);
    // 0.335 pixels per metre; the disc and its bar are drawn after the car and before the player.
    expect(blue()).toEqual([[expect.closeTo(133.5, 9), expect.closeTo(83.25, 9)]]);
    const colours = context.named("fill").map(([colour]) => colour);
    expect(colours).toEqual([CAR, OUTLINE, POLICE, TEXT, PLAYER, OUTLINE]);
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
    expect(minimap.state.police).toEqual([{ x: 188, y: 100, inside: false }]);
    context.calls.length = 0;
    minimap.update(at(0, 0), at(20, 0), [{ x: 1000, z: 0 }, at(0, 30), at(0, -30)]);
    expect(blue()).toHaveLength(3);
    expect(minimap.state.police).toHaveLength(3);
    // The disc goes with the police car.
    context.calls.length = 0;
    minimap.update(at(0, 0), at(20, 0));
    expect(count()).toBe(1);
    expect(blue()).toEqual([]);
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
      [-4.7, 0, 4.7].map((y) => [0, y, 2, 0, 2 * Math.PI]),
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

  it("marks each of the 29 junctions of the shipped map once (REQ-021)", () => {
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
    expect(marks).toHaveLength(29);
    // The wide junction that had three marks, 32 to 41 m apart, has one.
    const near = marks.filter(({ x, z }) => Math.hypot(x - 123, z + 298) < 60);
    expect(near).toHaveLength(1);
  });

  it("shows the way of an errand and a mark at its goal (REQ-050)", () => {
    const { minimap, canvas } = setup({ pixelRatio: () => 2 });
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
    const goal = context.named("setTransform").at(-5);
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
    expect(minimap.state.goal).toEqual({ x: 188, y: 100, inside: false });

    // Without a route only the goal shows; without an errand the map is as before.
    context.calls.length = 0;
    minimap.update(at(0, 0), at(20, 0), undefined, { goal: { x: 0, z: 0 }, route: undefined });
    expect(count()).toBe(1);
    expect(context.named("lineTo").every(([x]) => Math.abs(x as number) < 10)).toBe(true);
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
    expect(() => setup({}, [], false)).toThrow("The map needs a 2D canvas.");
  });
});
