// SPDX-License-Identifier: GPL-3.0-or-later
// The big map (REQ-063, A-62): the whole world area north up, with the street names, the houses, the
// shops, the bus stops and the route to the goal. M, the Map button in the help or a tap on the
// minimap opens it. It is a dialog as the other overlays, so the game goes on behind it.
import type { WorldBounds } from "../game/worldArea";
import type { createBackdrop } from "../map/backdrop";
import { layoutLabels, type Label } from "../map/labels";
import {
  GARAGE_MARK,
  OWN_GOAL,
  PLACE,
  POLICE,
  RACE,
  STOP,
  createMarkPen,
  plateSize,
  routeColour,
  stopSize,
} from "../map/markPen";
import { GARAGE_LETTER, PLACE_LETTERS, STOP_LETTER } from "../map/mapText";
import { CROWDED, follow, markFactor, spreadMarks, thinOut } from "../map/marks";
import {
  clampView,
  fitView,
  moveView,
  toScreen,
  toWorld,
  zoomView,
  type Size,
  type View,
} from "../map/view";
import type { Place, PlaceKind } from "../missions/places";
import type { StreetLine } from "../signs/streetLookup";
import { inLanguage, say, type Texts } from "../text/language";
import { CAR, ERRAND, OUTLINE, PLAYER, TEXT, context2d, createPen } from "./mapInk";
import { canvasAngle, type MapErrand, type MapPoint, type MapPose } from "./minimap";

/** The key that shows or hides the big map (A-62). It is not a game key: the game never reads it. */
export const BIG_MAP_KEY = "KeyM";

/** What moves on the map. */
export interface BigMapNow {
  readonly player: MapPose;
  /** The vehicle; undefined while it is impounded (REQ-100). */
  readonly car: MapPose | undefined;
  /** The police cars during a chase (REQ-061). */
  readonly police: readonly MapPoint[];
  /** Start and end of the errand (REQ-050). */
  readonly ends: { readonly start: MapPoint; readonly end: MapPoint } | undefined;
  /** The goal and the route to it. */
  readonly errand: MapErrand | undefined;
  /** REQ-099: the start lines of the races. */
  readonly flags?: readonly MapPoint[] | undefined;
  /** What the line below the title says: the goal, the length and the next street. */
  readonly text: string;
}

export interface BigMapModel {
  readonly bounds: WorldBounds;
  readonly streets: readonly StreetLine[];
  readonly places: readonly Place[];
  /** REQ-021: the junctions with traffic lights. */
  readonly lights: readonly MapPoint[];
  /** The bus stops of the street data. */
  readonly stops: readonly MapPoint[];
  /** REQ-105: the tank garage. */
  readonly garages?: readonly MapPoint[];
  readonly backdrop: ReturnType<typeof createBackdrop>;
  /** Device pixels per CSS pixel now; a zoom of the browser changes them. */
  readonly pixelRatio: () => number;
  /** REQ-072: the factor of the text size option; names, marks and reach grow with it. */
  readonly textScale?: () => number;
  /** Milliseconds. */
  readonly now: () => number;
  /** True when the player wants less motion: the marks then jump to their new places. */
  readonly calm: () => boolean;
  /** The player chose a place; a goal within `reach` metres is meant. The answer is a message. */
  onChoose(place: MapPoint, reach: number): string;
}

export interface BigMapState {
  readonly open: boolean;
  /** The part of the world on the map; undefined before it opens for the first time. */
  readonly view: View | undefined;
  readonly size: Size;
  /** True when the streets are drawn at the scale of the view. */
  readonly sharp: boolean;
  /** The labels at this scale. */
  readonly labels: number;
}

export interface BigMap {
  readonly dialog: HTMLDialogElement;
  readonly state: BigMapState;
  /** Call it once per frame; it does nothing while the map is closed. */
  draw(now: BigMapNow): void;
}

