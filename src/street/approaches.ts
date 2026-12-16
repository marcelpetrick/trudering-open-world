// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Links the traffic lanes of the road graph to the signal groups of their lights (REQ-021,
 * REQ-026). streetlife.json lists each controlled approach as [OSM node, travel heading,
 * group]; a lane that ends at that node and drives in that direction obeys that group.
 */

/**
 * A lane matches an approach when their travel directions differ by less than 30°. On the
 * shipped slice the true matches differ by at most 7°; a side arm without a light of its
 * own came in at 44° and must not take the light of the arm next to it.
 */
const APPROACH_MATCH = Math.cos(Math.PI / 6);

type Approach = readonly [heading: number, group: number];

/** Groups the approaches by OSM node. */
function approachesByNode(records: readonly (readonly [number, number, number])[]) {
  const byNode = new Map<number, Approach[]>();
  for (const [node, heading, group] of records) {
    byNode.set(node, [...(byNode.get(node) ?? []), [heading, group]]);
  }
  return byNode;
}

/**
 * The signal group of the approach a lane drives, or undefined when none is near its
 * heading. Lane headings are 0 along +z and turn toward +x; approach headings start at +x
 * and turn toward +z, so the cosine between them is sin(lane + approach).
 */
function approachGroup(approaches: readonly Approach[], laneHeading: number) {
  let best: number | undefined;
  let match = APPROACH_MATCH;
  for (const [heading, group] of approaches) {
    const cosine = Math.sin(laneHeading + heading);
    if (cosine > match) {
      match = cosine;
      best = group;
    }
  }
  return best;
}

/**
 * Returns the lookup for traffic lanes: the group for a lane that ends at `node` with the
 * lane heading `heading`, or undefined when no light controls that lane.
 */
export function signalGroups(records: readonly (readonly [number, number, number])[]) {
  const byNode = approachesByNode(records);
  return (node: number, heading: number) => approachGroup(byNode.get(node) ?? [], heading);
}
