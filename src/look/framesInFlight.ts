// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: how many pictures are on their way through the graphics card. The game waits only when
 * two are. With one, a picture that takes 17 ms instead of 16 misses every second question of the
 * browser, and 60 pictures per second fall to 30. Without a limit a slow card would gather
 * pictures, and the keys would act later and later.
 */
export type SyncContext = Pick<
  WebGL2RenderingContext,
  | "SYNC_GPU_COMMANDS_COMPLETE"
  | "SYNC_STATUS"
  | "UNSIGNALED"
  | "fenceSync"
  | "getSyncParameter"
  | "deleteSync"
  | "isContextLost"
>;

/**
 * A second picture may wait only while pictures arrive within this time (ms). So the keys never act
 * much later than that, and a slow card, or a computer without one, draws one after the other.
 */
const SOON = 70;

export interface FramesInFlight {
  /** True while the card has as many pictures as it may have at `now` (ms). Ask before each one. */
  full(now: number): boolean;
  /** Call it after the last command of a picture that began at `now` (ms). */
  sent(now: number): void;
}

export function createFramesInFlight(gl: SyncContext): FramesInFlight {
  let waiting: { readonly fence: WebGLSync; readonly since: number }[] = [];
  /** How long the last finished picture took. The first one has to finish alone. */
  let took = Infinity;
  return {
    full(now) {
      // The fences of a lost context never signal.
      if (gl.isContextLost()) waiting = [];
      for (const { fence, since } of [...waiting]) {
        // Null: the context was lost and is back, so nothing will signal this fence (REQ-080).
        if (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED) break;
        gl.deleteSync(fence);
        waiting.shift();
        took = now - since;
      }
      return waiting.length >= (took <= SOON ? 2 : 1);
    },
    sent(now) {
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence) waiting.push({ fence, since: now });
    },
  };
}
