# SPDX-License-Identifier: GPL-3.0-or-later
"""Roof overhangs beside a higher, an equal and a lower neighbour (REQ-034, REQ-079)."""

import math

import numpy as np
import pytest
from shapely.affinity import translate
from shapely.geometry import Polygon, box
from test_building_details import PHOTO, attribute, corners, house, unpack

from pipeline import E, N, details
from pipeline.appearance import building_keys
from pipeline.buildings import Building, mesh_surfaces
from pipeline.details import RoofPlan
from pipeline.glb import glb

# The house of these tests: 10 m x 8 m, eaves of 6 m in the west and east, a ridge of 9.75 m at
# x = 5, and gables in the south (y = 0) and in the north (y = 8).
HOUSE = "Haus Grün 🏡"


def block(west, south, east, north, height, identifier="block", roofs=()):
    """A neighbour with a flat roof, or with the given roof rings (x, y, height)."""
    rings = [[[(E + x, N + y, 530 + z) for x, y, z in ring]] for ring in roofs]
    walls = [[[(E, N, 530), (E + 1, N, 530), (E + 1, N, 530 + height)]]] if rings else []
    footprint = box(E + west, N + south, E + east, N + north)
    return Building(identifier, footprint, 530, height, walls, rings)


def roof_faces(models, identifier=HOUSE, *, trim=False):
    """Corners (x, y, height) of the roof triangles of one building, or only of its trim."""
    meshes, doc, binary = unpack(glb(models, 530, PHOTO)[0])
    roofs = meshes["Roofs"]
    faces = corners(roofs, doc, binary)[:, :, [0, 2, 1]] * [1, -1, 1]
    index = corners_of(roofs, doc, binary)
    owner = attribute(roofs, doc, binary, "_BUILDING", "<f4")[index[:, 0]]
    alpha = attribute(roofs, doc, binary, "COLOR_0", "4u1")[index[:, 0], 3]
    chosen = (owner == building_keys(models)[identifier]) & ((alpha == 253) == trim)
    return np.round(faces[chosen], 3) + 0.0


def corners_of(mesh, doc, binary):
    item = doc["accessors"][mesh["indices"]]
    view = doc["bufferViews"][item["bufferView"]]
    index = np.frombuffer(binary, dtype="<u2", count=item["count"], offset=view["byteOffset"])
    return index.reshape(-1, 3)


def reach(faces, axis, limit):
    """The span along the edge (from, to) of the faces beyond `limit` on one axis, or None."""
    beyond = faces[np.any(faces[:, :, axis] > limit + 0.01, axis=1)]
    along = beyond[:, :, 1 - axis]
    return (along.min(), along.max()) if len(beyond) else None


def north(models, identifier=HOUSE):
    return reach(roof_faces(models, identifier), 1, 8)


def planned(models):
    """The overhangs of each house: where they start and end (x, y), and which ends are capped."""
    plan = RoofPlan(models, [mesh_surfaces(model)[0] for model in models])
    return [
        [
            (*(tuple(np.round(p[:2] - (E, N), 3).tolist()) for p in strip.inner), strip.capped)
            for rings in faces.values()
            for ring in rings
            for strip in ring
        ]
        for faces in plan.strips
    ]


def test_a_gable_over_a_lower_garage_gets_its_overhang():
    home = house(identifier=HOUSE)
    faces = roof_faces([home, block(0, 8, 10, 14, 3)])
    assert reach(faces, 1, 8) == (-0.32, 10.32)
    assert faces[:, :, 1].max() == 8.4
    # The roof is the one of a house that stands alone.
    assert faces.tolist() == roof_faces([home]).tolist()


@pytest.mark.parametrize("base", [530, 535])
def test_no_overhang_cuts_into_an_equal_or_a_higher_neighbour(base):
    models = [house(identifier=HOUSE), house(north=8, base=base, identifier="b")]
    assert north(models) is None


@pytest.mark.parametrize("tilt", [1e-3, -1e-3])
def test_a_terrace_whose_roofs_are_only_almost_parallel_gets_no_overhang(tilt):
    # Surveyed roofs differ by millimetres. Their planes meet far outside the two houses.
    beside = house(north=8, identifier="b")
    for rings in beside.roofs:
        rings[0] = [(x, y, z + tilt * (y - N - 8)) for x, y, z in rings[0]]
    assert north([house(identifier=HOUSE), beside]) is None


