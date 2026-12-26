// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-001, REQ-054, REQ-063, REQ-064: after a zoom of the browser, or on a monitor with other pixels, the
// picture, both maps and the speedometer are as sharp as after a reload.
import { expect, test, type Page } from "./helpers/test";
import { withoutPicture } from "./helpers/layout";
import { load } from "./helpers/police";

/** The pixels of each picture for each CSS pixel of its place on the page. */
const sharpness = (page: Page) =>
  page.evaluate(() => {
    const of = (name: string) => {
      const canvas = document.querySelector<HTMLCanvasElement>(name);
      return canvas ? Math.round((100 * canvas.width) / canvas.clientWidth) / 100 : undefined;
    };
    return { game: of("body > canvas"), minimap: of("#minimap"), map: of("#big-map") };
  });

test("REQ-001 the picture and the maps stay sharp after a zoom and on another monitor", async ({
  page,
  context,
}) => {
  await withoutPicture(page);
  const errors = await load(page);
  const screen = await context.newCDPSession(page);
  /** The window as the browser reports it; its CSS pixels get fewer when the page is zoomed. */
  const show = (width: number, height: number, deviceScaleFactor: number) =>
    screen.send("Emulation.setDeviceMetricsOverride", {
      ...{ width, height, deviceScaleFactor, mobile: false },
    });
  const seen = () => expect.poll(() => sharpness(page), { timeout: 30_000 });
  await show(1280, 720, 1);
  await page.keyboard.press("KeyM");
  await seen().toEqual({ game: 1, minimap: 1, map: 1 });
  // Another monitor: only the pixels change, not the size of the window. The picture has its limit.
  await show(1280, 720, 2);
  await seen().toEqual({ game: 1.5, minimap: 2, map: 2 });
  await show(1280, 720, 1.25);
  await seen().toEqual({ game: 1.25, minimap: 1.25, map: 1.25 });
  // A zoom of 150 %: fewer and larger CSS pixels.
  await show(853, 480, 1.5);
  await seen().toEqual({ game: 1.5, minimap: 1.5, map: 1.5 });
  // The speedometer is text and lines of the page, which the browser draws anew by itself.
  await expect(page.locator("#speedometer")).toHaveCount(1);
  await expect(page.locator("#speedometer :is(canvas, img)")).toHaveCount(0);
  expect(errors).toEqual([]);
});
