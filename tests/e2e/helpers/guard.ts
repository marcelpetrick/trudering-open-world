// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: what the browser tests of the guard share.
import { expect, type Page } from "@playwright/test";

/** A loaded machine needs minutes to load the world, and seconds for one picture. */
export const SLOW = { timeout: 240_000 };

export async function open(page: Page, search = "?teleport&volume=0") {
  await page.goto(`./${search}`);
  await page.waitForFunction(() => window.__ready === true, null, SLOW);
}

/**
 * The game plays `times` as fast: each picture has that many times the steps. Call it before the page
 * loads. The rules and the length of a step stay the same. `window.__pace` changes it later.
 */
export const playFast = (page: Page, times: number) =>
  page.addInitScript((times) => {
    const next = window.requestAnimationFrame.bind(window);
    const pace = window as unknown as { __pace: number };
    pace.__pace = times;
    let [real, game] = [0, 0];
    window.requestAnimationFrame = (frame) =>
      next((time) => {
        // All that ask in one picture get the same time.
        game += (time - real) * pace.__pace;
        real = time;
        frame(game);
      });
  }, times);

/**
 * Without a graphics card one picture of the world takes seconds. From now on the game draws into the
 * page only after `draws(page, true)`; everything else, such as the shadows and the pictures of far
 * trees, is drawn as always. Call it before the page loads.
 */
export const drawsOnDemand = (page: Page) =>
  page.addInitScript(() => {
    const context = WebGL2RenderingContext.prototype;
    const state = window as unknown as { __draws?: boolean };
    let toPage = true;
    const bind = Reflect.get(context, "bindFramebuffer") as (...of: unknown[]) => void;
    context.bindFramebuffer = function (target, buffer) {
      if (target !== this.READ_FRAMEBUFFER) toPage = buffer === null;
      bind.call(this, target, buffer);
    };
    const onDemand = (owner: object, name: string) => {
      const draw = Reflect.get(owner, name) as (...of: unknown[]) => void;
      Reflect.set(owner, name, function (this: unknown, ...of: unknown[]) {
        if (!toPage || state.__draws) draw.apply(this, of);
      });
    };
    for (const kind of ["Arrays", "Elements"])
      for (const name of [`draw${kind}`, `draw${kind}Instanced`]) onDemand(context, name);
    const original = Reflect.get(context, "getExtension") as (name: string) => object | null;
    context.getExtension = function (this: WebGL2RenderingContext, name: string) {
      const found = original.call(this, name);
      if (name === "WEBGL_multi_draw" && found && !Object.hasOwn(found, "multiDrawElementsWEBGL"))
        for (const kind of ["Arrays", "Elements"]) onDemand(found, `multiDraw${kind}WEBGL`);
      return found;
    } as typeof context.getExtension;
  });

/**
 * Counts the draw commands into the page, and makes the next one into a shadow map fail on demand:
 * an error in the middle of a picture. Call it after `withoutPicture` and before the page loads.
 */
export const watchDraws = (page: Page) =>
  page.addInitScript(() => {
    const context = WebGL2RenderingContext.prototype;
    const draws = { toPage: 0, breakShadow: false };
    Object.assign(window, { __watched: draws });
    let toPage = true;
    const bind = Reflect.get(context, "bindFramebuffer") as (...of: unknown[]) => void;
    context.bindFramebuffer = function (target, buffer) {
      if (target !== this.READ_FRAMEBUFFER) toPage = buffer === null;
      bind.call(this, target, buffer);
    };
    for (const name of ["drawArrays", "drawElements", "drawElementsInstanced"]) {
      const draw = Reflect.get(context, name) as (...of: unknown[]) => void;
      Reflect.set(context, name, function (this: unknown, ...of: unknown[]) {
        if (toPage) draws.toPage++;
        else if (draws.breakShadow) {
          draws.breakShadow = false;
          throw new Error("a draw command fails on purpose");
        }
        draw.apply(this, of);
      });
    }
  });

export const draws = (page: Page, on: boolean) =>
  page.evaluate((on) => {
    (window as unknown as { __draws?: boolean }).__draws = on;
  }, on);

const drawn = (page: Page) => page.evaluate(() => window.__game?.drawn.frames ?? -1);

/** Waits until the game has drawn `count` more pictures. */
export async function goesOn(page: Page, count = 3) {
  const from = await drawn(page);
  await expect.poll(() => drawn(page), { timeout: 120_000 }).toBeGreaterThanOrEqual(from + count);
}

/** The place, the speed and the mode of the player now. */
export const player = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game) throw new Error("window.__game is not set");
    // In the car the walker stays where they got in.
    const { x, z } = game.mode === "car" ? game.car : game.player;
    return { mode: game.mode, x, z, speed: game.car.speed, ticks: game.ticks };
  });

/** Holds W until the player is `metres` from where they were. */
export async function moves(page: Page, metres: number) {
  const from = await player(page);
  await page.keyboard.down("KeyW");
  await expect
    .poll(
      async () => {
        const now = await player(page);
        return Math.hypot(now.x - from.x, now.z - from.z);
      },
      { timeout: 120_000 },
    )
    .toBeGreaterThan(metres);
  await page.keyboard.up("KeyW");
}

/** Takes the graphics context away, or gives it back. */
export const graphics = (page: Page, act: "lose" | "restore") =>
  page.evaluate((act) => {
    // three.js asks for the same context; a lost one still gives this extension object.
    const held = window as unknown as { __lose?: WEBGL_lose_context | null };
    held.__lose ??= document
      .querySelector("canvas")
      ?.getContext("webgl2")
      ?.getExtension("WEBGL_lose_context");
    if (!held.__lose) throw new Error("no WEBGL_lose_context");
    if (act === "lose") held.__lose.loseContext();
    else held.__lose.restoreContext();
  }, act);
