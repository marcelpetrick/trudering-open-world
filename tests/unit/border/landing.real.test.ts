// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102: on the real map every place of the whole border has a landing place, for the figure and for
// each vehicle: 80 to 120 m back, free, dry, and well inside the map.
import { expect, it } from "vitest";
import { BACK, landingPlaces, type LandingWorld } from "../../../src/border/landing";
import { createBorder, LINE } from "../../../src/border/shape";
import { VEHICLES } from "../../../src/car/spec";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { isDry } from "../../../src/game/keepOff";
import { RADIUS } from "../../../src/game/walker";
import { greyPixels, loadRealWorld } from "../realWorld";
import { worldFile } from "../worldFile";

const real = loadRealWorld();
const { insideFootprint } = createCollider(
  parseCollision(worldFile(real.manifest.files.collision)),
  [],
);
const world: LandingWorld = {
  border: createBorder(real.area.circles),
  grid: real.grid,
  inHouse: insideFootprint,
  groundAt: real.groundAt,
  isDry,
  onStreet: (x, z) => real.surfaceAt(x, z) === "carriageway",
};
/** One place every 5 m. */
const spots = world.border.line.flatMap((piece) => piece.filter((_, i) => i % 5 === 0));
/** The colour of water in the map of the ground, one pixel for each metre. */
const WATER = 4;
const classes = greyPixels("landclass.png");
const { xMin, zMin } = real.area.bounds;
const classAt = (x: number, z: number) =>
  classes.data[Math.floor(z - zMin) * classes.width + Math.floor(x - xMin)];

const SIZES = [
  { name: "the figure", long: RADIUS, wide: RADIUS },
  ...VEHICLES.map(({ id, length, width }) => ({ name: id, long: length / 2, wide: width / 2 })),
];

it("knows the whole border: more than 12 km of it", () => {
  expect(spots.length).toBeGreaterThan(2400);
});

it.each(SIZES)(
  "$name comes down well from every place of the border",
  ({ long, wide }) => {
    const wrong: string[] = [];
    for (const { x, z, outX, outZ } of spots) {
      const heading = Math.atan2(outX, outZ);
      const places = landingPlaces(world, { x, z, heading }, { long, wide });
      // One to come down on, and at least three others for when somebody stands there.
      if (places.length < 4) wrong.push(`${places.length} places from ${x}, ${z}`);
      for (const place of places) {
        const back = Math.hypot(place.x - x, place.z - z);
        const well =
          back >= BACK.least - 1e-6 &&
          back <= BACK.most + 1e-6 &&
          world.border.depth(place.x, place.z) >= LINE + 20 &&
          !insideFootprint(place.x, place.z) &&
          classAt(place.x, place.z) !== WATER &&
          (long === wide || real.isFree(place.x, place.z, place.heading, 2 * long, 2 * wide));
        if (!well) wrong.push(`${place.x}, ${place.z} from ${x}, ${z}`);
      }
    }
    expect(wrong).toEqual([]);
  },
  120_000,
);
