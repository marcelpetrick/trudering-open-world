// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The game's handle on the sound. It creates the audio graph only on a user gesture
 * (browser autoplay rules) and never while muted, so muted test runs open no audio device.
 */
import type { VehicleSound } from "./bridge";
import type { AudioCarState, ImpactSound, TyreSound } from "./car";
import { louderHit, type CrashKind, type HitVoice } from "./crash";
import type { CrowSound } from "./crowCalls";
import type { EngineKind } from "./engine";
import { squealLevel, type Slide } from "./drift";
import type { Surface } from "./footsteps";
import type { HonkingCar, HornEar, HornPlace } from "./horn";
import type { HornId, HornStarts } from "./ownHorn";
import { propellerLevel } from "./propeller";
import type { RaceSound } from "./raceSound";
import type { RideSound } from "./rideSound";
import { sirenGain, type SirenVoice } from "./siren";
import type { SmokeVoice } from "./smokeLine";
import type { Manner } from "./talkSound";
import type { ThrowSound } from "./throwSound";
import { trackLevel } from "./tracks";
import type { PicnicSound } from "../picnic/state";
import type { scrapeVoice } from "../car/scrape";
import type { Player } from "../players/player";

export type ScrapeVoice = ReturnType<typeof scrapeVoice>;

/** "car" while an engine runs; it is off on foot, in the airplane and on the bicycle (soundMode). */
export type AudioMode = "walk" | "car";

/** REQ-093: the tyres of the bicycle. */
export type RollingNoise = Pick<TyreSound, "gain" | "cutoffHz">;

/** REQ-104: the vehicle of one player, which has a voice of its own (vehicleVoice.ts). */
export interface VehicleApi {
  update(state: AudioCarState, dt: number): void;
  /**
   * REQ-086: the player presses the horn of their vehicle, or lets it go (undefined). It sounds for
   * `least` seconds at least, where its own shortest time is not longer.
   */
  ownHorn(horn: HornId | undefined, least?: number): void;
  /** REQ-038: the bumper scrape now; a gain of 0 silences it (scrapeVoice in car/scrape.ts). */
  scrape(voice: ScrapeVoice): void;
  /** REQ-057: the airplane's power 0..1, or undefined while none flies; once per frame. */
  propeller(power: number | undefined): void;
  /** REQ-058: the player changed to a vehicle with this engine and these brakes. */
  vehicle(sound: VehicleSound): void;
  /** REQ-058: speed of the tank tracks in m/s, or undefined without them; once per frame. */
  tracks(speed: number | undefined): void;
  /** REQ-093: the tyres of a vehicle without an engine, or undefined; once per frame. */
  rolling(noise: RollingNoise | undefined): void;
  /** REQ-066: the slide of the tail in a drift, or undefined without one; once per frame. */
  squeal(slide: Slide | undefined): void;
  /** `quiet` leaves out the door and the starter. */
  setMode(mode: AudioMode, quiet?: boolean): void;
}

/** REQ-104: short sounds of one player. Those of all players go into the same graph. */
interface ShortSounds {
  footstep(surface: Surface, intensity: number): void;
  wheelThump(intensity: number): void;
  impact(sound: ImpactSound, speed: number): void;
  /** REQ-090, REQ-093: a sound of the bus or the bicycle that the player rides. */
  ride(sound: RideSound): void;
  picnic(sound: PicnicSound): void;
  /** The pogo stick springs off to a jump of this height in metres (REQ-047). */
  boing(height: number): void;
  /** REQ-039: the crash of a thrown car at a level 0..1 (crashLevel in crash.ts). */
  crash(kind: CrashKind, gain: number): void;
}

