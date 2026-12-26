// SPDX-License-Identifier: GPL-3.0-or-later
// The big map (REQ-063, A-62): the whole world area north up, with the street names, the houses, the
// shops and the route to the goal. M, the Map button in the help or a tap on the minimap opens it.
// It is a dialog as the other overlays, so the game goes on behind it.
import type { WorldBounds } from "../game/worldArea";
import type { createBackdrop } from "../map/backdrop";
import { layoutLabels, type Label } from "../map/labels";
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
import {
  CAR,
  ERRAND,
  OUTLINE,
  OWN_GOAL,
  PLAYER,
  POLICE,
  TEXT,
  context2d,
  createPen,
} from "./mapInk";
import { canvasAngle, type MapErrand, type MapPoint, type MapPose } from "./minimap";

/** The key that shows or hides the big map (A-62). It is not a game key: the game never reads it. */
export const BIG_MAP_KEY = "KeyM";

/** What moves on the map. */
export interface BigMapNow {
  readonly player: MapPose;
  readonly car: MapPose;
  /** The police cars during a chase (REQ-061). */
  readonly police: readonly MapPoint[];
  /** Start and end of the errand (REQ-050). */
  readonly ends: { readonly start: MapPoint; readonly end: MapPoint } | undefined;
  /** The goal and the route to it. */
  readonly errand: MapErrand | undefined;
  /** What the line below the title says: the goal, the length and the next street. */
  readonly text: string;
}

