// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063, REQ-054: what the marks on both maps look like: their edge, size, form and colours.
import { describe, expect, it } from "vitest";
import {
  EDGE_WIDTH,
  OWN_GOAL,
  PLACE,
  POLICE,
  RACE,
  STOP,
  createMarkPen,
  plateSize,
  routeColour,
  stopSize,
  type MarkPen,
} from "../../../src/map/markPen";
import { PLACE_KINDS } from "../../../src/missions/places";
import { CAR, ERRAND, OUTLINE, PLAYER, STREET, TEXT } from "../../../src/ui/mapInk";

type Line = readonly [name: string, ...values: unknown[]];

/** Draws with a pen on a canvas that writes down each call with its ink. */
function drawn(
  draw: (pen: MarkPen) => void,
  factor = 1,
  ratio = 1,
  edge?: Parameters<typeof createMarkPen>[3],
): Line[] {
  const lines: Line[] = [];
  const ink: Record<string, unknown> = {};
  const context = new Proxy(ink, {
    get: (_, name: string) => {
      return (...values: unknown[]) => {
        if (name === "stroke") values.push(ink.strokeStyle, ink.lineWidth);
        if (name === "fill") values.push(ink.fillStyle);
        if (name === "fillText") values.push(ink.fillStyle, ink.font);
        lines.push([name, ...values]);
      };
    },
  });
  draw(createMarkPen(context as unknown as CanvasRenderingContext2D, ratio, factor, edge));
  return lines;
}
const only = (lines: readonly Line[], ...names: string[]) =>
  lines.filter(([name]) => names.includes(name));

/** Every mark by its role, drawn at one place. */
const MARKS: Readonly<Record<string, (pen: MarkPen) => void>> = {
  ...Object.fromEntries(PLACE_KINDS.map((kind) => [kind, (pen: MarkPen) => pen.plate(0, 0, kind)])),
  stop: (pen) => pen.stop(0, 0),
  garage: (pen) => pen.garage(0, 0),
  errand: (pen) => pen.goal(0, 0, false),
  own: (pen) => pen.goal(0, 0, true),
  start: (pen) => pen.start(0, 0),
  end: (pen) => pen.end(0, 0),
  race: (pen) => pen.flag(0, 0),
  car: (pen) => pen.car(0, 0, 0),
  police: (pen) => pen.police(0, 0),
  player: (pen) => pen.player(0, 0, 0),
  light: (pen) => pen.light(0, 0),
  // The minimap alone has these.
  arrow: (pen) => pen.arrow(0, 0, 0),
  dot: (pen) => pen.dot(0, 0),
};
const mark = (role: string) => MARKS[role] as (pen: MarkPen) => void;

/** Half of the widest part of the first form of a mark, without its edge. */
function half(role: string, factor = 1): number {
  const lines = drawn(mark(role), factor);
  const path = lines.slice(
    0,
    lines.findIndex(([name]) => name === "stroke"),
  );
  const reach = path.flatMap(([name, ...values]) => {
    const [x, y, width, height] = values as number[] as [number, number, number, number];
    if (name === "arc") return [width];
    if (name === "rect" || name === "roundRect")
      return [-x, -y, x + width, y + height].map(Math.abs);
    return name === "moveTo" || name === "lineTo" ? [Math.abs(x), Math.abs(y)] : [];
  });
  return Math.max(...reach);
}

describe("the edge of the marks", () => {
  it.each(Object.keys(MARKS).filter((role) => role !== "light"))(
    "is a light line, then a dark one, then the fill: %s",
    (role) => {
      const [light, dark, fill] = only(drawn(mark(role)), "stroke", "fill");
      expect(light).toEqual(["stroke", TEXT, EDGE_WIDTH]);
      expect(dark).toEqual(["stroke", OUTLINE, 3]);
      expect(fill?.[0]).toBe("fill");
    },
  );

  it("is one dark line on the many traffic lights, with three lamps inside", () => {
    const [dark, body, ...lamps] = only(drawn(mark("light")), "stroke", "fill");
    expect(dark).toEqual(["stroke", OUTLINE, 3]);
    expect(body).toEqual(["fill", OUTLINE]);
    expect(lamps).toHaveLength(3);
  });

  it("gives each kind of goal its own colour for the way there (REQ-099)", () => {
    expect([{}, { own: true }, { race: true }].map(routeColour)).toEqual([ERRAND, OWN_GOAL, RACE]);
  });

  it("has contrast on streets and on dark ground", () => {
    expect(contrast(OUTLINE, STREET)).toBeGreaterThan(7);
    expect(contrast(TEXT, "#26343a")).toBeGreaterThan(7);
    expect(contrast(TEXT, STOP)).toBeGreaterThan(7);
    expect(contrast(TEXT, POLICE)).toBeGreaterThan(4.5);
    expect(contrast(OUTLINE, PLACE)).toBeGreaterThan(7);
  });
});

