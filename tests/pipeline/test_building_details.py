# SPDX-License-Identifier: GPL-3.0-or-later
import json
import math
import struct
import unicodedata
from types import SimpleNamespace

import numpy as np
import pytest
from shapely.geometry import Polygon, box

from pipeline import E, N, details
from pipeline import glb as glb_module
from pipeline.appearance import seed
from pipeline.buildings import Building
from pipeline.details import miter, storey_count, wall_shading
from pipeline.glb import glb

PHOTO = SimpleNamespace(roof_color=lambda _: bytes((100, 120, 140, 255)))
NAME = "München 🏡"


def house(*, flat=False, base=530, north=0, dormer=False, identifier=NAME, split=None, eave=None):
    a, b, c, d = (0, 0, 0), (10, 0, 0), (10, 8, 0), (0, 8, 0)
    eave = eave or (3 if flat else 6)
    f, g, h, i = (0, 0, eave), (10, 0, eave), (10, 8, eave), (0, 8, eave)
    j, k = (5, 0, 9.75), (5, 8, 9.75)
    walls = [[a, b, g, f] if flat else [a, b, g, j, f], [b, c, h, g]]
    walls += [[c, d, i, h] if flat else [c, d, i, k, h], [d, a, f, i]]
    if dormer:
        walls.append([(2, 4, 6), (4, 4, 6), (4, 4, 8), (2, 4, 8)])
    roofs = [[f, g, h, i]] if flat else [[f, j, k, i], [j, g, h, k]]
    if split:
        # Two flat faces that meet inside the outline at x = 5; the east one at height `split`.
        m, n = (5, 0, eave), (5, 8, eave)
        m2, g2, h2, n2 = ((x, y, split) for x, y, _ in (m, g, h, n))
        roofs = [[f, m, n, i], [m2, g2, h2, n2]]

    def world(ring):
        return [(E + x, N + y + north, base + z) for x, y, z in ring]

    return Building(
        identifier,
        Polygon([(x, y) for x, y, _ in world([a, b, c, d])]),
        base,
        max(eave, split or 0) if flat else 9.75,
        [[world(ring)] for ring in walls],
        [[world(ring)] for ring in roofs],
    )


def unpack(encoded):
    length = struct.unpack_from("<I", encoded, 12)[0]
    doc = json.loads(encoded[20 : 20 + length])
    binary = encoded[28 + length :]
    names = [material["name"] for material in doc["materials"]]
    return {names[p["material"]]: p for p in doc["meshes"][0]["primitives"]}, doc, binary


def attribute(mesh, doc, binary, name, dtype):
    item = doc["accessors"][mesh["attributes"][name]]
    view = doc["bufferViews"][item["bufferView"]]
    data = np.frombuffer(binary, dtype=dtype, count=item["count"], offset=view["byteOffset"])
    return data.astype("float64") if data.dtype.kind == "f" else data


def corners(mesh, doc, binary):
    position = attribute(mesh, doc, binary, "POSITION", "<3f")
    item = doc["accessors"][mesh["indices"]]
    view = doc["bufferViews"][item["bufferView"]]
    index = np.frombuffer(binary, dtype="<u2", count=item["count"], offset=view["byteOffset"])
    return position[index.reshape(-1, 3)]


def roof_shell(mesh, doc, binary):
    colours = attribute(mesh, doc, binary, "COLOR_0", "4u1")
    return attribute(mesh, doc, binary, "POSITION", "<3f")[colours[:, 3] != 253]


def triangles(mesh, doc, binary):
    corner = corners(mesh, doc, binary)
    return np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0])


@pytest.mark.parametrize(
    ("eave", "height", "expected"),
    [(6, 9.75, 2), (9, 12, 3), (1.5, 4, 1), (3, 3.5, 1), (3, 3.49, 0)],
)
def test_storey_count(eave, height, expected):
    assert storey_count(eave, height) == expected


def test_seed_is_a_float32_exact_hash_of_the_normalised_identifier():
    assert seed(NAME) == seed(unicodedata.normalize("NFD", NAME)) == 14860195.0
    assert seed("other") != seed(NAME)
    assert np.float32(seed(NAME)) == seed(NAME)


