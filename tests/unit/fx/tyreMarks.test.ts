// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066, REQ-081: the marks of sliding tyres and the tracks on grass: joined strips in one mesh, a
// bounded count, soft ends, and uploads of new pieces only.
import { EqualStencilFunc, Group, IncrementStencilOp, type Mesh, type ShaderMaterial } from "three";
import { expect, test, vi } from "vitest";
import {
  createTyreMarks,
  MARK_SECONDS,
  MAX_TYRE_MARKS,
  TRACK_SECONDS,
  type Mark,
} from "../../../src/fx/tyreMarks";
import { tyreSmoke } from "../../../src/fx/tyreSmoke";
import { createRandom } from "../../../src/fx/random";

const STEP = 1 / 60;

function setup(groundAt = (x: number) => x / 100) {
  const parent = new Group();
  const marks = createTyreMarks(parent, groundAt);
  const mesh = parent.children[0] as Mesh;
  /** The place in the buffer of the n-th piece that was laid: the newest ones are drawn first. */
  const slot = (piece: number) => MAX_TYRE_MARKS - 1 - (piece % MAX_TYRE_MARKS);
  const read = (name: string, piece: number, corner: number) => {
    const attribute = mesh.geometry.getAttribute(name);
    return Array.from({ length: attribute.itemSize }, (_, axis) =>
      attribute.getComponent(slot(piece) * 4 + corner, axis),
    );
  };
  /** How strong a piece is at its start and its end. */
  const strength = (piece: number) => [0, 2].map((corner) => read("mark", piece, corner)[3]);
  const lay = (x: number, z: number, more: Partial<Mark> = {}, dt = STEP) => {
    marks.roll({ wheel: 2, x, z, look: "rubber", strength: 1, torn: 0, ...more });
    marks.step(dt);
  };
  return { parent, marks, mesh, slot, read, strength, lay };
}

test("a wheel draws a strip whose pieces share their edges, a little above the ground", () => {
  const { marks, mesh, read, slot, lay } = setup();
  expect(mesh.visible).toBe(false);
  lay(0, 0);
  // Shorter than one piece: nothing yet.
  lay(0, 0.1);
  expect([marks.slides, marks.tracks]).toEqual([0, 0]);
  lay(0, 0.4);
  lay(0.3, 0.8);
  expect([marks.slides, marks.tracks]).toEqual([2, 0]);
  expect(mesh.visible).toBe(true);
  // The newest piece comes first, and only the pieces on the ground are drawn.
  expect(mesh.geometry.drawRange).toEqual({ start: 6 * slot(1), count: 12 });
  // The end of the first piece is the start of the second one.
  expect(read("position", 1, 0)).toEqual(read("position", 0, 2));
  expect(read("position", 1, 1)).toEqual(read("position", 0, 3));
  const [x = 0, y = 0] = read("position", 1, 3);
  expect(y).toBeCloseTo(x / 100 + 0.014, 5);
  // 0.2 m wide, and the pattern goes on along the strip.
  expect(read("mark", 0, 0)[0]).toBeCloseTo(-0.1, 6);
  expect(read("mark", 0, 1)[0]).toBeCloseTo(0.1, 6);
  expect(read("mark", 1, 0)[1]).toBeCloseTo(0.4, 6);
  expect(read("mark", 1, 2)[1]).toBeCloseTo(0.9, 6);
});

test("the looks have their own width and number, and a slide on grass tears the earth", () => {
  const { marks, read, lay } = setup();
  const looks = [
    ["rubber", 0.2],
    ["tyre", 0.19],
    ["coarse", 0.32],
    ["links", 0.635],
  ] as const;
  looks.forEach(([look, width], kind) => {
    const torn = look === "tyre" ? 0.5 : 0;
    lay(10 * kind, 0, { look, torn });
    lay(10 * kind, 0.6, { look, torn });
    expect(read("mark", kind, 1)[0], look).toBeCloseTo(width / 2, 6);
    expect(read("look", kind, 1), look).toEqual([kind, torn]);
  });
  // The rubber and the torn earth are slides; the pressed grass and the torn earth lie on grass.
  expect([marks.slides, marks.tracks]).toEqual([2, 3]);
});