/** The calls of a vehicle here are those of the first player. */
export interface AudioApi extends VehicleApi, ShortSounds {
  /** REQ-104: the vehicle of the player with this number; its voice is made with the first call. */
  of(id: number): VehicleApi;
  /**
   * REQ-078: a car begins to honk at a level 0..1 (honkGain in bridge.ts). Of more than one ear the
   * nearest hears it (REQ-104).
   */
  honk(gain: number, car: HonkingCar, ears: HornEar | readonly HornEar[]): void;
  /** REQ-078: true while a horn sounds and must move with its car. */
  honking(): boolean;
  /** REQ-078: once per frame, where the cars that honk are; that of a car without a place ends. */
  horns(ears: HornEar | readonly HornEar[], placeOf: (id: number) => HornPlace | undefined): void;
  /**
   * A person's shout at the driver at a level 0..1 (its distance, as the honk; REQ-031). REQ-088: or
   * they talk or mutter, which is quieter, or a driver says that they smoke first.
   */
  shout(gain: number, manner?: Manner): void;
  /** REQ-088: the line that somebody says is cut off, so its recording ends too. */
  hush(): void;
  /** REQ-088: one click of a lighter at a level 0..1, with or without a flame. */
  lighter(gain: number, flame: boolean): void;
  /** REQ-067: a crowd cheers a jump at a level 0..1; a new one takes the place of the last. */
  cheer(level?: number): void;
  /** REQ-096, REQ-097: a sound of a balloon at a level 0..1 (throwLevel in throwSound.ts). */
  burst(sound: ThrowSound, gain: number): void;
  /** REQ-099: the countdown, a gate, or the end of a race. */
  race(sound: RaceSound): void;
  /** REQ-092: an animal runs off at a level 0..1 (rustleLevel in throwSound.ts). */
  rustle(gain: number): void;
  /** The door of a house opens (REQ-065). */
  houseDoor(): void;
  /**
   * REQ-051: the police cars with a siren so many metres away, the nearest first; nothing or undefined
   * while none sounds; once per frame. The two nearest are heard.
   */
  siren(...distances: readonly (number | undefined)[]): void;
  /** REQ-070: the crows as the player hears them, or undefined far away; once per frame. */
  crows(sound: CrowSound | undefined): void;
  mute(muted: boolean): void;
}

/** Live readings of the started sound, for the test hook. */
export interface AudioProbe {
  /** State of the audio context: "running", "suspended" or "closed". */
  readonly state: string;
  /** Pitch of the engine voice (firing frequency) in Hz. */
  readonly engineHz: number;
  /** Level of the engine voice, 0 while the engine is off. */
  readonly engineLevel: number;
  readonly windGain: number;
  /** REQ-051: the recorded or the generated siren while it sounds, else undefined. */
  readonly siren: SirenVoice | undefined;
  /** REQ-042: the engine that the car has now, from the recordings or generated. */
  readonly engine: "recording" | "generated";
  /**
   * REQ-042: the recorded engine or the electric motor that sounds now. It is that of the red car
   * while the files of another one are on their way; undefined for the generated engine and none.
   */
  readonly engineKind: EngineKind | undefined;
  /** REQ-086: how often each horn of the player has begun to sound; `ownHorns` counts the presses. */
  readonly horns: HornStarts;
  /** REQ-088: how the last line of a driver who smokes sounded; undefined before the first one. */
  readonly smokeLine: SmokeVoice | undefined;
}

