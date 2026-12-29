# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for tools/cut_car_sounds.py with made-up engine ramps, and for the shipped sounds."""

import runpy
import sys
import wave
from pathlib import Path

import numpy as np
import pytest

from tools import cut_car_sounds as cut

ROOT = Path(__file__).resolve().parents[2]
SOUNDS = ROOT / cut.OUTPUT
#: The made-up firing frequency starts here and rises by this much per second, in Hz.
START_HZ, RISE = 40.0, 8.0
#: It reaches the target of the test loop, 1,800 rpm = 60 Hz, at 2.5 s.
RIDGE = ((0.0, START_HZ), (10.0, START_HZ + 10 * RISE))
LOOP = cut.Loop(1800, 18, "669622", 2.0)
#: Every shipped loop: the first part of its name, the cylinders of the engine, and the cut.
SHIPPED = [(name, *engine[:1], loop) for name, engine in cut.ENGINES.items() for loop in engine[1]]


def engine(seconds=10.0, noise=0.01):
    """An engine that speeds up: the firing line, two multiples of it and a little noise."""
    time = np.arange(int(seconds * cut.RATE)) / cut.RATE
    phase = 2 * np.pi * (START_HZ * time + RISE * time**2 / 2)
    hiss = np.random.default_rng(1).normal(0, noise, len(time))
    return 0.3 * np.sin(phase) + 0.1 * np.sin(2 * phase) + 0.1 * np.sin(12 * phase) + hiss


def tone(hz, seconds, rate):
    return 0.5 * np.sin(2 * np.pi * hz * np.arange(int(seconds * rate)) / rate)


def rms(samples):
    return float(np.sqrt(np.mean(samples**2)))


def decibel(ratio):
    return 20 * float(np.log10(ratio))


def test_finds_a_line_near_the_guess():
    samples = tone(47.3, 3, cut.RATE) + tone(95, 3, cut.RATE)
    assert cut.line_hz(samples[:16000], cut.RATE, 45) == pytest.approx(47.3, abs=0.1)


def test_follows_the_rise_of_the_engine_speed():
    times, found = cut.track(engine(), cut.RATE, 2.0, 2.0, RIDGE)
    assert (times[0], times[1] - times[0]) == (2.0, pytest.approx(cut.FINE))
    assert times[-1] == pytest.approx(4.0, abs=0.11)
    assert found == pytest.approx(START_HZ + RISE * times, rel=0.006)


def test_follows_a_speed_that_stops_rising():
    time = np.arange(6 * cut.RATE) / cut.RATE
    hz = np.where(time < 3, 40 + 8 * time, 64)
    samples = np.sin(2 * np.pi * np.cumsum(hz) / cut.RATE)
    ridge = ((0, 40), (3, 64), (6, 64))
    times, found = cut.follow(samples, cut.RATE, 1.5, ridge, 60.0, 2 * cut.RATE)
    flat = cut.flatten(samples, cut.RATE, 1.5, (times, found), 60.0, 2 * cut.RATE, 0.0)
    for part in np.array_split(flat, 4):
        assert cut.line_hz(part, cut.RATE, 60) == pytest.approx(60, abs=0.3)


def test_refuses_to_follow_past_the_recording():
    with pytest.raises(ValueError, match="ends before"):
        cut.track(engine(seconds=1), cut.RATE, 0.9, 1.0, RIDGE)


def test_flattens_a_rise_to_one_pitch():
    times = np.arange(2.0, 6.0, cut.FINE)
    speed = (times, START_HZ + RISE * times)
    flat = cut.flatten(engine(noise=0), cut.RATE, 2.0, speed, 60.0, 2 * cut.RATE, 0.0)
    assert len(flat) == 2 * cut.RATE
    for part in (flat[:16000], flat[24000:40000], flat[-16000:]):
        assert cut.line_hz(part, cut.RATE, 60) == pytest.approx(60, abs=0.15)


