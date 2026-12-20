#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check that the requirements and the automated tests fit together (REQ-044).

Usage: python3 tools/check_requirement_tests.py [ROOT]
It fails when a finished requirement names no test, when a linked test does not exist, or when
a test file is collected by no runner. Requirements that are still open are only counted.
"""

import pathlib
import re
import sys
from typing import NamedTuple

REQUIREMENTS = "docs/requirements.md"
LINK = re.compile(r"\]\(([^)#\s]+)(?:#[^)]*)?\)")
UNFINISHED = ("open", "planned", "partly")
# Finished requirements that no test file can check, with the reason.
WITHOUT_TEST = {
    "REQ-011": "the toolchain step of localPipeline.sh checks the versions",
    "REQ-013": "a rule about what the repository must not contain, checked in review",
}
# Where each runner looks for tests. Keep this in step with the named file.
RUNNERS = (
    "tests/unit/**/*.test.ts",  # vitest.config.ts
    "tests/e2e/**/*.spec.ts",  # playwright.config.ts
    "tests/pipeline/*.test.mjs",  # node --test in localPipeline.sh
    "tests/**/test_*.py",  # pyproject.toml
    "tests/perf/*.spec.ts",  # the profiling run by hand, see docs/perf.md
)
TEST_FILES = ("tests/**/*.test.*", "tests/**/*.spec.*", "tests/**/test_*.py", "tests/**/*_test.py")


class Requirement(NamedTuple):
    name: str
    verified: str

    @property
    def finished(self) -> bool:
        return not self.verified.casefold().startswith(UNFINISHED)


def requirements(text: str) -> list[Requirement]:
    """The ID and the last cell of every row of the requirements table."""
    found = []
    for line in text.splitlines():
        if line.startswith("| REQ-"):
            cells = [cell.strip() for cell in re.split(r"(?<!\\)\|", line)]
            found.append(Requirement(cells[1], cells[-2]))
    return found


def linked_tests(cell: str) -> list[str]:
    """Paths under tests/ that a table cell links to, relative to the repository root."""
    return [link.removeprefix("../") for link in LINK.findall(cell) if link.startswith("../tests/")]


def requirement_problems(root: pathlib.Path, items: list[Requirement]) -> list[str]:
    problems = []
    for item in items:
        links = linked_tests(item.verified)
        problems += [
            f"{item.name}: the linked test {link} does not exist"
            for link in links
            if not (root / link).exists()
        ]
        if item.finished and not links and item.name not in WITHOUT_TEST:
            problems.append(f"{item.name}: finished, but it names no automated test")
    return problems


def uncollected(root: pathlib.Path) -> list[str]:
    """Test files that no runner picks up."""
    collected = {path for pattern in RUNNERS for path in root.glob(pattern)}
    tests = {path for pattern in TEST_FILES for path in root.glob(pattern)}
    return [
        f"{path.relative_to(root).as_posix()}: no runner collects this test file"
        for path in sorted(tests - collected)
    ]


def main(argv: list[str]) -> int:
    root = pathlib.Path(argv[0] if argv else ".")
    items = requirements((root / REQUIREMENTS).read_text(encoding="utf-8"))
    problems = requirement_problems(root, items) + uncollected(root)
    if not items:
        problems.append(f"{REQUIREMENTS}: no requirement found")
    for problem in problems:
        print(f"Requirement tests: {problem}", file=sys.stderr)
    waiting = [item.name for item in items if not item.finished]
    print(
        f"Requirement tests: {'FAIL' if problems else 'PASS'} "
        f"({len(items) - len(waiting)} finished, {len(waiting)} not finished"
        f"{': ' + ', '.join(waiting) if waiting else ''})"
    )
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
