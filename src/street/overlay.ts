// SPDX-License-Identifier: GPL-3.0-or-later
export interface OverlayElement {
  id: string;
  style: object;
}

/** A part of the screen in shares of it, from the left and the upper edge. */
interface Part {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}
const WHOLE: Part = { left: 0, top: 0, width: 1, height: 1 };

/**
 * The red flash of a speed camera over the whole screen, or over the view of the player whom it has
 * caught (REQ-022, REQ-104). The note with the measured speed is in the lane of all notes
 * (src/ui/notes.ts). Pass `() => document.createElement("div")`, what puts it into the page, and the
 * number of the view when it is not the first one.
 */
export function createSpeedFlash<E extends OverlayElement>(
  create: () => E,
  mount: (element: E) => void,
  view = 0,
) {
  const flash = create();
  flash.id = `speed-trap-flash${view ? `-${view}` : ""}`;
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
    update(opacity: number, { left, top, width, height } = WHOLE) {
      const edges = [top, 1 - left - width, 1 - top - height, left];
      const inset = edges.map((edge) => `${edge * 100}%`).join(" ");
      Object.assign(flash.style, { inset, opacity: String(opacity) });
    },
  };
}
