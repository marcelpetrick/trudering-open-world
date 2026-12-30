// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063, A-62: the big map, its keys, its fingers and what it draws.
import { afterEach, describe, expect, it } from "vitest";
import { BIG_MAP_KEY } from "../../../src/input/keys";
import { renderBigMap, type BigMapModel, type BigMapNow } from "../../../src/ui/bigMap";
import { isBigMapToggle } from "../../../src/ui/overlayKeys";
import { GARAGE_MARK, OWN_GOAL, PLACE, POLICE, RACE, STOP } from "../../../src/map/markPen";
import type { Place, PlaceKind } from "../../../src/missions/places";
import { setLanguage } from "../../../src/text/language";
import { CAR, ERRAND, OUTLINE, PLAYER } from "../../../src/ui/mapInk";
import { MARKED, strays } from "../text/marked";
import { MapElement, mapPart } from "./mapDom";
import { all, button, textOf } from "./testDom";

afterEach(() => setLanguage());

const BOUNDS = { xMin: -2000, xMax: 2000, zMin: -1500, zMax: 1500 };
const pose = (x: number, z: number, heading = 0) => ({ x, z, heading });
const NOW: BigMapNow = {
  player: pose(0, 0, Math.PI),
  car: pose(50, 0),
  police: [],
  ends: undefined,
  errand: undefined,
  text: "Click or tap the map to set a goal.",
};
const place = (kind: PlaceKind, x: number, z: number, name: string = kind): Place => {
  const spot = { x, z };
  return { id: `node/${x}`, kind, name, x, z, sign: { ...spot, heading: 0 }, visit: spot };
};

/** The middles of the marks in this colour, in the order in which they are drawn. */
const marksOf = (canvas: MapElement, colour: string) =>
  canvas.calls.flatMap(([name, ink], index) =>
    name === "fill" && ink === colour
      ? [
          canvas.calls
            .slice(0, index)
            .findLast(([call]) => call === "setTransform")
            ?.slice(5, 7) as [number, number],
        ]
      : [],
  );

function setup(over: Partial<BigMapModel> = {}, sharpAfter = 1) {
  const container = new MapElement("div");
  const chosen: { x: number; z: number; reach: number }[] = [];
  let draws = 0;
  const map = renderBigMap(container as unknown as HTMLElement, {
    bounds: BOUNDS,
    streets: [
      {
        name: "Bäckerweg",
        points: [
          [-100, 40],
          [100, 40],
        ],
      },
    ],
    places: [],
    ...{ lights: [], stops: [], now: () => 0, calm: () => false },
    backdrop: { draw: () => (draws += 1) >= sharpAfter },
    pixelRatio: () => 1,
    onChoose: ({ x, z }, reach) => {
      chosen.push({ x, z, reach });
      return "Goal set.";
    },
    ...over,
  });
  const dialog = mapPart(container.children[0]);
  const canvas = mapPart(all(dialog, "canvas")[0]);
  canvas.clientWidth = 800;
  canvas.clientHeight = 600;
  const open = (now = NOW) => {
    dialog.open = true;
    canvas.calls.length = 0;
    map.draw(now);
  };
  const view = () => map.state.view ?? { x: NaN, z: NaN, scale: NaN };
  const pointer = (type: string, x: number, y: number, pointerId = 1, button = 0) =>
    canvas.send(`pointer${type}`, { clientX: x + 10, clientY: y + 20, pointerId, button });
  const key = (name: string, over = {}) =>
    dialog.send("keydown", { key: name, ctrlKey: false, metaKey: false, altKey: false, ...over });
  const texts = () => all(dialog, "p").map(({ textContent }) => textContent);
  return { map, dialog, canvas, chosen, open, view, pointer, key, texts, draws: () => draws };
}