test("a strip begins and ends softly, and a new look or a jump begins a new one", () => {
  const { marks, strength, lay } = setup();
  for (const z of [0, 0.5, 1, 1.5]) lay(0, z, { strength: 0.8 });
  // Between two steps the end is still open: the wheel stands on it.
  expect(strength(0)[0]).toBe(0);
  for (const value of [strength(0)[1], ...strength(1), ...strength(2)])
    expect(value).toBeCloseTo(0.8, 6);
  marks.step(STEP);
  expect(strength(2)[0]).toBeCloseTo(0.8, 6);
  expect(strength(2)[1]).toBe(0);
  // No bridge over the gap.
  lay(0, 2);
  expect(marks.slides).toBe(3);
  lay(0, 2.5);
  expect(marks.slides).toBe(4);
  // Another vehicle, a teleport and a wheel that has not moved.
  lay(0, 3, { look: "tyre" });
  lay(0, 40, { look: "tyre" });
  lay(0, 40, { look: "tyre" });
  expect(marks.tracks).toBe(0);
  expect(strength(3)).toEqual([0, 0]);
});

test("pressed grass turns into torn earth over the length of a piece", () => {
  const { read, strength, lay } = setup();
  lay(0, 0, { look: "tyre", strength: 0.5 });
  lay(0, 0.5, { look: "tyre", strength: 0.5 });
  lay(0, 1, { look: "tyre", strength: 1, torn: 1 });
  expect([0, 1, 2, 3].map((corner) => read("look", 1, corner)[1])).toEqual([0, 0, 1, 1]);
  expect(strength(1)).toEqual([0.5, 1]);
});

test("a step of the ground cuts the strip: nothing hangs over a kerb", () => {
  const { marks, lay } = setup((x) => (x > 1 ? 0.12 : 0));
  for (const x of [0, 0.5, 0.9, 1.4, 1.9, 2.4]) lay(x, 0);
  // 0 to 0.5, 0.5 to 0.9, and 1.4 to 2.4 in two pieces; 0.9 to 1.4 climbs the kerb.
  expect(marks.slides).toBe(4);
});

test("a kerb between the two sides of a tyre cuts the strip too", () => {
  const { marks, lay } = setup((x) => (x > 0 ? 0.12 : 0));
  for (const z of [0, 0.5, 1]) lay(0, z);
  expect(marks.slides).toBe(0);
});

test("the marks age in the shader and leave the store after their time", () => {
  const { marks, mesh, read, lay } = setup();
  const { uniforms } = mesh.material as ShaderMaterial;
  lay(0, 0);
  lay(0, 0.5);
  lay(9, 0, { wheel: 3, look: "tyre" });
  lay(9, 0.5, { wheel: 3, look: "tyre" });
  expect(read("mark", 0, 0)[2]).toBeCloseTo(STEP, 6);
  marks.step(MARK_SECONDS - 1);
  expect([marks.slides, marks.tracks]).toEqual([1, 1]);
  marks.step(1);
  expect(uniforms.time?.value).toBeCloseTo(MARK_SECONDS + 4 * STEP, 6);
  expect([marks.slides, marks.tracks]).toEqual([0, 1]);
  marks.step(TRACK_SECONDS - MARK_SECONDS - 1);
  expect(mesh.visible).toBe(true);
  marks.step(1);
  expect([marks.slides, marks.tracks]).toEqual([0, 0]);
  expect(mesh.visible).toBe(false);
  expect([MARK_SECONDS, TRACK_SECONDS]).toEqual([24, 60]);
});

test("the oldest pieces make room; ten minutes in a circle keep one mesh of the same size", () => {
  const { parent, marks, mesh, lay } = setup();
  const { geometry } = mesh;
  const arrays = Object.values(geometry.attributes).map(({ array }) => array);
  // 25 m/s, 20 m round the middle.
  for (let step = 0; step < 600 * 60; step++) {
    const angle = (step * STEP * 25) / 20;
    lay(20 * Math.sin(angle), 20 * Math.cos(angle), { look: "tyre" });
    if (step === 200 * 60) expect(marks.tracks).toBeGreaterThan(1700);
  }
  expect(marks.tracks).toBeGreaterThan(1700);
  expect(marks.tracks).toBeLessThan(MAX_TYRE_MARKS);
  expect(parent.children).toEqual([mesh]);
  expect(Object.values(geometry.attributes).map(({ array }) => array)).toEqual(arrays);
  // Faster than the store lasts.
  for (let i = 0; i < MAX_TYRE_MARKS + 5; i++) lay(0, 100 + i * 0.5, { look: "tyre" }, 0);
  expect(marks.tracks).toBe(MAX_TYRE_MARKS);
  const { start, count } = geometry.drawRange;
  expect(count).toBe(6 * MAX_TYRE_MARKS);
  // The index has all pieces twice, so the newest one can come first from any place.
  expect(start + count).toBeLessThanOrEqual(geometry.getIndex()?.count ?? 0);
  expect(MAX_TYRE_MARKS * 4).toBeLessThanOrEqual(65_536);
}, 20_000);

