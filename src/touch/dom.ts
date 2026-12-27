// SPDX-License-Identifier: GPL-3.0-or-later
// Touch controls (REQ-015): the floating stick, the look drag with pinch zoom and the buttons,
// as an overlay over the game. The maths and layout rules live in core.ts (unit-tested).
import { onLanguage } from "../text/language";
import { applyTexts } from "../text/page";
import {
  MOVE_SHARE,
  PointerRegistry,
  STICK_RADIUS,
  ZERO_STICK,
  afoot,
  applyCurve,
  applyDeadZone,
  clampStick,
  controlKeeps,
  layoutTouch,
  lookDelta,
  pinchZoom,
  rotateHint,
  stickOrigin,
  stickRuns,
  switchesToKeyboard,
  touchEnabled,
  type Box,
  type FocusControl,
  type InputMode,
  type LookDelta,
  type StickVector,
  type TouchDisplayMode,
  type TouchMode,
} from "./core";
import "./touch.css";

export type TouchButton =
  | "run"
  | "picnic"
  | "pogo"
  | "jump"
  | "fly"
  | "ascend"
  | "descend"
  | "enterCar"
  | "exitCar"
  | "accelerate"
  | "brake"
  | "handbrake"
  | "repair"
  | "errand"
  | "door"
  | "feed"
  | "paint"
  | "callCar";

export interface TouchSink {
  /** Full stick state. Positive x is right and negative y is forward. */
  move(vector: StickVector): void;
  look(delta: LookDelta): void;
  /** Pinch zoom in wheel units: negative zooms in. */
  zoom(delta: number): void;
  button(action: TouchButton, pressed: boolean): void;
  hasCar?(): boolean;
  /** The ? button asks for the help overlay (REQ-048). */
  help?(): void;
  /** The Game options button in the settings asks for the options overlay (REQ-052). */
  options?(): void;
  /** The Vehicles button in the settings asks for the vehicle menu (REQ-058). */
  vehicles?(): void;
  /** The Sound box in the settings changed (REQ-019): true turns the sound on. */
  sound?(on: boolean): void;
}

export interface TouchOptions {
  /** The HUD text boxes the controls must not cover. */
  hud(): readonly Element[];
  /** The speedometer (REQ-064); the stick keeps clear of it. */
  dial?(): Element | null;
  /** The credit at the foot of the screen (REQ-009); the stick and the buttons stand above it. */
  foot?(): Element;
}

export interface TouchControls {
  setMode(mode: TouchMode): void;
  /** Apply the control preference from the game's settings. */
  setDisplayMode(mode: TouchDisplayMode): void;
  /** Shows the mute state (U or the Sound box) in the Sound box. */
  setMuted(muted: boolean): void;
  /** What the errand button does, if it shows, and whether the paint button shows (REQ-050). */
  setMissions(errand: "accept" | "stop" | undefined, paint: boolean): void;
  /** Whether the Call car button shows: on foot, with the car far away (REQ-071). */
  setCallCar(shown: boolean): void;
  /** Shows the Door button while the player can open a house door (REQ-065). */
  setDoor(shown: boolean): void;
  /** Shows the Feed button while the crows of the sports ground wait for peanuts (REQ-070). */
  setFeed(shown: boolean): void;
  /** Lets go of the stick and every held button; a finger still down does nothing until it lifts. */
  release(): void;
  dispose(): void;
}

type Control = "move" | "look" | "pinch" | TouchButton;
interface Pointer {
  target: Element;
  x: number;
  y: number;
}

/** How long the landscape hint stays after the first touch, in ms. */
const HINT_MS = 8000;

/** A button; its name and its label are the texts `touch.<named>` (src/text/en.ts). */
function button(action: TouchButton, extra = "", named: string = action): string {
  return `<button type="button" class="touch-button ${extra}" data-touch-button="${action}"
    data-text="touch.${named}.name" data-label="touch.${named}.label"></button>`;
}