describe("the M key (A-62)", () => {
  const press = { code: "KeyM", repeat: false, ctrlKey: false, metaKey: false, altKey: false };
  it("toggles on a plain press only", () => {
    expect(BIG_MAP_KEY).toBe("KeyM");
    expect(isBigMapToggle(press)).toBe(true);
    expect(isBigMapToggle({ ...press, code: "KeyN" })).toBe(false);
    for (const flag of ["repeat", "ctrlKey", "metaKey", "altKey"]) {
      expect(isBigMapToggle({ ...press, [flag]: true }), flag).toBe(false);
    }
  });
});

describe("the dialog of the big map (REQ-063)", () => {
  it("is a named modal dialog with zoom, centre and close, and a described map", () => {
    const { dialog, canvas } = setup();
    expect(Object.fromEntries(dialog.attributes)).toEqual({
      "aria-label": "Map",
      "aria-modal": "true",
      class: "help map",
    });
    const buttons = all(dialog, "button");
    expect(buttons.map((one) => one.attributes.get("aria-label") ?? one.textContent)).toEqual([
      "Zoom out",
      "Zoom in",
      "Centre on me",
      "Close",
    ]);
    // As in the other overlays the focus starts on Close.
    expect(Object.fromEntries(button(dialog, "Close").attributes)).toEqual({
      type: "submit",
      autofocus: "",
    });
    expect(canvas.attributes.get("tabindex")).toBe("0");
    expect(canvas.attributes.get("aria-label")).toMatch(/^Map, north up\. Arrow keys/);
    const [way, message] = all(dialog, "p");
    expect(canvas.attributes.get("aria-describedby")).toBe(way?.attributes.get("id"));
    expect(message?.attributes.get("role")).toBe("status");
  });

  it("explains each mark and names the sources of the map", () => {
    const { dialog } = setup();
    expect(all(dialog, "li").map(textOf)).toEqual([
      "▲ you",
      "■ your vehicle",
      "● police",
      "◆ errand",
      "◇ your goal",
      "⚑ race start",
      "B bakery",
      "S supermarket",
      "P pharmacy",
      "R car repair",
      "Sc school",
    ]);
    expect(all(dialog, "small").map(textOf).join()).toContain(
      "© OpenStreetMap contributors (ODbL)",
    );
    // The dark signs have a light background on the dark page.
    const style = (sign: string) =>
      all(dialog, "b")
        .find(({ textContent }) => textContent === sign)
        ?.attributes.get("style");
    expect(style("▲")).toBe(`color: ${PLAYER}`);
    expect(style("B")).toBe(
      `color: ${OUTLINE}; background: ${PLACE}; padding: 0 0.25em; border-radius: 0.25em`,
    );
  });

  it("explains the bus stops only when there are some", () => {
    const { dialog } = setup({ stops: [{ x: 0, z: 0 }] });
    expect(all(dialog, "li").map(textOf).at(-1)).toBe("H bus stop");
  });

  it("explains the tank garage only when there is one, before the bus stops (REQ-105)", () => {
    const { dialog } = setup({ stops: [{ x: 0, z: 0 }], garages: [{ x: 0, z: 0 }] });
    expect(all(dialog, "li").map(textOf).slice(-2)).toEqual(["T tank garage", "H bus stop"]);
  });

  it("changes every word with the language; the letters on the signs stay (REQ-084)", () => {
    const { dialog, canvas, open, view } = setup({ stops: [{ x: 0, z: 0 }] });
    open({ ...NOW, text: "" });
    setLanguage(MARKED);
    expect(strays(dialog)).toEqual(["B", "S", "P", "R", "Sc", "H"]);
    expect(all(dialog, "li").map(textOf).at(-1)).toBe("H ⟦bus stop⟧");
    expect(canvas.attributes.get("aria-label")).toMatch(/^⟦Map, north up\./);
    const before = view().scale;
    button(dialog, "+").listeners.get("click")?.();
    expect(view().scale).toBeGreaterThan(before);
  });
});

