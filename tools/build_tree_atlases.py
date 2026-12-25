#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Builds the tree leaf atlases from ambientCG leaf scans (CC0) with ImageMagick.

Usage, from the repository root:
  python3 tools/build_tree_atlases.py --download

--download fetches the three scans (LeafSet014, LeafSet019, LeafSet024, 1K-JPG) from ambientCG
into data/raw/leafsets/. Without it the scans must already be there. The script writes
web/public/textures/trees/broadleaf.webp and conifer.webp (1024 x 1024, colour and alpha).
The random seed is fixed, so the same inputs give the same atlases. Needs ImageMagick 7
("magick") with WebP support.

Atlas cells (image pixels, origin top left):
  0: (0, 0)-(512, 512)      cluster A (base at the bottom centre)
  1: (512, 0)-(1024, 512)   cluster B (base at the bottom centre)
  2: (0, 512)-(512, 1024)   dense clump for far cards (base at the bottom centre)
  3: (512, 512)-(1024, 1024) bark, streaks along the image height
"""

import argparse
import io
import math
import random
import subprocess
import tempfile
import zipfile
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "raw" / "leafsets"
OUTPUT = ROOT / "web" / "public" / "textures" / "trees"
SEED = 20261215
SET_IDS = ("014", "019", "024")
# Only these two maps of each scan are used.
MAPS = ("Color", "Opacity")
DOWNLOAD_URL = "https://ambientcg.com/get?file=LeafSet{set_id}_1K-JPG.zip"


def run(*args: str) -> None:
    subprocess.run(["magick", *args], check=True)


def download(source: Path) -> None:
    """Fetches the colour and opacity maps of every scan into source/LeafSet<id>/."""
    for set_id in SET_IDS:
        response = requests.get(DOWNLOAD_URL.format(set_id=set_id), timeout=120)
        response.raise_for_status()
        folder = source / f"LeafSet{set_id}"
        folder.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
            for name in (f"LeafSet{set_id}_1K-JPG_{kind}.jpg" for kind in MAPS):
                (folder / name).write_bytes(archive.read(name))


def leaves(source: Path, set_id: str, grid: str, work: Path) -> list[Path]:
    """Cuts one leaf (or spray) per grid tile, with its alpha, trimmed."""
    base = source / f"LeafSet{set_id}" / f"LeafSet{set_id}_1K-JPG"
    rgba = work / f"{set_id}_rgba.png"
    run(
        f"{base}_Color.jpg",
        f"{base}_Opacity.jpg",
        "-alpha",
        "off",
        "-compose",
        "CopyOpacity",
        "-composite",
        str(rgba),
    )
    pattern = work / f"{set_id}_tile_%d.png"
    run(str(rgba), "-crop", f"{grid}@", "+repage", "-trim", "+repage", str(pattern))
    return sorted(work.glob(f"{set_id}_tile_*.png"))


def size(path: Path) -> tuple[int, int]:
    out = subprocess.run(
        ["magick", "identify", "-format", "%w %h", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    return int(out[0]), int(out[1])


def place(
    target: tuple[float, float],
    width: float,
    height: float,
    anchor: tuple[float, float],
    angle: float,
) -> tuple[float, float]:
    """Top-left offset so that anchor (relative to the image centre) lands on target
    after -rotate angle (degrees, clockwise)."""
    t = math.radians(angle)
    w2 = width * abs(math.cos(t)) + height * abs(math.sin(t))
    h2 = width * abs(math.sin(t)) + height * abs(math.cos(t))
    ax, ay = anchor
    rx = ax * math.cos(t) - ay * math.sin(t)
    ry = ax * math.sin(t) + ay * math.cos(t)
    return target[0] - (w2 / 2 + rx), target[1] - (h2 / 2 + ry)


def sprite(
    tile: Path,
    w: float,
    h: float,
    angle: float,
    x: float,
    y: float,
    shade: int,
    flop: bool = False,
) -> list[str]:
    return [
        "(",
        str(tile),
        *(["-flop"] if flop else []),
        "-resize",
        f"{w:.0f}x{h:.0f}!",
        "-modulate",
        f"{shade},100,100",
        "-background",
        "none",
        "-rotate",
        f"{angle:.1f}",
        ")",
        "-geometry",
        f"{x:+.0f}{y:+.0f}",
        "-composite",
    ]


def twig_cluster(
    tiles: list[Path],
    rng: random.Random,
    twigs: int,
    count: int,
    scale: float,
    spread: float,
    fan: float,
    out: Path,
) -> None:
    """Twigs fanned up from the bottom centre (the card's base), leaves along them."""
    base = (256.0, 506.0)
    lines: list[tuple[float, tuple[float, float]]] = []
    for index in range(twigs):
        angle = -fan + 2 * fan * index / max(twigs - 1, 1) + rng.uniform(-8, 8)
        length = rng.uniform(300, 440) * (1 - 0.25 * abs(angle) / 90)
        t = math.radians(angle)
        end = (base[0] + length * math.sin(t), base[1] - length * math.cos(t))
        lines.append((angle, end))
    args = ["-size", "512x512", "xc:none", "-fill", "none", "-stroke", "#4b3b2a"]
    for _angle, (x1, y1) in lines:
        args += ["-strokewidth", "4", "-draw", f"line {base[0]},{base[1]} {x1:.1f},{y1:.1f}"]
    args += ["-stroke", "none"]
    w: float
    h: float
    for _ in range(count):
        angle, (x1, y1) = lines[rng.randrange(len(lines))]
        along = rng.uniform(0.18, 1.0)
        point = (base[0] + (x1 - base[0]) * along, base[1] + (y1 - base[1]) * along)
        leaf_angle = angle + rng.choice((-1, 1)) * rng.uniform(20, spread)
        tile = tiles[rng.randrange(len(tiles))]
        w, h = size(tile)
        k = scale * rng.uniform(0.8, 1.2)
        w, h = w * k, h * k
        x, y = place(point, w, h, (0, h / 2), leaf_angle)
        args += sprite(tile, w, h, leaf_angle, x, y, rng.randint(78, 108))
    run(*args, str(out))


def spray_branch(tiles: list[Path], rng: random.Random, count: int, fan: float, out: Path) -> None:
    """Conifer sprays along a branch from the left centre (base) to the right (tip)."""
    args = ["-size", "512x512", "xc:none", "-stroke", "#5a4630", "-strokewidth", "5"]
    args += ["-draw", "line 0,256 440,262", "-stroke", "none"]
    w: float
    h: float
    for index in range(count):
        along = index / max(count - 1, 1)
        point = (10 + 300 * along, 256 + rng.uniform(-5, 5))
        angle = rng.uniform(-fan, fan) * (1 - 0.6 * along)
        tile = tiles[rng.randrange(len(tiles))]
        w, h = size(tile)
        k = rng.uniform(190, 250) * (1.25 - 0.55 * along) / w
        w, h = w * k, h * k
        x, y = place(point, w, h, (-w / 2, 0), angle)
        args += sprite(tile, w, h, angle, x, y, rng.randint(80, 105), flop=True)
    run(*args, str(out))


def bark(out: Path, seed: int) -> None:
    run(
        "-size",
        "512x700",
        "-seed",
        str(seed),
        "xc:gray50",
        "+noise",
        "Gaussian",
        "-colorspace",
        "gray",
        "-motion-blur",
        "0x24+90",
        "-gravity",
        "center",
        "-crop",
        "512x512+0+0",
        "+repage",
        "-auto-level",
        "-level",
        "10%,90%",
        "-fill",
        "white",
        "-colorize",
        "35%",
        "-alpha",
        "set",
        str(out),
    )


# How ImageMagick writes an atlas: the colours in quality 82, the alpha exactly.
WEBP = (
    *("-define", "webp:exact=true"),
    *("-define", "webp:alpha-quality=100"),
    *("-quality", "82"),
)


def atlas(cells: list[Path], bleed: str, out: Path) -> None:
    run(
        "(",
        str(cells[0]),
        str(cells[1]),
        "+append",
        ")",
        "(",
        str(cells[2]),
        str(cells[3]),
        "+append",
        ")",
        "-append",
        "-background",
        bleed,
        "-alpha",
        "background",
        *WEBP,
        str(out),
    )


# Pixels (with any alpha) that a piece needs to stay. The sprays have 49,000 and more, the loose
# needles beside them at most 144.
MIN_PIECE = 1000


def chunks(data: bytes) -> dict[bytes, bytes]:
    """The parts of a WebP file by name, in their order."""
    parts: dict[bytes, bytes] = {}
    at = 12
    while at < len(data):
        size = int.from_bytes(data[at + 4 : at + 8], "little")
        parts[data[at : at + 4]] = data[at + 8 : at + 8 + size]
        at += 8 + size + size % 2
    return parts


def with_alpha_of(picture: bytes, other: bytes) -> bytes:
    """The picture with the alpha of the other one; its colours stay as they are in the file."""
    parts = chunks(picture) | {b"ALPH": chunks(other)[b"ALPH"]}
    body = b"".join(
        kind + len(part).to_bytes(4, "little") + part + bytes(len(part) % 2)
        for kind, part in parts.items()
    )
    return b"RIFF" + (4 + len(body)).to_bytes(4, "little") + b"WEBP" + body


def drop_loose_pieces(path: Path, work: Path) -> None:
    """Makes small pieces that touch nothing else clear: loose needles beside the sprays."""
    kept, cleaned = work / "kept.png", work / "cleaned.webp"
    mask = ["-alpha", "extract", "-threshold", "0"]
    join = ["-define", f"connected-components:area-threshold={MIN_PIECE}"]
    join += ["-define", "connected-components:mean-color=true", "-connected-components", "8"]
    run(str(path), *mask, *join, str(kept))
    alpha = ["(", "+clone", "-alpha", "extract", str(kept), "-compose", "Darken", "-composite", ")"]
    run(str(path), *alpha, "-compose", "CopyOpacity", "-composite", *WEBP, str(cleaned))
    path.write_bytes(with_alpha_of(path.read_bytes(), cleaned.read_bytes()))


def build(source: Path, target: Path) -> None:
    """Writes broadleaf.webp and conifer.webp into target."""
    target.mkdir(parents=True, exist_ok=True)
    rng = random.Random(SEED)  # noqa: S311 - a fixed seed for repeatable art, not for security
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        beech = leaves(source, "024", "3x3", work)
        birch = leaves(source, "014", "3x2", work)
        sprays = leaves(source, "019", "1x3", work)

        twig_cluster(beech, rng, 5, 70, 0.16, 65, 55, work / "b0.png")
        twig_cluster(birch, rng, 5, 80, 0.12, 55, 50, work / "b1.png")
        twig_cluster(beech, rng, 7, 130, 0.15, 75, 60, work / "b2.png")
        bark(work / "bark_b.png", 7)
        atlas(
            [work / n for n in ("b0.png", "b1.png", "b2.png", "bark_b.png")],
            "#56702f",
            target / "broadleaf.webp",
        )

        spray_branch(sprays, rng, 9, 30, work / "c0.png")
        spray_branch(sprays, rng, 13, 40, work / "c1.png")
        spray_branch(sprays, rng, 20, 55, work / "c2.png")
        bark(work / "bark_c.png", 11)
        atlas(
            [work / n for n in ("c0.png", "c1.png", "c2.png", "bark_c.png")],
            "#2f4a28",
            target / "conifer.webp",
        )
        drop_loose_pieces(target / "conifer.webp", work)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--download", action="store_true", help="fetch the scans first")
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    options = parser.parse_args(argv)
    if options.download:
        download(options.source)
    build(options.source, options.output)


if __name__ == "__main__":
    main()
