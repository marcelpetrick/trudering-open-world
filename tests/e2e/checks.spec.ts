// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-022, REQ-094: a speed check at the street: passing at the limit gives nothing, passing faster gives
// a flash and one ticket, and the parked patrol car starts the chase.
import { expect, test, type Page } from "./helpers/test";
import { MAX_CALLS } from "./helpers/budget";
import { drive, load, police, teleport, type Pose } from "./helpers/police";
import { drawnNow, ticks, ticksPassed } from "./helpers/simTime";

const checks = async (page: Page) => {
  const seen = (await police(page)).checks;
  if (!seen) throw new Error("no speed checks in the test hook");
  return seen;
};
type Site = Awaited<ReturnType<typeof checks>>["sites"][number];

/** What the page has seen since the test began to look. */
interface Seen {
  readonly flashes: number[];
  readonly tickets: (string | null)[];
  /** The first police car of the chase as drawn at first. */
  first?: Pose | undefined;
}

/** So many metres along the street behind the gate; below 0 before it. */
const along = ({ x, z, heading }: Site, metres: number, turned = false) => ({
  x: x + Math.sin(heading) * metres,
  z: z + Math.cos(heading) * metres,
  heading: heading + (turned ? Math.PI : 0),
});

test("REQ-094 a pass at the limit gives nothing; a faster one gives one ticket, a flash and a chase", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page, "&checks=1");
  await expect.poll(async () => (await police(page)).checks?.ready, { timeout: 60_000 }).toBe(true);
  const { seed, sites } = await checks(page);
  expect(seed).toBe(1);
  expect(sites.length).toBeGreaterThanOrEqual(6);
  const site = sites[0] as Site;
  await drive(page);

  // It opens behind the back of the player: nobody sees it appear.
  await teleport(page, along(site, -80, true));
  await expect
    .poll(async () => (await checks(page)).live, { timeout: 60_000 })
    .toEqual({ index: 0, state: "open" });
  const parked = (await checks(page)).car;
  if (!parked) throw new Error("no patrol car");
  // It stands there, and is no police car of a chase.
  expect(await police(page)).toMatchObject({ phase: "idle", cars: [], siren: 0 });

  // The flash and the ticket are gone soon, so the page notes both. A slow machine draws few pictures.
  await page.evaluate(() => {
    const flash = document.querySelector<HTMLElement>("#speed-trap-flash");
    const ticket = document.querySelector("#ticket");
    if (!flash || !ticket) throw new Error("no flash or no ticket");
    const seen: Seen = { flashes: [], tickets: [] };
    Object.assign(window, { seen });
    new MutationObserver(() => seen.flashes.push(Number(flash.style.opacity))).observe(flash, {
      attributeFilter: ["style"],
    });
    new MutationObserver(() => seen.tickets.push(ticket.textContent)).observe(ticket, {
      childList: true,
    });
    const look = () => {
      const police = window.__game?.police;
      if (police?.phase === "chasing" && police.cars.length > 0) seen.first = police.cars[0];
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const seen = () => page.evaluate(() => (window as unknown as { seen: Seen }).seen);
  const pass = async (kmh: number) => {
    await teleport(page, along(site, -4), kmh);
    await ticksPassed(page, await ticks(page), 60);
    await drawnNow(page);
  };

  await pass(site.limit);
  expect(await police(page)).toMatchObject({ phase: "idle", hits: 0 });
  const slow = await seen();
  expect([slow.tickets, Math.max(0, ...slow.flashes)]).toEqual([[], 0]);

  // Out of the zone, and back faster.
  await teleport(page, along(site, -60));
  await ticksPassed(page, await ticks(page), 5);
  await drawnNow(page);
  const calls = await page.evaluate(() => window.__game?.render.calls ?? Infinity);
  expect(calls).toBeLessThanOrEqual(MAX_CALLS);
  await page.screenshot({ path: test.info().outputPath("check.png") });
  await pass(site.limit + 25);
  await expect.poll(async () => (await seen()).first, { timeout: 60_000 }).toBeDefined();
  const { flashes, tickets, first } = await seen();
  const [text, ...more] = tickets.filter((one) => one !== "");
  expect(text).toMatch(new RegExp(`^Ticket: \\d+ km/h, ${site.limit} allowed$`));
  expect(more).toEqual([]);
  const speed = Number(/\d+/.exec(text ?? "")?.[0]);
  expect(speed).toBeGreaterThan(site.limit + 15);
  expect(speed).toBeLessThanOrEqual(site.limit + 25);
  expect(Math.max(...flashes)).toBeGreaterThan(0);
  // The chase is there at once, and its first car is the one that was parked.
  const now = await checks(page);
  expect([now.live?.state, now.car]).toEqual(["chasing", undefined]);
  expect(Math.hypot((first?.x ?? 0) - parked.x, (first?.z ?? 0) - parked.z)).toBeLessThan(15);
  expect(errors).toEqual([]);
});