describe("what the big map shows", () => {
  it("does nothing while it is closed", () => {
    const { map, canvas, draws, key, pointer, chosen } = setup();
    map.draw(NOW);
    key("+");
    pointer("down", 400, 300);
    pointer("up", 400, 300);
    expect(canvas.calls).toEqual([]);
    expect(draws()).toBe(0);
    expect(chosen).toEqual([]);
    expect(map.state).toMatchObject({ open: false, view: undefined, sharp: false });
  });

  it("opens with the player and the goal in view, also the second time", () => {
    const { map, open, view, dialog, canvas } = setup({ pixelRatio: () => 3 });
    open();
    expect(view()).toEqual({ x: 0, z: 0, scale: 1 });
    // At most two pixels per CSS pixel.
    expect([canvas.width, canvas.height]).toEqual([1600, 1200]);
    dialog.open = false;
    map.draw(NOW);
    open({ ...NOW, errand: { goal: { x: 1000, z: 0 }, route: undefined } });
    expect(view()).toEqual({ x: 500, z: 0, scale: 0.7 });
  });

  it("draws again only when something moved, but goes on until the streets are sharp", () => {
    const { map, open, draws } = setup({}, 3);
    open();
    map.draw(NOW);
    expect(map.state.sharp).toBe(false);
    map.draw(NOW);
    expect(draws()).toBe(3);
    expect(map.state.sharp).toBe(true);
    map.draw({ ...NOW, player: pose(0.1, 0, Math.PI) });
    expect(draws()).toBe(3);
    map.draw({ ...NOW, player: pose(1, 0, Math.PI) });
    map.draw({ ...NOW, player: pose(1, 0, 2) });
    map.draw({ ...NOW, player: pose(1, 0, 2), police: [{ x: 5, z: 5 }] });
    expect(draws()).toBe(6);
    const errand = { goal: { x: 9, z: 9 }, route: [{ x: 9, z: 9 }] };
    map.draw({ ...NOW, errand });
    map.draw({ ...NOW, errand });
    expect(draws()).toBe(7);
    map.draw({ ...NOW, errand: { ...errand, route: [...errand.route] } });
    expect(draws()).toBe(8);
  });

  it("follows a new size of the window", () => {
    const { map, open, canvas } = setup();
    open();
    canvas.clientWidth = 300;
    map.draw(NOW);
    expect(map.state.size).toEqual({ width: 300, height: 600 });
    expect(canvas.width).toBe(300);
  });

  it("is sharp again after a zoom of the browser or on another monitor", () => {
    let pixels = 1;
    const { map, open, canvas, draws } = setup({ pixelRatio: () => pixels });
    open();
    pixels = 1.5;
    // Nothing moved, and the map is as large as before.
    map.draw(NOW);
    expect([canvas.width, canvas.height]).toEqual([1200, 900]);
    expect(map.state.size).toEqual({ width: 800, height: 600 });
    expect(draws()).toBe(2);
    map.draw(NOW);
    expect(draws()).toBe(2);
  });

  it("shows its names, marks and reach at the text size (REQ-072)", () => {
    let factor = 2;
    const { map, open, canvas, pointer, chosen } = setup({ textScale: () => factor });
    open();
    // The canvas has the pixels of its place; the map counts in units of the text size.
    expect([canvas.width, canvas.height]).toEqual([800, 600]);
    expect(map.state.size).toEqual({ width: 400, height: 300 });
    const names = canvas.calls.findIndex(([name]) => name === "fillText");
    expect(canvas.calls[names - 2]?.slice(0, 5)).toEqual(["setTransform", 2, 0, -0, 2]);
    pointer("down", 400, 300);
    pointer("up", 400, 300);
    expect(chosen).toEqual([{ x: 0, z: 0, reach: 22 }]);
    factor = 1;
    canvas.calls.length = 0;
    map.draw(NOW);
    expect(map.state.size).toEqual({ width: 800, height: 600 });
    expect(canvas.calls.length).toBeGreaterThan(0);
  });

  it("draws the street names along the streets and leaves out those off the map", () => {
    const { open, canvas, key, map } = setup();
    open();
    expect(canvas.named("fillText")).toEqual([["Bäckerweg", 0, 0, "#f5f4ed"]]);
    expect(map.state.labels).toBe(1);
    for (let k = 0; k < 9; k++) key("ArrowRight");
    canvas.calls.length = 0;
    map.draw(NOW);
    expect(canvas.named("fillText")).toEqual([]);
  });

  it("marks the shops by kind, with their names when there is room", () => {
    const places = [
      place("bakery", -200, -100, "Bäckerei Süß"),
      place("school", 200, -100, "Turnerschule"),
    ];
    const { open, canvas, key, map } = setup({ places });
    open();
    const written = () => canvas.named("fillText").map(([text]) => text);
    expect(written()).toEqual(["Bäckerei Süß", "Turnerschule", "Bäckerweg", "B", "Sc"]);
    key("-");
    canvas.calls.length = 0;
    map.draw(NOW);
    expect(written()).toEqual(["Bäckerweg", "B", "Sc"]);
  });

  it("marks the traffic lights, the car, the police and both ends of the errand", () => {
    const { open, canvas } = setup({ lights: [{ x: 10, z: 10 }] });
    const colours = () => canvas.named("fill").map(([colour]) => colour);
    open();
    const plain = colours();
    expect(plain).toContain(CAR);
    expect(plain).not.toContain(POLICE);
    expect(plain).not.toContain(ERRAND);
    const ends = { start: { x: -100, z: 0 }, end: { x: 100, z: 50 } };
    open({ ...NOW, police: [{ x: 30, z: 0 }], ends });
    expect(colours()).toContain(POLICE);
    expect(colours().filter((colour) => colour === ERRAND)).toHaveLength(2);
    expect(canvas.named("setTransform").map((args) => args.slice(4, 6))).toEqual(
      expect.arrayContaining([
        [300, 300],
        [500, 350],
        [430, 300],
        [410, 310],
      ]),
    );
  });

  it("shows no vehicle while it is impounded (REQ-100)", () => {
    const { canvas, open } = setup();
    open();
    expect(marksOf(canvas, CAR)).toHaveLength(1);
    open({ ...NOW, car: undefined });
    expect(marksOf(canvas, CAR)).toEqual([]);
    expect(marksOf(canvas, PLAYER)).toHaveLength(1);
  });

  it("marks all three police cars of a chase, and draws again when any of them moves (REQ-061)", () => {
    const { map, open, canvas, draws } = setup();
    const blue = () => marksOf(canvas, POLICE);
    const [first, second, third] = [pose(30, 0), pose(-60, 40), pose(0, -90)];
    open({ ...NOW, police: [first, second, third] });
    // One pixel per metre around the middle of 800 by 600 pixels.
    expect(blue()).toEqual([
      [430, 300],
      [340, 340],
      [400, 210],
    ]);
    map.draw({ ...NOW, police: [first, second, third] });
    expect(draws()).toBe(1);
    map.draw({ ...NOW, police: [first, second, pose(0, -80)] });
    expect(draws()).toBe(2);
    canvas.calls.length = 0;
    map.draw({ ...NOW, police: [first, second] });
    expect(draws()).toBe(3);
    expect(blue()).toHaveLength(2);
  });

  it("draws the route from the place beside the player, in the colour of its goal", () => {
    const { open, canvas } = setup();
    const errand = {
      goal: { x: 100, z: 0 },
      route: [
        { x: 50, z: 5 },
        { x: 100, z: 0 },
      ],
    };
    const lines = () => canvas.named("stroke").map(([colour]) => colour);
    open({ ...NOW, errand: { ...errand, from: { x: 1, z: 2 }, own: true } });
    // The view shows the middle between the player and the goal.
    expect(canvas.named("moveTo")[0]?.slice(0, 2)).toEqual([351, 302]);
    const [first, second] = canvas.named("lineTo").map((args) => args.slice(0, 2));
    expect([first, second]).toEqual([
      [400, 305],
      [450, 300],
    ]);
    expect(lines()[1]).toBe(OWN_GOAL);
    open({ ...NOW, errand });
    expect(canvas.named("moveTo")[0]?.slice(0, 2)).toEqual([400, 305]);
    expect(lines()[1]).toBe(ERRAND);
  });

  it("REQ-099 has the start lines of the races, or the next gate with the way through the rest", () => {
    const { open, canvas } = setup();
    const goal = { x: 100, z: 0 };
    open({ ...NOW, flags: [{ x: 10, z: 20 }, goal] });
    expect(marksOf(canvas, RACE)).toHaveLength(2);
    const errand = { goal, route: [goal, { x: 50, z: 5 }], race: true };
    open({ ...NOW, flags: [], errand });
    expect(marksOf(canvas, RACE)).toHaveLength(1);
    expect(marksOf(canvas, ERRAND)).toHaveLength(0);
    expect(canvas.named("stroke").map(([colour]) => colour)[1]).toBe(RACE);
  });

  it("says where the way leads, and writes only when that changes", () => {
    const { open, map, texts, dialog } = setup();
    open();
    expect(texts()[0]).toBe("Click or tap the map to set a goal.");
    let writes = 0;
    const [way] = all(dialog, "p");
    if (!way) throw new Error("no line");
    let value = way.textContent;
    Object.defineProperty(way, "textContent", {
      get: () => value,
      set: (text: string) => {
        writes += 1;
        value = text;
      },
    });
    map.draw(NOW);
    map.draw({ ...NOW, text: "Bakery: 300 m" });
    map.draw({ ...NOW, text: "Bakery: 300 m" });
    expect([value, writes]).toEqual(["Bakery: 300 m", 1]);
  });
});

