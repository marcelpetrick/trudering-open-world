// SPDX-License-Identifier: GPL-3.0-or-later
// The table of the layers for the scene benchmark (REQ-073): pure functions, unit-tested.

export type Pass = "main" | "sun" | "movers";
export interface Work {
  calls: number;
  triangles: number;
}

/** What the page adds up over the measured frames of a scene (layerCount.ts). */
export interface LayerSums {
  frames: number;
  /** Redraws of the cached shadow maps of the houses and trees. High has two of them. */
  sunRedraws: number;
  work: Record<string, Record<Pass, Work>>;
  /** Samples of how often the picture is filled: 1 is once per pixel. */
  pixels: {
    all: number;
    /** Share of the pixels that are drawn more than once. */
    twice: number;
    layers: Record<string, number>;
  }[];
}

export interface LayerRow {
  readonly layer: string;
  /** Triangles per frame in the picture. */
  readonly main: number;
  /** Triangles per redraw of a cached shadow map. Most frames redraw none. */
  readonly sun: number;
  /** Triangles per frame in the shadow map of what moves. */
  readonly movers: number;
  readonly calls: number;
  readonly pixels: number;
  /** Percent of the pixels that are drawn more than once; only for all layers together. */
  readonly twice?: number;
}

const round = (value: number) => Math.round(value * 100) / 100;
const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);

/** The work per frame of all layers together and of each one, the most triangles first. */
export function layerRows({ frames, sunRedraws, work, pixels }: LayerSums): LayerRow[] {
  const mean = (values: readonly number[]) => total(values) / Math.max(1, values.length);
  const layers = Object.entries(work).map(([layer, passes]) => ({
    layer,
    main: Math.round(passes.main.triangles / frames),
    sun: Math.round(passes.sun.triangles / Math.max(1, sunRedraws)),
    movers: Math.round(passes.movers.triangles / frames),
    calls: round(total(Object.values(passes).map(({ calls }) => calls)) / frames),
    pixels: round(mean(pixels.map((sample) => sample.layers[layer] ?? 0))),
  }));
  layers.sort((a, b) => b.main - a.main);
  const sum = (name: "main" | "sun" | "movers" | "calls") =>
    round(total(layers.map((row) => row[name])));
  return [
    {
      ...{ layer: "all", main: sum("main"), sun: sum("sun"), movers: sum("movers") },
      calls: sum("calls"),
      pixels: round(mean(pixels.map(({ all }) => all))),
      twice: Math.round(100 * mean(pixels.map(({ twice }) => twice))),
    },
    ...layers,
  ];
}

export function layerTable(scenes: Readonly<Record<string, readonly LayerRow[]>>): string {
  const number = (value: number) => value.toLocaleString("en-US");
  const lines = Object.entries(scenes).flatMap(([scene, rows]) =>
    rows.map(({ layer, main, sun, movers, calls, pixels, twice }) => {
      const more = twice === undefined ? "" : ` (${twice} % of the pixels more than once)`;
      const cells = [main, sun, movers, calls].map(number);
      return `| ${scene} | ${layer} | ${cells.join(" | ")} | ${pixels}${more} |`;
    }),
  );
  return [
    "| Scene | Layer | Triangles, picture | Triangles, one redraw of the sun map | Triangles, map of the movers | Draw calls | Times the picture is filled |",
    "|---|---|---:|---:|---:|---:|---:|",
    ...lines,
  ].join("\n");
}
