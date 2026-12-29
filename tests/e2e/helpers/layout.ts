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

/**
 * The names of the parts that reach into the middle third of the screen, across and down (REQ-079,
 * A-82). There the player sees the figure or the vehicle, and the way ahead.
 */
export function inTheMiddle(page: Page, parts: readonly Part[]): string[] {
  const size = page.viewportSize();
  if (!size) throw new Error("no viewport");
  const [width, height] = [size.width / 3, size.height / 3];
  const middle = { x: width, y: height, width, height };
  // Half a pixel is rounding.
  const inner = ({ x, y, width, height }: Box) => ({
    ...{ x: x + 0.5, y: y + 0.5, width: width - 1, height: height - 1 },
  });
  return parts.filter(({ box }) => overlaps(inner(box), middle)).map(({ name }) => name);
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

/** Every part that can stand over the picture. */
export const HUD_PARTS =
  "h1, #street, #mode, #mission, #car-health, #minimap, #speedometer, #gauges, #fps, #key-hint, " +
  "footer, #race, #race-result, #race-call, #police-banner, #call-hint, #jump-notice, #load-notice, #bus-notice, #ticket, #door-hint, " +
  ".touch-rotate, .touch-controls :is(button, summary), #minimap-button";

/**
 * Fills the display as much as the game can: notices, keys, and the bar of a damaged car. The game
 * goes on; what it writes to these parts does nothing from then on. An empty text hides a notice.
 */
export const fill = (page: Page, texts: Readonly<Record<string, string>>) =>
  page.evaluate((texts) => {
    const still = { configurable: true, get: () => undefined, set: () => undefined };
    for (const [selector, text] of Object.entries(texts)) {
      const part = document.querySelector(selector);
      if (!part) throw new Error(`no ${selector}`);
      Reflect.deleteProperty(part, "textContent");
      if (part.textContent !== text) part.textContent = text;
      Object.defineProperties(part, { textContent: still, hidden: still });
      part.removeAttribute("hidden");
      if (!part.matches("#notices > *")) continue;
      Object.defineProperty(part, "style", { configurable: true, value: {} });
      part.removeAttribute("style");
    }
    document.querySelector("#key-hint")?.removeAttribute("class");
  }, texts);

/** Every pair of a touch button, a HUD box, the speedometer (REQ-064) and its bars that overlap. */
export async function coveredControls(page: Page) {
  const parts = await shownParts(
    page,
    "header, footer, #speedometer, #gauges, .touch-controls :is(button, summary)",
  );
  return { count: parts.length, pairs: overlappingPairs(parts) };
}

/**
 * Leaves out the 3D picture: the game runs and draws as always, but the graphics commands do nothing.
 * For tests that measure only the parts of the page. A machine without a graphics card needs up to
 * 10 s for one picture of 1920 x 1080. Call it before the page loads.
 */
export const withoutPicture = (page: Page) =>
  page.addInitScript(() => {
    const context = WebGL2RenderingContext.prototype;
    const nothing = () => undefined;
    Object.assign(context, {
      drawArrays: nothing,
      drawArraysInstanced: nothing,
      drawElements: nothing,
      drawElementsInstanced: nothing,
    });
    const original = Reflect.get(context, "getExtension") as (name: string) => unknown;
    context.getExtension = function (this: WebGL2RenderingContext, name: string) {
      const found = original.call(this, name);
      if (name !== "WEBGL_multi_draw" || !found) return found;
      return { multiDrawArraysWEBGL: nothing, multiDrawElementsWEBGL: nothing };
    } as typeof context.getExtension;
  });
