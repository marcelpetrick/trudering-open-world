// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * From the catch to the end of the arrest scene (REQ-061): it waits until the cars stand, starts the
 * scene once per catch and says when and where the player is free. Without a scene the plain hold of
 * REQ-051 stays. It has no scene graph and no page.
 */
import type { Arrest, ArrestCue, ArrestSetting } from "./arrest";
import { SCENE } from "./arrest";
import type { ChasePhase, SceneState } from "./chase";
import { steps } from "./rules";

export interface CustodyView {
  readonly phase: ChasePhase;
  /** The player's vehicle and the nearest police car stand. */
  readonly standing: () => boolean;
  /** Where the scene takes place, or undefined when the figure has no room to get out. */
  readonly setting: () => ArrestSetting | undefined;
}

type Stage = "none" | "waiting" | "running" | "over" | "refused";

/** `enabled` reads the choice of REQ-052 in every step. */
export function createCustody(
  arrest: Pick<Arrest, "running" | "start" | "step" | "stop">,
  enabled: () => boolean,
) {
  let stage: Stage = "none";
  let waited = 0;
  let place: ArrestSetting["figure"] | undefined;
  let released: ArrestSetting["figure"] | undefined;

  function end(next: Stage) {
    if (stage === "running") {
      released = place;
      arrest.stop();
    }
    stage = next;
  }

  function begin({ standing, setting }: CustodyView) {
    waited += 1;
    if (!standing() && waited < steps(SCENE.settle)) return;
    const at = setting();
    place = at?.figure;
    stage = at && arrest.start(at) ? "running" : "refused";
  }

  return {
    /** For the rules of the chase (chase.ts). */
    get scene(): SceneState | undefined {
      if (stage === "over") return "over";
      return stage === "waiting" || stage === "running" ? "on" : undefined;
    },
    /** The player can do nothing now. */
    get busy(): boolean {
      return stage === "waiting" || stage === "running";
    },
    /** Where the figure stands in the running scene. */
    get place() {
      return stage === "running" ? place : undefined;
    },
    /** Set in the one step that ends the scene: the player is free here, beside the vehicle. */
    get released() {
      return released;
    },
    /** One fixed step of 1/60 s, after the step of the chase. Returns what is heard and seen. */
    step(view: CustodyView): readonly ArrestCue[] {
      released = undefined;
      if (view.phase !== "caught") {
        end("none");
        return [];
      }
      if (!enabled()) {
        end("refused");
        return [];
      }
      if (stage === "none") {
        stage = "waiting";
        waited = 0;
      }
      if (stage === "waiting") begin(view);
      else if (stage === "running") {
        const cues = arrest.step();
        if (!arrest.running) end("over");
        return cues;
      }
      return [];
    },
    /** The vehicle has exploded or the player was put elsewhere: no scene in this catch any more. */
    breakOff(): void {
      arrest.stop();
      stage = "refused";
    },
  };
}

export type Custody = ReturnType<typeof createCustody>;
