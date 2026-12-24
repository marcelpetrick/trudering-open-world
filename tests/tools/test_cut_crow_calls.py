# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for tools/cut_crow_calls.py with made-up signals, and for the shipped sounds (REQ-070)."""

import re
import runpy
import sys
import wave
from pathlib import Path

import numpy as np
import pytest

from tools import cut_crow_calls as crows
from tools.cut_siren_loop import RATE, write_mono

ROOT = Path(__file__).resolve().parents[2]


def tone(hertz: float, seconds: float, level: float = 0.5) -> crows.Samples:
    return level * np.sin(2 * np.pi * hertz * np.arange(int(seconds * RATE)) / RATE)


def noise(seconds: float, level: float = 0.02) -> crows.Samples:
    return np.random.default_rng(1).normal(0, level, int(seconds * RATE))


def rms(samples: crows.Samples) -> float:
    return float(np.sqrt((samples**2).mean()))


def read_wav(path: Path) -> tuple[crows.Samples, int]:
    with wave.open(str(path), "rb") as file:
        assert (file.getnchannels(), file.getsampwidth()) == (1, 2)
        data = np.frombuffer(file.readframes(file.getnframes()), "<i2")
        return data / 32768, file.getframerate()


def test_the_high_pass_takes_the_traffic_and_leaves_the_bird():
    assert rms(crows.high_pass(tone(120, 1), 500)) < 0.001
    assert rms(crows.high_pass(tone(1500, 1), 500)) == pytest.approx(rms(tone(1500, 1)), rel=0.01)


def test_the_noise_goes_and_the_call_stays():
    background = noise(3)
    call = background.copy()
    call[RATE : 2 * RATE] += tone(1500, 1)
    clean = crows.without_noise(call, call)
    assert len(clean) == len(call)
    assert rms(clean[: RATE // 2]) < 0.35 * rms(background)
    middle = slice(RATE + 2000, 2 * RATE - 2000)
    assert rms(clean[middle]) == pytest.approx(rms(tone(1500, 1)), rel=0.05)


def test_a_call_is_trimmed_to_its_sound_with_silent_ends():
    samples = np.concatenate([np.zeros(RATE), tone(1000, 0.4), np.zeros(RATE)])
    piece = crows.trim(samples)
    assert len(piece) / RATE == pytest.approx(0.4 + 2 * crows.EDGE, abs=0.02)
    assert piece[0] == 0
    assert abs(piece[-1]) < 0.01


@pytest.mark.parametrize("rate", [crows.CALL_RATE, crows.FLOCK_RATE])
def test_the_sound_is_the_same_at_a_lower_rate(rate):
    result = crows.resample(tone(1000, 1) * np.hanning(RATE), rate)
    assert len(result) == rate
    assert int(np.abs(np.fft.rfft(result)).argmax()) == 1000
    assert result.max() == pytest.approx(0.5, abs=0.01)


def test_the_loop_goes_on_at_its_seam_with_the_same_loudness():
    samples = noise(4, 0.1)
    fade = RATE // 2
    result = crows.loop(samples, fade)
    assert len(result) == len(samples) - fade
    # The first sample is the one that follows the last one in the recording.
    assert result[0] == samples[len(result)]
    assert rms(result[:fade]) == pytest.approx(0.1, rel=0.05)


def test_the_calls_stand_in_a_row_with_silence_between_them():
    row, places = crows.join([np.ones(1600), np.ones(3200)])
    assert places == [(0.03, 0.1), (pytest.approx(0.16), 0.2)]
    for start, length in places:
        begin, end = round(start * crows.CALL_RATE), round((start + length) * crows.CALL_RATE)
        assert row[begin:end].min() == 1
        assert row[begin - 1] == row[end] == 0


def test_a_short_recording_is_refused():
    with pytest.raises(ValueError, match=r"recording 67356 is shorter than 1.15 s"):
        crows.cut_piece(np.zeros(100), crows.CALLS[0])


@pytest.fixture
def decoded(tmp_path: Path) -> Path:
    for name in ("67356", "476693", "565911"):
        samples = noise(30, 0.01)
        for second in np.arange(0.5, 29, 0.75):
            at = int(second * RATE)
            samples[at : at + RATE // 4] += tone(1500, 0.25)
        write_mono(tmp_path / f"{name}.wav", samples)
    return tmp_path


def test_the_tool_writes_both_files_and_prints_where_the_calls_are(decoded, tmp_path, capsys):
    crows.main([str(decoded), "--output", str(tmp_path / "out")])
    printed = capsys.readouterr().out
    calls, rate = read_wav(tmp_path / "out" / "crow-calls.wav")
    assert rate == crows.CALL_RATE
    assert np.abs(calls).max() == pytest.approx(crows.CALL_PEAK, abs=0.001)
    assert printed.count("],  # ") == len(crows.CALLS)
    assert printed.endswith(" bytes together\n")
    background, rate = read_wav(tmp_path / "out" / "crow-flock.wav")
    assert rate == crows.FLOCK_RATE
    assert np.abs(background).max() == pytest.approx(crows.FLOCK_PEAK, abs=0.001)


def test_the_tool_stops_without_a_recording_and_with_too_many_bytes(decoded, tmp_path, monkeypatch):
    with pytest.raises(SystemExit, match="No such file"):
        crows.main([str(tmp_path / "nothing")])
    monkeypatch.setattr(crows, "MOST_BYTES", 1000)
    with pytest.raises(SystemExit, match="more than 1000 bytes"):
        crows.main([str(decoded), "--output", str(tmp_path / "out")])


def test_the_tool_runs_as_a_module(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["cut_crow_calls.py", "--help"])
    with pytest.raises(SystemExit, match="0"):
        runpy.run_path(str(ROOT / "tools/cut_crow_calls.py"), run_name="__main__")
    assert "ffmpeg -i 67356" in capsys.readouterr().out


def test_the_shipped_sounds_are_small_and_the_game_knows_where_each_call_is():
    folder = ROOT / "web/public/sounds"
    files = [folder / "crow-calls.wav", folder / "crow-flock.wav"]
    assert sum(file.stat().st_size for file in files) <= 200_000
    samples, rate = read_wav(files[0])
    source = (ROOT / "src/audio/crowCalls.ts").read_text(encoding="utf-8")
    table = source.split("CALL_PLACES", 1)[1].split("];", 1)[0]
    places = [(float(a), float(b)) for a, b in re.findall(r"\[(\d\.\d+), (\d\.\d+)\]", table)]
    assert len(places) == len(crows.CALLS) == 7
    for start, length in places:
        begin, end = round(start * rate), round((start + length) * rate)
        assert rms(samples[begin:end]) > 0.05
        for edge in (begin, end):
            assert np.abs(samples[edge - 40 : edge + 40]).max() < 0.05
    assert end + round(crows.GAP * rate) == pytest.approx(len(samples), abs=20)
