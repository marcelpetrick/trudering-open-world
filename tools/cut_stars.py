#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Cut the stars that an eye sees over Trudering out of the d3-celestial catalogue (REQ-075).

The input is data/stars.6.json of https://github.com/ofrohn/d3-celestial. Put its LICENSE beside it
as LICENSE.d3-celestial.txt, then run:

    python3 tools/cut_stars.py stars.6.json

It is done when it prints the number of the stars and the size of stars.bin. The licence stands
beside it in stars.LICENSE.txt. The same input always gives the same bytes.

The format, low bytes first: "STA1", the number of stars (4 bytes), then 9 bytes for each star, the
brightest first: right ascension, declination and magnitude in hundredths (2 bytes each, J2000,
degrees), then red, green and blue in sRGB. src/night/stars.ts reads it.
"""

import argparse
import json
import struct
import sys
from pathlib import Path
from typing import Any

OUTPUT = Path("web/public/stars")
LICENCE = "LICENSE.d3-celestial.txt"
FAINTEST = 5.5
#: A larger file means another catalogue; that of 2026 gives about 26 kB.
MOST_BYTES = 60_000

NOTE = """stars.bin

Title:    stars.6.json of d3-celestial, based on the XHIP catalogue
Author:   Olaf Frohn
Source:   https://github.com/ofrohn/d3-celestial
Licence:  BSD-3-Clause, the text is below
Changes:  cut to the stars up to magnitude 5.5, rounded to 0.01 degrees and 0.01 magnitudes,
          colours worked out from the colour index B-V, packed

This licence is for stars.bin only. The game itself is GPL-3.0-or-later.

"""


def colour(index: str) -> tuple[int, int, int]:
    """The colour (sRGB, the largest is 255) of a star with this B-V; white when it has none.

    B-V gives the temperature (Ballesteros 2012), the temperature the colour of a glowing body
    (Kim and others 2002, from 4,000 K up and below).
    """
    if not index:
        return 255, 255, 255
    blueness = 0.92 * min(max(float(index), -0.4), 2)
    kelvin = 4600 * (1 / (blueness + 1.7) + 1 / (blueness + 0.62))
    k = 1000 / kelvin
    if kelvin < 4000:
        x = ((-0.2661239 * k - 0.2343589) * k + 0.8776956) * k + 0.179910
        y = ((-0.9549476 * x - 1.37418593) * x + 2.09137015) * x - 0.16748867
    else:
        x = ((-3.0258469 * k + 2.1070379) * k + 0.2226347) * k + 0.240390
        y = ((3.0817580 * x - 5.87338670) * x + 3.75112997) * x - 0.37001483
    big_x, big_z = x / y, (1 - x - y) / y
    linear = (
        3.2406 * big_x - 1.5372 - 0.4986 * big_z,
        -0.9689 * big_x + 1.8758 + 0.0415 * big_z,
        0.0557 * big_x - 0.2040 + 1.0570 * big_z,
    )
    red, green, blue = (
        round(255 * (1.055 * (part / max(linear)) ** (1 / 2.4) - 0.055)) for part in linear
    )
    return red, green, blue


def pack(features: list[dict[str, Any]]) -> bytes:
    """The file for these entries of the catalogue."""
    for star in features:
        # The sun has -27; a number that is none fails here too.
        if not -30 <= star["properties"]["mag"] <= 30:
            raise ValueError(f"star {star['id']} has no brightness")
    bright = [star for star in features if star["properties"]["mag"] <= FAINTEST]
    if not bright:
        raise ValueError("no star is bright enough")
    bright.sort(key=lambda star: (star["properties"]["mag"], star["id"]))
    data = b"STA1" + struct.pack("<I", len(bright))
    for star in bright:
        ra, dec = star["geometry"]["coordinates"]
        if not (-180 <= ra <= 180 and -90 <= dec <= 90):
            raise ValueError(f"star {star['id']} has no place in the sky")
        place = round(ra * 100) % 36_000, round(dec * 100), round(star["properties"]["mag"] * 100)
        data += struct.pack("<Hhh3B", *place, *colour(star["properties"]["bv"]))
    return data


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("source", type=Path, help="stars.6.json of d3-celestial")
    parser.add_argument("--output", type=Path, default=OUTPUT, help="the folder for both files")
    options = parser.parse_args(argv)
    source: Path = options.source
    try:
        content = source.read_bytes()
        licence = source.with_name(LICENCE).read_text(encoding="utf-8")
    except OSError as error:
        sys.exit(str(error))
    try:
        data = pack(json.loads(content)["features"])
    except (KeyError, TypeError, ValueError) as error:
        sys.exit(f"{source} is no star file of d3-celestial: {error!r}")
    if len(data) > MOST_BYTES:
        sys.exit(f"{len(data)} bytes are more than {MOST_BYTES}")
    options.output.mkdir(parents=True, exist_ok=True)
    (options.output / "stars.bin").write_bytes(data)
    (options.output / "stars.LICENSE.txt").write_text(NOTE + licence, encoding="utf-8")
    print(f"{(len(data) - 8) // 9} stars, {len(data)} bytes")


if __name__ == "__main__":
    main()
