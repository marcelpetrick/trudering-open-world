// SPDX-License-Identifier: GPL-3.0-or-later
// Every published release and what is new in it for the player (REQ-055), newest first.
// Add the entry with the release commit, without a time: the release build supplies it. After
// the release, write the time of the GitHub release here (docs/workflow.md, "Release and deploy").
// v0.6.0, v0.7.0, v0.9.0 and v0.26.0 were never published; the next release brought what is in them.

export interface Release {
  readonly version: string;
  /** When GitHub published it, in UTC; only the newest entry may lack it. */
  readonly released?: string;
  /** 1 to 5 bullets of at most 90 characters on what a player can see or do. */
  readonly changes: readonly string[];
}

export const RELEASES: readonly Release[] = [
  {
    version: "0.34.0",
    released: "2026-12-28T04:18:25Z",
    changes: [
      "Drive the school bus from stop to stop: people get on, ride along and get off again.",
      "Hold Shift in the car, buggy, tank or bus for 5 s of boost. A gauge shows what is left.",
      "Press B: each vehicle has its own horn, the bicycle rings a bell, and people turn round.",
      "The streets fill as far as your computer has time for: up to 600 people and 30 cars.",
      "Traffic, people and dogs need about a quarter less computing time.",
    ],
  },
  {
    version: "0.33.0",
    released: "2026-12-28T01:49:36Z",
    changes: [
      "Drive a school bus, or ride a bicycle with a cat on its rack. Press G to choose.",
      "Drop water and paint balloons from the airplane, and fire paint from the tank: press T.",
      "Speed checks at the street, up to ten police cars, and an officer who opens your tank.",
      "Twice the people and cars, dogs on a leash, jokes with subtitles, and fawns in the woods.",
      "English, Hrvatski, 中文 or Deutsch. Tap S to call the car, hold R for 3 s to repair it.",
    ],
  },
  {
    version: "0.32.0",
    released: "2026-12-27T20:56:35Z",
    changes: [
      "The three school yards have open gates, courts, goals and climbing frames.",
      "The airplane is faster: 200 km/h, on a dial of its own up to 220.",
      "The big map has a shape for each kind of place, and it shows the bus stops.",
      "At 10 km/h every car breaks through a hedge.",
      "Higher ramps for longer jumps, with earth in front of the one behind a hole.",
    ],
  },
  {
    version: "0.31.0",
    released: "2026-12-27T15:29:15Z",
    changes: [
      "A clear summer day: sharper shadows, richer colours, and shade below cars and trees.",
      "A calm display: the street name in a small sign, and the keys in the help (H).",
      "Drivers honk for a reason. Each type of car has its own horn, and some flash their lights.",
      "Put stripes, hearts or a racing number on the car, the buggy and the tank.",
      "Fewer short stops, roofs with eaves and gutters, and a sharp picture after a zoom.",
    ],
  },
  {
    version: "0.30.0",
    released: "2026-12-26T13:36:14Z",
    changes: [
      "Cars fold where they are hit. With the tank you can drive over them and press them flat.",
      "Ram a tree and its bark is torn. After enough hits it leans and falls.",
      "The game starts without long stops, and the loading screen names each step.",
      "Far streets, crow shadows and tyre smoke are smooth, without dots or hard edges.",
      "Hedges and trees lose thin leaves and twigs instead of green blocks.",
    ],
  },
  {
    version: "0.29.0",
    released: "2026-12-25T23:21:47Z",
    changes: [
      "Traffic, parked cars and taxis look real: eight types with glass, seats and number plates.",
      "Cars and the tank leave tracks on grass and lawns, and the tracks fade after a while.",
      "Driving is smoother, with far fewer short stops after a crash or when you call your car.",
      "The game loads less data: the map files are 17 % smaller.",
      "The FPS box and the touch buttons below it no longer move.",
    ],
  },
  {
    version: "0.28.0",
    released: "2026-12-25T14:55:57Z",
    changes: [
      "The game runs much more smoothly, with up to 60 pictures per second.",
      "An error in one part, a missing file or a lost picture no longer ends the game.",
      "Set the text size from 80 to 200 %. The new FPS box shows the last 10 seconds as a graph.",
      "When the police beat you up, you now answer with many new excuses and silly remarks.",
      "The big map zooms without a hitch, and nobody is pushed into a house any more.",
    ],
  },
  {
    version: "0.27.0",
    released: "2026-12-24T21:55:50Z",
    changes: [
      "Drift with the handbrake and hold the slide. Find ten wooden ramps and jump.",
      "Crows live on the sports ground. Press E to throw peanuts; soon they trust you.",
      "The engine, the gear lever and the handbrake have real, recorded sounds.",
      "Crashes push cars by their weight. Drivers get out, complain and drive on.",
      "A new bridge crosses the railway on Schmuckerweg.",
    ],
  },
  {
    version: "0.25.0",
    released: "2026-12-24T14:49:25Z",
    changes: [
      "Press E at a house door and walk in. Every house has its own rooms, always the same.",
      "The town grows: the Feldbergschule, its sports ground and 1 km around it.",
      "Leave the airplane in the air and glide down with a parachute.",
      "On foot, press S twice and your car comes to you.",
    ],
  },
  {
    version: "0.24.0",
    released: "2026-12-24T13:13:08Z",
    changes: [
      "Up to four police cars chase you, and officers beat you up as in a cartoon.",
      "M opens a big map: click a goal and follow the route. The small map turns with you.",
      "The sound is on U now, because M opens the map.",
      "A speedometer shows your speed, gear and kilometres, also in the airplane.",
      "The game runs more smoothly while you drive and fly, and cars wait when you come.",
    ],
  },
  {
    version: "0.23.0",
    released: "2026-12-23T22:02:02Z",
    changes: [
      "Press G for a vehicle: the red car, an offroad buggy or a tank, in ten colours.",
      "Up to 200 people walk the sidewalks, alone, in pairs and in groups.",
      "Hedges have leaves, fences have boards or wire, and trees fall beside the car.",
      "Parked cars slide when you hit them, and the traffic finds its way round.",
      "Doors, steps and shop signs sit right on every house.",
    ],
  },
  {
    version: "0.22.0",
    released: "2026-12-23T13:38:58Z",
    changes: [
      "Houses have real plaster, brick, wood and roof tiles, and windows with frames.",
      "Fences, hedges, trees and benches break when you hit them. Only houses hold.",
      "The police drive round queues, over the sidewalk and into yards to reach you.",
      "The game loads a little less data.",
    ],
  },
  {
    version: "0.21.0",
    released: "2026-12-23T11:50:55Z",
    changes: [
      "Fly a toy airplane. Press V to take off and V again to land.",
      "Walls, trees and the ground stop the airplane. You no longer fly through them.",
      "The car holds the road in fast bends and brakes the same at every speed.",
      "A slide builds up slowly, and you can catch it. Space still starts a drift.",
    ],
  },
  {
    version: "0.20.0",
    released: "2026-12-23T00:34:36Z",
    changes: [
      "Traffic lights are bigger and brighter, with a white edge.",
      "The map marks each junction with traffic lights. Press N, or tap Map on a phone.",
      "Drive at people and hear what the young shout, such as Six seven! or Digga, was?!",
    ],
  },
  {
    version: "0.19.0",
    released: "2026-12-22T19:45:03Z",
    changes: [
      "What's new: every release with its date and time. Press L, or open it from the help.",
    ],
  },
  {
    version: "0.18.0",
    released: "2026-12-22T17:42:52Z",
    changes: [
      "Fetch bread, groceries or medicine against the clock. Press E at your start place.",
      "Get points for each errand and beat your own best results.",
      "A violet way on the map and a violet beam in the street show the next stop.",
      "Stand still next to a pedestrian: they may ask you to take a lunch box to a school.",
      "Drive to one of seven car repair shops and press C, or tap Paint, for a new colour.",
    ],
  },
  {
    version: "0.17.0",
    released: "2026-12-22T14:49:32Z",
    changes: [
      "Hit four cars, signs, lamps or traffic lights in 30 seconds and the police chase you.",
      "Get away from the police, or they hold your car for five seconds.",
      "Press O for the options: turn police chases or car damage off.",
      "On a phone held sideways, the repair button no longer covers other buttons.",
    ],
  },
  {
    version: "0.16.0",
    released: "2026-12-22T01:21:30Z",
    changes: [
      "A second area to explore: 1 km around the Markgrafenschule.",
      "A map shows the streets around you. Press N, or tap Map on a phone.",
      "Press I to see who made the game, the project address and the libraries.",
    ],
  },
  {
    version: "0.15.0",
    released: "2026-12-21T17:02:45Z",
    changes: [
      "Bicycle stands and yellow post boxes stand at their real places.",
      "Cars park at the kerb where the street leaves room, and traffic keeps clear of them.",
      "A car that you send flying can knock over posts at the roadside.",
    ],
  },
  {
    version: "0.14.0",
    released: "2026-12-21T04:09:29Z",
    changes: [
      "Houses have front doors, garage doors, shutters, balconies, chimneys and dormers.",
      "Ram a traffic car hard from the side: it flies, rolls over and can land on its roof.",
      "Signs, lamps and traffic lights bend at the first hit and fall at the second.",
      "The car slides and leans in bends, with new engine and tyre sounds.",
      "Press J for a pogo stick: hold Space to jump 2.5 m high. Press H for the help.",
    ],
  },
  {
    version: "0.13.0",
    released: "2026-12-20T21:39:39Z",
    changes: [
      "Press P on foot for a picnic with the two cats, even in the middle of the street.",
      "Crashes dent the car where it was hit, break windows and tear off doors and bumpers.",
      "Hard hits bend the wheels, and walls scratch the paint. Hold R to repair it all.",
      "Thirteen kinds of trees, with needle trees in the gardens too.",
    ],
  },
  {
    version: "0.12.0",
    released: "2026-12-17T09:24:59Z",
    changes: [
      "A real sky with haze, houses with windows, and textures on roofs and ground.",
      "Streets have markings, lamps, benches, hedges and bus stops.",
      "Traffic lights work, and the traffic cars stop at red.",
      "Two speed traps flash red when you drive past faster than 50 km/h.",
      "Pedestrians always jump aside in time and shout at you.",
    ],
  },
  {
    version: "0.11.0",
    released: "2026-12-16T15:15:22Z",
    changes: [
      "Play on phones and tablets: a stick to move, a drag to look and big buttons.",
      "Hear the engine, the brakes, your footsteps and car horns. Press M to mute.",
      "New trees and bushes with real-looking leaves and needles.",
      "Hold R to repair the car.",
      "The box at the top shows the frames per second.",
    ],
  },
  {
    version: "0.10.0",
    released: "2026-12-16T12:47:06Z",
    changes: [
      "Real streets with asphalt, kerbs, sidewalks and zebra crossings.",
      "Two cats follow you on foot: a chubby red one and a skinny white one.",
      "Traffic cars pass a car that blocks their lane when the other lane is free.",
      "Pedestrians jump aside, stop to look at a crash and wave at you.",
      "The car speeds up twice as fast on the street as on other ground.",
    ],
  },
  {
    version: "0.8.0",
    released: "2026-12-15T23:04:59Z",
    changes: [
      "The car reaches 200 km/h and has six gears.",
      "Crashes dent the car and cost health. At 0 % it explodes, and you get a new one.",
      "Traffic cars drive through the streets and take turns at junctions.",
      "Pedestrians walk along the streets.",
    ],
  },
  {
    version: "0.5.0",
    released: "2026-12-15T21:04:24Z",
    changes: [
      "Blue and white street-name signs stand at the junctions, as in Munich.",
      "The box at the top names the street you are on.",
      "You walk, run and turn more naturally.",
    ],
  },
  {
    version: "0.4.0",
    released: "2026-12-15T10:13:36Z",
    changes: [
      "Drive the red car: press F next to it to get in, and F to get out.",
      "Walls and tree trunks stop the car.",
      "New trees that show more detail when you come close.",
      "The Sources button lists where the map data comes from.",
    ],
  },
  {
    version: "0.3.0",
    released: "2026-12-15T08:38:26Z",
    changes: [
      "Walk through the area with W, A, S and D. Hold Shift to run.",
      "Houses and tree trunks stop you.",
      "Press V to fly, and V again to walk.",
    ],
  },
  {
    version: "0.2.0",
    released: "2026-12-14T15:04:36Z",
    changes: [
      "First preview: the real houses, ground and trees 1 km around the Turnerschule.",
      "Fly over the area with W, A, S and D. Drag to look around.",
    ],
  },
];
