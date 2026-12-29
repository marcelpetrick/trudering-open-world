// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-021: the lights of the shipped map for tests, wired as in src/main.ts. */
import { createJunctionLights, planSignals } from "../../../src/npc/lights";
import { signalGroups } from "../../../src/street/approaches";
import { carAspect, pedAspect } from "../../../src/street/signals";
import type { RealWorld } from "./crashWorld";

/** The lights of the map; `now` tells the seconds since the start. */
export function lightsOf(
  { graph, street }: Pick<RealWorld, "graph" | "street">,
  now: () => number,
) {
  const plan = planSignals(graph, street);
  const groupOf = signalGroups(plan.approaches);
  return createJunctionLights(
    graph,
    street.signalApproaches.map(([node]) => node),
    street.signals,
    (node, heading) => {
      const group = groupOf(node, heading);
      if (group === undefined) return "off";
      const aspect = carAspect(now() - (plan.offsets.get(node) ?? 0), group);
      return aspect === "redAmber" ? "red" : aspect;
    },
    {
      crossings: plan.crossings,
      phases: plan.signals,
      light: (signal) => {
        const { group, offset } = plan.signals[signal] as (typeof plan.signals)[number];
        return pedAspect(now() - offset, group);
      },
    },
  );
}
