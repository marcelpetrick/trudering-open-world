#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check the VERSION file (REQ-014).

Usage: python3 tools/check_version.py [--against-parent]
It passes when VERSION is MAJOR.MINOR.PATCH with major 0. With --against-parent it also
fails when VERSION equals the one in the parent commit (CI runs it this way).
"""

import pathlib
import re
import subprocess
import sys

SEMVER = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")


def parse(text: str) -> tuple[int, int, int]:
    value = text.removesuffix("\n")
    match = SEMVER.fullmatch(value)
    if not match:
        raise ValueError(f"{value!r} is not a MAJOR.MINOR.PATCH version")
    major, minor, patch = (int(part) for part in match.groups())
    return major, minor, patch


def errors(text: str, parent: str | None) -> list[str]:
    try:
        major, minor, patch = parse(text)
    except ValueError as err:
        return [str(err)]
    version = f"{major}.{minor}.{patch}"
    found = []
    if major != 0:
        found.append(f"major version must stay 0, found {version}")
    if parent is not None and parent.strip() == version:
        found.append(f"VERSION {version} equals the parent commit; bump the patch number")
    return found


def parent_version() -> str | None:
    result = subprocess.run(
        ["git", "show", "HEAD~1:VERSION"], capture_output=True, text=True, check=False
    )
    return result.stdout if result.returncode == 0 else None


def main(argv: list[str]) -> int:
    text = pathlib.Path("VERSION").read_text(encoding="utf-8")
    parent = parent_version() if "--against-parent" in argv else None
    found = errors(text, parent)
    for message in found:
        print(message)
    if found:
        print("VERSION check: FAIL")
        return 1
    print(f"VERSION check: PASS ({text.strip()})")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
