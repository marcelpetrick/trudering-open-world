// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-064, A-63: the place of the speedometer. The boxes are those of the game, measured in
// Chromium on 2026-12-23 at each window size.
import { describe, expect, it } from "vitest";
import {
  BAR,
  COMPACT,
  GAP,
  placeDial,
  type DialSpace,
  type Place,
} from "../../../src/ui/speedoLayout";

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});
const pad = (all: number) => ({ top: all, right: all, bottom: all, left: all });
const boxOf = ({ left, top, width, height }: Place) => box(left, top, left + width, top + height);

type Boxes = DialSpace["above"];
function expectClear(space: DialSpace, place: Place) {
  const own = boxOf(place);
  expect(own.left).toBeGreaterThanOrEqual(space.pad.left);
  expect(own.top).toBeGreaterThanOrEqual(space.pad.top);
  expect(own.right).toBeLessThanOrEqual(space.width - space.pad.right);
  expect(own.bottom).toBeLessThanOrEqual(space.height - space.pad.bottom);
  const boxes: Boxes[number][] = [
    ...space.above,
    ...space.below,
    ...(space.pedals ? [space.pedals] : []),
    ...(space.buttons ? [space.buttons] : []),
  ];
  // REQ-079: the middle third belongs to the picture.
  const { width, height } = space;
  boxes.push(box(width / 3, height / 3, (2 * width) / 3, (2 * height) / 3));
  for (const other of boxes) {
    const apart =
      own.right <= other.left ||
      own.left >= other.right ||
      own.bottom <= other.top ||
      own.top >= other.bottom;
    expect(apart, JSON.stringify([own, other])).toBe(true);
  }
}

const desktop = (over: Partial<DialSpace> = {}): DialSpace => ({
  width: 1280,
  height: 720,
  pad: pad(28),
  // The HUD box, the errand and the banner.
  above: [box(28, 28, 817, 178), box(29, 185, 365, 262), box(508, 190, 772, 241)],
  // The credit and the minimap.
  below: [box(28, 652, 841, 692), box(1052, 492, 1252, 692)],
  ...over,
});

describe("the place on a desktop (REQ-064)", () => {
  it("keeps out of the middle of a narrow window (REQ-079)", () => {
    const space = desktop({
      width: 640,
      height: 480,
      pad: pad(19),
      above: [box(19, 19, 163, 170)],
      below: [box(427, 267, 621, 461)],
    });
    // Three steps beside the middle, which ends at 427.
    expect(placeDial(space)).toEqual({ kind: "full", left: 435, top: 73, width: 186, height: 186 });
    expectClear(space, placeDial(space) as Place);
  });

  it("is above the minimap, as wide as the map", () => {
    const space = desktop();
    expect(placeDial(space)).toEqual({
      kind: "full",
      left: 1052,
      top: 284,
      width: 200,
      height: 200,
    });
    expectClear(space, placeDial(space) as Place);
  });

  it("is the corner while the map is off", () => {
    const space = desktop({ below: [box(28, 652, 841, 692)] });
    expect(placeDial(space)).toEqual({
      kind: "full",
      left: 1052,
      top: 492,
      width: 200,
      height: 200,
    });
  });

  it("gets smaller in a window of 800 x 600 and still has the full scale", () => {
    const space = desktop({
      width: 800,
      height: 600,
      pad: pad(24),
      above: [box(24, 24, 776, 192), box(25, 199, 241, 295), box(268, 200, 532, 251)],
      below: [box(24, 519, 549, 576), box(576, 376, 776, 576)],
    });
    expect(placeDial(space)).toEqual({
      kind: "full",
      left: 608,
      top: 200,
      width: 168,
      height: 168,
    });
    expectClear(space, placeDial(space) as Place);
  });

  it("stands above the credit where that reaches into its column", () => {
    const space = desktop({
      width: 800,
      height: 600,
      pad: pad(24),
      above: [box(24, 24, 776, 192)],
      below: [box(24, 519, 776, 576)],
    });
    const place = placeDial(space) as Place;
    expect(place).toEqual({ kind: "full", left: 576, top: 311, width: 200, height: 200 });
  });

  it("shrinks to a small dial, to the number, and then goes, as the room gets less", () => {
    const space = (room: number) =>
      desktop({
        above: [box(28, 28, 1252, 178)],
        below: [box(1052, 178 + 2 * GAP + room, 1252, 692)],
      });
    expect(placeDial(space(150))).toMatchObject({ kind: "full", width: 150 });
    expect(placeDial(space(149))).toMatchObject({ kind: "small", width: 149 });
    expect(placeDial(space(110))).toMatchObject({ kind: "small", width: 110 });
    expect(placeDial(space(109))).toMatchObject({ kind: "tiny", width: 109 });
    expect(placeDial(space(84))).toMatchObject({ kind: "tiny", width: 84 });
    expect(placeDial(space(83))).toEqual({
      kind: "compact",
      ...COMPACT,
      left: 1252 - COMPACT.width,
      top: 178 + GAP + 83 - COMPACT.height,
    });
    expect(placeDial(space(48))).toMatchObject({ kind: "compact" });
    expect(placeDial(space(47))).toBeUndefined();
  });
});

