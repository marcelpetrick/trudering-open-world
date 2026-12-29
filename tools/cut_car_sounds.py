#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Cut the engine loops and the gear lever sounds of the vehicles (REQ-042).

The engines come from recordings of cars, a van and a bus that speed up, idle or roll. For each loop
the script flattens a short part to one engine speed, cuts whole engine cycles and cross-fades the
seam. Decode the recordings and unpack the lever sounds into empty folders first:

    ffmpeg -i 669622.mp3 -ac 1 -ar 32000 -c:a pcm_s16le recordings/669622.wav
    unzip all-in-one_0.zip -d ziph
    python3 tools/cut_car_sounds.py recordings ziph

Do the first line for each number in RECORDINGS: it is the number of the sound on freesound.org. It
is done when it prints one line for each file and the total size. The sources, the authors and the
licences of the shipped sounds are in docs/assets.md.
"""

import argparse
import sys
import wave
from collections.abc import Sequence
from pathlib import Path
from typing import NamedTuple

import numpy as np
import numpy.typing as npt

type Samples = npt.NDArray[np.float64]
type Ridge = Sequence[tuple[float, float]]

OUTPUT = Path("web/public/sounds")
#: Sample rate of the decoded engine recording, of the loops and of the lever sounds.
RATE, LOOP_RATE, SHOT_RATE = 32000, 16000, 22050
#: The lever sounds are recorded at twice their shipped rate.
LEVER_RATE = 2 * SHOT_RATE


class Recording(NamedTuple):
    """An engine: how many cylinders fire in a cycle, and its firing frequency in Hz at seconds of
    the recording, read from the spectrogram."""

    cylinders: int
    ridge: Ridge
    #: Seconds in which the engine speed changes a lot. What keeps its pitch there is no sound of
    #: the engine but a ring of the metal around it: see still().
    changes: tuple[float, float] | None = None


RECORDINGS = {
    # The red car: a hard start, and the pull through the gears.
    "669622": Recording(4, ((0.0, 31), (1.3, 31), (1.5, 38))),
    "669623": Recording(
        4,
        (
            *((0.0, 31), (0.9, 31), (1.4, 44), (2.0, 58), (3.8, 130), (4.2, 85), (5.4, 103)),
            *((6.8, 143), (8.1, 185), (9.2, 214)),
        ),
        (0.9, 9.2),
    ),
    # The small car: idle, a rev that dies away, a steady roll, and the pull in two gears.
    "141240": Recording(
        4,
        (
            *((25.5, 78), (26.0, 52), (26.6, 30), (27.0, 26), (33.0, 26), (44.6, 122)),
            *((46.0, 146), (47.5, 170), (48.3, 180), (49.5, 196), (50.2, 140), (56.5, 112)),
            *((57.0, 82), (60.0, 83)),
        ),
        (33.0, 49.5),
    ),
    # The sports car: the idle of an eight, and the pull of a six with a turbo.
    "585215": Recording(8, ((0.0, 57), (7.9, 57))),
    "496171": Recording(
        6,
        (
            *((4.1, 214), (5.0, 130), (6.0, 165), (7.1, 222), (7.9, 158), (9.3, 185)),
            *((10.5, 208), (11.3, 155), (22.8, 283), (24.0, 350), (25.0, 400), (25.5, 415)),
        ),
    ),
    # The diesel of a van: idle and one rev.
    "819018": Recording(
        4,
        (
            *((1.5, 40), (2.4, 30), (13.4, 29), (15.0, 110), (15.5, 143), (16.0, 130)),
            *((17.0, 100), (17.6, 81), (18.4, 68), (19.0, 56), (20.1, 39)),
        ),
        (13.6, 21.0),
    ),
    # The diesel of a bus that pulls away.
    "831721": Recording(
        6,
        (
            *((0.0, 34), (1.0, 35.5), (2.7, 32.5), (3.0, 38), (3.4, 48), (3.9, 63)),
            *((4.5, 82), (5.0, 94), (5.5, 76), (6.2, 86), (6.7, 94)),
        ),
    ),
}

#: The highest frequency of a loop in Hz, just below half of LOOP_RATE.
TOP = 7600.0


class Loop(NamedTuple):
    """One loop: its engine speed in rpm, its engine cycles, and where it is cut."""

    rpm: int
    cycles: int
    recording: str
    at: float
    #: The highest frequency in Hz, and the corner below which the bass gets thinner.
    top: float = TOP
    bass: float = 0
    #: The multiple of the firing frequency that the script follows: the strongest one.
    line: int = 1


class Engine(NamedTuple):
    """The loops of one kind of engine, from idle up. Its cylinders give the engine speed."""

    cylinders: int
    loops: tuple[Loop, ...]


#: By the first part of the file names. The turbo of the sports car whistles from 4.5 kHz up and
#: glides, so its loops end there; above 6,000 rpm it whistles higher than a loop reaches.
ENGINES = {
    "engine": Engine(
        4,
        (
            Loop(930, 7, "669622", 0.1),
            Loop(1800, 13, "669623", 1.55),
            Loop(2700, 20, "669623", 4.3),
            Loop(4050, 30, "669623", 6.4),
            Loop(5250, 40, "669623", 7.6),
            Loop(6250, 46, "669623", 8.35),
        ),
    ),
    "small-engine": Engine(
        4,
        (
            Loop(780, 6, "141240", 27.6, bass=300, line=4),
            Loop(1450, 10, "141240", 25.55, bass=150),
            Loop(2450, 18, "141240", 58.0, bass=150),
            Loop(4000, 28, "141240", 45.0, bass=150),
            Loop(5700, 42, "141240", 48.4, bass=150),
        ),
    ),
    "sports-engine": Engine(
        6,
        (
            # 48 strokes: six cycles of the eight, as many as eight cycles of the six.
            Loop(1140, 8, "585215", 3.2, bass=600),
            Loop(2800, 20, "496171", 4.95, top=4500),
            Loop(4000, 28, "496171", 9.7, top=4500),
            Loop(6900, 50, "496171", 23.6),
        ),
    ),
    # The microphone lay under the exhaust, so the bass covers the clatter of the diesel.
    "diesel-engine": Engine(
        4,
        (
            Loop(850, 6, "819018", 6.0, bass=1600, line=3),
            Loop(1450, 10, "819018", 19.1, bass=1600),
            Loop(2200, 16, "819018", 17.6, bass=1600),
            Loop(4200, 30, "819018", 15.3, bass=1600),
        ),
    ),
    "bus-engine": Engine(
        6,
        (
            Loop(690, 5, "831721", 0.4),
            Loop(1080, 7, "831721", 3.1),
            Loop(1800, 13, "831721", 5.75),
        ),
    ),
}
#: The turbo of the sports car lets off its air: our name, the recording, the start and the length
#: in seconds, and the lowest frequency in Hz, above the engine.
RELEASE = ("sports-release", "496171", 25.5, 0.35, 5000.0)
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
#: The rings of the metal: their lowest frequency, and the width of the band each is compared to.
RINGS_FROM, RING_HERTZ = 300, 480
#: Seconds of the cross-fade at the seam.
FADE = 0.1
#: A loop's level is measured over this many seconds, and this share of each swell is taken out.
EVEN_SECONDS, EVENNESS = 0.12, 0.9
#: The bands for it: the middle of the lowest one in Hz, and their number, a quarter octave apart.
LOWEST_BAND, BANDS = 250, 20
#: So many places of an engine cycle are tried to line up two loops.
TURNS = 4096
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


def still(samples: Samples, rate: int, changes: tuple[float, float]) -> Samples:
    """The recording without its rings: the notes that stay while the engine speed changes.

    A loop is flattened to one engine speed, so such a note would glide in it, and jump back at each
    repeat.
    """
    size = rate // 4
    part = samples[int(changes[0] * rate) : int(changes[1] * rate)]
    starts = range(0, len(part) - size, size // 4)
    if not starts:
        raise ValueError(f"the recording ends before {changes[1]} s")
    spectra = [np.abs(np.fft.rfft(part[at : at + size] * np.hanning(size))) for at in starts]
    usual = np.median(spectra, axis=0) + 1e-12
    # The level around each frequency, over RING_HERTZ. A bin is rate / size = 4 Hz wide.
    half = RING_HERTZ * size // rate // 2
    around = np.pad(usual, half, mode="edge")
    level = np.median(np.lib.stride_tricks.sliding_window_view(around, 2 * half + 1), axis=1)
    hertz = np.arange(len(usual)) * rate / size
    quieter = np.where(hertz > RINGS_FROM, np.minimum(1, level / usual), 1)
    spectrum = np.fft.rfft(samples)
    where = np.arange(len(spectrum)) * rate / len(samples)
    result: Samples = np.fft.irfft(spectrum * np.interp(where, hertz, quieter), len(samples))
    return result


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


def tone_level(loop: Samples, rate: int, hz: float) -> float:
    """How strong the line of `hz` is in a loop that holds whole periods of it."""
    turns = np.exp(-2j * np.pi * hz * np.arange(len(loop)) / rate)
    return float(2 * np.abs(np.mean(loop * turns)))


def _band(loop: Samples, low: float, top: float, bass: float) -> Samples:
    """Half the sample rate, only from `low` to `top` Hz. The loop stays periodic.

    What lies below `bass` Hz gets quieter by 6 dB for each octave.
    """
    size = len(loop) // 2
    spectrum = np.fft.rfft(loop)[: size // 2 + 1]
    hz = np.arange(len(spectrum)) * RATE / len(loop)
    rise = np.clip((hz - 0.6 * low) / (0.4 * low), 0, 1)
    fall = np.clip((top - hz) / 600, 0, 1)
    if bass > 0:
        rise = rise * hz / np.hypot(hz, bass)
    result: Samples = np.fft.irfft(spectrum * rise * fall, size) / 2
    return result


def for_the_ear(loop: Samples, rate: int) -> Samples:
    """The loop with each frequency as loud as the ear hears it (A-weighted, 0 dB at 1 kHz)."""
    squared = np.fft.rfftfreq(len(loop), 1 / rate) ** 2
    weight = (12194**2 * squared**2) / (
        (squared + 20.6**2)
        * np.sqrt((squared + 107.7**2) * (squared + 737.9**2))
        * (squared + 12194**2)
    )
    result: Samples = np.fft.irfft(np.fft.rfft(loop) * weight * 10 ** (2 / 20), len(loop))
    return result


def a_level(loop: Samples, rate: int) -> float:
    """The A-weighted level (RMS) of a loop: how loud it is for the ear."""
    return float(np.sqrt(np.mean(for_the_ear(loop, rate) ** 2)))


def even(loop: Samples, rate: int) -> Samples:
    """The loop with its slow swells taken out: they would pulse at each repeat."""
    window = int(EVEN_SECONDS * rate)
    # The mean power around each sample, round the loop, so that the result stays periodic.
    kernel = np.zeros(len(loop))
    kernel[:window] = np.hanning(window) / np.hanning(window).sum()
    kernel = np.roll(kernel, -(window // 2))
    heard = for_the_ear(loop, rate) ** 2
    power = np.fft.irfft(np.fft.rfft(heard) * np.fft.rfft(kernel), len(loop))
    swell = np.sqrt(np.maximum(power, 0.01 * np.mean(heard) + 1e-30))
    result: Samples = loop * (np.mean(swell) / swell) ** EVENNESS
    return result


def even_bands(loop: Samples, rate: int) -> Samples:
    """The loop with the swells of each quarter octave taken out: no note comes and goes."""
    spectrum = np.fft.rfft(loop)
    hertz = np.arange(len(spectrum)) * rate / len(loop)
    place = np.clip(4 * np.log2(np.maximum(hertz, 1) / LOWEST_BAND), 0, BANDS - 1)
    parts = (
        np.fft.irfft(spectrum * np.maximum(0, 1 - np.abs(place - band)), len(loop))
        for band in range(BANDS)
    )
    return even(np.sum([even(part, rate) for part in parts], axis=0), rate)


def line_up(loop: Samples, cycles: int, below: Samples, below_cycles: int) -> Samples:
    """The loop, turned round its seam until its engine cycle agrees best with that of `below`.

    The game plays both together at one engine speed while it fades from one to the other. Notes
    that agree add up; notes that do not would cancel out, and the engine would get quieter.
    """
    # What repeats in each cycle, by the number of its waves in a cycle, as the ear hears it.
    ours, theirs = (
        np.fft.rfft(for_the_ear(each, LOOP_RATE))[::count]
        for each, count in ((loop, cycles), (below, below_cycles))
    )
    waves = min(len(ours), len(theirs), TURNS // 2)
    agree = np.fft.irfft(theirs[:waves] * np.conj(ours[:waves]), TURNS)
    turn = int(agree.argmax()) / TURNS
    result: Samples = np.roll(loop, round(turn * len(loop) / cycles))
    return result


def loop_length(rpm: int, cycles: int) -> int:
    """Samples at LOOP_RATE of `cycles` engine cycles at about `rpm`."""
    return WHOLE * round(cycles * 120 * LOOP_RATE / rpm / WHOLE)


def make_loop(samples: Samples, rate: int, cut: Loop, ridge: Ridge, cylinders: int = 4) -> Samples:
    """A seamless loop of whole engine cycles at about the engine speed of `cut`, at LOOP_RATE.

    Each cylinder fires once in a cycle (two turns of the crankshaft). The exact engine speed of
    the loop follows from its length.
    """
    length = 2 * loop_length(cut.rpm, cut.cycles)
    hz = cylinders * cut.cycles * rate / length
    count = length + int(FADE * rate)
    multiple = [(time, cut.line * found) for time, found in ridge]
    times, found = follow(samples, rate, cut.at, multiple, cut.line * hz, count)
    speed = times, found / cut.line
    flat = flatten(samples, rate, cut.at, speed, hz, count, 0.0)
    offset = -line_phase(flat[:length], rate, hz) % 1
    flat = flatten(samples, rate, cut.at, speed, hz, count, offset)
    band = _band(crossfade(flat, length, count - length), max(20.0, 0.6 * hz), cut.top, cut.bass)
    loop = even_bands(band, LOOP_RATE)
    loop *= LOOP_LEVEL / a_level(loop, LOOP_RATE)
    if np.abs(loop).max() > 0.99:
        raise ValueError(f"the loop at {cut.rpm} rpm clips")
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
    return _shape_shot(np.fft.irfft(np.fft.rfft(part)[: count // 4 + 1], count // 2) / 2, start)


def cut_release(samples: Samples, start: float, seconds: float, low: float) -> Samples:
    """A short sound at SHOT_RATE from a recording at RATE, only from `low` Hz up."""
    first, count = int(start * RATE), int(seconds * RATE)
    part = samples[first : first + count]
    if len(part) < count:
        raise ValueError(f"the recording is shorter than {start + seconds} s")
    size = round(seconds * SHOT_RATE)
    spectrum = np.fft.rfft(part)[: size // 2 + 1]
    hz = np.arange(len(spectrum)) / seconds
    rise = np.clip((hz - 0.9 * low) / (0.1 * low), 0, 1)
    return _shape_shot(np.fft.irfft(spectrum * rise, size) * size / count, start)


def _shape_shot(shot: Samples, start: float) -> Samples:
    """Soft ends, and the loudest sample at SHOT_PEAK."""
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
    parser.add_argument("recordings", type=Path, help="the folder with the decoded recordings")
    parser.add_argument("levers", type=Path, help="the folder with the unpacked lever sounds")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    options = parser.parse_args(argv)
    written: list[Path] = []
    heard: dict[str, Samples] = {}

    def recording(name: str) -> Samples:
        if name not in heard:
            heard[name] = read_wav(options.recordings / f"{name}.wav", RATE)[:, 0]
            changes = RECORDINGS[name].changes
            if changes:
                heard[name] = still(heard[name], RATE, changes)
        return heard[name]

    try:
        for engine, (cylinders, loops) in ENGINES.items():
            below: tuple[Samples, int] | None = None
            for cut in loops:
                ridge = RECORDINGS[cut.recording].ridge
                loop = make_loop(recording(cut.recording), RATE, cut, ridge, cylinders)
                if below:
                    loop = line_up(loop, cut.cycles, *below)
                below = loop, cut.cycles
                path = options.output / f"{engine}-{cut.rpm}.wav"
                write_wav(path, wrap(loop, PAD), LOOP_RATE)
                written.append(path)
                steps = np.abs(np.diff(loop))
                hz = cylinders * cut.cycles * LOOP_RATE / len(loop)
                print(
                    f"{path}: {len(loop) / LOOP_RATE:.4f} s, {120 / cylinders * hz:.1f} rpm, "
                    f"firing {pitch(loop, LOOP_RATE, hz):.2f} Hz for {hz:.2f} Hz, step at the "
                    f"seam {abs(loop[0] - loop[-1]):.4f} of at most {steps.max():.4f}"
                )
        name, source, start, seconds, low = RELEASE
        path = options.output / f"{name}.wav"
        shot = cut_release(recording(source), start, seconds, low)
        write_wav(path, shot, SHOT_RATE)
        written.append(path)
        print(f"{path}: {len(shot) / SHOT_RATE:.3f} s from {source} at {start} s")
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
