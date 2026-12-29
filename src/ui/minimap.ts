// SPDX-License-Identifier: GPL-3.0-or-later
// The minimap (REQ-054, A-48): the streets around the player. It turns so that the way ahead is up
// (REQ-062), or keeps north up. It has markers for the traffic lights (REQ-021), the player, the car,
// the police cars of a chase (REQ-051, REQ-061) and the way of an errand
// (REQ-050). It is a 2D canvas over the page, so it adds no draw call to the 3D view. The streets are the carriageway triangles
// of the loaded road file; each road tile is drawn once into a bitmap of its own and then only
// copied.
import { createMarkPen, routeColour } from "../map/markPen";
import type { RoadData, RoadMesh } from "../roads/format";
import { inLanguage, say } from "../text/language";
import { context2d, createPen, fillStreets } from "./mapInk";

/** The key that shows or hides the map (A-48). It is not a game key: the game never reads it. */
export const MAP_KEY = "KeyN";
/** Metres from the player to each edge of the map, before the tiles are rounded to pixels. */
export const MAP_RADIUS = 300;
/** Width and height of the map in CSS pixels; a phone shows the same picture smaller. */
export const MAP_SIZE = 200;
/** Sharper bitmaps than this are not visible at this size, but cost memory. */
const MAX_PIXEL_RATIO = 2;
/** Extra pixels around a tile bitmap for the outline of streets that touch the tile edge. */
const MARGIN = 2;
/** Smallest distance of a mark to the edge of the map at the full size of the marks. */
const EDGE = 12;
/** The marks are full on a map of MAP_SIZE pixels and get smaller down to this map of a phone. */
const SMALL_MAP = 120;
const SMALL_MARKS = 0.8;
/** The police and a goal have this share of their size on the big map. */
const POLICE_SHARE = 12 / 14;
const GOAL_SHARE = 13 / 20;
const FLAG_SHARE = 0.8;
/** REQ-062: the turning map has the player this far below its top edge, so more shows ahead. */
const PLAYER_HEIGHT = 0.62;
/** The turning map follows a turn in about this time (s); a jump of the heading becomes a swing. */
const TURN_TIME = 0.15;
/** Below this difference the turn is over (rad), so the map stands still again. */
const TURN_END = 0.002;
/** The turning map draws again after a turn of 1/100 rad: one pixel at its edge. */
const TURN_STEPS = 100;
/** Headings are compared in steps of 1/20 rad (about 3 degrees). */
const HEADING_STEPS = 20;

export interface MapPoint {
  readonly x: number;
  readonly z: number;
}

/** A place in the local frame (x east, z south); the heading points to (sin, cos). */
export interface MapPose extends MapPoint {
  readonly heading: number;
}

/** REQ-050, REQ-063: where an errand or the player's own goal leads. */
export interface MapErrand {
  /** The next checkpoint, or the place where an errand waits. */
  readonly goal: MapPoint;
  /** The way there; the map draws again only for a new array. */
  readonly route: readonly MapPoint[] | undefined;
  /** The place on the way beside the player, before the first point of the route. */
  readonly from?: MapPoint | undefined;
  /** True for the player's own goal. */
  readonly own?: boolean;
  /** REQ-099: true for the next gate of a race. */
  readonly race?: boolean;
}

/** The streets of one road tile: x and z of each triangle corner in metres from its corner. */
export interface StreetTile extends MapPoint {
  readonly triangles: readonly number[];
}

/** A marker on the map; one that lies out of reach stands at the edge (inside is false). */
export interface MapMarker {
  readonly x: number;
  readonly y: number;
  readonly inside: boolean;
}

export interface MinimapState {
  readonly shown: boolean;
  /** The place of the player; undefined before the first update. */
  readonly player: MapPoint | undefined;
  /** The vehicle, in CSS pixels from the top left corner of the map; none while it is impounded. */
  readonly car: MapMarker | undefined;
  /** REQ-051, REQ-061: the police cars during a chase, in the same units. */
  readonly police: readonly MapMarker[];
  /** REQ-050: the goal of an errand, in the same units. */
  readonly goal: MapMarker | undefined;
  /** REQ-062: the heading that is up now; undefined while north is up. */
  readonly up: number | undefined;
  /** REQ-021: junctions with traffic lights on the map as last drawn. */
  readonly lights: number;
  /** Road tiles on the map as last drawn. */
  readonly tiles: number;
  /** Scale of the canvas in its own pixels. */
  readonly pixelsPerMetre: number;
}

