// SPDX-License-Identifier: GPL-3.0-or-later
/** Contents of the VERSION file, injected by vite.config.ts at build time. */
declare const __APP_VERSION__: string;
/** Runtime libraries with version and licence, injected by vite.config.ts (REQ-048). */
declare const __LIBRARIES__: readonly import("./ui/libraries").Library[];
/** Build and test tools (devDependencies) with version and licence, injected by vite.config.ts. */
declare const __TOOLS__: readonly import("./ui/libraries").Library[];
/** UTC time of the release build, injected by vite.config.ts (REQ-055); null in other builds. */
declare const __RELEASE_TIME__: string | null;

type SceneVector = Readonly<{ x: number; y: number; z: number }>;
type SceneCamera = Readonly<{ eye: SceneVector; target: SceneVector }>;
type SceneGroundStart = Readonly<{ x: number; z: number; heading: number }>;
type SceneStart =
  { mode: "walk" | "car" } | { mode: "fly"; returnTo: "walk" | "car"; camera: SceneCamera };
type SceneInput = Readonly<{
  atTick: number;
  type: "down" | "up";
  code:
    | "KeyW"
    | "KeyA"
    | "KeyC"
    | "KeyS"
    | "KeyD"
    | "ShiftLeft"
    | "KeyF"
    | "KeyJ"
    | "KeyP"
    | "KeyR"
    | "KeyV"
    | "Space";
}>;
type SceneKey = Pick<SceneInput, "code" | "type">;
type SceneSpec = SceneStart &
  Readonly<{
    player?: SceneGroundStart;
    walkPitch?: number;
    car?: SceneGroundStart & { speedMps?: number };
    /** The vehicle at `car`; the red car without it. */
    vehicle?: import("./car/spec").VehicleId;
    seed: number;
    hz: 60;
    ticks: number;
    inputs: readonly SceneInput[];
    screenshotCamera?: SceneCamera;
    /**
     * Share of a tick (0 to below 1) by which each drawn frame lags the last step, as
     * between two display refreshes. The walker is drawn between its last two steps.
     */
    frameRest?: number;
  }>;
type ScenePose = SceneVector & Readonly<{ heading: number; speed: number; groundY: number }>;
type SceneObstacle = "wall" | "trunk" | "blocked";
type SceneContact = Readonly<{
  actor: "player" | "car";
  obstacle: SceneObstacle;
  incomingSpeedMps: number;
}>;
type SceneState = Readonly<{
  tick: number;
  mode: import("./game/mode").Mode;
  player: ScenePose;
  car: ScenePose;
  /** Where the walker figure is drawn: between the last two steps by frameRest. */
  drawnPlayer: SceneVector;
  camera: SceneCamera;
  contacts: readonly SceneContact[];
}>;

/** Frame capture for the teaser clips, after runScene (scene-test build only). */
type SceneCapture = Readonly<{
  /** Presses the keys, runs one 60 Hz tick and returns the state after it. */
  tick(keys: readonly SceneKey[]): SceneState;
  /** Draws a frame, from the camera pose if given; fog density and far plane for this frame. */
  frame(view: Readonly<{ camera?: SceneCamera; fogDensity?: number; far?: number }>): Promise<void>;
  /**
   * REQ-083: paints a vehicle and puts a decal on it. With `at` it stands there, also beside the
   * vehicle of the player.
   */
  show(look: SceneVehicle): Promise<void>;
  /**
   * REQ-104: a second view below the first one, or without a look none. Play a tick after it: the
   * shadows of the sun follow with the steps.
   */
  second(look?: SceneCamera): void;
}>;
type SceneVehicle = Readonly<{
  vehicle: import("./car/spec").VehicleId;
  /** sRGB hex. */
  colour: number;
  decal: import("./car/decalChoice").DecalId;
  at?: SceneGroundStart;
}>;
interface WindowEventMap {
  /** A contact event from the traffic system, emitted once when the crash starts. */
  "traffic-crash": CustomEvent<
    import("./car/collision").CrashContact & {
      kind: "car";
      /** The hit traffic car; a crash without it is not a counted hit (REQ-051). */
      id?: number;
      /** REQ-104: the player who drove. */
      who?: import("./npc").Who;
    }
  >;
  /** Crash damage, explosion or respawn of the player's vehicle. */
  "car-event": CustomEvent<import("./car/session").CarEvent>;
  /** REQ-067: the player's vehicle has just left the ground, from a ramp or anywhere else. */
  "take-off": CustomEvent<import("./car/rampCheers").TakeOff>;
}