def test_miter_corners():
    p = np.zeros(3)
    x, y = np.array([1.0, 0, 0]), np.array([0, 1.0, 0])
    assert miter(p, x, -y, 0.4, y, x, 0.4) == pytest.approx([0.4, -0.4, 0])
    assert miter(p, x, -y, 0.4, y, x, 0) == pytest.approx([0, -0.4, 0])
    assert miter(p, x, -y, 0, y, x, 0) == pytest.approx([0, 0, 0])
    # Collinear edges: the larger shift wins.
    assert miter(p, x, -y, 0.4, x, -y, 0) == pytest.approx([0, -0.4, 0])
    assert miter(p, x, -y, 0.1, x, -y, -0.2) == pytest.approx([0, 0.2, 0])
    # A needle corner falls back to the sum of both shifts.
    e1, e2 = np.array([1.0, 0.1, 0]), np.array([-1.0, 0.1, 0])
    e1, e2 = e1 / np.linalg.norm(e1), e2 / np.linalg.norm(e2)
    o1, o2 = np.array([e1[1], -e1[0], 0]), np.array([e2[1], -e2[0], 0])
    assert miter(p, e1, o1, 0.4, e2, o2, 0.4) == pytest.approx([0.08 / math.sqrt(1.01), 0, 0])


def test_gabled_roof_gets_overhang_fascia_and_soffit():
    encoded, fallbacks, shapes = glb([house()], 530, PHOTO)
    assert fallbacks == 0
    assert shapes == {14860195: (600, 2)}
    meshes, doc, binary = unpack(encoded)
    assert list(meshes) == ["Walls", "Roofs", "Plinths"]
    roofs = meshes["Roofs"]
    assert set(roofs["attributes"]) == {"POSITION", "COLOR_0", "_BUILDING"}
    roof = roof_shell(roofs, doc, binary)
    # 4 roof triangles + 6 open edges (2 eaves, 4 verges) x (strip, fascia, soffit).
    assert doc["accessors"][roofs["indices"]]["count"] == 198
    # Corners are shared: 8 roof corners, then per roof 4 strip, 4 fascia and 4 soffit corners.
    assert len(roof) == 8 + 2 * 12
    assert set(np.round(roof[np.isclose(roof[:, 0], -0.32), 1], 2)) == {5.64, 5.76}
    assert roof[:, 0].min() == pytest.approx(-0.32)
    assert roof[:, 0].max() == pytest.approx(10.32)
    assert set(np.round(-roof[:, 2], 2)) == {-0.4, 0, 8, 8.4}
    assert [5, 9.75, 0] in roof.tolist()
    assert [5, 9.75, 0.4] in np.round(roof, 4).tolist()
    colors = {tuple(c) for c in attribute(roofs, doc, binary, "COLOR_0", "4u1")}
    assert colors == {
        (100, 120, 140, 255),
        details.RIDGE,
        details.ZINC,
        details.LEAD,
        details.MASONRY,
        details.GLASS,
    }
    normals = triangles(roofs, doc, binary)[:40]
    up = normals[:, 1] / np.linalg.norm(normals, axis=1)
    assert (np.sum(up < -1e-6), np.sum(np.abs(up) <= 1e-6), np.sum(up > 1e-6)) == (12, 12, 16)


def test_adjoining_houses_skip_party_wall_trim():
    pair = [house(identifier="south"), house(north=8, identifier="north")]
    meshes, doc, binary = unpack(glb(pair, 530, PHOTO)[0])
    roof = roof_shell(meshes["Roofs"], doc, binary)
    assert set(np.round(-roof[:, 2], 2)) == {-0.4, 0, 8, 16, 16.4}
    # Six outer footprint edges get a plinth; the shared edge gets none.
    assert doc["accessors"][meshes["Plinths"]["indices"]]["count"] == 6 * 4 * 3
    plinth = attribute(meshes["Plinths"], doc, binary, "POSITION", "<3f")
    assert set(np.round(-plinth[:, 2], 2)) == {-0.05, 0, 8, 16, 16.05}


