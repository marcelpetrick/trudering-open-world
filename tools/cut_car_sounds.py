#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Cut the engine loops and the gear lever sounds of the car (REQ-042).

The engine comes from a recording of a car that speeds up and holds some engine speeds. The script
flattens a short part of it to one engine speed, cuts whole engine cycles and cross-fades the seam.
Decode the recording and unpack the lever sounds into an empty folder first:

    ffmpeg -i 669622_5672786-hq.mp3 -ac 1 -ar 32000 -c:a pcm_s16le engine.wav
    unzip all-in-one_0.zip -d ziph
    python3 tools/cut_car_sounds.py engine.wav ziph

It is done when it prints one line for each file and the total size. The sources, the authors and
the licences of the shipped sounds are in docs/assets.md.
"""

import argparse
import sys
import wave
from collections.abc import Sequence
from pathlib import Path

import numpy as np
import numpy.typing as npt

type Samples = npt.NDArray[np.float64]
type Ridge = Sequence[tuple[float, float]]

OUTPUT = Path("web/public/sounds")
#: Sample rate of the decoded engine recording, of the loops and of the lever sounds.
RATE, LOOP_RATE, SHOT_RATE = 32000, 16000, 22050
#: The lever sounds are recorded at twice their shipped rate.
LEVER_RATE = 2 * SHOT_RATE
#: The loops: engine speed in rpm, engine cycles in the loop, and the second of the recording.
LOOPS = (
    (930, 7, 0.1),
    (1800, 15, 2.0),
    (2700, 23, 2.9),
    (4050, 34, 8.25),
    (5250, 44, 12.05),
)
#: The firing frequency in Hz at seconds of the recording, read from its spectrogram.
RIDGE: Ridge = (
    (0.0, 31),
    (1.3, 31),
    (1.5, 38),
    (1.8, 48),
    (2.1, 60),
    (2.4, 61),
    (2.7, 78),
    (3.0, 88),
    (3.5, 105),
    (3.9, 108),
    (4.4, 140),
    (8.2, 137),
    (9.8, 133),
    (12.0, 175),
    (13.4, 176),
)
#: The lever sounds: our name, the file in the archive, the start and the length in seconds.
SHOTS = (
    ("gear-shift-1", "gear01.wav", 0.13, 0.32),
    ("gear-shift-2", "gear07.wav", 0.22, 0.32),
    ("gear-shift-3", "gear10.wav", 0.23, 0.32),
    ("gear-shift-4", "gear11.wav", 0.22, 0.32),
    ("handbrake", "handbrake.wav", 0.04, 0.48),
)
#: Each loop has this A-weighted level (RMS), so that a cross-fade between two of them keeps
#: the loudness.
LOOP_LEVEL = 0.08
#: Highest sample of a lever sound.
SHOT_PEAK = 0.7
#: A loop's length is a multiple of this many samples: then it is a whole number of samples also
#: at 44.1 and 48 kHz, to which the browser resamples it, and the seam stays exact.
WHOLE = 160
#: Samples of its other end before and after a loop. The browser plays the middle, so its
#: resampling never sees an edge at the seam.
PAD = 3 * WHOLE
#: Seconds of the cross-fade at the seam.
FADE = 0.1
#: A loop's level is measured over this many seconds, and this share of each swell is taken out.
EVEN_SECONDS, EVENNESS = 0.12, 0.9
#: Seconds between two readings of the engine speed, and the least length of one reading.
STEP, WINDOW = 0.1, 0.25
#: Seconds between two points of the followed engine speed.
FINE = 0.001
FULL_SCALE = 32768


def read_wav(path: Path, rate: int) -> Samples:
    """The samples of a 16-bit WAV with `rate`, mono or stereo, one column per channel."""
    with wave.open(str(path), "rb") as file:
        channels = file.getnchannels()
        if channels > 2 or (file.getsampwidth(), file.getframerate()) != (2, rate):
            raise ValueError(f"{path} needs a 16-bit WAV with {rate} Hz, see --help")
        frames = file.readframes(file.getnframes())
    values = np.frombuffer(frames, "<i2").astype(np.float64) / FULL_SCALE
    return values.reshape(-1, channels)


def write_wav(path: Path, samples: Samples, rate: int) -> None:
    """Write samples from -1 to 1 as a mono 16-bit WAV."""
    path.parent.mkdir(parents=True, exist_ok=True)
    values = np.clip(np.round(samples * FULL_SCALE), -FULL_SCALE, FULL_SCALE - 1)
    with wave.open(str(path), "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(rate)
        file.writeframes(values.astype("<i2").tobytes())


def line_hz(samples: Samples, rate: int, guess: float) -> float:
    """The strongest frequency within 8 % of the guess, in Hz."""
    size = 1 << 19
    spectrum = np.log(np.abs(np.fft.rfft(samples * np.hanning(len(samples)), size)) + 1e-12)
    low, high = int(0.92 * guess * size / rate), int(1.08 * guess * size / rate) + 1
    top = low + int(spectrum[low:high].argmax())
    left, middle, right = spectrum[top - 1 : top + 2]
    bend = left - 2 * middle + right
    shift = 0.5 * (left - right) / bend if bend < 0 else 0.0
    return float((top + shift) * rate / size)


def line_phase(samples: Samples, rate: int, hz: float) -> float:
    """Where the line of `hz` stands at the first sample, in periods from -0.5 to 0.5."""
    turns = np.exp(-2j * np.pi * hz * np.arange(len(samples)) / rate)
    return float(np.angle(np.sum(samples * turns)) / (2 * np.pi))


def pitch(loop: Samples, rate: int, guess: float) -> float:
    """The firing frequency of a loop as it plays: repeated, in Hz."""
    return line_hz(np.tile(loop, 8), rate, guess)


def track(
    samples: Samples, rate: int, at: float, seconds: float, ridge: Ridge
) -> tuple[Samples, Samples]:
    """Times and firing frequencies from `at` on: a smooth curve through short readings."""
    times, found = [], []
    points = np.array(ridge)
    for time in np.arange(at, at + seconds + STEP, STEP):
        guess = float(np.interp(time, points[:, 0], points[:, 1]))
        half = max(WINDOW, 10 / guess) / 2
        piece = samples[max(0, int((time - half) * rate)) : int((time + half) * rate)]
        if len(piece) > rate * half:
            times.append(time)
            found.append(line_hz(piece, rate, guess))
    if len(times) < 4:
        raise ValueError(f"the recording ends before {at + seconds:.1f} s")
    x, y = np.array(times), np.array(found)
    near = np.ones(len(x), dtype=bool)
    # A reading of the noise beside the line falls far from the curve: fit again without those.
    for _ in range(2):
        curve = np.polynomial.Polynomial.fit(x[near], y[near], 3)
        near = np.abs(y - curve(x)) <= 0.04 * y
        near[:] = near if near.sum() >= 4 else True
    fine = np.arange(x[0], x[-1], FINE)
    return fine, curve(fine)


def flatten(
    samples: Samples,
    rate: int,
    at: float,
    speed: tuple[Samples, Samples],
    hz: float,
    count: int,
    offset: float,
) -> Samples:
    """`count` samples at the constant firing frequency `hz`, from a part that changes speed.

    `speed` holds times of the recording and the frequency at each, from `at` on. `offset` starts
    this many firing periods later.
    """
    times, found = speed
    # How often the engine has fired at each of the times.
    fired = np.concatenate([[0], np.cumsum((found[1:] + found[:-1]) / 2 * np.diff(times))])
    fired -= np.interp(at, times, fired)
    periods = hz * np.arange(count) / rate + offset
    if periods[-1] > fired[-1]:
        raise ValueError(f"the recording ends before the loop at {at} s is complete")
    where = np.interp(periods, fired, times) * rate
    if where.min() < 1 or where.max() >= len(samples) - 2:
        raise ValueError(f"the recording ends before the loop at {at} s is complete")
    index = where.astype(int)
    part = where - index
    a, b, c, d = (samples[index + step] for step in (-1, 0, 1, 2))
    # Catmull-Rom cubic between b and c.
    result: Samples = b + 0.5 * part * (
        c - a + part * (2 * a - 5 * b + 4 * c - d + part * (3 * (b - c) + d - a))
    )
    return result


def follow(
    samples: Samples, rate: int, at: float, ridge: Ridge, hz: float, count: int
) -> tuple[Samples, Samples]:
    """The firing frequency of the part that gives `count` samples at `hz`, corrected twice."""
    points = np.array(ridge)
    # Long enough also where the recording runs slower than the loop.
    lowest = float(np.interp(at, points[:, 0], points[:, 1]))
    times, found = track(samples, rate, at, count / rate * max(1.0, hz / lowest) + 0.2, ridge)
    # Read the pitch of four parts of the result and correct the curve by what they miss.
    for _ in range(2):
        flat = flatten(samples, rate, at, (times, found), hz, count, 0.0)
        ratios = [line_hz(part, rate, hz) / hz for part in np.array_split(flat, 4)]
        fired = np.cumsum(found) * FINE
        middle = (np.arange(4) + 0.5) / 4 * count / rate * hz
        where = np.interp(middle, fired - np.interp(at, times, fired), times)
        found = found * np.interp(times, where, ratios)
    return times, found


def crossfade(signal: Samples, length: int, fade: int) -> Samples:
    """The first `length` samples, whose start fades from what follows their end.

    So the step from the last sample back to the first is a step of the signal. The fade keeps
    the level: it allows for how alike the two parts are.
    """
    loop = signal[:length].copy()
    head, tail = signal[:fade], signal[length : length + fade]
    energy = np.sqrt(np.sum(head**2) * np.sum(tail**2))
    alike = max(0.0, float(np.sum(head * tail) / energy)) if energy > 0 else 0.0
    share = np.arange(fade) / fade
    norm = np.sqrt((1 - share) ** 2 + share**2 + 2 * share * (1 - share) * alike)
    loop[:fade] = ((1 - share) * tail + share * head) / norm
    return loop


def _band(loop: Samples, low: float) -> Samples:
    """Half the sample rate, without what lies below `low` Hz. The loop stays periodic."""
    size = len(loop) // 2
    spectrum = np.fft.rfft(loop)[: size // 2 + 1]
    hz = np.arange(len(spectrum)) * RATE / len(loop)
    rise = np.clip((hz - 0.6 * low) / (0.4 * low), 0, 1)
    fall = np.clip((7600 - hz) / 600, 0, 1)
    result: Samples = np.fft.irfft(spectrum * rise * fall, size) / 2
    return result


def even(loop: Samples, rate: int) -> Samples:
    """The loop with its slow swells taken out: they would pulse at each repeat."""
    window = int(EVEN_SECONDS * rate)
    # The mean power around each sample, round the loop, so that the result stays periodic.
    kernel = np.zeros(len(loop))
    kernel[:window] = np.hanning(window) / np.hanning(window).sum()
    kernel = np.roll(kernel, -(window // 2))
    power = np.fft.irfft(np.fft.rfft(loop**2) * np.fft.rfft(kernel), len(loop))
    swell = np.sqrt(np.maximum(power, 0.01 * np.mean(loop**2)))
    result: Samples = loop * (np.mean(swell) / swell) ** EVENNESS
    return result


def a_level(loop: Samples, rate: int) -> float:
    """The A-weighted level (RMS) of a loop: how loud it is for the ear."""
    squared = np.fft.rfftfreq(len(loop), 1 / rate) ** 2
    weight = (12194**2 * squared**2) / (
        (squared + 20.6**2)
        * np.sqrt((squared + 107.7**2) * (squared + 737.9**2))
        * (squared + 12194**2)
    )
    # 0 dB at 1 kHz.
    weighted = np.fft.irfft(np.fft.rfft(loop) * weight * 10 ** (2 / 20), len(loop))
    return float(np.sqrt(np.mean(weighted**2)))


def loop_length(rpm: int, cycles: int) -> int:
    """Samples at LOOP_RATE of `cycles` engine cycles at about `rpm`."""
    return WHOLE * round(cycles * 120 * LOOP_RATE / rpm / WHOLE)


def make_loop(
    samples: Samples, rate: int, rpm: int, cycles: int, at: float, ridge: Ridge
) -> Samples:
    """A seamless loop of `cycles` engine cycles at about `rpm`, at LOOP_RATE.

    A four-cylinder engine fires four times in a cycle (two turns of the crankshaft). The exact
    engine speed of the loop follows from its length.
    """
    length = 2 * loop_length(rpm, cycles)
    hz = 4 * cycles * rate / length
    count = length + int(FADE * rate)
    speed = follow(samples, rate, at, ridge, hz, count)
    flat = flatten(samples, rate, at, speed, hz, count, 0.0)
    offset = -line_phase(flat[:length], rate, hz) % 1
    flat = flatten(samples, rate, at, speed, hz, count, offset)
    loop = even(_band(crossfade(flat, length, count - length), max(20.0, 0.6 * hz)), LOOP_RATE)
    loop *= LOOP_LEVEL / a_level(loop, LOOP_RATE)
    if np.abs(loop).max() > 0.99:
        raise ValueError(f"the loop at {rpm} rpm clips")
    return loop


def wrap(loop: Samples, pad: int) -> Samples:
    """The loop with its last `pad` samples before it and its first ones after it."""
    return np.concatenate([loop[-pad:], loop, loop[:pad]])


def cut_shot(samples: Samples, start: float, seconds: float) -> Samples:
    """A short mono sound at SHOT_RATE from a recording at twice that rate, faded at both ends."""
    first, count = int(start * LEVER_RATE), int(seconds * LEVER_RATE) // 2 * 2
    part = samples[first : first + count].mean(axis=1)
    if len(part) < count:
        raise ValueError(f"the recording is shorter than {start + seconds} s")
    shot: Samples = np.fft.irfft(np.fft.rfft(part)[: count // 4 + 1], count // 2) / 2
    attack, release = int(0.002 * SHOT_RATE), int(0.35 * len(shot))
    shot[:attack] *= np.arange(attack) / attack
    shot[-release:] *= np.cos(np.linspace(0, np.pi / 2, release)) ** 2
    shot[-1] = 0
    peak = np.abs(shot).max()
    if peak < 1e-4:
        raise ValueError(f"the recording is silent at {start} s")
    result: Samples = shot * (SHOT_PEAK / peak)
    return result


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("engine", type=Path, help="the decoded engine recording")
    parser.add_argument("levers", type=Path, help="the folder with the unpacked lever sounds")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    options = parser.parse_args(argv)
    written: list[Path] = []
    try:
        engine = read_wav(options.engine, RATE)[:, 0]
        for rpm, cycles, at in LOOPS:
            loop = make_loop(engine, RATE, rpm, cycles, at, RIDGE)
            path = options.output / f"engine-{rpm}.wav"
            write_wav(path, wrap(loop, PAD), LOOP_RATE)
            written.append(path)
            steps = np.abs(np.diff(loop))
            hz = 4 * cycles * LOOP_RATE / len(loop)
            print(
                f"{path}: {len(loop) / LOOP_RATE:.4f} s, {30 * hz:.1f} rpm, firing "
                f"{pitch(loop, LOOP_RATE, hz):.2f} Hz for {hz:.2f} Hz, step at the "
                f"seam {abs(loop[0] - loop[-1]):.4f} of at most {steps.max():.4f}"
            )
        for name, file, start, seconds in SHOTS:
            shot = cut_shot(read_wav(options.levers / file, LEVER_RATE), start, seconds)
            path = options.output / f"{name}.wav"
            write_wav(path, shot, SHOT_RATE)
            written.append(path)
            print(f"{path}: {len(shot) / SHOT_RATE:.3f} s from {file} at {start} s")
    except ValueError as error:
        sys.exit(str(error))
    print(f"{len(written)} files, {sum(path.stat().st_size for path in written)} bytes")


if __name__ == "__main__":
    main()
