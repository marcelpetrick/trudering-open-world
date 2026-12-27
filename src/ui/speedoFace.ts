// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The picture of the speedometer (REQ-064, A-63) as SVG text. The game makes it once per scale and
 * form. After that it changes only the live parts. The colours are in speedometer.css.
 */
import { say } from "../text/language";
import { SWEEP, dialAngle, dialMarks, type DialScale } from "./speedoGauge";
import { COMPACT, type DialKind } from "./speedoLayout";

/** The parts that change while driving; the airplane and the smaller forms leave some out. */
export const LIVE_PARTS = [
  "needle",
  "speed",
  "gear",
  "engine",
  "total",
  "trip",
  /** The speed as an arc, in the compact form only. */
  "arc",
] as const;
export type LivePart = (typeof LIVE_PARTS)[number];

/** The selector of a live part. */
export const livePart = (part: LivePart) => `[data-live="${part}"]`;

/** The dial is drawn in a square of 200 units around this middle. */
const MIDDLE = 100;
/** Distances from the middle: the ring of the engine speed, the marks and their numbers. */
const ENGINE_RING = 94;
const MARK_OUTER = 87;
const MARK_LONG = 75;
const MARK_SHORT = 80;

interface Style {
  /** Where the numbers stand: at every `every`-th long mark, `room` degrees apart. */
  readonly numbers?: { readonly every: number; readonly room: number; readonly distance: number };
  /** Distance of the inner end of the needle from the middle. */
  readonly needle: number;
  /** Baselines of the texts below each other. */
  readonly gear: number;
  readonly speed: number;
  readonly unit: number;
  readonly total?: number;
  readonly trip?: number;
}

const STYLES: Readonly<Record<Exclude<DialKind, "compact">, Style>> = {
  full: {
    numbers: { every: 1, room: 15, distance: 64 },
    ...{ needle: 46, gear: 72, speed: 115, unit: 130, total: 163, trip: 178 },
  },
  small: {
    numbers: { every: 2, room: 27, distance: 62 },
    ...{ needle: 48, gear: 72, speed: 116, unit: 136, total: 170 },
  },
  tiny: { needle: 60, gear: 66, speed: 120, unit: 144 },
};

const text = (name: string, x: number, y: number, content = "", live?: LivePart) =>
  `<text class="${name}" x="${x.toFixed(1)}" y="${y.toFixed(1)}"${
    live ? ` data-live="${live}"` : ""
  }>${content}</text>`;

/** The place at a distance from the middle, `angle` degrees clockwise from the top. */
function at(distance: number, angle: number): [x: number, y: number] {
  const turn = (angle * Math.PI) / 180;
  return [MIDDLE + distance * Math.sin(turn), MIDDLE - distance * Math.cos(turn)];
}

const point = (distance: number, angle: number) =>
  at(distance, angle)
    .map((value) => value.toFixed(1))
    .join(" ");

/** A part of an arc whose length counts as 100. */
const dash = (from: number, length: string) =>
  `stroke-dasharray="${length} 100" stroke-dashoffset="${(-from).toFixed(3)}"`;

const svg = (width: number, height: number, content: string, extra = 'class="face"') =>
  `<svg ${extra} viewBox="0 0 ${width} ${height}">${content}</svg>`;

function engineRing({ max, red }: NonNullable<DialScale["engine"]>): string {
  const end = SWEEP / 2;
  const arc = `d="M${point(ENGINE_RING, -end)}A${ENGINE_RING} ${ENGINE_RING} 0 1 1 ${point(ENGINE_RING, end)}" pathLength="100"`;
  const start = (100 * red) / max;
  return (
    `<path class="track" ${arc}/>` +
    `<path class="red" ${arc} ${dash(start, (100 - start).toFixed(3))}/>` +
    `<path class="value" ${arc} stroke-dasharray="0 100" data-live="engine"/>`
  );
}

function dial(style: Style, scale: DialScale): string {
  const { numbers, total, trip } = style;
  const marks = dialMarks(scale, numbers?.every ?? 1, numbers?.room ?? 0);
  const { engine } = scale;
  const face = [
    '<circle class="glass" cx="100" cy="100" r="99"/>',
    engine ? engineRing(engine) : "",
    ...marks.map(({ value, long, red }) => {
      const angle = dialAngle(value, scale.max);
      const end = point(long ? MARK_LONG : MARK_SHORT, angle);
      const name = `mark${long ? " long" : ""}${red ? " limit" : ""}`;
      return `<path class="${name}" d="M${point(MARK_OUTER, angle)}L${end}"/>`;
    }),
  ];
  const texts = [
    ...marks.flatMap(({ value, red, label }) =>
      numbers && label
        ? text(
            `number${red ? " limit" : ""}`,
            ...at(numbers.distance, dialAngle(value, scale.max)),
            String(value),
          )
        : [],
    ),
    engine ? text("gear", MIDDLE, style.gear, "", "gear") : "",
    text("speed", MIDDLE, style.speed, "", "speed"),
    text("unit", MIDDLE, style.unit, say().dial.unit),
    total && !engine ? text("note", MIDDLE, total, say().dial.airspeed) : "",
    total && engine ? text("total", MIDDLE, total, "", "total") : "",
    trip && engine ? text("trip", MIDDLE, trip, "", "trip") : "",
  ];
  const needle = `<path d="M100 11L103 16V${100 - style.needle}H97V16Z"/>`;
  // The needle turns in a layer of its own, so the face is not drawn again. It passes below the
  // numbers, so the one that it points at stays readable.
  return (
    svg(200, 200, face.join("")) +
    svg(200, 200, needle, 'class="needle" data-live="needle"') +
    svg(200, 200, texts.join(""), 'class="texts"')
  );
}

function compact({ max, limit, engine }: DialScale): string {
  const arc = 'd="M3.3 24.9A44 44 0 0 1 72.7 24.9" pathLength="100"';
  const content = [
    `<rect class="glass" x="0.5" y="0.5" width="${COMPACT.width - 1}" height="${COMPACT.height - 1}" rx="10"/>`,
    `<path class="track" ${arc}/>`,
    `<path class="value" ${arc} stroke-dasharray="0 100" data-live="arc"/>`,
    limit === undefined ? "" : `<path class="red" ${arc} ${dash((100 * limit) / max - 1.5, "3")}/>`,
    text("speed", 38, 34, "", "speed"),
    text("unit", 38, 44, say().dial.unit),
    engine ? text("gear", 66, 43, "", "gear") : "",
  ];
  return svg(COMPACT.width, COMPACT.height, content.join(""));
}

export function faceMarkup(kind: DialKind, scale: DialScale): string {
  return kind === "compact" ? compact(scale) : dial(STYLES[kind], scale);
}
