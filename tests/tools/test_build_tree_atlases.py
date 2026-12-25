# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for tools/build_tree_atlases.py (ImageMagick is a recorder, plus one real run)."""

import io
import runpy
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from tools import build_tree_atlases as atlases

# A pixel and its neighbours on both sides.
RING = (-1, 0, 1)


@pytest.fixture
def magick(monkeypatch):
    """Records every ImageMagick call; every image is 100 x 200 pixels."""
    calls = []
    monkeypatch.setattr(atlases, "run", lambda *args: calls.append(list(args)))
    monkeypatch.setattr(atlases, "size", lambda path: (100, 200))
    return calls


def test_place_without_rotation_puts_the_anchor_on_the_target():
    assert atlases.place((100, 100), 20, 10, (0, 5), 0) == pytest.approx((90, 90))


def test_place_with_a_quarter_turn_swaps_the_sides():
    assert atlases.place((100, 100), 20, 10, (0, 5), 90) == pytest.approx((100, 90))


def test_sprite_resizes_shades_and_rotates():
    args = atlases.sprite(Path("t.png"), 10.4, 20.6, 15, 3.2, -4.7, 90)
    assert args == [
        "(",
        "t.png",
        "-resize",
        "10x21!",
        "-modulate",
        "90,100,100",
        "-background",
        "none",
        "-rotate",
        "15.0",
        ")",
        "-geometry",
        "+3-5",
        "-composite",
    ]


def test_sprite_can_mirror():
    assert atlases.sprite(Path("t.png"), 1, 1, 0, 0, 0, 100, flop=True)[2] == "-flop"


def test_run_calls_magick(monkeypatch):
    seen = []
    monkeypatch.setattr(subprocess, "run", lambda command, check: seen.append((command, check)))
    atlases.run("a", "b")
    assert seen == [(["magick", "a", "b"], True)]


def test_size_reads_the_identify_output(monkeypatch):
    def fake(command, check, capture_output, text):
        assert command == ["magick", "identify", "-format", "%w %h", "x.png"]
        return subprocess.CompletedProcess(command, 0, stdout="12 34")

    monkeypatch.setattr(subprocess, "run", fake)
    assert atlases.size(Path("x.png")) == (12, 34)


def test_leaves_composes_colour_with_opacity_and_cuts_tiles(tmp_path, magick):
    for index in (1, 0):
        (tmp_path / f"024_tile_{index}.png").touch()
    tiles = atlases.leaves(Path("src"), "024", "3x3", tmp_path)
    assert tiles == [tmp_path / "024_tile_0.png", tmp_path / "024_tile_1.png"]
    compose, crop = magick
    assert compose[0] == "src/LeafSet024/LeafSet024_1K-JPG_Color.jpg"
    assert compose[1] == "src/LeafSet024/LeafSet024_1K-JPG_Opacity.jpg"
    assert compose[-1] == str(tmp_path / "024_rgba.png")
    assert crop[1:3] == ["-crop", "3x3@"]
    assert crop[-1] == str(tmp_path / "024_tile_%d.png")


def test_twig_cluster_draws_every_twig_and_leaf(magick):
    rng = atlases.random.Random(1)
    atlases.twig_cluster([Path("t.png")], rng, 5, 7, 0.16, 65, 55, Path("out.png"))
    (args,) = magick
    assert args[:2] == ["-size", "512x512"]
    assert sum(1 for a in args if a.startswith("line ")) == 5
    assert args.count("-composite") == 7
    assert args[-1] == "out.png"


def test_twig_cluster_with_one_twig_does_not_divide_by_zero(magick):
    rng = atlases.random.Random(1)
    atlases.twig_cluster([Path("t.png")], rng, 1, 1, 0.1, 50, 50, Path("out.png"))
    assert sum(1 for a in magick[0] if a.startswith("line ")) == 1


def test_spray_branch_mirrors_every_spray(magick):
    rng = atlases.random.Random(1)
    atlases.spray_branch([Path("t.png")], rng, 9, 30, Path("out.png"))
    (args,) = magick
    assert args.count("-composite") == 9
    assert args.count("-flop") == 9
    assert args[-1] == "out.png"


def test_spray_branch_with_one_spray(magick):
    rng = atlases.random.Random(1)
    atlases.spray_branch([Path("t.png")], rng, 1, 30, Path("out.png"))
    assert magick[0].count("-composite") == 1


def test_bark_uses_the_seed_and_writes_the_file(magick):
    atlases.bark(Path("bark.png"), 7)
    (args,) = magick
    assert args[args.index("-seed") + 1] == "7"
    assert args[-1] == "bark.png"