describe("the size of the marks", () => {
  it.each([
    // The halves of the sizes in version 0.31.
    ["bakery", 7.5],
    ["car_repair", 7.5],
    ["school", 7.5],
    ["errand", 7],
    ["own", 7],
    ["start", 6],
    ["end", 6],
    ["race", 12],
    ["car", 8],
    ["police", 5],
    ["player", 12],
    ["light", 7],
    // Those of the minimap.
    ["arrow", 6.5],
    ["dot", 4],
  ] as const)("is larger than before, and grows with the factor: %s", (role, before) => {
    expect(half(role)).toBeGreaterThan(before);
    expect(half(role, 1.3)).toBeCloseTo(1.3 * half(role), 9);
  });

  it("draws at the pixels of the screen, turned as the vehicle", () => {
    const turned = (ratio: number, angle: number) =>
      only(
        drawn((pen) => pen.car(30, 40, angle), 1, ratio),
        "setTransform",
      )[0];
    expect(turned(2, 0)).toEqual(["setTransform", 2, 0, -0, 2, 30, 40]);
    const [, ...matrix] = turned(1, Math.PI / 2) ?? [];
    [0, 1, -1, 0, 30, 40].forEach((value, index) => {
      expect(matrix[index]).toBeCloseTo(value, 9);
    });
  });
});

describe("the marks of a crowded view (REQ-063)", () => {
  it("have a thinner edge too, so the whole mark gets smaller", () => {
    expect(only(drawn(mark("bakery"), 0.8), "stroke")).toEqual([
      ["stroke", TEXT, 0.8 * EDGE_WIDTH],
      ["stroke", OUTLINE, 0.8 * 3],
    ]);
    expect(plateSize(0.8)).toBeCloseTo(0.8 * plateSize(1), 9);
    expect(stopSize(0.8)).toBeCloseTo(0.8 * stopSize(1), 9);
    // A larger mark keeps its edge.
    expect(only(drawn(mark("bakery"), 1.3), "stroke")[0]).toEqual(["stroke", TEXT, EDGE_WIDTH]);
    expect(plateSize(1.3)).toBeCloseTo(1.3 * 16 + EDGE_WIDTH, 9);
  });
});

describe("the marks of the minimap (REQ-054)", () => {
  it("have the edge that the map asks for", () => {
    const widths = (role: string) =>
      only(
        drawn((pen) => mark(role)(pen), 1, 1, { light: 4, dark: 2 }),
        "stroke",
      ).map(([, , width]) => width);
    expect(widths("police")).toEqual([4, 2]);
    expect(widths("light")).toEqual([2]);
  });

  it("can be smaller than on the big map, with all their parts", () => {
    const parts = (draw: (pen: MarkPen) => void) =>
      only(drawn(draw), "rect", "arc").map(([, ...values]) => values);
    const scaled = (draw: (pen: MarkPen) => void) =>
      parts(draw).map((values) =>
        values.map((value) => expect.closeTo(0.5 * (value as number), 9) as number),
      );
    expect(parts((pen) => pen.goal(0, 0, true, 0.5))).toEqual(scaled(mark("own")));
    const [disc, bar] = parts((pen) => pen.police(0, 0, 0.5));
    expect(disc?.[2]).toBe(3.5);
    expect(bar).toEqual([-2, -0.75, 4, 1.5]);
  });

  it("have a disc below the letter of north", () => {
    expect(
      only(
        drawn((pen) => pen.north(0, 0, "N")),
        "fill",
        "stroke",
        "fillText",
      ),
    ).toEqual([
      ["fill", OUTLINE],
      ["fillText", "N", 0, 0.5, TEXT, "700 12px system-ui, sans-serif"],
    ]);
  });
});