def test_flat_roof_gets_parapet_instead_of_overhang():
    encoded, _, shapes = glb([house(flat=True)], 530, PHOTO)
    assert shapes == {14860195: (300, 0)}
    meshes, doc, binary = unpack(encoded)
    roofs = meshes["Roofs"]
    assert doc["accessors"][roofs["indices"]]["count"] == 6
    # The parapet replaces the top 0.3 m of wall: the roof drops, the cap stays at 3 m (REQ-003).
    roof = attribute(roofs, doc, binary, "POSITION", "<3f")
    assert set(np.round(roof[:, 1], 4)) == {2.7}
    walls = meshes["Walls"]
    position = np.round(attribute(walls, doc, binary, "POSITION", "<3f"), 4)
    assert position[:, 1].max() == pytest.approx(3)
    for x, z in [(0.2, -0.2), (9.8, -0.2), (9.8, -7.8), (0.2, -7.8)]:
        assert [x, 3, z] in position.tolist()
        assert [x, 2.7, z] in position.tolist()
    uv = attribute(walls, doc, binary, "TEXCOORD_0", "<2f")
    inner = np.isin(position[:, 0], [0.2, 9.8])
    # u runs once round the roof outline: 0 to 36 m.
    assert set(np.round(uv[inner, 0], 4)) == {0, 10, 18, 28, 36}
    assert set(np.round(uv[inner, 1], 4)) == {2.7, 3}
    ao = attribute(walls, doc, binary, "COLOR_0", "4u1")[:, 0]
    # No overhang: no darker band under the roof edge.
    assert set(ao[np.isclose(position[:, 1], 3)]) == {255}


def test_adjoining_flat_roofs_close_the_party_edge_without_a_cap():
    pair = [house(flat=True, identifier="south"), house(flat=True, north=8, identifier="north")]
    meshes, doc, binary = unpack(glb(pair, 530, PHOTO)[0])
    walls = np.round(attribute(meshes["Walls"], doc, binary, "POSITION", "<3f"), 4).tolist()
    # The shared edge at z = -8 gets only the inner face from the lowered roof up to 3 m.
    for corner in [(0.2, 2.7, -8), (0.2, 3, -8), (9.8, 2.7, -8), (9.8, 3, -8)]:
        assert list(corner) in walls
    assert [0.2, 3, -7.8] not in walls
    assert [0.2, 3, -8.2] not in walls
    # Per house: a cap on each of the 3 open edges and an inner face on all 4, 2 triangles each.
    parapet = np.all(corners(meshes["Walls"], doc, binary)[:, :, 1] > 2.69, axis=1)
    assert parapet.sum() == 2 * (3 + 4) * 2


@pytest.mark.parametrize(("east", "inside"), [(3, 0), (4, 2 * 2)])
def test_inner_faces_close_every_edge_not_shared_by_two_lowered_faces(east, inside):
    meshes, doc, binary = unpack(glb([house(flat=True, split=east)], 530, PHOTO)[0])
    roof = roof_shell(meshes["Roofs"], doc, binary)
    assert set(np.round(roof[:, 1], 4)) == {2.7, east - 0.3}
    parapet = corners(meshes["Walls"], doc, binary)
    parapet = parapet[np.all(parapet[:, :, 1] > 2.69, axis=1)]
    # 6 outline edges with a cap and an inner face of 2 triangles each. At x = 5, two faces at
    # one height stay flat; a step gets an inner face on each side.
    at_step = np.isclose(parapet[:, :, 0], 5).all(axis=1)
    assert (len(parapet), at_step.sum()) == (6 * 2 * 2 + inside, inside)


@pytest.mark.parametrize(("eave", "roof", "top"), [(0.5, 0.5, 0.5), (0.51, 0.01, 0.51)])
def test_parapet_needs_more_wall_than_its_height(monkeypatch, eave, roof, top):
    # 0.5 m is exact in binary, so the boundary case compares equal values.
    monkeypatch.setattr(details, "PARAPET_HEIGHT", 0.5)
    meshes, doc, binary = unpack(glb([house(flat=True, eave=eave)], 530, PHOTO)[0])
    position = attribute(meshes["Roofs"], doc, binary, "POSITION", "<3f")
    assert set(np.round(position[:, 1], 4)) == {roof}
    walls = attribute(meshes["Walls"], doc, binary, "POSITION", "<3f")
    assert walls[:, 1].max() == pytest.approx(top)


