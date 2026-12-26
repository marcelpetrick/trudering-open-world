// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import type { BufferGeometry } from "three";
import { Brush, type Light, linear } from "../../../src/inside/brush";

type V = [number, number, number];
/** The triangles of a geometry: their corners, the normal of the first one and the colours. */
export function triangles(geometry: BufferGeometry) {
  const [position, normal, colour] = ["position", "normal", "color"].map((name) =>
    geometry.getAttribute(name),
  ) as [
    ReturnType<BufferGeometry["getAttribute"]>,
    ReturnType<BufferGeometry["getAttribute"]>,
    ReturnType<BufferGeometry["getAttribute"]>,
  ];
  const index = geometry.getIndex();
  if (!index) throw new Error("no index");
  const read = (from: typeof position, i: number): V => [from.getX(i), from.getY(i), from.getZ(i)];
  return Array.from({ length: index.count / 3 }, (_, t) => {
    const corners = [0, 1, 2].map((k) => index.getX(3 * t + k)) as V;
    const points = corners.map((i) => read(position, i)) as [V, V, V];
    const [a, b, c] = points;
    const [u, v] = [b.map((x, i) => x - (a[i] ?? 0)), c.map((x, i) => x - (a[i] ?? 0))] as [V, V];
    const flat: V = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    return {
      points,
      flat,
      normals: corners.map((i) => read(normal, i)),
      colours: corners.map((i) => read(colour, i)),
    };
  }).filter(({ flat }) => Math.hypot(...flat) > 1e-9);
}
const dot = (a: readonly number[], b: readonly number[]) =>
  a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0);
const only = (brush: Brush) => {
  const [first] = [...brush.build().values()];
  if (!first) throw new Error("nothing drawn");
  return triangles(first);
};
/** The volume inside closed faces that look outwards. */
const volume = (faces: ReturnType<typeof triangles>) =>
  faces.reduce((sum, { points: [a], flat }) => sum + dot(a, flat) / 6, 0);