export interface MinimapOptions {
  readonly roads: Pick<RoadData, "tileSize" | "meshes">;
  /** The HUD box that holds the map. */
  readonly container: HTMLElement;
  /** The Map button for touch screens goes behind this element. */
  readonly anchor: HTMLElement;
  /** REQ-021: the junctions with traffic lights. */
  readonly lights?: readonly MapPoint[];
  /** Device pixels per CSS pixel now; a zoom of the browser changes them. */
  readonly pixelRatio: () => number;
  /** REQ-072: the factor of the text size option; the map grows with the text. */
  readonly textScale?: () => number;
  readonly shown: boolean;
  /** Tells the width of the canvas on the page in CSS pixels, at once and after each change. */
  readonly watchSide?: (canvas: HTMLCanvasElement, tell: (pixels: number) => void) => void;
  /** REQ-063: a tap on the map; only touch screens send one. */
  onOpen?(): void;
  /** Milliseconds, for the speed of a turn. */
  readonly now?: () => number;
}

export interface Minimap {
  readonly state: MinimapState;
  toggle(): void;
  /**
   * Call it once per drawn frame; it draws only when something on the map moved. `up` is the
   * heading to turn to the top (REQ-062); without it north is up. `flags` are the start lines of the
   * races (REQ-099); one out of reach has no mark.
   */
  update(
    player: MapPose,
    car: MapPose | undefined,
    police?: readonly MapPoint[],
    errand?: MapErrand,
    up?: number,
    flags?: readonly MapPoint[],
  ): void;
}

declare global {
  interface Window {
    /** Read-only view of the minimap for the end-to-end tests; undefined without a map. */
    readonly __minimap?: MinimapState;
  }
}

/**
 * REQ-021: one place per junction with traffic lights: the middle of its signal posts. The
 * junction of each post is that of the traffic (junctionOfSignal in src/npc/lights.ts); a post
 * without one (below 0) has no mark.
 */
export function lightJunctions(
  signals: readonly MapPoint[],
  junctionOf: readonly number[],
): MapPoint[] {
  const junctions = new Map<number, MapPoint[]>();
  signals.forEach((signal, index) => {
    const junction = junctionOf[index] ?? -1;
    if (junction < 0) return;
    const posts = junctions.get(junction);
    if (posts) posts.push(signal);
    else junctions.set(junction, [signal]);
  });
  return [...junctions.values()].map((posts) => ({
    x: posts.reduce((sum, { x }) => sum + x, 0) / posts.length,
    z: posts.reduce((sum, { z }) => sum + z, 0) / posts.length,
  }));
}

