// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: more of what casts a shadow of the sun on high: the cars of the traffic, the parked and
 * the police cars and the people, for every picture, and the fences and hedges, only when the near
 * map is drawn again. Nothing here is seen by the camera. The stand-ins of the cars use the buffers
 * of the meshes that they stand for. The hit cars, which have a mesh each, share one stand-in with a
 * list of its own. So has that of the people, with who is near: a person has 280 triangles, and most
 * people in the picture are too far for the map. REQ-080: a stand-in goes with its mesh.
 */
import {
  BackSide,
  BoxGeometry,
  type BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferGeometry,
  InstancedBufferAttribute,
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Vector3,
  Vector4,
  type Material,
} from "three";
import { OWN_SHAPES } from "../cars/carFleet";
import { ALL_SHAPES, CAR_SHAPES, type CarShape } from "../cars/carShapes";
import { MOVER_SHADOW_LAYER, NEAR_SHADOW_LAYER } from "../shadows";
import { barrierLook } from "../street/barrierLook";
import { pointOn, type BarrierPiece, type Stretch } from "../street/barriers";
import { uploadSlots } from "../uploadSlots";
import { EXTRAS, type Extras } from "./extras";

/** The stand-in lies so far (m) inside the car, and its lower edge so high above the road. */
const INSIDE = 0.03;
const SILL = 0.16;

/**
 * The rings of a car from the ground up, each as shares of its half width and half length. The
 * number of the ring tells the shader the height: sill, belt, foot of the cabin, roof.
 */
const HULL = [
  [0.72, 1],
  [1, 0.84],
  [1, -0.84],
  [0.72, -1],
  [-0.72, -1],
  [-1, -0.84],
  [-1, 0.84],
  [-0.72, 1],
] as const;
const CABIN = (width: number) =>
  [
    [width, 1],
    [width, -1],
    [-width, -1],
    [-width, 1],
  ] as const;

/** Two closed tubes, one on the other, with their outside to the outside. */
function carForm(): BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  const tube = (low: readonly (readonly [number, number])[], high: typeof low, ring: number) => {
    const first = positions.length / 3;
    const count = low.length;
    for (const [x, z] of low) positions.push(x, ring, z);
    for (const [x, z] of high) positions.push(x, ring + 1, z);
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      const [a, b] = [first + i, first + next];
      index.push(a, a + count, b, b, a + count, b + count);
    }
    for (let i = 1; i < count - 1; i++) {
      index.push(first, first + i, first + i + 1);
      index.push(first + count, first + count + i + 1, first + count + i);
    }
  };
  tube(HULL, HULL, 0);
  tube(CABIN(0.94), CABIN(0.78), 2);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return geometry;
}

const CAR_VERTEX = `
attribute float instanceVariant;
uniform vec4 carHull[ ${ALL_SHAPES.length} ];
uniform vec4 carCabin[ ${ALL_SHAPES.length} ];
void main() {
	int type = int( instanceVariant + 0.5 );
	vec4 hull = carHull[ type ];
	vec4 cabin = carCabin[ type ];
	vec3 place = vec3( position.x * hull.x, ${SILL}, position.z * hull.y );
	if ( position.y > 0.5 ) place.y = hull.z * ( 0.89 - 0.11 * position.z );
	if ( position.y > 1.5 ) {
		place.y = hull.z * 0.75;
		place.z = position.z < 0.0 ? cabin.x : cabin.y;
	}
	if ( position.y > 2.5 ) place.yz = vec2( hull.w, position.z < 0.0 ? cabin.z : cabin.w );
	gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( place, 1.0 );
}`;
const PLAIN = "void main() { gl_FragColor = vec4( 1.0 ); }";

/**
 * Only depth counts. The far side of each form is drawn, as three.js does it for shadows: so the lit
 * side of the car that it stands for has no shadow of itself.
 */
const depthOf = (vertexShader: string, fragmentShader: string, uniforms = {}) =>
  new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    side: BackSide,
    shadowSide: BackSide,
  });

const carDepth = () =>
  depthOf(CAR_VERTEX, PLAIN, {
    carHull: {
      value: ALL_SHAPES.map(
        ({ width, length, belt, height }) =>
          new Vector4(width / 2 - INSIDE, length / 2 - INSIDE, belt, height - INSIDE),
      ),
    },
    carCabin: {
      value: ALL_SHAPES.map(
        ({ cabinRear, cabinFront, roofRear, roofFront }) =>
          new Vector4(cabinRear, cabinFront, roofRear, roofFront),
      ),
    },
  });

