#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Cut one seamless two-tone period out of a siren recording (REQ-051).

The input is a mono 16-bit WAV with 22,050 Hz. Decode the recording with ffmpeg first:

    ffmpeg -i WWS_Policecarsiren.ogg -ac 1 -ar 22050 -c:a pcm_s16le siren.wav
    python3 tools/cut_siren_loop.py siren.wav

It is done when it prints the start and the length of the loop. The source, the author and the
licence of the shipped sound are in docs/assets.md.
"""

import argparse
import sys
import wave
from pathlib import Path

import numpy as np
import numpy.typing as npt

type Samples = npt.NDArray[np.float64]

RATE = 22050
OUTPUT = Path("web/public/sounds/police-siren.wav")
#: A two-tone siren repeats after this many seconds.
SHORTEST, LONGEST = 1.2, 1.7
#: Seconds between two places where a period may start.
START_STEP = 0.05
#: Two periods in a row must match at least this well (1 is equal).
CLEAN = 0.9
#: Seconds of the cross-fade at the seam.
FADE = 0.1
FULL_SCALE = 32768


def read_mono(path: Path) -> Samples:
    """The samples of a mono 16-bit WAV with RATE, from -1 to 1."""
    with wave.open(str(path), "rb") as file:
        if (file.getnchannels(), file.getsampwidth(), file.getframerate()) != (1, 2, RATE):
            raise ValueError(f"{path} needs a mono 16-bit WAV with {RATE} Hz, see --help")
        frames = file.readframes(file.getnframes())
    return np.frombuffer(frames, "<i2").astype(np.float64) / FULL_SCALE


def write_mono(path: Path, samples: Samples, rate: int = RATE) -> None:
    """Write samples from -1 to 1 as a mono 16-bit WAV."""
    path.parent.mkdir(parents=True, exist_ok=True)
    values = np.clip(np.round(samples * FULL_SCALE), -FULL_SCALE, FULL_SCALE - 1)
    with wave.open(str(path), "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(rate)
        file.writeframes(values.astype("<i2").tobytes())


def matches(samples: Samples, start: int) -> Samples:
    """How well LONGEST seconds from `start` match the same length `lag` samples later.

    Entry 0 is the lag of SHORTEST seconds. 1 is equal; silence matches nothing.
    """
    size = int(LONGEST * RATE)
    piece = samples[start : start + size]
    following = samples[start : start + 2 * size]
    # Correlation through the spectrum: the same sums as one product per lag, but much faster.
    spectrum = np.fft.rfft(following, 4 * size) * np.conj(np.fft.rfft(piece, 4 * size))
    products = np.fft.irfft(spectrum, 4 * size)[: size + 1]
    energy = np.concatenate([[0.0], np.cumsum(following**2)])
    norms = np.sqrt(energy[size] * (energy[size:] - energy[: size + 1]))
    result: Samples = np.divide(products, norms, out=np.zeros(size + 1), where=norms > 0)
    return result[int(SHORTEST * RATE) :]


def find_period(samples: Samples) -> tuple[int, int, float]:
    """Start and length of the period that repeats best, in samples, and how well it matches."""
    last = len(samples) - 2 * int(LONGEST * RATE)
    if last < 0:
        raise ValueError(f"the recording is shorter than {2 * LONGEST} s")
    best = (0, 0, 0.0)
    for start in range(0, last + 1, int(START_STEP * RATE)):
        found = matches(samples, start)
        lag = int(found.argmax())
        if found[lag] > best[2]:
            best = (start, lag + int(SHORTEST * RATE), float(found[lag]))
    if best[2] < CLEAN:
        raise ValueError(f"no clean period: the best match is {best[2]:.2f}, below {CLEAN}")
    return best


def cut_loop(samples: Samples, start: int, period: int, fade: int = int(FADE * RATE)) -> Samples:
    """One period whose first samples fade from what follows it in the recording.

    So the step from the last sample back to the first is a step of the recording. Both sides of
    the fade are nearly equal, so a straight fade keeps the level.
    """
    loop = samples[start : start + period].copy()
    share = np.arange(fade) / fade
    following = samples[start + period : start + period + fade]
    loop[:fade] = (1 - share) * following + share * loop[:fade]
    return loop


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("source", type=Path, help="the decoded recording")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    options = parser.parse_args(argv)
    try:
        samples = read_mono(options.source)
        start, period, match = find_period(samples)
    except ValueError as error:
        sys.exit(str(error))
    write_mono(options.output, cut_loop(samples, start, period))
    print(
        f"{options.output}: from {start / RATE:.2f} s, {period} samples ({period / RATE:.4f} s), "
        f"match {match:.3f}"
    )


if __name__ == "__main__":
    main()
