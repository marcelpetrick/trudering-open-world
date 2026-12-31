// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
/**
 * REQ-080: the game without a browser, for the robot: the real modules on the shipped map, joined as
 * main.ts joins them (one fixed step per picture). Sound, particles and the page are left out.
 */
import { Mesh, PerspectiveCamera } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { updateChaseCamera, type ChaseCameraState } from "../../../src/car/camera";
import { createCarCaller, type Arrival } from "../../../src/game/call";
import {
  collideCar,
  createWorldCarGrid,
  isBlocked,
  withPosts,
  type CrashContact,
} from "../../../src/car/collision";
import { crushPush } from "../../../src/car/crush";
import type { CarInput, CarState } from "../../../src/car/physics";
import {
  ejectSpot,
  limitCar,
  newCarSession,
  reportCarCrash,
  stepCarSession,
  type CarEvent,
} from "../../../src/car/session";
import { redHatchback, vehicleSpec, type VehicleId } from "../../../src/car/spec";
import { settle } from "../../../src/car/swap";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { createAnyVehicle } from "../car/anyVehicle";
import { createCharacter } from "../../../src/character";
import { createBodies, figureFits, stepOut } from "../../../src/game/bodies";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { cameraPosition, type Orbit } from "../../../src/game/orbitCamera";
import {
  canEnterCar,
  distanceToCar,
  DRIVERLESS,
  exitPlacement,
  planeStart,
} from "../../../src/game/mode";
import { createParking } from "../../../src/game/parking";
import { onFoot, playerPlace } from "../../../src/game/playerPlace";
import { parseTerrain } from "../../../src/game/terrainHeight";
import { parseTrees } from "../../../src/game/trees";
import { stepAside, swapProblem } from "../../../src/game/vehicleChoice";
import {
  blendWalker,
  RADIUS,
  spawnWalker,
  STEP,
  stepWalker,
  type MoveInput,
} from "../../../src/game/walker";
import { createFooting, createWalkerWorld, standWalker } from "../../../src/game/walkerPlace";
import { readWorldArea } from "../../../src/game/worldArea";
import { createDoorIndex, readDoors } from "../../../src/inside/doors";
import { readFacts } from "../../../src/inside/facts";
import { createHouse, type House } from "../../../src/inside/house";
import { errandPlace } from "../../../src/inside/porch";
import { repackTrees } from "../../../src/look/format2";
import { createDirector } from "../../../src/missions/director";
import { peopleNow } from "../../../src/missions/people";
import { createHighScores } from "../../../src/missions/score";
import { createStreets } from "../../../src/missions/streets";
import { createNpcLayer } from "../../../src/npc";
import { travelOf } from "../../../src/cars/collision";
import { parseRoadGraph } from "../../../src/npc/graph";
import { createRng } from "../../../src/rng";
import { wreckGrid } from "../../../src/npc/wreckGrid";
import {
  newPlaneCamera,
  turnPlaneCamera,
  updatePlaneCamera,
  type PlaneCamera,
} from "../../../src/plane/camera";
import {
  exitPlane,
  steerChute,
  type Chute,
  type ChuteSearch,
  type GlideWorld,
} from "../../../src/plane/chute";
import { launchPlane, stepPlane, type Plane, type PlaneWorld } from "../../../src/plane/flight";
import { createSolids } from "../../../src/plane/solids";
import { IDLE_PICNIC } from "../../../src/picnic/state";
import { mountPogo, stepPogo, type PogoState } from "../../../src/pogo/physics";
import { createArrest } from "../../../src/police/arrest";
import { arrestRoom, arrestSetting } from "../../../src/police/arrestPlace";
import { pickView } from "../../../src/police/arrestView";
import { parkedCarAt, type HitKind } from "../../../src/police/chase";
import { createCustody } from "../../../src/police/custody";
import { createPatrol } from "../../../src/police/patrol";
import { createSight } from "../../../src/police/sight";
import { longerBy } from "../../../src/police/space";
import { createSquad } from "../../../src/police/squad";
import { parseRoads } from "../../../src/roads/format";
import { createRoadQueries, surfaceHeight } from "../../../src/roads/height";
import { shadowCells } from "../../../src/shadows";
import { parseStreetLife } from "../../../src/street";
import { createBreakables } from "../../../src/street/breakables";
import { createBreakScene } from "../../../src/street/breakScene";
import { createFenceBetween } from "../../../src/street/fenceBetween";
import { withParkedCars } from "../../../src/street/parkedCars";
import { createPieces } from "../../../src/street/pieces";
import { collectPosts, createPostField, type Post, type PointXZ } from "../../../src/street/posts";
import type { Manifest } from "../../../src/world";
import { speechCanvas } from "../inside/fixtures";
import { loadHouses } from "../inside/houses";
import { worldFile, worldJson, worldTerrain } from "../worldFile";
import { ONE, picture } from "../npc/alone";

