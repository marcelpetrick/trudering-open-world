# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for tools/cut_siren_loop.py with made-up two-tone signals, and for the shipped loop."""

import runpy
import sys
import wave
from pathlib import Path

import numpy as np
import pytest

from tools import cut_siren_loop as siren

ROOT = Path(__file__).resolve().parents[2]
RATE = siren.RATE
#: One period of the made-up siren: 0.7 s of 440 Hz, then 0.76 s of 585 Hz.
PERIOD = 32193


def two_tones(seconds=8.0):
    """A siren that repeats exactly after PERIOD samples."""
    time = np.arange(PERIOD) / RATE
    tone = np.where(time < 0.7, np.sin(880 * np.pi * time), np.sin(1170 * np.pi * time))
    return 0.5 * tone[np.arange(int(seconds * RATE)) % PERIOD]


def write(path, samples, rate=RATE, channels=1, width=2):
    with wave.open(str(path), "wb") as file:
        file.setnchannels(channels)
        file.setsampwidth(width)
        file.setframerate(rate)
        file.writeframes(np.round(samples * 32767).astype("<i2").tobytes())
    return path


def level(samples):
    return float(np.sqrt(np.mean(samples**2)))


def test_finds_the_exact_period_in_the_clean_part():
    noise = np.random.default_rng(1).normal(0, 0.3, 8 * RATE)
    # The first 3 s are noisy, as the fade-in of a recording is.
    noise[3 * RATE :] = 0
    start, period, match = siren.find_period(two_tones() + noise)
    assert period == PERIOD
    assert start >= 3 * RATE
    assert match == pytest.approx(1, abs=1e-6)


def test_refuses_a_recording_that_does_not_repeat():
    noise = np.random.default_rng(2).normal(0, 0.3, 8 * RATE)
    with pytest.raises(ValueError, match=r"no clean period: the best match is 0\.\d\d, below 0\.9"):
        siren.find_period(noise)


def test_refuses_a_recording_that_is_too_short():
    with pytest.raises(ValueError, match=r"the recording is shorter than 3\.4 s"):
        siren.find_period(two_tones(3.3))


def test_refuses_silence():
    with pytest.raises(ValueError, match=r"the best match is 0\.00"):
        siren.find_period(np.zeros(8 * RATE))


def test_the_loop_fades_from_the_next_period_into_this_one():
    samples = np.arange(100.0)
    loop = siren.cut_loop(samples, 10, 50, 4)
    assert len(loop) == 50
    # The first sample follows the last one in the recording: 59, then 60.
    assert loop[-1] == 59
    assert loop[:5].tolist() == [60, 48.5, 37, 25.5, 14]
    # The recording itself stays as it is.
    assert samples[10] == 10


def test_the_loop_repeats_without_a_step_or_a_dip():
    # The second period is a little quieter, as in a real recording.
    samples = two_tones() * np.linspace(1, 0.9, 8 * RATE)
    loop = siren.cut_loop(samples, RATE // 4, PERIOD)
    wrapped = np.concatenate([loop[-RATE // 20 :], loop[: RATE // 20]])
    assert np.abs(np.diff(wrapped)).max() <= np.abs(np.diff(samples)).max() * 1.01
    assert level(wrapped) == pytest.approx(level(samples[: RATE // 10]), rel=0.03)


def test_reads_16_bit_mono_and_writes_it_back(tmp_path):
    path = write(tmp_path / "in.wav", np.array([0, 0.5, -1, 1]))
    samples = siren.read_mono(path)
    assert samples.tolist() == pytest.approx([0, 0.5, -1, 1], abs=1e-4)
    siren.write_mono(tmp_path / "new" / "out.wav", samples)
    assert (tmp_path / "new" / "out.wav").read_bytes() == path.read_bytes()


@pytest.mark.parametrize("shape", [{"rate": 44100}, {"channels": 2}, {"width": 4}])
def test_refuses_another_wav_format(tmp_path, shape):
    path = write(tmp_path / "in.wav", np.zeros(8), **shape)
    with pytest.raises(ValueError, match="needs a mono 16-bit WAV with 22050 Hz, see --help"):
        siren.read_mono(path)


def test_main_writes_the_loop_and_says_what_it_did(tmp_path, capsys):
    source = write(tmp_path / "in.wav", two_tones())
    output = tmp_path / "loop.wav"
    siren.main([str(source), "--output", str(output)])
    assert len(siren.read_mono(output)) == PERIOD
    assert f"{PERIOD} samples (1.4600 s)" in capsys.readouterr().out


def test_main_stops_with_the_reason(tmp_path):
    source = write(tmp_path / "in.wav", np.zeros(8 * RATE))
    with pytest.raises(SystemExit, match="no clean period"):
        siren.main([str(source), "--output", str(tmp_path / "loop.wav")])
    assert not (tmp_path / "loop.wav").exists()


def test_script_help_says_how_to_decode_the_recording(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["cut_siren_loop.py", "--help"])
    with pytest.raises(SystemExit) as stop:
        runpy.run_path(siren.__file__, run_name="__main__")
    assert stop.value.code == 0
    assert "ffmpeg -i WWS_Policecarsiren.ogg -ac 1 -ar 22050" in capsys.readouterr().out


def test_the_shipped_siren_is_one_seamless_period():
    """REQ-051: mono, 22,050 Hz, 16-bit (read_mono checks it), and no click at the seam."""
    loop = siren.read_mono(ROOT / siren.OUTPUT)
    assert len(loop) == 32275
    inside = np.abs(np.diff(loop)).max()
    assert abs(loop[0] - loop[-1]) <= inside
    seam = np.concatenate([loop[-RATE // 20 :], loop[: RATE // 20]])
    assert level(seam) == pytest.approx(level(loop), rel=0.15)
    # The two tones take turns: the loop begins and ends in one, the other is in the middle.
    tenth, middle = RATE // 10, len(loop) // 2
    strongest = []
    for part in (loop[: 2 * tenth], loop[middle - tenth : middle + tenth], loop[-2 * tenth :]):
        spectrum = np.abs(np.fft.rfft(part * np.hanning(len(part))))
        strongest.append(int(spectrum.argmax()) * RATE / len(part))
    first, other, last = strongest
    assert abs(first - last) <= 10
    assert abs(first - other) > 100