def test_atlas_joins_four_cells_into_a_webp(magick):
    cells = [Path(f"{n}.png") for n in "abcd"]
    atlases.atlas(cells, "#56702f", Path("out.webp"))
    (args,) = magick
    assert [a for a in args if a.endswith(".png")] == ["a.png", "b.png", "c.png", "d.png"]
    assert args[args.index("-background") + 1] == "#56702f"
    assert args[-1] == "out.webp"


def test_build_writes_both_atlases_and_is_repeatable(tmp_path, magick, monkeypatch):
    monkeypatch.setattr(atlases, "leaves", lambda *args: [Path("t.png")])
    cleaned = []
    monkeypatch.setattr(atlases, "drop_loose_pieces", lambda path, _: cleaned.append(path.name))
    atlases.build(Path("src"), tmp_path / "new" / "dir")
    assert cleaned == ["conifer.webp"]
    first = [list(c) for c in magick]
    outputs = [c[-1] for c in magick if c[-1].endswith(".webp")]
    assert outputs == [
        str(tmp_path / "new" / "dir" / "broadleaf.webp"),
        str(tmp_path / "new" / "dir" / "conifer.webp"),
    ]
    assert (tmp_path / "new" / "dir").is_dir()
    magick.clear()
    atlases.build(Path("src"), tmp_path / "new" / "dir")
    strip = lambda calls: [[a for a in c if "/" not in a] for c in calls]  # noqa: E731
    assert strip(magick) == strip(first)


def fake_zip(set_id):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for kind in ("Color", "Opacity", "Roughness"):
            archive.writestr(f"LeafSet{set_id}_1K-JPG_{kind}.jpg", f"{set_id}{kind}")
    return buffer.getvalue()


def test_download_keeps_only_colour_and_opacity(tmp_path, monkeypatch):
    urls = []

    class Response:
        def __init__(self, content):
            self.content = content

        def raise_for_status(self):
            urls.append("ok")

    def fake_get(url, timeout):
        urls.append(url)
        return Response(fake_zip(url.split("LeafSet")[1][:3]))

    monkeypatch.setattr(atlases.requests, "get", fake_get)
    atlases.download(tmp_path)
    assert [u for u in urls if u != "ok"] == [
        f"https://ambientcg.com/get?file=LeafSet{n}_1K-JPG.zip" for n in ("014", "019", "024")
    ]
    assert sorted(p.name for p in (tmp_path / "LeafSet019").iterdir()) == [
        "LeafSet019_1K-JPG_Color.jpg",
        "LeafSet019_1K-JPG_Opacity.jpg",
    ]
    assert (tmp_path / "LeafSet014" / "LeafSet014_1K-JPG_Color.jpg").read_bytes() == b"014Color"


