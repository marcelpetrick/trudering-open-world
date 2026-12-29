// SPDX-License-Identifier: GPL-3.0-or-later
import type { Page } from "@playwright/test";

type Probe = Readonly<{
  left: number;
  top: number;
  width: number;
  height: number;
  colour:
    | "sky"
    | "asphalt"
    | "paving"
    | "kerb"
    | "car"
    | "glass"
    | "plaster"
    | "flatSky"
    | "paint"
    | "signalRed"
    | "signalGreen"
    | "lamp"
    | "wood"
    | "violet";
}>;

export async function pixelRatios(page: Page, png: Buffer, probes: readonly Probe[]) {
  return page.evaluate(
    async ({ base64, regions }) => {
      const image = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${base64}`)).blob(),
      );
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Missing 2D context for screenshot probes.");
      context.drawImage(image, 0, 0);
      image.close();

      return regions.map(({ left, top, width, height, colour }) => {
        const { data } = context.getImageData(left, top, width, height);
        let matching = 0;
        for (let offset = 0; offset < data.length; offset += 4) {
          const red = data[offset] ?? 0;
          const green = data[offset + 1] ?? 0;
          const blue = data[offset + 2] ?? 0;
          const low = Math.min(red, green, blue);
          const high = Math.max(red, green, blue);
          const neutral = high - low < 18;
          const matches = {
            sky: blue > red + 12 && blue > green + 4,
            asphalt: neutral && low > 8 && high < 80,
            paving: neutral && low > 80 && high < 155,
            kerb: neutral && low >= 155 && high < 200,
            car: red > green + 25 && red > blue + 25,
            // Window panes: dark grey-blue glass; plaster: light and nearly grey (REQ-023).
            glass: high < 140 && blue >= red && blue - red < 40,
            plaster: low > 150 && high - low < 40,
            // The flat sky colour of the low quality (0xadc9df), within 3 levels.
            flatSky:
              Math.abs(red - 173) <= 3 && Math.abs(green - 201) <= 3 && Math.abs(blue - 223) <= 3,
            paint: high - low < 27 && low > 140,
            signalRed: red > 220 && green < 140 && blue < 115,
            signalGreen: green > 220 && red < 145 && blue < 210,
            lamp: red > 225 && green > 195 && blue > 155,
            // Fresh wood under torn bark (REQ-076): a light yellow brown.
            wood: red > 120 && red > green + 12 && green > blue + 15,
            // The violet of the paint shop (0x6a3d8f), in the sun and in the shade.
            violet: red > green + 12 && blue > red + 12,
          };
          if (matches[colour]) matching++;
        }
        return matching / (width * height);
      });
    },
    { base64: png.toString("base64"), regions: probes },
  );
}
