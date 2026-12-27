// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-064, A-63: the speedometer on the page: when it shows, what it writes and what it measures.
import { describe, expect, it } from "vitest";
import { ODOMETER_STORAGE_KEY } from "../../../src/ui/odometer";
import { LIVE_PARTS, livePart, type LivePart } from "../../../src/ui/speedoFace";
import { PLANE_SCALE, vehicleScale, type Gauge } from "../../../src/ui/speedoGauge";
import { createSpeedometer, measureSpace, type DialRoom } from "../../../src/ui/speedometer";

type Rect = readonly [left: number, top: number, right: number, bottom: number];

/** A live part: it finds itself in the markup of the dial, as the browser does. */
class Node {
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, string> = {};
  textContent = "";
  innerHTML = "";
  hidden = false;
  private readonly parts = new Map<string, Node>();
  private drawn = "";

  /** `written` hears of every change of an attribute, as a MutationObserver does. */
  constructor(private readonly written: () => void) {}

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    this.written();
  }
  querySelector(selector: string) {
    if (this.drawn !== this.innerHTML) this.parts.clear();
    this.drawn = this.innerHTML;
    if (!this.innerHTML.includes(selector.slice(1, -1))) return null;
    const known = this.parts.get(selector) ?? new Node(this.written);
    this.parts.set(selector, known);
    return known;
  }
}

/** The boxes of the page. Each change of one is a change of the page. */
class Rects extends Map<string, Rect> {
  written: () => void = () => undefined;

  put(name: string, rect: Rect) {
    this.set(name, rect);
    this.written();
  }
  drop(name: string) {
    this.delete(name);
    this.written();
  }
}

function page(
  start: {
    size?: [number, number];
    rects?: Record<string, Rect>;
    touch?: boolean;
    textScale?: () => number;
    bars?: () => number;
  } = {},
) {
  const rects = new Rects(
    Object.entries(start.rects ?? { header: [28, 28, 817, 178], footer: [28, 652, 841, 692] }),
  );
  const classes = new Set(start.touch ? ["touch-active"] : []);
  const listeners = new Map<string, () => void>();
  const added: Node[] = [];
  const [innerWidth, innerHeight] = start.size ?? [1280, 720];
  /** The changes of the page that its observer has not heard of yet. */
  let records: object[] = [];
  const written = () => void records.push({});
  rects.written = written;
  let tell: () => void = () => undefined;
  const view = {
    MutationObserver: class {
      constructor(callback: () => void) {
        tell = callback;
      }
      observe(target: unknown, options: unknown) {
        observed.push([target, options]);
      }
      takeRecords() {
        const taken = records;
        records = [];
        return taken;
      }
    },
    innerWidth,
    innerHeight,
    addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
    getComputedStyle: () => ({
      paddingTop: "28px",
      paddingRight: "27px",
      paddingBottom: "26px",
      paddingLeft: "25px",
    }),
  };
  const observed: unknown[][] = [];
  let measured = 0;
  const document = {
    defaultView: view,
    body: {
      append: (node: Node) => added.push(node),
      classList: {
        contains: (name: string) => classes.has(name),
        toggle: (name: string, on: boolean) => {
          written();
          return on ? classes.add(name) : classes.delete(name);
        },
      },
    },
    createElement: () => new Node(written),
    querySelector: (selector: string) => {
      if (selector === ".hud") {
        measured += 1;
        return {};
      }
      const rect = rects.get(selector);
      if (!rect) return null;
      const [left, top, right, bottom] = rect;
      const box = { left, top, right, bottom, width: right - left, height: bottom - top };
      return { getBoundingClientRect: () => box };
    },
  };
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
  const speedometer = createSpeedometer(
    document as unknown as Document,
    () => storage,
    start.textScale,
    start.bars,
  );
  const [element] = added;
  if (!element) throw new Error("no speedometer");
  return {
    ...{ speedometer, element, rects, classes, listeners, view, values },
    document: document as unknown as Document,
    measured: () => measured,
    observed,
    /** The browser tells the observer what happened, as it does after each task. */
    deliver() {
      if (records.length === 0) return;
      records = [];
      tell();
    },
    /** What stands in each live part. */
    shown: () =>
      Object.fromEntries(
        LIVE_PARTS.flatMap((part): [LivePart, string | undefined][] => {
          const node = element.querySelector(livePart(part));
          if (!node) return [];
          if (part === "needle") return [[part, node.style.rotate]];
          return [[part, node.attributes.get("stroke-dasharray") ?? node.textContent]];
        }),
      ),
  };
}