def test_a_higher_house_reaches_over_a_lower_one_and_the_lower_one_stops_at_its_wall():
    models = [house(identifier=HOUSE, base=535), house(north=8, identifier="b")]
    assert north(models) == (-0.32, 10.32)
    assert roof_faces(models, "b")[:, :, 1].min() == 8
    # The overhang of the higher house is far above, so the eaves below it stay whole.
    eaves = [
        (start, end, capped)
        for start, end, capped in planned(models)[1]
        if start[0] == end[0] and {start[1], end[1]} == {8, 16}
    ]
    assert [capped for *_, capped in eaves] == [(False, False)] * 2


@pytest.mark.parametrize(("step", "expected"), [(0.23, None), (0.25, (-0.32, 10.32))])
def test_a_terrace_step_needs_room_for_the_board_and_the_ridge_cap(step, expected):
    # The board under the roof edge is 0.12 m high, and 0.12 m stay free above the neighbour.
    models = [house(identifier=HOUSE, base=530 + step), house(north=8, identifier="b")]
    assert north(models) == expected
    # The lower house never reaches into the higher one, so no two overhangs share a plane.
    assert roof_faces(models, "b")[:, :, 1].min() == 8


@pytest.mark.parametrize("east", [1, 2.5, 4])
def test_the_overhang_begins_where_a_high_neighbour_ends(east):
    models = [house(identifier=HOUSE), block(0, 8, east, 14, 12)]
    faces = roof_faces(models)
    assert reach(faces, 1, 8) == (east, 10.32)
    # The open end is closed by an upright piece as high as the board.
    end = np.all(faces[:, :, 0] == east, axis=1)
    height = 6 + 0.75 * east
    corner = {(east, y, round(height - z, 3)) for y in (8, 8.4) for z in (0, 0.12)}
    assert end.sum() == 2
    assert {tuple(point) for point in faces[end].reshape(-1, 3).tolist()} == corner


def test_an_edge_is_open_on_both_sides_of_a_high_neighbour_and_not_in_a_narrow_rest():
    high = block(2, 8, 3, 14, 12)
    faces = roof_faces([house(identifier=HOUSE), high])
    beyond = faces[np.any(faces[:, :, 1] > 8.01, axis=1)][:, :, 0]
    assert not np.any((beyond.min(axis=1) < 3) & (beyond.max(axis=1) > 2))
    assert (beyond.min(), beyond.max()) == (-0.32, 10.32)
    # 0.2 m of free edge west of the neighbour are too short for a piece of roof.
    assert north([house(identifier=HOUSE), block(0.2, 8, 3, 14, 12)]) == (3, 10.32)


LEAN_TO = [(10, 0, 5), (14, 0, 3), (14, 8, 3), (10, 8, 5)]


@pytest.mark.parametrize(("lift", "expected"), [(0, (-0.4, 8.4)), (0.9, None)])
def test_an_eave_reaches_over_an_annex_whose_roof_meets_the_wall_below_it(lift, expected):
    annex = block(10, 0, 14, 8, 5 + lift, roofs=[[(x, y, z + lift) for x, y, z in LEAN_TO]])
    models = [house(identifier=HOUSE), annex]
    assert reach(roof_faces(models), 0, 10) == expected
    # The gutter hangs on the same edge as the overhang.
    assert reach(roof_faces(models, trim=True), 0, 10) == expected
    # The roof of the annex stops at the wall of the house.
    assert roof_faces(models, "block")[:, :, 0].min() == 10


@pytest.mark.parametrize(("height", "expected"), [(5.5, (-0.4, 8.4)), (5.54, None)])
def test_a_neighbour_stays_below_the_outer_edge_of_an_eave_not_below_its_plane(height, expected):
    # The board ends 0.32 m out at 5.64 m; 0.12 m stay free below it, so 5.52 m is the limit.
    models = [house(identifier=HOUSE), block(10, 0, 14, 8, height)]
    assert reach(roof_faces(models), 0, 10) == expected