/** The airplane may leave the circles of the world by this much (m), as in plane/scene.ts. */
export const FLY_MARGIN = 150;

/** What the files of the world hold; nothing in it changes during a game. */
export async function loadMap() {
  const manifest = worldJson("manifest.json") as Manifest;
  const field = parseTerrain(manifest.terrain, worldTerrain(manifest.terrain));
  const roads = createRoadQueries(parseRoads(worldFile("roads.bin.gz")).meshes, field);
  const { scene } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(worldFile("buildings.glb.gz"), "");
  const meshes: Mesh[] = [];
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const mesh = object as Mesh;
    if (mesh.geometry.index) mesh.geometry = mesh.geometry.toNonIndexed();
    meshes.push(mesh);
  });
  const homes = await loadHouses();
  const graph = parseRoadGraph(worldJson("roadgraph.json"));
  return {
    manifest,
    area: readWorldArea(manifest),
    roads,
    groundAt: surfaceHeight(roads.heightAt, field),
    rings: parseCollision(worldFile("collision.bin.gz")),
    trees: parseTrees(repackTrees(worldFile("trees.bin"), worldFile("tree-landclass.bin"))),
    street: parseStreetLife(worldJson("streetlife.json")),
    walls: shadowCells(meshes).map(({ geometry }) => geometry),
    homes,
    doors: readDoors(homes.mesh),
    graph,
    streets: createStreets(graph.lanes),
  };
}
export type GameMap = Awaited<ReturnType<typeof loadMap>>;

/** What the robot holds down in a step. */
export interface Held extends MoveInput {
  readonly jump: boolean;
  /** -1 down to 1 up, in the airplane. */
  readonly rise: number;
  readonly brake: boolean;
}
export const NOTHING: Held = {
  ...{ forward: 0, strafe: 0, run: false },
  ...{ jump: false, rise: 0, brake: false },
};

