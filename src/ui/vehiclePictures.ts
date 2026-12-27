// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: a small picture of each vehicle for the menu, seen from its left side. Drawn here, so that
// the menu does not wait for the models that load late. The colours are the first ones of the vehicles.
import type { VehicleId } from "../car/spec";

const DARK = "#1b1f22";
const GLASS = "#b9d3dc";

const wheel = (x: number, r: number, y = 21 - r) =>
  `<circle cx='${x}' cy='${y}' r='${r}' fill='${DARK}'/><circle cx='${x}' cy='${y}' r='${r / 2}' fill='#aab2b6'/>`;
/** A closed shape. */
const shape = (fill: string, d: string) => `<path fill='${fill}' d='${d}z'/>`;
/** Round lines without a fill. */
const lines = (colour: string, width: number, d: string) =>
  `<path fill='none' stroke='${colour}' stroke-width='${width}' stroke-linecap='round' stroke-linejoin='round' d='${d}'/>`;

const SHAPES: Readonly<Record<VehicleId, readonly string[]>> = {
  hatchback: [
    shape("#b8142c", "M5 18v-6l3-1 5-6h16l8 6 5 1.5 2 3V18"),
    shape(GLASS, "M14 6.5h7V11h-11zM23 6.5h5.4l5.6 4.5h-11"),
    wheel(13, 4),
    wheel(36, 4),
  ],
  buggy: [
    shape("#b8142c", "M8 17v-5h15l4-1 13 3v3"),
    lines("#d9dfe2", 1.5, "M11 12 15 4h10l6 7M15 4l8 8"),
    wheel(12, 5),
    wheel(36, 5),
  ],
  tank: [
    shape("#7e1122", "M3 12h41l-3 4H6"),
    shape("#b8142c", "M13 12V6h15l3 2.5V12"),
    lines("#b8142c", 2, "M30 8.5h16"),
    lines(DARK, 2.5, "M7 15h34l2 2-4 3.5H9L5 17z"),
    ...[11, 17, 23, 29, 35].map((x) => wheel(x, 2.4, 17.6)),
  ],
  bus: [
    shape("#f2c014", "M2 18V5l1.5-2h40L46 6v12"),
    shape("#24303a", "M4 5.5h39.5L45 11H4"),
    lines("#f2c014", 1, "M11.5 5v6M20 5v6M28.5 5v6M37 5v6"),
    shape("#f28c1a", "M3 13h3v3H3"),
    wheel(12, 3.4),
    wheel(36, 3.4),
  ],
  bicycle: [
    lines(DARK, 1.4, "M8 16a5 5 0 1 0 10 0a5 5 0 1 0-10 0zM30 16a5 5 0 1 0 10 0a5 5 0 1 0-10 0z"),
    lines("#1f9e9a", 1.8, "M13 16h9l-3-9M22 16 33 8M13 16l6-6M35 16 32 5"),
    lines(DARK, 1.8, "M16.5 6.5h5M32 5l-3-1"),
    shape("#a9793f", "M33.5 5h7l-1 5h-5"),
  ],
};

/** The style of an empty element that shows the vehicle, two times as wide as high. */
export function vehiclePicture(id: VehicleId): string {
  const picture = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 24'>${SHAPES[id].join("")}</svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(picture)}")`;
  // On a light ground every colour shows; the sizes win over those of the colour samples.
  return `flex: none; width: 3.6rem; height: 1.8rem; border: 0; background: #dfe7e4 ${url} center / contain no-repeat`;
}
