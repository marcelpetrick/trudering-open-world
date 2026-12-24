#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Cut the calls and the quiet background of the crows out of three recordings (REQ-070).

The inputs are mono 16-bit WAV files with 22,050 Hz. Decode the recordings with ffmpeg first, each
one to the number of its page on Freesound:

    ffmpeg -i 67356_706955-hq.mp3 -ac 1 -ar 22050 -c:a pcm_s16le decoded/67356.wav
    ffmpeg -i 476693_3902754-hq.mp3 -ac 1 -ar 22050 -c:a pcm_s16le decoded/476693.wav
    ffmpeg -i 565911_6371307-hq.mp3 -ac 1 -ar 22050 -c:a pcm_s16le decoded/565911.wav
    python3 -m tools.cut_crow_calls decoded

It is done when it prints the start and the length of each call: these numbers stand in
src/audio/crowCalls.ts. The sources, the authors and the licences are in docs/assets.md.
"""

import argparse
import sys
import wave
from pathlib import Path
from typing import NamedTuple

import numpy as np
import numpy.typing as npt

from tools.cut_siren_loop import FULL_SCALE, RATE, read_mono

type Samples = npt.NDArray[np.float64]

OUTPUT = Path("web/public/sounds")
#: Rates of the calls and of the background in Hz.
CALL_RATE, FLOCK_RATE = 16000, 11025
#: The two files together stay below this size in bytes.
MOST_BYTES = 200_000


class Cut(NamedTuple):
    """One piece of a recording: seconds from and to, and the highest note that is no bird (Hz)."""

    recording: str
    start: float
    end: float
    low_cut: float


#: Single calls of ravens. The tool trims each one to its sound.
CALLS = (
    Cut("67356", 0.44, 1.15, 350),
    Cut("67356", 1.3, 2.05, 350),
    Cut("67356", 2.6, 3.35, 350),
    Cut("67356", 3.8, 4.6, 350),
    Cut("67356", 5.9, 6.48, 350),
    Cut("476693", 2.9, 3.4, 900),
    Cut("476693", 28.2, 28.8, 900),
)
#: Many crows far away, as a loop.
FLOCK = Cut("565911", 24.0, 28.1, 500)
#: Seconds of silence between two calls, of a soft edge, and of the cross-fade of the loop.
GAP, EDGE, SEAM = 0.03, 0.012, 0.5
#: A call begins and ends where its level is this share of its peak.
QUIET = 0.12
#: Peaks of a call and of the background.
CALL_PEAK, FLOCK_PEAK = 0.8, 0.5
#: Noise reduction: window, how much of the noise goes, and what always stays.
WINDOW, STRENGTH, FLOOR = 512, 3.0, 0.08


def high_pass(samples: Samples, cut: float) -> Samples:
    """Take away what is below `cut` Hz, with a soft edge of a third of an octave to each side."""
    spectrum = np.fft.rfft(samples)
    notes = np.maximum(np.fft.rfftfreq(len(samples), 1 / RATE), 1e-3)
    share = np.clip((np.log2(notes / cut) + 1 / 3) * 1.5, 0, 1)
    result: Samples = np.fft.irfft(spectrum * share * share * (3 - 2 * share), len(samples))
    return result


def without_noise(samples: Samples, noise: Samples) -> Samples:
    """Take the even noise out of `samples`; `noise` is a longer part of the same recording."""
    step = WINDOW // 4
    shape = np.hanning(WINDOW + 1)[:-1]

    def frames(values: Samples) -> npt.NDArray[np.complex128]:
        padded = np.pad(values, WINDOW)
        starts = range(0, len(padded) - WINDOW, step)
        return np.array([np.fft.rfft(shape * padded[at : at + WINDOW]) for at in starts])

    level = np.percentile(np.abs(frames(noise)), 30, axis=0)
    found = frames(samples)
    power = np.maximum(np.abs(found), 1e-9) ** 2
    keep = np.sqrt(np.clip(1 - (STRENGTH * level) ** 2 / power, FLOOR**2, 1))
    result = np.zeros(len(samples) + 3 * WINDOW)
    for index, frame in enumerate(np.fft.irfft(found * keep, WINDOW, axis=1)):
        result[index * step : index * step + WINDOW] += frame * shape
    # Four overlapping squared Hann windows add up to 1.5.
    clean: Samples = result[WINDOW : WINDOW + len(samples)] / 1.5
    return clean


def trim(samples: Samples) -> Samples:
    """The part of a call that sounds, with soft edges."""
    width = int(0.01 * RATE)
    level = np.sqrt(np.convolve(samples**2, np.ones(width) / width, "same"))
    loud = np.flatnonzero(level > QUIET * level.max())
    edge = int(EDGE * RATE)
    piece = samples[max(0, loud[0] - edge) : loud[-1] + edge].copy()
    ramp = np.arange(edge) / edge
    piece[:edge] *= ramp
    piece[-edge:] *= ramp[::-1]
    return piece


def resample(samples: Samples, rate: int) -> Samples:
    """The same sound with `rate` samples per second; its ends must be silent."""
    size = round(len(samples) * rate / RATE)
    spectrum = np.fft.rfft(samples)[: size // 2 + 1]
    result: Samples = np.fft.irfft(spectrum, size) * (size / len(samples))
    return result


def loop(samples: Samples, fade: int) -> Samples:
    """A loop whose first samples fade in over what follows its end."""
    size = len(samples) - fade
    result = samples[:size].copy()
    turn = np.arange(fade) / fade * np.pi / 2
    # The two sides have nothing in common, so their powers add up and not their levels.
    result[:fade] = np.cos(turn) * samples[size:] + np.sin(turn) * samples[:fade]
    return result


def level_to(samples: Samples, peak: float) -> Samples:
    result: Samples = samples * (peak / np.abs(samples).max())
    return result


def write_wav(path: Path, samples: Samples, rate: int) -> None:
    """Write samples from -1 to 1 as a mono 16-bit WAV."""
    path.parent.mkdir(parents=True, exist_ok=True)
    values = np.clip(np.round(samples * FULL_SCALE), -FULL_SCALE, FULL_SCALE - 1)
    with wave.open(str(path), "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(rate)
        file.writeframes(values.astype("<i2").tobytes())


def cut_piece(recording: Samples, cut: Cut) -> Samples:
    """One piece of a recording without its traffic and its noise."""
    if len(recording) < cut.end * RATE:
        raise ValueError(f"recording {cut.recording} is shorter than {cut.end} s")
    clean = high_pass(recording, cut.low_cut)
    return without_noise(clean[int(cut.start * RATE) : int(cut.end * RATE)], clean)


def join(calls: list[Samples]) -> tuple[Samples, list[tuple[float, float]]]:
    """All calls in one row with silence between them, and the start and length of each (s)."""
    gap = np.zeros(int(GAP * CALL_RATE))
    row = [gap]
    places = []
    for call in calls:
        places.append((sum(map(len, row)) / CALL_RATE, len(call) / CALL_RATE))
        row += [call, gap]
    return np.concatenate(row), places


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("decoded", type=Path, help="the folder with the three decoded recordings")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    options = parser.parse_args(argv)
    try:
        names = {cut.recording for cut in (*CALLS, FLOCK)}
        recordings = {name: read_mono(options.decoded / f"{name}.wav") for name in names}
        cuts = [trim(cut_piece(recordings[cut.recording], cut)) for cut in CALLS]
        flock = cut_piece(recordings[FLOCK.recording], FLOCK)
    except (OSError, ValueError) as error:
        sys.exit(str(error))
    row, places = join([level_to(resample(cut, CALL_RATE), CALL_PEAK) for cut in cuts])
    write_wav(options.output / "crow-calls.wav", row, CALL_RATE)
    background = resample(loop(flock, int(SEAM * RATE)), FLOCK_RATE)
    write_wav(options.output / "crow-flock.wav", level_to(background, FLOCK_PEAK), FLOCK_RATE)
    for cut, (start, length) in zip(CALLS, places, strict=True):
        print(f"[{start:.3f}, {length:.3f}],  # {cut.recording} from {cut.start} s")
    size = sum(
        (options.output / name).stat().st_size for name in ("crow-calls.wav", "crow-flock.wav")
    )
    print(f"{size} bytes together")
    if size > MOST_BYTES:
        sys.exit(f"more than {MOST_BYTES} bytes")


if __name__ == "__main__":
    main()
