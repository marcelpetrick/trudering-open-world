// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: each type of car to take as the player drives it, one after the other at the same place in
// the field east of the school, each with a reference picture. The police car is the last one.
import { expect, test } from "../helpers/test";
import type { TakenType } from "../../../src/car/taken";
import { CAR_SHAPES, paintOf, POLICE_VARIANT } from "../../../src/cars/carShapes";
import { captureSceneFailure, runScene } from "../helpers/scene";
import { contactAt } from "../helpers/sceneWorld";

const CAR = { x: 264, z: -335, heading: 0.6 };
/** The car and a little grass around it; the rest of the picture is the same for all. */
const CLIP = { x: 338, y: 155, width: 324, height: 226 };
interface Look {
  readonly name: string;
  readonly type: TakenType;
  readonly colour: number;
  /** The camera stands so many times as far away: the larger vans need more room (REQ-103). */
  readonly away: number;
}
const TYPES = CAR_SHAPES.map(({ name, length }, variant): Look => ({
  name,
  away: length > 5 ? 1.6 : 1,
  type: variant === POLICE_VARIANT ? "police" : variant,
  // Neighbours in the list have other paints, so a car that keeps the old one fails too.
  colour: paintOf(variant, variant),
}));

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

test("REQ-098 each type of car to take has its own body and paint", async ({ page }, info) => {
  await runScene(
    page,
    info,
    {
      mode: "car",
      car: CAR,
      player: { x: 230, z: -330, heading: 0 },
      ticks: 1,
      inputs: [],
    },
    undefined,
    "&teleport",
  );
  const ground = contactAt(CAR);
  const cameraAt = (away: number) => ({
    eye: { x: CAR.x - 0.4 * away, y: ground + 2.3 * away, z: CAR.z + 7.2 * away },
    target: { x: CAR.x, y: ground + 0.75 * away, z: CAR.z },
  });
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  for (const { name, type, colour, away } of TYPES) {
    const state = await page.evaluate(
      async ({ type, colour, camera }) => {
        const game = window.__game;
        if (!game?.capture || !game.takeCar) throw new Error("Missing scene hooks.");
        game.takeCar(type, { colour });
        await game.capture.frame({ camera });
        return { taken: game.car.taken, errors: game.graphics?.errors };
      },
      { type, colour, camera: cameraAt(away) },
    );
    expect(state).toEqual({ taken: type, errors: [] });
    // Soft, so that one run shows every type that looks different.
    await expect
      .soft(page)
      .toHaveScreenshot(`taken-${name.toLowerCase().replaceAll(" ", "-")}.png`, {
        clip: CLIP,
        animations: "disabled",
        scale: "css",
        threshold: 0.15,
        maxDiffPixelRatio: 0.01,
      });
  }
});