@pytest.mark.parametrize(("gap", "expected"), [(0.3, None), (0.49, None), (0.56, (-0.32, 10.32))])
def test_the_overhang_and_its_gutter_need_a_wide_gap_before_a_high_wall(gap, expected):
    models = [house(identifier=HOUSE), block(-1, 8 + gap, 11, 14, 12)]
    assert north(models) == expected


@pytest.mark.parametrize(("top", "expected"), [(3, (-0.32, 10.32)), (12, None)])
def test_a_place_without_a_roof_face_counts_as_high_as_the_house_around_it(top, expected):
    # The only roof face lies far from the shared edge, so the height there is unknown.
    ring = [(0, 12, top), (10, 12, top), (10, 14, top), (0, 14, top)]
    assert north([house(identifier=HOUSE), block(0, 8, 10, 14, top, roofs=[ring])]) == expected


def test_an_upright_roof_face_asks_only_for_a_footprint_beside_it():
    # Some LoD2 roofs hold upright faces. They have no height for a place on the map.
    upright = [(0, 8, 6), (10, 8, 6), (10, 8, 7), (0, 8, 7)]
    home = house(identifier=HOUSE)
    shells = [mesh_surfaces(home)[0], mesh_surfaces(block(0, 8, 10, 14, 3))[0]]
    ring = [(E + x, N + y, 530 + z) for x, y, z in upright]
    alone = RoofPlan([home], shells[:1])
    beside = RoofPlan([home, block(0, 8, 10, 14, 3)], shells)
    south, north = np.array([0.0, -1, 0]), np.array([0.0, 1, 0])
    a, b = np.array(ring[0]), np.array(ring[1])
    assert alone.open_spans(a, b, north, south, 0) == [(0, 1)]
    assert beside.open_spans(a, b, north, south, 0) == []


def test_the_overhang_of_an_upright_roof_face_keeps_its_mitred_corners():
    home = house(identifier=HOUSE)
    upright = [(E, N + 8, 536), (E + 10, N + 8, 536), (E + 10, N + 8, 537), (E, N + 8, 537)]
    home.roofs.append([upright])
    strips = RoofPlan([home], [mesh_surfaces(home)[0]]).strips[0][2][0]
    assert [strip.capped for strip in strips] == [(False, False)] * len(strips)
    assert strips


@pytest.mark.parametrize(("wing", "open_edges"), [(False, [1, 3]), (True, [3])])
def test_two_edges_that_run_back_past_a_tiny_edge_do_not_share_a_corner(wing, open_edges):
    # An upright face on the north side with a thin horn at its end, 4 cm wide. The long edges of
    # the horn (1 and 3) run in opposite directions, so their overhangs point away from each other.
    # With a wing beside it, edge 1 lies inside the house and only edge 3 is open.
    face = [(0, 6), (4, 6), (4, 11), (3.96, 10.95), (3.96, 7.2), (0, 7.2)]
    home = block(0, 0, 4, 8, 11, HOUSE, [[(x, 8.01, z) for x, z in face]])
    if wing:
        home.footprint = home.footprint.union(box(E + 4, N, E + 10, N + 12))
    strips = RoofPlan([home], [mesh_surfaces(home)[0]]).strips[0][0][0]
    beside = {strip.edge: strip for strip in strips if strip.edge in (1, 3)}
    assert list(beside) == open_edges
    for strip in beside.values():
        # Each overhang keeps its full width on its own side of the edge.
        widths = [(o - i) @ strip.outward for i, o in zip(strip.inner, strip.outer, strict=True)]
        assert widths == pytest.approx([0.4, 0.4])
    # The end at the tip of the horn is square and closed.
    assert beside[3].capped[0]
    assert all(strip.capped[1] for edge, strip in beside.items() if edge == 1)


def test_only_the_roof_faces_beside_the_edge_count():
    # The high part of the neighbour stands 3 m away from the edge, the low one beside it.
    low = [(0, 8, 3), (10, 8, 3), (10, 11, 3), (0, 11, 3)]
    high = [(0, 11, 12), (10, 11, 12), (10, 14, 12), (0, 14, 12)]
    neighbour = block(0, 8, 10, 14, 12, roofs=[low, high])
    assert north([house(identifier=HOUSE), neighbour]) == (-0.32, 10.32)


