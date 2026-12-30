// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: brings the red cars, the buggies, the school buses and the larger vans into the traffic.
 * Their forms and their lanes are worked out after the first picture, a few milliseconds in each idle
 * turn, so the start is not slower and no picture waits. A type drives only when its form and its
 * shaders are there; until then other cars have its place. An error costs only this type.
 */
import type { Object3D } from "three";
import { bakeStreetModel } from "../car/streetModels";
import type { TakenMenu } from "../car/takenMenu";
import {
  ALL_SHAPES,
  BOX_VAN,
  BUGGY,
  BUS,
  HIGH_VAN,
  RED_CAR,
  isMenuType,
  type CarShape,
} from "../cars/carShapes";
import type { MenuForms } from "../cars/menuForm";
import { GEARS, type Gear } from "../cars/streetVehicles";
import { idly } from "../guard/later";
import { longWaySteps, type LongBody, type SurfaceAt } from "../npc/longWays";
import type { PeopleScene, People } from "../npc/scene";

/** A type on its two axles. */
function bodyOf(type: number): LongBody {
  const { length, width } = ALL_SHAPES[type] as CarShape;
  const { front, rear } = GEARS[type] as Gear;
  return { halfLength: length / 2, halfWidth: width / 2, front, rear };
}
export const BUS_BODY = bodyOf(BUS);
/** Both larger vans take the lanes on which the longer one fits. */
export const VAN_BODY = bodyOf(BOX_VAN);

/** The bus comes after the others of the menu: its code is not in that of the start. */
const TYPES = [RED_CAR, BUGGY, BUS, HIGH_VAN, BOX_VAN] as const;
/** What a type needs to drive: those of the usual mould have their form from the start. */
interface Ready {
  readonly type: number;
  readonly forms: MenuForms | undefined;
  readonly ways: ReadonlySet<number> | undefined;
}

export interface MenuTrafficOptions {
  readonly people: Pick<PeopleScene, "now" | "onPeople">;
  readonly page: Parameters<typeof idly>[0];
  readonly surfaceAt: SurfaceAt;
  /** Builds the shaders of a group. */
  readonly compile: (group: Object3D) => Promise<unknown>;
  /** Hears why a type does not come. */
  readonly failed: (error: unknown) => void;
  /** The models that the player gets with F; the traffic looks as they do. */
  readonly models: Pick<TakenMenu, "loadBus" | "prepare">;
}

export async function openMenuTraffic(options: MenuTrafficOptions): Promise<void> {
  const { people, page, surfaceAt, compile, failed, models } = options;
  /** It may be another one after each wait. */
  const layerNow = () => people.now;
  const ready: Ready[] = [];

  async function admit(layer: People, { type, forms, ways }: Ready) {
    if (forms) {
      layer.dress(type, forms);
      // Without the shaders the first picture with such a vehicle would stop the game (REQ-073).
      await compile(layer.object3d);
    }
    layer.simulation.admit(type, ways);
  }

  async function formsOf(type: number) {
    if (type === BUS) await models.loadBus();
    const model = await idly(page, models.prepare(type));
    return idly(page, bakeStreetModel(type, model));
  }
  const known = new Map<LongBody, ReadonlySet<number>>();
  async function waysOf(type: number, { graph }: People) {
    if (type === RED_CAR || type === BUGGY) return undefined;
    const body = type === BUS ? BUS_BODY : VAN_BODY;
    const ways = known.get(body) ?? (await idly(page, longWaySteps(graph, body, surfaceAt)));
    known.set(body, ways);
    return ways;
  }

  // After an error in the people there is a new layer (REQ-080): it gets all that is ready.
  people.onPeople((layer) => {
    for (const one of ready) void admit(layer, one).catch(failed);
  });
  for (const type of TYPES) {
    try {
      const layer = layerNow();
      if (!layer) return;
      const forms = isMenuType(type) ? await formsOf(type) : undefined;
      const made = { type, forms, ways: await waysOf(type, layer) };
      ready.push(made);
      const now = layerNow();
      if (now) await admit(now, made);
    } catch (error) {
      failed(error);
    }
  }
}
