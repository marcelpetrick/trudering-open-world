// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: everybody and everything of the race in the city: both cars on the grid, the second player with
 * their view, the contact of two vehicles, and the arches. It loads as one part (open.ts), as it draws.
 */
import { isBlocked } from "../../../car/collision";
import { createContacts } from "../../../car/contact";
import { createOwnModels } from "../../../car/ownModels";
import { redHatchback } from "../../../car/spec";
import type { Game } from "../../../game/features";
import { canEnterCar } from "../../../game/mode";
import { othersOf } from "../../../game/others";
import { createSecondPlayer, seatFirst } from "../../../game/secondPlayer";
import { joinPolice, type JoinedCase } from "../../../police/joinCase";
import { createReadings } from "../../../ui/gauges";
import { CITY_COURSE, gridOf } from "../course";
import { inGateway, roadsideOf } from "../roadside";
import { openScene } from "./scene";

type Pose = ReturnType<typeof gridOf>[number];

/** `boxes` are the halves of the page, red first. */
export async function castRace(game: Game, boxes: readonly HTMLElement[]) {
  const { crew, compile, groundAt, frame, join } = game;
  const [left, right] = gridOf(CITY_COURSE, redHatchback.length) as [Pose, Pose];
  const models = createOwnModels({ group: crew.garage, compile, heightAt: groundAt });
  const red = await models.make(0, "hatchback", "red", left);
  const blue = await models.make(1, "hatchback", "blue", right);
  seatFirst(crew, red);
  let wanted: JoinedCase | undefined;
  const second = createSecondPlayer(crew, {
    joinPolice: (host) => {
      wanted = joinPolice(game, host, boxes[1] as HTMLElement);
    },
    ...{ id: 1, vehicle: blue.vehicle, pose: right, frame, page: boxes[1] as HTMLElement },
    ...{ scene: game.scene, riders: game.borrowing.riders, gauges: createReadings() },
  });
  const inside = (x: number, z: number) => game.world.area.contains(x, z);
  crew.vehicles.meet(createContacts({ grid: game.grid, contains: inside }));
  const scene = openScene({ gates: CITY_COURSE.gates, groundAt, join, night: crew.night });
  const people = [crew.first, second] as const;
  const onStreet = ({ x, z }: { x: number; z: number }) =>
    game.world.roads?.surfaceAt(x, z) === "carriageway";
  /** They can get into their own vehicle from where they stand. */
  const nearOwn = (at: number) => {
    const { walker, car, session, vehicle } = (people[at] as (typeof people)[number]).person.play;
    return session.wreck === undefined && canEnterCar(walker, car, vehicle.spec);
  };
  /** Nobody wants a racer any more who has finished or given up; one who is held is free at once. */
  function endChase(at: number) {
    if (at === 0) game.police.leave(crew.first.person);
    else wanted?.leave();
  }
  /** The vehicle of a racer stands beside the road now. */
  function leaveRoad(at: number) {
    const { person, driving } = people[at] as (typeof people)[number];
    const { play } = person;
    const { spec } = play.vehicle;
    const taken = othersOf(game.players, person);
    const pose = roadsideOf(play.car, spec, {
      // The other racer needs all of the arch.
      onStreet: (x, z) => onStreet({ x, z }) || inGateway(CITY_COURSE.gates, { x, z }),
      isFree: (spot) =>
        inside(spot.x, spot.z) &&
        !isBlocked(game.grid(), { ...spot, speed: 0, steerAngle: 0 }, spec) &&
        taken.every(({ x, z, halfLength }) => {
          return Math.hypot(x - spot.x, z - spot.z) > halfLength + spec.length / 2;
        }),
    });
    if (!pose) return;
    // It stands still: a jump and a skid end here.
    play.session = { ...play.session, car: { ...pose, speed: 0, steerAngle: 0 } };
    driving.place(0);
    play.chase = undefined;
  }
  return { people, scene, leaveRoad, endChase, onStreet, nearOwn };
}
export type Cast = Awaited<ReturnType<typeof castRace>>;
