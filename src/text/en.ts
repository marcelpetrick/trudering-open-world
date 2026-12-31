// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the English texts that the game needs from the start, and the pattern for every other
 * language: whole sentences, and a function with one object where a value goes in. The texts of the
 * dialogs are in enMenus.ts and load with them.
 */
import { words } from "./words";

export const english = words("en");
const { num, plural } = english;
const pointsOf = (points: number) => plural(points, { one: "# point", other: "# points" });

/** What to press: a key, or a button on a touch screen. */
interface Press {
  readonly keys: string;
  readonly touch: string;
}

export const en = {
  page: {
    title: "Trudering open world – early preview",
    help: "help",
    sources: "Sources",
    /** After the credit of the survey office, whose German wording stays; hidden in German. */
    changed: "(changed)",
  },
  close: "Close",
  loading: {
    world: "Loading the world…",
    houses: "Building the houses and the trees…",
    streets: "Placing the streets, the people and the cars…",
    picture: "Preparing the first picture…",
  },
  /** The boxes that say why the game waits (REQ-080). */
  guard: {
    again: "Load again",
    lost: "The graphics card took the picture away. The game waits for it.",
    notBack: "The graphics card does not give the picture back. Load the game again.",
    stopped: "The game stopped because of an error. Load it again.",
    slowStart: "The game still loads. If nothing happens, check the connection and load again.",
    newRelease: "There is a new version of the game. Load the page again.",
    menu: "The menu did not load. Check the connection and try again, or load the page again.",
    /** A file that the game cannot start without. */
    needed: {
      list: "The game cannot start. The list of the world files did not load. Check the connection, then load again.",
      ground:
        "The game cannot start. The shape of the ground did not load. Check the connection, then load again.",
      walls:
        "The game cannot start. The walls of the houses did not load. Check the connection, then load again.",
      houses:
        "The game cannot start. The houses did not load. Check the connection, then load again.",
    },
    noPicture:
      "The game cannot start. This browser gives no 3D picture (WebGL 2). Switch on hardware acceleration or use another browser, then load again.",
    failed: "The game cannot start because of an error. Load again.",
  },
  /** How the player moves, for screen readers and beside a hidden dial. */
  mode: {
    walk: "Walk",
    fly: "Fly",
    pogo: "Pogo",
    inside: "Inside",
    hatchback: "Car",
    buggy: "Buggy",
    tank: "Tank",
    bus: "Bus",
    bicycle: "Bicycle",
    speed: ({ kmh }: { kmh: number }) => `${num(kmh)} km/h`,
    repairing: "Repairing",
  },
  /** The words on keys (REQ-106). The keys with a sign on them have none here. */
  keyNames: {
    ...{ Space: "Space", Enter: "Enter", Backspace: "Backspace" },
    ...{ Shift: "Shift", ShiftLeft: "Left Shift", ShiftRight: "Right Shift" },
    ...{ Insert: "Insert", Home: "Home", End: "End" },
    ...{ PageUp: "Page up", PageDown: "Page down" },
  },
  /**
   * The line of keys: what each does there. Its key cap comes from src/ui/keyLine.ts. A text names a key
   * by its action, as {use}: the name of the key that is set goes in there (fillKeys.ts).
   */
  line: {
    walk: "walk",
    drive: "drive",
    flight: "fly",
    steer: "steer",
    run: "run",
    faster: "faster",
    look: "drag to look",
    handbrake: "handbrake",
    climb: "up",
    sink: "down",
    repair: "repair",
    enter: "car",
    leave: "leave",
    vehicles: "vehicles",
    pogo: "pogo",
    picnic: "picnic",
    fly: "fly",
    land: "land",
    sound: "sound",
    map: "map",
    help: "help",
    hop: "steer",
    bounce: "fast",
    jump: "hold {jump} big jump",
    getOff: "get off",
    goOut: "at the door go out",
    boost: "boost",
    honk: "horn",
    fire: "fire",
    drop: "drop",
    load: "load",
  },
  health: {
    name: "Car health",
    now: ({ percent }: { percent: number }) => `Health ${num(percent)} %`,
  },
  sound: {
    muted: ({ key }: { key: string }) => `Muted (${key})`,
    on: ({ key }: { key: string }) => `Sound on (${key})`,
  },
  fps: { name: "Frames per second", unit: "fps", smooth: "smooth", fair: "fair", slow: "slow" },
  dial: {
    unit: "km/h",
    airspeed: "airspeed",
    total: ({ km }: { km: number }) => `${num(km, 1)} km`,
    trip: ({ km }: { km: number }) => `trip ${num(km, 1)}`,
  },
  jump: {
    longest: ({ length, seconds }: { length: number; seconds: number }) =>
      `Longest jump: ${num(length, 1)} m in ${num(seconds, 1)} s`,
    next: (jump: { length: number; seconds: number; best: number; bestSeconds: number }) =>
      `Jump: ${num(jump.length, 1)} m in ${num(jump.seconds, 1)} s · longest: ${num(jump.best, 1)} m in ${num(jump.bestSeconds, 1)} s`,
  },
  police: {
    stop: "Police: Please stop!",
    caught: "Police: Stopped!",
    more: "More police are on their way.",
    tank: "An officer pulls you out of the tank.",
  },
  ticket: {
    speed: ({ speed, limit }: { speed: number; limit: number }) =>
      `Ticket: ${num(speed)} km/h, ${num(limit)} allowed`,
  },
  /** What the edge of the map says when it throws the player back (REQ-102). */
  border: {
    thrown: [
      "Trudering does not want to let you go!",
      "Nice try! Trudering is that way.",
      "The world ends here. You fly home.",
      "Out of town? Not today!",
      "Thank you for flying with Trudering Air.",
    ],
  },
  /** Why the called car does not come (REQ-071). */
  call: {
    police: "Your car cannot come while the police hold you.",
    indoors: "Your car cannot come into a building. Go outside first.",
    air: "Come down first, then call your car.",
    towing: "Your car cannot come while it tows.",
    wreck: "Your car is a wreck. A new one waits at the start.",
    coming: "Your car is on its way.",
    near: "Your car is right here.",
    asNear: "Your car waits as near as it can.",
    /** It stands more than 15 m from where it should: on a street, or away from all of them. */
    nearby: ({ street }: { street: string }) => `Your vehicle stands nearby: ${street}.`,
    onMap: "Your vehicle stands nearby. The map shows it.",
    impounded: "Your car is impounded. Try again a little later.",
    notLoaded:
      "Your car cannot find its way: a file did not load. Check the connection and call again.",
  },
  /** The hint beside a car of the street (REQ-098). */
  take: {
    keys: "Press {enter} to take this car",
    touch: "Tap Take car to take this car",
  } satisfies Press,
  /** At the tank garage (REQ-105). */
  garage: {
    open: {
      keys: "Press {use} to open the tank garage",
      touch: "Tap Garage to open the tank garage",
    } satisfies Press,
    waits: "Clear the way: the tank comes out",
  },
  /** The hint box at a door and at the crows (REQ-065, REQ-070). */
  door: {
    in: { keys: "Press {use} to go in", touch: "Tap Door to go in" } satisfies Press,
    out: { keys: "Press {use} to go out", touch: "Tap Door to go out" } satisfies Press,
    /** An errand waits for the same key. */
    inFirst: "Press {use} to go in · step away from the door for the errand",
    outFirst: "Press {use} to go out · step away from the door for the errand",
    feed: {
      keys: "Press {use} to feed the crows",
      touch: "Tap Feed to feed the crows",
    } satisfies Press,
    stuck: "The door is stuck. Try again",
    notInside: "Not in the house: go out first",
  },
  /** What the next vehicles can do; nothing shows it yet (REQ-090, REQ-093, REQ-094, REQ-097). */
  boost: { name: "Boost", active: "Boost!", empty: "Empty", charge: "Boost charge" },
  reload: { name: "Reload", busy: "Reloading", ready: "Ready" },
  /** Before a subtitle: where somebody out of the picture is. */
  voice: { left: "From the left", right: "From the right", behind: "Behind you" },
  honk: "Horn",
  bell: "Bell",
  siren: "Siren",
  fire: "Fire",
  drop: "Drop",
  load: {
    water: "Water",
    paint: "Paint",
    nowWater: "Water balloons",
    nowPaint: "Paint balloons",
    missing: "The balloons did not load. Try again.",
  },
  chute: "{left}/{right} steer · {forward}/{back} faster, slower",
  bus: {
    stop: "Stop completely to let people on and off.",
    riders: ({ riders }: { riders: number }) =>
      plural(riders, { one: "# passenger", other: "# passengers" }),
    doors: "The doors are open. Please wait.",
    /** The way to the next stop, as the driver sees it. */
    next: {
      ahead: ({ metres }: { metres: number }) => `Next bus stop: ${num(metres)} m ahead`,
      left: ({ metres }: { metres: number }) => `Next bus stop: ${num(metres)} m to the left`,
      right: ({ metres }: { metres: number }) => `Next bus stop: ${num(metres)} m to the right`,
      behind: ({ metres }: { metres: number }) => `Next bus stop: ${num(metres)} m behind you`,
    },
  },
  /** The two maps and the line about the way (REQ-054, REQ-063); the signs are in mapText.ts. */
  map: {
    title: "Map",
    north: "N",
    around: "Map of the streets around you, north up",
    aroundTurned: "Map of the streets around you, the way ahead up",
    zoomOut: "Zoom out",
    zoomIn: "Zoom in",
    centre: "Centre on me",
    canvas:
      "Map, north up. Arrow keys move it, plus and minus zoom, Home centres it on you, Enter sets a goal in the middle or takes it away.",
    credit:
      "Map data: © OpenStreetMap contributors (ODbL), Bayerische Vermessungsverwaltung (CC BY 4.0)",
    /** What the marks mean, in the legend. */
    marks: {
      you: "you",
      vehicle: "your vehicle",
      police: "police",
      errand: "errand",
      own: "your goal",
      race: "race start",
      garage: "tank garage",
      stop: "bus stop",
      bakery: "bakery",
      supermarket: "supermarket",
      pharmacy: "pharmacy",
      car_repair: "car repair",
      school: "school",
    },
    /** The line about the way. */
    choose: "Click or tap the map to set a goal.",
    yourGoal: "Your goal",
    searching: ({ goal }: { goal: string }) => `${goal}: looking for the way …`,
    way: ({ goal, length }: { goal: string; length: string }) => `${goal}: ${length}`,
    nextNow: ({ street }: { street: string }) => `next: ${street} now`,
    nextIn: ({ street, length }: { street: string; length: string }) =>
      `next: ${street} in ${length}`,
    ownWaits: "your own goal waits",
    /** The answers to a choice on the map. */
    goalSet: "Goal set. Choose it again to take it away.",
    goalAway: "Goal taken away.",
    errandFirst: "The next stop of the errand is the goal. Stop or finish the errand first.",
    raceFirst: "The next gate of the race is the goal. Stop or finish the race first.",
  },
  /** REQ-099: the races. */
  race: {
    names: { short: "Short round", long: "Long round", field: "Field round" },
    gates: ({ gates }: { gates: number }) => plural(gates, { one: "# gate", other: "# gates" }),
    start: { keys: "Press {use} to start the race", touch: "Tap Race to start" } satisfies Press,
    stop: {
      keys: "Press {use} to stop the race",
      touch: "Tap Stop to end the race",
    } satisfies Press,
    best: ({ time }: { time: string }) => `best time ${time}`,
    gate: ({ gate, gates }: { gate: number; gates: number }) =>
      `Gate ${num(gate)} of ${num(gates)}`,
    go: "Go!",
    missed: ({ gate }: { gate: number }) => `Missed gate ${num(gate)}`,
    back: ({ gate }: { gate: number }) => `Gate ${num(gate)} counts only from the other side`,
    stopped: "The race has stopped.",
    blocked: "The start is not free. Try again in a moment.",
    done: ({ time }: { time: string }) => `Round done in ${time}.`,
    seconds: ({ seconds }: { seconds: number }) => `${num(seconds, 1)} s`,
    result: {
      name: "Race result",
      title: "Round done",
      time: "Time",
      best: "Best time",
      difference: "Difference",
      record: "New best time!",
    },
  },
  mission: {
    names: { bread: "Bread", groceries: "Groceries", medicine: "Medicine", school: "Lunch box" },
    tasks: {
      bread: ({ place }: { place: string }) => `Buy bread at ${place} and bring it home.`,
      groceries: ({ place }: { place: string }) => `Buy groceries at ${place} and bring them home.`,
      medicine: ({ place }: { place: string }) => `Fetch medicine from ${place} and bring it home.`,
      school: ({ place }: { place: string }) => `Take a forgotten lunch box to ${place}.`,
    },
    home: "Home",
    points: ({ points }: { points: number }) => pointsOf(points),
    accept: { keys: "Press {use} to accept", touch: "Tap Errand to accept" } satisfies Press,
    stop: {
      keys: "Press {use} again to stop the errand",
      touch: "Tap Stop again to stop the errand",
    } satisfies Press,
    paint: {
      keys: "Press {paint} to paint the car",
      touch: "Tap Paint to paint the car",
    } satisfies Press,
    /** What a screen reader reads out; `door`: the key is the door there. */
    news: {
      offer: {
        keys: ({ task }: { task: string }) => `New errand: ${task} Press {use} to accept.`,
        touch: ({ task }: { task: string }) => `New errand: ${task} Tap Errand to accept.`,
        door: ({ task }: { task: string }) =>
          `New errand: ${task} Step away from the door and press {use} to accept.`,
      },
      start: ({ next }: { next: string }) => `The errand has started. Next: ${next}.`,
      reached: ({ place, next }: { place: string; next: string }) =>
        `${place} reached. Next: ${next}.`,
      confirm: {
        keys: "Press {use} again within 3 seconds to stop the errand.",
        touch: "Tap Stop again within 3 seconds to stop the errand.",
        door: "Step away from the door and press {use} again within 3 seconds to stop the errand.",
      },
      stopped: "The errand has stopped.",
      done: ({ time, points }: { time: string; points: number }) =>
        `Errand done in ${time}: ${pointsOf(points)}.`,
      workshop: {
        keys: ({ place }: { place: string }) =>
          `${place} can paint your car. Press {paint} to choose a colour.`,
        touch: ({ place }: { place: string }) =>
          `${place} can paint your car. Tap Paint to choose a colour.`,
      },
    },
    result: {
      name: "Errand result",
      title: "Errand done",
      points: "Points",
      time: "Time",
      target: "Target time",
      best: "Best results",
    },
  },
  /** The touch buttons (REQ-015): what stands on them, and their name for a screen reader. */
  touch: {
    fly: { name: "Fly", label: "Start the toy airplane" },
    land: { name: "Walk", label: "Land the toy airplane" },
    picnic: { name: "Picnic", label: "Picnic" },
    pogo: { name: "Pogo", label: "Pogo stick" },
    getOff: { name: "Walk", label: "Get off the pogo stick" },
    jump: { name: "Jump", label: "Hold to charge a big jump" },
    ascend: { name: "▲", label: "Fly up" },
    descend: { name: "▼", label: "Fly down" },
    enterCar: { name: "Car", label: "Get in the car" },
    garage: { name: "Garage", label: "Open the tank garage" },
    takeCar: { name: "Take car", label: "Take this car" },
    exitCar: { name: "Exit", label: "Get out of the car" },
    accelerate: { name: "Gas", label: "Gas pedal" },
    brake: { name: "Brake", label: "Brake pedal" },
    /** A soft hyphen shows only where the word breaks. */
    handbrake: { name: "Hand\u00adbrake", label: "Handbrake" },
    repair: { name: "Fix", label: "Hold to repair the car" },
    accept: { name: "Errand", label: "Accept the errand" },
    stop: { name: "Stop", label: "Stop the errand" },
    race: { name: "Race", label: "Start the race" },
    stopRace: { name: "Stop", label: "Stop the race" },
    door: { name: "Door", label: "Go through the door" },
    feed: { name: "Feed", label: "Feed the crows" },
    paint: { name: "Paint", label: "Paint the car" },
    callCar: { name: "Call car", label: "Call your car" },
    fullscreen: "Fullscreen",
    help: "Help",
    settings: "Touch settings",
    sensitivity: "Look sensitivity",
    opacity: "Button opacity",
    sound: "Sound",
    vibration: "Vibration",
    vehicles: "Vehicles",
    options: "Game options",
    install: "For fullscreen, add the game to the Home Screen from the browser menu.",
    groups: {
      walk: "Walk controls",
      pogo: "Pogo stick controls",
      inside: "House controls",
      fly: "Fly controls",
      car: "Car controls",
    },
    rotate: "Turn the phone for a wider view",
  },
};
