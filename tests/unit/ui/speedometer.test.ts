// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-064, A-63: the speedometer on the page: when it shows, what it writes and what it measures.
import { describe, expect, it } from "vitest";
import { ODOMETER_STORAGE_KEY } from "../../../src/ui/odometer";
import { LIVE_PARTS, livePart, type LivePart } from "../../../src/ui/speedoFace";
import { PLANE_SCALE, vehicleScale, type Gauge } from "../../../src/ui/speedoGauge";
import { createSpeedometer, measureSpace } from "../../../src/ui/speedometer";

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

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  querySelector(selector: string) {
    if (this.drawn !== this.innerHTML) this.parts.clear();
    this.drawn = this.innerHTML;
    if (!this.innerHTML.includes(selector.slice(1, -1))) return null;
    const known = this.parts.get(selector) ?? new Node();
    this.parts.set(selector, known);
    return known;
  }
}

function page(
  start: {
    size?: [number, number];
    rects?: Record<string, Rect>;
    touch?: boolean;
    textScale?: () => number;
  } = {},
) {
  const rects = new Map(
    Object.entries(start.rects ?? { header: [28, 28, 817, 178], footer: [28, 652, 841, 692] }),
  );
  const classes = new Set(start.touch ? ["touch-active"] : []);
  const listeners = new Map<string, () => void>();
  const added: Node[] = [];
  const [innerWidth, innerHeight] = start.size ?? [1280, 720];
  const view = {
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
  let measured = 0;
  const document = {
    defaultView: view,
    body: {
      append: (node: Node) => added.push(node),
      classList: {
        contains: (name: string) => classes.has(name),
        toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
      },
    },
    createElement: () => new Node(),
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
  );
  const [element] = added;
  if (!element) throw new Error("no speedometer");
  return {
    ...{ speedometer, element, rects, classes, listeners, view, values },
    document: document as unknown as Document,
    measured: () => measured,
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
    expect(shown()).toEqual({ needle: "0deg", speed: "90" });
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
    rects.set("footer", [28, 186, 1252, 692]);
    rects.set("header", [28, 28, 1252, 178]);
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(true);
    expect(classes.has("speedometer-shown")).toBe(false);
    expect(speedometer.state.place).toBeUndefined();
    // Room for the number only.
    rects.set("footer", [28, 250, 1252, 692]);
    speedometer.update(frame(gauge(55), { seconds: 0.2 }));
    expect(element.attributes.get("data-kind")).toBe("compact");
    expect(shown()).toMatchObject({ arc: "25 100", speed: "55" });
  });

  it("is hidden while the big map is open, which covers the whole window (REQ-063)", () => {
    const { speedometer, rects, element, classes } = page();
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(false);
    rects.set("dialog.map[open]", [12, 12, 1268, 708]);
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(true);
    expect(classes.has("speedometer-shown")).toBe(false);
    expect(speedometer.state.place).toBeUndefined();
    // Also beside a map that leaves room at its side, as in a very wide window.
    rects.set("dialog.map[open]", [12, 12, 700, 708]);
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(true);
    rects.delete("dialog.map[open]");
    speedometer.update(frame(gauge(50)));
    expect(element.hidden).toBe(false);
    expect(speedometer.state.speed).toBe(50);
  });

  it("follows the other parts and the window in the next frame, and measures only while it shows", () => {
    const { speedometer, rects, view, measured, element } = page();
    speedometer.update(frame(gauge(50)));
    rects.set("#minimap", [1053, 494, 1253, 694]);
    speedometer.update(frame(gauge(50), { seconds: 0 }));
    expect(element.style.top).toBe("286px");
    view.innerWidth = 1300;
    speedometer.update(frame(gauge(50), { seconds: 0 }));
    expect(element.style.left).toBe("1073px");
    expect(measured()).toBe(3);
    speedometer.update(frame(undefined));
    speedometer.update(frame(gauge(50), { on: false }));
    expect(measured()).toBe(3);
  });
});

