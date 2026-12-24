// SPDX-License-Identifier: GPL-3.0-or-later
// Boxes on the page in CSS px, and which touch controls stand on top of each other (REQ-015).
import type { Page } from "@playwright/test";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** A shown element: its ID, label or tag as the name, its text and its box. */
export interface Part {
  name: string;
  text: string;
  box: Box;
}

/**
 * The shown elements of a selector, all read at one moment. A button can go between two frames,
 * and a locator that asks for one element after the other then waits for it until the test ends.
 */
export function shownParts(page: Page, selector: string): Promise<Part[]> {
  return page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((element) => element.checkVisibility({ visibilityProperty: true }))
      .map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const name = element.id || element.getAttribute("aria-label");
        return {
          name: name ?? element.tagName.toLowerCase(),
          text: element.textContent,
          box: { x, y, width, height },
        };
      })
      .filter(({ box }) => box.width > 0 && box.height > 0),
  );
}

/** Every pair of parts that overlap, as "first / second". */
export function overlappingPairs(parts: readonly Part[]): string[] {
  return parts.flatMap((a, index) =>
    parts
      .slice(index + 1)
      .flatMap((b) => (overlaps(a.box, b.box) ? [`${a.name} / ${b.name}`] : [])),
  );
}

/** The names of the parts that reach past the edge of the screen. */
export function outsideScreen(page: Page, parts: readonly Part[]): string[] {
  const size = page.viewportSize();
  if (!size) throw new Error("no viewport");
  return parts
    .filter(
      ({ box: { x, y, width, height } }) =>
        x < 0 || y < 0 || x + width > size.width || y + height > size.height,
    )
    .map(({ name }) => name);
}

/** Every pair of a touch button, a HUD box and the speedometer (REQ-064) that overlap. */
export async function coveredControls(page: Page) {
  const parts = await shownParts(
    page,
    "header, footer, #speedometer, .touch-controls :is(button, summary)",
  );
  return { count: parts.length, pairs: overlappingPairs(parts) };
}