const gauge = (speed: number, over: Partial<Gauge> = {}): Gauge => ({
  scale: vehicleScale("hatchback"),
  speed,
  gear: "3",
  rpm: 3500,
  ...over,
});
const frame = (now: Gauge | undefined, over = {}) => ({
  seconds: 1 / 60,
  driven: 0,
  gauge: now,
  on: true,
  ...over,
});

describe("createSpeedometer (REQ-064)", () => {
  it("is on the page, hidden, and never read by a screen reader", () => {
    const { element, speedometer } = page();
    expect(Object.fromEntries(element.attributes)).toEqual({
      id: "speedometer",
      "aria-hidden": "true",
    });
    expect(element.hidden).toBe(true);
    expect(speedometer.state).toEqual({
      shown: false,
      place: undefined,
      speed: 0,
      total: 0,
      trip: 0,
      writes: 0,
    });
  });

  it("shows every value in its place while driving", () => {
    const { speedometer, element, shown, classes } = page();
    speedometer.update(frame(gauge(110), { driven: 60 }));
    expect(element.hidden).toBe(false);
    expect(classes.has("speedometer-shown")).toBe(true);
    expect(element.style).toEqual({
      left: "1053px",
      top: "494px",
      width: "200px",
      height: "200px",
    });
    expect(element.attributes.get("data-kind")).toBe("full");
    expect(shown()).toEqual({
      needle: "0deg",
      speed: "110",
      gear: "3",
      engine: "50 100",
      total: "0.0 km",
      trip: "trip 0.0",
    });
    speedometer.update(frame(gauge(110), { driven: 60 }));
    expect(shown()).toMatchObject({ total: "0.1 km", trip: "trip 0.1" });
    expect(speedometer.state).toMatchObject({ shown: true, speed: 110, total: 120, trip: 120 });
  });

  it("goes on foot and with the option off, and the odometer counts on", () => {
    const { speedometer, element, classes, values } = page();
    speedometer.update(frame(gauge(50)));
    speedometer.update(frame(undefined));
    expect(element.hidden).toBe(true);
    expect(classes.has("speedometer-shown")).toBe(false);
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(false);
    speedometer.update(frame(gauge(50), { on: false, driven: 150 }));
    expect(element.hidden).toBe(true);
    expect(values.get(ODOMETER_STORAGE_KEY)).toBe("150");
  });

  it("stores the last metres when the page closes", () => {
    const { speedometer, values, listeners } = page();
    speedometer.update(frame(gauge(50), { driven: 42 }));
    expect(values.size).toBe(0);
    listeners.get("pagehide")?.();
    expect(values.get(ODOMETER_STORAGE_KEY)).toBe("42");
  });

  it("damps the needle, starts at the speed of a rolling car and falls at once in a crash", () => {
    const { speedometer } = page();
    speedometer.update(frame(gauge(80)));
    expect(speedometer.state.speed).toBe(80);
    speedometer.update(frame(gauge(90)));
    expect(speedometer.state.speed).toBeGreaterThan(81);
    expect(speedometer.state.speed).toBeLessThan(83);
    speedometer.update(frame(gauge(5)));
    expect(speedometer.state.speed).toBe(5);
    // Another vehicle has another scale; its needle does not sweep over from the old value.
    speedometer.update(frame(gauge(40, { scale: vehicleScale("tank") })));
    expect(speedometer.state.speed).toBe(40);
  });

  it("writes nothing while nothing moves by a visible amount", () => {
    const { speedometer, shown } = page();
    speedometer.update(frame(gauge(60)));
    const { writes } = speedometer.state;
    expect(writes).toBe(6);
    for (let index = 0; index < 100; index++)
      speedometer.update(frame(gauge(60 + 0.05 * (index % 2), { rpm: 3500 + (index % 2) })));
    expect(speedometer.state.writes).toBe(writes);
    for (let index = 0; index < 60; index++) speedometer.update(frame(gauge(61)));
    // The number once, and the needle once for each quarter of a degree at most.
    expect(speedometer.state.writes - writes).toBeLessThanOrEqual(6);
    expect(shown().speed).toBe("61");
  });

  it("follows the airplane without a gear and an engine", () => {
    const { speedometer, shown } = page();
    speedometer.update(frame({ scale: PLANE_SCALE, speed: 90 }));
    expect(shown()).toEqual({ needle: "-24.5deg", speed: "90" });
  });

  it("leaves out the odometer on a very small dial", () => {
    const { speedometer, shown, element } = page({
      rects: { header: [28, 28, 1252, 178], footer: [28, 294, 1252, 692] },
    });
    speedometer.update(frame(gauge(20)));
    expect(element.attributes.get("data-kind")).toBe("tiny");
    expect(element.style.width).toBe("100px");
    expect(Object.keys(shown())).toEqual(["needle", "speed", "gear", "engine"]);
  });

  it("gives the speed back to the HUD line where the window has no room", () => {
    const { speedometer, rects, element, classes, shown } = page();
    rects.put("footer", [28, 186, 1252, 692]);
    rects.put("header", [28, 28, 1252, 178]);
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(true);
    expect(classes.has("speedometer-shown")).toBe(false);
    expect(speedometer.state.place).toBeUndefined();
    // Room for the number only.
    rects.put("footer", [28, 250, 1252, 692]);
    speedometer.update(frame(gauge(55), { seconds: 0.2 }));
    expect(element.attributes.get("data-kind")).toBe("compact");
    expect(shown()).toMatchObject({ arc: "25 100", speed: "55" });
  });

  it("is hidden while the big map is open, which covers the whole window (REQ-063)", () => {
    const { speedometer, rects, element, classes } = page();
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(false);
    rects.put("dialog.map[open]", [12, 12, 1268, 708]);
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(true);
    expect(classes.has("speedometer-shown")).toBe(false);
    expect(speedometer.state.place).toBeUndefined();
    // Also beside a map that leaves room at its side, as in a very wide window.
    rects.put("dialog.map[open]", [12, 12, 700, 708]);
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(true);
    rects.drop("dialog.map[open]");
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(false);
    expect(speedometer.state.speed).toBe(50);
  });

  it("follows the other parts and the window in the next frame, and measures only while it shows", () => {
    const { speedometer, rects, view, listeners, measured, element } = page();
    speedometer.update(frame(gauge(50)));
    rects.put("#minimap", [1053, 494, 1253, 694]);
    speedometer.update(frame(gauge(50), { seconds: 0 }));
    expect(element.style.top).toBe("286px");
    view.innerWidth = 1300;
    listeners.get("resize")?.();
    speedometer.update(frame(gauge(50), { seconds: 0 }));
    expect(element.style.left).toBe("1073px");
    expect(measured()).toBe(3);
    speedometer.update(frame(undefined));
    speedometer.update(frame(gauge(50), { on: false }));
    expect(measured()).toBe(3);
  });

  it("measures only after a change of the page, of the window or of the text size (REQ-073)", () => {
    let scale = 1;
    const { speedometer, rects, measured, observed, document, ...browser } = page({
      textScale: () => scale,
    });
    expect(observed).toEqual([
      [document, { attributes: true, characterData: true, childList: true, subtree: true }],
    ]);
    const still = (kmh = 50) => speedometer.update(frame(gauge(kmh), { seconds: 0 }));
    still();
    // The page has another class now, which makes the HUD line shorter.
    still();
    expect(measured()).toBe(2);
    // What the dial writes on itself moves no part of the page, heard of at once or later.
    for (const kmh of [60, 70, 80]) {
      still(kmh);
      browser.deliver();
    }
    expect(measured()).toBe(2);
    // A change that the browser has told of already, and one in the same task.
    rects.put("#mission", [28, 200, 300, 260]);
    browser.deliver();
    still();
    rects.put("#mission", [28, 200, 300, 280]);
    still();
    still();
    expect(measured()).toBe(4);
    // The text size is a style of the page.
    scale = 1.5;
    rects.written();
    still();
    still();
    expect(measured()).toBe(5);
  });
});