interface Window {
  /** REQ-080: the errors so far and what the player reads about them. */
  readonly __guard?: import("./guard").GuardState;
  /** Set to true after the first frame is rendered; the end-to-end test waits for it. */
  __ready?: boolean;
  /** Read-only view of the game state for the end-to-end tests; set once the world is loaded. */
  readonly __game?: {
    /** REQ-098: puts the player into a car of the street; only with ?teleport. */
    readonly takeCar?: (
      type: import("./car/taken").TakenType,
      car?: Partial<import("./car/taken").TakenCar>,
    ) => void;
    /**
     * REQ-103: puts a car of this type (its place in ALL_SHAPES) into the traffic, near x, z; only with
     * ?teleport. Returns its number.
     */
    readonly sendCar?: (type: number, x: number, z: number) => number | undefined;
    /** REQ-104: the race for two, while the page is for it. */
    readonly twoPlayers?: {
      /** An officer has seen this racer take a car. */
      readonly alarm: (racer: number) => void;
      /** Undefined until both cars stand on the grid. */
      readonly phase: import("./modes/twoPlayers").RunOfTwo["phase"] | undefined;
      readonly racers: import("./modes/twoPlayers").RunOfTwo["racers"] | undefined;
      readonly seconds: number | undefined;
      /** Puts the vehicle of a racer somewhere, whole or with less health. */
      readonly put: (
        racer: number,
        pose: import("./game/mode").CarPose,
        speed?: number,
        health?: number,
      ) => void;
      readonly cars: readonly {
        readonly x: number;
        readonly z: number;
        readonly heading: number;
        readonly speed: number;
        readonly health: number;
        readonly wreck: boolean;
        readonly vehicle: string;
        readonly seat: import("./game/mode").ModeState["ground"];
        readonly walker: { readonly x: number; readonly z: number };
        readonly boost: boolean;
        /** The vehicle stands on the carriageway. */
        readonly onStreet: boolean;
        readonly chase: import("./police/chase").ChasePhase;
        /** What the officers do with this racer now. */
        readonly act: string | undefined;
      }[];
    };
    /** "walk", "car" or "fly". */
    readonly mode: import("./game/mode").Mode;
    readonly player: { readonly x: number; readonly z: number };
    /**
     * REQ-065: the way through a door, how many houses were entered, the time from the key to the
     * first picture (ms), what the last house gave back, and the house the player is in.
     */
    readonly inside:
      | (Pick<
          import("./inside/porch").Porch<import("./inside/house").House>,
          "phase" | "side" | "stats"
        > & {
          readonly house?: ReturnType<import("./inside/house").House["state"]>;
        })
      | undefined;
    /** Red and white cat positions; undefined while the cats are hidden. */
    readonly cats: readonly [
      { readonly x: number; readonly z: number } | undefined,
      { readonly x: number; readonly z: number } | undefined,
    ];
    /**
     * REQ-070: the crows of the sports ground, undefined until the player first comes near them.
     * `shown`: they are in the picture and move; `feeds`: E would throw peanuts here.
     */
    readonly crows:
      | (Readonly<Record<"fed" | "eaten" | "stolen" | "carried" | "frights", number>> & {
          readonly shown: boolean;
          readonly feeds: boolean;
          readonly throws: number;
          /** 0 at the start of a visit, 1 after some feedings. */
          readonly trust: number;
          readonly followers: number;
          /** Peanuts that fly, lie in the grass or hang in a bill. */
          readonly peanuts: number;
          readonly birds: readonly (SceneVector & {
            readonly mode: import("./crows/crow").Crow["mode"];
            readonly act: import("./crows/crow").Crow["act"];
          })[];
          /** Calls that reached the player so far, and the level of the flock behind them. */
          readonly calls: number;
          readonly level: number;
        })
      | undefined;
    /**
     * REQ-092: the wild animals that are awake, and how many of them the last picture has. Undefined
     * until they have loaded; none after too many errors.
     */
    readonly wildlife?:
      | {
          readonly animals: readonly (SceneVector &
            Pick<import("./wildlife/herd").Animal, "kind" | "heading" | "state">)[];
          readonly drawn: number;
        }
      | undefined;
    /**
     * REQ-091: the level of the crowd and the traffic, why it changed last and the times that were
     * seen. Undefined until the part has loaded, and where the numbers are fixed (governorFeature.ts).
     */
    readonly crowd?: import("./npc/levels").CrowdState | undefined;
    /** REQ-073: the share of the full size of the picture, and its last changes; there with `crowd`. */
    readonly pictureSize?: import("./look/pictureSize").SizeState | undefined;
    /** REQ-035: phase and world positions of the visible picnic items and cats. */
    readonly picnic: {
      readonly state: import("./picnic/state").PicnicState["phase"];
      readonly walkerSeated: boolean;
      readonly blanket: SceneVector | undefined;
      readonly basket: SceneVector | undefined;
      readonly teapot: SceneVector | undefined;
      readonly cups: readonly SceneVector[];
      readonly cats: readonly ((SceneVector & { readonly sitting: boolean }) | undefined)[];
    };
    /**
     * REQ-047: the pogo stick, undefined while the player is not on it. The height of the tip
     * above the ground (m), the jump charge (0 to 1), the takeoffs since getting on, the planned
     * height of the last one (m) and the spring compression (0 to 1).
     */
    readonly pogo:
      | {
          readonly airborne: boolean;
          readonly height: number;
          readonly charge: number;
          readonly bounces: number;
          readonly lastJump: number;
          readonly spring: number;
        }
      | undefined;
    /**
     * REQ-057: the toy airplane, undefined while none flies. The middle of its ball, its pose
     * (rad), its speed (m/s), the ground below, whether it is drawn, and the propeller sound (0 to
     * 1; 0 while muted).
     */
    /** The figure under the parachute (REQ-071). */
    readonly chute: { x: number; y: number; z: number; groundY: number } | undefined;
    readonly plane:
      | (import("./plane/flight").PlanePose & {
          readonly speed: number;
          readonly groundY: number;
          readonly visible: boolean;
          readonly level: number;
        })
      | undefined;
    /**
     * REQ-099: the race that runs, with the number of its next gate and its time (s); what E does for
     * the races now, and the result while it shows. `ready`: the races have loaded.
     */
    readonly race?:
      | {
          readonly ready: boolean;
          readonly track: import("./race/tracks").TrackId | undefined;
          readonly holds: boolean;
          readonly next: number | undefined;
          readonly seconds: number | undefined;
          readonly offer: "start" | "stop" | undefined;
          readonly result: import("./race/hud").RaceResult | undefined;
        }
      | undefined;
    /**
     * REQ-105: the tank garage: how far its door is open (0 to 1), where the middle of the tank is on
     * its way (m, src/city/garage/site.ts), and if it waits for somebody. `built`: the tank is there.
     */
    readonly garage?: {
      readonly ready: boolean;
      readonly phase: import("./city/garage/rollout").RolloutPhase;
      readonly lift: number;
      readonly along: number;
      readonly waits: boolean;
      readonly built: boolean;
    };
    /**
     * REQ-096, REQ-097: the balloons in the air, the marks that show, the bursts and the people hit so far, and
     * the last burst. `ready`: the late part is there. `reload` is 1 when the
     * tank may fire. `actions` is what the keys do.
     */
    readonly throws?:
      | {
          readonly balls: number;
          readonly marks: number;
          readonly bursts: number;
          readonly hit: number;
          readonly last: import("./throws/flight").Burst | undefined;
          readonly ready: boolean;
          readonly load: import("./throws/flight").Load;
          readonly reload: number;
          readonly actions: Readonly<
            Record<
              "drop" | "load" | "fire",
              {
                allowed(): boolean;
                press(): void;
                text?(): { readonly name: string; readonly label: string } | undefined;
              }
            >
          >;
        }
      | undefined;
    /**
     * REQ-090: the guests of the bus, once they have loaded: who waits where (with the place of the
     * bus on its lane), who is aboard, who is outside, and who went on in the crowd lately. `ready`:
     * the places of all stops are found.
     */
    readonly riders?: {
      readonly ready: boolean;
      readonly stage?: import("./riders/service").Stage;
      readonly stop?: number | undefined;
      readonly doors?: number;
      readonly aboard?: readonly number[];
      readonly waiting?: readonly {
        readonly stop: number;
        readonly ids: readonly number[];
        readonly berth: import("./riders/stops").Berth | undefined;
      }[];
      readonly guests?: readonly { readonly id: number; readonly x: number; readonly z: number }[];
      readonly adopted?: readonly number[];
    };
    /**
     * REQ-098: the kind of car that F takes now, the car whose driver gets out, and the vehicles that
     * the player has left.
     */
    readonly take?: import("./game/takeCar").TakeCar["state"];
    /**
     * REQ-101: the bicycles to borrow, by their numbers: where each one is, whether it lies and
     * whether that is its place; the one that the player rides, those that they have left (the oldest
     * first), and how many the last picture had in full and in simple shape.
     */
    readonly bikes?: {
      readonly places: readonly {
        readonly x: number;
        readonly z: number;
        readonly heading: number;
        readonly kind: import("./street/bikes").BikeSpotKind;
        readonly hex: number;
        readonly down: boolean;
        readonly home: boolean;
      }[];
      readonly riding: number | undefined;
      readonly moved: readonly number[];
      readonly drawn: { readonly near: number; readonly far: number };
    };
    /** REQ-029: the last frames-per-second reading; undefined before the first 0.5 s. */
    readonly fps: { readonly fps: number; readonly ms: number } | undefined;
    /**
     * Pelvis height (m) and left elbow flex (rad) on the posed skeleton, and whether the left
     * and right feet stand on the ground after the last step (REQ-043).
     */
    readonly figure: {
      readonly pelvis: number;
      readonly elbow: number;
      readonly planted: readonly [boolean, boolean];
    };
    readonly startRender: { readonly calls: number; readonly triangles: number } | undefined;
    readonly render: { readonly calls: number; readonly triangles: number };
    /** REQ-080: what three.js holds on the graphics card now. */
    readonly memory: Readonly<Record<"geometries" | "textures" | "programs", number>>;
    /** Compiled shader programs; a new one in play means a dropped frame. */
    readonly shaderPrograms: number;
    /** REQ-045: how much is still to come after the first picture; 0 when all parts are there. */
    readonly loading?: number;
    /** REQ-079: the tufts of grass and the flowers given to the graphics card for the last picture. */
    readonly grass?: number;
    /** REQ-102: the posts of the red line that show, the throws so far, and whether one is on. */
    readonly edge?: {
      readonly posts?: number;
      readonly throws?: number;
      readonly flying?: boolean;
    };
    /** Redraws of the cached shadow map of buildings and trees so far. */
    readonly staticShadowUpdates: number;
    /** Car pose and walker visibility in the last drawn mover shadow map. */
    readonly shadow:
      | {
          readonly x: number;
          readonly z: number;
          readonly heading: number;
          readonly walkerVisible: boolean;
        }
      | undefined;
    /** Speed in m/s, positive forwards. */
    readonly car: ReturnType<typeof import("./car/damage").conditionOf> & {
      readonly panelDebris: number;
      readonly glassShards: number;
      /** Body parts whose shape a crash has changed; 0 on a whole car. */
      readonly dentedParts: number;
      /** Torn-off panels on the ground or in the air: name and centre; resting once still. */
      readonly debris: readonly {
        readonly name: string;
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly resting: boolean;
      }[];
      /** REQ-038: live sparks behind a dragging bumper, and its scratch marks on the road. */
      readonly sparks: number;
      readonly scrapeMarks: number;
      readonly x: number;
      readonly z: number;
      readonly heading: number;
      readonly speed: number;
      /** REQ-058: the vehicle that the player drives. */
      readonly vehicle: import("./car/spec").VehicleId;
      /** REQ-098: the type of a car of the street, and whether the siren of a police car is on. */
      readonly taken: import("./car/taken").TakenType | undefined;
      readonly siren: boolean | undefined;
      /**
       * REQ-057: whether its driver is drawn; undefined in the tank, where they sit inside, and in
       * a car of the street, whose shader draws them.
       */
      readonly driver: boolean | undefined;
      /** "R" or the forward gear, and the engine speed in rpm. */
      readonly gear: string;
      readonly rpm: number;
      /** Percent from 100 to 0; at 0 the car explodes and is a wreck until the respawn. */
      readonly health: number;
      readonly wreck: boolean;
      /** Explosions and new cars since the page loaded. */
      readonly explosions: number;
      readonly respawns: number;
      /** Road surface under the car centre (REQ-027); undefined without road data. */
      readonly surface: import("./roads/height").RoadSurface | undefined;
      /** REQ-050: the paint now (sRGB hex); burnt black on a wreck. */
      readonly colour: number | undefined;
      /** REQ-083: the decal that the paint shows. */
      readonly decal: import("./car/decalChoice").DecalId;
    };
    /**
     * REQ-066, REQ-067: the ramps, the longest jump since the page loaded, the jump that runs (m
     * above the ground, m, s), the tyre marks on the ground, and the squeal level (0 to 1; 0 while
     * muted). REQ-081: the pieces of tracks on soft ground, and how soft it is under the middle of
     * the car (0 to 1; undefined in the air and until the map of the soft ground is read).
     */
    readonly jumps: {
      readonly ramps: readonly import("./street/ramps").Ramp[];
      readonly longest: import("./ui/jumpNotice").Jump | undefined;
      readonly flight:
        { readonly above: number; readonly length: number; readonly seconds: number } | undefined;
      readonly tyreMarks: number;
      readonly tracks: number;
      readonly softGround: number | undefined;
      readonly squeal: number;
    };
    /**
     * REQ-050: the missions as the page and the scene show them; undefined in scene mode and in a
     * world without shops.json.
     */
    readonly missions: import("./missions/install").MissionState | undefined;
    /**
     * REQ-051: the police chase; undefined in scene mode. The phase, the counted hits of the last
     * 30 s, the nearest police car and all of them (REQ-061) as drawn, the arrest scene while it
     * runs, the siren level (0 to 1; 0 while muted), and the smallest gap to a traffic car in any
     * step since the first police car came (m; below 0 for an overlap).
     */
    readonly police:
      | {
          readonly phase: import("./police/chase").ChasePhase;
          readonly hits: number;
          readonly car:
            { readonly x: number; readonly z: number; readonly heading: number } | undefined;
          readonly cars: readonly {
            readonly x: number;
            readonly z: number;
            readonly heading: number;
          }[];
          readonly arrest:
            | {
                readonly act: import("./police/arrest").ArrestAct;
                readonly seconds: number;
                /** The player's figure as drawn; not shown while it still sits in the vehicle. */
                readonly figure: {
                  readonly x: number;
                  readonly y: number;
                  readonly z: number;
                  readonly shown: boolean;
                };
                readonly officers: readonly {
                  readonly x: number;
                  readonly z: number;
                  readonly shown: boolean;
                }[];
              }
            | undefined;
          readonly siren: number;
          readonly gap: number | undefined;
          /**
           * REQ-061: how often the player has rammed a police car in this chase, how many cars it
           * wants, and what is in each of the ten places; undefined while there is none of it.
           */
          readonly incidents?: number | undefined;
          readonly wanted?: number | undefined;
          readonly slots?: readonly ("empty" | "car" | "dead")[] | undefined;
          /** REQ-095: what the officer at a tank does, while one is out of their car. */
          readonly tank?: "door" | "run" | "back" | "pull" | undefined;
          /**
           * REQ-100: the question after a catch, once its part is there: whether it is open, the last
           * question, and whether the vehicle is off the map and cannot come back yet.
           */
          readonly quiz?:
            | {
                readonly open: boolean;
                readonly question: import("./police/quiz").Question | undefined;
                readonly away: boolean;
                readonly impounded: boolean;
              }
            | undefined;
          /** Only with ?teleport: as if the player had rammed the car with this place among them. */
          readonly ram?: (id: number) => void;
          /**
           * REQ-094: the speed checks, once they are there: the number that chose the places
           * (`?checks=n`), the places, the one near the player and its patrol car until it drives.
           */
          readonly checks?:
            | {
                readonly seed: number;
                readonly ready: boolean;
                readonly sites: readonly {
                  readonly x: number;
                  readonly z: number;
                  readonly heading: number;
                  readonly limit: number;
                }[];
                readonly live:
                  | {
                      readonly index: number;
                      readonly state: import("./police/checks/checks").CheckState;
                    }
                  | undefined;
                readonly car:
                  { readonly x: number; readonly z: number; readonly heading: number } | undefined;
              }
            | undefined;
        }
      | undefined;
    /** REQ-052: the choices of the options menu now. */
    readonly options: import("./game/options").GameOptions;
    /** Fixed 60 Hz simulation steps since the world loaded. */
    readonly ticks: number;
    /** Frames drawn so far, and the simulation steps at the last one. */
    readonly drawn: { readonly frames: number; readonly ticks: number };
    /** Walk camera around the player: yaw and pitch in radians, distance in metres. */
    readonly orbit: { readonly yaw: number; readonly pitch: number; readonly distance: number };
    /**
     * Touch controls (REQ-015): whether they show, the latest stick vector (x right, y down,
     * length up to 1) and the held buttons, sorted.
     */
    readonly touch: {
      readonly shown: boolean;
      readonly stick: { readonly x: number; readonly y: number };
      readonly held: readonly string[];
    };
    readonly runScene?: ((spec: SceneSpec) => Promise<readonly SceneState[]>) | undefined;
    readonly capture?: SceneCapture | undefined;
    readonly graphics?:
      | {
          readonly errors: readonly number[];
          readonly renderer: string;
        }
      | undefined;
    /** Traffic cars and pedestrians (REQ-026); undefined when they are off. */
    readonly npc?:
      | {
          readonly cars: number;
          readonly pedestrians: number;
          readonly drawnCars: number;
          readonly drawnPedestrians: number;
          /** REQ-031: speech bubbles drawn this frame (one draw call while above 0). */
          readonly drawnBubbles: number;
          /** REQ-068, REQ-082: parts of damaged cars that lie on the road. */
          readonly looseParts: number;
          readonly wrecks: number;
          readonly stepMs: number;
          /** REQ-028: the state of each traffic car and person. */
          readonly states: import("./npc").NpcStates;
          /**
           * REQ-028: the latest reactions (honk, pass, flee, look, greet), oldest first. Each
           * flee is a jump aside with a shout (REQ-031).
           */
          readonly events: readonly import("./npc").NpcEvent[];
          /** REQ-087, REQ-088: the life of the streets; null until it is there, and without it. */
          readonly street?: import("./npc/street/life").LifeStates | null;
        }
      | undefined;
    /**
     * Frame-time split in ms per section (only with ?profile in the URL, tests/perf); reset
     * clears it before a measured window.
     */
    readonly profile?:
      | {
          readonly sections: Readonly<Record<string, import("./perf/frameProfile").SectionStats>>;
          readonly counts: Readonly<Record<string, number>>;
          readonly reset: () => void;
          readonly prepare: (pose: "start" | "drive" | "junction" | "fly") => Promise<{
            readonly eye: readonly number[];
            readonly target: readonly number[];
            readonly fov: number;
            readonly renderer: string;
            readonly ticks: number;
            readonly layers: ReturnType<typeof import("./perf/layers").measureVariants>;
            readonly contents: Readonly<Record<string, { meshes: number; triangles: number }>>;
          }>;
          readonly resume: () => void;
          /** The time of each section since the last call, without that of the sections in it. */
          readonly row: () => Record<string, number>;
          readonly memory: { readonly geometries: number; readonly textures: number };
          /** The last steps of the loading: roads and shaders, as in the game. */
          readonly settle: () => Promise<void>;
          /** The frame loop of the game on a clock of the caller (tests/perf/scenes.spec.ts). */
          readonly frames: (previous: number) => (now: number) => void;
          /** What tests/perf/layerCount.ts needs to count the work of each layer. */
          readonly view: {
            readonly renderer: import("three").WebGLRenderer;
            readonly scene: import("three").Scene;
            readonly camera: import("three").Camera;
            /** The camera of the shadow map of what moves. The other maps are cached. */
            readonly movers: import("three").Camera;
            readonly layerOf: (part: import("three").Object3D) => string;
            readonly target: (width: number, height: number) => import("three").WebGLRenderTarget;
          };
          readonly place: (pose: {
            readonly x: number;
            readonly z: number;
            readonly heading: number;
            readonly speed: number;
          }) => void;
          /** What the recorded run reads beside this view: all numbers of the player and the police. */
          readonly exact: () => Readonly<Record<string, unknown>>;
        }
      | undefined;
    /**
     * REQ-019 sound: the mute flag, whether the audio has started, what reached it (footsteps,
     * honks and shouts, also while muted) and live readings of the started audio graph.
     */
    readonly audio: import("./audio/facade").AudioStats & {
      readonly muted: boolean;
      readonly started: boolean;
      readonly probe: import("./audio/facade").AudioProbe | undefined;
    };
    /** Live smoke, fire and explosion particles. */
    readonly effects: { readonly particles: number; readonly glow: number };
    /**
     * REQ-041: the posts that can be knocked over, how many are bent and broken, and each
     * knocked post with its lean from the vertical (rad) and whether it has touched the ground.
     */
    readonly posts: {
      readonly total: number;
      readonly bent: number;
      readonly broken: number;
      readonly knocked: readonly {
        readonly kind: import("./street/posts").PostKind;
        readonly ref: number;
        readonly x: number;
        readonly z: number;
        readonly stage: import("./street/posts").PostStage;
        readonly tilt: number;
        readonly landed: boolean;
        readonly obstacle: boolean;
      }[];
    };
    /**
     * REQ-059: the pieces that fly or lie, and everything broken in order: where the car touched it,
     * the speed into it, the ends of a torn fence or hedge, and how far a fallen thing leans (rad).
     */
    readonly broken: {
      readonly pieces: number;
      /** REQ-076: every tree that was hit, with its damage from 0 to 1 and its wounds. */
      readonly trees: readonly import("./street/breakTrees").HurtTree[];
      readonly things: readonly {
        readonly kind: import("./street/breakRules").BreakKind;
        readonly x: number;
        readonly z: number;
        readonly kmh: number;
        readonly from?: readonly [number, number];
        readonly to?: readonly [number, number];
        readonly tilt?: number;
        readonly landed?: boolean;
        /** Where the foot of a felled tree is now, and the way it fell. */
        readonly foot?: readonly [number, number];
        readonly toward?: readonly [number, number];
        /** Where a shoved parked car is now. */
        readonly car?: import("./cars/collision").Box | undefined;
      }[];
      /** REQ-082: the parked cars that were moved, dented or pressed, and how high each one is. */
      readonly parked: readonly {
        readonly id: number;
        readonly x: number;
        readonly z: number;
        readonly height: number;
      }[];
    };
    /** REQ-082: the height (m) of the drawn hull above the sea, and how far its nose is up (rad). */
    readonly hull: { readonly y: number; readonly pitch: number };
    /** The car aspect of signal groups 0 and 1, as drawn and as obeyed by traffic cars. */
    readonly streetLife?: Pick<import("./street").StreetLife, "aspect"> | undefined;
    /**
     * Vertical field of view (degrees) and matrix of the live projection, the drawing-buffer height
     * in pixels, the particle point scale (pixels per metre at 1 m), and where the camera is.
     */
    readonly camera: {
      readonly fov: number;
      readonly projection: readonly number[];
      readonly height: number;
      readonly pointScale: number;
      readonly eye: { readonly x: number; readonly y: number; readonly z: number };
    };
  };
}