/** Exported for the unit test that looks up every text in it. */
export const MARKUP = `
  <div class="touch-stick" hidden aria-hidden="true"><span></span></div>
  <div class="touch-top">
    <button type="button" class="touch-button touch-small" data-fullscreen data-label="touch.fullscreen">⛶</button>
    <button type="button" class="touch-button touch-small" data-help data-label="touch.help">?</button>
    <details class="touch-settings">
      <summary class="touch-small" data-label="touch.settings">⚙</summary>
      <div class="touch-settings-panel">
        <label><span data-text="touch.sensitivity"></span> <input name="sensitivity" type="range" min="0.5" max="2" step="0.1" value="1"></label>
        <label><span data-text="touch.opacity"></span> <input name="opacity" type="range" min="0.4" max="1" step="0.05" value="0.85"></label>
        <div class="touch-settings-row">
          <label><input name="sound" type="checkbox"> <span data-text="touch.sound"></span></label>
          <label><input name="haptics" type="checkbox" checked> <span data-text="touch.vibration"></span></label>
        </div>
        <div class="touch-settings-pair">
          <button type="button" class="touch-button touch-options" data-vehicles data-text="touch.vehicles"></button>
          <button type="button" class="touch-button touch-options" data-options data-text="touch.options"></button>
        </div>
        <p data-install data-text="touch.install"></p>
      </div>
    </details>
    ${button("errand", "touch-errand", "accept")}
  </div>
  <div class="touch-arc" data-touch-mode="walk" role="group" data-label="touch.groups.walk">
    ${button("callCar")}${button("door")}${button("picnic")}${button("feed")}${button("pogo")}${button("fly")}${button("enterCar", "touch-primary")}
  </div>
  <div class="touch-arc" data-touch-mode="pogo" role="group" data-label="touch.groups.pogo">
    ${button("pogo", "", "getOff")}${button("fly")}${button("jump", "touch-primary")}
  </div>
  <div class="touch-arc" data-touch-mode="inside" role="group" data-label="touch.groups.inside">
    ${button("door", "touch-primary")}
  </div>
  <div class="touch-arc" data-touch-mode="fly" role="group" data-label="touch.groups.fly">
    ${button("fly", "", "land")}${button("ascend")}${button("descend")}
  </div>
  <div class="touch-arc touch-pedals" data-touch-mode="car" role="group" data-label="touch.groups.car">
    ${button("repair", "touch-wide")}${button("paint")}${button("exitCar")}${button("handbrake")}${button("brake", "touch-primary")}${button(
      "accelerate",
      "touch-primary",
    )}
  </div>
  <p class="touch-rotate" role="status" data-text="touch.rotate"></p>
  <div class="touch-safe" aria-hidden="true"></div>`;

function required(root: Element, selector: string): Element {
  const element = root.querySelector(selector);
  if (!element) throw new Error(`Missing touch control: ${selector}`);
  return element;
}

/** Synthetic pointer events used by browser tests have no native capture target. */
function capture(target: Element, id: number): void {
  try {
    target.setPointerCapture(id);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
  }
}

function box(element: Element): Box {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
}

/** Android Chrome can lock the orientation in fullscreen; other browsers reject or lack it. */
function lockLandscape(): void {
  const orientation = screen.orientation as
    { lock?: (orientation: string) => Promise<void> } | undefined;
  orientation?.lock?.("landscape").catch(() => undefined);
}

