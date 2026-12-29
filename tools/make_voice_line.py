#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Make the spoken line of the driver who smokes: "erstmal eene rochn" (REQ-088, CR-08).

An old, tired man sighs and says the line. Piper speaks the sounds with the German voice "thorsten",
which is younger. The script makes the mouth larger and the voice rough and breathy. Rubber Band
lowers the pitch and lets it fall and tremble, and FFmpeg takes the rumble and the sharp edge away.
Rubber Band and FFmpeg must be installed. Piper and its voice are no part of the repository;
docs/assets.md says where they come from. Nothing is downloaded:

    python3 -m tools.make_voice_line --piper <piper program> --model <voice file>

It is done when it prints the length and the size of web/public/sounds/driver-smoke.wav. The same
versions make the same file. The pipeline does not need these programs: it only tests the file.
docs/assets.md says how to put another recording in its place.
"""

import argparse
import hashlib
import math
import random
import subprocess
import sys
import tempfile
import wave
from array import array
from pathlib import Path

type Samples = list[float]

OUTPUT = Path("web/public/sounds/driver-smoke.wav")
#: The voice "de_DE-thorsten-medium", by the SHA-256 checksum of its file.
MODEL = "fd270eb3d1ebf91d763f8a0f949b1b1bebdfefaea18c3aaf8577dd34536e064f"
#: The sounds in the International Phonetic Alphabet: a long closed e in "eene", o as in "noch" and
#: ch as in "Bach" in "rochn", and only a hint of an e before its n.
PHONEMES = "[[ˈeːɾstmɑːl ˈeːnə rˈɔxən.]]"  # noqa: RUF001 - phonetic letters
#: How long Piper holds each sound against its normal speech.
SLOW = 1.9
#: Samples per second of Piper and of the shipped file.
RATE, SHIPPED_RATE = 22050, 16000
#: The mouth and throat are larger by this much, so every sound is deeper and slower.
LARGER = 1.06
#: The pitch in semitones: so much lower, then it falls by this much over the line and trembles so
#: often in a second.
LOWER, FALL, TREMBLE, TREMBLES = 3.5, 1.0, 0.25, 4.7
#: How unsteady the voice is, at the start and at the end of the line. Slow jumps of the level sound
#: rough. Fast ones smear the notes into the noise of breath, with the vowels still in it.
ROUGH, BREATH = (0.25, 0.5), (0.35, 0.7)
ROUGH_HERTZ, BREATH_HERTZ = 70, 900
#: The sigh: its seconds, its level against the voice, and the notes of the open mouth (Hz).
SIGH, SIGH_LEVEL, MOUTH = 0.46, 0.1, ((560, 1.0), (1450, 0.6), (2500, 0.35))
#: Seconds of a soft start and a soft end, and of the start of the words after the sigh.
FADE_IN, FADE_OUT, ONSET = 0.02, 0.1, 0.02
#: The loudest sample.
PEAK = 0.8
#: The bubble of the line stays for 2.28 s (lineSeconds in src/npc/street/voices.ts).
SHORTEST, LONGEST, MOST_BYTES = 1.6, 2.24, 90_000


def read_wav(path: Path) -> Samples:
    with wave.open(str(path), "rb") as file:
        data = array("h", file.readframes(file.getnframes()))
    return [value / 32768 for value in data]


def write_wav(path: Path, samples: Samples, rate: int) -> None:
    """Write samples from -1 to 1 as a mono 16-bit WAV."""
    with wave.open(str(path), "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(rate)
        file.writeframes(array("h", (round(value * 32767) for value in samples)).tobytes())


def run(*command: str) -> None:
    """Run a program. Stop with its message when it is missing or fails."""
    try:
        subprocess.run(command, check=True, capture_output=True, text=True)
    except FileNotFoundError:
        sys.exit(f"{command[0]} is not installed")
    except subprocess.CalledProcessError as error:
        sys.exit(f"{command[0]} failed: {error.stderr.strip()}")


def trim(samples: Samples, quiet: float = 0.004) -> Samples:
    loud = [at for at, value in enumerate(samples) if abs(value) > quiet]
    return samples[loud[0] : loud[-1] + 1] if loud else []


def level(samples: Samples) -> float:
    """The mean level (root of the mean square)."""
    return math.sqrt(sum(value * value for value in samples) / len(samples))


def enlarge(samples: Samples, times: float) -> Samples:
    """The sound of a mouth that is so many times larger: the same wave, stretched."""
    last = len(samples) - 1
    result = []
    for number in range(int(last * times)):
        at = number / times
        before = int(at)
        after = samples[min(before + 1, last)]
        result.append(samples[before] + (after - samples[before]) * (at - before))
    return result


def wander(count: int, hertz: float, seed: int) -> Samples:
    """A smooth random line from -1 to 1 that turns about `hertz` times in a second."""
    dice = random.Random(seed)  # noqa: S311 - a fixed seed for a repeatable sound
    step = RATE / hertz
    points = [dice.uniform(-1, 1) for _ in range(int(count / step) + 2)]
    result = []
    for at in range(count):
        number, share = divmod(at / step, 1)
        soft = share * share * (3 - 2 * share)
        here, there = points[int(number)], points[int(number) + 1]
        result.append(here + (there - here) * soft)
    return result


def weather(voice: Samples) -> Samples:
    """Make a voice rough and breathy, more and more to its end."""
    count = len(voice)
    rough, breath = wander(count, ROUGH_HERTZ, 1), wander(count, BREATH_HERTZ, 2)

    def share(ends: tuple[float, float], at: int) -> float:
        return ends[0] + (ends[1] - ends[0]) * at / count

    return [
        value * (1 + share(ROUGH, at) * rough[at] + share(BREATH, at) * breath[at])
        for at, value in enumerate(voice)
    ]


def pitch_map(count: int) -> str:
    """For Rubber Band: a sample and its shift in semitones on each line, 100 times in a second."""
    drift = wander(count, 6, 3)
    lines = []
    for at in range(0, count, RATE // 100):
        tremble = TREMBLE * math.sin(2 * math.pi * TREMBLES * at / RATE)
        shift = tremble + TREMBLE * drift[at] - FALL * at / count - LOWER
        lines.append(f"{at} {shift:.3f}")
    return "\n".join(lines) + "\n"


def resonate(samples: Samples, hertz: float, width: float) -> Samples:
    """Let one note of the mouth ring; `width` is how broad it is (Hz)."""
    radius = math.exp(-math.pi * width / RATE)
    turn = 2 * radius * math.cos(2 * math.pi * hertz / RATE)
    one = two = 0.0
    result = []
    for value in samples:
        one, two = (1 - radius) * value + turn * one - radius * radius * two, one
        result.append(one)
    return result


def sigh() -> Samples:
    """Air through an open mouth: quickly there, slowly gone, and duller to its end."""
    count = int(SIGH * RATE)
    dice = random.Random(4)  # noqa: S311 - a fixed seed for a repeatable sound
    air = [dice.gauss(0, 1) for _ in range(count)]
    result = [0.0] * count
    for number, (hertz, share) in enumerate(MOUTH):
        ring = resonate(air, hertz, 180 + 60 * number)
        scale = share / level(ring)
        for at, value in enumerate(ring):
            along = at / count
            shape = math.sin(math.pi * along**0.6) ** 1.5 * (1 - along * 0.5 * number)
            result[at] += scale * shape * value
    return result


def fade(samples: Samples, start: int, end: int) -> Samples:
    """Soft ends of so many samples."""
    last = len(samples) - 1
    return [value * min(1, at / start, (last - at) / end) for at, value in enumerate(samples)]


def level_to(samples: Samples, peak: float) -> Samples:
    most = max(map(abs, samples))
    return [value * peak / most for value in samples]


def make(piper: Path, model: Path, folder: Path) -> Samples:
    """The whole line at SHIPPED_RATE. `folder` takes the files in between."""
    (folder / "line.txt").write_text(PHONEMES + "\n", encoding="utf-8")
    # Without noise Piper has no chance in it, and makes the same sound each time.
    run(
        *(str(piper), "-m", str(model), "-i", str(folder / "line.txt")),
        *("--length-scale", str(SLOW), "--noise-scale", "0", "--noise-w-scale", "0"),
        *("-f", str(folder / "voice.wav")),
    )
    line = weather(enlarge(trim(read_wav(folder / "voice.wav")), LARGER))
    # Rubber Band needs a little more than the line, or it swallows the end.
    write_wav(folder / "line.wav", level_to(line, 0.7) + [0.0] * (RATE // 5), RATE)
    (folder / "pitch.txt").write_text(pitch_map(len(line)), encoding="utf-8")
    run(
        *("rubberband", "-q", "--fine", "--formant", "--pitch-hq", "-p0"),
        *("--pitchmap", str(folder / "pitch.txt")),
        *(str(folder / "line.wav"), str(folder / "tuned.wav")),
    )
    words = fade(trim(read_wav(folder / "tuned.wav")), int(ONSET * RATE), int(FADE_OUT * RATE))
    air = sigh()
    share = SIGH_LEVEL * level(words) / level(air)
    write_wav(folder / "all.wav", [share * value for value in air] + words, RATE)
    # The compressor lifts the quiet sounds, above all the ch, towards the loud vowels.
    even = "acompressor=threshold=0.02:ratio=2:attack=4:release=50:makeup=4"
    clean = f"highpass=f=90,equalizer=f=1700:t=q:w=0.7:g=6,treble=g=-2:f=3500,lowpass=f=7000,{even}"
    run(
        *("ffmpeg", "-y", "-i", str(folder / "all.wav"), "-af", clean),
        *("-ac", "1", "-ar", str(SHIPPED_RATE), "-c:a", "pcm_s16le", str(folder / "clean.wav")),
    )
    clean_line = read_wav(folder / "clean.wav")
    ends = int(FADE_IN * SHIPPED_RATE), int(FADE_OUT * SHIPPED_RATE)
    return level_to(fade(clean_line, *ends), PEAK)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--piper", type=Path, required=True, help="the program of Piper 1.9.3")
    parser.add_argument("--model", type=Path, required=True, help="de_DE-thorsten-medium.onnx")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    options = parser.parse_args(argv)
    if hashlib.sha256(options.model.read_bytes()).hexdigest() != MODEL:
        sys.exit(f"{options.model} is not the voice of this line")
    with tempfile.TemporaryDirectory() as folder:
        samples = make(options.piper, options.model, Path(folder))
    seconds = len(samples) / SHIPPED_RATE
    if not SHORTEST <= seconds <= LONGEST:
        sys.exit(f"{seconds:.2f} s is not between {SHORTEST} s and {LONGEST} s")
    write_wav(options.output, samples, SHIPPED_RATE)
    size = options.output.stat().st_size
    print(f"{options.output}: {seconds:.2f} s, {size} bytes")
    if size > MOST_BYTES:
        sys.exit(f"more than {MOST_BYTES} bytes")


if __name__ == "__main__":
    main()