@pytest.mark.parametrize(("at", "until"), [(9.5, 12.0), (2.0, 2.5), (0.0, 4.0)])
def test_refuses_a_flattening_that_runs_past_the_recording(at, until):
    # The recording ends, the followed speed ends, or there is no sample before the first one.
    times = np.arange(at, until, cut.FINE)
    speed = (times, START_HZ + RISE * times)
    with pytest.raises(ValueError, match="ends before"):
        cut.flatten(engine(), cut.RATE, at, speed, 60.0, 2 * cut.RATE, 0.0)


def test_cross_fades_the_seam_at_an_even_level():
    hiss = np.random.default_rng(2).normal(0, 0.1, 20000)
    loop = cut.crossfade(hiss, 16000, 4000)
    assert len(loop) == 16000
    # The first sample continues the last one as the recording does.
    assert loop[0] == pytest.approx(hiss[16000])
    assert loop[4000:].tolist() == hiss[4000:16000].tolist()
    # Two unlike signals lose 3 dB in the middle of a plain straight fade.
    assert decibel(rms(loop[1000:3000]) / rms(hiss)) == pytest.approx(0, abs=0.5)
    alike = tone(100, 1, 20000)
    assert cut.crossfade(alike, 16000, 4000) == pytest.approx(alike[:16000], abs=1e-9)


def test_cross_fades_silence_to_silence():
    assert cut.crossfade(np.zeros(100), 80, 20).tolist() == [0.0] * 80


def test_weighs_the_level_as_the_ear_hears_it():
    # 0 dB at 1 kHz, about -30 dB at 50 Hz.
    assert cut.a_level(tone(1000, 1, 16000), 16000) == pytest.approx(0.5 / 2**0.5, rel=0.002)
    assert decibel(cut.a_level(tone(50, 1, 16000), 16000) / (0.5 / 2**0.5)) == pytest.approx(
        -30.3, abs=0.3
    )


@pytest.mark.parametrize("rate", [44100, 48000])
def test_loops_and_their_wrapped_ends_are_whole_samples_in_the_browser(rate):
    """The browser resamples to its own rate; only then is the seam exact there too."""
    assert cut.PAD * rate % cut.LOOP_RATE == 0
    for _, _, (rpm, cycles, *_) in SHIPPED:
        length = cut.loop_length(rpm, cycles)
        assert length * rate % cut.LOOP_RATE == 0
        # Still the wanted engine speed, within 1 %.
        assert cycles * 120 * cut.LOOP_RATE / length == pytest.approx(rpm, rel=0.01)


def test_a_loop_holds_whole_engine_cycles_at_its_speed():
    loop = cut.make_loop(engine(), cut.RATE, LOOP, RIDGE)
    # 18 engine cycles at 1,800 rpm are 1.2 s: two crankshaft turns each.
    assert len(loop) == 19200
    assert cut.a_level(loop, cut.LOOP_RATE) == pytest.approx(cut.LOOP_LEVEL, rel=1e-6)
    assert cut.pitch(loop, cut.LOOP_RATE, 60) == pytest.approx(60, abs=0.1)
    steps = np.abs(np.diff(loop))
    assert abs(loop[0] - loop[-1]) <= steps.max()
    # Every loop starts at the same place of its firing period, so that two of them add up.
    assert cut.line_phase(loop, cut.LOOP_RATE, 60) == pytest.approx(0, abs=0.02)


def test_a_six_cylinder_engine_fires_six_times_in_a_cycle():
    # 1,200 rpm = 60 Hz with six cylinders: 12 cycles of 0.1 s.
    loop = cut.make_loop(engine(), cut.RATE, cut.Loop(1200, 12, "", 2.0), RIDGE, cylinders=6)
    assert len(loop) == 19200
    assert cut.pitch(loop, cut.LOOP_RATE, 60) == pytest.approx(60, abs=0.1)