describe("measureSpace (REQ-064)", () => {
  const box = ([left, top, right, bottom]: Rect) =>
    expect.objectContaining({ left, top, right, bottom }) as unknown;

  it("takes the shown parts of a desktop and room for the banner while it is empty", () => {
    const { document } = page({
      rects: {
        header: [28, 28, 817, 178],
        footer: [28, 652, 841, 692],
        "#mission": [29, 185, 365, 262],
        "#minimap": [1052, 492, 1252, 692],
        "#mission-result": [0, 0, 0, 0],
        "#speed-trap-notice": [540, 130, 740, 180],
        "#police-banner": [640, 190, 640, 190],
        ".touch-top": [0, 0, 0, 0],
      },
    });
    expect(measureSpace(document)).toEqual({
      width: 1280,
      height: 720,
      pad: { top: 28, right: 27, bottom: 26, left: 25 },
      above: [
        box([28, 28, 817, 178]),
        box([29, 185, 365, 262]),
        box([540, 130, 740, 180]),
        box([490, 190, 790, 242]),
      ],
      below: [box([28, 652, 841, 692]), box([1052, 492, 1252, 692])],
    });
  });

  it("keeps the same room for the banner of a chase and of an arrest while it shows", () => {
    // The boxes of "Polizei: Bitte anhalten!" and "Polizei: Angehalten!" (REQ-051, REQ-061).
    for (const [left, right] of [
      [508, 772],
      [521, 759],
    ] as const) {
      const { document } = page({
        rects: { header: [28, 28, 817, 178], "#police-banner": [left, 190, right, 241] },
      });
      expect(measureSpace(document)?.above).toEqual([
        box([28, 28, 817, 178]),
        box([490, 190, 790, 242]),
      ]);
    }
  });

  it("takes the minimap, which turns inside its own square (REQ-062), and has no place beside the big map (REQ-063)", () => {
    const rects = { "#minimap": [1052, 492, 1252, 692] } as const;
    expect(measureSpace(page({ rects }).document)?.below).toEqual([box([1052, 492, 1252, 692])]);
    const open = page({ rects: { ...rects, "dialog.map[open]": [12, 12, 1268, 708] } });
    expect(measureSpace(open.document)).toBeUndefined();
  });

  it("takes the buttons and the pedals of a touch screen; the banner is at the left edge", () => {
    const { document } = page({
      touch: true,
      size: [750, 340],
      rects: {
        header: [12, 12, 364, 221],
        footer: [380, 12, 664, 77],
        "#minimap": [233, 23, 353, 143],
        "#police-banner": [12, 229, 12, 229],
        ".touch-top": [490, 89, 738, 137],
        ".touch-arc:not([hidden])": [487, 188, 738, 328],
      },
    });
    expect(measureSpace(document)).toMatchObject({
      above: [box([12, 12, 364, 221]), box([12, 229, 312, 281]), box([380, 12, 664, 77])],
      below: [],
      buttons: box([490, 89, 738, 137]),
      pedals: box([487, 188, 738, 328]),
    });
  });
});

describe("the speedometer and the text size (REQ-072)", () => {
  it("grows with the text, placed as on a window that much smaller", () => {
    const { speedometer, element } = page({ rects: {}, textScale: () => 2 });
    speedometer.update(frame(gauge(50)));
    expect(element.style).toEqual({
      left: "852px",
      top: "294px",
      width: "400px",
      height: "400px",
    });
    expect(speedometer.state.place).toEqual({
      kind: "full",
      left: 852,
      top: 294,
      width: 400,
      height: 400,
    });
  });

  it("measures the parts in its own units and keeps clear of the FPS box", () => {
    const rects = {
      header: [28, 28, 600, 180],
      "#fps": [1000, 28, 1252, 180],
      "#police-banner": [440, 200, 840, 260],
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
    // The banner keeps room for its text at this size, too: 300 by 52 units.
    expect(space?.above).toEqual([
      box(14, 14, 300, 90),
      box(500, 14, 626, 90),
      box(170, 100, 470, 152),
    ]);
  });
});
