// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the English texts of the dialogs, in the pattern of en.ts. They load with the dialogs
 * (src/ui/dialogs.ts): nothing of the start may import this file, only its type.
 */
import { english } from "./en";

const { list, num } = english;

// Some rows say the same on foot, in a vehicle and in the airplane.
const errand =
  "press it twice within 3 s to stop the running errand; when the errand is done, it closes the result";
const vehicles = "choose the red car, the buggy or the tank, and its colour (while it stands)";
const options =
  "text size, car damage, police chases, the arrest scene, the turning map, the speedometer and the technical details";
const everywhere = (text: string) => ({ walk: text, car: text, fly: text });

export const enMenus = {
  help: {
    title: "Help",
    summary:
      "Trudering open world is an open-world browser game of Munich-Trudering and Waldtrudering. " +
      "Its buildings, trees, terrain and streets are built from open map data of the Bavarian " +
      "survey office and OpenStreetMap.",
    buttons: {
      about: "About",
      map: "Map",
      vehicles: "Vehicles",
      options: "Options",
      news: "What's new",
      sources: "Sources and licences",
    },
    /** The headings of the sections, and of the columns of their tables. */
    keys: "Keys",
    keyHeads: ["Key", "Walking", "Driving", "Flying"],
    touch: "Touch",
    touchHeads: ["Touch", "What it does"],
    settings: "Settings",
    settingHeads: ["Setting", "What it does"],
    /** REQ-083: where the decals are; the tables around it are those of the README. */
    decals:
      "The vehicle menu (G) and the paint shop (C, at a car repair shop) also put a decal on the " +
      "vehicle: racing stripes, hearts or a number. Each vehicle keeps its own.",
    /** What each key does; a row without a mode has no use there (src/ui/controls.ts). */
    rows: {
      move: {
        keys: "W S ↑ ↓",
        walk: "walk forwards and backwards",
        car: "accelerate, brake and reverse",
        fly: "fly forwards and backwards",
      },
      call: { keys: "S twice", walk: "call your car: it drives up to you" },
      turn: {
        keys: "A D ← →",
        walk: "step left and right",
        car: "steer",
        fly: "turn left and right",
      },
      run: { keys: "Shift", walk: "run; on the pogo stick: bounce faster", fly: "fly faster" },
      look: { keys: "Mouse drag, wheel", walk: "look around, zoom", fly: "look around, zoom" },
      jump: {
        keys: "Space",
        walk: "on the pogo stick: hold to charge a big jump",
        car: "handbrake",
        fly: "climb (hold)",
      },
      repair: {
        keys: "R (hold)",
        walk: "repair the car within 3 m",
        car: "repair the car, +10 % per second",
      },
      enter: {
        keys: "F or Enter",
        walk: "get in (within 3 m of the car, also from the pogo stick)",
        car: "get out",
      },
      vehicles: { keys: "G", ...everywhere(vehicles) },
      pogo: { keys: "J", walk: "get on or off the pogo stick" },
      picnic: {
        keys: "P",
        walk: "set up or pack away a picnic (gets off the pogo stick first)",
      },
      /** One rule for all meanings (REQ-065, REQ-070, A-64): src/inside/doorKey.ts. */
      errand: {
        keys: "E",
        walk: `accept the offered errand; ${errand}; at a house door you face: go in, or out again; there E is only the door, so step away from it for an errand; on the sports ground: throw peanuts to the crows, unless an errand is offered or done; leave the ground first to stop a running errand`,
        car: `accept the offered errand; ${errand}`,
        fly: errand,
      },
      paint: { keys: "C", car: "paint the car at a car repair shop", fly: "sink (hold)" },
      plane: {
        keys: "V",
        walk: "start the toy airplane",
        car: "start the toy airplane",
        fly: "leave the airplane on foot: beside it on the ground, with a parachute from the air",
      },
      sound: { keys: "U", ...everywhere("sound off and on") },
      map: {
        keys: "M",
        ...everywhere("show or hide the big map with the route; a click on it sets your goal"),
      },
      help: { keys: "H or Esc", ...everywhere("show or hide this help") },
      about: {
        keys: "I",
        ...everywhere("show or hide About: who made the game, the project link and the libraries"),
      },
      options: { keys: "O", ...everywhere(`show or hide the options: ${options}`) },
      news: {
        keys: "L",
        ...everywhere("show or hide What's new: every release with its date and time"),
      },
      minimap: { keys: "N", ...everywhere("show or hide the map of the streets around you") },
    },
    gestures: {
      stick: {
        gesture: "Stick on the left",
        effect: "walk, steer or fly; push it far to run or to fly faster",
      },
      drag: { gesture: "Drag on the right", effect: "look around" },
      pinch: { gesture: "Pinch", effect: "zoom" },
      walk: {
        gesture: "Walk buttons",
        effect: "Car (get in), Call car (when the car is farther than 8 m), Fly, Picnic, Pogo",
      },
      pogo: { gesture: "Pogo buttons", effect: "Jump (hold for a big jump), Walk (get off)" },
      car: {
        gesture: "Car buttons",
        effect: "Gas, Brake, Handbrake, Exit, Fix (hold to repair), Paint (at a car repair shop)",
      },
      fly: {
        gesture: "Fly buttons",
        effect: "▲ and ▼ fly up and down, Walk leaves the airplane on foot",
      },
      errand: {
        gesture: "Errand button",
        effect: "accept the offered errand; Stop, tapped twice within 3 s, ends the running one",
      },
      door: {
        gesture: "Door button",
        effect: "at a house door you face: go in, or out again; it stands in the place of Picnic",
      },
      feed: {
        gesture: "Feed button",
        effect: "on the sports ground: throw peanuts to the crows; it stands in the place of Pogo",
      },
      minimap: {
        gesture: "Map button",
        effect: "show or hide the map of the streets around you",
      },
      map: {
        gesture: "Tap on the map",
        effect:
          "open the big map with the route; drag and pinch it, and tap a place to set your goal",
      },
      settings: {
        gesture: "⚙ button",
        effect: `look sensitivity, button opacity, sound and vibration; Vehicles opens the choice of the vehicle and its colour; Game options opens the options: ${options}`,
      },
      help: {
        gesture: "? button",
        effect:
          "show or hide this help; its About button shows who made the game, its Map button opens the big map, its Vehicles button opens the choice of the vehicle, its Options button opens the options, its What's new button lists the releases",
      },
    },
    /** What the settings in the address do: ?quality=low and ?quality=high. */
    quality: {
      low: "a flat sky and simpler light for slow devices; the browser remembers it",
      high: "sky dome, sky light and ground detail; the browser remembers it; with no choice, desktops get high and phones low",
    },
  },
  /** The rules of the police chase (REQ-051, REQ-061); the numbers are those of the game. */
  police: {
    title: "Police chase",
    heads: ["Police chase", "Rule"],
    /** One sentence below the table. */
    note: "Press O and clear Police chases to turn the chases off, or Arrest scene to be held without officers.",
    start: {
      when: "Chase starts",
      rule: ({ hits, seconds }: { hits: number; seconds: number }) =>
        `${num(hits)} hits on cars, signs, lamps or traffic lights within ${num(seconds)} s`,
    },
    cars: {
      when: "Police cars",
      rule: ({ first, later }: { first: number; later: readonly number[] }) =>
        `${num(first)} at once, more after ${list(later.map((after) => num(after)))} s`,
    },
    caught: {
      when: "Caught",
      rule: ({ metres, kmh, seconds }: { metres: number; kmh: number; seconds: number }) =>
        `police within ${num(metres)} m while you move slower than ${num(kmh)} km/h for ${num(seconds)} s, or you get out near them`,
    },
    airplane: {
      when: "In the airplane",
      rule: "the police follow but cannot catch you; you escape as on the ground",
    },
    held: {
      when: "After a catch",
      rule: ({ most, hold }: { most: number; hold: number }) =>
        `officers get out and beat you up as in a cartoon, for at most ${num(most)} s; with the arrest scene off you are held for ${num(hold)} s`,
    },
    escape: {
      when: "You escape",
      rule: ({ metres, seconds, minutes }: { metres: number; seconds: number; minutes: number }) =>
        `more than ${num(metres)} m away from all of them for ${num(seconds)} s, or after ${num(minutes)} minutes`,
    },
  },
};