def test_a_loop_can_leave_out_a_whistle_above_its_engine():
    whistle = engine(noise=0) + tone(6000, 10, cut.RATE)
    loops = [
        cut.make_loop(whistle, cut.RATE, LOOP._replace(top=top), RIDGE) for top in (7600, 4500)
    ]
    high = [np.abs(np.fft.rfft(loop))[int(5000 * 1.2) :].max() for loop in loops]
    assert high[1] < 1e-6 * high[0]


def test_a_loop_can_have_less_bass():
    plain, thin = (
        cut.make_loop(engine(noise=0), cut.RATE, LOOP._replace(bass=bass), RIDGE)
        for bass in (0, 300)
    )
    # The firing line at 60 Hz falls by 14 dB against the line at 720 Hz, which falls by 0.7 dB.
    low, high = (
        cut.tone_level(thin, cut.LOOP_RATE, hz) / cut.tone_level(plain, cut.LOOP_RATE, hz)
        for hz in (60, 720)
    )
    assert decibel(low / high) == pytest.approx(-14.15 + 0.7, abs=0.1)


def test_follows_a_multiple_where_the_firing_line_itself_is_weak():
    """The idle of the small car: the fourth multiple is 20 dB above the firing line."""
    time = np.arange(4 * cut.RATE) / cut.RATE
    phase = 2 * np.pi * np.cumsum(26 + 1.0 * np.sin(2 * np.pi * 0.7 * time)) / cut.RATE
    # A hum beside the firing line leads the reading of the line astray.
    hum = 0.1 * np.sin(2 * np.pi * 27.5 * time)
    idle = 0.02 * np.sin(phase) + 0.3 * np.sin(4 * phase) + 0.1 * np.sin(40 * phase) + hum
    ridge = ((0, 26), (4, 26))

    def steady(line):
        loop = cut.make_loop(idle, cut.RATE, cut.Loop(780, 6, "", 1.0, line=line), ridge)
        quarters = [cut.line_hz(part, cut.LOOP_RATE, 104.3) for part in np.array_split(loop, 4)]
        return max(quarters) - min(quarters)

    assert steady(4) < 0.5
    assert steady(1) > 2


def test_a_loop_keeps_one_level_so_that_its_repeats_do_not_pulse():
    swell = 1 + 0.6 * np.sin(2 * np.pi * np.arange(10 * cut.RATE) / cut.RATE)
    loop = cut.make_loop(engine() * swell, cut.RATE, LOOP, RIDGE)
    short = [rms(part) for part in np.array_split(loop, 12)]
    # The recording swells by 12 dB; the loop by less than 1.5 dB.
    assert decibel(max(short) / min(short)) < 1.5


def swell(loop):
    """How far the loudness swings in a loop, in dB: the ear's level of each quarter second."""
    heard = cut.for_the_ear(loop, cut.LOOP_RATE) ** 2
    size = cut.LOOP_RATE // 4
    kernel = np.zeros(len(loop))
    kernel[:size] = np.hanning(size) / np.hanning(size).sum()
    power = np.fft.irfft(np.fft.rfft(heard) * np.fft.rfft(kernel), len(loop))
    return decibel(power.max() / power.min()) / 2


def test_a_loop_keeps_one_loudness_when_only_its_high_notes_swell():
    time = np.arange(10 * cut.RATE) / cut.RATE
    high = 0.1 * (1 + 0.6 * np.sin(2 * np.pi * time)) * np.sin(2 * np.pi * 2000 * time)
    # The bass is five times as strong, but the ear hears mostly the high note.
    loop = cut.make_loop(engine() + high, cut.RATE, LOOP, RIDGE)
    assert swell(loop) < 1.5


