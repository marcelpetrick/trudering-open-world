// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: which pedestrians can ask for help.
import { describe, expect, it } from "vitest";
import { peopleNow } from "../../../src/missions/people";
import { createPedestrian, pedestrianPose, type Pedestrian } from "../../../src/npc/pedestrians";
import { newSplash } from "../../../src/npc/splash";
import { walkGraph } from "../npc/fixtures";

describe("peopleNow", () => {
  it("gives the place of each pedestrian; who jumps, shakes off water or scolds is busy", () => {
    const { walk } = walkGraph();
    const doing: readonly (readonly [Partial<Pedestrian>, boolean])[] = [
      [{}, false],
      [{ waited: 1 }, false],
      [{ looking: 1 }, false],
      [{ greeting: 1 }, false],
      [{ fleeing: 1 }, true],
      [{ splash: { ...newSplash("water", 0, 0, 0), begun: true } }, true],
      [{ scolding: 1 }, true],
    ];
    const people = doing.map(([change], id) => ({
      ...createPedestrian(id, 0, id, true, 1.4, 0.5, 0),
      ...change,
    }));
    expect(peopleNow(walk, people)).toEqual(
      people.map((person, i) => {
        const { x, z } = pedestrianPose(walk, person);
        return { id: person.id, x, z, busy: doing[i]?.[1] };
      }),
    );
  });
});