describe("the bars beside the dial (REQ-084)", () => {
  /** What the bars are told in this picture; they write to the page themselves. */
  function roomOf({ speedometer, rects }: ReturnType<typeof page>) {
    let room: DialRoom | undefined;
    speedometer.beside((now) => {
      room = now;
      rects.written();
    });
    return room;
  }

  it("get the place of the dial, which makes room for them", () => {
    let bars = 0;
    const game = page({ size: [640, 480], rects: {}, bars: () => bars });
    const still = () => game.speedometer.update(frame(gauge(50), { seconds: 0 }));
    still();
    const alone = game.speedometer.state.place;
    expect(roomOf(game)).toEqual({ place: alone, shown: true });
    bars = 2;
    still();
    expect(game.speedometer.state.place?.width).toBeLessThan(alone?.width ?? 0);
    expect(roomOf(game)?.place).toEqual(game.speedometer.state.place);
  });

  it("stand where the dial would, while the player has switched it off", () => {
    let bars = 1;
    const game = page({ bars: () => bars });
    game.speedometer.update(frame(gauge(50), { on: false }));
    expect(game.element.hidden).toBe(true);
    expect(roomOf(game)).toMatchObject({ place: { kind: "full" }, shown: false });
    expect(game.measured()).toBe(1);
    bars = 0;
    game.rects.written();
    game.speedometer.update(frame(gauge(50), { on: false }));
    expect(game.measured()).toBe(1);
  });

  it("measure nothing by what they write, but what else changed counts (REQ-073)", () => {
    const game = page({ bars: () => 1 });
    const still = () => game.speedometer.update(frame(gauge(50), { seconds: 0 }));
    still();
    still();
    const before = game.measured();
    roomOf(game);
    still();
    expect(game.measured()).toBe(before);
    game.rects.put("#mission", [28, 200, 300, 260]);
    roomOf(game);
    still();
    expect(game.measured()).toBe(before + 1);
  });
});

