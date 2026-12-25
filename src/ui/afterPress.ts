// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What moves the page must not happen during a press (REQ-072): the browser looks for the button of
 * a click only when the finger is up again, and would find another one there.
 */

/** A click comes at most this long (ms) after the finger is up; often none comes. */
const CLICK = 400;

/** Gives a function that calls `run`: at once, or after the press that goes on now. */
export function createAfterPress(view: EventTarget, run: () => void): () => void {
  const pressed = new Set<number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waits = false;

  function runIn(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (!waits) return;
      waits = false;
      run();
    }, delay);
  }
  const on = (type: string, listener: (event: Event) => void) =>
    view.addEventListener(type, listener, { capture: true });
  on("pointerdown", (event) => {
    pressed.add((event as PointerEvent).pointerId);
    clearTimeout(timer);
    timer = undefined;
  });
  for (const end of ["pointerup", "pointercancel"])
    on(end, (event) => {
      pressed.delete((event as PointerEvent).pointerId);
      if (pressed.size === 0) runIn(CLICK);
    });
  // The end of a press can get lost, for example in a menu of the browser or in another window.
  for (const lost of ["blur", "visibilitychange", "contextmenu"])
    on(lost, () => {
      if (pressed.size === 0) return;
      pressed.clear();
      runIn(CLICK);
    });
  on("click", () => {
    if (pressed.size === 0) runIn(0);
  });

  return () => {
    if (pressed.size === 0 && timer === undefined) run();
    else waits = true;
  };
}
