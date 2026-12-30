// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the dark contact on the ground below what stands and what moves.
import {
  BoxGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshDepthMaterial,
  type InstancedBufferGeometry,
  type InterleavedBufferAttribute,
  type Mesh,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { createContactShade, MOVERS } from "../../../src/look/contact";
import { createDogMesh } from "../../../src/npc/street/dogModel";
import type { DogView } from "../../../src/npc/street/dogs";
import { createCheckModel } from "../../../src/police/checks/cameraModel";
import { ROAD_MATERIALS } from "../../../src/roads/materials";
import type { BarrierPiece } from "../../../src/street/barriers";
import { RAMP_SIZES, withRamps } from "../../../src/street/ramps";
import { createAnimalMesh } from "../../../src/wildlife/model";
import { bus } from "../../../src/car/busSpec";
import { redHatchback, tank } from "../../../src/car/spec";
import { createAnyVehicle } from "../car/anyVehicle";

const HOUSE = [
  { x: 10, z: 10 },
  { x: 10, z: 20 },
  { x: 20, z: 20 },
  { x: 20, z: 10 },
];

function shade(places: Partial<Parameters<typeof createContactShade>[0]> = {}) {
  const contact = createContactShade({
    ...{ trees: [], outlines: [], hedges: [], heightAt: (x: number) => x / 100, ...places },
  });
  const [child] = contact.mesh.children;
  const moving = child as typeof contact.mesh | undefined;
  if (!moving) throw new Error("Nothing holds what moves");
  const read = (geometry: InstancedBufferGeometry, name: string, slot: number) => {
    // Without a list of parts each shade is whole.
    if (name === "span" && !geometry.hasAttribute(name)) return [-1, 1, 1, 1];
    const made = geometry.getAttribute(name);
    return Array.from(
      { length: made.itemSize },
      (_, at) => Math.round(made.getComponent(slot, at) * 1000) / 1000,
    );
  };
  const slotOf = (geometry: InstancedBufferGeometry, at: number) => ({
    place: read(geometry, "place", at),
    shape: read(geometry, "shape", at),
    look: read(geometry, "look", at),
  });
  const slot = (at: number) => slotOf(moving.geometry, at);
  return {
    contact,
    moving,
    slot,
    /** The part of the shade in a slot, from -1 to 1 along it, and how dark it is at both ends. */
    span: (at: number) => read(moving.geometry, "span", at),
    /** What moves and is drawn. */
    drawn: () => Array.from({ length: moving.geometry.instanceCount }, (_, at) => slot(at)),
    /** All numbers of all slots are in it, so a picture has one upload. */
    buffer: (moving.geometry.getAttribute("place") as InterleavedBufferAttribute).data,
    /** What stands still and is drawn. */
    still: () => {
      const { geometry } = contact.mesh;
      return Array.from({ length: geometry.instanceCount }, (_, at) => slotOf(geometry, at));
    },
  };
}
const EYE = { x: 0, y: 2, z: 0 };
const CAR = { length: 4.5, width: 1.8, wheelBase: 2.6, rearAxleOffset: 1.3 };

/** An instanced mesh with somebody at each place, turned by `heading` and leaning by `lean`. */
function herd(name: string, places: readonly (readonly number[])[], heading = 0, lean = 0) {
  const mesh = new InstancedMesh(new BoxGeometry(), undefined, places.length + 1);
  mesh.name = name;
  mesh.count = places.length;
  const turn = new Matrix4().makeRotationY(heading).multiply(new Matrix4().makeRotationX(lean));
  places.forEach(([x = 0, y = 0, z = 0], i) => {
    mesh.setMatrixAt(i, turn.clone().setPosition(x, y, z));
  });
  // Somebody after the last one is not in the picture.
  mesh.setMatrixAt(places.length, new Matrix4().setPosition(1, 3, 1));
  return mesh;
}

describe("REQ-079 the contact with the ground", () => {
  it("is two draw calls with one shader, between the paint of the streets and the tyre marks", () => {
    const { contact, moving } = shade();
    for (const mesh of [contact.mesh, moving]) {
      expect(mesh.renderOrder).toBe(-1.5);
      expect(mesh.frustumCulled).toBe(false);
      expect(mesh.material).toMatchObject({ transparent: true, depthWrite: false });
    }
    expect(moving.material.vertexShader).toBe(contact.mesh.material.vertexShader);
    expect(moving.material.fragmentShader).toBe(contact.mesh.material.fragmentShader);
  });

  it("wins below what moves over the asphalt and the paint, which come nearer from afar", () => {
    const { polygonOffset, polygonOffsetFactor, polygonOffsetUnits } = shade().moving.material;
    const nearest = Math.min(...Object.values(ROAD_MATERIALS).map(({ offset }) => offset));
    expect(polygonOffset).toBe(true);
    // One step is one pixel: more of them would shine through the foot of a wall.
    expect(polygonOffsetFactor).toBe(nearest - 1);
    expect(polygonOffsetUnits).toBe(4 * (nearest - 1));
  });

  it("does not climb the trunks and the walls: what stands has no such offset", () => {
    expect(shade().contact.mesh.material.polygonOffset).toBe(false);
  });

  it("lies round the trunk of a tree, wider for a taller one", () => {
    const trees = [
      { x: 4, z: 5, height: 10 },
      { x: 8, z: 5, height: 2 },
      { x: 12, z: 5, height: 40 },
    ];
    const { contact, still } = shade({ trees });
    contact.begin(EYE);
    expect(still().map(({ shape }) => shape[2])).toEqual([0.22, 0.12, 0.5]);
    expect(still()[0]).toEqual({
      // The ground slopes: its height at both ends.
      ...{ place: [4, 5, 0.029, 0.051], shape: [1, 0, 0.22, 0.22], look: [0.9, 0.5, 0] },
    });
  });

  it("REQ-104 is not drawn with two views, and is there again with one", () => {
    const { contact } = shade({ trees: [{ x: 4, z: 5, height: 10 }] });
    contact.begin(EYE, false);
    expect(contact.mesh.visible).toBe(false);
    contact.begin(EYE);
    expect(contact.mesh.visible).toBe(true);
  });

  it("chooses the fences for the shadows of the sun only when their map is drawn", () => {
    const fence: BarrierPiece = {
      ...{ kind: "fence", a: [0, 0], b: [10, 0], length: 10, height: 1.2, seed: 0.5, line: 0 },
      ...{ halfWidth: 0.025, look: "pickets" },
    };
    const { contact } = shade({ barriers: [fence] });
    const shadows = contact.casters.children[0] as Mesh<InstancedBufferGeometry>;
    contact.begin(EYE, true, false);
    expect(shadows.geometry.instanceCount).toBe(0);
    contact.begin(EYE);
    expect(shadows.geometry.instanceCount).toBe(1);
  });

  it("runs along each wall of a house", () => {
    const { contact, still } = shade({ outlines: [HOUSE] });
    contact.begin(EYE);
    expect(still().map(({ place: [x, z] }) => [x, z])).toEqual([
      [10, 15],
      [15, 20],
      [20, 15],
      [15, 10],
    ]);
    expect(still()[1]?.shape).toEqual([1, 0, 5, 0]);
    expect(still()[1]?.look).toEqual([1, 0.42, 1]);
  });

  it("covers no pixel below a wall without a length", () => {
    const { contact, still } = shade({ outlines: [[{ x: 5, z: 5 }]] });
    contact.begin(EYE);
    expect(still().map(({ shape: [aside, ahead] }) => [aside, ahead])).toEqual([[0, 0]]);
  });

  it("runs along a very long wall also far from its ends", () => {
    const outlines = [
      [
        { x: -100, z: 5 },
        { x: 100, z: 5 },
      ],
    ];
    const { contact, still } = shade({ outlines });
    contact.begin(EYE);
    const pieces = still().filter(({ shape }) => shape[0] === 1);
    const ends = pieces.map(({ place: [x = 0], shape }) => [
      x - (shape[2] ?? 0),
      x + (shape[2] ?? 0),
    ]);
    // Without a gap, and each corner of the piece below the player is near enough to be seen.
    ends.slice(1).forEach(([from], i) => expect(from).toBeCloseTo(ends[i]?.[1] as number, 6));
    expect(Math.min(...ends.flat())).toBeLessThanOrEqual(-60);
    expect(Math.max(...ends.flat())).toBeGreaterThanOrEqual(60);
    expect(Math.max(...pieces.map(({ shape }) => shape[2] as number))).toBeLessThanOrEqual(10);
  });

  it("cuts a hedge into short pieces, and lets go of those in an opening", () => {
    const hedges = [
      { a: [0, 5], b: [0, 6], length: 1 },
      { a: [0, 0], b: [12, 0], length: 12 },
    ] as const;
    const { contact, still } = shade({ hedges });
    contact.begin(EYE);
    const middles = () => still().map(({ place: [x] }) => x);
    expect(middles()).toEqual([0, 1.5, 4.5, 7.5, 10.5]);
    expect(still()[1]?.shape).toEqual([1, 0, 1.5, 0.35]);
    contact.open(1, [
      [0, 4],
      [7, 12],
    ]);
    contact.begin(EYE);
    expect(middles()).toEqual([0, 1.5, 7.5, 10.5]);
    // A fence comes after the hedges and has no shade.
    contact.open(2, []);
    contact.begin(EYE);
    expect(middles()).toHaveLength(4);
  });

  it("goes with a felled tree", () => {
    const trees = [
      { x: 4, z: 5, height: 10 },
      { x: 4, z: 6, height: 10 },
    ];
    const { contact, still } = shade({ trees });
    contact.begin(EYE);
    expect(still()).toHaveLength(2);
    contact.fell(4, 6);
    contact.fell(400, 6);
    contact.begin(EYE);
    expect(still().map(({ place }) => place[1])).toEqual([5]);
  });

  it("follows the eye in steps of 8 m, and holds what is within 60 m", () => {
    const trees = [
      { x: 59, z: 0, height: 10 },
      { x: 64, z: 0, height: 10 },
      { x: -59, z: 0, height: 10 },
      { x: 300, z: 0, height: 10 },
    ];
    const { contact, still } = shade({ trees });
    const seen = () => still().map(({ place }) => place[0]);
    contact.begin(EYE);
    expect(seen()).toEqual([-59, 59]);
    contact.begin({ ...EYE, x: 8 });
    expect(seen()).toEqual([-59, 59]);
    contact.begin({ ...EYE, x: 8.1 });
    expect(seen()).toEqual([59, 64]);
  });

  it("asks for the ground below what stands only once", () => {
    const heightAt = vi.fn((x: number) => x / 100);
    const trees = [{ x: 5, z: 0, height: 10 }];
    const { contact, still } = shade({ trees, heightAt });
    contact.begin(EYE);
    const [first] = still();
    // Below the eye, and at both ends of the place.
    expect(heightAt).toHaveBeenCalledTimes(3);
    contact.begin({ ...EYE, x: 9 });
    expect(heightAt).toHaveBeenCalledTimes(4);
    expect(still()).toEqual([first]);
  });

  it("holds the first ones when a place has too many", () => {
    const trees = Array.from({ length: 3000 }, (_, i) => ({ x: i / 100, z: 0, height: 10 }));
    const { contact, still } = shade({ trees });
    contact.begin(EYE);
    expect(still()).toHaveLength(1400);
  });

  it("is not drawn high above the ground, where nobody sees it", () => {
    const { contact } = shade();
    contact.begin({ ...EYE, y: 61 });
    expect(contact.mesh.visible).toBe(false);
    contact.begin({ ...EYE, y: 59 });
    expect(contact.mesh.visible).toBe(true);
  });

  describe("below what moves", () => {
    const flat = { heightAt: () => 3 };

    it("lies below the vehicle in its direction, for this picture only", () => {
      const { contact, slot, drawn } = shade(flat);
      contact.begin(EYE);
      contact.vehicle({ x: 1, y: 3, z: 2 }, Math.PI, CAR);
      contact.update();
      expect(slot(0)).toEqual({
        ...{ place: [1, 2, 3, 3], shape: [0, -1, 2, 0.75], look: [0.45, 0.75, 0] },
      });
      contact.update();
      expect(drawn()).toEqual([]);
    });

    it("lies below the player, the cats and the people of the street", () => {
      const heightAt = vi.fn(() => 3);
      const { contact, slot, drawn } = shade({ heightAt });
      contact.begin(EYE);
      contact.person({ x: 1, y: 3, z: 2 });
      contact.cat({ x: 4, y: 3, z: 5 });
      contact.update();
      heightAt.mockClear();
      contact.begin(EYE);
      contact.person({ x: 1, y: 3, z: 2 });
      contact.cat({ x: 4, y: 3, z: 5 });
      const alone = heightAt.mock.calls.length;
      contact.update();
      const asked = heightAt.mock.calls.length - alone;
      contact.begin(EYE);
      heightAt.mockClear();
      contact.person({ x: 1, y: 3, z: 2 });
      contact.cat({ x: 4, y: 3, z: 5 });
      contact.herds([
        herd("NPC people", [
          [6, 3, 7],
          [8, 3, 9],
        ]),
      ]);
      contact.update();
      // They stand on the ground already: nobody asks for it again.
      expect(heightAt).toHaveBeenCalledTimes(asked);
      expect([0, 1, 2, 3].map((at) => slot(at).place)).toEqual([
        [1, 2, 3, 3],
        [4, 5, 3, 3],
        [6, 7, 3, 3],
        [8, 9, 3, 3],
      ]);
      expect([0, 1, 2].map((at) => slot(at).look)).toEqual([
        [0.4, 0.6, 0],
        [0.24, 0.6, 0],
        [0.4, 0.6, 0],
      ]);
      expect(drawn()).toHaveLength(4);
    });

    it("lies along each dog, shorter for a small breed", () => {
      const { contact, slot, drawn } = shade(flat);
      const picture = createDogMesh(4);
      const dog = {
        look: 1,
        state: "home",
        phase: 0,
        holder: { x: 0, z: 0, heading: 0, phase: 0 },
      };
      const dogs = ([1, 2, 3] as const).map((breed) => ({
        ...{ ...dog, breed, x: breed, z: 5, heading: Math.PI / 2, shown: true, pace: 0, sit: 0 },
      }));
      picture.update(dogs as unknown as readonly DogView[], () => 3, EYE);
      expect(picture.mesh.count).toBe(3);
      contact.begin(EYE);
      contact.herds([picture.mesh]);
      contact.update();
      expect([0, 1, 2].map((at) => slot(at).place)).toEqual([
        [1, 5, 3, 3],
        [2, 5, 3, 3],
        [3, 5, 3, 3],
      ]);
      expect([0, 1, 2].map((at) => slot(at).shape)).toEqual([
        [1, 0, 0.25, 0.05],
        [1, 0, 0.12, 0.05],
        [1, 0, 0.07, 0.05],
      ]);
      expect([0, 1, 2].map((at) => slot(at).look)).toEqual([
        [0.25, 0.6, 0],
        [0.18, 0.6, 0],
        [0.1, 0.6, 0],
      ]);
      expect(drawn()).toHaveLength(3);
    });

    it("lies along a wild animal on the ground, and fades while it leaps", () => {
      const { contact, slot } = shade(flat);
      contact.begin(EYE);
      contact.herds([herd("Wild animals", [[5, 3.5, 6]], Math.PI, 0.4)]);
      contact.update();
      expect(slot(0)).toEqual({
        ...{ place: [5, 6, 3, 3], shape: [0, -1, 0.25, 0.07], look: [0.35, 0.3, 0] },
      });
      expect(createAnimalMesh(1).mesh.name).toBe("Wild animals");
    });

    it("lies below the officer of a speed check while they are there", () => {
      const { contact, drawn } = shade(flat);
      const check = createCheckModel();
      check.officer.position.set(4, 3, 9);
      const seen = () => {
        contact.begin(EYE);
        contact.herds([check.group]);
        contact.update();
        return drawn().map(({ look }) => look[1]);
      };
      expect(seen()).toEqual([]);
      check.group.visible = true;
      expect(seen()).toEqual([0.6]);
      expect(drawn()[0]?.place).toEqual([4, 9, 3, 3]);
      // The rehearsal deep below the ground shows nothing (REQ-073).
      check.officer.position.y = -50;
      expect(seen()).toEqual([]);
    });

    it("asks nothing of hidden herds and of everything else in the scene", () => {
      const { contact, drawn } = shade(flat);
      const hidden = herd("NPC people", [[1, 3, 1]]);
      hidden.visible = false;
      const group = new Group();
      group.name = "Dogs";
      const check = new Group();
      check.name = "speed check";
      contact.begin(EYE);
      contact.herds([hidden, group, check, herd("Broken pieces", [[1, 3, 1]])]);
      contact.update();
      expect(drawn()).toEqual([]);
    });

    describe("on a slope", () => {
      /** The large ramp. */
      const RAMP = { x: 0, z: 0, heading: 0, length: 7, height: 1.05 };
      /** Rises towards +z. */
      const slope = { heightAt: (_: number, z: number) => 0.2 * z };

      it("tilts with the ground below the vehicle", () => {
        const { contact, slot, drawn } = shade(slope);
        contact.begin(EYE);
        contact.vehicle({ x: 1, y: 2, z: 10 }, 0, CAR);
        contact.update();
        // Its ends are 2.45 m from the middle.
        expect(slot(0).place).toEqual([1, 10, 1.51, 2.49]);
        expect(slot(0).shape).toEqual([0, 1, 2, 0.75]);
        // A straight slope needs only one piece.
        expect(drawn()).toHaveLength(1);
      });

      it("tilts below the player and the cats, whatever their direction", () => {
        const { contact, slot } = shade(slope);
        contact.begin(EYE);
        contact.person({ x: 1, y: 2, z: 10 });
        contact.update();
        expect(slot(0)).toEqual({
          ...{ place: [1, 10, 1.9, 2.1], shape: [0, 1, 0.1, 0.1], look: [0.4, 0.6, 0] },
        });
      });

      /** A deck of 1 m that ends at z = 10. */
      const deck = { heightAt: (_: number, z: number) => (z > 10 ? 0 : 1) };

      it("ends below a vehicle at the edge of a ramp, and goes on below it on the ground", () => {
        const { contact, drawn, span } = shade(deck);
        const vehicle = (y: number, z: number) => {
          contact.begin(EYE);
          contact.vehicle({ x: 1, y, z }, 0, CAR);
          contact.update();
          return drawn().map(({ place }, at) => {
            const [from = NaN, to = NaN, dark, darkest] = span(at);
            // Its soft edge ends 2.45 m from the middle.
            const [rear, front] = [z + 2.45 * from, z + 2.45 * to];
            return { ground: place.slice(2), rear, front, dark: [dark, darkest] };
          });
        };
        const [near, far] = [vehicle(1, 8.5), vehicle(1.5, 8.5)];
        // It stands on the deck, and the ground behind the edge is 1 m below it: no shade there.
        expect(near.every(({ ground }) => ground[0] === 1 && ground[1] === 1)).toBe(true);
        expect(near[0]?.rear).toBeCloseTo(6.05, 2);
        expect(near.at(-1)?.front).toBeCloseTo(10, 1);
        expect(near.flatMap(({ dark }) => dark)).toEqual(near.flatMap(() => [1, 1]));
        // Half a metre above the deck it has half its shade.
        expect(far.flatMap(({ dark }) => dark)).toEqual(far.flatMap(() => [0.5, 0.5]));
        // Below the edge the other way round: nothing climbs onto the deck.
        const below = vehicle(0, 12.5);
        expect(below.map(({ ground }) => ground)).toEqual(below.map(() => [0, 0]));
        expect(below[0]?.rear).toBeCloseTo(10.05, 2);
        expect(below.at(-1)?.front).toBeCloseTo(14.95, 2);
      });

      it("lies on no ground that is a metre or more above the vehicle, as in the rehearsal", () => {
        const { contact, drawn } = shade({ heightAt: () => 1 });
        const shades = (y: number) => {
          contact.begin(EYE);
          contact.vehicle({ x: 1, y, z: 8 }, 0, CAR);
          contact.update();
          return drawn().length;
        };
        expect([shades(0.01), shades(0), shades(-500)]).toEqual([1, 0, 0]);
      });

      describe.each([bus, tank, redHatchback])("of a ramp, below the vehicle $id", (spec) => {
        const vehicle = createAnyVehicle(spec.id);
        /** The shade along the middle of the vehicle, every 5 cm of its way over the ramp. */
        function* over(length: number, height: number, heading: number) {
          const ramp = { x: 0, z: 0, heading: 0, length, height };
          const heightAt = withRamps(() => 0, [ramp]);
          const { contact, drawn, span } = shade({ heightAt });
          const far = spec.length / 2 + 1;
          for (let z = -far; z <= length + far; z += 0.05) {
            vehicle.place({ x: 0, z, heading, speed: 0, steerAngle: 0 }, heightAt, 0);
            const { position } = vehicle.root;
            contact.begin({ x: 8, y: 3, z });
            contact.vehicle(position, heading, spec);
            contact.update();
            const pieces = drawn().map(({ place, shape, look }, at) => {
              const [, middle = 0, low = 0, high = 0] = place;
              const [, ahead = 0, half = 0] = shape;
              const [from = 0, to = 0, dark = 0, darkest = 0] = span(at);
              const reach = ahead * (half + (look[0] ?? 0));
              return Array.from({ length: 11 }, (_, i) => {
                const share = i / 10;
                return {
                  z: middle + reach * (from + (to - from) * share),
                  y: low + (high - low) * share,
                  dark: dark + (darkest - dark) * share,
                };
              });
            });
            yield { z, pieces, heightAt };
          }
        }
        const ways = RAMP_SIZES.flatMap(({ length, height }) =>
          [0, Math.PI].map((heading) => ({ length, height, heading })),
        );

        it.each(ways)("lies on the ramp of $length m (heading $heading)", (way) => {
          let worst = 0;
          for (const { pieces, heightAt } of over(way.length, way.height, way.heading))
            for (const { z, y, dark } of pieces.flat()) {
              // At the edge itself both heights are right.
              const near = [z - 0.03, z, z + 0.03].map((at) => Math.abs(y - heightAt(0, at)));
              if (dark > 0) worst = Math.max(worst, Math.min(...near));
            }
          expect(worst).toBeLessThan(0.05);
        });

        it.each(ways)("has no gap on the ramp of $length m (heading $heading)", (way) => {
          const bare: string[] = [];
          for (const { z, pieces, heightAt } of over(way.length, way.height, way.heading))
            for (let at = z - spec.length / 2; at <= z + spec.length / 2; at += 0.25) {
              // Where the vehicle is so high above the ground, its shade may end.
              const { wheelBase, rearAxleOffset } = spec;
              const ahead = Math.cos(way.heading);
              const rear = heightAt(0, z - ahead * rearAxleOffset);
              const front = heightAt(0, z + ahead * (wheelBase - rearAxleOffset));
              const along = ahead * (at - z) + rearAxleOffset;
              const bottom = rear + ((front - rear) / wheelBase) * along;
              if (bottom - heightAt(0, at) > 0.8) continue;
              const covered = pieces.some((piece) => {
                const ends = [piece[0]?.z ?? NaN, piece.at(-1)?.z ?? NaN];
                return Math.min(...ends) - 0.03 <= at && Math.max(...ends) + 0.03 >= at;
              });
              if (!covered) bare.push(`${z.toFixed(2)}: ${at.toFixed(2)}`);
            }
          expect(bare).toEqual([]);
        });
      });

      it("keeps the slots of the people near a bus whose shade is in many pieces", () => {
        const { contact, drawn } = shade({ heightAt: withRamps(() => 0, [RAMP]) });
        contact.begin(EYE);
        contact.vehicle({ x: 0, y: 0.3, z: 4 }, 0, bus);
        const row = Array.from({ length: MOVERS - 1 }, (_, i) => [5, 0, i / 10]);
        contact.herds([herd("NPC people", row)]);
        contact.update();
        const people = drawn().filter(({ place }) => place[0] === 5);
        expect(people).toHaveLength(MOVERS - 1);
        expect(people.map(({ look }) => look[1])).toEqual(people.map(() => 0.6));
        expect(drawn().length).toBeGreaterThan(MOVERS + 5);
      });

      it("fades with the way of the vehicle through the air, also in front of the ramp", () => {
        const { contact, drawn, span } = shade({ heightAt: withRamps(() => 0, [RAMP]) });
        // Its rear wheels have just left the edge, and it flies on level.
        contact.begin(EYE);
        contact.vehicle({ x: 0, y: 0.95, z: 9 }, 0, bus);
        contact.update();
        const ends = drawn().map((_, at) => span(at));
        expect(ends.length).toBeGreaterThan(1);
        // On the deck behind it is dark, on the ground below it is nearly gone.
        expect(Math.max(...ends.map(([, , dark = 0]) => dark))).toBeGreaterThan(0.9);
        expect(ends.at(-1)?.[3]).toBeLessThan(0.1);
      });

      it("stays level below somebody who stands at the edge", () => {
        const { contact, slot } = shade(deck);
        contact.begin(EYE);
        contact.person({ x: 1, y: 1, z: 9.8 });
        contact.update();
        expect(slot(0).place).toEqual([1, 9.8, 1, 1]);
        expect(slot(0).shape).toEqual([1, 0, 0.1, 0.1]);
      });
    });

    it("fades while it is up to 1 m above the ground", () => {
      const { contact, drawn } = shade(flat);
      contact.begin(EYE);
      for (const y of [3.25, 2.9, 4, 2, 3.5]) contact.person({ x: 0, y, z: 0 });
      contact.update();
      // Who is higher, or 1 m below it, takes no slot.
      expect(drawn().map(({ look }) => look[1])).toEqual([0.45, 0.6, 0.3]);
    });

    it("gives everybody near their full shade in three times the largest crowd", () => {
      const { contact, drawn } = shade(flat);
      contact.begin(EYE);
      // With 600 people, at most 53 of them and 8 dogs were within 60 m and in view at a bus stop.
      const many = Array.from({ length: 3 * (53 + 8) }, (_, i) => [0, 3, 5 + i / 4]);
      contact.herds([herd("NPC people", many)]);
      contact.update();
      expect(drawn().map(({ look }) => look[1])).toEqual(many.map(() => 0.6));
    });

    it("gives the slots to the nearest, and the last ones fade", () => {
      const { contact, slot, still } = shade({ ...flat, trees: [{ x: 4, z: 5, height: 10 }] });
      contact.begin(EYE);
      const step = 50 / MOVERS;
      // The farthest first.
      const row = Array.from({ length: MOVERS + 20 }, (_, i) => [0, 3, (MOVERS + 20 - i) * step]);
      contact.herds([herd("NPC people", row)]);
      contact.update();
      expect([0, 1].map((at) => slot(at).place[1])).toEqual([0.26, 0.521]);
      expect(slot(0).look[1]).toBe(0.6);
      const strengths = Array.from({ length: MOVERS }, (_, at) => slot(at).look[1] as number);
      expect(strengths).toEqual(strengths.toSorted((a, b) => b - a));
      // The first one who has none is one step farther, at 50.26 m: the fade takes a fifth of that.
      expect(strengths.at(-1)).toBeCloseTo((0.6 * step) / (0.2 * (50 + step)), 3);
      expect(still().map(({ place }) => place[0])).toEqual([4]);
    });

    it("leaves the slots to those near the camera", () => {
      const { contact, slot, buffer } = shade(flat);
      contact.begin(EYE);
      buffer.clearUpdateRanges();
      contact.herds([
        herd(
          "NPC people",
          Array.from({ length: MOVERS }, () => [0, 3, 60.1]),
        ),
      ]);
      contact.person({ x: 0, y: 3, z: 60 });
      contact.update();
      expect(slot(0).place).toEqual([0, 60, 3, 3]);
      expect(buffer.updateRanges).toEqual([{ start: 0, count: 15 }]);
    });

    it("uses its records again, and forgets those of a larger crowd", () => {
      const { contact, drawn } = shade(flat);
      const row = (count: number, from: number) =>
        herd(
          "NPC people",
          Array.from({ length: count }, (_, i) => [0, 3, from + i / 10]),
        );
      contact.begin(EYE);
      contact.herds([row(MOVERS + 90, 1)]);
      contact.update();
      contact.begin(EYE);
      contact.herds([row(MOVERS + 1, 30)]);
      contact.update();
      // The first ones of the picture before stood nearer, but they are gone.
      expect(drawn()).toHaveLength(MOVERS);
      expect(drawn()[0]?.place[1]).toBe(30);
      contact.begin(EYE);
      contact.herds([row(2, 5)]);
      contact.update();
      expect(drawn().map(({ place, look }) => [place[1], look[1]])).toEqual([
        [5, 0.6],
        [5.1, 0.6],
      ]);
    });

    it("gives the graphics card numbers also for a matrix without a direction", () => {
      const { contact, drawn } = shade(flat);
      const hidden = herd("NPC people", [[1, 3, 1]]);
      hidden.setMatrixAt(0, new Matrix4().makeScale(0, 0, 0).setPosition(1, 3, 1));
      contact.begin(EYE);
      contact.herds([hidden]);
      contact.update();
      expect(drawn().map(({ shape }) => shape)).toEqual([[0, 0, 0.1, 0.1]]);
    });

    it("does nothing while the camera is too high to see it", () => {
      const { contact, drawn, buffer } = shade(flat);
      contact.begin({ ...EYE, y: 63 });
      contact.person({ x: 0, y: 3, z: 0 });
      contact.update();
      expect(drawn()).toEqual([]);
      expect(buffer.updateRanges).toEqual([]);
    });
  });
});

describe("REQ-079 the shadows of the sun beside the contact", () => {
  const FENCE: BarrierPiece = {
    ...{ kind: "fence", a: [2, 0], b: [8, 0], length: 6, height: 1, seed: 0.1, line: 0 },
    halfWidth: 0.025,
  };
  const shadowsIn = ({ contact }: ReturnType<typeof shade>) =>
    contact.casters.children.filter(({ visible }) => visible);

  it("casts those of the people and the cars that it is told of, in this picture only", () => {
    const made = shade();
    const people = herd("NPC people", [[1, 0, 1]]);
    people.customDepthMaterial = new MeshDepthMaterial();
    people.geometry.setAttribute(
      "instanceWalk",
      new InstancedBufferAttribute(new Float32Array(4 * people.instanceMatrix.count), 4),
    );
    const cars = herd("Cars 0", [[4, 0, 1]]);
    cars.geometry.setAttribute(
      "instanceVariant",
      new InstancedBufferAttribute(new Float32Array(2), 1),
    );
    const gone = new Group();
    gone.visible = false;
    made.contact.begin(EYE);
    made.contact.herds([people, cars, gone]);
    made.contact.update();
    expect(shadowsIn(made)).toHaveLength(2);
    // The cars have their own dark ground: only the person gets a patch.
    expect(made.drawn()).toHaveLength(1);
    made.contact.begin(EYE);
    expect(shadowsIn(made)).toHaveLength(0);
  });

  it("knows fences and hedges by the same numbers as the street", () => {
    const hedge: BarrierPiece = { ...FENCE, kind: "hedge", a: [2, 5], b: [8, 5] };
    const made = shade({ hedges: [hedge], barriers: [hedge, FENCE] });
    const casts = () => {
      made.contact.begin(EYE);
      const [mesh] = shadowsIn(made) as unknown as [{ geometry: { instanceCount: number } }];
      return mesh.geometry.instanceCount;
    };
    expect(casts()).toBe(2);
    // The fence has no dark contact, but it loses its shadow.
    made.contact.open(1, []);
    expect(casts()).toBe(1);
    expect(made.still()).toHaveLength(2);
    made.contact.open(0, []);
    expect(casts()).toBe(0);
    expect(made.still()).toHaveLength(0);
  });
});