const touch = (
  width: number,
  height: number,
  above: Boxes,
  buttons: DialSpace["buttons"],
  pedals: DialSpace["pedals"],
): DialSpace => ({ width, height, pad: pad(12), above, below: [], buttons, pedals });

/** A phone held sideways with the map open and room for the banner at the left edge. */
const sideways = (width: number, height: number, pedals: NonNullable<DialSpace["pedals"]>) =>
  touch(
    width,
    height,
    [box(12, 12, 364, 221), box(380, 12, width - 13, 105), box(12, 229, 312, 281)],
    box(width - 260, 117, width - 12, 165),
    pedals,
  );

/** The dial with its bars: left of it, or above the number alone (gauges.ts). */
function withBars(place: Place, bars: number): Place {
  const { left, top, width, height } = place;
  if (place.kind === "compact") {
    const over = bars * BAR.above;
    return { ...place, top: top - over, height: height + over };
  }
  const beside = bars * BAR.beside;
  return { ...place, left: left - beside, width: width + beside };
}

describe("the room for the bars beside the dial (REQ-084)", () => {
  it("keeps the dial in its place where a wide window has the room", () => {
    const space = desktop();
    for (const bars of [1, 2]) {
      const place = placeDial(space, bars) as Place;
      expect(place).toEqual(placeDial(space));
      expectClear(space, withBars(place, bars));
    }
  });

  it("makes the dial smaller beside the middle of a narrow window", () => {
    const space = desktop({
      ...{ width: 640, height: 480, pad: pad(19) },
      above: [box(19, 19, 163, 170)],
      below: [box(427, 267, 621, 461)],
    });
    // 186 px without a bar.
    expect([1, 2].map((bars) => placeDial(space, bars)?.width)).toEqual([164, 142]);
    for (const bars of [1, 2]) expectClear(space, withBars(placeDial(space, bars) as Place, bars));
  });

  it("stands above the number alone, on a phone held sideways and beside the round buttons", () => {
    const phone = sideways(750, 340, box(487, 188, 738, 328));
    const flat = placeDial(phone, 2) as Place;
    // Two bars and the number have exactly the room below the middle, which ends at 226.
    expect(flat).toEqual(placeDial(phone));
    expect(withBars(flat, 2)).toMatchObject({ top: 256, height: 72 });
    expectClear(phone, withBars(flat, 2));
    const upright = touch(
      360,
      640,
      [box(12, 12, 348, 239)],
      box(100, 331, 348, 379),
      box(165, 420, 348, 628),
    );
    expect(placeDial(upright, 1)).toEqual({ kind: "compact", left: 12, top: 343, ...COMPACT });
    expectClear(upright, withBars(placeDial(upright, 1) as Place, 1));
  });

  it("hides the number where the bars above it would cover something", () => {
    const room = (height: number) =>
      desktop({
        above: [box(28, 28, 1252, 178)],
        below: [box(1052, 178 + 2 * GAP + height, 1252, 692)],
      });
    expect(placeDial(room(60), 1)).toMatchObject({ kind: "compact" });
    expect(placeDial(room(59), 1)).toBeUndefined();
    expect(placeDial(room(71), 1)).toMatchObject({ kind: "compact" });
    expect(placeDial(room(71), 2)).toBeUndefined();
  });
});

