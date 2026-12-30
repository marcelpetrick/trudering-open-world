// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: the blades of grass and the flowers near a player. Low quality has only the ground. The code
 * and the map load late, once; an error clears the grass away, and the game goes on (REQ-080).
 */
import type { Camera, Object3D, Scene } from "three";
import { onGarageGround } from "../city/garage/site";
import type { loadWorld } from "../loadWorld";
import type { QualitySetting } from "../look/quality";
import type { Meadow, MeadowWorld } from "../meadow/open";
import type { Player } from "../players/player";
import type { PictureGuard } from "./picture";

export interface MeadowParts {
  /** The scenes of the tests have no grass. */
  readonly scenes: boolean;
  readonly quality: QualitySetting;
  readonly world: Awaited<ReturnType<typeof loadWorld>>;
  readonly ramps: MeadowWorld["ramps"];
  readonly goals: MeadowWorld["goals"];
  /** The figure of the player, below which the blades bend; it is made later. */
  readonly figure: () => Pick<Object3D, "visible" | "position">;
  readonly compile: (group: Object3D) => Promise<unknown>;
  readonly scene: Scene;
  readonly guard: PictureGuard;
  /** Gets what makes the grass again after a lost graphics context. */
  readonly remakes: (() => void)[];
}

export function createMeadowView(parts: MeadowParts) {
  const { world, guard, scene } = parts;
  let meadow: Meadow | undefined;
  let asked: Promise<void> | undefined;
  const part = guard.part("meadow", { off: () => meadow?.dispose() });
  async function plant() {
    if (parts.scenes || parts.quality !== "high" || !world.roads) return;
    const made = await (
      await import("../meadow/open")
    ).openMeadow({
      ...{ ...world, ramps: parts.ramps, coverAt: world.roads.coverAt },
      inHouse: (x, z) => world.collider.insideFootprint(x, z) || onGarageGround(x, z),
      ...{ houses: world.outlines, goals: parts.goals, photo: world.look?.pictures[0] },
      warn: guard.missing,
    });
    if (!made) return;
    await parts.compile(made.mesh);
    scene.add(made.mesh);
    meadow = made;
    parts.remakes.push(() => {
      made.renew();
    });
  }
  return {
    /** Loads the grass, once; resolves when it is there, or when there is none. */
    ready: () => (asked ??= plant()),
    /** Undefined until it has loaded. */
    get now() {
      return meadow;
    },
    /**
     * The grass of this picture; `most` limits the work for the ground that is new. Without a camera
     * there is none, as with two views (src/meadow/open.ts).
     */
    show({ play }: Player, camera: Camera | undefined, most?: number) {
      const { car, picnic, vehicle } = play;
      const figure = parts.figure();
      const who = {
        figure: figure.visible ? figure.position : undefined,
        blanket: picnic.phase === "idle" ? undefined : picnic.site,
        ...{ car, spec: vehicle.spec },
      };
      part.run(() => meadow?.show(camera, who, most), undefined);
    },
  };
}