/** Sharper pictures than this cost time and memory, and the eye does not see it. */
const MAX_PIXEL_RATIO = 2;
/** One press of + or of an arrow key. */
const ZOOM_STEP = 1.5;
const MOVE_STEP = 80;
/** A finger or the mouse that moves less than this chooses a place (CSS pixels). */
const TAP_REACH = 8;
/** A goal within this distance of the pointer is meant (CSS pixels). */
const GOAL_REACH = 22;
/** Half a plate at its largest: a tap on it means the place, not the ground below. */
const PLATE_REACH = 13;
/** The goal at a place is only that place itself (metres). */
const SAME_PLACE = 1;
/** A plate that moved more than this shows its true place with a line (CSS pixels). */
const LEADER = 4;
/** Two traffic lights closer than this share one mark, up to this scale. */
const LIGHTS_APART = 10;
const ALL_LIGHTS = 0.5;
const WHEEL_LINE = 16;
const WHEEL_RATE = 0.0015;
const LABEL_HEIGHT = 12;
const FONT = `600 ${LABEL_HEIGHT}px system-ui, sans-serif`;
/** The names of the shops show from this scale on (CSS pixels per metre). */
const PLACE_NAMES = 0.8;
type Mark = keyof Texts["map"]["marks"];
/** The sign of each mark, what it means, its colour, and the light background of dark signs. */
const LEGEND: readonly (readonly [sign: string, mark: Mark, colour: string, back?: string])[] = [
  ["▲", "you", PLAYER],
  ["■", "vehicle", CAR],
  ["●", "police", POLICE, TEXT],
  ["◆", "errand", ERRAND],
  ["◇", "own", OWN_GOAL],
  ["⚑", "race", RACE],
  ...(Object.keys(PLACE_LETTERS) as PlaceKind[]).map(
    (kind) => [PLACE_LETTERS[kind], kind, OUTLINE, PLACE] as const,
  ),
];
const STOP_LEGEND = [STOP_LETTER, "stop", TEXT, STOP] as const;
const GARAGE_LEGEND = [GARAGE_LETTER, "garage", TEXT, GARAGE_MARK] as const;

/** How far a plate is from the true place of its shop (CSS pixels). */
type Shift = readonly [dx: number, dy: number];

/** What stands where at one scale. */
interface Layout {
  readonly scale: number;
  readonly lights: readonly MapPoint[];
  readonly stops: readonly MapPoint[];
  /** One for each place. */
  readonly shifts: readonly Shift[];
  readonly labels: readonly Label[];
}

