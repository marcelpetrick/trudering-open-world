// SPDX-License-Identifier: GPL-3.0-or-later
// A sign at every shop, workshop and school (REQ-050): its kind in German and its name from the
// map, as plain text. All signs are one mesh with one texture, so they cost one draw call.
import {
  CanvasTexture,
  Color,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type BufferGeometry,
} from "three";
import { splitInTwo } from "../signs/layout";
import { MeshBuilder, yawFor, type Rgb, type Vec3 } from "../street/geometry";
import type { Place, PlaceKind, Spot } from "./places";
import { wallTop } from "./wallTop";

/** Metres; the height is that of the middle of a sign above the ground, on a wall that is high enough. */
export const SIGN_SIZE = { width: 3.2, height: 0.9 } as const;
export const SIGN_HEIGHT = 2.8;
const DEPTH = 0.12;
/** The gap to the wall, and between the box and its printed face (m). */
const GAP = 0.03;
const FACE = 0.01;
/** A sign keeps this far from a corner of its house and below the top of its wall (m). */
const CORNER_GAP = 0.1;
/** The wall is looked up in steps of this length, this far behind and before its front (m). */
const WALL_STEP = 0.05;
const WALL_DEPTH = 0.1;

/** One sign in the texture, in pixels. */
export const SIGN_CELL = { width: 512, height: 144 } as const;
const COLUMNS = 2;
/** A white strip at the bottom of the texture: the sides of the boxes take their colour from it. */
const STRIP = 16;
const MARGIN = 24;
const MAX_FONT = 64;
/** A name that needs a smaller font than this breaks into two lines, if it can. */
const TWO_LINE_FONT = 40;
const KIND_LINE = { font: 34, y: 30 } as const;
/** The middle of a one-line name, and the middles of two lines, in pixels from the top. */
const NAME_LINES = { 1: [92], 2: [74, 118] } as const;
const FAMILY = "system-ui, sans-serif";

const KINDS: Readonly<Record<PlaceKind, { label: string; colour: string }>> = {
  bakery: { label: "Bäckerei", colour: "#7a4a1c" },
  supermarket: { label: "Supermarkt", colour: "#1f6136" },
  pharmacy: { label: "Apotheke", colour: "#9c1f2b" },
  car_repair: { label: "Autowerkstatt", colour: "#24466f" },
  school: { label: "Schule", colour: "#4a4f55" },
};

/** The part of a 2D canvas context that the signs need. */
export interface SignPainter {
  fillStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: string;
  textBaseline: string;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): { readonly width: number };
}

export interface SignCanvas {
  width: number;
  height: number;
  getContext(type: "2d"): SignPainter | null;
}

export interface ShopSignText {
  readonly lines: readonly string[];
  /** In pixels. */
  readonly font: number;
}

/**
 * Fits a name into a cell; `measure` gives the width of a text in em. A long name first gets a
 * smaller font, then two lines. It is never cut.
 */
export function layoutShopSign(name: string, measure: (text: string) => number): ShopSignText {
  const text = name.normalize("NFC");
  const fit = (lines: readonly string[], largest: number) =>
    Math.min(largest, (SIGN_CELL.width - 2 * MARGIN) / Math.max(...lines.map(measure)));
  const font = fit([text], MAX_FONT);
  const lines = font < TWO_LINE_FONT ? splitInTwo(text, measure) : [text];
  return { lines, font: lines.length === 1 ? font : fit(lines, TWO_LINE_FONT) };
}

/** The texture size and the top left corner of each cell. */
export function signCells(count: number) {
  const cells = Array.from({ length: count }, (_, index) => ({
    x: (index % COLUMNS) * SIGN_CELL.width,
    y: Math.floor(index / COLUMNS) * SIGN_CELL.height,
  }));
  return {
    width: COLUMNS * SIGN_CELL.width,
    height: Math.ceil(count / COLUMNS) * SIGN_CELL.height + STRIP,
    cells,
  };
}

