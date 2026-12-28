// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-079: reads the map of the lawns beside the game. Its answer is empty after an error. */
import { browserTools } from "../fx/softBits";
import { readLawnBits, type LawnRequest } from "./lawnBits";

self.onmessage = async ({ data }: MessageEvent<LawnRequest>) => {
  try {
    const bits = await readLawnBits(data, browserTools.open);
    self.postMessage(bits, { transfer: [bits.buffer] });
  } catch {
    self.postMessage(undefined);
  }
};