/** A new game on the map. The seed gives the people, the traffic and the police their places. */
export function createGame(map: GameMap, seed: number) {
  const { area, groundAt, roads, street, trees, graph, homes } = map;
  const collider = createCollider(map.rings, trees);
  const posts = createPostField(collectPosts(street, []));
  const breakables = createBreakables({
    grid: withPosts(
      withParkedCars(createWorldCarGrid(map.rings, trees), street.parkedCars),
      posts.posts.map(({ x, z, radius }) => ({ x, z, radius })),
    ),
    ...{ street, trees, groundAt },
    onStreet: (x, z) => roads.surfaceAt(x, z) === "carriageway",
  });
  const solids = createSolids({ houses: map.walls, plants: trees, groundAt });
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1400);
  const sight = createSight([camera], groundAt);
  const nothing = () => undefined;
  const breaking = createBreakScene({
    breakables,
    pieces: createPieces({ groundAt, trees, street, warn: nothing }),
    heightAt: groundAt,
    setBarrier: nothing,
    setThingPose: nothing,
    setTreePose: nothing,
    setTreeWounds: nothing,
    removeTrunk: collider.removeTrunk,
    dust: nothing,
    sound: nothing,
    showShoved: nothing,
    dentShoved: nothing,
    refreshShadows: nothing,
    canSee: sight.canSee,
  });
  const [homeX, , homeZ, homeHeading] = map.manifest.spawn.player;
  const [carX, , carZ, carHeading] = map.manifest.spawn.car;
  const carSpawn = { x: carX, z: carZ, heading: carHeading };

  /** How often things have happened: the test asks for each of them. */
  const seen = {
    ...{ steps: 0, crashes: 0, explosions: 0, respawns: 0, rides: 0, flights: 0, chutes: 0 },
    ...{ landings: 0, pogo: 0, houses: 0, chases: 0, arrests: 0, errands: 0, calls: 0, breaks: 0 },
  };
  let session = newCarSession(carSpawn);
  let car: CarState = session.car;
  let spec = redHatchback;
  const models = new Map<VehicleId, VehicleModel>();
  const modelOf = (id: VehicleId) => {
    const model = models.get(id) ?? createAnyVehicle(id);
    models.set(id, model);
    return model;
  };
  let vehicle = modelOf(spec.id);
  let ground: "walk" | "car" = "walk";
  let orbit: Orbit = { yaw: homeHeading, pitch: 0.35, distance: 6 };
  let pogo: PogoState | undefined;
  let flight: { plane: Plane; view: PlaneCamera } | undefined;
  let chute: Chute | undefined;
  // A count and not the clock, so that each run is the same.
  let tests = 0;
  const search: ChuteSearch = { more: () => --tests > 0 };
  let house: House | undefined;
  let chase: ChaseCameraState | undefined;
  const figure = createCharacter();

  const random = createRng(seed);
  const people = createNpcLayer(graph, {
    seed,
    heightAt: groundAt,
    insideFootprint: collider.insideFootprint,
    onCrash(crash) {
      countHit("traffic", crash.id);
      apply(reportCarCrash(session, crash, true, spec));
    },
    wall: wreckGrid(() => breakables.grid, breaking.breaks, groundAt),
    railings: breakables.railings,
    fencesNear: breakables.fencesNear,
    fenceBetween: createFenceBetween(street, () => breakables.breaks),
    knock: ({ point, normal, speed, travel }) => knock(point, normal, speed, travel),
    onWreck: nothing,
    canvas: speechCanvas(),
  });
  const squad = createSquad({
    graph,
    grid: () => breakables.grid,
    heightAt: groundAt,
    contains: area.contains,
    pick: (count) => random.int(count),
  });
  const patrol = createPatrol(squad, () => true);
  const arrest = createArrest({ heightAt: groundAt, seed: seed + 1 });
  const custody = createCustody(arrest, () => true);
  const director = createDirector({
    places: homes.places,
    streets: map.streets,
    home: { x: homeX, z: homeZ },
    rng: createRng(seed + 2),
    scores: createHighScores(() => ({ getItem: () => null, setItem: nothing })),
    people: () => peopleNow(graph.walk, people.simulation.pedestrians),
  });

  const footing = createFooting({
    ...{ collider, contains: area.contains },
    ...{ fencesNear: breakables.fencesNear, railings: breakables.railings },
  });
  const { canStand, canReach } = footing;
  const trafficCars = () => people.simulation.carBoxes();
  const everybody = () => people.simulation.everybody();
  const ownVehicle = () => ({ car, spec });
  const bodiesNow = createBodies({
    traffic: trafficCars,
    wrecks: () => people.simulation.wreckBoxes(),
    vehicle: ownVehicle,
    parked: breakables.standingCars,
    police: () => patrol.boxes,
    people: everybody,
    walker: () => walker,
    picnic: () => IDLE_PICNIC,
  });
  const walkerWorld = createWalkerWorld({
    ...{ collider, contains: area.contains, heightAt: groundAt },
    ...{ vehicle: ownVehicle, bodiesNow, fencesNear: breakables.fencesNear },
  });
  let walker = spawnWalker(homeX, homeZ, homeHeading, walkerWorld);
  const walkerFrame = blendWalker(walker, walker, 0);
  const planeWorld: PlaneWorld = {
    solids,
    limit(spot) {
      if (area.contains(spot.x, spot.z)) return;
      Object.assign(spot, area.clampFlyTarget(spot.x, spot.z, FLY_MARGIN));
    },
  };

  const playerNow = () =>
    playerPlace({
      ...{ ground, walker, car, pogo, chute, groundAt },
      ...{ seated: false, inside: house !== undefined, plane: flight?.plane },
    });
  const standingAndDriving = () => bodiesNow({ without: ["people", "walker", "picnic"] });

  function stand(x: number, z: number, heading: number) {
    walker = standWalker({ x, z }, heading, walkerWorld, walkerFrame);
    orbit = { ...orbit, yaw: heading };
  }

  // The vehicle.
  function countHit(kind: HitKind, id: number | undefined) {
    if (id === undefined) return;
    const before = patrol.phase;
    patrol.hit(kind, id, playerNow().state === "car");
    if (before === "idle" && patrol.phase === "chasing") seen.chases++;
  }
  function knock(point: PointXZ, normal: PointXZ, push: number, travel: PointXZ) {
    const struck = posts.strike(point, normal, push, travel);
    if (!struck || struck.outcome === "none") return "none";
    for (const member of posts.pole(struck.index)) {
      const { x, z } = posts.posts[member] as Post;
      if (struck.outcome === "broken") breakables.dropPost(x, z);
    }
    return struck.outcome;
  }
  function knockByCar({ point, normal, impactSpeed }: CrashContact) {
    const index = posts.find(point);
    if (knock(point, normal, impactSpeed, travelOf(car)) === "none" || index === undefined) return;
    countHit((posts.posts[index] as Post).kind, posts.pole(index)[0]);
  }
  function onEvent(event: CarEvent) {
    if (event.type === "crash") {
      const { crash } = event;
      seen.crashes++;
      if (crash.cost > 0) vehicle.dent(car, crash);
      if (crash.kind === "post") knockByCar(crash);
      if (crash.kind === "building")
        countHit("parked", parkedCarAt(breakables.parkedCars(), crash.point));
    } else if (event.type === "crush") {
      const travel = travelOf(car);
      const index = breakables.drop(event.obstacle);
      const point = [event.x, event.z] as const;
      const impactSpeed = crushPush(event.kind, event.speed);
      if (event.kind === "post")
        knockByCar({ kind: "post", point, normal: [-travel[0], -travel[1]], impactSpeed });
      else countHit("parked", index);
    } else if (event.type === "roof") {
      const { kind, id } = event.roof;
      if (kind === "parked") breaking.press(id, event.point, event.speed, spec.mass);
      else if (kind !== "police") people.landOn(id, event.point, event.speed, spec, ONE);
      if (kind !== "police") countHit(kind, id);
    } else if (event.type === "explode") {
      seen.explosions++;
      vehicle.burn();
      if (ground !== "car") return;
      if (custody.busy) custody.breakOff();
      const free = (x: number, z: number) =>
        canReach(car)(x, z) && distanceToCar({ x, z }, car, spec) > RADIUS;
      const spot = ejectSpot(car, free, spec) ?? { x: homeX, z: homeZ };
      stand(spot.x, spot.z, car.heading);
      ground = "walk";
    } else if (event.type === "respawn") {
      seen.respawns++;
      vehicle.repair();
    }
  }
  function apply(step: ReturnType<typeof stepCarSession>) {
    session = step.session;
    car = session.car;
    step.events.forEach(onEvent);
  }
  function putCar(pose: { x: number; z: number; heading: number }, speed = 0) {
    session = newCarSession(pose);
    session = { ...session, car: { ...session.car, speed } };
    car = session.car;
    vehicle.repair();
  }
  function stepCar(asked: CarInput) {
    if (caller.searching) moveCalled(caller.search());
    if (caller.coming && !caller.searching) {
      moveCalled(caller.step(walker));
      return;
    }
    const start = car;
    const atWheel = ground === "car" && !flight && !patrol.held;
    const wanted = atWheel ? asked : DRIVERLESS;
    apply(
      stepCarSession(session, vehicle.wish?.(wanted, car.speed) ?? wanted, breakables.grid, {
        breaks: breaking.breaks,
        spawn: carSpawn,
        canRespawn: distanceToCar(walker, carSpawn, spec) > RADIUS,
        surfaceAt: roads.surfaceAt,
        road: { ...roads, groundAt },
        contains: area.contains,
        spec,
        roofs: () => [
          ...breakables.roofs(),
          ...people.simulation.roofs(),
          ...patrol.boxes.map((box, id) => ({ ...box, kind: "police" as const, id })),
        ],
      }),
    );
    if (session.wreck === undefined) {
      car = limitCar(car, people.collideCar(car, spec, ONE), area.contains);
      const stopped = patrol.stopCar(car, spec);
      if (stopped) {
        const clear = collideCar(breakables.grid, start, stopped, undefined, 0, spec);
        car = limitCar(start, clear.car, area.contains);
      }
      session = { ...session, car };
    }
    vehicle.ride?.(car, groundAt);
  }

  const parking = createParking(
    { world: { heightAt: groundAt, area, collider, roads } },
    // The clock stands, so each search ends in one go and the game stays the same every time.
    {
      ...{
        graph,
        grid: () => breakables.grid,
        streets: [],
        notes: { show: nothing },
        now: () => 0,
      },
    },
  );
  const caller = createCarCaller({
    parking,
    spec: () => spec,
    contains: area.contains,
    seen: sight.canSee,
    bodies: () => bodiesNow({ without: ["vehicle"] }),
  });
  function moveCalled(next: Arrival | undefined) {
    if (!next) return;
    const { damage } = session;
    putCar(next.pose, next.speed);
    session = { ...session, damage };
  }

  // The police.
  const room = arrestRoom(
    (x, z, radius) => footing.hasRoom(x, z, radius, radius + 0.05),
    standingAndDriving,
  );
  function arrestPlace() {
    const driving = ground === "car";
    if (!driving && pogo) leavePogo();
    room.refresh();
    const setting = arrestSetting({
      walker,
      vehicle: driving ? { car, spec } : undefined,
      cars: patrol.nearestTo(driving ? car : walker),
      free: room.free,
      reaches: canReach(car),
    });
    if (!setting) return undefined;
    const { x, z } = setting.figure;
    solids.prepare(x, z);
    const view = pickView({
      figure: { x, y: groundAt(x, z), z },
      police: patrol.nearestTo({ x, z })[0] ?? { x, z },
      camera: camera.position,
      vehicles: standingAndDriving().map((box) => ({ ...box, height: 1.6 })),
      solid: (px, py, pz) => solids.touch(px, py, pz, 0.3) > 0,
    });
    return { ...setting, viewer: view.eye };
  }
  function stepPolice() {
    const player = playerNow();
    const driving = player.state === "car";
    patrol.step({
      ...{ driving, player, blanket: undefined, people: everybody },
      boxes: () => bodiesNow({ without: ["parked", "police", "people", "walker", "picnic"] }),
      longer: driving ? longerBy(spec) : 0,
      afoot: onFoot(player),
      hidden: player.state === "inside",
      traffic: trafficCars,
      canSee: sight.canSee,
      scene: custody.scene,
    });
    for (const pose of patrol.poses)
      if (pose.post)
        knock(pose.post.point, pose.post.normal, pose.post.impactSpeed, travelOf(pose));
    const running = () => arrest.running;
    const ran = running();
    if (ran) room.refresh();
    custody.step({
      phase: patrol.phase,
      standing: () => Math.abs(playerNow().speed) < 0.2 && Math.abs(patrol.pose?.speed ?? 0) < 0.2,
      setting: arrestPlace,
    });
    if (!ran && running()) seen.arrests++;
    if (running()) {
      arrest.figure(0.5);
      arrest.drawOfficers(0.5);
    }
    const { released } = custody;
    if (!released) return;
    stand(released.x, released.z, released.heading);
    ground = "walk";
  }

  // The keys.
  function leavePogo() {
    if (pogo) {
      const { x, z } = walkerWorld.resolve(pogo.x, pogo.z, pogo.x, pogo.z);
      walker = spawnWalker(x, z, pogo.heading, walkerWorld);
    }
    pogo = undefined;
  }
  let fits = figureFits(bodiesNow);
  const airWorld: GlideWorld = {
    groundAt,
    touches: (x, y, z, radius) => solids.touch(x, y, z, radius) > 0,
    canStand: (x, z) => canStand(x, z) && fits(x, z),
    topAt: (x, z) => Math.max(solids.roofTop(x, z, RADIUS), solids.treeTop(x, z)),
    inside: area.contains,
  };
  const waits = () => custody.busy || chute !== undefined || house !== undefined;
  const keys = {
    use() {
      if (waits() || flight) return;
      if (ground === "walk") {
        if (!canEnterCar(walker, car, spec) || session.wreck !== undefined) return;
        leavePogo();
        caller.cancel();
        ground = "car";
        seen.rides++;
        return;
      }
      const spot = car.flight ? undefined : exitPlacement(car, RADIUS, canReach(car), spec);
      if (!spot) return;
      ground = "walk";
      stand(spot.x, spot.z, car.heading);
    },
    fly() {
      if (waits()) return;
      if (!flight) {
        const driving = ground === "car";
        const from = driving ? planeStart(car, spec) : (pogo ?? walker);
        const heading = driving ? car.heading : orbit.yaw;
        flight = { plane: launchPlane(from, heading, planeWorld), view: newPlaneCamera(heading) };
        seen.flights++;
        return;
      }
      const { plane } = flight;
      flight = pogo = undefined;
      ground = "walk";
      solids.prepare(plane.x, plane.z);
      fits = figureFits(bodiesNow);
      const { x, z } = area.clampFlyTarget(plane.x, plane.z, 0);
      const exit = exitPlane({ x, y: plane.y, z, heading: plane.heading }, airWorld);
      if (exit.chute) {
        search.ways = undefined;
        chute = exit.chute;
        seen.chutes++;
      } else stand(exit.spot?.x ?? homeX, exit.spot?.z ?? homeZ, plane.heading);
    },
    pogo() {
      if (waits() || flight || ground === "car") return;
      if (pogo) leavePogo();
      else {
        pogo = mountPogo(walker, walkerWorld);
        seen.pogo++;
      }
    },
    errand() {
      if (custody.busy) return;
      const { phase } = director.view;
      director.press();
      if (phase === "offered" && director.view.phase === "running") seen.errands++;
    },
    call() {
      const away = distanceToCar(walker, car, spec);
      if (waits() || flight || ground === "car" || pogo || patrol.held) return;
      if (session.wreck !== undefined || caller.coming || away < 10) return;
      moveCalled(caller.call(walker, car));
      seen.calls++;
    },
    door() {
      if (custody.busy) return;
      if (house) {
        const { heading } = house.facts;
        if (!house.atDoor()) return;
        house.dispose();
        house = undefined;
        const spot = stepOut(walker, bodiesNow, footing);
        stand(spot.x, spot.z, heading + Math.PI);
        return;
      }
      if (waits() || flight || ground === "car" || pogo) return;
      const door = doors.at(walker.x, walker.z, walker.heading);
      if (!door) return;
      const facts = readFacts({ ...homes, door });
      house = createHouse({ facts, player: figure, onStep: nothing, createCanvas: speechCanvas });
      seen.houses++;
    },
  };
  const doors = createDoorIndex(map.doors);

  /** Another vehicle where the old one stands or near by, as in the vehicle menu. */
  function change(id: VehicleId) {
    const next = vehicleSpec(id);
    if (next === spec || custody.busy) return;
    caller.cancel();
    const aside =
      ground === "walk" ? stepAside(walker, car, next, RADIUS, canReach(walker)) : walker;
    const problem = swapProblem(car, next, {
      wrecked: session.wreck !== undefined,
      blocked: (one) =>
        isBlocked(breakables.grid, car, one, one.crushes ? breakables.gives : undefined),
      others: bodiesNow({ without: ["vehicle", "parked", "walker"] }),
      walkerFits: () => aside !== undefined,
    });
    if (problem && problem !== "crowded") return;
    const size = { long: next.length / 2, wide: next.width / 2 };
    const bodies = () => bodiesNow({ without: ["vehicle", "parked"] });
    const elsewhere = problem && parking.find({ from: car, size, bodies }, () => true);
    if (elsewhere instanceof Promise) throw new Error("a search that does not end");
    spec = next;
    vehicle = modelOf(id);
    putCar(elsewhere ?? car);
    apply(settle(session, breakables.grid, spec, breaking.breaks));
    if (!elsewhere && aside && aside !== walker) stand(aside.x, aside.z, walker.heading);
  }

  /** Where the player is drawn from, as in main.ts. */
  function lookFrom(input: Held) {
    if (flight) {
      const { plane, view } = flight;
      const moving = input.forward !== 0 || input.strafe !== 0 || input.rise !== 0;
      updatePlaneCamera(view, plane, STEP, moving, solids);
      camera.position.copy(view.eye);
      camera.lookAt(view.target.x, view.target.y, view.target.z);
    } else if (ground === "car") {
      chase = updateChaseCamera(car, groundAt(car.x, car.z), STEP, chase, spec);
      camera.position.copy(chase.position);
      camera.lookAt(chase.lookAt.x, chase.lookAt.y, chase.lookAt.z);
    } else {
      const { x, z } = playerNow();
      const target = { x, y: groundAt(x, z) + 1.5, z };
      camera.position.copy(cameraPosition(orbit, target, groundAt));
      camera.lookAt(target.x, target.y, target.z);
    }
    sight.refresh();
  }

  /** One fixed step with one picture. */
  function step(held: Held) {
    seen.steps++;
    const input = custody.busy ? NOTHING : held;
    posts.step(STEP);
    if (flight) {
      const { forward, strafe, rise, run } = input;
      stepPlane(flight.plane, { forward, turn: strafe, rise, fast: run }, planeWorld);
    }
    stepCar({
      throttle: input.forward,
      steer: -input.strafe,
      brake: input.brake,
      handbrake: input.jump,
    });
    breaking.step(STEP, { ...car, length: spec.length, width: spec.width });
    seen.breaks = breakables.breaks.length;
    stepPolice();
    vehicle.place(car, groundAt, STEP);
    vehicle.aim?.(car, breakables.grid, STEP);
    vehicle.showDamage(session.damage, STEP);
    if (house) {
      const yaw = orbit.yaw - house.facts.heading;
      house.step(input, yaw);
      house.update({ ...orbit, yaw }, 0.5, STEP);
    } else if (chute) {
      solids.prepare(chute.x, chute.z);
      fits = figureFits(bodiesNow);
      tests = 200;
      const { strafe, forward } = input;
      const next = steerChute(chute, { strafe, forward, yaw: orbit.yaw }, airWorld, search);
      ({ chute } = next);
      if (next.landed) {
        const { x, z, heading } = next.chute;
        chute = undefined;
        stand(x, z, heading);
        seen.landings++;
      }
    } else if (!flight && ground === "walk") {
      if (pogo) {
        pogo = stepPogo(pogo, input, orbit.yaw, walkerWorld);
        const { x, z, vx, vz, heading } = pogo;
        walker = { ...walker, x, z, vx, vz, heading, speed: Math.hypot(vx, vz) };
      } else walker = stepWalker(walker, input, orbit.yaw, walkerWorld);
    }
    const { state, x, z, speed } = playerNow();
    const mode = state === "car" ? "car" : state === "plane" || state === "chute" ? "fly" : "walk";
    const place = house
      ? errandPlace(house.facts.place, director.view.target, { x, z })
      : ({ mode, x, z } as const);
    director.step({ ...place, pogo: state === "pogo", speed });
    lookFrom(input);
    picture(
      people,
      STEP,
      {
        ...{ x, z, car, vehicle: spec, police: patrol.boxes, lying: breakables.lying() },
        walker: onFoot(playerNow()) ? walker : undefined,
      },
      camera,
    );
  }

  return {
    step,
    keys,
    change,
    /** Turns the view, as a drag does. */
    turn(yaw: number, pitch: number) {
      orbit = { ...orbit, yaw: orbit.yaw + yaw };
      if (flight) turnPlaneCamera(flight.view, yaw, pitch);
    },
    /** Puts the player on foot, out of every vehicle. */
    walkFrom(x: number, z: number, heading: number) {
      if (custody.busy) custody.breakOff();
      house?.dispose();
      flight = chute = pogo = house = undefined;
      ground = "walk";
      stand(x, z, heading);
    },
    putCar,
    /** The vehicle rolls at `speed` m/s. */
    push(speed: number) {
      session = { ...session, car: { ...car, speed } };
      car = session.car;
    },
    /** Four hits, so that the police come. */
    alarm() {
      for (const id of [1001, 1002, 1003, 1004]) countHit("traffic", id);
    },
    /** Hits from the front until the vehicle has little health left. */
    hurt() {
      const travel = travelOf(car);
      const normal = [-travel[0], -travel[1]] as const;
      const point = [car.x + 2 * travel[0], car.z + 2 * travel[1]] as const;
      for (let i = 0; i < 40 && session.damage.health > 8; i++) {
        apply(reportCarCrash(session, { kind: "car", point, normal, impactSpeed: 8 }, true, spec));
        apply({
          session: { ...session, damage: { ...session.damage, contacts: new Map() } },
          events: [],
        });
      }
    },
    canStand,
    seen: seen as Readonly<typeof seen>,
    get player() {
      return playerNow();
    },
    /** Every number that can break, by name. */
    numbers() {
      const { matrix } = vehicle.root;
      return {
        walker,
        car,
        ...{ health: session.damage.health, pogo, chute, chase, arrest: arrest.running },
        plane: flight && { ...flight.plane, trail: undefined, climbTo: 0 },
        planeCamera: flight?.view.eye,
        house: house && { ...house.walker(), camera: house.camera.position },
        camera: camera.position,
        vehicle: matrix.elements,
        police: patrol.poses,
        siren: patrol.sirens(playerNow())[0],
        errand: { ...director.view, route: undefined },
      };
    },
    /** The people, the traffic and the thrown cars. */
    others: () => people.simulation.states(),
    /** Where the player is in a house, in its own frame, and its rooms. */
    get house() {
      return house;
    },
  };
}
export type Game = ReturnType<typeof createGame>;
