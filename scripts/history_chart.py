#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Draw how the code and its test coverage grew over the commits of main.

Upper panel: the lines in each area at every first-parent commit of main. They are
read straight from git (git ls-tree and git cat-file), so nothing is checked out.
Lower panel: the line coverage of the Python code (pytest) and of the TypeScript
client (Vitest). These are dated measurements from docs/img/history-coverage.json.
The dashed line is the enforced threshold, read from vitest.config.ts and
localPipeline.sh. Release tags (vX.Y.Z) on main show as flags.

Usage:
    python3 scripts/history_chart.py                       # draw from git and the cache
    python3 scripts/history_chart.py --measure             # first measure the release tags and
                                                           # the newest commit (slow)
    python3 scripts/history_chart.py --measure --every 10  # also every tenth commit

It is done when it prints "wrote docs/img/history.png".
"""

import argparse
import io
import json
import re
import subprocess
import sys
import tarfile
import tempfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import cast

import matplotlib
from matplotlib.axes import Axes
from matplotlib.figure import Figure
from matplotlib.patches import FancyBboxPatch
from matplotlib.ticker import FuncFormatter
from matplotlib.typing import RcKeyType

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path("docs/img/history-coverage.json")
OUT = Path("docs/img/history.png")
TIMEOUT = 1800  # seconds per test run in --measure

CODE_SUFFIXES = (".py", ".ts", ".mjs", ".js")
UNIT_TEST_DIRS = ("tests/unit/", "tests/pipeline/", "tests/tools/")
RELEASE = re.compile(r"v\d+\.\d+\.\d+")

# Drawing order, bottom to top. Dark and light colours alternate, so neighbouring
# bands differ in lightness, also for colour-blind readers.
AREAS = ("data pipeline", "game client", "unit tests", "browser tests", "docs")
COLOURS = ("#2B4BFF", "#FF2E88", "#FFC83D", "#8A2BE2", "#9BE15D")
INK = "#1B1446"
SOFT_INK = "#4A4470"
PAPER = "#FFF6E5"
CARD = "#FFFFFF"
FLAG = "#FF7A1A"
# Cache key, legend label, colour, marker, marker size and line width of each coverage
# line. The second is drawn thinner on top, so both stay visible where they meet.
COVERAGE_SERIES = (
    ("python_lines", "Python (pytest)", "#2B4BFF", "o", 15, 6),
    ("typescript_lines", "TypeScript (Vitest)", "#E0006F", "D", 7, 2.5),
)
STYLE: dict[RcKeyType, object] = {
    "font.family": "DejaVu Sans",
    "font.size": 12,
    "axes.edgecolor": SOFT_INK,
    "axes.labelcolor": INK,
    "xtick.color": SOFT_INK,
    "ytick.color": SOFT_INK,
    "lines.solid_capstyle": "round",
    "lines.solid_joinstyle": "round",
}

Runner = Callable[..., subprocess.CompletedProcess[str]]
# Measured coverage per commit: the measuring date and the line coverage of each language.
Cache = dict[str, dict[str, float | str]]


@dataclass(frozen=True)
class Commit:
    sha: str
    when: datetime


def area_of(path: str) -> str | None:
    """The area a file counts towards, or None if it is not counted."""
    if path.startswith("pipeline/") and path.endswith((".py", ".mjs")):
        return "data pipeline"
    if path.startswith("src/") and path.endswith(".ts") and not path.endswith(".test.ts"):
        return "game client"
    if path.startswith(UNIT_TEST_DIRS) and path.endswith(CODE_SUFFIXES):
        return "unit tests"
    if path.startswith("tests/e2e/") and path.endswith(CODE_SUFFIXES):
        return "browser tests"
    if path == "README.md" or (path.startswith("docs/") and path.endswith(".md")):
        return "docs"
    return None


def git(root: Path, *args: str, data: bytes | None = None) -> bytes:
    return subprocess.run(
        ["git", "-C", str(root), *args], input=data, capture_output=True, check=True
    ).stdout


def first_parent_commits(root: Path, ref: str) -> list[Commit]:
    """The first-parent commits of ref, oldest first."""
    out = git(root, "log", "--first-parent", "--reverse", "--format=%H %aI", ref).decode()
    rows = (line.split(" ") for line in out.splitlines())
    return [Commit(sha, datetime.fromisoformat(stamp)) for sha, stamp in rows]


def count_lines(data: bytes) -> int:
    """Lines in a file; a last line without a newline counts too."""
    return data.count(b"\n") + (1 if data and not data.endswith(b"\n") else 0)


def tree_blobs(root: Path, sha: str) -> list[tuple[str, str]]:
    """(area, blob id) of every counted file in the tree of a commit."""
    found = []
    for entry in filter(None, git(root, "ls-tree", "-r", "-z", sha).decode().split("\0")):
        meta, path = entry.split("\t", 1)
        _mode, kind, blob = meta.split(" ")
        area = area_of(path)
        if kind == "blob" and area:
            found.append((area, blob))
    return found


def blob_lines(root: Path, blobs: Sequence[str]) -> dict[str, int]:
    """Line count of each blob, read with one git cat-file --batch call."""
    data = git(root, "cat-file", "--batch", data="".join(f"{blob}\n" for blob in blobs).encode())
    lines = {}
    offset = 0
    for blob in blobs:
        newline = data.index(b"\n", offset)
        size = int(data[offset:newline].split(b" ")[2])
        lines[blob] = count_lines(data[newline + 1 : newline + 1 + size])
        offset = newline + 1 + size + 1
    return lines


def line_counts(root: Path, commits: Sequence[Commit]) -> list[dict[str, int]]:
    """Lines per area at each commit."""
    trees = [tree_blobs(root, commit.sha) for commit in commits]
    lines = blob_lines(root, sorted({blob for tree in trees for _, blob in tree}))
    counts = []
    for tree in trees:
        count = dict.fromkeys(AREAS, 0)
        for area, blob in tree:
            count[area] += lines[blob]
        counts.append(count)
    return counts


def releases(root: Path, commits: Sequence[Commit]) -> list[tuple[int, str]]:
    """(commit index, tag) of each vX.Y.Z tag on the first-parent line."""
    tags = git(root, "tag", "--list").decode().split()
    names = [name for name in tags if RELEASE.fullmatch(name)]
    if not names:
        return []
    shas = git(root, "rev-parse", *(f"{name}^{{commit}}" for name in names)).decode().split()
    index = {commit.sha: number for number, commit in enumerate(commits)}
    return sorted((index[sha], name) for name, sha in zip(names, shas, strict=True) if sha in index)


def thresholds(root: Path) -> dict[str, float]:
    """The enforced line coverage minimum of each language."""
    vitest = re.search(
        r"thresholds:\s*\{[^}]*\blines:\s*([0-9.]+)",
        (root / "vitest.config.ts").read_text(encoding="utf-8"),
    )
    pytest = re.search(
        r"--cov-fail-under=([0-9.]+)", (root / "localPipeline.sh").read_text(encoding="utf-8")
    )
    if not (vitest and pytest):
        raise ValueError("no line coverage threshold in vitest.config.ts or localPipeline.sh")
    return {"Python": float(pytest[1]), "TypeScript": float(vitest[1])}


def load_cache(path: Path) -> Cache:
    # The cache file is the JSON that save_cache wrote.
    return cast(Cache, json.loads(path.read_text(encoding="utf-8"))) if path.is_file() else {}


def save_cache(path: Path, cache: Cache) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(cache, indent=2, sort_keys=True, ensure_ascii=False)
    path.write_text(text + "\n", encoding="utf-8")


def samples(
    commits: Sequence[Commit], flags: Sequence[tuple[int, str]], every: int
) -> list[Commit]:
    """The commits to measure: each release, the newest commit and every Nth commit."""
    picked = {index for index, _ in flags} | {len(commits) - 1}
    if every:
        picked |= set(range(0, len(commits), every))
    return [commits[index] for index in sorted(picked)]


def passes(run: Runner, command: list[str], cwd: Path) -> bool:
    """True if the command ends with exit code 0 within the time limit."""
    try:
        done = run(command, cwd=cwd, capture_output=True, text=True, timeout=TIMEOUT, check=False)
    except subprocess.TimeoutExpired:
        return False
    return done.returncode == 0


def python_coverage(tree: Path, report: Path, run: Runner) -> float | None:
    """Line coverage in % of the Python packages in tree, or None if the tests fail."""
    names = ("pipeline", "scripts", "tools")
    packages = [f"--cov={name}" for name in names if (tree / name).is_dir()]
    command = [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", *packages]
    if not passes(run, [*command, f"--cov-report=json:{report}"], tree) or not report.is_file():
        return None
    totals: dict[str, int] = json.loads(report.read_text(encoding="utf-8"))["totals"]
    return round(100 * totals["covered_lines"] / totals["num_statements"], 2)


def typescript_coverage(tree: Path, report: Path, run: Runner) -> float | None:
    """Line coverage in % of the Vitest run in tree, or None if the tests fail."""
    command = ["npm", "test", "--", "--coverage.reporter=json-summary"]
    command += [f"--coverage.reportsDirectory={report}"]
    command += ["--coverage.thresholds.lines=0", "--coverage.thresholds.branches=0"]
    summary = report / "coverage-summary.json"
    if not passes(run, command, tree) or not summary.is_file():
        return None
    return round(float(json.loads(summary.read_text(encoding="utf-8"))["total"]["lines"]["pct"]), 2)


def measure(root: Path, sha: str, run: Runner = subprocess.run) -> dict[str, float]:
    """Run both coverage suites on an exported copy of the commit (slow).

    The copy comes from git archive, so the working tree stays untouched. The
    installed packages (.venv and node_modules) of root are reused.
    """
    with tempfile.TemporaryDirectory(prefix="history-") as tmp:
        tree = Path(tmp) / "tree"
        with tarfile.open(fileobj=io.BytesIO(git(root, "archive", "--format=tar", sha))) as tar:
            tar.extractall(tree, filter="data")
        # Some Python tests run Node scripts, so both suites need the packages.
        (tree / "node_modules").symlink_to(root / "node_modules", target_is_directory=True)
        values = {
            "python_lines": python_coverage(tree, Path(tmp) / "python.json", run),
            "typescript_lines": typescript_coverage(tree, Path(tmp) / "vitest", run),
        }
    return {key: value for key, value in values.items() if value is not None}


def card(figure: Figure, ax: Axes) -> None:
    """A white card with round corners behind a panel."""
    box = ax.get_position()
    figure.patches.append(
        FancyBboxPatch(
            (box.x0 - 0.012, box.y0 - 0.012),
            box.width + 0.024,
            box.height + 0.024,
            boxstyle="round,pad=0,rounding_size=0.018",
            transform=figure.transFigure,
            facecolor=CARD,
            edgecolor="none",
            zorder=-1,
        )
    )
    ax.set_facecolor("none")
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    ax.grid(axis="y", color="#E9E3F5", linewidth=1)
    ax.set_axisbelow(True)


def draw_lines(ax: Axes, counts: Sequence[dict[str, int]]) -> None:
    """Stacked areas, the total line and its label."""
    x = range(len(counts))
    series = [[count[area] for count in counts] for area in AREAS]
    ax.stackplot(x, *series, labels=AREAS, colors=COLOURS, edgecolor=CARD, linewidth=1.2)
    total = [sum(count.values()) for count in counts]
    ax.plot(x, total, color=INK, linewidth=3.4, label="total")
    ax.annotate(
        f"{total[-1]:,} lines",
        xy=(x[-1], total[-1]),
        xytext=(-6, 14),
        textcoords="offset points",
        ha="right",
        va="bottom",
        fontsize=15,
        fontweight="bold",
        color=CARD,
        zorder=5,
        bbox={"boxstyle": "round,pad=0.45,rounding_size=0.8", "fc": INK, "ec": "none"},
    )
    ax.set_ylim(0, max(*total, 1) * 1.25)
    ax.set_ylabel("lines in git")
    ax.yaxis.set_major_formatter(FuncFormatter(lambda value, _: f"{value:,.0f}"))
    ax.legend(loc="upper left", ncols=3, fontsize=12, frameon=False)


def draw_coverage(
    ax: Axes, commits: Sequence[Commit], coverage: Cache, limits: dict[str, float]
) -> None:
    """One line per language through the measured commits, and the enforced minimum."""
    index = {commit.sha: number for number, commit in enumerate(commits)}
    points = sorted((index[sha], values) for sha, values in coverage.items() if sha in index)
    lowest = min(limits.values())
    for key, label, colour, marker, size, width in COVERAGE_SERIES:
        xs = [number for number, values in points if key in values]
        # Every key but "measured" holds a coverage in %.
        ys = [cast(float, values[key]) for _, values in points if key in values]
        ax.plot(xs, ys, color=colour, marker=marker, markersize=size, linewidth=width, label=label)
        lowest = min([lowest, *ys])
    for value in sorted(set(limits.values())):
        names = " and ".join(name for name, limit in limits.items() if limit == value)
        ax.axhline(value, color=INK, linestyle=(0, (5, 4)), linewidth=1.6, alpha=0.75)
        ax.annotate(
            f"enforced {value:g} % ({names})",
            xy=(0.99, value),
            xycoords=("axes fraction", "data"),
            xytext=(0, -6),
            textcoords="offset points",
            ha="right",
            va="top",
            fontsize=11,
            color=SOFT_INK,
        )
    if not points:
        ax.text(
            0.5,
            0.5,
            "no coverage measured yet: run with --measure",
            ha="center",
            va="center",
            transform=ax.transAxes,
            color=SOFT_INK,
        )
    ax.set_ylim(max(0.0, lowest - 4), 101)
    ax.set_ylabel("line coverage (%)")
    if points:
        ax.legend(loc="center left", fontsize=12, frameon=False)


def flag_levels(flags: Sequence[tuple[int, str]], span: int) -> list[int]:
    """0 or 1 for each flag: a flag close to the one before it moves up a row."""
    levels: list[int] = []
    for number, (index, _) in enumerate(flags):
        close = number and index - flags[number - 1][0] < span * 0.08
        levels.append(1 - levels[-1] if close else 0)
    return levels


def draw_releases(top: Axes, bottom: Axes, flags: Sequence[tuple[int, str]], span: int) -> None:
    """A dotted pole and a flag on the x axis for each release."""
    for (index, name), level in zip(flags, flag_levels(flags, span), strict=True):
        for ax in (top, bottom):
            ax.axvline(index, color=FLAG, linewidth=2, linestyle=(0, (1, 2.5)), zorder=3)
        bottom.annotate(
            name,
            xy=(index, 0),
            xycoords=("data", "axes fraction"),
            xytext=(0, 8 + 26 * level),
            textcoords="offset points",
            ha="center",
            va="bottom",
            fontsize=11,
            fontweight="bold",
            color=INK,
            zorder=4,
            bbox={"boxstyle": "round,pad=0.35,rounding_size=0.6", "fc": FLAG, "ec": "none"},
        )


def draw_ticks(ax: Axes, commits: Sequence[Commit]) -> None:
    """About eight ticks: the commit number and its date."""
    last = len(commits) - 1
    ticks = sorted({round(step * last / 7) for step in range(8)})
    ax.set_xticks(ticks, [f"#{tick}\n{commits[tick].when:%d %b}" for tick in ticks])
    ax.set_xlim(0, max(last, 1))
    ax.set_xlabel("commits on main, oldest to newest")


def draw(
    out: Path,
    commits: Sequence[Commit],
    counts: Sequence[dict[str, int]],
    flags: Sequence[tuple[int, str]],
    coverage: Cache,
    limits: dict[str, float],
) -> None:
    """Render the chart as a PNG of 2100 x 1400 pixels."""
    with matplotlib.rc_context(STYLE):
        figure = Figure(figsize=(10.5, 7), dpi=200, facecolor=PAPER)
        top, bottom = figure.subplots(
            2, 1, sharex=True, gridspec_kw={"height_ratios": [2.1, 1], "hspace": 0.12}
        )
        figure.subplots_adjust(left=0.1, right=0.965, top=0.84, bottom=0.12)
        for ax in (top, bottom):
            card(figure, ax)
        draw_lines(top, counts)
        draw_coverage(bottom, commits, coverage, limits)
        draw_releases(top, bottom, flags, len(commits))
        draw_ticks(bottom, commits)
        figure.text(
            0.035,
            0.94,
            "Trudering open world, commit by commit",
            fontsize=23,
            fontweight="bold",
            color=INK,
        )
        figure.text(
            0.035,
            0.895,
            f"From the first notes to a walking world: {len(commits)} commits on main,"
            " every line counted straight from git",
            fontsize=13,
            color=SOFT_INK,
        )
        for number, colour in enumerate(COLOURS):
            figure.patches.append(
                FancyBboxPatch(
                    (0.84 + number * 0.026, 0.952),
                    0.018,
                    0.018,
                    boxstyle="round,pad=0,rounding_size=0.009",
                    transform=figure.transFigure,
                    facecolor=colour,
                    edgecolor="none",
                )
            )
        out.parent.mkdir(parents=True, exist_ok=True)
        figure.savefig(out, dpi=200, facecolor=PAPER)


def parse(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--ref", default="main", help="branch to walk (default: main)")
    parser.add_argument("--measure", action="store_true", help="measure uncached samples (slow)")
    parser.add_argument("--every", type=int, default=0, help="with --measure: every Nth commit")
    parser.add_argument("--repo", type=Path, default=ROOT, help=argparse.SUPPRESS)
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse(argv)
    root = args.repo
    commits = first_parent_commits(root, args.ref)
    flags = releases(root, commits)
    coverage = load_cache(root / CACHE)
    if args.measure:
        for commit in samples(commits, flags, args.every):
            if commit.sha in coverage:
                continue
            print(f"measuring {commit.sha[:10]} ({commit.when:%Y-%m-%d}), this takes minutes")
            values = measure(root, commit.sha)
            if values:
                coverage[commit.sha] = {"measured": date.today().isoformat(), **values}
                save_cache(root / CACHE, coverage)
            else:
                print(f"no coverage for {commit.sha[:10]}: both test runs failed", file=sys.stderr)
    draw(root / OUT, commits, line_counts(root, commits), flags, coverage, thresholds(root))
    print(f"wrote {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
