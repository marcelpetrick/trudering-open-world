# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for tools/check_requirement_tests.py (REQ-044, REQ-074)."""

import pathlib
import runpy
import sys

import pytest

from tools import check_requirement_tests as check

ROOT = pathlib.Path(__file__).resolve().parents[2]
TEST = "../tests/unit/a.test.ts"
PAGE = "# Testing\n\n" + check.BEGIN + check.END + "\n## Next\n"


def row(name, verified):
    return f"| {name} | Text | Owner | M | a \\| b | {verified} |\n"


@pytest.fixture
def repo(tmp_path):
    """A repository with one test, which names the first requirement; its table is up to date."""
    for folder in ("docs", "tests/unit", ".github/workflows"):
        (tmp_path / folder).mkdir(parents=True)
    (tmp_path / "tests/unit/a.test.ts").write_text('it("REQ-001 works", ...);', encoding="utf-8")
    (tmp_path / check.WORKFLOW).write_text(
        "- part: checks\n- part: e2e\n  shard: 1/3\n- part: drive\n- part: touch\n",
        encoding="utf-8",
    )
    (tmp_path / check.TESTING).write_text(PAGE, encoding="utf-8")

    def build(*rows):
        (tmp_path / check.REQUIREMENTS).write_text(
            "| ID | Verified by |\n" + "".join(rows), encoding="utf-8"
        )
        check.main(["--write", str(tmp_path)])
        return tmp_path

    return build


def add(root, path, text):
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(text, encoding="utf-8")


def run(root, capsys):
    """The exit code and the problems of a check, without what came before."""
    capsys.readouterr()
    code = check.main([str(root)])
    return code, capsys.readouterr().err.splitlines()


def test_reads_the_id_and_the_last_cell():
    assert check.requirements("# Title\n" + row("REQ-001", "done: Prüfung 🐈")) == [
        ("REQ-001", "done: Prüfung 🐈")
    ]


@pytest.mark.parametrize(
    ("cell", "finished"),
    [
        ("open", False),
        ("Planned: unit", False),
        ("partly: unit", False),
        ("done: unit", True),
        (f"[Curve]({TEST})", True),
    ],
)
def test_finished(cell, finished):
    assert check.Requirement("REQ-001", cell).finished is finished


def test_linked_tests_ignores_other_links_and_anchors():
    cell = f"[a]({TEST}#L3), [tool](../tools/check_spdx.py), [b](tech.md), [c](../tests/unit/)"
    assert check.linked_tests(cell) == ["tests/unit/a.test.ts", "tests/unit/"]


def test_a_script_names_requirements_at_the_top_and_in_titles_only():
    text = """// SPDX
/**
 * REQ-001: the rules.
 */
import { it } from "vitest";
// REQ-002: a comment isn't a test, and "REQ-003" in it neither.
it("REQ-004 REQ-005 opens the player's door", () => {
  const near = 5; // REQ-006
  it.each([1])('REQ-007 at %s m', check);
  it(`REQ-008 at ${near} m`, check);
"""
    assert check.named_in_script(text) == {f"REQ-00{number}" for number in (1, 4, 5, 7, 8)}


def test_a_python_test_names_requirements_in_docstrings_only():
    text = '''"""Tests (REQ-001)."""
# REQ-002
def test_a():
    """REQ-003: a rule."""
    assert "REQ-004"
class TestB:
    """REQ-005."""
'''
    assert check.named_in_python(text) == {"REQ-001", "REQ-003", "REQ-005"}


def test_passes_with_a_named_test_and_counts_open_rows(repo, capsys):
    root = repo(row("REQ-001", f"done: [a]({TEST})"), row("REQ-002", "open"))
    capsys.readouterr()
    assert check.main([str(root)]) == 0
    assert capsys.readouterr().out == (
        "Requirement tests: PASS (1 finished, 1 not finished: REQ-002)\n"
    )


def test_fails_when_no_test_names_a_finished_requirement(repo, capsys):
    root = repo(row("REQ-001", "done"), row("REQ-002", f"done: [a]({TEST})"))
    assert run(root, capsys) == (
        1,
        ["Requirement tests: REQ-002: finished, but no automated test names it"],
    )


@pytest.mark.parametrize("status", ["done", "planned"])
def test_fails_when_a_linked_test_does_not_exist(repo, capsys, status):
    root = repo(row("REQ-001", f"{status}: [gone](../tests/unit/gone.test.ts)"))
    assert run(root, capsys) == (
        1,
        ["Requirement tests: REQ-001: the linked test tests/unit/gone.test.ts does not exist"],
    )


