// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The speedometer over the picture (REQ-064, A-63). Screen readers do not get it: the HUD line has
 * the speed as text. It writes to the page only when something moved by a visible amount, and
 * measures the page only when a part of it can have moved (REQ-073).
 */
import { onLanguage, say } from "../text/language";
import { createOdometer, kilometres } from "./odometer";
import { LIVE_PARTS, faceMarkup, livePart, type LivePart } from "./speedoFace";
import { approach, dialAngle, ease, type DialScale, type Gauge } from "./speedoGauge";
import { placeDial, type DialSpace, type Place } from "./speedoLayout";

/** The smallest steps that show: the needle in degrees, an arc in percent of its length. */
const NEEDLE_STEP = 0.25;
const ARC_STEP = 0.5;
/** The engine needle is on its value when it is this near, in rpm. */
const NEAR_RPM = 5;
export interface SpeedometerFrame {
  /** Simulated time since the last frame. */
  readonly seconds: number;
  /** Metres that the player drove in that time. */
  readonly driven: number;
  readonly gauge: Gauge | undefined;
  /** The choice in the options menu. */
  readonly on: boolean;
}

export interface SpeedometerState {
  readonly shown: boolean;
  readonly place: Place | undefined;
  /** What the needle shows, in km/h. */
  readonly speed: number;
  /** In metres. */
  readonly total: number;
  readonly trip: number;
  /** Changes written to the page so far. */
  readonly writes: number;
}

/** Where the dial stands, and whether it shows there: the player can switch it off. */
export interface DialRoom {
  readonly place: Place | undefined;
  readonly shown: boolean;
}

export interface Speedometer {
  readonly state: SpeedometerState;
  /** Call it once per drawn frame. */
  update(frame: SpeedometerFrame): void;
  /** Draws what stands beside the dial (gauges.ts); it moves no other part of the page. */
  beside(draw: (room: DialRoom) => void): void;
}

declare global {
  interface Window {
    /** Read-only view of the speedometer for the end-to-end tests. */
    readonly __speedometer?: SpeedometerState;
  }
}

/**
 * Measures the parts that the dial must not cover. Undefined while the big map (REQ-063) is open: it
 * takes the window, and a very wide window must not show the dial beside it.
 *
 * The space is in the units of the text size (REQ-072): CSS px divided by `scale`. So the dial is
 * placed as in a window that much smaller, and grows with the text.
 */
export function measureSpace(document: Document, scale = 1): DialSpace | undefined {
  if (document.querySelector("dialog.map[open]")) return undefined;
  const view = document.defaultView as Window;
  const { innerWidth: width, innerHeight: height } = view;
  const shrunk = ({ left, top, right, bottom }: DOMRect) => {
    const [width, height] = [(right - left) / scale, (bottom - top) / scale];
    return {
      ...{ left: left / scale, top: top / scale, right: right / scale, bottom: bottom / scale },
      ...{ width, height },
    } as DOMRect;
  };
  const boxOf = (selector: string) => {
    const box = document.querySelector(selector)?.getBoundingClientRect();
    return box && shrunk(box);
  };
  const boxes = (...selectors: string[]) =>
    selectors.flatMap((selector) => {
      const box = boxOf(selector);
      return box && box.width > 0 && box.height > 0 ? [box] : [];
    });
  const above = boxes("header", "#mission", "#fps", ".touch-rotate");
  // The lane is as wide and as high as its notes can get (index.html), also while it is empty: so
  // the dial stays where it is when one comes or goes.
  above.push(...boxes("#notices"));
  const style = view.getComputedStyle(document.querySelector(".hud") as Element);
  const pad = (value: string) => parseFloat(value) / scale;
  const space = {
    width: width / scale,
    height: height / scale,
    pad: {
      top: pad(style.paddingTop),
      right: pad(style.paddingRight),
      bottom: pad(style.paddingBottom),
      left: pad(style.paddingLeft),
    },
  };
  if (!document.body.classList.contains("touch-active"))
    return { ...space, above, below: boxes("footer", "#minimap", "#mission-result") };
  return {
    ...space,
    above,
    // The minimap is in the header there.
    below: boxes("footer"),
    buttons: boxOf(".touch-top"),
    pedals: boxOf(".touch-arc:not([hidden])"),
  };
}

/**
 * Adds the hidden speedometer to the page. The storage keeps the odometer; `textScale` is the
 * factor of the text size option, and `bars` counts the bars that stand beside the dial now.
 */
