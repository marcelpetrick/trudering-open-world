// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: numbers stored as differences, low and high bytes apart (pipeline/deltas.py).
import { describe, expect, it } from "vitest";
import { readDeltas } from "../../src/deltas";

describe("readDeltas", () => {
  it("adds up the differences of one column", () => {
    // 5, 3, 3 and 700 are the steps +5, -2, 0 and +697: 10, 3, 0 and 1394 without a sign.
    const bytes = Uint8Array.of(10, 3, 0, 1394 & 255, 0, 0, 0, 1394 >> 8);
    expect(readDeltas(bytes, 0, 4)).toEqual(Uint16Array.of(5, 3, 3, 700));
  });

  it("puts the columns of a table side by side and starts each one at 0", () => {
    // Column 1 is 1, 2; column 2 is 4, 3. The byte before the table stays unread.
    const bytes = Uint8Array.of(99, 2, 2, 0, 0, 8, 1, 0, 0);
    expect(readDeltas(bytes, 1, 2, 2)).toEqual(Uint16Array.of(1, 4, 2, 3));
  });

  it("goes past both ends of the 16 bits and back", () => {
    // 0, 65535 and 32767: the steps -1 and -32768.
    const bytes = Uint8Array.of(0, 1, 255, 0, 0, 255);
    expect(readDeltas(bytes, 0, 3)).toEqual(Uint16Array.of(0, 65535, 32767));
  });

  it("does not change the file, so it can be read again", () => {
    const bytes = Uint8Array.of(10, 3, 0, 0);
    expect(readDeltas(bytes, 0, 2)).toEqual(readDeltas(bytes, 0, 2));
    expect(bytes).toEqual(Uint8Array.of(10, 3, 0, 0));
  });

  it("refuses a table that goes past the end of the file", () => {
    expect(readDeltas(new Uint8Array(8), 0, 2, 2)).toHaveLength(4);
    expect(() => readDeltas(new Uint8Array(7), 0, 2, 2)).toThrow("The file ends too early.");
    expect(() => readDeltas(new Uint8Array(8), 1, 2, 2)).toThrow("The file ends too early.");
  });
});
