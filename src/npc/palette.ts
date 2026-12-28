// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The colours of the people, as sRGB hex. The `look` of a person is one number, and each part reads
 * its own bits of it, so somebody looks the same in the street and on a seat of the bus (REQ-090).
 */
export const TOPS = [
  ...[0x2b4c7e, 0xa33a3a, 0x3f6f4a, 0xd9cfc1, 0x4a4a4f, 0xc28d2c, 0x7b4f8c, 0x1f2a36, 0xe2e2df],
] as const;
export const LEGS = [0x2a3548, 0x3b3b3e, 0x6b5b45, 0x1d1f24, 0x56657a, 0x8a7f6e] as const;
export const SKINS = [0xf1c7a5, 0xe0ac86, 0xc68a62, 0x9a6440, 0x6e4529] as const;
export const HAIRS = [0x2b1d14, 0x5a3c22, 0x8c6a3e, 0xc9b27a, 0x9a9a96, 0x1a1a1a] as const;

const pick = (colours: readonly number[], bits: number) => colours[bits % colours.length] as number;

/** What somebody with this look wears. */
export const coloursOf = (look: number) => ({
  top: pick(TOPS, look),
  legs: pick(LEGS, look >>> 4),
  skin: pick(SKINS, look >>> 8),
  hair: pick(HAIRS, look >>> 12),
});
