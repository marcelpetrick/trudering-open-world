// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: which pedestrians can ask for help.
import { describe, expect, it } from "vitest";
import { peopleNow } from "../../../src/missions/people";
import { createPedestrian, pedestrianPose } from "../../../src/npc/pedestrians";
import { walkGraph } from "../npc/fixtures";

describe("peopleNow", () => {
  it("gives the place of each pedestrian; only one who jumps aside is busy", () => {
    const { walk } = walkGraph();
    const people = [1, 2, 3, 4, 5].map((id) => createPedestrian(id, 0, id, true, 1.4, 0.5, 0));
    const [, waiting, looking, greeting, fleeing] = people as [
      (typeof people)[number],
      (typeof people)[number],
      (typeof people)[number],
      (typeof people)[number],
      (typeof people)[number],
    ];
    waiting.waited = 1;
    looking.looking = 1;
    greeting.greeting = 1;
    fleeing.fleeing = 1;
    expect(peopleNow(walk, people)).toEqual(
      people.map((person) => {
        const { x, z } = pedestrianPose(walk, person);
        return { id: person.id, x, z, busy: person === fleeing };
      }),
    );
  });
});