def test_main_downloads_only_when_asked(tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr(atlases, "download", lambda source: seen.append(("download", source)))
    monkeypatch.setattr(atlases, "build", lambda s, t: seen.append(("build", s, t)))
    atlases.main(["--source", "a", "--output", "b"])
    atlases.main(["--download", "--source", "a", "--output", "b"])
    assert seen == [
        ("build", Path("a"), Path("b")),
        ("download", Path("a")),
        ("build", Path("a"), Path("b")),
    ]


def test_script_entry_point_prints_help(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["build_tree_atlases.py", "--help"])
    with pytest.raises(SystemExit) as stop:
        runpy.run_path(str(Path(atlases.__file__)), run_name="__main__")
    assert stop.value.code == 0
    assert "--download" in capsys.readouterr().out


def riff(*chunks):
    body = b"".join(
        kind + len(data).to_bytes(4, "little") + data + b"\0" * (len(data) % 2)
        for kind, data in chunks
    )
    return b"RIFF" + (4 + len(body)).to_bytes(4, "little") + b"WEBP" + body


def test_the_alpha_of_another_picture_replaces_only_that_part():
    picture = riff((b"VP8X", b"head"), (b"ALPH", b"old"), (b"VP8 ", b"colours"))
    other = riff((b"VP8X", b"HEAD"), (b"ALPH", b"newer"), (b"VP8 ", b"other"))
    assert atlases.with_alpha_of(picture, other) == riff(
        (b"VP8X", b"head"), (b"ALPH", b"newer"), (b"VP8 ", b"colours")
    )


def test_loose_pieces_change_only_the_alpha_of_the_file(tmp_path, monkeypatch):
    """Without ImageMagick, as in CI: what it is asked for, and what becomes of its answer."""
    path = tmp_path / "conifer.webp"
    path.write_bytes(riff((b"VP8X", b"head"), (b"ALPH", b"old"), (b"VP8 ", b"colours")))
    calls = []

    def fake(*args):
        calls.append(args)
        if args[-1].endswith(".webp"):
            Path(args[-1]).write_bytes(riff((b"ALPH", b"clean"), (b"VP8 ", b"other")))

    monkeypatch.setattr(atlases, "run", fake)
    atlases.drop_loose_pieces(path, tmp_path)
    find, clear = calls
    assert find[0] == clear[0] == str(path)
    assert f"connected-components:area-threshold={atlases.MIN_PIECE}" in find
    assert find[-1] in clear
    after = riff((b"VP8X", b"head"), (b"ALPH", b"clean"), (b"VP8 ", b"colours"))
    assert path.read_bytes() == after


@pytest.mark.skipif(shutil.which("magick") is None, reason="ImageMagick is not installed")
def test_loose_pieces_go_and_every_other_pixel_stays(tmp_path):
    path = tmp_path / "atlas.webp"
    # A spray of 100 x 60 pixels with a half clear edge, a hole, and two loose needles beside it.
    drawn = np.full((256, 256, 4), (48, 80, 32, 0), dtype=np.uint8)
    drawn[20:80, 20:120, 3] = 255
    drawn[20:80, 120:122, 3] = 128
    drawn[40:44, 60:64, 3] = 0
    drawn[100:102, 150:159, 3] = 128
    drawn[102, 152, 3] = 1
    drawn[120:122, 40:44, 3] = 255
    Image.fromarray(drawn).save(tmp_path / "drawn.png")
    atlases.run(str(tmp_path / "drawn.png"), *atlases.WEBP, str(path))
    before = np.asarray(Image.open(path).convert("RGBA"))
    colours = atlases.chunks(path.read_bytes())[b"VP8 "]
    assert before[100, 150, 3] == 128
    assert before[120, 40, 3] == 255

    atlases.drop_loose_pieces(path, tmp_path)

    after = np.asarray(Image.open(path).convert("RGBA"))
    expected = before.copy()
    expected[100:103, 150:159, 3] = 0
    expected[120:122, 40:44, 3] = 0
    assert np.array_equal(after, expected)
    assert after[41, 61, 3] == 0
    assert atlases.chunks(path.read_bytes())[b"VP8 "] == colours
    cleaned = path.read_bytes()
    atlases.drop_loose_pieces(path, tmp_path)
    assert path.read_bytes() == cleaned


def test_the_shipped_sprays_have_no_loose_needles():
    """REQ-024: single needles in the air beside a branch look like dirt in the picture."""
    alpha = np.asarray(Image.open(atlases.OUTPUT / "conifer.webp").getchannel("A"))
    # The bark fills the cell at the bottom right.
    for y, x in ((0, 0), (0, 512), (512, 0)):
        cell = alpha[y : y + 512, x : x + 512] > 0
        spray = np.zeros_like(cell)
        spray[256, 0] = cell[256, 0]
        while True:
            padded = np.pad(spray, 1)
            near = np.any([np.roll(padded, (i, j), (0, 1)) for i in RING for j in RING], axis=0)
            grown = near[1:-1, 1:-1] & cell
            if np.array_equal(grown, spray):
                break
            spray = grown
        assert spray.sum() > 40_000
        assert (cell & ~spray).sum() == 0


@pytest.mark.skipif(shutil.which("magick") is None, reason="ImageMagick is not installed")
def test_real_imagemagick_builds_two_1024_pixel_atlases(tmp_path):
    for set_id in atlases.SET_IDS:
        folder = tmp_path / "src" / f"LeafSet{set_id}"
        folder.mkdir(parents=True)
        base = folder / f"LeafSet{set_id}_1K-JPG"
        subprocess.run(
            ["magick", "-size", "256x256", "gradient:#305020-#80c060", f"{base}_Color.jpg"],
            check=True,
        )
        subprocess.run(
            ["magick", "-size", "256x256", "xc:black", "-fill", "white", "-draw",
             "circle 128,128 128,20", f"{base}_Opacity.jpg"],
            check=True,
        )  # fmt: skip
    atlases.build(tmp_path / "src", tmp_path / "out")
    for name in ("broadleaf", "conifer"):
        identify = subprocess.run(
            ["magick", "identify", "-format", "%w %h", str(tmp_path / "out" / f"{name}.webp")],
            check=True,
            capture_output=True,
            text=True,
        )
        assert identify.stdout == "1024 1024"
