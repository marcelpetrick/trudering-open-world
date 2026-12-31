// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the English texts of the dialogs, in the pattern of en.ts. They load with the dialogs
 * (src/ui/dialogs.ts): nothing of the start may import this file, only its type.
 */
import type { ColourId } from "../missions/paint";
import type { DecalId } from "../car/decalChoice";
import { english } from "./en";

const { list, num } = english;

// Some rows say the same on foot, in a vehicle and in the airplane.
const errand =
  "press it twice within 3 s to stop the running errand; when the errand is done, it closes the result";
const vehicles =
  "choose the red car, the buggy, the tank, the school bus or the bicycle, and its colour (while it stands)";
const options =
  "language, text size, time of day, car damage, police chases, the arrest scene, the turning map, the speedometer, the smooth picture and the technical details";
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
    /** Between two keys for the same, as in "F or Enter". */
    or: "or",
    touch: "Touch",
    touchHeads: ["Touch", "What it does"],
    settings: "Settings",
    settingHeads: ["Setting", "What it does"],
    /** REQ-083: where the decals are; the tables around it are those of the README. */
    decals:
      "The vehicle menu ({vehicles}) and the paint shop ({paint}, at a car repair shop) also put a decal on the " +
      "vehicle: racing stripes, hearts or a number. Each vehicle keeps its own.",
    /**
     * What each key does; a row without a mode has no use there. The help leaves out what no feature
     * does yet (src/game/actionTable.ts).
     */
    rows: {
      move: {
        keys: "{keys}",
        walk: "walk forwards and backwards",
        car: "accelerate, brake and reverse",
        fly: "fly forwards and backwards",
      },
      call: {
        keys: "{keys} (tap)",
        walk: "call your car: it drives up to you; hold {back} to walk backwards",
      },
      turn: {
        keys: "{keys}",
        walk: "step left and right",
        car: "steer",
        fly: "turn left and right",
      },
      run: {
        keys: "{keys}",
        walk: "run; on the pogo stick: bounce faster",
        car: "boost (hold): five times the acceleration for up to 5 s",
        fly: "fly faster",
      },
      look: {
        keys: "Mouse drag, wheel",
        walk: "look around, zoom",
        car: "look around (drag); on the way the view swings back after 2 s",
        fly: "look around, zoom",
      },
      back: { keys: "{keys} (hold)", car: "look straight back" },
      jump: {
        keys: "{keys}",
        walk: "on the pogo stick: hold to charge a big jump",
        car: "handbrake",
        fly: "climb (hold)",
      },
      repair: {
        keys: "{keys} (hold)",
        walk: "repair the car within 4 m",
        car: "repair the car: from 0 to 100 % in 3 s",
      },
      honk: {
        keys: "{keys}",
        walk: "on the pogo stick: honk",
        car: "honk; on the bicycle: ring the bell",
        fly: "honk",
      },
      fire: { keys: "{keys}", car: "in the tank: fire a paint shot", fly: "drop a balloon" },
      load: { keys: "{keys}", fly: "water or paint in the balloons" },
      enter: {
        keys: "{keys}",
        walk: "get in (within 4 m of the car, also from the pogo stick); take a car that stands; to borrow a bicycle, walk up to it",
        car: "get out",
      },
      vehicles: { keys: "{keys}", ...everywhere(vehicles) },
      pogo: { keys: "{keys}", walk: "get on or off the pogo stick" },
      picnic: {
        keys: "{keys}",
        walk: "set up or pack away a picnic (gets off the pogo stick first)",
      },
      /** One rule for all meanings (REQ-065, REQ-070, A-64): src/inside/doorKey.ts. */
      errand: {
        keys: "{keys}",
        walk: `accept the offered errand; ${errand}; at a house door you face: go in, or out again; there {use} is only the door, so step away from it for an errand; on the sports ground: throw peanuts to the crows, unless an errand is offered or done; leave the ground first to stop a running errand`,
        car: `accept the offered errand; ${errand}; at the start of a race: start it, and in a race: stop it, before any errand`,
        fly: errand,
      },
      paint: { keys: "{keys}", car: "paint the car at a car repair shop", fly: "sink (hold)" },
      plane: {
        keys: "{keys}",
        walk: "start the toy airplane",
        car: "start the toy airplane",
        fly: "leave the airplane on foot: beside it on the ground, with a parachute from the air",
      },
      sound: { keys: "{keys}", ...everywhere("sound off and on") },
      map: {
        keys: "{keys}",
        ...everywhere("show or hide the big map with the route; a click on it sets your goal"),
      },
      help: { keys: "{keys} or Esc", ...everywhere("show or hide this help") },
      about: {
        keys: "{keys}",
        ...everywhere("show or hide About: who made the game, the project link and the libraries"),
      },
      options: { keys: "{keys}", ...everywhere(`show or hide the options: ${options}`) },
      news: {
        keys: "{keys}",
        ...everywhere("show or hide What's new: every release with its date and time"),
      },
      minimap: { keys: "{keys}", ...everywhere("show or hide the map of the streets around you") },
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
        effect:
          "Car (get in), Take car (beside a car that stands), Call car (when the car is farther than 8 m), Fly, Picnic, Pogo",
      },
      pogo: { gesture: "Pogo buttons", effect: "Jump (hold for a big jump), Horn, Walk (get off)" },
      car: {
        gesture: "Car buttons",
        effect:
          "Gas, Brake, Boost (hold), Handbrake, Exit, Horn (on the bicycle: Bell), Fix (hold to repair), Paint (at a car repair shop), Fire (in the tank)",
      },
      fly: {
        gesture: "Fly buttons",
        effect:
          "▲ and ▼ fly up and down, Drop drops a balloon, Water or Paint changes what is in it, Horn honks, Walk leaves the airplane on foot",
      },
      errand: {
        gesture: "Errand button",
        effect:
          "accept the offered errand; Stop, tapped twice within 3 s, ends the running one; at the start of a race it is Race",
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
    /** What comes next: the task that builds it moves its text into `rows`. */
    next: {
      repair: "repair the car: from 0 to 100 % in 3 s",
      chute: "steer the parachute",
    },
  },
  about: {
    title: "About",
    who: "Who made it",
    maker: "Made by ",
    mail: "Mail: ",
    project: "Project: ",
    version: "Version: ",
    licence: "Licence: ",
    corrections: "Is a word wrong? Tell us on the project page.",
    libraries: "Libraries",
    tools: "Built with",
  },
  news: {
    title: "What's new",
    unreleased: "not released yet",
    /** Above the first release without bullets in the language; never shows in English. */
    older: "Older releases are described in English only.",
    /** The parts come as the browser writes them in this language; the clock is "15:49". */
    time: (at: { day: string; month: string; year: string; clock: string; zone: string }) =>
      `${at.day} ${at.month} ${at.year}, ${at.clock} ${at.zone}`,
  },
  sources: { title: "Sources and licences" },
  options: {
    title: "Options",
    carDamage: {
      label: "Car damage",
      note: "Off: crashes no longer harm your car. Damage it already has stays until you repair it.",
    },
    policeChases: {
      label: "Police chases",
      note: ({ hits, seconds }: { hits: number; seconds: number }) =>
        `${num(hits)} crashes into cars, signs, lamps or traffic lights within ${num(seconds)} s start a police chase; off, no chase starts and a running one ends.`,
    },
    arrestScene: {
      label: "Arrest scene",
      note: ({ seconds }: { seconds: number }) =>
        `After a catch, officers get out and beat you up as in a cartoon. Off: the catch only holds you for ${num(seconds)} s.`,
    },
    mapTurns: {
      label: "Map turns with me",
      note: "The way ahead is at the top of the small map. Off: north stays at the top.",
    },
    speedometer: {
      label: "Speedometer",
      note: "A dial while you drive or fly. Off: the speed stands in the text at the top.",
    },
    smoothPicture: {
      label: "Smooth picture",
      note: "On a slow graphics card the picture gets less sharp while you move. When you stand still, it is always sharp. Off: it is sharp all the time.",
    },
    textSize: "Text size",
    /** What the size on the screen is, in percent, and why it is less than the choice. */
    size: {
      tooLarge: ({ choice, shown }: { choice: number; shown: number }) =>
        `${num(choice)} % does not fit this window. It shows ${num(shown)} %, the largest that fits here.`,
      automatic: ({ shown }: { shown: number }) =>
        `Automatic picks ${num(shown)} % for this window.`,
      automaticLimited: ({ shown, largest }: { shown: number; largest: number }) =>
        `Automatic picks ${num(shown)} % for this window. The largest that fits here is ${num(largest)} %.`,
      chosen: ({ shown }: { shown: number }) => `The text shows at ${num(shown)} %.`,
      chosenLimited: ({ shown, largest }: { shown: number; largest: number }) =>
        `The text shows at ${num(shown)} %. The largest that fits here is ${num(largest)} %.`,
    },
    fpsBox: "Show technical details",
    details: ({ version }: { version: string }) =>
      `Frames per second at the top right, with a graph of the last 10 s, and the title of the game. A narrow or low window shows the frame rate small. A low window and a touch screen leave out the title. This is version ${version}.`,
    choices: {
      auto: "Automatic",
      off: "Off",
      small: "Small",
      large: "Large",
      day: "Day",
      night: "Night",
    },
    percent: ({ percent }: { percent: number }) => `${num(percent)} %`,
    time: "Time of day",
    timeFailed:
      "The night did not load, so it stays day. Check the connection and choose it again.",
    language: "Language",
    languageFailed: "The language did not load. Check the connection and choose it again.",
  },
  paint: {
    title: "Paint the car",
    colour: "Colour",
    colours: {
      red: "Red",
      yellow: "Yellow",
      orange: "Orange",
      green: "Green",
      turquoise: "Turquoise",
      blue: "Blue",
      violet: "Violet",
      white: "White",
      silver: "Silver",
      black: "Black",
    } satisfies Record<ColourId, string>,
    decal: "Decal",
    decals: {
      none: "None",
      stripes: "Stripes",
      hearts: "Hearts",
      number: "Number 7",
    } satisfies Record<DecalId, string>,
  },
  vehicles: {
    title: "Vehicles",
    legend: "Vehicle",
    names: {
      hatchback: "Red car",
      buggy: "Buggy",
      tank: "Tank",
      bus: "School bus",
      bicycle: "Kids’ bicycle",
    },
    /** One sentence on how it drives. */
    drives: {
      hatchback: "Fast on the street, half the grip on grass.",
      buggy: "Slower on the street, but quick on grass, up steep slopes and over kerbs.",
      tank: "Slow and heavy; turns on the spot and rolls over everything but houses.",
      bus: "Long and slow, with 12 seats; swing out wide in the bends.",
      bicycle: "Small and quiet, with a bell; goes through hedges, but not through fences.",
    },
    /** Why the vehicle cannot change now. */
    problems: {
      wreck: "Wait until the wreck has burnt out, then choose again.",
      moving: "Stop first, then choose again.",
      police: "Not now: the police hold you. Choose again when they have gone.",
      impounded: "Your car is impounded. Choose again a little later.",
    },
    noRoom: {
      hatchback: "No room here for the red car. Go to a free place and choose again.",
      buggy: "No room here for the buggy. Go to a free place and choose again.",
      tank: "No room here for the tank. Go to a free place and choose again.",
      bus: "No room here for the school bus. Go to a free place and choose again.",
      bicycle: "No room here for the kids’ bicycle. Go to a free place and choose again.",
    },
    /** These load after the start, or when the player chooses one. */
    loading: {
      buggy: "The buggy is on its way …",
      tank: "The tank is on its way …",
      bus: "The school bus is on its way …",
      bicycle: "The bicycle is on its way …",
    },
    notLoaded: {
      buggy: "The buggy did not load. Check the connection and choose again.",
      tank: "The tank did not load. Check the connection and choose again.",
      bus: "The school bus did not load. Check the connection and choose again.",
      bicycle: "The bicycle did not load. Check the connection and choose again.",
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
        `${num(hits)} hits on cars, signs, lamps or traffic lights within ${num(seconds)} s, or a speeding ticket`,
    },
    cars: {
      when: "Police cars",
      rule: ({
        first,
        later,
        more,
        most,
      }: {
        first: number;
        later: readonly number[];
        more: number;
        most: number;
      }) =>
        `${num(first)} at once, more after ${list(later.map((after) => num(after)))} s; ${num(more)} more for each police car you ram, at most ${num(most)}`,
    },
    caught: {
      when: "Caught",
      rule: ({ metres, kmh, seconds }: { metres: number; kmh: number; seconds: number }) =>
        `police within ${num(metres)} m while you move slower than ${num(kmh)} km/h for ${num(seconds)} s, or you get out near them`,
    },
    tank: {
      when: "In a tank",
      rule: "stand still and an officer runs to you and pulls you out",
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
        `more than ${num(metres)} m away from all of them for ${num(seconds)} s, or ${num(minutes)} minutes after the start or your last hit on a police car`,
    },
  },
  /** The dialog with the player's own keys (REQ-106). */
  twoPlayers: {
    legend: "Two players",
    open: "Race for two in the city",
    note: "Red and blue race at one keyboard in a split picture. The page loads anew for it.",
  },
  keys: {
    title: "Own keys",
    legend: "Keys",
    open: "Change the keys",
    failed: "The page with the keys did not load. Check the connection and open it again.",
    how: "Choose an action, then press its new key. Esc keeps the old key, Delete gives back the standard one.",
    set: "Keys for",
    sets: { alone: "One player", red: "Red", blue: "Blue" },
    race: "For the race of two at one keyboard. Each key belongs to one action of one player.",
    press: "press a key",
    none: "no key",
    waiting: ({ action }: { action: string }) =>
      `Press the new key for “${action}”. Esc keeps the old one.`,
    done: ({ action, keys }: { action: string; keys: string }) => `${action}: ${keys}.`,
    browser: "The browser or the system needs this key. Choose another one.",
    fixed: ({ key, action }: { key: string; action: string }) =>
      `${key} is always for “${action}”. Choose another key.`,
    taken: ({ key, actions }: { key: string; actions: string }) =>
      `${key} is in use for: ${actions}. Swap the keys?`,
    blocked: ({ key, actions, others }: { key: string; actions: string; others: string }) =>
      `${key} is in use for: ${actions}. They cannot take the old key, which is also for: ${others}. Choose another key.`,
    swap: "Swap the keys",
    leave: "Leave them",
    notKept: "The browser does not keep your keys. They hold until you close the page.",
    reset: ({ action }: { action: string }) => `Standard key for “${action}”`,
    resetSet: "Standard keys here",
    resetAll: "All standard keys",
    standard: "The standard keys are back.",
    always: "These keys never change",
    arrows: { up: "arrow up", down: "arrow down", left: "arrow left", right: "arrow right" },
    actions: {
      ...{ forward: "Forward", back: "Back", left: "Left", right: "Right" },
      call: "Call your car (tap)",
      run: "Run",
      boost: "Boost",
      faster: "Fly faster",
      lookBack: "Look back",
      jump: "Big jump on the pogo stick",
      handbrake: "Handbrake",
      climb: "Fly up",
      repair: "Repair the car",
      honk: "Horn",
      fire: "Fire in the tank",
      drop: "Drop a balloon",
      load: "Water or paint in the balloons",
      enter: "Get in and out",
      pogo: "Pogo stick",
      picnic: "Picnic",
      use: "Errands, doors and races",
      paint: "Paint the car",
      sink: "Fly down",
      fly: "Take off and land",
      giveUp: "Give up",
      vehicles: "Vehicles",
      sound: "Sound",
      map: "Big map",
      help: "Help",
      about: "About",
      options: "Options",
      news: "What's new",
      minimap: "Small map",
      close: "Close",
      pause: "Pause",
    },
  },
  /** The question of the police after a catch (REQ-100). */
  quiz: {
    title: "The police have a question",
    /** One of them, as the officer says it. */
    lines: [
      "No fine today. Only maths!",
      "Solve this one and I never saw you.",
      "The calculator stays in the glove box!",
      "Breathe in, breathe out, multiply.",
      "My colleague bets a pretzel that you know it.",
      "You may use your fingers. Your toes too.",
      "You drive like a rocket. Can you count like one?",
      "My granny knows this one in her sleep.",
    ],
    how: ({ a, b }: { a: number; b: number }) => `How much is ${num(a)} × ${num(b)}?`,
    answer: "Answer",
    erase: "Delete the last digit",
    again: "Type a number, please.",
    right: "Correct! Well done. Drive carefully!",
    wrong: ({ a, b, result, seconds }: { a: number; b: number; result: number; seconds: number }) =>
      `Not quite: ${num(a)} × ${num(b)} = ${num(result)}. You are back at the start, on foot, and your car is impounded for ${num(seconds)} s.`,
  },
};
