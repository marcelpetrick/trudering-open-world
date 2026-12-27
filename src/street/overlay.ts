// SPDX-License-Identifier: GPL-3.0-or-later
export interface OverlayElement {
  id: string;
  style: object;
}

/**
 * The red flash of a speed camera over the whole screen (REQ-022). The note with the measured speed
 * is in the lane of all notes (src/ui/notes.ts).
 * Pass `() => document.createElement("div")` and what puts it into the page.
 */
export function createSpeedFlash<E extends OverlayElement>(
  create: () => E,
  mount: (element: E) => void,
) {
  const flash = create();
  flash.id = "speed-trap-flash";
  Object.assign(flash.style, {
    position: "fixed",
    inset: "0",
    background: "#ff1e1e",
    opacity: "0",
    pointerEvents: "none",
    zIndex: "30",
  });
  mount(flash);
  return {
    update(opacity: number) {
      Object.assign(flash.style, { opacity: String(opacity) });
    },
  };
}
