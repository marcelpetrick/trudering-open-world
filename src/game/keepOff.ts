// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where nothing is put down because the car grid does not know it: the ponds (REQ-102) and the railway
 * (REQ-058). The ponds come from the water in landclass.png (class 4), as [x, z, radius] (m). That
 * picture is too large to read for so few places. The railway comes from OpenStreetMap, as the game
 * draws none. keepOff.real.test.ts compares the ponds with the map and fails when it changes. Pure.
 */
export const PONDS: readonly (readonly [x: number, z: number, radius: number])[] = [
  [-2598, -1228, 3.5],
  [-2575, -1216, 4.5],
  [-2493, -1191, 5.5],
  [151.5, -926, 4],
  [217.5, -852, 2],
  [-2927.5, -808, 7],
  [-211, -662.5, 3],
  [39.5, -562, 3],
  [342.5, -531.5, 4.5],
  [-294, -498, 4.5],
  [-64, -488, 4.5],
  [-2989, -430, 4.5],
  [412, -407.5, 4.5],
  [-101, -312.5, 5.5],
  [-971, -257.5, 5.5],
  [850, -205.5, 4],
  [-610, -205, 3],
  [-1613, -185, 3],
  [841.5, -179.5, 5],
  [829, -166.5, 4],
  [-1058, -144, 3.5],
  [968.5, -130, 4.5],
  [-2757, -109, 5.5],
  [-2818.5, -98.5, 5.5],
  [38.5, -75, 5],
  [-1959.5, -69, 3.5],
  [-2283.5, -64.5, 3.5],
  [-987, -43, 3.5],
  [-2580.5, -34.5, 3],
  [-1297.5, -33, 5],
  [-1766.5, -18.5, 5.5],
  [-2605.5, 13, 4],
  [635.5, 32, 5.5],
  [-1198, 79.5, 5],
  [-402.5, 119.5, 8],
  [-2092.5, 120, 5.5],
  [-893, 135, 3],
  [432.5, 139.5, 4.5],
  [148.5, 196, 4.5],
  [143, 198, 5],
  [-41, 205, 4.5],
  [440.5, 206, 5.5],
  [136.5, 206.5, 4.5],
  [656.5, 213, 5.5],
  [973, 219, 6],
  [175, 279.5, 5.5],
  [-2267, 293, 4.5],
  [698.5, 305, 3.5],
  [693.5, 318, 5.5],
  [-2310, 346, 4.5],
  [-705, 346, 4.5],
  [-224, 354.5, 3.5],
  [-2314.5, 360.5, 3.5],
  [-2326, 400.5, 4],
  [-3, 430, 4.5],
  [576, 530.5, 5.5],
  [619.5, 553, 4],
  [-2249, 622.5, 4],
  [-1765.5, 669.5, 5],
  [178, 710, 5.5],
  [-1625, 739, 6.5],
  [-1567.5, 740.5, 4.5],
  [-1757.5, 809.5, 5],
  [310, 833.5, 4.5],
  [343, 840.5, 4],
  [502.5, 851.5, 3.5],
  [491.5, 852, 4],
  [-94, 892.5, 4],
  [315.5, 899, 4],
  [-129.5, 916, 4],
  [-1883.5, 1110.5, 6],
  [-1747.5, 1140, 3.5],
  [-1889.5, 1158, 4.5],
  [-1653, 1171, 4.5],
  [-1792.5, 1184, 5.5],
  [-1918, 1191.5, 3],
  [-1861.5, 1208.5, 4.5],
  [-1806.5, 1218, 5],
  [-1902.5, 1333.5, 5],
  [-1492, 1353, 4.5],
  [-1303, 1363, 3.5],
  [-1329, 1377, 6.5],
  [-1603, 1409, 4.5],
  [-1601, 1437, 5.5],
  [-1688.5, 1446.5, 0.5],
  [-1362, 1463.5, 2],
];

/**
 * The tracks in the open, as two strips of parallel tracks with their ballast: the line through the
 * middle as [x, z, reach to each side] (m). They hold up to 14 m more where the tracks end.
 */
export const RAILWAY: readonly (typeof PONDS)[] = [
  [
    [-481, -885, 3.5],
    [-441, -887, 16.5],
    [274, -692, 12.5],
    [862, -518, 10.5],
  ],
  [
    [-2478, -1466, 5.5],
    [-2409, -1473, 30],
    [-2055, -1374, 30],
    [-1866, -1310, 20],
    [-1738, -1267, 14.5],
    [-1212, -1117, 23],
    [-1185, -1082, 8],
  ],
];

/** The circles of the ponds hold the middles of all squares with water; so far away are their corners (m). */
const TO_CORNER = 0.71;

/** True when a round thing at a place touches no pond. */
export const isDry = (x: number, z: number, radius: number) =>
  PONDS.every(([px, pz, reach]) => Math.hypot(px - x, pz - z) >= reach + TO_CORNER + radius);

/** True when a round thing at a place stands on no track. A street may cross them all the same. */
export const isOffTracks = (x: number, z: number, radius: number) =>
  RAILWAY.every((strip) =>
    strip.every(([bx, bz, reach], i) => {
      const [ax, az, first] = strip[i - 1] ?? [bx, bz, reach];
      const [dx, dz] = [bx - ax, bz - az];
      const share = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
      const at = Math.min(1, Math.max(0, share));
      const gap = Math.hypot(ax + dx * at - x, az + dz * at - z);
      return gap >= first + (reach - first) * at + radius;
    }),
  );
