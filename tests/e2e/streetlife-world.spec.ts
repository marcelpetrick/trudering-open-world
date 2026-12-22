// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "@playwright/test";
import { lanePose, parseRoadGraph } from "../../src/npc/graph";
import type { StreetLifeData } from "../../src/street";
import { signalGroups } from "../../src/street/approaches";

test("REQ-021 and REQ-022 the built slice ships street life named by the manifest", async ({
  request,
}) => {
  const manifestResponse = await request.get("world/turnerschule/manifest.json");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    format: number;
    files: Record<string, string>;
    groundTiles: { files: string[] };
  };
  expect(manifest.format).toBe(2);
  expect(manifest.files.streetlife).toBe("streetlife.json");
  // 8 × 6 tiles of 512 m over both circles (REQ-049).
  expect(manifest.groundTiles.files).toHaveLength(48);
  let worldBytes = (await manifestResponse.body()).length;
  for (const file of [...Object.values(manifest.files), ...manifest.groundTiles.files]) {
    const asset = await request.head(`world/turnerschule/${file}`);
    expect(asset.ok(), file).toBe(true);
    const bytes = Number(asset.headers()["content-length"]);
    expect(bytes, file).toBeGreaterThan(0);
    worldBytes += bytes;
  }
  expect(worldBytes).toBeLessThan(50_000_000);
  const response = await request.get(`world/turnerschule/${manifest.files.streetlife}`);
  expect(response.ok()).toBe(true);
  const data = (await response.json()) as StreetLifeData;
  expect(data.markings.length).toBeGreaterThan(0);
  expect(data.lamps.length).toBeGreaterThan(0);
  expect(data.signals.some(({ kind }) => kind === "car")).toBe(true);
  expect(data.speedTraps.map((trap) => trap.street)).toContain("Turnerstraße");
});

test("REQ-021 each signal approach of the built slice controls one traffic lane", async ({
  request,
}) => {
  const read = async (name: string) => {
    const response = await request.get(`world/turnerschule/${name}`);
    expect(response.ok()).toBe(true);
    return (await response.json()) as unknown;
  };
  const data = (await read("streetlife.json")) as StreetLifeData;
  const graph = parseRoadGraph(await read("roadgraph.json"));
  const lanes = graph.lanes.filter((lane) => !lane.junction && lane.next.length > 0);
  const controlled = new Set<(typeof lanes)[number]>();
  for (const approach of data.signalApproaches) {
    const groupOf = signalGroups([approach]);
    const matching = lanes.filter((lane) => {
      const node = graph.nodeIds[lane.node] ?? -1;
      return groupOf(node, lanePose(lane, lane.length).heading) === approach[2];
    });
    expect(matching, `signal approach ${approach.join(", ")}`).toHaveLength(1);
    for (const lane of matching) controlled.add(lane);
  }
  expect(controlled.size).toBe(data.signalApproaches.length);
  expect(new Set(data.signalApproaches.map((approach) => approach[2]))).toEqual(new Set([0, 1]));
});

test("REQ-018 and REQ-021 measure the start view with street life", async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  const groundTiles = new Set<string>();
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("response", (response) => {
    const tile = new URL(response.url()).pathname.split("/world/turnerschule/ground/")[1];
    if (tile && response.ok()) groundTiles.add(tile);
  });
  async function startRender() {
    await expect
      .poll(async () => errors.length > 0 || (await page.evaluate(() => window.__ready === true)), {
        timeout: 60_000,
      })
      .toBe(true);
    expect(errors).toEqual([]);
    const render = await page.evaluate(() => window.__game?.startRender);
    if (!render) throw new Error("Missing start render statistics.");
    return render;
  }
  await page.goto("./");
  const withStreetLife = await startRender();
  await page.route("**/world/turnerschule/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { files: { streetlife?: string } };
    delete manifest.files.streetlife;
    await route.fulfill({ response, json: manifest });
  });
  await page.reload();
  const baseline = await startRender();
  console.log(
    `Start without street life: ${JSON.stringify(baseline)}. With street life: ${JSON.stringify(withStreetLife)}.`,
  );
  expect(withStreetLife.calls).toBeGreaterThan(baseline.calls);
  // D-025 headroom over the measured 175 calls with the Markgrafenschule area (REQ-049).
  // REQ-018 targets 150. The far building level (tech.md B36) keeps the calls and lowers the
  // start view from 2,048,346 to 1,390,280 triangles; the limit is that value plus 10 %.
  expect(withStreetLife.calls).toBeLessThanOrEqual(193);
  expect(withStreetLife.triangles).toBeGreaterThan(baseline.triangles);
  expect(withStreetLife.triangles).toBeLessThanOrEqual(1_529_308);
  // The look streams the 0.4 m ground tiles near the camera (D-023); the spawn lies in 4_1.
  expect(groundTiles).toContain("4_1.webp");
});

test("REQ-018 ships all eight mapped street-object types and parked cars", async ({ request }) => {
  const response = await request.get("world/turnerschule/streetlife.json");
  expect(response.ok()).toBe(true);
  const data = (await response.json()) as Record<string, unknown[]>;
  for (const key of [
    "lamps",
    "benches",
    "bins",
    "bikeStands",
    "postBoxes",
    "busStops",
    "fences",
    "hedges",
    "parkedCars",
  ]) {
    expect(data[key]?.length ?? 0, key).toBeGreaterThan(0);
  }
});