def cut_corner():
    """A pyramid roof whose east face ends 7 cm before the corner, as in some surveyed roofs.

    The tiny edge runs down the slope from the end of the hip to the eave.
    """
    south = [(0, 0, 6), (9.93, 0, 6.042), (5, 5, 9)]
    east = [(9.93, 0, 6.042), (10, 0, 6), (10, 10, 6), (5, 5, 9)]
    north = [(10, 10, 6), (0, 10, 6), (5, 5, 9)]
    west = [(0, 10, 6), (0, 0, 6), (5, 5, 9)]
    return block(0, 0, 10, 10, 9, HOUSE, [south, east, north, west])


def test_a_tiny_edge_joins_the_overhangs_beside_it_and_throws_no_point():
    faces = roof_faces([cut_corner()])
    # The corner reaches as far out as the three clean ones.
    assert faces[:, :, 0].max() == 10.343
    assert faces[:, :, 1].min() == pytest.approx(-0.343, abs=0.02)
    # A triangle on the tiny edge closes the wedge between the two overhangs.
    edge = {(9.93, 0, 6.042), (10, 0, 6)}
    on_edge = [face for face in faces.tolist() if edge <= set(map(tuple, face))]
    assert len(on_edge) == 2


def test_a_tiny_edge_beside_two_bare_edges_stays_bare():
    # A high house stands before the south and the east side.
    around = box(-2, -4, 14, 12).difference(box(-2, 0, 10, 12))
    high = Building("high", translate(around, E, N), 530, 12, [], [])
    faces = roof_faces([cut_corner(), high])
    assert (faces[:, :, 0].max(), faces[:, :, 1].min()) == (10, 0)


def between_walls(cuts):
    """The house between high walls with one gap in the north for each pair (west, east)."""
    ring = box(-2, -2, 12, 10).difference(box(0, 0, 10, 8))
    for west, east in cuts:
        ring = ring.difference(box(west, 8, east, 10))
    return [house(identifier=HOUSE), Building("walls", translate(ring, E, N), 530, 12, [], [])]


@pytest.mark.parametrize(("east", "count"), [(3.25, 0), (3.3, 1)])
def test_a_short_piece_that_is_cut_off_at_both_ends_is_left_out(east, count):
    # The gable rises 0.75 m on each metre: 1.25 m on the map are 1.56 m of edge, 1.3 m are 1.63 m.
    strips = planned(between_walls([(2, east)]))[0]
    assert strips == [((east, 8), (2, 8), (True, True))] * count


def test_a_short_piece_over_the_ridge_that_is_cut_off_at_both_ends_is_left_out():
    # Two strips meet at the ridge (x = 5). Together they are 1.5 m long, or 1.75 m.
    assert planned(between_walls([(4.4, 5.6)]))[0] == []
    strips = planned(between_walls([(4.3, 5.7)]))[0]
    assert sorted(capped for *_, capped in strips) == [(False, True), (True, False)]


@pytest.mark.parametrize(
    ("west", "east", "expected"), [(0, 0.45, None), (0, 0.55, (0, 0.55)), (0.1, 0.65, None)]
)
def test_a_short_piece_with_one_end_at_its_corner_stays_from_half_a_metre(west, east, expected):
    # The wall cuts the piece at one end only; the other end is the corner of the roof.
    assert north(between_walls([(west, east)])) == expected


def test_the_whole_overhang_of_a_small_roof_stays_however_short_it_is():
    # A porch roof of 1 m x 1 m between two walls: one short edge, and nothing cuts it.
    porch = [(0, 0, 3), (1, 0, 3), (1, 1, 3.7), (0, 1, 3.7)]
    walls = translate(box(-2, 0, 3, 3).difference(box(0, 0, 1, 1)), E, N)
    models = [
        block(0, 0, 1, 1, 3.7, HOUSE, [porch]),
        Building("walls", walls, 530, 12, [], []),
    ]
    assert planned(models)[0] == [((0, 0), (1, 0), (False, False))]


