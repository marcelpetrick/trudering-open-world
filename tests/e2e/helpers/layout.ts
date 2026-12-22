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

/** Every pair of a touch button with a HUD box or another touch button that overlap. */
export async function coveredControls(page: Page) {
  const boxes: { label: string; box: Box }[] = [];
  const pairs: string[] = [];
  for (const element of await page
    .locator("header, footer, .touch-controls :is(button, summary):visible")
    .all()) {
    const box = await element.boundingBox();
    if (!box) throw new Error("no box");
    const label =
      (await element.getAttribute("aria-label")) ??
      (await element.evaluate(({ tagName }) => tagName.toLowerCase()));
    for (const other of boxes)
      if (overlaps(box, other.box)) pairs.push(`${other.label} / ${label}`);
    boxes.push({ label, box });
  }
  return { count: boxes.length, pairs };
}
