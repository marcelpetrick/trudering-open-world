// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { OrientedSite } from "../../../src/street/furniture";
import { parseStreetLife } from "../../../src/street";
import { captureSceneFailure, runScene } from "../helpers/scene";
import { contactAt } from "../helpers/sceneWorld";

const world = new URL("../../../web/public/world/turnerschule/streetlife.json", import.meta.url);
const props = parseStreetLife(JSON.parse(readFileSync(world, "utf8")));

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

const views = [
  { type: "bikeStands", name: "bicycle-stands", near: [-322, 135], side: 1.8, front: 3.2 },
  { type: "postBoxes", name: "post-box", near: [460, -147], side: 1.2, front: 3.8 },
  { type: "parkedCars", name: "parked-car", near: [-276, 170], side: -5, front: 4.2 },
] as const;

for (const { type, name, near, side, front } of views) {
  test(`REQ-018 shows the mapped street scene with ${name}`, async ({ page }, info) => {
    const distance = ([x, z]: OrientedSite) => Math.hypot(x - near[0], z - near[1]);
    const site = [...props[type]].sort((a, b) => distance(a) - distance(b))[0];
    expect(site, type).toBeDefined();
    if (!site) throw new Error(`The built slice has no ${type}.`);
    const [x, z, heading] = site;
    const y = contactAt({ x, z });
    const target = { x, y: y + 0.8, z };
    const eye = {
      x: x + front * Math.cos(heading) - side * Math.sin(heading),
      y: y + 2.45,
      z: z + front * Math.sin(heading) + side * Math.cos(heading),
    };
    await runScene(page, info, {
      mode: "fly",
      returnTo: "walk",
      camera: { eye, target },
      screenshotCamera: { eye, target },
      ticks: 1,
      inputs: [],
    });
    const render = await page.evaluate(() => window.__game?.render);
    console.log(`REQ-018 ${name}: ${JSON.stringify(render)}`);
    await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
    await expect(page.locator("canvas")).toHaveScreenshot(`richcity-${name}.png`, {
      animations: "disabled",
      scale: "css",
      threshold: 0.15,
      maxDiffPixelRatio: 0.002,
    });
  });
}