/** A mesh that is drawn only into the shadow maps that see this layer. */
function shadowOnly<T extends Mesh>(mesh: T, depth: Material, layer: number): T {
  mesh.customDepthMaterial = depth;
  mesh.castShadow = true;
  // What it stands for moves, and the bounds of that are not known here.
  mesh.frustumCulled = false;
  mesh.layers.set(layer);
  return mesh;
}

/** People beyond this (m) cast no shadow. Their dark contact ends there too (contact.ts). */
const PEOPLE_REACH = 60;

/** Fences and hedges within this of the camera can reach the near map: half of it to its corner, how
 * far the focus is from its middle and from the camera, and MOVED (m). */
const REACH = 85;
const MOVED = 8;
const SLOTS = 600;
/** Half the thickness (m) in the shadow. A leaf stands over the edge of a hedge, so it is less there. */
const HALF = { fence: 0.025, hedge: 0.34 } as const;
/** The foot of a barrier is so far (m) in the ground, which is not straight between its ends. */
const FOOT = 0.3;
/** The numbers of the kinds in the shader. */
const KIND = { hedge: 0, boards: 1, pickets: 2, mesh: 3 } as const;

const BARRIER_VERTEX = `
attribute vec4 ends;
attribute vec4 form;
attribute float from;
varying vec2 vPlace;
varying float vTall;
varying float vKind;
void main() {
	vec2 way = ends.zw - ends.xy;
	float size = max( length( way ), 0.001 );
	float share = position.x + 0.5;
	float half_ = form.w < 0.5 ? ${HALF.hedge.toFixed(3)} : ${HALF.fence.toFixed(3)};
	vec2 at = mix( ends.xy, ends.zw, share ) + vec2( -way.y, way.x ) / size * ( 2.0 * half_ * position.z );
	float up = position.y > 0.0 ? form.z : ${(-FOOT).toFixed(1)};
	vPlace = vec2( from + share * size, up );
	vTall = form.z;
	vKind = form.w;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( at.x, mix( form.x, form.y, share ) + up, at.y, 1.0 );
}`;
/** The gaps of the drawn fence (src/street/barrierLook.ts): pickets, rails and posts. */
const BARRIER_FRAGMENT = `
varying vec2 vPlace;
varying float vTall;
varying float vKind;
void main() {
	if ( vKind > 2.5 ) {
		if ( mod( vPlace.x + 0.03, 2.5 ) > 0.06 && vPlace.y < vTall - 0.04 ) discard;
	} else if ( vKind > 1.5 ) {
		bool rail = min( abs( vPlace.y - 0.22 * vTall ), abs( vPlace.y - 0.74 * vTall ) ) < 0.035;
		if ( ! rail && abs( mod( vPlace.x, 0.13 ) - 0.065 ) > 0.035 ) discard;
	}
	gl_FragColor = vec4( 1.0 );
}`;

/** Casts the shadow of a mesh with cars or people. */
interface StandIn {
  readonly mesh: InstancedMesh;
  /** Writes who casts in this picture; returns how many they are. */
  readonly fill: () => number;
}

type HeightAt = (x: number, z: number) => number;

/** Places for the cars with a mesh of their own: twice as many as there may be (OWN_SHAPES). */
const OWN_PLACES = 2 * OWN_SHAPES;

/**
 * The cars that were hit (src/cars/wrecks.ts): each has a mesh of its own, which moves as a whole. One
 * mesh casts the shadows of all of them, so they cost one draw call, and nothing is left of one that
 * has gone.
 */