test("a strip that ends after its last piece was overwritten changes nothing", () => {
  const { marks, strength, lay } = setup();
  marks.roll({ wheel: 9, x: 50, z: 0, look: "tyre", strength: 1, torn: 0 });
  lay(0, 0);
  marks.roll({ wheel: 9, x: 50, z: 0.5, look: "tyre", strength: 1, torn: 0 });
  lay(0, 0.1);
  // Wheel 9 stands still while the other one fills the store.
  for (let i = 1; i <= MAX_TYRE_MARKS; i++) {
    marks.roll({ wheel: 9, x: 50, z: 0.5, look: "tyre", strength: 1, torn: 0 });
    lay(0, i * 0.5, {}, 0);
  }
  lay(0, 0.5 * MAX_TYRE_MARKS, {}, 0);
  expect(strength(MAX_TYRE_MARKS)[1]).toBe(1);
});

test("only new pieces go to the graphics card, and driving on makes no new objects there", () => {
  const { mesh, slot, lay } = setup();
  const { attributes } = mesh.geometry;
  lay(0, 0);
  lay(0, 0.5);
  lay(0, 1);
  const uploads = () =>
    Object.fromEntries(
      Object.entries(attributes).map(([name, attribute]) => {
        const { updateRanges } = attribute as unknown as {
          updateRanges: { start: number; count: number }[];
        };
        const seen = updateRanges.map(({ start, count }) => [start, count]);
        updateRanges.length = 0;
        return [name, seen];
      }),
    );
  uploads();
  lay(0, 1.1);
  expect(uploads()).toEqual({ position: [], mark: [], look: [] });
  lay(0, 1.5);
  const at = 4 * slot(2);
  expect(uploads()).toEqual({
    position: [[3 * at, 12]],
    mark: [[4 * at, 16]],
    look: [[2 * at, 8]],
  });
});

test("each point of the ground is darkened once, so a crossing is not darker", () => {
  const { mesh } = setup();
  const material = mesh.material as ShaderMaterial;
  expect(material.stencilWrite).toBe(true);
  expect(material.stencilFunc).toBe(EqualStencilFunc);
  expect(material.stencilRef).toBe(0);
  expect(material.stencilZPass).toBe(IncrementStencilOp);
  expect(material.depthWrite).toBe(false);
  expect(material.transparent).toBe(true);
  // Before the smoke and the glass.
  expect(mesh.renderOrder).toBeLessThan(0);
});

test("the ground is asked only for new pieces", () => {
  const groundAt = vi.fn(() => 0);
  const { lay } = setup(groundAt);
  lay(0, 0);
  lay(0, 0.1);
  expect(groundAt).not.toHaveBeenCalled();
  lay(0, 0.5);
  expect(groundAt).toHaveBeenCalledTimes(5);
  lay(0, 1);
  expect(groundAt).toHaveBeenCalledTimes(8);
});

test("smoke is white on the street and brown and low on soft ground", () => {
  const random = createRandom(1);
  const at = { x: 1, y: 2, z: 3 };
  const rubber = tyreSmoke(at, [4, 0], false, random);
  const earth = tyreSmoke(at, [4, 0], true, random);
  expect(rubber.r).toBeCloseTo(rubber.b, 9);
  expect(rubber.r).toBeGreaterThan(0.6);
  expect(earth.r).toBeGreaterThan(earth.b + 0.05);
  expect(earth.size1).toBeLessThan(rubber.size1);
  for (const { x, y, z, vx, alpha1, glow, life, floor } of [rubber, earth]) {
    // The puff stands on the ground, which would cut it off with a hard edge.
    expect(floor).toBe(2);
    expect(Math.hypot(x - 1, z - 3)).toBeLessThan(0.3);
    expect(y).toBeGreaterThanOrEqual(2);
    expect(vx).toBeGreaterThan(0);
    expect(alpha1).toBe(0);
    expect(glow).toBe(false);
    expect(life).toBeLessThan(2.5);
  }
});
