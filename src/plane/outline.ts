// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The silhouettes of the trees as solids of revolution (REQ-057): the radius of the drawn trunk,
 * branches and leaves at each height, in units of the tree height. Leaf cards stick out unevenly,
 * so each radius is the mean over 12 directions: single leaf tips may brush a wing, the crown
 * itself stays solid.
 *
 * Measuring a drawn tree takes too long for a frame, so the numbers are kept here. The test
 * (tests/unit/plane/outline.test.ts) measures every tree again and prints the row to put here
 * when a tree has changed. One row per tree variant, from the lowest twelfth of the height up.
 */
export const outlineRadii: readonly (readonly number[])[] = [
  // beech
  [0.026, 0.026, 0.026, 0.026, 0.165, 0.331, 0.388, 0.411, 0.401, 0.368, 0.302, 0.194],
  // oak
  [0.034, 0.034, 0.034, 0.057, 0.242, 0.414, 0.481, 0.489, 0.482, 0.441, 0.358, 0.215],
  // lime
  [0.024, 0.024, 0.024, 0.075, 0.244, 0.315, 0.322, 0.341, 0.335, 0.301, 0.239, 0.178],
  // birch
  [0.018, 0.018, 0.018, 0.018, 0.042, 0.089, 0.192, 0.217, 0.229, 0.225, 0.202, 0.119],
  // spruce
  [0.158, 0.328, 0.336, 0.323, 0.283, 0.249, 0.233, 0.205, 0.172, 0.139, 0.117, 0.083],
  // fir
  [0.018, 0.208, 0.242, 0.245, 0.235, 0.228, 0.194, 0.178, 0.146, 0.124, 0.105, 0.075],
  // pine
  [0.016, 0.016, 0.016, 0.016, 0.016, 0.016, 0.018, 0.193, 0.241, 0.282, 0.26, 0.166],
  // bush
  [0.052, 0.06, 0.169, 0.337, 0.563, 0.643, 0.669, 0.641, 0.589, 0.505, 0.314, 0.14],
  // maple
  [0.025, 0.025, 0.025, 0.151, 0.301, 0.384, 0.42, 0.429, 0.398, 0.339, 0.246, 0.144],
  // chestnut
  [0.036, 0.036, 0.066, 0.23, 0.374, 0.474, 0.516, 0.513, 0.494, 0.473, 0.41, 0.274],
  // fruit
  [0.03, 0.03, 0.03, 0.113, 0.228, 0.452, 0.508, 0.54, 0.538, 0.503, 0.43, 0.264],
  // blue spruce
  [0.326, 0.333, 0.328, 0.311, 0.288, 0.256, 0.219, 0.187, 0.155, 0.135, 0.101, 0.073],
  // larch
  [0.017, 0.017, 0.247, 0.301, 0.297, 0.265, 0.246, 0.221, 0.189, 0.158, 0.135, 0.105],
  // thuja
  [0.137, 0.205, 0.198, 0.194, 0.186, 0.183, 0.169, 0.159, 0.148, 0.13, 0.111, 0.088],
];

/** Pairs of radius and height: the foot, the middle of each band and the tip. */
export const treeOutlines: readonly Float64Array[] = outlineRadii.map((radii) =>
  Float64Array.from([
    radii[0] as number,
    0,
    ...radii.flatMap((radius, band) => [radius, (band + 0.5) / radii.length]),
    0,
    1,
  ]),
);