function createOwnCars(depth: Material) {
  const variants = new InstancedBufferAttribute(new Float32Array(OWN_PLACES), 1);
  const geometry = carForm().setAttribute("instanceVariant", variants.setUsage(DynamicDrawUsage));
  const made = new InstancedMesh(geometry, depth, OWN_PLACES);
  const mesh = shadowOnly(made, depth, MOVER_SHADOW_LAYER);
  mesh.name = "shadows of hit cars";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const [place, own, size] = [new Matrix4(), new Matrix4(), new Vector3()];
  /** How high the points of a car reach (m), and which version of them that was. */
  const tops = new WeakMap<object, { readonly version: number; readonly top: number }>();

  /** What is left of the height of a car: a tank presses it flat, and a hit pushes in its roof. */
  function heightLeft({ geometry }: InstancedMesh, variant: number): number {
    const points = geometry.getAttribute("position") as BufferAttribute;
    let known = tops.get(points);
    if (known?.version !== points.version) {
      let top = 0;
      for (let i = 0; i < points.count; i++) top = Math.max(top, points.getY(i));
      tops.set(points, (known = { version: points.version, top }));
    }
    return Math.min(1, known.top / (CAR_SHAPES[variant] as CarShape).height);
  }

  function clear() {
    mesh.count = 0;
    mesh.visible = false;
  }
  clear();
  return {
    mesh,
    clear,
    add(car: InstancedMesh) {
      const slot = mesh.count;
      if (slot === OWN_PLACES) return;
      const variant = car.geometry.getAttribute("instanceVariant").getX(0);
      // It has moved since the last picture.
      car.updateWorldMatrix(true, false);
      car.getMatrixAt(0, own);
      place.multiplyMatrices(car.matrixWorld, own);
      mesh.setMatrixAt(slot, place.scale(size.set(1, heightLeft(car, variant), 1)));
      variants.setX(slot, variant);
      uploadSlots(mesh.instanceMatrix, slot);
      uploadSlots(variants, slot);
      mesh.count = slot + 1;
      mesh.visible = true;
    },
  };
}

/** One mesh with the fences and hedges near the camera. */
function createBarriers(pieces: readonly BarrierPiece[], heightAt: HeightAt) {
  const stride = 9;
  const buffer = new InstancedInterleavedBuffer(new Float32Array(SLOTS * stride), stride);
  const add = (size: number, offset: number) =>
    new InterleavedBufferAttribute(buffer, size, offset);
  const [ends, form, from] = [add(4, 0), add(4, 4), add(1, 8)];
  const box = new BoxGeometry();
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(box.getIndex());
  geometry.setAttribute("position", box.getAttribute("position"));
  Object.entries({ ends, form, from }).forEach(([name, made]) => geometry.setAttribute(name, made));
  geometry.instanceCount = 0;
  const depth = depthOf(BARRIER_VERTEX, BARRIER_FRAGMENT);
  const mesh = shadowOnly(new Mesh(geometry, depth), depth, NEAR_SHADOW_LAYER);
  mesh.name = "barrier shadows";
  const kinds = pieces.map((piece) => KIND[barrierLook(piece).kind]);
  /** What stands of each piece. */
  const standing = pieces.map(({ length }): readonly Stretch[] =>
    length > 0 ? [[0, length]] : [],
  );
  /** Round this place are those in the buffer: it belongs to the buffer and not to a view. */
  const centre = { x: Infinity, z: Infinity };

  /** How far the nearest point of a piece is. */
  function away({ a, b, length }: BarrierPiece, x: number, z: number) {
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const along = ((x - a[0]) * dx + (z - a[1]) * dz) / (length * length);
    const share = Math.min(1, Math.max(0, along));
    return Math.hypot(a[0] + dx * share - x, a[1] + dz * share - z);
  }

  function choose() {
    let slot = 0;
    pieces.forEach((piece, ref) => {
      if (away(piece, centre.x, centre.z) > REACH) return;
      const [low, high] = [heightAt(...piece.a), heightAt(...piece.b)];
      const groundAt = (along: number) => low + ((high - low) * along) / piece.length;
      for (const [start, end] of standing[ref] as readonly Stretch[]) {
        if (slot === SLOTS) return;
        ends.setXYZW(slot, ...pointOn(piece, start), ...pointOn(piece, end));
        form.setXYZW(slot, groundAt(start), groundAt(end), piece.height, kinds[ref] as number);
        from.setX(slot, start);
        slot += 1;
      }
    });
    geometry.instanceCount = slot;
    uploadSlots(buffer, 0, slot);
  }

  return {
    mesh,
    around(x: number, z: number) {
      if (Math.hypot(x - centre.x, z - centre.z) <= MOVED) return;
      Object.assign(centre, { x, z });
      choose();
    },
    open(ref: number, rests: readonly Stretch[]) {
      standing[ref] = rests;
      // The next map chooses again.
      centre.x = Infinity;
    },
  };
}

