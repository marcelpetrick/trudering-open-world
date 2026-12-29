# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for tools/make_voice_line.py and for the shipped line of the driver who smokes (REQ-088).

They need none of the three programs: a stand-in writes what each of them would write.
"""

import hashlib
import math
import runpy
import subprocess
import sys
import wave
from itertools import pairwise
from pathlib import Path

import pytest

from tools import make_voice_line as line

ROOT = Path(__file__).resolve().parents[2]
PIPER = "/a/folder/bin/piper"


def tone(hertz: float, seconds: float, loud: float = 0.5, rate: int = line.RATE) -> line.Samples:
    return [loud * math.sin(2 * math.pi * hertz * at / rate) for at in range(round(seconds * rate))]


def strength(samples: line.Samples, hertz: float) -> float:
    """How strong one note is in a sound at line.RATE."""
    turns = [2 * math.pi * hertz * at / line.RATE for at in range(len(samples))]
    one = sum(value * math.cos(turn) for value, turn in zip(samples, turns, strict=True))
    two = sum(value * math.sin(turn) for value, turn in zip(samples, turns, strict=True))
    return 2 * math.hypot(one, two) / len(samples)


@pytest.fixture
def start(monkeypatch, tmp_path):
    """The options that name Piper and a stand-in for its voice."""
    model = tmp_path / "voice.onnx"
    model.write_bytes(b"voice")
    monkeypatch.setattr(line, "MODEL", hashlib.sha256(b"voice").hexdigest())
    return ["--piper", PIPER, "--model", str(model)]


def programs(monkeypatch, seconds: float = 1.6) -> list[list[str]]:
    """Stand-ins for the three programs. Returns the commands that the tool gives."""
    commands: list[list[str]] = []

    def run(command, **options):
        commands.append(list(command))
        assert options == {"check": True, "capture_output": True, "text": True}
        if command[0] == PIPER:
            text = Path(command[command.index("-i") + 1]).read_text(encoding="utf-8")
            assert text == "[[ˈeːɾstmɑːl ˈeːnə rˈɔxən.]]\n"  # noqa: RUF001
            silence = [0.0] * 1000
            samples = [*silence, *tone(100, seconds / line.LARGER), *silence]
            line.write_wav(Path(command[-1]), samples, line.RATE)
        elif command[0] == "rubberband":
            Path(command[-1]).write_bytes(Path(command[-2]).read_bytes())
        else:
            samples = line.read_wav(Path(command[command.index("-i") + 1]))
            count = len(samples) * line.SHIPPED_RATE // line.RATE
            every = [samples[at * line.RATE // line.SHIPPED_RATE] for at in range(count)]
            line.write_wav(Path(command[-1]), every, line.SHIPPED_RATE)

    monkeypatch.setattr(subprocess, "run", run)
    return commands


def test_the_tool_writes_a_sigh_and_the_words(monkeypatch, tmp_path, capsys, start):
    commands = programs(monkeypatch)
    output = tmp_path / "line.wav"
    line.main([*start, "--output", str(output)])
    assert [command[0] for command in commands] == [PIPER, "rubberband", "ffmpeg"]
    assert commands[0][1:3] == ["-m", str(tmp_path / "voice.onnx")]
    # No noise: chance has no part, and the same versions make the same file.
    assert commands[0][5:11] == [
        *("--length-scale", "1.9", "--noise-scale", "0", "--noise-w-scale", "0"),
    ]
    with wave.open(str(output), "rb") as file:
        assert (file.getnchannels(), file.getsampwidth(), file.getframerate()) == (1, 2, 16000)
    samples = line.read_wav(output)
    assert len(samples) / line.SHIPPED_RATE == pytest.approx(line.SIGH + 1.6, abs=0.01)
    assert max(map(abs, samples)) == pytest.approx(line.PEAK, abs=0.001)
    assert samples[0] == samples[-1] == 0
    # The sigh is much quieter than the words after it.
    begin = round(line.SIGH * line.SHIPPED_RATE)
    air, words = line.level(samples[:begin]), line.level(samples[begin:])
    assert 0.05 * words < air < 0.2 * words
    assert capsys.readouterr().out == f"{output}: 2.06 s, {output.stat().st_size} bytes\n"


def test_another_voice_file_is_refused(tmp_path, start):
    (tmp_path / "voice.onnx").write_bytes(b"another voice")
    with pytest.raises(SystemExit, match=r"voice\.onnx is not the voice of this line$"):
        line.main(start)


@pytest.mark.parametrize(("seconds", "found"), [(1.0, "1.46"), (1.9, "2.36")])
def test_a_line_that_does_not_fit_its_bubble_is_not_written(
    monkeypatch, tmp_path, start, seconds, found
):
    programs(monkeypatch, seconds)
    output = tmp_path / "line.wav"
    with pytest.raises(SystemExit, match=f"^{found} s is not between 1.6 s and 2.24 s$"):
        line.main([*start, "--output", str(output)])
    assert not output.exists()


def test_a_file_that_is_too_big_is_refused(monkeypatch, tmp_path, start):
    programs(monkeypatch)
    monkeypatch.setattr(line, "MOST_BYTES", 1000)
    with pytest.raises(SystemExit, match=r"^more than 1000 bytes$"):
        line.main([*start, "--output", str(tmp_path / "line.wav")])


def test_a_program_that_is_missing_or_fails_is_named(monkeypatch):
    with pytest.raises(SystemExit, match=r"^no-such-program-here is not installed$"):
        line.run("no-such-program-here")

    def fail(command, **_):
        raise subprocess.CalledProcessError(1, command, stderr="no such file\n")

    monkeypatch.setattr(subprocess, "run", fail)
    with pytest.raises(SystemExit, match=r"^rubberband failed: no such file$"):
        line.run("rubberband")


def test_silence_has_nothing_to_trim():
    assert line.trim([0.0, 0.001, 0.0]) == []
    assert line.trim([0.0, 0.5, 0.0, -0.5, 0.0]) == [0.5, 0.0, -0.5]


def test_a_larger_mouth_sounds_deeper_and_slower():
    old = line.enlarge(tone(500, 0.5), 1.25)
    assert len(old) == pytest.approx(0.625 * line.RATE, abs=2)
    assert strength(old, 400) == pytest.approx(0.5, rel=0.02)
    assert strength(old, 500) < 0.01
    assert line.enlarge([0.0, 1.0, 0.0], 2) == [0.0, 0.5, 1.0, 0.5]


def test_the_voice_gets_rough_and_breathy_to_its_end():
    voice = tone(100, 1)
    old = line.weather(voice)
    assert len(old) == len(voice)
    # The note stays, and the noise around it grows.
    assert strength(old, 100) == pytest.approx(0.5, rel=0.05)
    noise = [new - value for new, value in zip(old, voice, strict=True)]
    third = len(noise) // 3
    assert line.level(noise[-third:]) > 1.3 * line.level(noise[:third]) > 0.01


def test_the_pitch_falls_and_trembles_a_little():
    rows = [row.split(" ") for row in line.pitch_map(line.RATE).splitlines()]
    assert [int(at) for at, _ in rows] == list(range(0, line.RATE, 220))
    shifts = [float(shift) for _, shift in rows]
    assert sum(shifts[:20]) / 20 > sum(shifts[-20:]) / 20 + 0.5
    assert all(abs(one - two) < 0.2 for one, two in pairwise(shifts))
    assert max(abs(shift + line.LOWER) for shift in shifts) <= line.FALL + 2 * line.TREMBLE


def test_a_note_of_the_mouth_rings_and_others_do_not():
    noise = [a + b for a, b in zip(tone(560, 0.5), tone(3000, 0.5), strict=True)]
    ring = line.resonate(noise, 560, 180)
    assert strength(ring, 560) > 20 * strength(ring, 3000)


def test_the_tool_runs_as_a_module(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["make_voice_line.py", "--help"])
    with pytest.raises(SystemExit, match="0"):
        runpy.run_path(str(ROOT / "tools/make_voice_line.py"), run_name="__main__")
    assert "python3 -m tools.make_voice_line" in capsys.readouterr().out


def test_the_shipped_line_is_short_small_and_clean():
    """Any recording that takes its place must pass this too (docs/assets.md)."""
    path = ROOT / "web/public/sounds/driver-smoke.wav"
    assert path.stat().st_size <= line.MOST_BYTES
    with wave.open(str(path), "rb") as file:
        assert (file.getnchannels(), file.getsampwidth()) == (1, 2)
        rate = file.getframerate()
        assert 16000 <= rate <= 22050
        assert line.SHORTEST <= file.getnframes() / rate <= line.LONGEST
    samples = line.read_wav(path)
    # Loud enough, never clipped, and no click at either end.
    assert 0.5 < max(map(abs, samples)) < 0.95
    assert 0.08 < line.level(samples) < 0.2
    edge = rate // 500
    assert max(map(abs, samples[:edge] + samples[-edge:])) < 0.02