/** What reached the sound so far, counted also while muted or before the start. */
export interface AudioStats {
  readonly footsteps: number;
  readonly honks: number;
  readonly wheelThumps: number;
  readonly shouts: number;
  /** REQ-088: how often somebody talked or muttered; these are no shouts. */
  readonly talks: number;
  readonly lighters: number;
  /** REQ-086: presses of the player's horn (they count in `honks` too), and the last one. */
  readonly ownHorns: number;
  readonly lastHorn: HornId | undefined;
  /** REQ-067: crowds that cheered. */
  readonly cheers: number;
  /** REQ-090, REQ-093: sounds of the bus and the bicycle, and the last one. */
  readonly rides: number;
  readonly lastRide: RideSound | undefined;
  /** REQ-096, REQ-097: sounds of balloons, and the last one. */
  readonly bursts: number;
  readonly lastBurst: ThrowSound | undefined;
  /** REQ-092: animals that ran off. */
  readonly rustles: number;
  /** REQ-099: sounds of races, and the last one. */
  readonly races: number;
  readonly lastRace: RaceSound | undefined;
  readonly picnicClinks: number;
  readonly picnicPours: number;
  readonly boings: number;
  readonly houseDoors: number;
  readonly lastSurface: Surface | undefined;
  readonly lastHonkGain: number;
  /** Level of the last shout or talk. */
  readonly lastShoutGain: number;
  readonly lastScrapeGain: number;
  /** REQ-051: level 0..1 of the nearest siren now; 0 while muted or in a hidden tab. */
  readonly sirenLevel: number;
  /** REQ-051: how many sirens the player hears now, 0 to 2. */
  readonly sirens: number;
  /** REQ-057: level 0..1 of the propeller now; 0 while muted or in a hidden tab. */
  readonly propellerLevel: number;
  /** REQ-058: level 0..1 of the track rattle now; 0 while muted or in a hidden tab. */
  readonly trackLevel: number;
  /** REQ-066: level 0..1 of the squeal now; 0 while muted or in a hidden tab. */
  readonly squealLevel: number;
  /** REQ-070: level 0..1 of the flock of crows now; 0 while muted or in a hidden tab. */
  readonly crowLevel: number;
  /** REQ-070: how many calls of the crows reached the player, and the last one. */
  readonly crowCalls: number;
  readonly lastCrowCall: CrowSound["calls"][number] | undefined;
  readonly crashes: number;
  readonly lastCrashGain: number;
  /** Impact sounds of the player's car asked for (crash, glass, debris). */
  readonly impacts: number;
  /** Hits played: one voice each for the car's impact and the crash of the car it hit. */
  readonly hits: number;
  /** The voice that played for the last hit: the car's impact or the hit car's crash. */
  readonly lastHit: HitVoice["source"] | undefined;
}

/** A started sound that can be woken again (a context suspended by the browser or the system). */
export interface StartedAudio extends AudioApi {
  wake(): void;
  /** Pauses the audio clock to save CPU and battery; wake() brings it back. */
  suspend(): void;
  probe(): AudioProbe;
}

/** REQ-104: all sounds of one player, for the parts of the game that belong to them. */
export interface PlayerSound extends VehicleApi, ShortSounds {
  /**
   * REQ-039: the crash of a thrown car at a level 0..1. With `hit` it is the crash of the car
   * the player's car hits: it waits for flush() and plays only if louder than the car's impact.
   */
  crash(kind: CrashKind, gain: number, hit?: boolean): void;
  /**
   * REQ-098: the player's own siren, once per frame. It is the nearest one, so of a chase only the
   * nearest car is heard beside it.
   */
  ownSiren(on: boolean): void;
}

/** A player, by their number (src/players/player.ts). */
type Whose = Pick<Player, "id">;

/** The sounds of a player here are those of the first one. */
export interface GameAudio extends Omit<AudioApi, "of">, PlayerSound {
  /** REQ-104: the sounds of this player: `audio.of(player).update(...)`. */
  of(player: Whose): PlayerSound;
  /** `whose` is the player who hit the car; without it the first one. */
  crash(kind: CrashKind, gain: number, hit?: boolean, whose?: Whose): void;
  /**
   * Plays the hit of each player in this step once: the louder of the car's "crash" impact and the
   * hit crash of the car it hit. Call once after each game step.
   */
  flush(): void;
  /** Call on every user gesture (key, pointer or touch); starts the sound, later wakes it. */
  unlock(): void;
  /** Call when the page is hidden or shown (a hidden tab draws no frames, so no updates come). */
  setHidden(hidden: boolean): void;
  /** REQ-080: silent until setOff(false), also when the page shows again or the player unmutes. */
  setOff(off: boolean): void;
  /** Flips mute and returns the new state. */
  toggleMute(): boolean;
  readonly muted: boolean;
  readonly started: boolean;
  readonly stats: AudioStats;
  /** Readings of the started sound; undefined before the start. */
  probe(): AudioProbe | undefined;
}