export function createSpeedometer(
  document: Document,
  storage: () => Pick<Storage, "getItem" | "setItem">,
  textScale: () => number = () => 1,
  bars: () => number = () => 0,
): Speedometer {
  const { body } = document;
  const view = document.defaultView as Window & typeof globalThis;
  const odometer = createOdometer(storage);
  view.addEventListener("pagehide", () => odometer.save());
  const element = document.createElement("div");
  element.setAttribute("id", "speedometer");
  element.setAttribute("aria-hidden", "true");
  element.hidden = true;
  body.append(element);

  /** Whether something happened since the last measurement that can move a part of the page. */
  let moved = true;
  const change = () => (moved = true);
  const watch = new view.MutationObserver(change);
  watch.observe(document, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  view.addEventListener("resize", change);

  let scale: DialScale | undefined;
  let place: Place | undefined;
  /** So many bars have their room beside that place. */
  let room = 0;
  let speed = 0;
  let rpm = 0;
  let writes = 0;
  let face = "";
  // The words of the face are part of its picture.
  onLanguage(() => (face = ""));
  const live = new Map<LivePart, { readonly node: HTMLElement; value: string }>();

  function show(shown: boolean) {
    if (element.hidden !== shown) return;
    element.hidden = !shown;
    // The HUD line leaves out the speed while the dial shows it.
    moved = true;
    body.classList.toggle("speedometer-shown", shown);
  }

  function put(part: LivePart, value: string) {
    const target = live.get(part);
    if (!target || target.value === value) return;
    target.value = value;
    writes += 1;
    if (part === "needle") target.node.style.rotate = value;
    else if (part === "engine" || part === "arc")
      target.node.setAttribute("stroke-dasharray", value);
    else target.node.textContent = value;
  }

  const share = (value: number, max: number) =>
    `${Math.round(Math.min(value / max, 1) * (100 / ARC_STEP)) * ARC_STEP} 100`;

  /** Moves the dial, and draws its face again for another form or another scale. */
  function mount(next: Place, on: DialScale) {
    const key = JSON.stringify([next, on]);
    if (key === face) return;
    face = key;
    const { kind, left, top, width, height } = next;
    const px = { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` };
    Object.assign(element.style, px);
    element.setAttribute("data-kind", kind);
    element.innerHTML = faceMarkup(kind, on);
    live.clear();
    for (const part of LIVE_PARTS) {
      const node = element.querySelector<HTMLElement>(livePart(part));
      if (node) live.set(part, { node, value: "" });
    }
  }

  /** Where the dial and the bars have room now. */
  function findPlace(wanted: number) {
    // The records are the changes of this very task: the observer hears of them only after it.
    if (!watch.takeRecords().length && !moved && wanted === room) return;
    moved = false;
    room = wanted;
    const zoom = textScale();
    const space = measureSpace(document, zoom);
    const found = space && placeDial(space, room);
    // Whole pixels keep the thin marks sharp.
    const whole = (value: number) => Math.floor(value * zoom);
    place = found && {
      kind: found.kind,
      left: whole(found.left),
      top: whole(found.top),
      width: whole(found.width),
      height: whole(found.height),
    };
  }

  return {
    get state() {
      const { total, trip } = odometer;
      return { shown: !element.hidden, place, speed, total, trip, writes };
    },
    update({ seconds, driven, gauge, on }) {
      if (driven > 0) odometer.drive(driven);
      const wanted = bars();
      if (!gauge || !on) {
        scale = undefined;
        show(false);
        // The bars stand where the dial would.
        if (wanted) findPlace(wanted);
        return;
      }
      const fresh = gauge.scale !== scale;
      scale = gauge.scale;
      // Before the picture is drawn, so the dial never stays on a part that has moved.
      findPlace(wanted);
      // The needle starts at the speed of a vehicle that rolls already.
      speed = fresh ? gauge.speed : approach(speed, gauge.speed, seconds);
      const engine = gauge.rpm ?? 0;
      rpm = fresh ? engine : ease(rpm, engine, seconds, NEAR_RPM);
      show(place !== undefined);
      if (!place) return;

      mount(place, scale);
      const angle = Math.round(dialAngle(speed, scale.max) / NEEDLE_STEP) * NEEDLE_STEP;
      put("needle", `${angle}deg`);
      put("arc", share(speed, scale.max));
      put("speed", String(Math.round(speed)));
      put("gear", gauge.gear ?? "");
      put("engine", share(rpm, scale.engine?.max ?? 1));
      put("total", say().dial.total({ km: kilometres(odometer.total) }));
      put("trip", say().dial.trip({ km: kilometres(odometer.trip) }));
      // What the dial wrote on itself moves nothing else.
      watch.takeRecords();
    },
    beside(draw) {
      if (watch.takeRecords().length) moved = true;
      draw({ place, shown: !element.hidden });
      watch.takeRecords();
    },
  };
}
