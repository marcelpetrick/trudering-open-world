// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The way to the next checkpoint for the minimap and the HUD (REQ-050). The network is searched
 * once per target. The route from the player is looked up at most twice a second.
 */
import type { Spot } from "./places";
import type { StreetField, StreetRoute, Streets } from "./streets";

/** Fixed 60 Hz steps between two routes. */
export const ROUTE_STEPS = 30;
/** The direction points to the spot this far ahead on the route (m). */
const LOOK_AHEAD = 15;

export interface GuideView extends StreetRoute {
  /** The direction to go: 0 faces +z, positive angles turn towards +x, as the car heading. */
  readonly heading: number;
}

export interface Guide {
  /**
   * Call it once per fixed step. It returns the same object until the next route. It returns
   * undefined without a target, without a street, and for up to half a second after a new target.
   */
  step(player: Spot, target: Spot | undefined): GuideView | undefined;
}

/** The spot at a distance along the route, or its end. */
function ahead(points: readonly Spot[], distance: number): Spot {
  let rest = distance;
  let last = points[0] as Spot;
  for (const point of points) {
    const length = Math.hypot(point.x - last.x, point.z - last.z);
    if (length > rest) {
      const share = rest / length;
      return { x: last.x + (point.x - last.x) * share, z: last.z + (point.z - last.z) * share };
    }
    rest -= length;
    last = point;
  }
  return last;
}

export function createGuide(streets: Streets): Guide {
  let field: { readonly target: Spot; readonly way: StreetField } | undefined;
  let view: GuideView | undefined;
  let shown: Spot | undefined;
  let wait = 0;
  const same = (a: Spot | undefined, b: Spot) => a?.x === b.x && a.z === b.z;

  return {
    step(player, target) {
      wait--;
      if (!target) {
        view = undefined;
        shown = undefined;
        return undefined;
      }
      if (!same(shown, target)) view = undefined;
      shown = target;
      if (wait > 0) return view;
      wait = ROUTE_STEPS;
      if (!field || !same(field.target, target)) field = { target, way: streets.toward(target) };
      const route = field.way.from(player.x, player.z);
      if (!route) return (view = undefined);
      const aim = ahead(route.points, LOOK_AHEAD);
      view = { ...route, heading: Math.atan2(aim.x - player.x, aim.z - player.z) };
      return view;
    },
  };
}