export function createSunCasters(
  pieces: readonly BarrierPiece[],
  heightAt: HeightAt,
  { crowdShadows, barrierShadows }: Extras = EXTRAS,
) {
  const group = new Group();
  group.name = "shadows of the sun";
  const barriers =
    barrierShadows && pieces.length > 0 ? createBarriers(pieces, heightAt) : undefined;
  if (barriers) group.add(barriers.mesh);
  const depth = carDepth();
  const ownCars = createOwnCars(depth);
  group.add(ownCars.mesh);
  const eye = { x: 0, z: 0 };
  const standIns = new Map<InstancedMesh, StandIn>();

  function carsLike(herd: InstancedMesh): StandIn {
    // A form of its own: three.js frees all buffers of a stand-in that goes.
    const geometry = carForm();
    geometry.setAttribute("instanceVariant", herd.geometry.getAttribute("instanceVariant"));
    const mesh = shadowOnly(new InstancedMesh(geometry, depth, 0), depth, MOVER_SHADOW_LAYER);
    mesh.instanceMatrix = herd.instanceMatrix;
    return { mesh, fill: () => herd.count };
  }

  function peopleLike(herd: InstancedMesh, legs: Material): StandIn {
    const places = herd.instanceMatrix;
    const walks = herd.geometry.getAttribute("instanceWalk") as InstancedBufferAttribute;
    const geometry = new BufferGeometry().setIndex(herd.geometry.getIndex());
    for (const [name, attribute] of Object.entries(herd.geometry.attributes)) {
      geometry.setAttribute(name, attribute);
    }
    const near = new InstancedBufferAttribute(new Float32Array(walks.array.length), 4);
    geometry.setAttribute("instanceWalk", near.setUsage(DynamicDrawUsage));
    const made = new InstancedMesh(geometry, herd.material, places.count);
    made.instanceMatrix.setUsage(DynamicDrawUsage);
    const mesh = shadowOnly(made, legs, MOVER_SHADOW_LAYER);
    function fill() {
      let slot = 0;
      for (let i = 0; i < herd.count; i++) {
        const [x, z] = [places.getComponent(i, 12), places.getComponent(i, 14)];
        if (Math.hypot(x - eye.x, z - eye.z) > PEOPLE_REACH) continue;
        mesh.instanceMatrix.copyAt(slot, places, i);
        near.copyAt(slot, walks, i);
        slot += 1;
      }
      uploadSlots(mesh.instanceMatrix, 0, slot);
      uploadSlots(near, 0, slot);
      return slot;
    }
    return { mesh, fill };
  }

  /** REQ-080: whoever frees a mesh frees its stand-in, for example when the people start again. */
  function leaveWith(herd: InstancedMesh, { mesh }: StandIn) {
    const leave = () => {
      herd.removeEventListener("dispose", leave);
      standIns.delete(herd);
      group.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    };
    herd.addEventListener("dispose", leave);
  }

  /** What casts the shadow of these cars or people; undefined for other things. */
  function standInFor(herd: InstancedMesh): StandIn | undefined {
    const known = standIns.get(herd);
    if (known) return known;
    const { geometry, customDepthMaterial: legs } = herd;
    let made: StandIn | undefined;
    if (geometry.hasAttribute("instanceVariant")) made = carsLike(herd);
    else if (legs && geometry.hasAttribute("instanceWalk")) made = peopleLike(herd, legs);
    if (!made) return undefined;
    standIns.set(herd, made);
    leaveWith(herd, made);
    group.add(made.mesh);
    return made;
  }

  return {
    group,
    /**
     * Call it first for each view of a picture, with the place of its camera: what is not cast after it
     * has no shadow. Only when a still map of this view is `due` in the picture it chooses the fences
     * and hedges that can be in the near one. Nothing else reads them, so all views share one buffer.
     */
    begin: (x: number, z: number, due = true) => {
      Object.assign(eye, { x, z });
      for (const { mesh } of standIns.values()) mesh.visible = false;
      ownCars.clear();
      if (due) barriers?.around(x, z);
    },
    /**
     * The cars and the people of a mesh, as they are in this picture. Give each mesh once. One that
     * casts its own shadow, as the car that the player drives, gets no second one.
     */
    cast: (herd: InstancedMesh) => {
      if (!crowdShadows || !herd.visible || herd.castShadow) return;
      if (herd.instanceMatrix.count === 1 && herd.geometry.hasAttribute("instanceVariant")) {
        ownCars.add(herd);
        return;
      }
      const made = standIns.size;
      const shadow = standInFor(herd);
      if (!shadow) return;
      shadow.mesh.count = shadow.fill();
      // REQ-073: a new one goes through the shadow pass also with nobody in it. Nothing is drawn, but
      // its shader is built while the game loads, not when the first person comes near.
      shadow.mesh.visible = shadow.mesh.count > 0 || standIns.size > made;
    },
    /** REQ-059: only these stretches (m from the start) of a fence or a hedge still stand. */
    open: (ref: number, rests: readonly Stretch[]) => barriers?.open(ref, rests),
  };
}
