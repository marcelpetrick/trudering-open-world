#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check that the requirements and the automated tests fit together (REQ-044, REQ-074).

Usage: python3 tools/check_requirement_tests.py [--write] [ROOT]
A test names a requirement with "REQ-022" in a test title, in the comment at the top of the file or
in a Python docstring. The check fails when

- a finished requirement is named by no test, or a test names a requirement that does not exist;
- a test file that a requirement links to does not exist;
- a test file runs in no job of ci.yml;
- the table of requirements, tests and jobs in docs/testing.md is old. --write renews it. The
  table holds the tests that name a requirement and those that its row links to.

Requirements that are still open are only counted.
"""

import ast
import fnmatch
import pathlib
import re
import sys
from typing import NamedTuple

REQUIREMENTS = "docs/requirements.md"
TESTING = "docs/testing.md"
WORKFLOW = ".github/workflows/ci.yml"
BEGIN = "<!-- requirement-tests: begin, written by tools/check_requirement_tests.py --write -->\n"
END = "<!-- requirement-tests: end -->\n"
NUMBER = re.compile(r"REQ-\d{3}")
LINK = re.compile(r"\]\(([^)#\s]+)(?:#[^)]*)?\)")
STRING = re.compile(r"""(["'`])(?:(?!\1).)*\1""")
UNFINISHED = ("open", "planned", "partly")
TEST_FILES = ("tests/**/*.test.*", "tests/**/*.spec.*", "tests/**/test_*.py", "tests/**/*_test.py")
CHECKS = "checks"
SHARDS = "e2e 1/3 to 3/3"
# The files of the project chromium-drive.
DRIVE = (
    *("border", "borrow", "race"),
    *("arrest", "bicycle", "boost", "bus", "car*", "checks", "honk", "leave_call"),
    *("missions", "npc_ai", "plane", "police", "repair_fps", "speedometer"),
    *("stunts", "tracks", "traffic", "vehicles"),
)


class Runner(NamedTuple):
    """Where the test files of one pattern run. The first pattern that fits a file counts."""

    pattern: str
    level: str
    job: str


# tests/tools/test_playwright_port.py compares these jobs with those of playwright.config.ts.
RUNNERS = (
    Runner("tests/unit/*.real.test.ts", "Acceptance", CHECKS),  # the shipped world
    Runner("tests/unit/*.test.ts", "Unit", CHECKS),  # vitest.config.ts
    Runner("tests/pipeline/test_*_acceptance.py", "Acceptance", CHECKS),  # the shipped world
    Runner("tests/pipeline/*.test.mjs", "Integration", CHECKS),  # node --test in localPipeline.sh
    Runner("tests/pipeline/test_*.py", "Integration", CHECKS),  # pyproject.toml
    Runner("tests/tools/test_*.py", "Unit", CHECKS),  # pyproject.toml
    Runner("tests/e2e/touch.spec.ts", "Browser", "touch"),
    Runner("tests/e2e/scenes/car_*.spec.ts", "Browser", "touch"),
    Runner("tests/e2e/scenes/movement.spec.ts", "Browser", "touch"),
    Runner("tests/e2e/scenes/*.spec.ts", "Browser", "scenes"),
    *(Runner(f"tests/e2e/{name}.spec.ts", "Browser", "drive") for name in DRIVE),
    Runner("tests/e2e/*.spec.ts", "Browser", SHARDS),
    Runner("tests/perf/budget.spec.ts", "Browser", "e2e 1/3"),  # localPipeline.sh
)
LEVELS = ("Unit", "Integration", "Browser", "Acceptance")
# Measurements that a person starts, with the reason. They prove no requirement.
BY_HAND = {
    "tests/perf/bench.spec.ts": "compares two builds on a quiet machine",
    "tests/perf/profile.spec.ts": "measures frame times on a real graphics card",
    "tests/perf/recorded.spec.ts": "compares the numbers of six recorded runs with stored texts",
    "tests/perf/scenes.spec.ts": "plays the typical scenes for a comparison on one machine",
}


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


def test_files(root: pathlib.Path) -> list[str]:
    paths = {path for pattern in TEST_FILES for path in root.glob(pattern)}
    return sorted(path.relative_to(root).as_posix() for path in paths)


def runner_of(path: str) -> Runner | None:
    return next((runner for runner in RUNNERS if fnmatch.fnmatchcase(path, runner.pattern)), None)


def named_in_python(text: str) -> set[str]:
    nodes = (ast.Module, ast.ClassDef, ast.FunctionDef)
    docs = [
        ast.get_docstring(node) or ""
        for node in ast.walk(ast.parse(text))
        if isinstance(node, nodes)
    ]
    return set(NUMBER.findall("\n".join(docs)))


def named_in_script(text: str) -> set[str]:
    """The numbers in the comment at the top and in strings such as test titles."""
    named: set[str] = set()
    top = True
    for line in text.splitlines():
        comment = line.lstrip().startswith(("//", "/*", "*"))
        top = top and comment
        if top:
            named.update(NUMBER.findall(line))
        elif not comment:
            named.update(NUMBER.findall(" ".join(match[0] for match in STRING.finditer(line))))
    return named


def tests_by_requirement(root: pathlib.Path) -> dict[str, list[str]]:
    """The test files that name each requirement."""
    named: dict[str, list[str]] = {}
    for path in test_files(root):
        if path in BY_HAND:
            continue
        text = (root / path).read_text(encoding="utf-8")
        for name in (named_in_python if path.endswith(".py") else named_in_script)(text):
            named.setdefault(name, []).append(path)
    return named


def proofs(
    root: pathlib.Path, items: list[Requirement], named: dict[str, list[str]]
) -> dict[str, list[str]]:
    """The test files that name each requirement or that its row links to."""
    files = set(test_files(root))
    return {
        item.name: sorted(
            {*named.get(item.name, []), *(files.intersection(linked_tests(item.verified)))}
        )
        for item in items
    }


def requirement_problems(
    root: pathlib.Path, items: list[Requirement], named: dict[str, list[str]]
) -> list[str]:
    problems = []
    for item in items:
        problems += [
            f"{item.name}: the linked test {link} does not exist"
            for link in linked_tests(item.verified)
            if not (root / link).exists()
        ]
        if item.finished and item.name not in named:
            problems.append(f"{item.name}: finished, but no automated test names it")
    known = {item.name for item in items}
    problems += [
        f"{path}: names {name}, which is not in {REQUIREMENTS}"
        for name in sorted(named.keys() - known)
        for path in named[name]
    ]
    return problems


def job_problems(root: pathlib.Path) -> list[str]:
    """Test files that run in no job of the workflow."""
    parts = set(re.findall(r"- part: (\w+)", (root / WORKFLOW).read_text(encoding="utf-8")))
    problems = []
    for path in test_files(root):
        runner = runner_of(path)
        if path not in BY_HAND and not (runner and runner.job.split()[0] in parts):
            problems.append(f"{path}: runs in no job of {WORKFLOW}")
    return problems


def table(items: list[Requirement], tests: dict[str, list[str]]) -> str:
    """One row per requirement: its tests on each level, and the jobs that run them."""
    lines = [
        f"| Requirement | {' | '.join(LEVELS)} | CI jobs |",
        "|---" * (len(LEVELS) + 2) + "|",
    ]
    for item in items:
        cells: dict[str, list[str]] = {level: [] for level in LEVELS}
        jobs = set()
        for path in tests[item.name]:
            if runner := runner_of(path):
                folder, _, file = path.removeprefix("tests/").partition("/")[2].rpartition("/")
                short = f"{folder}/{file}".strip("/").partition(".")[0].removeprefix("test_")
                cells[runner.level].append(f"[{short}](../{path})")
                jobs.add(runner.job)
        name = item.name if item.finished else f"{item.name} (not finished)"
        row = [name, *(", ".join(cells[level]) for level in LEVELS), ", ".join(sorted(jobs))]
        lines.append(f"| {' | '.join(cell or '–' for cell in row)} |")
    lines += ["", "Started by hand, so they prove no requirement:", ""]
    lines += [f"- [{path}](../{path}) {reason}." for path, reason in BY_HAND.items()]
    return "\n".join(lines) + "\n"


def renewed(text: str, content: str) -> str:
    """The page with the new table between its two marks."""
    before, begin, rest = text.partition(BEGIN)
    _, end, after = rest.partition(END)
    if not (begin and end):
        raise ValueError(f"{TESTING} has no place for the table of requirements and tests")
    return f"{before}{begin}\n{content}\n{end}{after}"


def main(argv: list[str]) -> int:
    write = "--write" in argv
    folders = [argument for argument in argv if argument != "--write"]
    root = pathlib.Path(folders[0] if folders else ".")
    items = requirements((root / REQUIREMENTS).read_text(encoding="utf-8"))
    named = tests_by_requirement(root)
    problems = requirement_problems(root, items, named) + job_problems(root)
    if not items:
        problems.append(f"{REQUIREMENTS}: no requirement found")
    page = (root / TESTING).read_text(encoding="utf-8")
    new = renewed(page, table(items, proofs(root, items, named)))
    if write:
        (root / TESTING).write_text(new, encoding="utf-8")
    elif new != page:
        problems.append(
            f"{TESTING}: the table is old; run python3 tools/check_requirement_tests.py --write"
        )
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
