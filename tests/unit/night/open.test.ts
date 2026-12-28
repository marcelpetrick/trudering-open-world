// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075, REQ-080: the sky and the light of the night, also without the file of the stars.
import { readFileSync } from "node:fs";
import type { Points } from "three";
import { expect, it, vi } from "vitest";
import { NIGHT, TRUDERING } from "../../../src/night/directions";
import { moonOf } from "../../../src/night/moon";
import { moonlight } from "../../../src/night/moonlight";
import { openNight } from "../../../src/night/open";

it("has the moonlight, the dome and the stars of the file that the game ships", async () => {
  const file = readFileSync(new URL("../../../web/public/stars/stars.bin", import.meta.url));
  const missing = vi.fn();
  const { sky, light } = await openNight(
    () => Promise.resolve(new Uint8Array(file).buffer),
    missing,
  );
  expect(light).toEqual(moonlight(moonOf(NIGHT, TRUDERING)));
  expect(sky.children.map(({ name }) => name)).toEqual(["night sky", "stars"]);
  const { count } = (sky.children[1] as Points).geometry.getAttribute("position");
  // About half of the 2,851 stars are above the horizon.
  expect(count).toBeGreaterThan(1300);
  expect(count).toBeLessThan(1700);
  expect(missing).not.toHaveBeenCalled();
});

it("is a plain dark sky with the moon when the stars do not load, and says so", async () => {
  const missing = vi.fn();
  const { sky } = await openNight(() => Promise.reject(new Error("HTTP 404")), missing);
  expect(sky.children.map(({ name }) => name)).toEqual(["night sky"]);
  expect(missing).toHaveBeenCalledExactlyOnceWith(
    "The file of the stars did not load; the game starts without: HTTP 404",
  );
});
