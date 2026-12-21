# SPDX-License-Identifier: GPL-3.0-or-later
"""Plot the start-view medians from the benchmark history."""

import argparse
import json
from pathlib import Path

from matplotlib import pyplot as plt


def main() -> None:
    """Read the recorded medians and write the chart."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("history", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    history = json.loads(args.history.read_text(encoding="utf-8"))
    labels = [entry["ref"] for entry in history]
    medians = [entry["median"] for entry in history]
    figure, pages = plt.subplots(2, 1, sharex=True, figsize=(9.6, 6), layout="constrained")
    frames, loads = pages
    calls = frames.twinx()
    (frame_line,) = frames.plot(
        labels, [run["start"]["intervalP50Ms"] for run in medians], "o-", label="Frame interval"
    )
    (call_line,) = calls.plot(
        labels,
        [run["start"]["calls"] for run in medians],
        "s--",
        color="#a63b17",
        label="Draw calls",
    )
    frames.set_ylabel("Submitted frame interval (ms)")
    calls.set_ylabel("Draw calls")
    frames.legend(handles=[frame_line, call_line], loc="upper left")
    loads.plot(labels, [run["coldLoadMs"] / 1000 for run in medians], "o-", color="#267259")
    loads.set_ylabel("Cold load (s)")
    loads.set_xlabel("Version")
    frames.grid(axis="y", alpha=0.25)
    loads.grid(axis="y", alpha=0.25)
    figure.suptitle("Trudering benchmark history · Chromium / SwiftShader")
    figure.savefig(args.output, dpi=150)
    plt.close(figure)


if __name__ == "__main__":
    main()