describe("the marks of the shops and the bus stops", () => {
  // At one pixel per metre a plate is 26.3 pixels wide, so these two must part.
  const near = [place("bakery", 0, 100), place("pharmacy", 10, 100)];
  const plates = (canvas: MapElement) => marksOf(canvas, PLACE).filter(([, y]) => y > 350);

  it("part when they are close together, with a line from the true place", () => {
    const { open, canvas } = setup({ places: near });
    open();
    const [one, two] = plates(canvas) as [[number, number], [number, number]];
    // The distance is the size of a plate and half a pixel; the middle between them stays.
    expect(two[0] - one[0]).toBeCloseTo(26.8, 9);
    expect((one[0] + two[0]) / 2).toBeCloseTo(405, 9);
    expect([one[1], two[1]]).toEqual([400, 400]);
    const lines = canvas.named("moveTo").map((args) => args.slice(0, 2));
    expect(lines.filter(([, y]) => y === 400)).toEqual([
      [400, 400],
      [410, 400],
    ]);
  });

  it("stay at their place without a line when there is room", () => {
    const { open, canvas } = setup({ places: [place("bakery", 0, 100)] });
    open();
    expect(plates(canvas)).toEqual([[400, 400]]);
    expect(canvas.named("moveTo").some(([x, y]) => x === 400 && y === 400)).toBe(false);
  });

  it("move with the ground while the map is dragged", () => {
    const { open, canvas, map, key } = setup({ places: near });
    open();
    const before = plates(canvas);
    key("ArrowRight");
    canvas.calls.length = 0;
    map.draw(NOW);
    expect(plates(canvas)).toEqual(
      before.map(([x, y]) => [expect.closeTo(x - 80, 9) as number, y]),
    );
  });

  it("leave the goal, the vehicle and the player at their true places", () => {
    const { open, canvas } = setup({ places: near });
    const [player, car, goal] = [pose(0, 100), pose(10, 100), { x: 5, z: 100 }];
    open({ ...NOW, player, car, errand: { goal, route: undefined } });
    // The view stands in the middle between the player and the goal.
    expect(marksOf(canvas, ERRAND)).toEqual([[402.5, 300]]);
    expect(marksOf(canvas, CAR)).toEqual([[407.5, 300]]);
    expect(marksOf(canvas, PLAYER)).toEqual([[397.5, 300]]);
    // The letter of a shop covers the goal; the vehicle and the player cover the shop.
    const order = canvas.calls.flatMap(([name, what]) =>
      (name === "fillText" && what === "P") ||
      (name === "fill" && what !== PLACE && what !== OUTLINE)
        ? [what]
        : [],
    );
    expect(order).toEqual([ERRAND, "P", CAR, PLAYER]);
  });

  it("glide to their new places after a zoom, and then the map rests", () => {
    let time = 0;
    const { map, open, canvas, key, draws } = setup({ places: near, now: () => time });
    open();
    const gap = () => {
      canvas.calls.length = 0;
      map.draw(NOW);
      const [one, two] = plates(canvas).slice(-2);
      return one && two && two[0] - one[0];
    };
    map.draw(NOW);
    const settled = draws();
    key("+");
    key("+");
    key("+");
    // 3.375 pixels per metre: the true places are 33.75 pixels apart, so the shifts go to zero.
    expect(gap()).toBeCloseTo(33.75 + 16.8, 9);
    time += 60;
    expect(gap()).toBeCloseTo(33.75 + 16.8 / Math.E, 9);
    time += 1000;
    expect(gap()).toBeCloseTo(33.75, 9);
    expect(draws()).toBe(settled + 3);
    time += 1000;
    map.draw(NOW);
    expect(draws()).toBe(settled + 3);
  });

  it("jump to their new places for a player who wants less motion", () => {
    const { map, open, canvas, key } = setup({ places: near, calm: () => true });
    open();
    key("+");
    key("+");
    key("+");
    canvas.calls.length = 0;
    map.draw(NOW);
    const [one, two] = plates(canvas).slice(-2) as [[number, number], [number, number]];
    expect(two[0] - one[0]).toBeCloseTo(33.75, 9);
  });

  it("a tap on a plate means the place itself, and one beside it the ground", () => {
    const visit = { x: 5, z: 130 };
    const { open, pointer, chosen, texts } = setup({
      places: [near[0] as Place, { ...(near[1] as Place), visit }],
    });
    open();
    const tap = (x: number, y: number) => {
      pointer("down", x, y);
      pointer("up", x, y);
      return chosen.pop();
    };
    // The plate of the pharmacy stands at 418.4, 8.4 pixels east of its place.
    expect(tap(431, 400)).toEqual({ ...visit, reach: 1 });
    expect(texts()[1]).toBe("Goal set.");
    expect(tap(432, 400)).toEqual({ x: 32, z: 100, reach: 22 });
    // Of two plates the nearer one counts.
    expect(tap(404, 400)).toEqual({ x: 0, z: 100, reach: 1 });
  });

  it("show each bus stop at its place, or leave it out where there is no room", () => {
    const stops = [
      { x: 100, z: 100 },
      { x: 110, z: 110 },
      { x: 12, z: 100 },
    ];
    const { map, open, canvas, key } = setup({ places: near, stops });
    open();
    expect(marksOf(canvas, STOP)).toEqual([[500, 400]]);
    expect(canvas.named("fillText").filter(([text]) => text === "H")).toHaveLength(1);
    for (let k = 0; k < 4; k++) key("+");
    canvas.calls.length = 0;
    map.draw({ ...NOW, player: pose(100, 100) });
    // Four pixels per metre: the second stop has room now, the one at the shop still has none.
    expect(marksOf(canvas, STOP)).toEqual([
      [800, 700],
      [840, 740],
    ]);
  });

  it("show the tank garage at its place, at every scale (REQ-105)", () => {
    const { open, canvas, key, map } = setup({ places: near, garages: [{ x: 100, z: 100 }] });
    open();
    expect(marksOf(canvas, GARAGE_MARK)).toEqual([[500, 400]]);
    expect(canvas.named("fillText").filter(([text]) => text === "T")).toHaveLength(1);
    for (let k = 0; k < 9; k++) key("-");
    canvas.calls.length = 0;
    map.draw(NOW);
    expect(marksOf(canvas, GARAGE_MARK)).toHaveLength(1);
  });

  it("leave out crowded traffic lights in a wide view only", () => {
    const lights = [
      { x: 0, z: 0 },
      { x: 15, z: 0 },
    ];
    const { map, open, canvas, key } = setup({ lights });
    /** The green lamps, one for each light. */
    const count = () => marksOf(canvas, "#4be38a").length;
    const zoomOut = () => {
      key("-");
      canvas.calls.length = 0;
      map.draw(NOW);
    };
    open();
    expect(count()).toBe(2);
    // 10 pixels apart is enough; from half a pixel per metre on all of them show anyway.
    zoomOut();
    expect(count()).toBe(2);
    zoomOut();
    expect(count()).toBe(1);
  });

  it("show no traffic light half below a shop or a stop in the widest view of a phone", () => {
    const wide = { xMin: -4000, xMax: 4000, zMin: -3000, zMax: 3000 };
    const shop = { x: 0, z: 0 };
    const stop = { x: 1000, z: 0 };
    // The last one stands free; the others are 9 and 12 pixels from a mark at 0.1 pixels per metre.
    const lights = [
      { x: 0, z: 90 },
      { x: 1000, z: 120 },
      { x: -1000, z: 0 },
    ];
    const { map, open, canvas, key } = setup({
      ...{ bounds: wide, lights, stops: [stop], places: [place("bakery", shop.x, shop.z)] },
    });
    canvas.clientWidth = 600;
    canvas.clientHeight = 450;
    open();
    const count = () => {
      canvas.calls.length = 0;
      map.draw(NOW);
      return marksOf(canvas, "#4be38a").length;
    };
    const counts = new Map<boolean, number>();
    for (let step = 0; step < 40; step++) {
      key("-");
      const shown = count();
      if (shown > 0) counts.set((map.state.view?.scale ?? 0) < 0.1, shown);
    }
    expect(map.state.view?.scale).toBeCloseTo(0.075, 9);
    expect(counts).toEqual(
      new Map([
        [false, 3],
        [true, 1],
      ]),
    );
  });
});

