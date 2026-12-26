# SPDX-License-Identifier: GPL-3.0-or-later
"""REQ-075: tools/cut_stars.py makes the small file of the stars that src/night/stars.ts reads."""

import json
import runpy
import sys
from pathlib import Path
from typing import Any

import pytest

from tools import cut_stars

ROOT = Path(__file__).resolve().parents[2]
LICENCE = "Copyright (c) 2015, Olaf Frohn\nAll rights reserved.\n"
# The same bytes as SAMPLE in tests/unit/night/stars.test.ts: Sirius, Vega, Aldebaran.
SAMPLE = "5354413103000000" "912778f970ffcdd9ff" "136d260f0300ccd8ff" "f21a73065700ffcd98"


def star(number: int, mag: float, index: str, ra: float, dec: float) -> dict[str, Any]:
    """One entry as d3-celestial has it: the colour is a text, the place in -180 to 180 degrees."""
    return {
        "type": "Feature",
        "id": number,
        "properties": {"mag": mag, "bv": index},
        "geometry": {"type": "Point", "coordinates": [ra, dec]},
    }


SIRIUS = star(32349, -1.44, "0.009", 101.2872, -16.7161)
VEGA = star(91262, 0.03, "-0.001", -80.7653, 38.7837)
ALDEBARAN = star(21421, 0.87, "1.538", 68.9802, 16.5093)


def catalogue(folder: Path, *stars: dict[str, Any]) -> Path:
    path = folder / "stars.6.json"
    path.write_text(json.dumps({"features": stars}), encoding="utf-8")
    (folder / cut_stars.LICENCE).write_text(LICENCE, encoding="utf-8")
    return path


def test_the_bytes_are_those_that_the_game_reads():
    assert cut_stars.pack([ALDEBARAN, SIRIUS, VEGA]).hex() == SAMPLE


def test_the_brightest_come_first_and_equal_ones_by_their_number():
    twins = [star(9, 2, "0", 1, 1), star(3, 2, "0", 2, 2), star(5, 1, "0", 3, 3)]
    data = cut_stars.pack(twins)
    assert [data[at : at + 2].hex() for at in (8, 17, 26)] == ["2c01", "c800", "6400"]
    assert cut_stars.pack(twins[::-1]) == data


def test_stars_up_to_magnitude_5_5_stay():
    kept = cut_stars.pack([star(1, 5.5, "0", 0, 0), star(2, 5.51, "0", 0, 0)])
    assert kept[4:8] == b"\1\0\0\0"
    assert len(kept) == 8 + 9


@pytest.mark.parametrize(
    ("degrees", "stored"),
    [(0, 0), (179.99, 17999), (-180, 18000), (-0.01, 35999), (-0.004, 0), (0.004, 0)],
)
def test_the_right_ascension_goes_from_0_to_360_degrees(degrees, stored):
    data = cut_stars.pack([star(1, 1, "0", degrees, 0)])
    assert int.from_bytes(data[8:10], "little") == stored


@pytest.mark.parametrize(
    ("ra", "dec"), [(180.01, 0), (-180.01, 0), (0, 90.01), (0, -90.01), (float("nan"), 0)]
)
def test_a_place_that_is_none_is_refused(ra, dec):
    with pytest.raises(ValueError, match="star 7 has no place in the sky"):
        cut_stars.pack([star(7, 1, "0", ra, dec)])


def test_the_colour_goes_from_blue_over_white_to_orange():
    blue, white, orange = (cut_stars.colour(index) for index in ("-0.274", "0.45", "1.85"))
    assert blue[2] == white[2] == orange[0] == 255
    assert blue[0] < blue[1] < 230
    assert min(white) > 230
    assert orange[2] < 170 < orange[1] < 235
    # Beyond the formula the colour stays that of its end.
    assert cut_stars.colour("3.271") == cut_stars.colour("2")
    assert cut_stars.colour("-1") == cut_stars.colour("-0.4")


def test_a_star_without_a_colour_index_is_white():
    assert cut_stars.colour("") == (255, 255, 255)


def test_the_tool_writes_the_stars_and_the_licence(tmp_path, capsys):
    source = catalogue(tmp_path, VEGA, SIRIUS, ALDEBARAN)
    for folder in ("one", "two"):
        cut_stars.main([str(source), "--output", str(tmp_path / folder)])
    first, second = ((tmp_path / folder / "stars.bin").read_bytes() for folder in ("one", "two"))
    assert first.hex() == SAMPLE
    assert first == second
    text = (tmp_path / "one" / "stars.LICENSE.txt").read_text(encoding="utf-8")
    assert text.startswith("stars.bin\n")
    assert "https://github.com/ofrohn/d3-celestial" in text
    assert text.endswith(LICENCE)
    assert capsys.readouterr().out == "3 stars, 35 bytes\n" * 2


def test_the_tool_stops_without_a_source_and_with_too_many_bytes(tmp_path, monkeypatch):
    with pytest.raises(SystemExit, match="No such file"):
        cut_stars.main([str(tmp_path / "stars.6.json"), "--output", str(tmp_path / "out")])
    source = catalogue(tmp_path, SIRIUS)
    monkeypatch.setattr(cut_stars, "MOST_BYTES", 16)
    with pytest.raises(SystemExit, match="17 bytes are more than 16"):
        cut_stars.main([str(source), "--output", str(tmp_path / "out")])
    assert not (tmp_path / "out").exists()


@pytest.mark.parametrize(
    "content",
    [b"{", b"[]", b"{}", b'{"features": [{"id": 1}]}', b'{"features": []}', b'{"name": "\xe9"}'],
)
def test_the_tool_stops_at_another_file(tmp_path, content):
    source = catalogue(tmp_path)
    source.write_bytes(content)
    with pytest.raises(SystemExit, match="is no star file of d3-celestial"):
        cut_stars.main([str(source), "--output", str(tmp_path / "out")])


@pytest.mark.parametrize("mag", [float("nan"), float("-inf"), float("inf"), -400, 5.51])
def test_the_tool_keeps_the_old_file_when_no_star_is_left(tmp_path, mag):
    source = catalogue(tmp_path, star(7, mag, "0", 0, 0))
    (tmp_path / "stars.bin").write_bytes(b"old")
    with pytest.raises(SystemExit, match="is no star file of d3-celestial"):
        cut_stars.main([str(source), "--output", str(tmp_path)])
    assert (tmp_path / "stars.bin").read_bytes() == b"old"


def test_the_tool_explains_its_use(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["cut_stars.py", "--help"])
    with pytest.raises(SystemExit, match="0"):
        runpy.run_path(str(ROOT / "tools/cut_stars.py"), run_name="__main__")
    assert "stars.6.json" in capsys.readouterr().out
