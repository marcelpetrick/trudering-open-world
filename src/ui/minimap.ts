// SPDX-License-Identifier: GPL-3.0-or-later
// The minimap (REQ-054, A-48): the streets within about 300 m of the player, north up, with
// markers for the traffic lights (REQ-021), the player, the car, the police cars of a chase (REQ-051) and the way of an errand
// (REQ-050). It is a 2D canvas over the page, so it adds no draw call to the 3D view. The streets are the carriageway triangles
// of the loaded road file; each road tile is drawn once into a bitmap of its own and then only
// copied.
import type { RoadData, RoadMesh } from "../roads/format";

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
/** Smallest distance of the car marker to the edge of the map, in CSS pixels. */
const EDGE = 6;
/** Headings are compared in steps of 1/20 rad (about 3 degrees). */
const HEADING_STEPS = 20;

const STREET = "#c3cfc9";
const CAR = "#ff4a3d";
const POLICE = "#3f8cff";
const PLAYER = "#ffdc72";
/** The colour of the target marker in the 3D view (src/missions/marker.ts). */
const ERRAND = "#b45cff";
/** Width of the way of an errand and of its outline, in CSS pixels. */
const ROUTE_WIDTH = 3;
const ROUTE_OUTLINE = 5;
const OUTLINE = "#10191c";
/** The lamps of the traffic light mark, from the top. */
const LAMPS = ["#ff4a3d", "#ffc23d", "#4be38a"] as const;

export interface MapPoint {
  readonly x: number;
  readonly z: number;
}

/** A place in the local frame (x east, z south); the heading points to (sin, cos). */
export interface MapPose extends MapPoint {
  readonly heading: number;
}

/** REQ-050: where an errand leads. */
export interface MapErrand {
  /** The next checkpoint, or the place where an errand waits. */
  readonly goal: MapPoint;
  /** The way there; the map draws again only for a new array. */
  readonly route: readonly MapPoint[] | undefined;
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
  /** The middle of the map; undefined before the first update. */
  readonly player: MapPoint | undefined;
  /** The red car, in CSS pixels from the top left corner of the map. */
  readonly car: MapMarker | undefined;
  /** REQ-051, REQ-061: the police cars during a chase, in the same units. */
  readonly police: readonly MapMarker[];
  /** REQ-050: the goal of an errand, in the same units. */
  readonly goal: MapMarker | undefined;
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
  /** Device pixels per CSS pixel. */
  readonly pixelRatio: number;
  readonly shown: boolean;
}

export interface Minimap {
  readonly state: MinimapState;
  toggle(): void;
  /** Call it once per drawn frame; it draws only when something on the map moved. */
  update(player: MapPose, car: MapPose, police?: readonly MapPoint[], errand?: MapErrand): void;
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

/** Keeps an offset from the middle within the limit on both axes, in the same direction. */
export function edgeMarker(x: number, y: number, limit: number): MapMarker {
  const reach = Math.max(Math.abs(x), Math.abs(y));
  if (reach <= limit) return { x, y, inside: true };
  return { x: (x * limit) / reach, y: (y * limit) / reach, inside: false };
}

/**
 * A 2D context that the browser draws on the CPU (willReadFrequently). The pictures are small,
 * and where WebGL runs in software this is more than ten times faster (docs/tech.md B37).
 */
function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The minimap needs a 2D canvas.");
  return context;
}

