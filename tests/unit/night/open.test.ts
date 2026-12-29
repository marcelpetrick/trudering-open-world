// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075, REQ-080: the sky and the light of the night, also without the file of the stars.
import { readFileSync } from "node:fs";
import type { Points, WebGLRenderer } from "three";
import { expect, it, vi } from "vitest";
import { NIGHT, TRUDERING } from "../../../src/night/directions";
import { moonOf } from "../../../src/night/moon";
import { moonlight } from "../../../src/night/moonlight";
import { openNight } from "../../../src/night/open";

/** The card of the player, and a world that is not there yet. */
function host() {
  const render = vi.fn();
  const renderer = {
    ...{ extensions: { has: () => true }, render, setRenderTarget: vi.fn() },
    ...{ getClearColor: vi.fn(), setClearColor: vi.fn() },
    ...{ getClearAlpha: () => 1, getRenderTarget: () => null },
  } as unknown as WebGLRenderer;
  return { renderer, render, missing: vi.fn(), lampSources: () => undefined };
}

it("has the moonlight, the dome and the stars of the file that the game ships", async () => {
  const file = readFileSync(new URL("../../../web/public/stars/stars.bin", import.meta.url));
  const { missing, render, ...rest } = host();
  const load = () => Promise.resolve(new Uint8Array(file).buffer);
  const { sky, light } = await openNight({ load, missing, ...rest });
  expect(light).toEqual(moonlight(moonOf(NIGHT, TRUDERING)));
  expect(sky.children.map(({ name }) => name)).toEqual(["night sky", "lamp glow", "stars"]);
  const { count } = (sky.children[2] as Points).geometry.getAttribute("position");
  // About half of the 2,851 stars are above the horizon.
  expect(count).toBeGreaterThan(1300);
  expect(count).toBeLessThan(1700);
  expect(missing).not.toHaveBeenCalled();
  // The shader of the map is built here, so that the first picture does not wait for it.
  expect(render).toHaveBeenCalledTimes(1);
});

it("is a plain dark sky with the moon when the stars do not load, and says so", async () => {
  const { missing, ...rest } = host();
  const load = () => Promise.reject(new Error("HTTP 404"));
  const { sky } = await openNight({ load, missing, ...rest });
  expect(sky.children.map(({ name }) => name)).toEqual(["night sky", "lamp glow"]);
  expect(missing).toHaveBeenCalledExactlyOnceWith(
    "The file of the stars did not load; the game starts without: HTTP 404",
  );
});