describe("the place on touch screens (REQ-064)", () => {
  it("is above the pedals on a long phone and on a tablet, also with the map open", () => {
    const phone = touch(
      390,
      844,
      [box(12, 12, 364, 221), box(12, 237, 378, 301), box(83, 365, 307, 417)],
      box(130, 313, 378, 361),
      box(195, 624, 378, 832),
    );
    expect(placeDial(phone)).toEqual({
      kind: "small",
      left: 268,
      top: 506,
      width: 110,
      height: 110,
    });
    expectClear(phone, placeDial(phone) as Place);
    const tablet = touch(
      834,
      1194,
      [box(12, 12, 364, 221), box(12, 237, 720, 273), box(285, 337, 549, 388)],
      box(574, 285, 822, 333),
      box(639, 974, 822, 1182),
    );
    expect(placeDial(tablet)).toEqual({
      kind: "full",
      left: 622,
      top: 766,
      width: 200,
      height: 200,
    });
    expectClear(tablet, placeDial(tablet) as Place);
  });

  it("is left of the pedals on a wide phone held sideways, beside the vehicle in the middle", () => {
    for (const [width, height, pedals, size] of [
      [844, 390, box(581, 238, 832, 378), 110],
      [915, 412, box(652, 260, 903, 400), 117],
    ] as const) {
      const space = sideways(width, height, pedals);
      const place = placeDial(space) as Place;
      expect(place, `${width} x ${height}`).toEqual({
        kind: "small",
        left: pedals.left - GAP - size,
        top: height - 12 - size,
        width: size,
        height: size,
      });
      expectClear(space, place);
      expect(place.left).toBeGreaterThanOrEqual(width / 2 + height / 10);
    }
  });

  it("is only the number in the same place on a narrower phone held sideways", () => {
    for (const [width, height, pedals] of [
      [750, 340, box(487, 188, 738, 328)],
      [667, 375, box(420, 223, 655, 363)],
      [640, 360, box(393, 208, 628, 348)],
    ] as const) {
      const space = sideways(width, height, pedals);
      const place = placeDial(space) as Place;
      expect(place, `${width} x ${height}`).toEqual({
        kind: "compact",
        left: pedals.left - GAP - COMPACT.width,
        top: height - 12 - COMPACT.height,
        ...COMPACT,
      });
      expectClear(space, place);
      // The stick never leaves the left 45 % of the screen.
      expect(place.left).toBeGreaterThanOrEqual(width * 0.45);
    }
  });

  it("is only the number, left of the round buttons, on a short upright phone", () => {
    const space = touch(
      360,
      640,
      [box(12, 12, 348, 239), box(12, 255, 348, 319), box(68, 383, 292, 435)],
      box(100, 331, 348, 379),
      box(165, 420, 348, 628),
    );
    expect(placeDial(space)).toEqual({ kind: "compact", left: 12, top: 331, ...COMPACT });
    expectClear(space, placeDial(space) as Place);
  });

  it("stands above the credit at the foot of the screen, and never in the middle of it (REQ-079)", () => {
    const foot = box(12, 368, 800, 386);
    const { above, buttons, pedals } = sideways(844, 390, box(581, 220, 832, 360));
    const space: DialSpace = {
      ...{ width: 844, height: 390, pad: pad(12), above, buttons, pedals },
      below: [foot],
    };
    const place = placeDial(space) as Place;
    // Between the middle, which ends at 260, and the credit.
    expect(place).toEqual({ kind: "tiny", left: 481, top: 268, width: 92, height: 92 });
    expectClear(space, place);
  });

  it("goes where even the number would cover something", () => {
    // An old phone 320 px wide with the errand button.
    const narrow = touch(
      320,
      568,
      [box(12, 12, 308, 221), box(12, 237, 308, 301), box(48, 365, 272, 417)],
      box(60, 313, 308, 361),
      box(125, 348, 308, 556),
    );
    expect(placeDial(narrow)).toBeUndefined();
    // Without that button there is room again.
    expect(placeDial({ ...narrow, buttons: box(140, 313, 308, 361) })).toMatchObject({
      kind: "compact",
      left: 12,
      top: 313,
    });
    // A short one held sideways: the buttons stand beside the HUD box.
    const short = touch(
      568,
      320,
      [box(12, 12, 364, 221), box(380, 12, 556, 119), box(12, 229, 276, 281)],
      box(308, 233, 556, 281),
      box(321, 168, 556, 308),
    );
    expect(placeDial(short)).toBeUndefined();
  });
});