function paintSign(context: SignPainter, { kind, name }: Place, x: number, y: number) {
  const { label, colour } = KINDS[kind];
  const middle = x + SIGN_CELL.width / 2;
  const room = SIGN_CELL.width - 2 * MARGIN;
  context.fillStyle = colour;
  context.fillRect(x, y, SIGN_CELL.width, SIGN_CELL.height);
  context.fillStyle = "#ffffff";
  context.font = `600 ${KIND_LINE.font}px ${FAMILY}`;
  context.fillText(label, middle, y + KIND_LINE.y, room);
  context.font = `700 100px ${FAMILY}`;
  const { lines, font } = layoutShopSign(name, (text) => context.measureText(text).width / 100);
  context.font = `700 ${font}px ${FAMILY}`;
  const middles = lines.length === 1 ? NAME_LINES[1] : NAME_LINES[2];
  lines.forEach((line, index) => {
    context.fillText(line, middle, y + (middles[index] as number), room);
  });
}

/** True inside the footprint of a house. */
type InHouse = (x: number, z: number) => boolean;

/** The straight wall on one side of a spot in metres, at most `most`; `side` is 1 or -1. */
function wallBeside(
  { x, z, heading }: Place["sign"],
  side: number,
  most: number,
  inHouse: InHouse,
) {
  const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
  const steps = Math.round(most / WALL_STEP);
  for (let step = 1; step <= steps; step++) {
    const along = side * step * WALL_STEP;
    const [wallX, wallZ] = [x - along * sin, z + along * cos];
    const behind = inHouse(wallX - WALL_DEPTH * cos, wallZ - WALL_DEPTH * sin);
    const before = inHouse(wallX + WALL_DEPTH * cos, wallZ + WALL_DEPTH * sin);
    if (!behind || before) return (step - 1) * WALL_STEP;
  }
  return most;
}

/**
 * The middle of a sign on its wall. The map gives a spot that can lie 0.75 m from a corner of the
 * house. There the sign moves along the wall until its end is on the wall too, so the text keeps
 * its size. On a wall that is too short it stands in the middle.
 */
function onWall(sign: Place["sign"], inHouse: InHouse): Spot {
  const need = SIGN_SIZE.width / 2 + CORNER_GAP;
  const [left, right] = [-1, 1].map((side) => wallBeside(sign, side, 2 * need, inHouse)) as [
    number,
    number,
  ];
  const [least, most] = [need - left, right - need];
  const move = least > most ? (least + most) / 2 : Math.min(Math.max(0, least), most);
  return { x: sign.x - move * Math.sin(sign.heading), z: sign.z + move * Math.cos(sign.heading) };
}

export interface ShopSignOptions {
  readonly heightAt: (x: number, z: number) => number;
  readonly inHouse: InHouse;
  /** The houses as plain triangles in world space: a sign hangs lower on a low wall. */
  readonly houses: readonly BufferGeometry[];
  readonly canvas: SignCanvas;
  readonly anisotropy: number;
}

export function createShopSigns(
  places: readonly Place[],
  { heightAt, inHouse, houses, canvas, anisotropy }: ShopSignOptions,
): Mesh {
  const { width, height, cells } = signCells(places.length);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The shop signs need a 2D canvas.");
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#ffffff";
  context.fillRect(0, height - STRIP, width, STRIP);

  const builder = new MeshBuilder();
  const { width: wide, height: high } = SIGN_SIZE;
  cells.forEach(({ x, y }, index) => {
    const place = places[index] as Place;
    paintSign(context, place, x, y);
    const { heading } = place.sign;
    const spot = onWall(place.sign, inHouse);
    const middle = Math.min(
      heightAt(spot.x, spot.z) + SIGN_HEIGHT,
      wallTop(houses, { ...spot, heading }, wide) - CORNER_GAP - high / 2,
    );
    const before = (metres: number): Vec3 => [
      spot.x + metres * Math.cos(heading),
      middle,
      spot.z + metres * Math.sin(heading),
    ];
    const side = new Color(KINDS[place.kind].colour).toArray() as unknown as Rgb;
    builder.box(before(GAP + DEPTH / 2), [wide, high, DEPTH], yawFor(heading), side, [
      "front",
      "back",
    ]);
    builder.quad(
      before(GAP + DEPTH + FACE),
      heading,
      [wide, high],
      [
        x / width,
        1 - (y + SIGN_CELL.height) / height,
        SIGN_CELL.width / width,
        SIGN_CELL.height / height,
      ],
    );
  });

  const map = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = anisotropy;
  const mesh = new Mesh(
    builder.geometry(),
    new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.7 }),
  );
  mesh.name = "Shop signs";
  mesh.receiveShadow = true;
  return mesh;
}