/** The readings that show the loudest player. */
type LoopLevels = Record<
  "propellerLevel" | "trackLevel" | "squealLevel" | "lastScrapeGain",
  number
>;

/** REQ-104: what the sound knows of one player. */
interface OnePlayer {
  readonly sounds: PlayerSound;
  readonly levels: Readonly<LoopLevels>;
  /** REQ-098: the siren of their own vehicle sounds. */
  readonly siren: boolean;
  /** Plays the hit of this step. */
  flush(): void;
  /** Tells the sound that has just started what the player has now. */
  begin(): void;
  /** Ends the loops, which get no more calls while the page is hidden. */
  endLoops(): void;
}

/** The first player: the one that a call without a player means. */
const FIRST: Whose = { id: 0 };

/** onMute hears each mute change by the player (U or mute()), not a hidden page. */
export function createGameAudio(
  start: () => StartedAudio,
  startMuted: boolean,
  onMute?: (muted: boolean) => void,
): GameAudio {
  let api: StartedAudio | undefined;
  let stats: AudioStats = {
    footsteps: 0,
    honks: 0,
    wheelThumps: 0,
    shouts: 0,
    talks: 0,
    lighters: 0,
    ownHorns: 0,
    lastHorn: undefined,
    cheers: 0,
    rides: 0,
    lastRide: undefined,
    bursts: 0,
    lastBurst: undefined,
    rustles: 0,
    races: 0,
    lastRace: undefined,
    picnicClinks: 0,
    picnicPours: 0,
    boings: 0,
    houseDoors: 0,
    lastSurface: undefined,
    lastHonkGain: 0,
    lastShoutGain: 0,
    lastScrapeGain: 0,
    sirenLevel: 0,
    sirens: 0,
    propellerLevel: 0,
    trackLevel: 0,
    squealLevel: 0,
    crowLevel: 0,
    crowCalls: 0,
    lastCrowCall: undefined,
    crashes: 0,
    lastCrashGain: 0,
    impacts: 0,
    hits: 0,
    lastHit: undefined,
  };
  let muted = startMuted;
  let hidden = false;
  let off = false;
  let failed = false;
  /** Muted by the player, hidden by the browser or broken: no sound and no CPU use. */
  const silent = () => muted || hidden || off;
  /** The audio while the player can hear it. */
  const heard = () => (silent() ? undefined : api);
  /** REQ-104: every player that made a sound, the first one at the front. */
  const players = new Map<number, OnePlayer>();
  const everyone = () => [...players.values()];
  let chase: readonly (number | undefined)[] = [];
  /** A silent siren holds no sound nodes, so it gets no distance then. */
  const playSirens = () => {
    const own = everyone().flatMap((player) => (player.siren ? [0] : []));
    const all = [...own, ...chase];
    const played = silent() ? [undefined] : all;
    const levels = played.slice(0, 2).map(sirenGain);
    const [sirenLevel = 0] = levels;
    const sirens = levels.filter((level) => level > 0).length;
    if (sirenLevel !== stats.sirenLevel || sirens !== stats.sirens) {
      stats = { ...stats, sirenLevel, sirens };
    }
    api?.siren(...played);
  };
  const siren = (...distances: readonly (number | undefined)[]) => {
    chase = distances;
    playSirens();
  };
  const crows = (sound: CrowSound | undefined) => {
    const played = silent() ? undefined : sound;
    const { calls = [] } = sound ?? {};
    const crowLevel = played?.level ?? 0;
    if (calls.length > 0 || crowLevel !== stats.crowLevel) {
      const lastCrowCall = calls.at(-1) ?? stats.lastCrowCall;
      stats = { ...stats, crowLevel, crowCalls: stats.crowCalls + calls.length, lastCrowCall };
    }
    api?.crows(played);
  };
  /** `voice` is the vehicle of this player in the started sound. */
  const createPlayer = (voice: (started: StartedAudio) => VehicleApi): OnePlayer => {
    /** The louder voice of the hit in this step, played by flush(). */
    let hit: HitVoice | undefined;
    let mode: AudioMode = "walk";
    let vehicle: VehicleSound | undefined;
    let siren = false;
    const levels = { propellerLevel: 0, trackLevel: 0, squealLevel: 0, lastScrapeGain: 0 };
    const mine = () => (api ? voice(api) : undefined);
    const mineHeard = () => (silent() ? undefined : mine());
    /** The readings show the loudest player. */
    const note = (name: keyof LoopLevels, level: number) => {
      levels[name] = level;
      const loudest = Math.max(...everyone().map((player) => player.levels[name]));
      if (loudest !== stats[name]) stats = { ...stats, [name]: loudest };
    };
    const propeller = (power: number | undefined) => {
      const played = silent() ? undefined : power;
      note("propellerLevel", propellerLevel(played));
      mine()?.propeller(played);
    };
    const tracks = (speed: number | undefined) => {
      const played = silent() ? undefined : speed;
      note("trackLevel", trackLevel(played));
      mine()?.tracks(played);
    };
    const squeal = (slide: Slide | undefined) => {
      const played = silent() ? undefined : slide;
      note("squealLevel", squealLevel(played));
      mine()?.squeal(played);
    };
    // The clock of a silent audio stands still: what starts then would wait for the unmute, and all
    // of it would sound at once. So single sounds go on only while the player can hear them.
    const sounds: PlayerSound = {
      update(state, dt) {
        mineHeard()?.update(state, dt);
      },
      footstep(surface, intensity) {
        stats = { ...stats, footsteps: stats.footsteps + 1, lastSurface: surface };
        heard()?.footstep(surface, intensity);
      },
      wheelThump(intensity) {
        stats = { ...stats, wheelThumps: stats.wheelThumps + 1 };
        heard()?.wheelThump(intensity);
      },
      impact(sound, speed) {
        stats = { ...stats, impacts: stats.impacts + 1 };
        if (sound === "crash") hit = louderHit(hit, { source: "impact", speed });
        else heard()?.impact(sound, speed);
      },
      ownHorn(horn, least) {
        if (horn) {
          const { honks, ownHorns } = stats;
          stats = { ...stats, honks: honks + 1, ownHorns: ownHorns + 1, lastHorn: horn };
        }
        mineHeard()?.ownHorn(horn, least);
      },
      ride(sound) {
        stats = { ...stats, rides: stats.rides + 1, lastRide: sound };
        heard()?.ride(sound);
      },
      scrape(scraping) {
        note("lastScrapeGain", scraping.gain);
        mine()?.scrape(scraping);
      },
      ownSiren(on) {
        // While it sounds, its tones move on in every frame, as in a chase.
        if (!on && !siren) return;
        siren = on;
        playSirens();
      },
      propeller,
      tracks,
      rolling(noise) {
        mineHeard()?.rolling(noise);
      },
      squeal,
      vehicle(sound) {
        vehicle = sound;
        mine()?.vehicle(sound);
      },
      crash(kind, gain, hitCrash = false) {
        stats = { ...stats, crashes: stats.crashes + 1, lastCrashGain: gain };
        if (hitCrash) hit = louderHit(hit, { source: "crash", kind, level: gain });
        else heard()?.crash(kind, gain);
      },
      picnic(sound) {
        const field = sound === "clink" ? "picnicClinks" : "picnicPours";
        stats = { ...stats, [field]: stats[field] + 1 };
        heard()?.picnic(sound);
      },
      boing(height) {
        stats = { ...stats, boings: stats.boings + 1 };
        heard()?.boing(height);
      },
      setMode(next) {
        mode = next;
        if (silent()) mine()?.setMode(mode, true);
        else mine()?.setMode(mode);
      },
    };
    return {
      sounds,
      levels,
      get siren() {
        return siren;
      },
      flush() {
        if (!hit) return;
        const played = hit;
        hit = undefined;
        stats = { ...stats, hits: stats.hits + 1, lastHit: played.source };
        if (played.source === "crash") heard()?.crash(played.kind, played.level);
        else heard()?.impact("crash", played.speed);
      },
      begin() {
        if (vehicle) mine()?.vehicle(vehicle);
        mine()?.setMode(mode, true);
      },
      endLoops() {
        if (levels.propellerLevel > 0) propeller(undefined);
        if (levels.trackLevel > 0) tracks(undefined);
        if (levels.squealLevel > 0) squeal(undefined);
      },
    };
  };
  const first = createPlayer((started) => started);
  players.set(FIRST.id, first);
  const soundsOf = ({ id }: Whose) => {
    const player = players.get(id) ?? createPlayer((started) => started.of(id));
    players.set(id, player);
    return player.sounds;
  };
  const apply = () => {
    // First the output: then it is silent also when one of the loops fails to end (REQ-080).
    api?.mute(silent());
    if (silent()) api?.suspend();
    else api?.wake();
    // A hidden tab draws no frames, so no later call would end these loops.
    if (silent() && stats.sirenLevel > 0) playSirens();
    if (silent()) for (const player of everyone()) player.endLoops();
    if (silent() && stats.crowLevel > 0) crows(undefined);
  };
  const mute = (next: boolean) => {
    muted = next;
    apply();
    onMute?.(muted);
  };
  return {
    ...first.sounds,
    of: soundsOf,
    crash(kind, gain, hit, whose = FIRST) {
      soundsOf(whose).crash(kind, gain, hit);
    },
    flush() {
      for (const player of everyone()) player.flush();
    },
    honk(gain, car, ears) {
      stats = { ...stats, honks: stats.honks + 1, lastHonkGain: gain };
      heard()?.honk(gain, car, ears);
    },
    honking: () => heard()?.honking() ?? false,
    horns(ears, placeOf) {
      heard()?.horns(ears, placeOf);
    },
    shout(gain, manner = "shout") {
      const field = manner === "shout" ? "shouts" : "talks";
      stats = { ...stats, [field]: stats[field] + 1, lastShoutGain: gain };
      heard()?.shout(gain, manner);
    },
    hush() {
      heard()?.hush();
    },
    lighter(gain, flame) {
      stats = { ...stats, lighters: stats.lighters + 1 };
      heard()?.lighter(gain, flame);
    },
    cheer(level = 1) {
      stats = { ...stats, cheers: stats.cheers + 1 };
      heard()?.cheer(level);
    },
    burst(sound, gain) {
      stats = { ...stats, bursts: stats.bursts + 1, lastBurst: sound };
      heard()?.burst(sound, gain);
    },
    race(sound) {
      stats = { ...stats, races: stats.races + 1, lastRace: sound };
      heard()?.race(sound);
    },
    rustle(gain) {
      stats = { ...stats, rustles: stats.rustles + 1 };
      heard()?.rustle(gain);
    },
    siren,
    crows,
    houseDoor() {
      stats = { ...stats, houseDoors: stats.houseDoors + 1 };
      heard()?.houseDoor();
    },
    mute,
    setHidden(next) {
      hidden = next;
      apply();
    },
    setOff(next) {
      off = next;
      apply();
    },
    unlock() {
      if (silent() || failed) return;
      if (api) {
        api.wake();
        return;
      }
      try {
        api = start();
      } catch {
        // No Web Audio, or the browser refused: the game stays silent and does not retry.
        failed = true;
        return;
      }
      api.mute(false);
      for (const player of everyone()) player.begin();
    },
    toggleMute() {
      mute(!muted);
      return muted;
    },
    get muted() {
      return muted;
    },
    get started() {
      return api !== undefined;
    },
    get stats() {
      return stats;
    },
    probe: () => api?.probe(),
  };
}
