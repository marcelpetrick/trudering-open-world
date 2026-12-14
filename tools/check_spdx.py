#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check that every source file names its licence (REQ-010).

Usage: python3 tools/check_spdx.py [FILE ...]
Without FILE arguments it checks every tracked or untracked, not ignored file.
"""

import pathlib
import subprocess
import sys

TAG = "SPDX-License-Identifier: GPL-3.0-or-later"
SOURCE_SUFFIXES = {
    ".py",
    ".sh",
    ".ts",
    ".js",
    ".mjs",
    ".cjs",
    ".html",
    ".css",
    ".yml",
    ".yaml",
    ".toml",
    ".jsonc",
}


def has_spdx(text: str) -> bool:
    """True if the tag is in the first two lines after an optional shebang."""
    lines = text.splitlines()
    if lines and lines[0].startswith("#!"):
        lines = lines[1:]
    return any(TAG in line for line in lines[:2])


def is_source(path: str) -> bool:
    return pathlib.PurePath(path).suffix.lower() in SOURCE_SUFFIXES


def git_files() -> list[str]:
    """Regular files known to git: tracked or untracked, not ignored.

    Device files, sockets and broken links are skipped.
    """
    out = subprocess.run(
        ["git", "ls-files", "-co", "--exclude-standard", "-z"],
        check=True,
        capture_output=True,
    ).stdout
    names = (name for name in out.decode("utf-8").split("\0") if name)
    return sorted(name for name in names if pathlib.Path(name).is_file())


def missing(paths: list[str]) -> list[str]:
    return [
        p
        for p in paths
        if is_source(p) and not has_spdx(pathlib.Path(p).read_text(encoding="utf-8"))
    ]


def main(argv: list[str]) -> int:
    paths = argv or git_files()
    sources = [p for p in paths if is_source(p)]
    bad = missing(sources)
    for path in bad:
        print(f"missing SPDX header: {path}")
    if bad:
        print(f"SPDX check: FAIL ({len(bad)} of {len(sources)} source files)")
        return 1
    print(f"SPDX check: PASS ({len(sources)} source files)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
