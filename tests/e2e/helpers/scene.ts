// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, type Page, type TestInfo } from "@playwright/test";
import { contactAt, overhead } from "./sceneWorld";

type RenderBudget = Readonly<{ calls: number; triangles: number }>;

export function down(code: SceneInput["code"], atTick = 0): SceneInput {
  return { code, atTick, type: "down" };
}

export function up(code: SceneInput["code"], atTick: number): SceneInput {
  return { code, atTick, type: "up" };
}

export function tap(code: SceneInput["code"], atTick = 0): SceneInput[] {
  return [down(code, atTick), up(code, atTick)];
}

/** Opens a fresh scene page; `query` adds page parameters such as "&quality=high". */
export async function openScene(page: Page, query = "") {
  await page.goto(`./?scene=1${query}`);
  // The hook is installed after the assets load. The final draw then sets __ready.
  await page.waitForFunction(
    () => window.__ready === true || typeof window.__game?.runScene === "function",
  );
}

export async function captureSceneFailure(page: Page, info: TestInfo) {
  if (info.status === info.expectedStatus || page.isClosed()) return;
  const png = await page.screenshot({ timeout: 3_000 }).catch(() => undefined);
  if (png) await info.attach("failed scene", { body: png, contentType: "image/png" });
}

/** True for a tick at which the figure may be in the air, under the parachute (REQ-071). */
type Aloft = (tick: number) => boolean;

function checkTrace(trace: readonly SceneState[], ticks: number, aloft: Aloft) {
  expect(trace.map(({ tick }) => tick)).toEqual(
    Array.from({ length: ticks + 1 }, (_, tick) => tick),
  );
  const nonFinite = trace.filter(({ player, car, camera, contacts }) =>
    [
      ...Object.values(player),
      ...Object.values(car),
      ...Object.values(camera.eye),
      ...Object.values(camera.target),
      ...contacts.map(({ incomingSpeedMps }) => incomingSpeedMps),
    ].some((value) => !Number.isFinite(value)),
  );
  expect(nonFinite, "finite poses and contact speeds on every tick").toEqual([]);
  expect(
    trace.filter(({ tick, player, car }) =>
      [player, car].some((pose) => {
        const height = contactAt(pose);
        const off = pose === player && aloft(tick) ? height - pose.y : Math.abs(pose.y - height);
        return off > 0.01 || Math.abs(pose.groundY - height) > 0.01;
      }),
    ),
    "player feet and car base within 1 cm of their ground heights",
  ).toEqual([]);
}

export async function runScene(
  page: Page,
  info: TestInfo,
  spec: SceneStart & Omit<SceneSpec, "hz" | "seed">,
  budget: RenderBudget = { calls: 225, triangles: 2_500_000 },
  query = "",
  aloft: Aloft = () => false,
) {
  const sceneSpec: SceneSpec = {
    ...spec,
    hz: 60,
    seed: 1,
    screenshotCamera: spec.screenshotCamera ?? overhead(spec),
  };
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const started = performance.now();
  await openScene(page, query);
  const loaded = performance.now();
  const { trace, render, graphics } = await page.evaluate(async (scene) => {
    const game = window.__game;
    if (!game?.runScene) throw new Error("Missing scene-test hook.");
    const trace = await game.runScene(scene);
    return { trace, render: game.render, graphics: game.graphics };
  }, sceneSpec);
  const timing = { loadMs: loaded - started, playAndRenderMs: performance.now() - loaded };
  expect(await page.evaluate(() => window.__ready)).toBe(true);
  await info.attach("scene state and graphics", {
    body: JSON.stringify({ spec: sceneSpec, trace, render, graphics, errors, timing }),
    contentType: "application/json",
  });
  checkTrace(trace, spec.ticks, aloft);
  expect(errors, "browser errors").toEqual([]);
  expect(graphics?.errors, "WebGL errors").toEqual([]);
  expect(graphics?.renderer).toMatch(/SwiftShader/i);
  expect(render.calls).toBeGreaterThan(0);
  expect(render.calls).toBeLessThanOrEqual(budget.calls);
  expect(render.triangles).toBeGreaterThan(0);
  expect(render.triangles).toBeLessThanOrEqual(budget.triangles);
  function atTick(tick: number) {
    const sample = trace[tick];
    if (!sample) throw new Error(`Missing scene sample at tick ${tick}.`);
    return sample;
  }
  return { first: atTick(0), last: atTick(spec.ticks), trace, atTick };
}