def test_fails_when_a_test_names_an_unknown_requirement(repo, capsys):
    root = repo(row("REQ-001", "done"))
    add(root, "tests/tools/test_b.py", '"""REQ-009."""\n')
    assert run(root, capsys) == (
        1,
        [
            "Requirement tests: tests/tools/test_b.py: names REQ-009, which is not in "
            "docs/requirements.md"
        ],
    )


@pytest.mark.parametrize(
    "path",
    [
        "tests/unit/b.spec.ts",
        "tests/e2e/b.test.ts",
        "tests/e2e/b.test.mjs",
        "tests/b_test.py",
        "tests/perf/b.spec.ts",
        # The workflow of this repository has no job "scenes".
        "tests/e2e/scenes/b.spec.ts",
    ],
)
def test_fails_on_a_test_file_that_runs_in_no_job(repo, capsys, path):
    root = repo(row("REQ-001", "done"))
    add(root, path, "")
    assert run(root, capsys) == (
        1,
        [f"Requirement tests: {path}: runs in no job of .github/workflows/ci.yml"],
    )


def test_writes_the_table_and_keeps_the_rest_of_the_page(repo, capsys):
    root = repo(row("REQ-001", f"done: {TEST}"), row("REQ-002", f"open: [c]({TEST})"))
    for name in ("e2e/touch.spec.ts", "e2e/car.spec.ts", "e2e/walk.spec.ts", "unit/w.real.test.ts"):
        add(root, f"tests/{name}", '("REQ-001 works")')
    add(root, "tests/pipeline/test_roads.py", '"""REQ-001."""\n')
    add(root, "tests/unit/car/a.test.ts", '("REQ-001 works")')
    add(root, "tests/perf/bench.spec.ts", '("REQ-001 by hand")')
    old = "Requirement tests: docs/testing.md: the table is old; run python3 "
    assert run(root, capsys) == (1, [f"{old}tools/check_requirement_tests.py --write"])
    assert check.main([str(root), "--write"]) == 0
    assert run(root, capsys) == (0, [])
    page = (root / check.TESTING).read_text(encoding="utf-8")
    assert page.startswith("# Testing\n\n" + check.BEGIN + "\n| Requirement | Unit | Integration |")
    assert page.endswith("\n\n" + check.END + "\n## Next\n")
    assert (
        "| REQ-001 | [a](../tests/unit/a.test.ts), [car/a](../tests/unit/car/a.test.ts) | "
        "[roads](../tests/pipeline/test_roads.py) | "
        "[car](../tests/e2e/car.spec.ts), [touch](../tests/e2e/touch.spec.ts), "
        "[walk](../tests/e2e/walk.spec.ts) | "
        "[w](../tests/unit/w.real.test.ts) | checks, drive, e2e 1/3 to 3/3, touch |\n"
        # Its row links to the test, although the test does not name it.
        "| REQ-002 (not finished) | [a](../tests/unit/a.test.ts) | – | – | – | checks |\n"
    ) in page


@pytest.mark.parametrize("page", ["# Testing\n", check.END + check.BEGIN])
def test_needs_a_place_for_the_table(repo, page):
    root = repo(row("REQ-001", "done"))
    (root / check.TESTING).write_text(page, encoding="utf-8")
    with pytest.raises(ValueError, match=r"docs/testing\.md has no place for the table"):
        check.main([str(root)])


def test_a_file_without_a_job_is_not_in_the_table():
    tests = {"REQ-001": ["tests/unit/a.spec.ts"]}
    assert "| REQ-001 | – | – | – | – | – |" in check.table(
        [check.Requirement("REQ-001", "done")], tests
    )


def test_fails_without_requirements(repo, capsys):
    root = repo()
    (root / "tests/unit/a.test.ts").write_text("", encoding="utf-8")
    assert run(root, capsys) == (
        1,
        ["Requirement tests: docs/requirements.md: no requirement found"],
    )


def test_this_repository_passes(monkeypatch, capsys):
    monkeypatch.chdir(ROOT)
    monkeypatch.setattr(sys, "argv", ["check_requirement_tests.py"])
    with pytest.raises(SystemExit) as result:
        runpy.run_path(str(ROOT / "tools/check_requirement_tests.py"), run_name="__main__")
    assert result.value.code == 0, capsys.readouterr().err


def test_the_patterns_match_the_runner_settings():
    for pattern, config in (
        ("tests/unit/**/*.test.ts", "vitest.config.ts"),
        ("tests/pipeline/*.test.mjs", "localPipeline.sh"),
        ("tests/perf/bench.config.ts budget.spec.ts", "localPipeline.sh"),
        ('testDir: "tests/e2e"', "playwright.config.ts"),
        ('testpaths = ["tests"]', "pyproject.toml"),
    ):
        assert pattern in (ROOT / config).read_text(encoding="utf-8")