/** True for a plain press of N; Ctrl+N and the other shortcuts stay with the browser. */
export function isMinimapToggle(key: {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return key.code === MAP_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}

/**
 * Whether the map shows at the start: on with a mouse or trackpad, off on touch-only devices.
 * The fixed screenshot camera (?view) and the profiling run (?profile) start without it.
 */
export function minimapDefault(search: string, finePointer: boolean): boolean {
  const query = new URLSearchParams(search);
  return finePointer && !query.has("view") && !query.has("profile");
}

/** The carriageways of the road file per tile. Tiles without a street are left out. */
export function streetTiles(meshes: readonly RoadMesh[]): StreetTile[] {
  return meshes.flatMap(({ x, z, material, positions, indices, across }) => {
    if (material !== "asphalt" || !across) return [];
    const triangles: number[] = [];
    for (let t = 0; t < indices.length; t += 3) {
      // Asphalt for walking has the half width 0 (src/roads/format.ts).
      if (across[2 * (indices[t] as number) + 1] === 0) continue;
      for (const vertex of indices.subarray(t, t + 3)) {
        triangles.push(
          (positions[2 * vertex] as number) - x,
          (positions[2 * vertex + 1] as number) - z,
        );
      }
    }
    return triangles.length > 0 ? [{ x, z, triangles }] : [];
  });
}

/** Clockwise turn of an arrow that points up (north), so that it points along the heading. */
export function canvasAngle(heading: number): number {
  return Math.PI - heading;
}

/**
 * Keeps an offset from the player within the limits on both axes, in the same direction. Up and
 * down have limits of their own where the player is not in the middle.
 */
export function edgeMarker(
  x: number,
  y: number,
  limit: number,
  up = limit,
  down = limit,
): MapMarker {
  const height = y < 0 ? up : down;
  const over = Math.max(Math.abs(x) / limit, Math.abs(y) / height);
  return over <= 1 ? { x, y, inside: true } : { x: x / over, y: y / over, inside: false };
}

/** REQ-062: turns a heading towards another one, the short way round and without a jump. */
export function turnTowards(heading: number, wanted: number, seconds: number): number {
  const turn = 2 * Math.PI;
  const far = (((wanted - heading) % turn) + turn) % turn;
  const rest = far > Math.PI ? far - turn : far;
  if (Math.abs(rest) < TURN_END) return wanted;
  return heading + rest * (1 - Math.exp(-seconds / TURN_TIME));
}

/**
 * REQ-054: the size of the marks in units of the map, which shows `side` pixels wide at the usual text
 * size. A phone shows the units smaller, so the marks take more of them there.
 */
export function markSize(side: number): number {
  const share = (side - SMALL_MAP) / (MAP_SIZE - SMALL_MAP);
  const seen = SMALL_MARKS + (1 - SMALL_MARKS) * Math.min(Math.max(share, 0), 1);
  return (seen * MAP_SIZE) / side;
}

/** Mounts the Map button and, while the map is shown, its canvas. */
export function createMinimap(options: MinimapOptions): Minimap {
  const { container, roads } = options;
  const document = container.ownerDocument;
  const textScale = options.textScale ?? (() => 1);
  /** Canvas pixels per unit of the map of MAP_SIZE units, which shows at the text size. */
  const sharpness = () => Math.min(options.pixelRatio() * textScale(), MAX_PIXEL_RATIO);
  let ratio = 0;
  let size = 0;
  let middle = 0;
  let tilePixels = 0;
  let scale = 0;
  /** Sets the sizes of the pictures for this many pixels per unit. */
  function measure(next: number) {
    ratio = next;
    size = Math.round(MAP_SIZE * ratio);
    middle = size / 2;
    // A whole number of pixels per tile: the bitmaps then meet without seams.
    tilePixels = Math.round((roads.tileSize * size) / (2 * MAP_RADIUS));
    scale = tilePixels / roads.tileSize;
  }
  measure(sharpness());
  const tiles = streetTiles(roads.meshes);
  // Places count from the first tile, so the grid may start anywhere.
  const origin: MapPoint = tiles[0] ?? { x: 0, z: 0 };
  const bitmaps = new Map<StreetTile, HTMLCanvasElement>();

  const button = document.createElement("button");
  button.setAttribute("id", "minimap-button");
  button.setAttribute("type", "button");
  options.anchor.after(button);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  canvas.setAttribute("id", "minimap");
  canvas.setAttribute("role", "img");
  canvas.addEventListener("click", () => options.onOpen?.());
  const context = context2d(canvas);
  let pen = createPen(context, ratio);
  /** The width of the canvas on the page, once the page has told it. */
  let told: number | undefined;
  options.watchSide?.(canvas, (pixels) => {
    // Off the page it has no width.
    if (pixels > 0) told = pixels;
  });
  /** The marks are made for a map that shows this wide at the usual text size. */
  let side = MAP_SIZE;
  let marks = markPen();
  function markPen() {
    const pixel = MAP_SIZE / side;
    // One dark and one light pixel stand around each mark.
    return createMarkPen(context, ratio, markSize(side), { light: 4 * pixel, dark: 2 * pixel });
  }

  const now = options.now ?? (() => performance.now());

  let shown = options.shown;
  /** The heading that is up, and when it was set (ms). */
  let up: number | undefined;
  let turnedAt = 0;
  let latest:
    | {
        player: MapPose;
        car: MapPose | undefined;
        police: readonly MapPoint[];
        errand: MapErrand | undefined;
        flags: readonly MapPoint[];
      }
    | undefined;
  let painted = "";
  let paintedRoute: MapErrand["route"];
  let tileCount = 0;
  let lightCount = 0;
  /** The streets around a corner of the tiles, for the turning map (REQ-062). */
  let sheet:
    | { canvas: HTMLCanvasElement; ink: CanvasRenderingContext2D; field: string; tiles: number }
    | undefined;

  function bitmapOf(tile: StreetTile): HTMLCanvasElement {
    const known = bitmaps.get(tile);
    if (known) return known;
    const bitmap = document.createElement("canvas");
    bitmap.width = tilePixels + 2 * MARGIN;
    bitmap.height = bitmap.width;
    const ink = context2d(bitmap);
    ink.setTransform(scale, 0, 0, scale, MARGIN, MARGIN);
    fillStreets(ink, tile.triangles, scale);
    bitmaps.set(tile, bitmap);
    return bitmap;
  }

  /** The height of the player on the map in canvas pixels; from side to side it is the middle. */
  const height = () => (up === undefined ? middle : Math.round(size * PLAYER_HEIGHT));

  /** Clockwise turn of the whole map. */
  const turn = () => (up === undefined ? 0 : up - Math.PI);

  /** An offset in canvas pixels, x east and y south, on the turned map. */
  function turned(x: number, y: number): readonly [x: number, y: number] {
    if (up === undefined) return [x, y];
    const [cos, sin] = [Math.cos(turn()), Math.sin(turn())];
    return [x * cos - y * sin, x * sin + y * cos];
  }

  /** Canvas pixels from the player to a place. */
  const offset = (player: MapPose, { x, z }: MapPoint) =>
    turned((x - player.x) * scale, (z - player.z) * scale);

  /** The place on the canvas for an offset from the player, held off the edge by some units. */
  function onMap([x, y]: readonly [number, number], edge: number): MapMarker {
    const gap = edge * ratio;
    const marker = edgeMarker(x, y, middle - gap, height() - gap, size - height() - gap);
    return { x: middle + marker.x, y: height() + marker.y, inside: marker.inside };
  }

  const carMarker = (player: MapPose, car: MapPoint) =>
    onMap(offset(player, car), EDGE * markSize(side));

  /** Turns what is drawn next about the player, as if they stood in the middle of the canvas. */
  function turnCanvas() {
    const [x, y] = turned(middle, middle);
    const [cos, sin] = [Math.cos(turn()), Math.sin(turn())];
    context.setTransform(cos, sin, -sin, cos, middle - x, height() - y);
  }

  /** Draws the way of an errand with a dark outline, below the markers. */
  function drawRoute(player: MapPose, errand: MapErrand) {
    const { from, route = [] } = errand;
    turnCanvas();
    pen.route(
      (from ? [from, ...route] : route).map(({ x, z }) => [
        middle + (x - player.x) * scale,
        middle + (z - player.z) * scale,
      ]),
      routeColour(errand),
    );
  }

  /** Clears a square canvas and copies the tiles in reach to it; the first tile lies at x, y. */
  function copyTiles(to: CanvasRenderingContext2D, side: number, x: number, y: number): number {
    to.clearRect(0, 0, side, side);
    let count = 0;
    for (const tile of tiles) {
      const left = x + Math.round((tile.x - origin.x) / roads.tileSize) * tilePixels;
      const top = y + Math.round((tile.z - origin.z) / roads.tileSize) * tilePixels;
      if (Math.max(left, top) >= side || Math.min(left, top) + tilePixels <= 0) continue;
      to.drawImage(bitmapOf(tile), left - MARGIN, top - MARGIN);
      count += 1;
    }
    return count;
  }

  /**
   * REQ-062: one sheet costs far less to turn than its tiles one by one (docs/perf.md).
   * It has room for every heading, and is put together again only when another corner of the tiles
   * is the nearest one.
   */
  function drawSheet(left: number, top: number) {
    const reach = Math.ceil(Math.hypot(middle, height()) / tilePixels + 0.5) * tilePixels;
    const x = Math.round(left / tilePixels) * tilePixels - reach;
    const y = Math.round(top / tilePixels) * tilePixels - reach;
    if (!sheet) {
      const canvas = document.createElement("canvas");
      canvas.width = 2 * reach;
      canvas.height = canvas.width;
      sheet = { canvas, ink: context2d(canvas), field: "", tiles: 0 };
    }
    const field = `${x} ${y}`;
    if (sheet.field !== field) {
      sheet.field = field;
      sheet.tiles = copyTiles(sheet.ink, 2 * reach, -x, -y);
    }
    tileCount = sheet.tiles;
    context.clearRect(0, 0, size, size);
    turnCanvas();
    context.drawImage(sheet.canvas, middle + x - left, middle + y - top);
  }

  /** Makes the marks again when the map shows at another size. */
  function fitMarks() {
    const next = told === undefined ? MAP_SIZE : told / textScale();
    if (next === side) return;
    side = next;
    marks = markPen();
    painted = "";
  }

  /** Makes all pictures again when the text size or the pixels of the screen have changed. */
  function fit() {
    fitMarks();
    const next = sharpness();
    if (next === ratio) return;
    measure(next);
    canvas.width = size;
    canvas.height = size;
    pen = createPen(context, ratio);
    marks = markPen();
    bitmaps.clear();
    sheet = undefined;
    painted = "";
  }

  function paint() {
    fit();
    if (!latest || !shown) return;
    const { player, car, police, errand, flags } = latest;
    // Whole pixels keep the streets sharp with north up; on the turning map half ones move calmer.
    const steps = up === undefined ? 1 : 2;
    const left = Math.round((player.x - origin.x) * scale * steps) / steps;
    const top = Math.round((player.z - origin.z) * scale * steps) / steps;
    const marker = car && { ...carMarker(player, car), heading: car.heading };
    const patrol = police.map((one) => carMarker(player, one));
    const goal = errand && carMarker(player, errand.goal);
    const next = [
      left,
      top,
      ...(marker
        ? [marker.x, marker.y, marker.heading * HEADING_STEPS].map(Math.round)
        : ["no car"]),
      up === undefined
        ? Math.round(player.heading * HEADING_STEPS)
        : `up ${Math.round(up * TURN_STEPS)}`,
      ...patrol.flatMap(({ x, y }) => [Math.round(x), Math.round(y)]),
      ...(goal ? [errand.own ? "own" : "goal", Math.round(goal.x), Math.round(goal.y)] : []),
      flags.length,
    ].join();
    if (next === painted && errand?.route === paintedRoute) return;
    painted = next;
    paintedRoute = errand?.route;

    if (up === undefined) tileCount = copyTiles(context, size, middle - left, middle - top);
    else drawSheet(left, top);

    lightCount = 0;
    for (const light of options.lights ?? []) {
      const { x, y, inside } = onMap(offset(player, light), 0);
      if (!inside) continue;
      lightCount += 1;
      marks.light(x, y);
    }
    if (errand?.route) drawRoute(player, errand);
    for (const flag of flags) {
      const { x, y, inside } = onMap(offset(player, flag), 0);
      if (inside) marks.flag(x, y, FLAG_SHARE);
    }
    if (goal) marks.goal(goal.x, goal.y, errand.own === true, GOAL_SHARE);
    if (goal && errand.race) marks.flag(goal.x, goal.y, FLAG_SHARE);
    else if (goal) marks.goal(goal.x, goal.y, errand.own === true, GOAL_SHARE);
    if (marker?.inside) marks.car(marker.x, marker.y, canvasAngle(marker.heading) + turn());
    else if (marker) marks.dot(marker.x, marker.y);
    for (const { x, y } of patrol) marks.police(x, y, POLICE_SHARE);
    marks.arrow(middle, height(), up === undefined ? canvasAngle(player.heading) : 0);

    // North lies far away in its direction, so its mark runs round the edge of the turning map.
    const north = onMap(turned(0, -2 * size), EDGE * markSize(side));
    marks.north(north.x, north.y, say().map.north);
    context.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** The canvas is on the page only while it is shown. */
  function mount() {
    button.setAttribute("aria-pressed", String(shown));
    if (shown) container.append(canvas);
    else canvas.remove();
    paint();
  }

  function label() {
    const { around, aroundTurned } = say().map;
    canvas.setAttribute("aria-label", up === undefined ? around : aroundTurned);
  }

  function toggle() {
    shown = !shown;
    mount();
  }

  button.addEventListener("click", toggle);
  inLanguage(() => {
    button.textContent = say().map.title;
    label();
    // The mark of north may have another letter: the next frame draws it.
    painted = "";
  });
  mount();

  return {
    get state() {
      const place = (car: MapPoint | undefined) => {
        if (!latest || !car) return undefined;
        const { x, y, inside } = carMarker(latest.player, car);
        return { x: x / ratio, y: y / ratio, inside };
      };
      return {
        shown,
        player: latest && { x: latest.player.x, z: latest.player.z },
        car: place(latest?.car),
        police: (latest?.police ?? []).flatMap((one) => place(one) ?? []),
        goal: place(latest?.errand?.goal),
        up,
        lights: lightCount,
        tiles: tileCount,
        pixelsPerMetre: scale,
      };
    },
    toggle,
    update(player, car, police = [], errand, wanted, flags = []) {
      latest = { player, car, police, errand, flags };
      const before = up;
      const time = now();
      up =
        wanted === undefined || before === undefined
          ? wanted
          : turnTowards(before, wanted, (time - turnedAt) / 1000);
      turnedAt = time;
      if ((before === undefined) !== (up === undefined)) label();
      paint();
    },
  };
}
