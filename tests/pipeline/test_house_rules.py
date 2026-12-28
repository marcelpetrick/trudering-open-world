# SPDX-License-Identifier: GPL-3.0-or-later
import pytest
from shapely import STRtree
from shapely.geometry import LineString, Point, box

from pipeline.appearance import facade_style, natural_tone, seed
from pipeline.details import roof_opening, wants_chimney
from pipeline.house_fronts import street_front


def test_wall_material_and_colour_tags_take_priority_over_the_seed():
    tags = ("detached", "#12ab34", 2, "brick", "#111111", "slate")
    assert facade_style(9, "31001_1000", 5, tags) == ("brick", "#12ab34", "slate", False, False)


@pytest.mark.parametrize(
    ("tagged", "drawn"),
    [
        # The two loud ones of the map: violet and pink.
        ("#89499d", "#998d9d"),
        ("#dc8add", "#ddc7dd"),
        # The ends of the range of hues, and just outside of it: blue and red.
        ("#8000ff", "#f2e6ff"),
        ("#7f00ff", "#7f00ff"),
        ("#ff0080", "#ffe6f2"),
        ("#ff007f", "#ff007f"),
        # Old rose and the dark grey of slate stay, and so do all other colours.
        ("#a58296", "#a58296"),
        ("#3d3846", "#3d3846"),
        ("#a52a2a", "#a52a2a"),
        ("#33e1d0", "#33e1d0"),
        ("#ffffff", "#ffffff"),
        ("#000000", "#000000"),
    ],
)
def test_no_house_is_bright_purple(tagged, drawn):
    assert natural_tone(tagged) == drawn
    tags = ("detached", tagged, 2, "brick", None, None)
    assert facade_style(9, "31001_1000", 5, tags)[1] == drawn


@pytest.mark.parametrize(
    ("key", "function", "height", "kind", "expected"),
    [
        (0, "31001_1000", 6, "detached", ("plaster", "#f0ece3", "roof_tiles", False, False)),
        (1, "", 6, "terrace", ("brick", "#b98169", "roof_tiles", False, False)),
        (2, "", 6, "apartments", ("clinker", "#a4775e", "roof_tiles", False, True)),
        (0, "", 2.5, "garage", ("wood", "#8e7257", "metal", True, False)),
        (1, "", 2.5, "garages", ("concrete", "#b9b4a9", "metal", True, False)),
        (0, "31001_3021", 6, "yes", ("concrete", "#d0ccc4", "metal", False, False)),
        (1, "", 6, "school", ("brick", "#b98169", "roof_tiles", False, False)),
        (0, "", 2.5, "shed", ("wood", "#8e7257", "metal", False, False)),
        (1, "", 6, "yes", ("plaster", "#f0e2c7", "roof_tiles", False, False)),
        (7, "", 6, "yes", ("brick", "#a76b53", "roof_tiles", False, False)),
    ],
)
def test_wall_fallbacks(key, function, height, kind, expected):
    tags = (kind, None, None, "unknown", None, "unknown")
    assert facade_style(key, function, height, tags) == expected
    assert seed("Haus Café 東京 🏠") == seed("Haus Cafe\u0301 東京 🏠")


def wall(a, b, top=4):
    return [[(*a, 0), (*b, 0), (*b, top), (*a, top)]]


def test_front_faces_the_closest_road_and_a_main_entrance_breaks_distance_priority():
    walls = [
        wall((0, 0), (8, 0)),
        wall((8, 0), (8, 6)),
        wall((8, 6), (0, 6)),
        wall((0, 6), (0, 0)),
    ]
    footprint = box(0, 0, 8, 6)
    footprints = STRtree([footprint])
    roads = STRtree([LineString([(-5, -2), (10, -2)]), LineString([(-3, -5), (-3, 10)])])
    assert street_front(walls, footprint, 0, footprints, roads, [], False) == (0, 4, 1, 2.1)
    assert street_front(walls, footprint, 0, footprints, roads, [Point(8, 2)], False) == (
        1,
        2,
        1,
        2.1,
    )
    assert street_front(walls, footprint, 0, footprints, roads, [], True) == (0, 4, 2.5, 2.1)
    assert (
        street_front([wall((0, 0), (8, 0), 1.5)], footprint, 0, footprints, roads, [], False)
        is None
    )


@pytest.mark.parametrize(
    ("eave", "pitch", "area", "expected"),
    [
        (8.01, 35.01, 60, "dormer"),
        (8, 35.01, 60, None),
        (8.01, 35, 60, None),
        (8, 35.01, 60.01, "window"),
        (8.01, 35, 60.01, "window"),
    ],
)
def test_roof_opening_strict_limits(eave, pitch, area, expected):
    assert roof_opening(eave, pitch, area) == expected


