// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: the doors and rooms that the browser tests use.
import type { Page } from "@playwright/test";

/** The front door of a home with two storeys near the start; the heading leads into the house. */
export const HOME_DOOR = { x: -92.7147, z: -96.8057, heading: -2.2017 };

type Inside = NonNullable<NonNullable<Window["__game"]>["inside"]>;
export type House = NonNullable<Inside["house"]>;

export async function inside(page: Page): Promise<Inside> {
  const state = await page.evaluate(() => window.__game?.inside);
  if (!state) throw new Error("no doors in the test hook");
  return state;
}

export async function house(page: Page): Promise<House> {
  const { house: found } = await inside(page);
  if (!found) throw new Error("the player is not in a house");
  return found;
}

/** Outside: puts the player there. In a house: a place in its own frame, on one of its storeys. */
export const place = (page: Page, x: number, z: number, heading: number, level = 0) =>
  page.evaluate(
    ([x, z, heading, level]) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: string, x: number, z: number, heading: number, level: number) => void;
      };
      __teleport("walker", x, z, heading, level);
    },
    [x, z, heading, level] as const,
  );

/** One metre in front of a door, turned to it. */
export const toDoor = (page: Page, { x, z, heading } = HOME_DOOR) =>
  place(page, x - Math.sin(heading), z - Math.cos(heading), heading);

/** Waits until the player is in a house, or outside again. */
export const phase = (page: Page, wanted: "inside" | "outside") =>
  page.waitForFunction((wanted) => window.__game?.inside?.phase === wanted, wanted, {
    timeout: 60_000,
  });

/** A door way on the ground floor: a place before it, and the way through it. */
export function doorWay({ passages }: House) {
  const way = passages.find(({ level }) => level === 0);
  if (!way) throw new Error("the house has no door way");
  const { x0, x1, z0, z1 } = way;
  const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
  // A door way is as thin as its wall.
  return x1 - x0 < z1 - z0
    ? { x: x - 0.6, z, heading: Math.PI / 2 }
    : { x, z: z - 0.6, heading: 0 };
}
