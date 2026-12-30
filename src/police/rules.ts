// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The numbers of the rules and of the driving of the police chase (REQ-051) in one place. The
 * look of the car is in model.ts and the sound in audio/siren.ts. Lengths in metres, times in seconds
 * of game time, speeds in m/s. The rules are first guesses for the owner to judge in the game.
 */
export const POLICE = {
  /** Fixed steps per second: chase and police car both advance one 60 Hz tick per call. */
  stepsPerSecond: 60,

  // Start.
  /** This many counted hits within hitWindow start a chase. */
  hitsToStart: 4,
  hitWindow: 30,
  /** The same object counts again after this long. */
  sameObjectAgain: 5,

  // Catch.
  /**
   * The police car is this close and the player slower than catchSpeed for catchTime. A vehicle
   * longer than the red car adds the difference to this, to stopRange and to arrived (space.ts).
   */
  catchRange: 7,
  catchSpeed: 10 / 3.6,
  catchTime: 1.5,
  /** Leaving the car this close to the police car is a catch at once. */
  leaveCarRange: 15,
  /** The player's car is held this long. */
  holdTime: 5,
  /** With the arrest scene (REQ-061) they are held until it ends, and never longer than this. */
  sceneMost: 15,
  /** No new chase starts this long after the hold. */
  quietTime: 20,

  // Escape.
  /** Farther away than this for escapeTime ends the chase. */
  escapeRange: 250,
  escapeTime: 15,
  /** The longest chase. */
  chaseTime: 120,
  /** The police car waits this long, this near to the house where the player hides (REQ-065). */
  hideTime: 20,
  hideRange: 30,

  // The police car appears and disappears.
  spawnMin: 80,
  spawnMax: 150,
  /** Free distance to other cars at the place where it appears. */
  spawnSpacing: 12,
  /** Seconds of the trial chase while the game loads, and the same again driving off. */
  warmUpTime: 2,
  /** In the trial chase the street is closed this far ahead of the car. */
  warmUpGap: 25,
  /** Seconds between two tries to find a place. */
  spawnRetry: 0.5,
  /**
   * The police cars of a chase (REQ-061): each comes this many seconds after the start and has this
   * top speed. The first one is the strongest. More cars come only while the player gets away.
   */
  cars: [
    { after: 0, maxSpeed: 90 / 3.6 },
    { after: 4, maxSpeed: 90 / 3.6 },
    { after: 25, maxSpeed: 90 / 3.6 },
    { after: 50, maxSpeed: 90 / 3.6 },
  ],
  /**
   * The hardest chase: each police car that the player rams calls so many more (wantedCars), and
   * there are never more cars than `most`.
   */
  perIncident: 2,
  most: 10,
  /**
   * REQ-104: what each deed weighs in the record of a player (record.ts). While two are wanted, the one
   * with more points has more police cars. A hit is the measure. What hurts the police weighs more: a
   * rammed police car, and most of all its end, which counts on top of the ram. An arrest clears the
   * record: the player has paid with the beating and the lost time, and the cars go to the other one. The
   * rammed police cars begin anew after an arrest too.
   */
  deeds: { hit: 1, ticket: 2, camera: 2, theft: 2, ram: 3, wreck: 5 },
  /** Of two wanted players the worse one gets at most so many of the ten cars; the rest is for the other. */
  shareMost: 7,
  /** The shares stay for so many seconds. */
  shareTime: 10,
  /**
   * The player rams a police car at this closing speed, with this speed of their own towards it. The
   * same car counts again after so many seconds without a contact.
   */
  ramClosing: 4,
  ramOwn: 3,
  ramApart: 2,
  /** One hit at 50 km/h ends a police car, or four at 25 km/h: the squares of the speeds add up. */
  wreckSpeed: 13.8,
  /** Without room for one more wreck such a car stands until nobody has looked for so long. */
  deadTime: 2,
  /** The banner says this long that more police cars come. */
  noticeTime: 3,
  /** Seconds between two of these cars, and from the loss of a car to the next one. */
  dispatchGap: 1.5,
  replaceAfter: 3,
  /** Out of view and farther away than this (m) a car drops out: another one can be closer. */
  lostRange: 160,
  /** Out of view it also drops out after it has held up the others for so many seconds. */
  holdUpTime: 1.5,
  /** The gap (m) between two of them that stand or drive in a queue. */
  crowdGap: 0.8,
  /** They share one way to the player, which is found again after so many seconds. */
  wayAge: 1,
  /** A later car comes from another side: the cosine of the angle to each other one is below this. */
  otherSide: 0.5,
  /** Among the unseen places, those with a way at most this much longer than the best. */
  spawnChoice: 60,
  /** While it drives off, it goes once it is out of view and this far away. */
  goneRange: 60,
  /** Out of view it also goes after this long without progress, boxed in beside the player. */
  goneStuck: 20,
  /** This far away it goes in any case: houses and haze hide it there. */
  goneFar: 300,
  /** It is taken away after this long at the latest. */
  leaveTime: 60,
  /** The place it drives off to is this far from the player: a bit more than goneFar. */
  leaveMin: 310,
  leaveMax: 450,

  // Driving.
  maxSpeed: 90 / 3.6,
  /** Speed while it drives off: 50 km/h. */
  leaveSpeed: 50 / 3.6,
  acceleration: 4.5,
  braking: 7,
  /** Sideways acceleration that sets the speed in bends. */
  cornering: 6,
  /** The tightest turn is a circle of this radius. */
  turnRadius: 4.5,
  /** It turns round and backs off at this speed. */
  crawlSpeed: 4,
  /** A target more than this angle (rad) aside and closer than two turn radii: back off first. */
  backAngle: 1,
  /** It aims this far ahead on its lane: aimBase + aimTime * speed, at most aimMax. */
  aimBase: 4,
  aimTime: 0.5,
  aimMax: 16,
  /** The lanes ahead are listed this far: the braking distance from 90 km/h and a bit more. */
  wayAhead: 80,
  /** The way ahead is read in pieces of this length to find the bends. */
  bendStep: 5,
  /** Seconds between two looks at where the player is on the lanes. */
  replanTime: 1,
  /** The player is behind the car once they are this far (rad) aside. */
  passedAngle: 2.5,
  /** A turn round costs as much as a detour of this length. */
  turnCost: 40,
  /** Farther than this from its lane, the car looks for a new one within laneSearch. */
  offLane: 8,
  laneSearch: 40,
  /** The player's lanes are looked for in these circles, until one holds a lane. */
  playerSearch: [30, 120, 480],
  /**
   * Lanes this much farther from the player than the closest one lead there too. The next value
   * counts when no way leads there, as on a one-way street that begins at the edge of the area.
   */
  playerLanes: [6, 30, 60],

  // The last metres.
  directRange: 40,
  /** Once it drives straight at the player, it does so up to this distance. */
  directKeep: 50,
  /** Seconds between two looks for a free line to the player: ten steps. */
  lookTime: 1 / 6,
  /** It stops with its centre this far from the player. */
  stopRange: 5,

  // Other cars.
  /** The gap it keeps to a car ahead (IDM): time gap, least gap, hardest braking. */
  timeHeadway: 0.5,
  minimumGap: 1.5,
  hardestBraking: 9,
  /** It looks this far ahead for them. */
  trafficRange: 45,
  /** Free width between two cars that pass. */
  sideGap: 0.3,
  /** A car this close to the player's place is the player's own car. */
  ownCar: 3,
  /** The lane beside must be free this far ahead to pass. */
  passRange: 30,
  /**
   * It passes at least this far to the left, if walls and trees leave room: on a one-way street,
   * and on a narrow one, whose lanes lie closer together than two cars need.
   */
  passLeast: 2.6,
  /** Sideways speed to the opposite lane and back. */
  passShift: 4,

  // Round a queue and off the street (detour.ts).
  /** Within this distance the car looks for a way to the player's car itself. */
  nearRange: 45,
  /** A player farther than this from every lane, or this much closer than by road, is off it. */
  offStreet: 5,
  shortCut: 40,
  /** It has arrived this far from the player, in line of sight or not: inside catchRange. */
  arrived: 6,
  /** Its circles are a bit wider than turnRadius, so that it can correct itself. */
  detourRadius: 5,
  detourSpeed: 11,
  /** It aims this many seconds ahead on its way. */
  detourAim: 0.25,
  /** Free width around the car. */
  detourMargin: 0.25,
  /** Squares flooded in one step. */
  floodShare: 200,
  /** Squares flooded in one search at most. Some yards of the real map need more than 60,000. */
  floodSquares: 120_000,
  /** Places looked at in one step, and in one search at most. */
  detourShare: 20,
  detourPlaces: 2500,
  /** Seconds until the next search after one that found no way. */
  detourRetry: 2,
  /** Seconds until it looks for a way to the player again: whoever was in the way may have gone. */
  missedRetry: 8,
  /** A car ahead that is slower than this and closer than heldRange holds the police car up. */
  heldSpeed: 5,
  heldRange: 25,
  /** It gets back to its lane at most this far ahead, behind the queue. */
  detourAhead: 75,
  /** Beside the street a metre costs this much, so it uses the oncoming lane first. */
  sidewalkPrice: 1.6,
  /** The prices are known this far around the car and its goal. */
  priceRange: 25,
  /** A way to the player is out of date when they are this far from its end. */
  movedOn: 5,
  /** Other cars drive on for this long at most in its plans. */
  foresight: 1,
  /** It aims where the player will be in this time at most. */
  leadTime: 1.5,

  // Stuck.
  /** Slower than this it stands. */
  standing: 0.5,
  /** It waits this long behind a car before it backs off. */
  waitTime: 3,
  /** A way out past the player's car costs as much as a detour of this length. */
  blockedCost: 100,
  /** It backs off after standing this long although it wants to drive. */
  stallTime: 0.6,
  backTime: 1.4,
  /** Less than stuckRange of progress in stuckTime: it starts again at a new unseen place. */
  stuckRange: 8,
  stuckTime: 8,
  /** Turning by this much (rad) on the spot is progress too, up to half a turn in all. */
  turnProgress: 0.5,
} as const;

/**
 * How many police cars a chase wants (REQ-061) when `due` of them have come by time alone and the
 * player has rammed police cars `incidents` times.
 */
export function wantedCars(due: number, incidents: number): number {
  return Math.min(POLICE.most, due + POLICE.perIncident * incidents);
}

/** Seconds of game time as a whole number of fixed steps. */
export function steps(seconds: number): number {
  return Math.round(seconds * POLICE.stepsPerSecond);
}