def test_indices_introduce_vertices_in_order():
    # The compressed index codec stores a vertex cheaply when it is the next unused index.
    pair = [house(flat=True, identifier="south"), house(flat=True, north=8, identifier="north")]
    models = [*pair, house(north=30, dormer=True, identifier="gabled")]
    meshes, doc, binary = unpack(glb(models, 530, PHOTO)[0])
    for mesh in meshes.values():
        item = doc["accessors"][mesh["indices"]]
        view = doc["bufferViews"][item["bufferView"]]
        index = np.frombuffer(binary, dtype="<u2", count=item["count"], offset=view["byteOffset"])
        _, first = np.unique(index, return_index=True)
        assert index[np.sort(first)].tolist() == list(range(len(first)))


def test_walls_carry_facade_coordinates_ids_and_ambient_occlusion():
    meshes, doc, binary = unpack(glb([house(base=531, dormer=True)], 530, PHOTO)[0])
    walls = meshes["Walls"]
    shading = {"POSITION", "TEXCOORD_0", "_BUILDING", "COLOR_0", "_WALL"}
    assert set(walls["attributes"]) == shading
    position = attribute(walls, doc, binary, "POSITION", "<3f")
    uv = attribute(walls, doc, binary, "TEXCOORD_0", "<2f")
    # v is metres above the building's ground, which is 1 m above the world origin.
    assert uv[:, 1] == pytest.approx(position[:, 1] - 1, abs=1e-5)
    # East wall: u runs north from its south corner, so u equals the local northing.
    east = np.isclose(position[:, 0], 10) & np.isclose(uv[:, 0], -position[:, 2])
    assert set(np.round(uv[east, 0], 4)) == {0, 8}
    rgba = attribute(walls, doc, binary, "COLOR_0", "4u1")
    assert np.all(rgba[:, 0] == rgba[:, 1])
    assert np.all(rgba[:, 3] == 255)
    pairs = {(round(float(v), 2), int(a)) for v, a in zip(uv[east, 1], rgba[east, 0], strict=True)}
    assert pairs == {(0, 255), (5.4, 255), (6, 191)}
    # The gable has no level top, so it gets no eave band.
    gable = np.isclose(position[:, 0], 10) & np.isclose(uv[:, 0], 10)
    pairs = {
        (round(float(v), 2), int(a)) for v, a in zip(uv[gable, 1], rgba[gable, 0], strict=True)
    }
    assert pairs == {(0, 255), (6, 255)}
    apex = np.all(np.isclose(position, [5, 10.75, 0]), axis=1)
    assert set(rgba[apex, 0]) == {255}
    assert set(attribute(walls, doc, binary, "_BUILDING", "<f4")) == {14860195.0}
    plinths = meshes["Plinths"]
    assert set(plinths["attributes"]) == {"POSITION", "COLOR_0"}
    # Four footprint edges, mitred at the corners; the dormer front is not on the footprint.
    assert doc["accessors"][plinths["indices"]]["count"] == 4 * 4 * 3
    plinth = attribute(plinths, doc, binary, "POSITION", "<3f")
    assert len(plinth) == 4 * 3
    assert plinth.min(axis=0) == pytest.approx([-0.05, 0.7, -8.05])
    assert plinth.max(axis=0) == pytest.approx([10.05, 1.4, 0.05])
    assert set(attribute(plinths, doc, binary, "COLOR_0", "4u1")[:, 0]) == {99, 112}


def test_no_open_edges_means_no_trim_and_no_plinths(monkeypatch):
    monkeypatch.setattr(details, "PROBE", -0.2)
    meshes, doc, binary = unpack(glb([house(), house(flat=True, north=20)], 530, PHOTO)[0])
    assert list(meshes) == ["Walls", "Roofs"]
    # The roof shell has 4 gabled triangles and 2 flat ones, with no soffit, fascia or gutter.
    roofs = meshes["Roofs"]
    assert len(roof_shell(roofs, doc, binary)) == 12
    assert details.ZINC not in set(map(tuple, attribute(roofs, doc, binary, "COLOR_0", "4u1")))
    # Without a parapet the flat roof keeps its height.
    roof = roof_shell(meshes["Roofs"], doc, binary)
    assert set(np.round(roof[roof[:, 2] < -20, 1], 4)) == {3}


