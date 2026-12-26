// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: makes work for the graphics card ready in small pieces, so that the page does not stand
 * still. The pictures are the same: only the order of the work changes.
 */
import { Mesh, Texture, type Object3D, type WebGLRenderer } from "three";
import { inTurns, type Steps } from "../guard/steps";
import { createFramesInFlight, type SyncContext } from "./framesInFlight";

/** So long the page waits before it asks the graphics card again (ms). */
const ASK_AGAIN = 4;

/**
 * Resolves when the graphics card has done all that it was told so far. The next command then does
 * not stop the page until there is room for it.
 */
export async function caughtUp(gl: SyncContext & Pick<WebGL2RenderingContext, "flush">) {
  const commands = createFramesInFlight(gl);
  commands.sent(0);
  gl.flush();
  while (commands.full(0)) await new Promise((done) => setTimeout(done, ASK_AGAIN));
}

/** So long it takes at most to notice that the graphics card has gone away (ms). */
const LOOK_AGAIN = 50;

/**
 * REQ-080: waits for an answer of the graphics card, but no longer than there is a card: three.js
 * waits for ever for one that has gone away. Resolves also when the card says no.
 */
export async function unlessLost(
  gl: Pick<WebGL2RenderingContext, "isContextLost">,
  ask: () => Promise<unknown>,
) {
  if (gl.isContextLost()) return;
  let answered = false;
  const answer = ask()
    .catch(() => undefined)
    .then(() => {
      answered = true;
    });
  const gone = async () => {
    while (!answered && !gl.isContextLost())
      await new Promise((done) => setTimeout(done, LOOK_AGAIN));
  };
  await Promise.race([answer, gone()]);
}

type ShaderOwner = Pick<WebGLRenderer, "info">;

/**
 * Uses each shader for the first time, one in each step. A browser that does not tell when a shader
 * is built stops the page at the first use.
 */
export function* shaderSteps({ info }: ShaderOwner): Steps<void> {
  for (const program of [...(info.programs ?? [])]) {
    // Another part of the page may have let go of it in the meantime.
    if (!info.programs?.includes(program)) continue;
    program.getUniforms();
    yield;
  }
}

/** Resolves when every shader of the renderer is built and used once. */
export async function shadersReady(renderer: WebGLRenderer) {
  await caughtUp(renderer.getContext() as WebGL2RenderingContext);
  await inTurns(shaderSteps(renderer));
}

/**
 * A stand-in for the renderer that draws nothing. It gives the shaders of each picture to the
 * graphics card, which builds them beside the page. Without it the first real use waits for them.
 */
export function createRehearsal(renderer: WebGLRenderer) {
  const shaders: Promise<unknown>[] = [];
  const stage = new Proxy(renderer, {
    get: (real, name): unknown =>
      name === "render"
        ? (...of: Parameters<WebGLRenderer["render"]>) => {
            shaders.push(real.compileAsync(...of));
          }
        : Reflect.get(real, name),
  });
  return {
    stage,
    /** Resolves when all shaders that the stage has seen are built and used once. */
    ready: async () => {
      await Promise.all(shaders);
      await shadersReady(renderer);
    },
  };
}

/** The picture has arrived, and the graphics card may not have it yet. */
function waits({ version, isRenderTargetTexture, image }: Texture): boolean {
  const picture = image as { complete?: boolean } | null | undefined;
  return version > 0 && !isRenderTargetTexture && !!picture && picture.complete !== false;
}

/** The textures of the materials that are drawn, each once. */
function texturesOf(scene: Object3D): Set<Texture> {
  const found = new Set<Texture>();
  scene.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return;
    for (const material of [(object as Mesh).material].flat())
      for (const value of Object.values(material) as unknown[])
        if (value instanceof Texture) found.add(value as Texture);
  });
  return found;
}

/** Puts the textures of the scene and `more` on the graphics card, one in each step. */
export function* uploadSteps(
  scene: Object3D,
  more: readonly Texture[],
  upload: (texture: Texture) => void,
): Steps<void> {
  for (const texture of new Set([...texturesOf(scene), ...more])) {
    if (!waits(texture)) continue;
    upload(texture);
    yield;
  }
}