describe("the brush for insides (REQ-065)", () => {
  it("draws a box that stands on its lower side, with faces that look outwards", () => {
    const faces = only(new Brush().box(1, 2, 3, 0.8, 0.6, 0.5, 0xffffff));
    expect(faces).toHaveLength(12);
    const xs = faces.flatMap(({ points }) => points.map(([x]) => x));
    const ys = faces.flatMap(({ points }) => points.map(([, y]) => y));
    const zs = faces.flatMap(({ points }) => points.map(([, , z]) => z));
    expect(Math.min(...xs)).toBeCloseTo(0.6);
    expect(Math.max(...xs)).toBeCloseTo(1.4);
    expect(Math.min(...ys)).toBeCloseTo(2);
    expect(Math.max(...ys)).toBeCloseTo(2.6);
    expect(Math.min(...zs)).toBeCloseTo(3);
    expect(Math.max(...zs)).toBeCloseTo(3.5);
    expect(volume(faces)).toBeCloseTo(0.8 * 0.6 * 0.5, 5);
  });

  it("closes the round edges of a box with a bevel", () => {
    const faces = only(new Brush().box(0, 0, 0, 1, 1, 1, 0xffffff, "cloth", 0.1));
    expect(volume(faces)).toBeGreaterThan(0.93);
    expect(volume(faces)).toBeLessThan(1);
    for (const { flat, normals } of faces)
      for (const normal of normals) expect(dot(flat, normal)).toBeGreaterThan(0);
  });

  it("draws tubes, cones and bars with closed ends", () => {
    const tube = only(new Brush().tube(0, 0, 0, 0.5, 0.5, 2, 0xffffff, "plain", 40));
    expect(volume(tube)).toBeCloseTo(Math.PI * 0.25 * 2, 1);
    const cone = only(new Brush().tube(0, 0, 0, 0.5, 0, 3, 0xffffff, "plain", 40));
    expect(volume(cone)).toBeCloseTo((Math.PI * 0.25 * 3) / 3, 1);
    const tip = only(new Brush().beam([0, 1, 0], [2, 1, 1], 0, 0xffffff, { end: 0.4, sides: 40 }));
    expect(volume(tip)).toBeCloseTo((Math.PI * 0.16 * Math.sqrt(5)) / 3, 1);
    for (const { flat, normals } of [...tube, ...cone, ...tip])
      expect(dot(flat, normals[1] ?? [])).toBeGreaterThan(0);
  });

  it("draws a bar without length as nothing, and never as broken numbers", () => {
    const [bar] = [...new Brush().beam([1, 2, 3], [1, 2, 3], 0.1, 0xffffff).build().values()];
    if (!bar) throw new Error("nothing drawn");
    expect(triangles(bar)).toEqual([]);
    const at = bar.getAttribute("position");
    expect(at.count).toBeGreaterThan(0);
    for (let i = 0; i < at.count; i++)
      expect([at.getX(i), at.getY(i), at.getZ(i)]).toEqual([1, 2, 3]);
  });

  it("turns and moves what it draws", () => {
    const brush = new Brush().at(10, 1, 20, Math.PI / 2).shift(0, 2);
    const spot = ({ points }: { points: V[] }) => points;
    const xs = (faces: ReturnType<typeof triangles>, axis: 0 | 2) =>
      faces.flatMap(spot).map((point) => point[axis]);
    // The front of a thing with this heading looks along +x.
    const faces = only(brush.box(0, 0, 0, 1, 1, 0.5, 0xffffff));
    expect([Math.min(...xs(faces, 0)), Math.max(...xs(faces, 0))]).toEqual([12, 12.5]);
    const back = only(new Brush().shift(0, 2, true).box(0, 0, 0, 1, 1, 0.5, 0xffffff));
    expect([Math.min(...xs(back, 2)), Math.max(...xs(back, 2))]).toEqual([1.5, 2]);
    expect(volume(back)).toBeCloseTo(0.5, 5);
  });

  it("works the light into the colours, at each corner of big things and once for small ones", () => {
    let asked = 0;
    const light: Light = (x, _y, _z, _nx, _ny, _nz, out) => {
      asked++;
      out[0] = out[1] = out[2] = x > 0 ? 1 : 0.5;
    };
    const big = only(new Brush().lit(light).box(0, 0, 0, 2, 2, 2, 0x808080));
    expect(asked).toBe(24);
    const [grey] = linear(0x808080);
    const tones = new Set(big.flatMap(({ colours }) => colours.map(([r]) => r.toFixed(3))));
    expect(tones).toEqual(new Set([grey.toFixed(3), (grey / 2).toFixed(3)]));
    asked = 0;
    new Brush().lit(light).box(0, 0, 0, 0.1, 0.1, 0.1, 0x808080);
    expect(asked).toBe(6);
  });

  it("puts each material into a geometry of its own, whatever its size", () => {
    const brush = new Brush();
    for (let i = 0; i < 300; i++) brush.box(i, 0, 0, 1, 1, 1, 0xff0000, i % 2 ? "wood" : "cloth");
    const built = brush.build();
    expect([...built.keys()]).toEqual(["cloth", "wood"]);
    for (const geometry of built.values()) {
      expect(geometry.getIndex()?.count).toBe(150 * 36);
      expect(geometry.getAttribute("position").count).toBe(150 * 24);
    }
  });

  it("lets the grain of wood run along the longer edge", () => {
    const uvs = (stuff: "wood" | "cloth") => {
      const brush = new Brush().face(
        [
          [0, 0, 0],
          [1, 0, 0],
          [1, 3, 0],
          [0, 3, 0],
        ],
        0xffffff,
        { stuff },
      );
      const uv = brush.build().get(stuff)?.getAttribute("uv");
      return Math.max(...[0, 1, 2, 3].map((i) => Math.abs(uv?.getX(i) ?? 0)));
    };
    expect([uvs("wood"), uvs("cloth")]).toEqual([3, 1]);
  });
});