describe("moving and zooming the big map", () => {
  it("drags with one finger and stops choosing then", () => {
    const { open, view, pointer, chosen, canvas } = setup();
    open();
    pointer("down", 400, 300);
    expect(canvas.captured).toEqual([1]);
    pointer("move", 404, 300);
    expect(view().x).toBe(0);
    pointer("move", 340, 330);
    expect(view()).toEqual({ x: 60, z: -30, scale: 1 });
    pointer("move", 330, 330);
    expect(view().x).toBe(70);
    pointer("up", 400, 300);
    expect(chosen).toEqual([]);
    // Without a finger down nothing moves.
    pointer("move", 0, 0);
    expect(view().x).toBe(70);
  });

  it("chooses the place under a tap, and says what happened", () => {
    const { open, key, map, pointer, chosen, texts, dialog } = setup();
    open();
    key("+");
    map.draw(NOW);
    pointer("down", 460, 270);
    pointer("move", 463, 270);
    pointer("up", 463, 270);
    expect(chosen).toEqual([{ x: 40, z: -20, reach: 22 / 1.5 }]);
    expect(texts()[1]).toBe("Goal set.");
    dialog.send("close");
    expect(texts()[1]).toBe("");
  });

  it("ignores the other mouse buttons and a finger that the system takes away", () => {
    const { open, pointer, chosen } = setup();
    open();
    pointer("down", 100, 100, 1, 2);
    pointer("up", 100, 100);
    pointer("down", 100, 100);
    pointer("cancel", 100, 100);
    pointer("up", 100, 100);
    pointer("cancel", 100, 100);
    expect(chosen).toEqual([]);
  });

  it("zooms with two fingers about the place between them", () => {
    const { open, view, pointer, chosen } = setup();
    open();
    pointer("down", 300, 300, 1);
    pointer("down", 500, 300, 2);
    pointer("move", 200, 300, 1);
    pointer("move", 600, 300, 2);
    expect(view().scale).toBeCloseTo(2, 9);
    expect(view().x).toBeCloseTo(0, 9);
    pointer("up", 200, 300, 1);
    pointer("up", 600, 300, 2);
    expect(chosen).toEqual([]);
  });

  it("zooms with the wheel about the pointer, by pixels or by lines", () => {
    const { open, view, canvas } = setup();
    open();
    const wheel = (deltaY: number, deltaMode = 0) =>
      canvas.send("wheel", { clientX: 610, clientY: 320, deltaY, deltaMode });
    expect(wheel(-400)).toBe(true);
    expect(view().scale).toBeCloseTo(Math.exp(0.6), 9);
    // The place 200 m east of the middle is still under the pointer.
    expect(200 / view().scale + view().x).toBeCloseTo(200, 9);
    wheel(400);
    expect(view().scale).toBeCloseTo(1, 9);
    wheel(-25, 1);
    expect(view().scale).toBeCloseTo(Math.exp(0.6), 9);
  });

  it("moves with the arrow keys and zooms with + and -, but leaves Ctrl and Tab alone", () => {
    const { open, view, key } = setup();
    open();
    expect(key("ArrowRight")).toBe(true);
    key("ArrowDown");
    expect(view()).toEqual({ x: 80, z: 80, scale: 1 });
    key("ArrowLeft");
    key("ArrowLeft");
    key("ArrowUp");
    expect(view()).toEqual({ x: -80, z: 0, scale: 1 });
    key("+");
    expect(view().scale).toBe(1.5);
    key("-");
    key("=");
    expect(view().scale).toBeCloseTo(1.5, 9);
    for (const flag of ["ctrlKey", "metaKey", "altKey"]) {
      expect(key("+", { [flag]: true }), flag).toBe(false);
    }
    expect(key("Tab")).toBe(false);
    expect(view().scale).toBeCloseTo(1.5, 9);
  });

  it("sets a goal in the middle with Enter on the map; a cross marks it", () => {
    const { open, map, key, chosen, canvas, pointer } = setup();
    open();
    // Enter on a button presses the button.
    expect(key("Enter")).toBe(false);
    expect(chosen).toEqual([]);
    const cross = () => {
      canvas.calls.length = 0;
      map.draw(NOW);
      return canvas.named("moveTo").some(([x, y]) => x === -14 && Object.is(y, -0));
    };
    expect(cross()).toBe(false);
    expect(key("ArrowRight", { target: canvas })).toBe(true);
    expect(cross()).toBe(true);
    expect(key("Enter", { target: canvas })).toBe(true);
    expect(chosen).toEqual([{ x: 80, z: 0, reach: 22 }]);
    canvas.send("blur");
    expect(cross()).toBe(false);
    key("ArrowLeft", { target: canvas });
    pointer("down", 100, 100);
    expect(cross()).toBe(false);
  });

  it("brings the player back to the middle and stays with them until the map is moved", () => {
    const { open, map, view, dialog, key } = setup();
    open();
    key("ArrowRight");
    button(dialog, "Centre on me").listeners.get("click")?.();
    map.draw(NOW);
    expect(view().x).toBe(0);
    button(dialog, "+").listeners.get("click")?.();
    map.draw({ ...NOW, player: pose(100, 20) });
    expect(view()).toEqual({ x: 100, z: 20, scale: 1.5 });
    button(dialog, "−").listeners.get("click")?.();
    key("ArrowRight");
    map.draw({ ...NOW, player: pose(200, 20) });
    expect(view().x).toBeCloseTo(180, 9);
    key("Home");
    map.draw({ ...NOW, player: pose(1900, 20) });
    // At the edge of the world the map stops.
    expect(view().x).toBe(1600);
  });
});