describe("the form of the marks", () => {
  it("differs for each role, also without colour", () => {
    const shapes = Object.keys(MARKS).map((role) =>
      JSON.stringify(
        drawn(mark(role)).filter(([name]) => !["stroke", "fill", "setTransform"].includes(name)),
      ),
    );
    expect(new Set(shapes).size).toBe(shapes.length);
  });

  it("has the letter of the kind in the middle, smaller when there are two", () => {
    const written = (role: string, factor = 1) => only(drawn(mark(role), factor), "fillText")[0];
    expect(written("bakery")).toEqual([
      ...["fillText", "B", 0, 0.5, OUTLINE, "700 11px system-ui, sans-serif"],
    ]);
    expect(written("bakery", 1.3)?.[5]).toBe("700 14.3px system-ui, sans-serif");
    expect(written("school")).toEqual([
      ...["fillText", "Sc", 0, 1.5, OUTLINE, "700 9px system-ui, sans-serif"],
    ]);
    expect(written("stop")).toEqual([
      ...["fillText", "H", 0, 0.5, TEXT, "700 9px system-ui, sans-serif"],
    ]);
    // The tank garage (REQ-105) has a light letter on a dark plate.
    expect(written("garage")).toEqual([
      ...["fillText", "T", 0, 0.5, TEXT, "700 11px system-ui, sans-serif"],
    ]);
  });

  it("is a house for a school and has six corners for a car repair", () => {
    expect(only(drawn(mark("bakery")), "roundRect")).toHaveLength(1);
    expect(only(drawn(mark("school")), "moveTo", "lineTo")).toHaveLength(5);
    expect(only(drawn(mark("car_repair")), "moveTo", "lineTo")).toHaveLength(6);
  });

  it("is a full diamond for the errand, and one with a hole for the own goal", () => {
    const rects = (role: string) => only(drawn(mark(role)), "rect").map(([, ...values]) => values);
    expect(rects("errand")).toEqual([[-10, -10, 20, 20]]);
    // The inner square runs the other way round, so it stays empty.
    expect(rects("own")).toEqual([
      [-10, -10, 20, 20],
      [4.5, -4.5, -9, 9],
    ]);
  });
});

describe("the line to the true place", () => {
  it("goes from the plate to a dot, light on dark", () => {
    const lines = drawn((pen) => pen.leader(10, 20, 30, 40), 1, 2);
    expect(only(lines, "setTransform")[0]).toEqual(["setTransform", 2, 0, 0, 2, 0, 0]);
    expect(only(lines, "moveTo", "lineTo")).toEqual([
      ["moveTo", 5, 10],
      ["lineTo", 15, 20],
    ]);
    expect(only(lines, "stroke", "arc", "fill")).toEqual([
      ["stroke", OUTLINE, 3],
      ["stroke", TEXT, 1.25],
      ["arc", 5, 10, 2.5, 0, 2 * Math.PI],
      ["stroke", OUTLINE, 2],
      ["fill", TEXT],
    ]);
  });
});

// How people see the colours: normal sight and three kinds of colour blindness (Machado 2009).
const SIGHTS = {
  normal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [
    ...[0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216],
    ...[-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    ...[0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413],
    ...[-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    ...[1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602],
    ...[0.004733, 0.691367, 0.3039],
  ],
};
type Triple = [number, number, number];
const linear = (colour: string) =>
  [1, 3, 5].map((at) => {
    const share = parseInt(colour.slice(at, at + 2), 16) / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as Triple;
const times = (matrix: readonly number[], [r, g, b]: Triple) =>
  [0, 3, 6].map(
    (row) =>
      (matrix[row] as number) * r +
      (matrix[row + 1] as number) * g +
      (matrix[row + 2] as number) * b,
  ) as Triple;
function contrast(one: string, other: string): number {
  const [low, high] = [one, other]
    .map((colour) => times([0.2126, 0.7152, 0.0722, 0, 0, 0, 0, 0, 0], linear(colour))[0])
    .sort((a, b) => a - b) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
/** The colour in OKLab × 100 (Ottosson 2020), as an eye of this kind sees it. */
function seen(colour: string, sight: readonly number[]): Triple {
  const light = times(sight, linear(colour)).map((share) => Math.min(Math.max(share, 0), 1));
  const cones = times(
    [
      ...[0.4122214708, 0.5363325363, 0.0514459929, 0.2119034982, 0.6806995451, 0.1073969566],
      ...[0.0883024619, 0.2817188376, 0.6299787005],
    ],
    light as Triple,
  ).map((cone) => 100 * Math.cbrt(cone));
  return times(
    [
      ...[0.2104542553, 0.793617785, -0.0040720468, 1.9779984951, -2.428592205, 0.4505937099],
      ...[0.0259040371, 0.7827717662, -0.808675766],
    ],
    cones as Triple,
  );
}

describe("the colours of the marks", () => {
  it.each(Object.entries(SIGHTS))("can be told apart in %s", (_, sight) => {
    const colours = [POLICE, OWN_GOAL, PLACE, STOP, ERRAND, CAR, PLAYER].map((c) => seen(c, sight));
    const gaps = colours.flatMap((one, index) =>
      colours.slice(index + 1).map((two) => Math.hypot(...one.map((v, k) => v - (two[k] ?? 0)))),
    );
    expect(Math.min(...gaps)).toBeGreaterThan(9);
  });
});
