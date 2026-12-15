// SPDX-License-Identifier: GPL-3.0-or-later
/** Contents of the VERSION file, injected by vite.config.ts at build time. */
declare const __APP_VERSION__: string;

interface Window {
  /** Set to true after the first frame is rendered; the end-to-end test waits for it. */
  __ready?: boolean;
  /** Read-only view of the game state for the end-to-end tests; set once the world is loaded. */
  readonly __game?: {
    /** "walk", "car" or "fly". */
    readonly mode: string;
    readonly player: { readonly x: number; readonly z: number };
    readonly render: { readonly calls: number; readonly triangles: number };
    /** Redraws of the cached shadow map of buildings and trees so far. */
    readonly staticShadowUpdates: number;
    /** Car pose and walker visibility in the last drawn mover shadow map. */
    readonly shadow:
      | {
          readonly x: number;
          readonly z: number;
          readonly heading: number;
          readonly walkerVisible: boolean;
        }
      | undefined;
    /** Speed in m/s, positive forwards. */
    readonly car: {
      readonly x: number;
      readonly z: number;
      readonly heading: number;
      readonly speed: number;
    };
  };
}