def test_no_note_comes_and_goes_in_a_loop_of_even_loudness():
    time = np.arange(cut.LOOP_RATE) / cut.LOOP_RATE
    low, high = np.sin(2 * np.pi * 400 * time), np.sin(2 * np.pi * 3000 * time)
    slow = 0.5 * np.sin(2 * np.pi * time)
    loop = 0.3 * (1 + slow) * low + 0.3 * (1 - slow) * high
    quarters = np.array_split(cut.even_bands(loop, cut.LOOP_RATE), 4)
    for hz in (400, 3000):
        levels = [cut.tone_level(part, cut.LOOP_RATE, hz) for part in quarters]
        # Before, each note swelled by 6 dB or more.
        assert decibel(max(levels) / min(levels)) < 1.5


def test_leaves_out_a_note_that_stays_while_the_engine_speed_changes():
    ring = tone(2000, 10, cut.RATE)
    sound = cut.still(engine() + 0.1 * ring, cut.RATE, (1.0, 9.0))
    assert decibel(cut.tone_level(sound, cut.RATE, 2000) / 0.05) < -20
    # The engine is as before.
    middle = slice(3 * cut.RATE, 7 * cut.RATE)
    assert rms(sound[middle] - engine()[middle]) < 0.1 * rms(engine()[middle])


def test_turns_a_loop_until_its_engine_cycle_agrees_with_the_one_below():
    def cycles(count, length, late):
        turns = 2 * np.pi * (count * np.arange(length) / length - late)
        return 0.3 * np.sin(4 * turns) + 0.2 * np.sin(6 * turns) + 0.2 * np.sin(40 * turns)

    below, loop = cycles(6, 9600, 0), cycles(10, 12800, 0.3)
    lined = cut.line_up(loop, 10, below, 6)
    assert np.sort(lined).tolist() == np.sort(loop).tolist()
    # One cycle has 1600 samples below and 1280 in the loop: compare every fifth and every fourth.
    agree = np.corrcoef(below[:1600:5], lined[:1280:4])[0, 1]
    assert np.corrcoef(below[:1600:5], loop[:1280:4])[0, 1] < 0.5
    assert agree > 0.99


def test_a_loop_that_would_clip_is_refused():
    spikes = engine()
    spikes[::4001] = 40
    with pytest.raises(ValueError, match="clips"):
        cut.make_loop(spikes, cut.RATE, LOOP, RIDGE)


def test_wraps_a_loop_with_its_own_ends():
    loop = np.arange(2000.0)
    padded = cut.wrap(loop, 3)
    assert padded[:4].tolist() == [1997, 1998, 1999, 0]
    assert padded[-4:].tolist() == [1999, 0, 1, 2]
    assert len(padded) == 2006


def test_cuts_a_lever_sound_short_mono_and_faded():
    stereo = np.stack([tone(400, 1, 44100), 0.5 * tone(400, 1, 44100)], axis=1)
    shot = cut.cut_shot(stereo, 0.1, 0.3)
    assert len(shot) == int(0.3 * cut.SHOT_RATE)
    assert (shot[0], shot[-1]) == (0, 0)
    assert np.abs(shot).max() == pytest.approx(cut.SHOT_PEAK)
    assert cut.line_hz(shot, cut.SHOT_RATE, 400) == pytest.approx(400, abs=2)
    # The end fades out, the middle keeps its level.
    assert rms(shot[-200:]) < 0.1 * rms(shot[2000:4000])


def test_refuses_a_lever_sound_that_is_too_short_or_silent():
    with pytest.raises(ValueError, match="shorter"):
        cut.cut_shot(np.zeros((4410, 2)), 0.0, 0.3)
    with pytest.raises(ValueError, match="silent"):
        cut.cut_shot(np.zeros((44100, 2)), 0.0, 0.3)


