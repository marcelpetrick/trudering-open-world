#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Print a Markdown changelog from Conventional Commits since the previous version tag.

Usage: python3 tools/changelog.py TAG
Example: python3 tools/changelog.py v0.2.0 > CHANGELOG.md
"""

import re
import subprocess
import sys
from typing import cast

HEADER = re.compile(r"(?P<type>[a-z]+)(?:\((?P<scope>[^()]+)\))?(?P<bang>!)?: (?P<desc>.+)")
SECTIONS = {"feat": "Features", "fix": "Fixes", "perf": "Performance", "docs": "Documentation"}
OTHER = "Other changes"
ORDER = [*SECTIONS.values(), OTHER]


def parse(subject: str) -> tuple[str, str | None, bool, str] | None:
    match = HEADER.fullmatch(subject)
    if not match:
        return None
    return match["type"], match["scope"], match["bang"] is not None, match["desc"]


def section(subject: str) -> str:
    parsed = parse(subject)
    return SECTIONS.get(parsed[0], OTHER) if parsed else OTHER


def entry(sha: str, subject: str) -> str:
    parsed = parse(subject)
    if parsed is None or parsed[0] not in SECTIONS:
        return f"- {subject} ({sha[:7]})"
    _, scope, breaking, desc = parsed
    prefix = ("**BREAKING** " if breaking else "") + (f"**{scope}:** " if scope else "")
    return f"- {prefix}{desc} ({sha[:7]})"


def render(title: str, commits: list[tuple[str, str]]) -> str:
    lines = [f"## {title}", ""]
    if not commits:
        return "\n".join([*lines, "No changes.", ""])
    for name in ORDER:
        items = [entry(sha, subject) for sha, subject in commits if section(subject) == name]
        if items:
            lines += [f"### {name}", "", *items, ""]
    return "\n".join(lines[:-1]) + "\n"


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], capture_output=True, text=True, check=False)


def previous_tag(tag: str) -> str | None:
    result = _git("describe", "--tags", "--abbrev=0", "--match", "v*", f"{tag}^")
    return result.stdout.strip() if result.returncode == 0 else None


def commits(rev_range: str) -> list[tuple[str, str]]:
    out = _git("log", "--no-merges", "--format=%H%x00%s", rev_range).stdout
    # The log format puts a NUL between the hash and the subject of each commit.
    return [cast(tuple[str, str], tuple(line.split("\0", 1))) for line in out.splitlines()]


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print("usage: changelog.py TAG", file=sys.stderr)
        return 2
    tag = argv[0]
    if _git("rev-parse", "--verify", "--quiet", f"{tag}^{{commit}}").returncode != 0:
        print(f"unknown tag: {tag}", file=sys.stderr)
        return 1
    prev = previous_tag(tag)
    print(render(tag, commits(f"{prev}..{tag}" if prev else tag)), end="")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
