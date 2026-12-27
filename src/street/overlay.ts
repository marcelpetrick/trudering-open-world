// SPDX-License-Identifier: GPL-3.0-or-later
/** How long the speed notice stays on screen. */
export const NOTICE_MS = 3000;

export interface OverlayElement {
  id: string;
  style: object;
  textContent: string | null;
}

/**
 * A red full-screen layer for the camera flash and a notice with the measured speed.
 * Pass `() => document.createElement("div")` and what puts each into the page, by its id.
 */
export function createSpeedOverlay<E extends OverlayElement>(
  create: () => E,
  mount: (element: E) => void,
) {
  const flash = create();
  const notice = create();
  flash.id = "speed-trap-flash";
  notice.id = "speed-trap-notice";
  Object.assign(flash.style, {
    position: "fixed",
    inset: "0",
    background: "#ff1e1e",
    opacity: "0",
    pointerEvents: "none",
    zIndex: "30",
  });
  // Its place and look are those of all notices (index.html).
  Object.assign(notice.style, { display: "none" });
  mount(flash);
  mount(notice);
  let shownAt = -Infinity;
  return {
    show(message: string, now: number) {
      notice.textContent = message;
      Object.assign(notice.style, { display: "block" });
      shownAt = now;
    },
    update(opacity: number, now: number) {
      Object.assign(flash.style, { opacity: String(opacity) });
      if (now - shownAt >= NOTICE_MS) Object.assign(notice.style, { display: "none" });
    },
  };
}