/** True for a plain press of M; Ctrl+M and the other shortcuts stay with the browser. */
export function isBigMapToggle(key: {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return key.code === BIG_MAP_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}

/** A place moved by CSS pixels, in the world. */
function moved({ x, z }: MapPoint, [dx, dy]: Shift, scale: number): MapPoint {
  return { x: x + dx / scale, z: z + dy / scale };
}

/** Mounts a closed dialog in its container. Open it with showModal(), as the options. */
export function renderBigMap(container: HTMLElement, model: BigMapModel): BigMap {
  const document = container.ownerDocument;
  const { bounds, backdrop, places, lights, garages = [] } = model;
  // The map counts in units of the text size: CSS pixels divided by its factor. So the names, the
  // marks and the reach of a finger grow with the text.
  const textScale = model.textScale ?? (() => 1);
  const sharpness = () => Math.min(model.pixelRatio(), MAX_PIXEL_RATIO);
  let zoomed = textScale();
  /** Canvas pixels per unit. */
  let ratio = sharpness() * zoomed;
  const make = (tag: string, text = "", attributes: Readonly<Record<string, string>> = {}) => {
    const element = document.createElement(tag);
    element.textContent = text;
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    return element;
  };
  const button = (text: string, label: string, onClick: () => void) => {
    const element = make("button", text, { type: "button", "aria-label": label });
    element.addEventListener("click", onClick);
    return element;
  };

  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("class", "help map");
  const form = make("form", "", { method: "dialog" });
  const way = make("p", "", { id: "map-way" });
  // Only a change that the player makes is read out, not every metre of the way.
  const message = make("p", "", { role: "status" });
  const canvas = document.createElement("canvas");
  canvas.setAttribute("id", "big-map");
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute("role", "application");
  canvas.setAttribute("aria-describedby", "map-way");
  const legend = make("ul");
  const credit = make("small");
  inLanguage(() => {
    const { map, close } = say();
    dialog.setAttribute("aria-label", map.title);
    canvas.setAttribute("aria-label", map.canvas);
    credit.textContent = map.credit;
    form.replaceChildren(
      make("h2", map.title),
      button("−", map.zoomOut, () => zoom(1 / ZOOM_STEP)),
      button("+", map.zoomIn, () => zoom(ZOOM_STEP)),
      button(map.centre, map.centre, centre),
      make("button", close, { type: "submit", autofocus: "" }),
    );
    legend.replaceChildren(
      ...[
        ...LEGEND,
        ...(garages.length > 0 ? [GARAGE_LEGEND] : []),
        ...(model.stops.length > 0 ? [STOP_LEGEND] : []),
      ].map(([sign, mark, colour, back]) => {
        const item = make("li");
        const box = back ? `; background: ${back}; padding: 0 0.25em; border-radius: 0.25em` : "";
        item.append(
          make("b", sign, { style: `color: ${colour}${box}` }),
          make("span", ` ${map.marks[mark]}`),
        );
        return item;
      }),
    );
  });
  dialog.append(form, way, message, canvas, legend, credit);
  container.replaceChildren(dialog);

  const context = context2d(canvas);
  let view: View | undefined;
  let size: Size = { width: 0, height: 0 };
  let following = false;
  let opened = false;
  let sharp = false;
  let painted = "";
  let paintedRoute: MapErrand["route"];
  /** The goal can be set with the keyboard; a cross then marks the middle. */
  let aiming = false;
  let layout: Layout = { scale: 0, lights: [], stops: [], shifts: [], labels: [] };
  /** The plates of the places, on their way to the shifts of the layout. */
  let plates = places.map((place): { place: Place; shift: Shift } => ({ place, shift: [0, 0] }));
  let last = 0;
  const widths = new Map<string, number>();

  function measure(text: string): number {
    const known = widths.get(text);
    if (known !== undefined) return known;
    context.font = FONT;
    const { width } = context.measureText(text);
    widths.set(text, width);
    return width;
  }

  /** The traffic lights that show; in a crowded view none lies half below another mark. */
  function lightsAt(scale: number, size: number, taken: readonly MapPoint[]) {
    if (scale >= ALL_LIGHTS) return lights;
    return scale < CROWDED
      ? thinOut(lights, scale, size, taken)
      : thinOut(lights, scale, LIGHTS_APART);
  }

  function layoutAt(scale: number): Layout {
    const factor = markFactor(scale);
    const size = plateSize(factor);
    const shifts = spreadMarks(places, scale, size + 0.5, bounds);
    const names = places.map((place, index) => ({
      ...{ name: place.name, half: size / 2 },
      ...moved(place, shifts[index] as Shift, scale),
    }));
    const stops = thinOut(model.stops, scale, size, names);
    return {
      ...{ scale, stops, shifts },
      lights: lightsAt(scale, size, [...names, ...stops]),
      labels: layoutLabels({
        ...{ streets: model.streets, scale, height: LABEL_HEIGHT, measure },
        places: scale >= PLACE_NAMES ? names : [],
        marks: [...names, ...stops.map(({ x, z }) => ({ x, z, half: stopSize(factor) / 2 }))],
      }),
    };
  }

  /** Lays out a new scale and moves the plates on their way; true while one of them moves. */
  function arrange(scale: number, jump: boolean): boolean {
    const time = model.now();
    const seconds = (time - last) / 1000;
    last = time;
    if (layout.scale !== scale) layout = layoutAt(scale);
    const jumps = jump || model.calm();
    let moving = false;
    plates = plates.map(({ place, shift: [x, y] }, index) => {
      const wanted = layout.shifts[index] as Shift;
      const shift: Shift = jumps
        ? wanted
        : [follow(x, wanted[0], seconds), follow(y, wanted[1], seconds)];
      if (shift[0] !== x || shift[1] !== y) moving = true;
      return { place, shift };
    });
    return moving;
  }

  function change(next: (view: View) => View) {
    if (view) view = next(view);
  }
  function zoom(factor: number, x = size.width / 2, y = size.height / 2) {
    change((now) => zoomView(now, size, bounds, x, y, factor));
  }
  function move(dx: number, dy: number) {
    following = false;
    change((now) => moveView(now, size, bounds, dx, dy));
  }
  function centre() {
    following = true;
  }
  function choose(x: number, y: number) {
    if (!view) return;
    const now = view;
    const [nearest] = plates
      .map(({ place, shift }) => {
        const [px, py] = toScreen(now, size, moved(place, shift, now.scale));
        return { place, reach: Math.hypot(px - x, py - y) };
      })
      .sort((one, other) => one.reach - other.reach);
    // A plate can stand far from the ground below it in the widest view, so it means its place.
    message.textContent =
      nearest && nearest.reach <= PLATE_REACH
        ? model.onChoose(nearest.place.visit, SAME_PLACE)
        : model.onChoose(toWorld(now, size, x, y), GOAL_REACH / now.scale);
  }

  /** The fingers on the map, or the mouse with its button down. */
  const pointers = new Map<number, { x: number; y: number }>();
  /** The way of a single pointer from its start; undefined when it can no longer choose. */
  let tap: { readonly x: number; readonly y: number } | undefined;
  const place = (event: PointerEvent | WheelEvent) => {
    const { left, top } = canvas.getBoundingClientRect();
    return { x: (event.clientX - left) / zoomed, y: (event.clientY - top) / zoomed };
  };
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    aiming = false;
    canvas.setPointerCapture(event.pointerId);
    const at = place(event);
    pointers.set(event.pointerId, at);
    tap = pointers.size === 1 ? at : undefined;
  });
  canvas.addEventListener("pointermove", (event) => {
    const before = pointers.get(event.pointerId);
    if (!before) return;
    const at = place(event);
    if (tap) {
      if (Math.hypot(at.x - tap.x, at.y - tap.y) < TAP_REACH) return;
      tap = undefined;
    }
    pointers.set(event.pointerId, at);
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (!other) {
      move(at.x - before.x, at.y - before.y);
      return;
    }
    // Two fingers: the place between them stays between them.
    const spread = (one: typeof at) => Math.max(Math.hypot(one.x - other.x, one.y - other.y), 1);
    move((at.x - before.x) / 2, (at.y - before.y) / 2);
    zoom(spread(at) / spread(before), (at.x + other.x) / 2, (at.y + other.y) / 2);
  });
  canvas.addEventListener("pointerup", (event) => {
    if (!pointers.delete(event.pointerId) || !tap) return;
    choose(tap.x, tap.y);
    tap = undefined;
  });
  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    canvas.addEventListener(type, (event) => {
      if (pointers.delete(event.pointerId)) tap = undefined;
    });
  }
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const { x, y } = place(event);
      const pixels = event.deltaY * (event.deltaMode === 0 ? 1 : WHEEL_LINE);
      zoom(Math.exp(-pixels * WHEEL_RATE), x, y);
    },
    { passive: false },
  );
  canvas.addEventListener("blur", () => {
    aiming = false;
  });
  const keys: Readonly<Record<string, () => void>> = {
    ArrowLeft: () => move(MOVE_STEP, 0),
    ArrowRight: () => move(-MOVE_STEP, 0),
    ArrowUp: () => move(0, MOVE_STEP),
    ArrowDown: () => move(0, -MOVE_STEP),
    "+": () => zoom(ZOOM_STEP),
    "=": () => zoom(ZOOM_STEP),
    "-": () => zoom(1 / ZOOM_STEP),
    Home: centre,
  };
  dialog.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const onMap = event.target === canvas;
    const act = onMap && event.key === "Enter" ? chooseMiddle : keys[event.key];
    if (!act) return;
    event.preventDefault();
    aiming = onMap;
    act();
  });
  function chooseMiddle() {
    choose(size.width / 2, size.height / 2);
  }
  dialog.addEventListener("close", () => {
    pointers.clear();
    tap = undefined;
    message.textContent = "";
  });

  /** Fits the canvas to its place on the page and to the screen; true when one of them is new. */
  function resize(): boolean {
    const factor = textScale();
    const pixels = sharpness();
    const { clientWidth, clientHeight } = canvas;
    const [width, height] = [clientWidth / factor, clientHeight / factor];
    const fits = factor === zoomed && pixels * factor === ratio;
    if (fits && width === size.width && height === size.height) return false;
    zoomed = factor;
    ratio = pixels * factor;
    size = { width, height };
    canvas.width = Math.round(clientWidth * pixels);
    canvas.height = Math.round(clientHeight * pixels);
    return true;
  }

  function drawLabels(now: View) {
    context.font = FONT;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.lineJoin = "round";
    context.lineWidth = 3;
    context.strokeStyle = OUTLINE;
    context.fillStyle = TEXT;
    for (const label of layout.labels) {
      const [x, y] = toScreen(now, size, label);
      const reach = measure(label.name) / 2;
      if (x < -reach || y < -reach || x > size.width + reach || y > size.height + reach) continue;
      const cos = ratio * Math.cos(label.angle);
      const sin = ratio * Math.sin(label.angle);
      context.setTransform(cos, sin, -sin, cos, x * ratio, y * ratio);
      context.strokeText(label.name, 0, 0);
      context.fillText(label.name, 0, 0);
    }
  }

  function drawMarks(now: View, { player, car, police, ends, errand, flags = [] }: BigMapNow) {
    const pen = createMarkPen(context, ratio, markFactor(now.scale));
    const at = (spot: MapPoint): [x: number, y: number] => {
      const [x, y] = toScreen(now, size, spot);
      return [x * ratio, y * ratio];
    };
    // Lights and stops lie below the names, which leave the stops free.
    for (const light of layout.lights) pen.light(...at(light));
    for (const stop of layout.stops) pen.stop(...at(stop));
    drawLabels(now);
    for (const { place, shift } of plates) {
      if (Math.hypot(...shift) > LEADER)
        pen.leader(...at(place), ...at(moved(place, shift, now.scale)));
    }
    if (errand && !errand.race) pen.goal(...at(errand.goal), errand.own === true);
    for (const { place, shift } of plates) {
      pen.plate(...at(moved(place, shift, now.scale)), place.kind);
    }
    for (const garage of garages) pen.garage(...at(garage));
    if (ends) {
      pen.start(...at(ends.start));
      pen.end(...at(ends.end));
    }
    for (const flag of errand?.race ? [errand.goal] : flags) pen.flag(...at(flag));
    if (car) pen.car(...at(car), canvasAngle(car.heading));
    for (const one of police) pen.police(...at(one));
    pen.player(...at(player), canvasAngle(player.heading));
  }

  function paint(now: View, state: BigMapNow) {
    sharp = backdrop.draw(context, now, size, ratio);
    const { errand } = state;
    if (errand?.route) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      const { from, route } = errand;
      createPen(context, ratio).route(
        (from ? [from, ...route] : route).map((spot) => {
          const [x, y] = toScreen(now, size, spot);
          return [x * ratio, y * ratio];
        }),
        routeColour(errand),
      );
    }
    drawMarks(now, state);
    if (aiming) {
      const [x, y] = [(size.width / 2) * ratio, (size.height / 2) * ratio];
      context.setTransform(ratio, 0, 0, ratio, x, y);
      context.beginPath();
      for (const [dx, dy] of [
        [14, 0],
        [0, 14],
      ] as const) {
        context.moveTo(-dx, -dy);
        context.lineTo(dx, dy);
      }
      context.strokeStyle = TEXT;
      context.lineWidth = 2;
      context.stroke();
    }
  }

  return {
    dialog,
    get state() {
      return { open: dialog.open, view, size, sharp, labels: layout.labels.length };
    },
    draw(now) {
      if (!dialog.open) {
        opened = false;
        return;
      }
      const { player, errand } = now;
      const fresh = resize();
      const opens = !opened || !view;
      if (!opened || !view) {
        opened = true;
        following = false;
        view = fitView(errand ? [player, errand.goal] : [player], size, bounds);
      }
      if (following) view = { ...view, x: player.x, z: player.z };
      if (following || fresh) view = clampView(view, size, bounds);
      if (way.textContent !== now.text) way.textContent = now.text;

      const { x, z, scale } = view;
      const moving = arrange(scale, opens);
      // The police last: their number changes during a chase.
      const spots = [
        ...[player, now.car, now.ends?.start, now.ends?.end, errand?.goal],
        ...now.police,
      ];
      const next = [
        ...[x, z, scale, size.width, size.height, ratio, aiming, errand?.own, now.flags?.length],
        // Half a pixel, and about three degrees.
        ...spots.map(
          (spot) => spot && `${Math.round(spot.x * scale * 2)} ${Math.round(spot.z * scale * 2)}`,
        ),
        ...[player, now.car].map((pose) => pose && Math.round(pose.heading * 20)),
      ].join();
      if (sharp && !moving && next === painted && errand?.route === paintedRoute) return;
      painted = next;
      paintedRoute = errand?.route;
      paint(view, now);
    },
  };
}