def test_cuts_the_release_of_the_turbo_from_above_the_engine():
    samples = tone(400, 1, cut.RATE) + 0.2 * tone(7000, 1, cut.RATE)
    shot = cut.cut_release(samples, 0.1, 0.3, 5000)
    assert len(shot) == round(0.3 * cut.SHOT_RATE)
    assert (shot[0], shot[-1]) == (0, 0)
    assert np.abs(shot).max() == pytest.approx(cut.SHOT_PEAK)
    # The engine is gone, the air keeps its pitch.
    lines = np.abs(np.fft.rfft(shot))
    assert lines[: int(4000 * 0.3)].max() < 0.01 * lines.max()
    assert cut.line_hz(shot, cut.SHOT_RATE, 7000) == pytest.approx(7000, abs=2)
    with pytest.raises(ValueError, match=r"shorter than 1\.2 s"):
        cut.cut_release(samples, 0.9, 0.3, 5000)


def write(path, samples, rate, channels=1, width=2):
    values = np.round(np.clip(samples, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as file:
        file.setnchannels(channels)
        file.setsampwidth(width)
        file.setframerate(rate)
        file.writeframes(values.tobytes())
    return path


def test_reads_mono_and_stereo_and_writes_mono(tmp_path):
    mono = write(tmp_path / "mono.wav", np.array([0, 0.5, -0.5]), 8000)
    assert cut.read_wav(mono, 8000).shape == (3, 1)
    assert cut.read_wav(mono, 8000)[:, 0].tolist() == pytest.approx([0, 0.5, -0.5], abs=1e-4)
    pair = write(tmp_path / "pair.wav", np.array([0.25, -0.25]), 8000, channels=2)
    assert cut.read_wav(pair, 8000).tolist() == [pytest.approx([0.25, -0.25], abs=1e-4)]
    cut.write_mono(tmp_path / "new" / "out.wav", np.array([0, 0.5, -0.5]), 8000)
    assert cut.read_wav(tmp_path / "new" / "out.wav", 8000)[:, 0].tolist() == pytest.approx(
        [0, 0.5, -0.5], abs=1e-4
    )


@pytest.mark.parametrize("shape", [{"rate": 44100}, {"channels": 4}, {"width": 4}])
def test_refuses_another_wav_format(tmp_path, shape):
    options = {"rate": 8000, **shape}
    path = write(tmp_path / "in.wav", np.zeros(8), **options)
    with pytest.raises(ValueError, match="needs a 16-bit WAV with 8000 Hz, see --help"):
        cut.read_wav(path, 8000)


def inputs(tmp_path):
    """A folder with a made-up engine, and one with two lever files."""
    recordings = tmp_path / "recordings"
    recordings.mkdir()
    for name in ("1.wav", "2.wav"):
        write(recordings / name, engine(), cut.RATE)
    folder = tmp_path / "ziph"
    folder.mkdir()
    knock = tone(300, 1, 44100) * np.exp(-np.arange(44100) / 4000)
    for name in ("gear01.wav", "handbrake.wav"):
        write(folder / name, np.repeat(knock, 2), 44100, channels=2)
    return [str(recordings), str(folder)]


def table(monkeypatch):
    """Cuts that fit the made-up files."""
    loops = LOOP._replace(recording="1"), cut.Loop(2400, 24, "2", 5.0)
    engines = {"engine": cut.Engine(4, loops)}
    monkeypatch.setattr(cut, "ENGINES", engines)
    monkeypatch.setattr(
        cut, "RECORDINGS", {"1": cut.Recording(4, RIDGE, (1.0, 9.0)), "2": cut.Recording(4, RIDGE)}
    )
    monkeypatch.setattr(cut, "RELEASE", ("release", "1", 5.0, 0.3, 1000.0))
    shots = (("gear-shift-1", "gear01.wav", 0, 0.3), ("handbrake", "handbrake.wav", 0, 0.5))
    monkeypatch.setattr(cut, "SHOTS", shots)


def test_main_writes_every_sound_and_says_what_it_did(tmp_path, capsys, monkeypatch):
    folders = inputs(tmp_path)
    table(monkeypatch)
    output = tmp_path / "out"
    cut.main([*folders, "--output", str(output)])
    assert sorted(path.name for path in output.iterdir()) == [
        "engine-1800.wav",
        "engine-2400.wav",
        "gear-shift-1.wav",
        "handbrake.wav",
        "release.wav",
    ]
    loop, above = (
        cut.read_wav(output / f"engine-{rpm}.wav", cut.LOOP_RATE)[cut.PAD : -cut.PAD, 0]
        for rpm in (1800, 2400)
    )
    assert len(loop) == 19200
    # Nothing to turn: the second loop is in step with the first one.
    turned = cut.line_up(above, 24, loop, 18)
    assert np.abs(turned - above).max() < 0.01
    printed = capsys.readouterr().out
    assert "engine-1800.wav: 1.2000 s, 1800.0 rpm, firing 60.0" in printed
    total = sum(path.stat().st_size for path in output.iterdir())
    assert "release.wav: 0.300 s from 1 at 5.0 s" in printed
    assert f"5 files, {total} bytes" in printed


def test_main_stops_with_the_reason(tmp_path, monkeypatch):
    folders = inputs(tmp_path)
    table(monkeypatch)
    write(tmp_path / "recordings" / "1.wav", engine(seconds=1), cut.RATE)
    with pytest.raises(SystemExit, match="ends before"):
        cut.main([*folders, "--output", str(tmp_path / "out")])


def test_script_help_says_how_to_decode_the_recording(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["cut_car_sounds.py", "--help"])
    with pytest.raises(SystemExit) as stop:
        runpy.run_path(cut.__file__, run_name="__main__")
    assert stop.value.code == 0
    assert "-ac 1 -ar 32000" in capsys.readouterr().out


def test_the_tables_fit_the_recordings():
    for _, cylinders, loop in SHIPPED:
        recording = cut.RECORDINGS[loop.recording]
        # Whole cycles of the recorded engine too, so its uneven strokes meet at the seam.
        assert cylinders * loop.cycles % recording.cylinders == 0
        assert recording.ridge[0][0] <= loop.at < recording.ridge[-1][0]
    used = {loop.recording for _, _, loop in SHIPPED}
    assert used == set(cut.RECORDINGS)
    assert cut.RELEASE[1] in used


@pytest.mark.parametrize(("name", "cylinders", "loop"), SHIPPED)
def test_a_shipped_loop_is_seamless_and_at_its_speed(name, cylinders, loop):
    """REQ-042: whole engine cycles, wrapped with their own ends, and no click at the seam."""
    padded = cut.read_wav(SOUNDS / f"{name}-{loop.rpm}.wav", cut.LOOP_RATE)[:, 0]
    inner = padded[cut.PAD : -cut.PAD]
    assert len(inner) == cut.loop_length(loop.rpm, loop.cycles)
    assert padded.tolist() == cut.wrap(inner, cut.PAD).tolist()
    hz = cylinders * loop.cycles * cut.LOOP_RATE / len(inner)
    assert cut.pitch(inner, cut.LOOP_RATE, hz) == pytest.approx(hz, rel=0.004)
    assert decibel(cut.a_level(inner, cut.LOOP_RATE) / cut.LOOP_LEVEL) == pytest.approx(0, abs=0.05)
    # The loudness swings by less than the ear notices in an engine.
    assert swell(inner) < 1
    steps = np.abs(np.diff(inner))
    assert abs(inner[0] - inner[-1]) <= np.quantile(steps, 0.999)


def test_the_shipped_sounds_are_small():
    """REQ-042: the car of the start has at most 400 kB with the siren, all engines 700 kB."""
    levers = [f"{name}.wav" for name, _, _, _ in cut.SHOTS]
    engines = {
        name: [f"{name}-{loop.rpm}.wav" for loop in loops]
        for name, (_, loops) in cut.ENGINES.items()
    }

    def size(names):
        return sum((SOUNDS / name).stat().st_size for name in names)

    assert size([*engines["engine"], *levers, "police-siren.wav"]) <= 400_000
    every = [name for names in engines.values() for name in names]
    assert len(every) == 22
    assert size([*every, "sports-release.wav"]) <= 700_000