export function mountTouchControls(
  root: HTMLElement,
  sink: TouchSink,
  options: TouchOptions,
): TouchControls {
  const listeners = new AbortController();
  const { signal } = listeners;
  const panel = document.createElement("div");
  panel.className = "touch-controls";
  panel.innerHTML = MARKUP;
  applyTexts(panel);
  root.classList.add("touch-game");
  root.append(panel);

  const buttons = panel.querySelectorAll<HTMLButtonElement>("[data-touch-button]");
  const groups = panel.querySelectorAll<HTMLElement>("[data-touch-mode]");
  const enterCar = required(panel, '[data-touch-button="enterCar"]') as HTMLButtonElement;
  const errandButton = required(panel, '[data-touch-button="errand"]') as HTMLButtonElement;
  const paintButton = required(panel, '[data-touch-button="paint"]') as HTMLButtonElement;
  const callButton = required(panel, '[data-touch-button="callCar"]') as HTMLButtonElement;
  const doorButtons = panel.querySelectorAll<HTMLElement>('[data-touch-button="door"]');
  const picnicButton = required(panel, '[data-touch-button="picnic"]') as HTMLButtonElement;
  const feedButton = required(panel, '[data-touch-button="feed"]') as HTMLButtonElement;
  // The first Pogo button is that of the walker; the other one gets off the stick.
  const pogoButton = required(panel, '[data-touch-button="pogo"]') as HTMLButtonElement;
  for (const door of doorButtons) door.hidden = true;
  feedButton.hidden = true;
  errandButton.hidden = true;
  paintButton.hidden = true;
  callButton.hidden = true;
  const stick = required(panel, ".touch-stick") as HTMLElement;
  const knob = required(stick, "span") as HTMLElement;
  const top = required(panel, ".touch-top") as HTMLElement;
  const rotate = required(panel, ".touch-rotate") as HTMLElement;
  const safeProbe = required(panel, ".touch-safe") as HTMLElement;
  const fullscreen = required(panel, "[data-fullscreen]") as HTMLButtonElement;
  const helpButton = required(panel, "[data-help]") as HTMLButtonElement;
  const optionsButton = required(panel, "[data-options]") as HTMLButtonElement;
  const vehiclesButton = required(panel, "[data-vehicles]") as HTMLButtonElement;
  const install = required(panel, "[data-install]") as HTMLElement;
  const sensitivity = required(panel, '[name="sensitivity"]') as HTMLInputElement;
  const opacity = required(panel, '[name="opacity"]') as HTMLInputElement;
  const haptics = required(panel, '[name="haptics"]') as HTMLInputElement;
  const sound = required(panel, '[name="sound"]') as HTMLInputElement;
  const pointers = new PointerRegistry<Control, Pointer>();
  const coarse = window.matchMedia("(any-pointer: coarse)");
  const iphone = /iPhone|iPod/.test(navigator.userAgent);
  let lastInput: InputMode | undefined;
  let displayMode: TouchDisplayMode = "Auto";
  let enabled = false;
  let errandNow: "accept" | "stop" | undefined;
  let mode: TouchMode = "walk";
  let rotateDismissed = false;
  let running = false;
  let pinchDistance = 0;
  let stickZone: Box = { left: 0, top: 0, right: 0, bottom: 0 };

  function layout(): void {
    const arc = [...groups].find((group) => !group.hidden);
    const safe = getComputedStyle(safeProbe);
    const hud = options.hud().map(box);
    const dial = options.dial?.();
    const foot = options.foot?.();
    const result = layoutTouch({
      width: window.innerWidth,
      height: window.innerHeight,
      safe: {
        top: parseFloat(safe.paddingTop),
        right: parseFloat(safe.paddingRight),
        bottom: parseFloat(safe.paddingBottom),
        left: parseFloat(safe.paddingLeft),
      },
      hud,
      column: top.getBoundingClientRect().width,
      arc: arc ? box(arc) : { left: window.innerWidth, top: 0, right: 0, bottom: 0 },
      dial: dial ? box(dial) : undefined,
      foot: foot && box(foot),
    });
    stickZone = result.stickZone;
    // On the root, so the notices follow them too.
    root.style.setProperty("--touch-lift", `${result.lift}px`);
    root.style.setProperty("--touch-column-top", `${result.columnTop}px`);
    root.style.setProperty("--touch-header-bottom", `${hud[0]?.bottom ?? 0}px`);
    rotate.hidden = !rotateHint(result.portrait, iphone, rotateDismissed);
  }

  function updateDisplay(): void {
    if (signal.aborted) return;
    const nextEnabled = touchEnabled(displayMode, lastInput, coarse.matches);
    const disabling = enabled && !nextEnabled;
    enabled = nextEnabled;
    panel.hidden = !enabled;
    root.classList.toggle("touch-active", enabled);
    for (const group of groups) group.hidden = group.dataset.touchMode !== mode;
    enterCar.hidden = !sink.hasCar?.();
    if (enabled) layout();
    if (disabling) reset();
  }

  function vibrate(): void {
    if (haptics.checked) (navigator as { vibrate?: (pattern: number) => boolean }).vibrate?.(15);
  }

  function setRunning(next: boolean): void {
    if (next === running) return;
    running = next;
    sink.button("run", next);
  }

  function release(id: number): void {
    const pointer = pointers.release(id);
    if (!pointer) return;
    const {
      control,
      value: { target },
    } = pointer;
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    if (control === "move") {
      stick.hidden = true;
      sink.move(ZERO_STICK);
      setRunning(false);
    } else if (control !== "look" && control !== "pinch") {
      target.removeAttribute("data-pressed");
      sink.button(control, false);
    }
  }

  function reset(): void {
    for (const id of pointers.ids()) release(id);
  }

  function gameTarget(target: EventTarget | null): target is HTMLElement {
    // The scene, not the canvas of the minimap or of the big map (REQ-063).
    return (
      target === root || (target instanceof HTMLCanvasElement && target.parentElement === root)
    );
  }

  /** The look finger and the second finger of a pinch, while both are down. */
  function pinchPair(): [Pointer, Pointer] | undefined {
    let look: Pointer | undefined;
    let pinch: Pointer | undefined;
    for (const id of pointers.ids()) {
      const pointer = pointers.get(id);
      if (pointer?.control === "look") look = pointer.value;
      if (pointer?.control === "pinch") pinch = pointer.value;
    }
    return look && pinch ? [look, pinch] : undefined;
  }

  function spread(): number {
    const pair = pinchPair();
    return pair ? Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) : 0;
  }

  function pointerDown(event: PointerEvent): void {
    const { pointerId, clientX: x, clientY: y, target } = event;
    if (!enabled || event.pointerType !== "touch" || !gameTarget(target)) return;
    event.stopPropagation();
    const ratio = x / window.innerWidth;
    const value = { target, x, y };
    if (ratio < MOVE_SHARE) {
      if (!pointers.claim(pointerId, "move", value)) return;
      // The speedometer may have moved since the last layout.
      layout();
      const origin = stickOrigin({ x, y }, stickZone);
      stick.style.left = `${origin.x}px`;
      stick.style.top = `${origin.y}px`;
      knob.style.transform = "translate(0px, 0px)";
      stick.hidden = false;
      sink.move(ZERO_STICK);
    } else {
      const claimed =
        pointers.claim(pointerId, "look", value) || pointers.claim(pointerId, "pinch", value);
      if (!claimed) return;
      // Also when a new finger takes the place of the first one and the second is still down.
      pinchDistance = spread();
    }
    capture(target, pointerId);
  }

  function pointerMove(event: PointerEvent): void {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    event.stopPropagation();
    const { control, value } = pointer;
    const offset = { x: event.clientX - value.x, y: event.clientY - value.y };
    if (control === "move") {
      const raw = clampStick(offset);
      knob.style.transform = `translate(${raw.x * STICK_RADIUS}px, ${raw.y * STICK_RADIUS}px)`;
      sink.move(applyCurve(applyDeadZone(raw), mode));
      setRunning(afoot(mode) && stickRuns(raw));
      return;
    }
    if (control !== "look" && control !== "pinch") return;
    value.x = event.clientX;
    value.y = event.clientY;
    const distance = spread();
    if (distance > 0) {
      sink.zoom(pinchZoom(pinchDistance, distance));
      pinchDistance = distance;
    } else if (control === "look") {
      sink.look(lookDelta(offset, sensitivity.valueAsNumber));
    }
  }

  function pointerEnd(event: PointerEvent): void {
    if (!pointers.get(event.pointerId)) return;
    event.stopPropagation();
    release(event.pointerId);
  }

  for (const target of buttons) {
    const action = target.dataset.touchButton as TouchButton;
    const tap = () => {
      vibrate();
      sink.button(action, true);
      sink.button(action, false);
    };
    // Paint opens a dialog under the finger (REQ-050). It waits for the click, which is the end of
    // the tap: after a press the dialog itself would get that click and choose a colour.
    if (action === "paint") {
      target.addEventListener(
        "click",
        () => {
          // As for the help button below: the dialog gives the focus back.
          target.focus();
          tap();
        },
        { signal },
      );
      continue;
    }
    target.addEventListener(
      "pointerdown",
      (event) => {
        if (
          !enabled ||
          event.button !== 0 ||
          !pointers.claim(event.pointerId, action, { target, x: 0, y: 0 })
        )
          return;
        capture(target, event.pointerId);
        target.setAttribute("data-pressed", "");
        vibrate();
        sink.button(action, true);
      },
      { signal },
    );
    target.addEventListener(
      "click",
      (event) => {
        // Keyboard and assistive activation have no preceding pointer press.
        if (enabled && event.detail === 0) tap();
      },
      { signal },
    );
  }

  const syncDisplay = () => updateDisplay();
  coarse.addEventListener("change", syncDisplay, { signal });
  window.addEventListener("resize", syncDisplay, { signal });
  window.addEventListener("orientationchange", syncDisplay, { signal });
  const hudObserver = new ResizeObserver(syncDisplay);
  for (const element of options.hud()) hudObserver.observe(element);
  const foot = options.foot?.();
  if (foot) hudObserver.observe(foot);
  signal.addEventListener("abort", () => hudObserver.disconnect());
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType === "touch") lastInput = "touch";
      else if (
        event.pointerType === "mouse" &&
        !(event.target instanceof Node && panel.contains(event.target))
      ) {
        lastInput = "keyboard";
      }
      updateDisplay();
    },
    { capture: true, signal },
  );
  panel.addEventListener(
    "keydown",
    (event) => {
      // A tapped button keeps the focus, so only the keys that work the control stop here.
      const { target } = event;
      const control = target instanceof HTMLInputElement ? (target.type as FocusControl) : "button";
      if (controlKeeps(control, event.code)) event.stopPropagation();
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (event) => {
      const { target } = event;
      const inInterface =
        target instanceof Element &&
        !panel.contains(target) &&
        target.closest("button, summary, select, input, textarea, [contenteditable]") !== null;
      if (!switchesToKeyboard(event, inInterface)) return;
      lastInput = "keyboard";
      updateDisplay();
    },
    { signal },
  );
  window.addEventListener("blur", reset, { signal });
  document.addEventListener("visibilitychange", reset, { signal });

  root.addEventListener("pointerdown", pointerDown, { capture: true, signal });
  root.addEventListener("pointermove", pointerMove, { capture: true, signal });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    root.addEventListener(name, pointerEnd, { capture: true, signal });
  }
  const preventGameGesture = (event: Event) => {
    if (
      enabled &&
      (gameTarget(event.target) || (event.target instanceof Node && panel.contains(event.target)))
    ) {
      event.preventDefault();
    }
  };
  for (const name of ["contextmenu", "dblclick"]) {
    root.addEventListener(name, preventGameGesture, { signal });
  }
  for (const name of ["gesturestart", "gesturechange"]) {
    root.addEventListener(name, preventGameGesture, { passive: false, signal });
  }

  opacity.addEventListener(
    "input",
    () => panel.style.setProperty("--touch-opacity", opacity.value),
    { signal },
  );
  // The change comes from a tap or a key, so it also counts as the gesture that starts the audio.
  sound.addEventListener("change", () => sink.sound?.(sound.checked), { signal });
  // The hint lets touches through and goes away a few seconds after the first touch.
  let hintTimer: number | undefined;
  const dismissHint = () => {
    rotateDismissed = true;
    updateDisplay();
  };
  root.addEventListener(
    "pointerdown",
    () => (hintTimer ??= window.setTimeout(dismissHint, HINT_MS)),
    {
      signal,
    },
  );
  signal.addEventListener("abort", () => window.clearTimeout(hintTimer));
  fullscreen.hidden = !document.fullscreenEnabled;
  install.hidden = !fullscreen.hidden;
  fullscreen.addEventListener(
    "click",
    () => {
      const request = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen().then(lockLandscape);
      void request.catch(() => {
        fullscreen.hidden = true;
        install.hidden = false;
      });
    },
    { signal },
  );

  helpButton.addEventListener(
    "click",
    () => {
      // The dialog gives the focus back to this button, also in browsers that do not focus a
      // tapped button.
      helpButton.focus();
      sink.help?.();
    },
    { signal },
  );
  optionsButton.addEventListener(
    "click",
    () => {
      optionsButton.focus();
      sink.options?.();
    },
    { signal },
  );
  vehiclesButton.addEventListener(
    "click",
    () => {
      vehiclesButton.focus();
      sink.vehicles?.();
    },
    { signal },
  );

  updateDisplay();
  // Other words need another room.
  const stopListening = onLanguage(() => {
    applyTexts(panel);
    updateDisplay();
  });
  signal.addEventListener("abort", stopListening);

  return {
    setMode(next) {
      if (next !== mode) {
        mode = next;
        reset();
        if (mode === "car") vibrate();
      }
      updateDisplay();
    },
    setDisplayMode(next) {
      displayMode = next;
      updateDisplay();
    },
    setMuted(muted) {
      sound.checked = !muted;
    },
    setMissions(errand, paint) {
      if (errand === errandNow && paintButton.hidden === !paint) return;
      errandNow = errand;
      errandButton.hidden = !errand;
      if (errand) {
        errandButton.setAttribute("data-text", `touch.${errand}.name`);
        errandButton.setAttribute("data-label", `touch.${errand}.label`);
        applyTexts(top);
      }
      paintButton.hidden = !paint;
      // The row at the top and the pedals have a new size.
      updateDisplay();
    },
    setCallCar(shown) {
      if (callButton.hidden === !shown) return;
      callButton.hidden = !shown;
      updateDisplay();
    },
    setDoor(shown) {
      if (picnicButton.hidden === shown) return;
      // The door takes the place of the picnic, so the row keeps its width.
      picnicButton.hidden = shown;
      for (const door of doorButtons) door.hidden = !shown;
      updateDisplay();
    },
    setFeed(shown) {
      if (feedButton.hidden === !shown) return;
      feedButton.hidden = !shown;
      pogoButton.hidden = shown;
      updateDisplay();
    },
    release: reset,
    dispose() {
      listeners.abort();
      reset();
      panel.remove();
      root.classList.remove("touch-game", "touch-active");
    },
  };
}