describe("measureSpace (REQ-064)", () => {
  const box = ([left, top, right, bottom]: Rect) =>
    expect.objectContaining({ left, top, right, bottom }) as unknown;

  it("takes the shown parts of a desktop and the whole lane of the notes", () => {
    const { document } = page({
      rects: {
        header: [28, 28, 817, 178],
        footer: [28, 652, 841, 692],
        "#mission": [29, 185, 365, 262],
        "#minimap": [1052, 492, 1252, 692],
        "#mission-result": [0, 0, 0, 0],
        // As wide and as high as its notes can get (index.html).
        "#notices": [372, 28, 908, 152],
        ".touch-top": [0, 0, 0, 0],
      },
    });
    expect(measureSpace(document)).toEqual({
      width: 1280,
      height: 720,
      pad: { top: 28, right: 27, bottom: 26, left: 25 },
      above: [box([28, 28, 817, 178]), box([29, 185, 365, 262]), box([372, 28, 908, 152])],
      below: [box([28, 652, 841, 692]), box([1052, 492, 1252, 692])],
    });
  });

  it("gives the lane more room when long notes make it higher", () => {
    const { document, rects } = page({ rects: { "#notices": [372, 28, 908, 152] } });
    rects.put("#notices", [372, 28, 908, 190]);
    expect(measureSpace(document)?.above).toEqual([box([372, 28, 908, 190])]);
  });

  it("takes the minimap, which turns inside its own square (REQ-062), and has no place beside the big map (REQ-063)", () => {
    const rects = { "#minimap": [1052, 492, 1252, 692] } as const;
    expect(measureSpace(page({ rects }).document)?.below).toEqual([box([1052, 492, 1252, 692])]);
    const open = page({ rects: { ...rects, "dialog.map[open]": [12, 12, 1268, 708] } });
    expect(measureSpace(open.document)).toBeUndefined();
  });

  it("takes the buttons and the pedals of a touch screen, with the notices at the left edge and the credit at the foot", () => {
    const { document } = page({
      touch: true,
      size: [750, 340],
      rects: {
        header: [12, 12, 364, 221],
        footer: [12, 318, 700, 336],
        "#minimap": [233, 23, 353, 143],
        "#notices": [12, 229, 250, 301],
        ".touch-top": [490, 89, 738, 137],
        ".touch-arc:not([hidden])": [487, 188, 738, 328],
      },
    });
    expect(measureSpace(document)).toMatchObject({
      above: [box([12, 12, 364, 221]), box([12, 229, 250, 301])],
      below: [box([12, 318, 700, 336])],
      buttons: box([490, 89, 738, 137]),
      pedals: box([487, 188, 738, 328]),
    });
  });
});

describe("the speedometer and the text size (REQ-072)", () => {
  it("grows with the text, placed as on a window that much smaller", () => {
    const { speedometer, element } = page({ rects: {}, textScale: () => 2 });
    speedometer.update(frame(gauge(50)));
    // As in a window of 640 x 360, beside the middle third of it (REQ-079).
    expect(element.style).toEqual({
      left: "870px",
      top: "312px",
      width: "382px",
      height: "382px",
    });
    expect(speedometer.state.place).toEqual({
      kind: "full",
      left: 870,
      top: 312,
      width: 382,
      height: 382,
    });
  });

  it("measures the parts in its own units and keeps clear of the FPS box", () => {
    const rects = {
      header: [28, 28, 600, 180],
      "#fps": [1000, 28, 1252, 180],
      "#notices": [340, 200, 940, 260],
    } as const;
    const { document } = page({ rects });
    const box = (left: number, top: number, right: number, bottom: number) =>
      expect.objectContaining({ left, top, right, bottom }) as unknown;
    const space = measureSpace(document, 2);
    expect(space).toMatchObject({
      width: 640,
      height: 360,
      pad: { top: 14, right: 13.5, bottom: 13, left: 12.5 },
    });

    expect(space?.above).toEqual([
      box(14, 14, 300, 90),
      box(500, 14, 626, 90),
      box(170, 100, 470, 130),
    ]);
  });
});