def test_a_small_roof_between_four_posts_keeps_its_overhangs():
    # 0.35 m x 0.35 m: all four edges are open. The posts stand across the corners, so each
    # overhang ends square at the corner of the roof, but none stops inside its edge.
    size = 0.35
    roof = [(0, 0, 3), (size, 0, 3), (size, size, 3.2), (0, size, 3.2)]
    posts = [block(x, y, x + 1, y + 1, 12, f"post {x} {y}") for x in (-1, size) for y in (-1, size)]
    strips = planned([block(0, 0, size, size, 3.2, HOUSE, [roof]), *posts])[0]
    assert [capped for *_, capped in strips] == [(True, True)] * 4


def test_short_edges_count_together_when_they_touch():
    # A porch roof of 0.4 m x 0.4 m hangs alone; next to a longer eave the same edge stays.
    porch = [(0, 0, 6), (0.4, 0, 6), (0.4, 0.4, 6.4), (0, 0.4, 6.4)]
    longer = [(0.4, 0, 6), (3, 0, 6), (3, 0.4, 6.4), (0.4, 0.4, 6.4)]
    walls = box(-2, 0, 5, 5).difference(box(0, 0, 3, 0.4))

    def strips(*faces):
        home = block(0, 0, 3 if len(faces) > 1 else 0.4, 0.4, 6.4, HOUSE, faces)
        around = walls if len(faces) > 1 else walls.union(box(0.4, 0, 3, 0.4))
        high = Building("walls", translate(around, E, N), 530, 12, [], [])
        shells = [mesh_surfaces(model)[0] for model in (home, high)]
        planned = RoofPlan([home, high], shells).strips[0]
        return {face: [len(ring) for ring in rings] for face, rings in planned.items()}

    assert strips(porch) == {0: [0]}
    assert strips(porch, longer) == {0: [1], 1: [1]}


def test_a_scrap_below_another_overhang_still_hangs_alone():
    # The low porch stands under the corner of the high roof, so both share a corner on the map.
    high = [(0, 0, 6), (3, 0, 6), (3, 3, 8), (0, 3, 8)]
    low = [(3, 0, 3), (3.4, 0, 3), (3.4, 0.4, 3.4), (3, 0.4, 3.4)]
    home = block(0, 0, 3, 3, 8, HOUSE, [high, low])
    home.footprint = home.footprint.union(box(E + 3, N, E + 3.4, N + 0.4))
    walls = Building("walls", box(E + 3.4, N, E + 5, N + 3), 530, 12, [], [])
    shells = [mesh_surfaces(model)[0] for model in (home, walls)]
    planned = RoofPlan([home, walls], shells).strips[0]
    # The wall stands 0.4 m east of the high roof, so that edge (1) is closed.
    assert [strip.edge for strip in planned[0][0]] == [0, 2, 3]
    assert planned[1] == [[]]


def test_a_roof_face_of_tiny_edges_only_gets_no_overhang():
    speck = [[(0, 0, 6), (0.05, 0, 6), (0.05, 0.05, 6.04), (0, 0.05, 6.04)]]
    home = block(0, 0, 0.05, 0.05, 6.04, HOUSE, speck)
    assert RoofPlan([home], [mesh_surfaces(home)[0]]).strips[0] == {0: [[]]}


def overlaps(models):
    """The area (m2) on the map where the roofs of two houses lie less than a board apart."""
    one, two = (list(upper_faces(models, model.identifier)) for model in models)
    area = 0.0
    for shape, height in one:
        for other, other_height in two:
            part = shape.intersection(other)
            if part.area > 1e-6:
                gaps = [abs(height(*p) - other_height(*p)) for p in part.exterior.coords]
                area += part.area if min(gaps) < details.FASCIA - 0.005 else 0
    return round(area, 4)


def upper_faces(models, identifier):
    """The outline on the map and the height function of each roof triangle that faces up."""
    for a, b, c in roof_faces(models, identifier):
        normal = np.cross(b - a, c - a)
        if normal[2] > 1e-6:
            yield (
                Polygon([a[:2], b[:2], c[:2]]),
                lambda x, y, a=a, n=normal: a[2] - ((x - a[0]) * n[0] + (y - a[1]) * n[1]) / n[2],
            )


