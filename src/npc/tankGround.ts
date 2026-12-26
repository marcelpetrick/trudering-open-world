// SPDX-License-Identifier: GPL-3.0-or-later
import { bodyHeading } from "../cars/flight";
import type { Wreck } from "../cars/pileup";
import { climbOver, type PressedCar } from "../cars/press";

type HeightAt = (x: number, z: number) => number;

/**
 * REQ-082: the ground that a tank is drawn on: the road, and what is left of the cars under it. So
 * it climbs up on a car, tilts and comes down again. Its way over the map does not follow from it.
 */
export function tankGround(
  hull: { readonly x: number; readonly z: number; readonly heading: number },
  cars: readonly Pick<Wreck, "body" | "press">[],
  heightAt: HeightAt,
): HeightAt {
  const pressed: PressedCar[] = [];
  for (const { body, press } of cars)
    if (press) pressed.push({ x: body.x, z: body.z, heading: bodyHeading(body), press });
  if (pressed.length === 0) return heightAt;
  const climb = climbOver(hull, pressed);
  return (x, z) => heightAt(x, z) + climb(x, z);
}
