// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-081: reads the map of the soft ground beside the game. Its answer is empty after an error. */
import { browserTools, readSoftBits, type SoftBitsRequest } from "./softBits";

// No frame waits for the worker, so it needs no pauses.
const tools = { ...browserTools, pause: () => Promise.resolve() };

self.onmessage = async ({ data }: MessageEvent<SoftBitsRequest>) => {
  try {
    const bits = await readSoftBits(data, tools);
    self.postMessage(bits, { transfer: [bits.buffer] });
  } catch {
    // The page reads the files again and names the one that is missing.
    self.postMessage(undefined);
  }
};
