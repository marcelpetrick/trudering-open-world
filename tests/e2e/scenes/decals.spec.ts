// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-083: the blue car with white stripes and the tank with hearts, side by side in the field east of
// the school. A decal costs no draw call and no shader.
import { expect, test } from "../helpers/test";
import { CAR_COLOURS } from "../../../src/missions/paint";
import { captureSceneFailure, runScene } from "../helpers/scene";
import { contactAt } from "../helpers/sceneWorld";

const CAR = { x: 262.6, z: -335, heading: 0.35 };
const TANK = { x: 267.4, z: -336.5, heading: 0.35 };
const colour = (name: string) => CAR_COLOURS.find(({ id }) => id === name)?.hex ?? 0;

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

test("REQ-083 white stripes on the blue car and hearts on the tank", async ({ page }, info) => {
  await runScene(page, info, {
    mode: "car",
    car: CAR,
    player: { x: 230, z: -330, heading: 0 },
    ticks: 1,
    inputs: [],
  });
  const looks = [
    { vehicle: "hatchback", colour: colour("blue"), decal: "stripes" },
    { vehicle: "tank", colour: colour("green"), decal: "hearts", at: TANK },
  ] as const;
  const ground = contactAt(CAR);
  const camera = {
    eye: { x: 265.4, y: ground + 3.1, z: -327.3 },
    target: { x: 265.4, y: ground + 1, z: -335 },
  };
  const costs = await page.evaluate(
    async ({ looks, camera }) => {
      const game = window.__game;
      if (!game?.capture) throw new Error("Missing capture hook.");
      const { capture } = game;
      const draw = async () => {
        await capture.frame({ camera });
        return { ...game.render, programs: game.shaderPrograms };
      };
      for (const look of looks) await capture.show({ ...look, decal: "none" });
      // The second picture has the shaders and the shadows of both vehicles.
      await draw();
      const plain = await draw();
      for (const look of looks) await capture.show(look);
      return { plain, dressed: await draw(), errors: game.graphics?.errors };
    },
    { looks, camera },
  );
  expect(costs.errors).toEqual([]);
  expect(costs.dressed).toEqual(costs.plain);
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  await expect(page.locator("canvas")).toHaveScreenshot("decals.png", {
    animations: "disabled",
    scale: "css",
    threshold: 0.15,
    maxDiffPixelRatio: 0.002,
  });
});