def test_large_meshes_split_into_16_bit_primitives(monkeypatch):
    monkeypatch.setattr(glb_module, "CHUNK", 42)
    encoded, _, _ = glb([house(), house(north=20, identifier="b")], 530, PHOTO)
    _, doc, _ = unpack(encoded)
    materials = [p["material"] for p in doc["meshes"][0]["primitives"]]
    assert materials == [0, 0, 1, 1, 1, 1, 2]
    for p in doc["meshes"][0]["primitives"]:
        assert doc["accessors"][p["indices"]]["componentType"] == 5123
        assert doc["accessors"][p["attributes"]["POSITION"]]["count"] <= 42


def test_extruded_courtyard_gets_parapets_and_plinths_on_both_rings():
    footprint = box(E, N, E + 8, N + 8).difference(box(E + 2, N + 2, E + 6, N + 6))
    model = Building("courtyard", footprint, 530, 5, [], [])
    encoded, fallbacks, shapes = glb([model], 530, PHOTO)
    assert (fallbacks, shapes) == (1, {seed("courtyard"): (500, 2)})
    meshes, doc, binary = unpack(encoded)
    walls = np.round(attribute(meshes["Walls"], doc, binary, "POSITION", "<3f"), 4).tolist()
    assert max(y for _, y, _ in walls) == pytest.approx(5)
    for corner in [(0.2, 5, -0.2), (0.2, 4.7, -0.2), (1.8, 5, -1.8), (1.8, 4.7, -1.8)]:
        assert list(corner) in walls
    assert doc["accessors"][meshes["Plinths"]["indices"]]["count"] == 8 * 4 * 3
    plinth = attribute(meshes["Plinths"], doc, binary, "POSITION", "<3f")
    assert np.any(np.isclose(plinth[:, 0], 2.05))


def test_wall_bands_skip_degenerate_pieces_at_a_cut_vertex(monkeypatch):
    monkeypatch.setattr(details, "GROUND_CUTS", (1.5,))
    # The middle corner sits exactly on the 1.5 m cut.
    ring = [(0, 0, 0), (4, 0, 1.5), (0, 0, 3)]
    vertices = np.asarray(ring, dtype="float64")
    points, faces, uv, ao = wall_shading(vertices, [(0, 1, 2)], [ring], 0, True)
    assert all(len(set(face)) == 3 for face in faces)
    assert area(points, faces) == pytest.approx(6)
    assert sorted(set(np.round(uv[:, 1], 4))) == [0, 1.5, 3]
    assert ao.tolist() == [1, 1, 1, 1]


def test_concave_wall_is_cut_per_triangle():
    # A stepped top: not convex and not level, so no eave band. The first corner cannot see
    # the corner (3, 5), so a fan from it would fold over the notch.
    ring = [(6, 0, 0), (6, 0, 3), (3, 0, 3), (3, 0, 5), (0, 0, 5), (0, 0, 0)]
    vertices = np.asarray(ring, dtype="float64")
    faces = [(5, 0, 1), (5, 1, 2), (5, 2, 4), (2, 3, 4)]
    points, cut, uv, ao = wall_shading(vertices, faces, [ring], 0, True)
    assert area(points, cut) == pytest.approx(24)
    assert sorted(set(np.round(uv[:, 1], 4))) == [0, 3, 5]
    assert sorted(set(np.round(uv[:, 0], 4))) == [0, 3, 6]
    assert ao.tolist() == [1] * 6


def test_low_eave_wall_keeps_only_the_eave_cut():
    # Eave at 2 m: the band starts at 1.4 m.
    ring = [(0, 0, 0), (4, 0, 0), (4, 0, 2), (0, 0, 2)]
    vertices = np.asarray(ring, dtype="float64")
    points, faces, uv, _ = wall_shading(vertices, [(0, 1, 2), (0, 2, 3)], [ring], 0, True)
    assert area(points, faces) == pytest.approx(8)
    assert sorted(set(np.round(uv[:, 1], 4))) == [0, 1.4, 2]


def area(points, faces):
    corners = points[np.asarray(faces)]
    cross = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    return np.linalg.norm(cross, axis=1).sum() / 2