@pytest.mark.parametrize(
    ("key", "residential", "pitch", "expected"),
    [(3, True, 5.01, True), (4, True, 5.01, False), (3, True, 5, False), (3, False, 6, False)],
)
def test_chimney_limits(key, residential, pitch, expected):
    assert wants_chimney(key, residential, pitch) is expected


def test_a_main_entrance_is_wide_and_wins_over_the_street_and_a_mapped_door():
    footprint = box(0, 0, 8, 6)
    walls = [wall((0, 0), (8, 0)), wall((8, 0), (8, 6))]
    roads = STRtree([LineString([(0, -3), (8, -3)])])
    fixed = (walls, footprint, 0, STRtree([footprint]), roads, [Point(2, 0)], False)
    assert street_front(*fixed, Point(8.3, 2.5)) == (1, 2.5, 2.4, 2.1)
    # Too far from every wall: the mapped door counts.
    assert street_front(*fixed, Point(9, 2.5)) == (0, 2, 1, 2.1)


def test_front_rejects_raised_narrow_and_shared_walls_and_fits_the_open_wall():
    footprint = box(0, 0, 8, 6)
    walls = [
        [[(0, 0, 3), (8, 0, 3), (8, 0, 6), (0, 0, 6)]],
        wall((8, 0), (8, 1)),
        wall((8, 6), (0, 6)),
        wall((0, 6), (0, 4)),
        wall((0, 4), (0, 0)),
    ]
    footprints = STRtree([footprint, box(0, 6, 8, 8)])
    assert street_front(walls, footprint, 0, footprints, STRtree([]), [], True) == (4, 2, 2.5, 2.1)


def test_dormer_and_chimney_geometry_fit_a_steep_residential_roof():
    import numpy as np
    from shapely.affinity import scale
    from test_building_details import house

    from pipeline.buildings import horizontal_polygon, mesh_surfaces
    from pipeline.details import DORMER, MASONRY, RoofPlan, dress_roofs

    building = house()
    building.function = "31001_1000"
    north = building.footprint.bounds[1]
    building.footprint = scale(building.footprint, yfact=1.5, origin=(0, north))
    for group in (building.walls, building.roofs):
        for rings in group:
            rings[0] = [(x, north + (y - north) * 1.5, z) for x, y, z in rings[0]]
    shell = mesh_surfaces(building)[0]
    roofs = shell[1]
    polygons = [horizontal_polygon(rings) for _, rings in roofs]
    strips = RoofPlan([building], [shell]).strips[0]
    trim = dress_roofs(building, roofs, polygons, 3, strips)
    points = trim.array()
    chimney = points[[key == (MASONRY,) for key in trim.keys]]
    dormer = points[[key == (DORMER,) for key in trim.keys]]
    assert chimney.shape == (8, 3)
    assert dormer.shape == (6, 3)
    assert np.ptp(chimney[:, 1]) == pytest.approx(0.7)
    assert np.ptp(dormer[:, 1]) == pytest.approx(1.55)
    assert building.footprint.covers(Point(*np.mean(chimney[:, :2], axis=0)))
    assert not any(
        key == (MASONRY,) for key in dress_roofs(building, roofs, polygons, 4, strips).keys
    )


def test_opening_and_chimney_need_room_inside_the_roof_face():
    import numpy as np

    from pipeline.details import roof_panel

    rings = [[(0, 0, 0), (1, 0, 1), (1, 0.25, 1), (0, 0.25, 0)]]
    normal = np.array([-1.0, 0, 1.0]) / np.sqrt(2)
    assert roof_panel(rings, box(0, 0, 1, 0.25), normal, 0.7, 0.55, 0.64) is None


def test_narrow_coplanar_roof_faces_never_get_a_ridge_or_an_unfitted_accessory():
    from test_building_details import house

    from pipeline.buildings import horizontal_polygon
    from pipeline.details import DORMER, GLASS, MASONRY, RIDGE, RoofPlan, dress_roofs

    building = house()
    building.function = "31001_1000"
    building.footprint = box(0, 0, 150, 0.5)
    roofs = [
        (
            None,
            [[(0, y, 4 + y), (150, y, 4 + y), (150, y + 0.25, 4.25 + y), (0, y + 0.25, 4.25 + y)]],
        )
        for y in [0, 0.25]
    ]
    polygons = [horizontal_polygon(rings) for _, rings in roofs]
    strips = RoofPlan([building], [([], roofs)]).strips[0]
    trim = dress_roofs(building, roofs, polygons, 3, strips)
    assert not {key[0] for key in trim.keys} & {DORMER, GLASS, MASONRY, RIDGE}