export interface BigMapModel {
  readonly bounds: WorldBounds;
  readonly streets: readonly StreetLine[];
  readonly places: readonly Place[];
  /** REQ-021: the junctions with traffic lights. */
  readonly lights: readonly MapPoint[];
  readonly backdrop: ReturnType<typeof createBackdrop>;
  /** Device pixels per CSS pixel now; a zoom of the browser changes them. */
  readonly pixelRatio: () => number;
  /** REQ-072: the factor of the text size option; names, marks and reach grow with it. */
  readonly textScale?: () => number;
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
const GOAL_REACH = 18;
const WHEEL_LINE = 16;
const WHEEL_RATE = 0.0015;
const LABEL_HEIGHT = 12;
const FONT = `600 ${LABEL_HEIGHT}px system-ui, sans-serif`;
/** The names of the shops show from this scale on (CSS pixels per metre). */
const PLACE_NAMES = 0.8;
const PLACE = "#e8e2d0";
/** The letter and the word for each kind of place. */
const KINDS: Readonly<Record<PlaceKind, readonly [letter: string, word: string]>> = {
  bakery: ["B", "bakery"],
  supermarket: ["S", "supermarket"],
  pharmacy: ["P", "pharmacy"],
  car_repair: ["R", "car repair"],
  school: ["Sc", "school"],
};
const LEGEND: readonly (readonly [sign: string, colour: string, word: string])[] = [
  ["▲", PLAYER, "you"],
  ["■", CAR, "your vehicle"],
  ["●", POLICE, "police"],
  ["◆", ERRAND, "errand"],
  ["◆", OWN_GOAL, "your goal"],
  ...Object.values(KINDS).map(([letter, word]) => [letter, PLACE, word] as const),
];
const CREDIT =
  "Map data: © OpenStreetMap contributors (ODbL), Bayerische Vermessungsverwaltung (CC BY 4.0)";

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

/** Mounts a closed dialog in its container. Open it with showModal(), as the options. */
export function renderBigMap(container: HTMLElement, model: BigMapModel): BigMap {
  const document = container.ownerDocument;
  const { bounds, backdrop, places, lights } = model;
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
  dialog.setAttribute("aria-label", "Map");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("class", "help map");
  const form = make("form", "", { method: "dialog" });
  form.append(
    make("h2", "Map"),
    button("−", "Zoom out", () => zoom(1 / ZOOM_STEP)),
    button("+", "Zoom in", () => zoom(ZOOM_STEP)),
    button("Centre on me", "Centre on me", centre),
    make("button", "Close", { type: "submit", autofocus: "" }),
  );
  const way = make("p", "", { id: "map-way" });
  // Only a change that the player makes is read out, not every metre of the way.
  const message = make("p", "", { role: "status" });
  const canvas = document.createElement("canvas");
  canvas.setAttribute("id", "big-map");
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute("role", "application");
  canvas.setAttribute(
    "aria-label",
    "Map, north up. Arrow keys move it, plus and minus zoom, Home centres it on you, Enter sets a goal in the middle or takes it away.",
  );
  canvas.setAttribute("aria-describedby", "map-way");
  const legend = make("ul");
  legend.append(
    ...LEGEND.map(([sign, colour, word]) => {
      const item = make("li");
      item.append(make("b", sign, { style: `color: ${colour}` }), make("span", ` ${word}`));
      return item;
    }),
  );
  dialog.append(form, way, message, canvas, legend, make("small", CREDIT));
  container.replaceChildren(dialog);

  const context = context2d(canvas);
  let pen = createPen(context, ratio);
  let view: View | undefined;
  let size: Size = { width: 0, height: 0 };
  let following = false;
  let opened = false;
  let sharp = false;
  let painted = "";
  let paintedRoute: MapErrand["route"];
  /** The goal can be set with the keyboard; a cross then marks the middle. */
  let aiming = false;
  let labels: { scale: number; list: Label[] } = { scale: 0, list: [] };
  const widths = new Map<string, number>();

  function measure(text: string): number {
    const known = widths.get(text);
    if (known !== undefined) return known;
    context.font = FONT;
    const { width } = context.measureText(text);
    widths.set(text, width);
    return width;
  }

  function labelsAt(scale: number): Label[] {
    if (labels.scale !== scale) {
      const list = layoutLabels({
        ...{ streets: model.streets, scale, height: LABEL_HEIGHT, measure },
        places: scale >= PLACE_NAMES ? places : [],
      });
      labels = { scale, list };
    }
    return labels.list;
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
    message.textContent = model.onChoose(toWorld(view, size, x, y), GOAL_REACH / view.scale);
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
    pen = createPen(context, ratio);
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
    for (const label of labelsAt(now.scale)) {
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

  function drawMarks(now: View, { player, car, police, ends, errand }: BigMapNow) {
    const at = (spot: MapPoint): [x: number, y: number] => {
      const [x, y] = toScreen(now, size, spot);
      return [x * ratio, y * ratio];
    };
    for (const light of lights) pen.light(...at(light));
    for (const one of places) {
      pen.disc(...at(one), PLACE, 7.5);
      context.font = `700 ${one.kind === "school" ? 8.5 : 10}px system-ui, sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillStyle = OUTLINE;
      context.fillText(KINDS[one.kind][0], 0, 0.5);
    }
    if (ends) {
      pen.goal(...at(ends.start), OUTLINE, 6);
      pen.goal(...at(ends.start), ERRAND, 3);
      pen.goal(...at(ends.end), ERRAND, 6);
    }
    if (errand) pen.goal(...at(errand.goal), errand.own ? OWN_GOAL : ERRAND, 7);
    pen.car(...at(car), canvasAngle(car.heading));
    for (const one of police) pen.disc(...at(one), POLICE, 5);
    // The player in a ring, so they are found at once.
    pen.disc(...at(player), TEXT, 12);
    pen.disc(...at(player), OUTLINE, 9.5);
    pen.player(...at(player), canvasAngle(player.heading));
  }

  function paint(now: View, state: BigMapNow) {
    sharp = backdrop.draw(context, now, size, ratio);
    const { errand } = state;
    if (errand?.route) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      const { from, route } = errand;
      pen.route(
        (from ? [from, ...route] : route).map((spot) => {
          const [x, y] = toScreen(now, size, spot);
          return [x * ratio, y * ratio];
        }),
        errand.own ? OWN_GOAL : ERRAND,
      );
    }
    drawLabels(now);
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
      return { open: dialog.open, view, size, sharp, labels: labels.list.length };
    },
    draw(now) {
      if (!dialog.open) {
        opened = false;
        return;
      }
      const { player, errand } = now;
      const fresh = resize();
      if (!opened || !view) {
        opened = true;
        following = false;
        view = fitView(errand ? [player, errand.goal] : [player], size, bounds);
      }
      if (following) view = { ...view, x: player.x, z: player.z };
      if (following || fresh) view = clampView(view, size, bounds);
      if (way.textContent !== now.text) way.textContent = now.text;

      const { x, z, scale } = view;
      // The police last: their number changes during a chase.
      const spots = [
        ...[player, now.car, now.ends?.start, now.ends?.end, errand?.goal],
        ...now.police,
      ];
      const next = [
        ...[x, z, scale, size.width, size.height, ratio, aiming, errand?.own],
        // Half a pixel, and about three degrees.
        ...spots.map(
          (spot) => spot && `${Math.round(spot.x * scale * 2)} ${Math.round(spot.z * scale * 2)}`,
        ),
        ...[Math.round(player.heading * 20), Math.round(now.car.heading * 20)],
      ].join();
      if (sharp && next === painted && errand?.route === paintedRoute) return;
      painted = next;
      paintedRoute = errand?.route;
      paint(view, now);
    },
  };
}
