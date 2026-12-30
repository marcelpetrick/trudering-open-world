// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it, vi } from "vitest";
import * as random from "../../../src/rng";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { alone } from "./alone";
import { graphOf, lane } from "./fixtures";

it("keeps an NPC with an unknown paint and shape visible as a point in the contact snapshot", () => {
  const graph = graphOf([
    lane(
      [
        [80, 0],
        [120, 0],
      ],
      36,
      [],
      { to: 0 },
    ),
  ]);
  const next = vi.spyOn(random, "createRng").mockReturnValue({
    next: () => 0,
    range: (min) => min,
    state: 0,
    int: (size) => (size === 2 ? 0 : -1),
  });
  try {
    const simulation = createNpcSimulation(graph, {
      carRing: { min: 60, max: 180, despawn: 200, target: 1 },
    });
    simulation.step(1 / 60, alone({ x: 0, z: 0 }));
    expect(simulation.cars.map(({ paint, variant }) => [paint, variant])).toEqual([[0, -1]]);

    const [box] = simulation.carBoxes();
    expect(box).toMatchObject({ z: 0, heading: Math.PI / 2, halfLength: 0, halfWidth: 0 });
    expect(box?.x).toBeCloseTo(80.1, 2);
    expect(box?.speed).toBeCloseTo(6, 1);
  } finally {
    next.mockRestore();
  }
});