/** Mounts the Map button and, while the map is shown, its canvas. */
export function createMinimap(options: MinimapOptions): Minimap {
  const { container, roads } = options;
  const document = container.ownerDocument;
  const ratio = Math.min(options.pixelRatio, MAX_PIXEL_RATIO);
  const size = Math.round(MAP_SIZE * ratio);
  const middle = size / 2;
  // A whole number of pixels per tile: the bitmaps then meet without seams.
  const tilePixels = Math.round((roads.tileSize * size) / (2 * MAP_RADIUS));
  const scale = tilePixels / roads.tileSize;
  const tiles = streetTiles(roads.meshes);
  // Places count from the first tile, so the grid may start anywhere.
  const origin: MapPoint = tiles[0] ?? { x: 0, z: 0 };
  const bitmaps = new Map<StreetTile, HTMLCanvasElement>();

  const button = document.createElement("button");
  button.setAttribute("id", "minimap-button");
  button.setAttribute("type", "button");
  button.textContent = "Map";
  options.anchor.after(button);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  canvas.setAttribute("id", "minimap");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Map of the streets around you, north up");
  const context = context2d(canvas);

  let shown = options.shown;
  let latest:
    | {
        player: MapPose;
        car: MapPose;
        police: readonly MapPoint[];
        errand: MapErrand | undefined;
      }
    | undefined;
  let painted = "";
  let paintedRoute: MapErrand["route"];
  let tileCount = 0;
  let lightCount = 0;

  function bitmapOf(tile: StreetTile): HTMLCanvasElement {
    const known = bitmaps.get(tile);
    if (known) return known;
    const bitmap = document.createElement("canvas");
    bitmap.width = tilePixels + 2 * MARGIN;
    bitmap.height = bitmap.width;
    const ink = context2d(bitmap);
    ink.setTransform(scale, 0, 0, scale, MARGIN, MARGIN);
    ink.beginPath();
    tile.triangles.forEach((x, index) => {
      if (index % 2 === 1) return;
      const z = tile.triangles[index + 1] as number;
      if (index % 6 === 0) ink.moveTo(x, z);
      else ink.lineTo(x, z);
      if (index % 6 === 4) ink.closePath();
    });
    ink.fillStyle = STREET;
    ink.fill();
    // One pixel of outline closes the seams between triangles and keeps narrow lanes visible.
    ink.strokeStyle = STREET;
    ink.lineWidth = 1 / scale;
    ink.lineJoin = "round";
    ink.stroke();
    bitmaps.set(tile, bitmap);
    return bitmap;
  }

  /** A car in canvas pixels from the middle of the map. */
  function carMarker(player: MapPose, car: MapPoint): MapMarker {
    return edgeMarker(
      (car.x - player.x) * scale,
      (car.z - player.z) * scale,
      middle - EDGE * ratio,
    );
  }

  /** Draws a filled and outlined shape, given in CSS pixels, turned about its place. */
  function shape(x: number, y: number, angle: number, colour: string, path: () => void) {
    const cos = ratio * Math.cos(angle);
    const sin = ratio * Math.sin(angle);
    context.setTransform(cos, sin, -sin, cos, x, y);
    context.beginPath();
    path();
    context.fillStyle = colour;
    context.fill();
    context.strokeStyle = OUTLINE;
    context.lineWidth = 1;
    context.stroke();
  }

  /** Draws the way of an errand with a dark outline, below the markers. */
  function drawRoute(player: MapPose, route: readonly MapPoint[]) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.beginPath();
    route.forEach((point, index) => {
      const x = middle + (point.x - player.x) * scale;
      const y = middle + (point.z - player.z) * scale;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.lineJoin = "round";
    for (const [colour, width] of [
      [OUTLINE, ROUTE_OUTLINE],
      [ERRAND, ROUTE_WIDTH],
    ] as const) {
      context.strokeStyle = colour;
      context.lineWidth = width * ratio;
      context.stroke();
    }
  }

  function paint() {
    if (!latest || !shown) return;
    const { player, car, police, errand } = latest;
    const left = Math.round((player.x - origin.x) * scale);
    const top = Math.round((player.z - origin.z) * scale);
    const marker = carMarker(player, car);
    const patrol = police.map((one) => carMarker(player, one));
    const goal = errand && carMarker(player, errand.goal);
    const next = [
      left,
      top,
      Math.round(marker.x),
      Math.round(marker.y),
      Math.round(player.heading * HEADING_STEPS),
      Math.round(car.heading * HEADING_STEPS),
      ...patrol.flatMap(({ x, y }) => [Math.round(x), Math.round(y)]),
      ...(goal ? ["goal", Math.round(goal.x), Math.round(goal.y)] : []),
    ].join();
    if (next === painted && errand?.route === paintedRoute) return;
    painted = next;
    paintedRoute = errand?.route;

    context.clearRect(0, 0, size, size);
    tileCount = 0;
    for (const tile of tiles) {
      const column = Math.round((tile.x - origin.x) / roads.tileSize);
      const row = Math.round((tile.z - origin.z) / roads.tileSize);
      const x = middle + column * tilePixels - left - MARGIN;
      const y = middle + row * tilePixels - top - MARGIN;
      const extent = tilePixels + 2 * MARGIN;
      if (x >= size || y >= size || x + extent <= 0 || y + extent <= 0) continue;
      context.drawImage(bitmapOf(tile), x, y);
      tileCount += 1;
    }

    lightCount = 0;
    for (const light of options.lights ?? []) {
      const x = (light.x - player.x) * scale;
      const y = (light.z - player.z) * scale;
      if (Math.max(Math.abs(x), Math.abs(y)) > middle) continue;
      lightCount += 1;
      shape(middle + x, middle + y, 0, OUTLINE, () => context.rect(-3, -7, 6, 14));
      LAMPS.forEach((colour, lamp) => {
        context.beginPath();
        context.arc(0, 4 * lamp - 4, 1.7, 0, 2 * Math.PI);
        context.fillStyle = colour;
        context.fill();
      });
    }
    if (errand?.route) drawRoute(player, errand.route);
    if (goal) {
      // A diamond, so the goal differs from the round marks also without its colour.
      shape(middle + goal.x, middle + goal.y, Math.PI / 4, ERRAND, () =>
        context.rect(-4.5, -4.5, 9, 9),
      );
    }
    const dot = () => context.arc(0, 0, 4, 0, 2 * Math.PI);
    const carX = middle + marker.x;
    const carY = middle + marker.y;
    if (marker.inside) {
      shape(carX, carY, canvasAngle(car.heading), CAR, () => context.rect(-4.5, -8, 9, 16));
    } else {
      shape(carX, carY, 0, CAR, dot);
    }
    for (const { x, y } of patrol) shape(middle + x, middle + y, 0, POLICE, dot);
    shape(middle, middle, canvasAngle(player.heading), PLAYER, () => {
      context.moveTo(0, -6.5);
      context.lineTo(4, 5);
      context.lineTo(0, 2.5);
      context.lineTo(-4, 5);
      context.closePath();
    });

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.font = `600 ${11 * ratio}px system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "top";
    context.fillStyle = "#f5f4ed";
    context.fillText("N", middle, 4 * ratio);
  }

  /** The canvas is on the page only while it is shown. */
  function mount() {
    button.setAttribute("aria-pressed", String(shown));
    if (shown) container.append(canvas);
    else canvas.remove();
    paint();
  }

  function toggle() {
    shown = !shown;
    mount();
  }

  button.addEventListener("click", toggle);
  mount();

  return {
    get state() {
      const place = (car: MapPoint | undefined) => {
        if (!latest || !car) return undefined;
        const { x, y, inside } = carMarker(latest.player, car);
        return { x: (middle + x) / ratio, y: (middle + y) / ratio, inside };
      };
      return {
        shown,
        player: latest && { x: latest.player.x, z: latest.player.z },
        car: place(latest?.car),
        police: (latest?.police ?? []).flatMap((one) => place(one) ?? []),
        goal: place(latest?.errand?.goal),
        lights: lightCount,
        tiles: tileCount,
        pixelsPerMetre: scale,
      };
    },
    toggle,
    update(player, car, police = [], errand) {
      latest = { player, car, police, errand };
      paint();
    },
  };
}