def test_two_overhangs_never_share_a_plane_where_a_terrace_is_staggered():
    # The ridges run from west to east, so both roofs have the same planes; b stands 2 m south.
    def turned(west, south, identifier):
        ring = [(0, 0, 6), (10, 0, 6), (10, 4, 9), (0, 4, 9)], [(0, 4, 9), (10, 4, 9), (10, 8, 6)]
        rings = [ring[0], [*ring[1], (0, 8, 6)]]
        placed = [[(west + x, south + y, z) for x, y, z in points] for points in rings]
        return block(west, south, west + 10, south + 8, 9, identifier, placed)

    # Side by side in one line the eaves go on without a gap or an overlap.
    assert overlaps([turned(0, 0, "a"), turned(10, 0, "b")]) == 0
    # At a corner contact both houses have open edges on both sides.
    assert overlaps([turned(0, 0, "a"), turned(10, 8, "b")]) == 0
    # A gap of 0.6 m has room for one verge only: the first house keeps it.
    models = [turned(0, 0, "a"), turned(10.6, 0, "b")]
    assert overlaps(models) == 0
    assert roof_faces(models, "a")[:, :, 0].max() == 10.4
    assert roof_faces(models, "b")[:, :, 0].min() == 10.6


def test_a_mitred_corner_stops_before_a_higher_house_that_stands_across_it():
    # The high house touches only the north-east corner of the roof.
    models = [house(identifier=HOUSE), block(10, 8, 20, 16, 12)]
    faces = roof_faces(models)
    beyond = np.any(faces[:, :, 0] > 10.01, axis=1), np.any(faces[:, :, 1] > 8.01, axis=1)
    assert not np.any(beyond[0] & beyond[1])
    assert faces[beyond[0]][:, :, 1].max() == 8
    assert faces[beyond[1]][:, :, 0].max() == 10


def test_a_mitred_corner_stops_before_the_overhang_of_another_house():
    # The second house stands off the north-east corner of the first one. Its edges are free, and
    # only the outermost 14 cm x 20 cm of the two corners would lie in the same place.
    west = [(10.5, 8.6, 6), (15.5, 8.6, 9.75), (15.5, 16.6, 9.75), (10.5, 16.6, 6)]
    east = [(15.5, 8.6, 9.75), (20.5, 8.6, 6), (20.5, 16.6, 6), (15.5, 16.6, 9.75)]
    models = [house(identifier=HOUSE), block(10.5, 8.6, 20.5, 16.6, 9.75, "b", [west, east])]
    assert overlaps(models) == 0
    first, second = planned(models)
    assert len(first) == len(second) == 6
    assert all(capped == (False, False) for *_, capped in first)
    corner = (10.5, 8.6)
    ends = [
        (point, cap)
        for start, end, capped in second
        for point, cap in zip((start, end), capped, strict=True)
    ]
    assert {point for point, cap in ends if cap} == {corner}
    assert [cap for point, cap in ends if point == corner] == [True, True]


def test_a_hip_stops_before_a_higher_house_that_stands_across_its_corner():
    # Each face of the pyramid has one open edge; its tips follow the hips out of the corners.
    corner = [(0, 0, 6), (10, 0, 6), (10, 10, 6), (0, 10, 6)]
    faces = [[corner[k], corner[(k + 1) % 4], (5, 5, 9)] for k in range(4)]
    models = [block(0, 0, 10, 10, 9, HOUSE, faces), block(10, 10, 20, 20, 12)]
    x, y = np.moveaxis(roof_faces(models), 2, 0)[:2]
    assert not np.any(np.any(x > 10.01, axis=1) & np.any(y > 10.01, axis=1))
    # The other three corners keep their tips.
    tip = round(0.4 * 5 / math.hypot(5, 3), 3)
    assert (x.min(), y.min(), x.max(), y.max()) == (-tip, -tip, 10 + tip, 10 + tip)
    assert np.any((x == 10 + tip) & (y == -tip))
    assert np.any((x == -tip) & (y == 10 + tip))


def test_the_plinth_stays_out_of_a_lower_neighbour():
    models = [house(identifier=HOUSE), block(0, 8, 10, 14, 3)]
    meshes, doc, binary = unpack(glb(models, 530, PHOTO)[0])
    y = -attribute(meshes["Plinths"], doc, binary, "POSITION", "<3f")[:, 2]
    assert set(np.round(y, 2)) == {-details.PLINTH_PROUD, 0, 8, 14, 14 + details.PLINTH_PROUD}
