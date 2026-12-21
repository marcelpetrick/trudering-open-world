# SPDX-License-Identifier: GPL-3.0-or-later
"""Repository-wide line and branch coverage (REQ-045).

Adds up covered and total lines and branches from the three coverage reports:
Vitest (`coverage-summary.json`), node --test (`mjs.lcov`) and pytest (`python.json`).
The shares are exact fractions, never averages of percentages, and the minimums are
checked before any rounding. Writes one shields.io endpoint file per figure for the README.
"""

import argparse
import json
import math
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path


@dataclass(frozen=True)
class Count:
    covered: int
    total: int

    def __add__(self, other: Count) -> Count:
        return Count(self.covered + other.covered, self.total + other.total)

    @property
    def share(self) -> Fraction:
        """Covered share; nothing to cover counts as fully covered."""
        return Fraction(self.covered, self.total) if self.total else Fraction(1)


Pair = tuple[Count, Count]


def read_vitest(path: Path) -> Pair:
    total = json.loads(path.read_text(encoding="utf-8"))["total"]
    lines, branches = total["lines"], total["branches"]
    return Count(lines["covered"], lines["total"]), Count(branches["covered"], branches["total"])


def read_python(path: Path) -> Pair:
    totals = json.loads(path.read_text(encoding="utf-8"))["totals"]
    return (
        Count(totals["covered_lines"], totals["num_statements"]),
        Count(totals["covered_branches"], totals["num_branches"]),
    )


def read_lcov(path: Path) -> Pair:
    sums = {"LF": 0, "LH": 0, "BRF": 0, "BRH": 0}
    for line in path.read_text(encoding="utf-8").splitlines():
        key, _, value = line.partition(":")
        if key in sums:
            sums[key] += int(value)
    return Count(sums["LH"], sums["LF"]), Count(sums["BRH"], sums["BRF"])


def percent(share: Fraction) -> str:
    """The share in percent with two decimals, rounded down so 99.999 % never shows as 100 %."""
    if share == 1:
        return "100 %"
    hundredths = math.floor(share * 10000)
    return f"{hundredths // 100}.{hundredths % 100:02d} %"


def badge(label: str, share: Fraction) -> dict[str, object]:
    color = (
        "brightgreen"
        if share >= Fraction(99, 100)
        else (
            "green"
            if share >= Fraction(95, 100)
            else "yellow" if share >= Fraction(9, 10) else "red"
        )
    )
    return {"schemaVersion": 1, "label": label, "message": percent(share), "color": color}


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reports", type=Path, default=Path("coverage"))
    parser.add_argument("--badges", type=Path, help="folder for lines.json and branches.json")
    parser.add_argument("--min-lines", type=Fraction, default=Fraction(0))
    parser.add_argument("--min-branches", type=Fraction, default=Fraction(0))
    args = parser.parse_args(argv)

    readers = {
        "coverage-summary.json": read_vitest,
        "python.json": read_python,
        "mjs.lcov": read_lcov,
    }
    lines, branches = Count(0, 0), Count(0, 0)
    for name, reader in readers.items():
        path = args.reports / name
        if not path.is_file():
            print(f"missing coverage report {path}", file=sys.stderr)
            return 2
        part_lines, part_branches = reader(path)
        lines, branches = lines + part_lines, branches + part_branches

    failed = False
    for label, count, minimum in (
        ("lines", lines, args.min_lines),
        ("branches", branches, args.min_branches),
    ):
        print(f"{label} {count.covered}/{count.total} {percent(count.share)}")
        if count.share * 100 < minimum:
            print(
                f"{label} {percent(count.share)} is below the minimum of {float(minimum):g} %",
                file=sys.stderr,
            )
            failed = True
        if args.badges:
            args.badges.mkdir(parents=True, exist_ok=True)
            (args.badges / f"{label}.json").write_text(
                json.dumps(badge(label, count.share)) + "\n", encoding="utf-8"
            )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
