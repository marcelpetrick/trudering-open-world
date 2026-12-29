# SPDX-License-Identifier: GPL-3.0-or-later
"""Unit and integration tests for scripts/history_chart.py."""

import json
import os
import runpy
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest
from PIL import Image

from scripts import history_chart as hc

VITEST = "export default { test: { coverage: { thresholds: { lines: 97.5 } } } };\n"
PIPELINE = "python -m pytest --cov=tools --cov-fail-under=99\n"


@pytest.mark.parametrize(
    ("path", "expected"),
    [
        ("pipeline/buildings.py", "data pipeline"),
        ("pipeline/meshopt.mjs", "data pipeline"),
        ("pipeline/README.txt", None),
        ("src/main.ts", "game client"),
        ("src/audio/engine.ts", "game client"),
        ("src/audio/engine.test.ts", None),
        ("src/style.css", None),
        ("tests/unit/walker.test.ts", "unit tests"),
        ("tests/pipeline/test_build.py", "unit tests"),
        ("tests/pipeline/meshopt.test.mjs", "unit tests"),
        ("tests/tools/test_changelog.py", "unit tests"),
        ("tests/e2e/car.spec.ts", "browser tests"),
        ("tests/e2e/golden/street.png", None),
        ("docs/plan.md", "docs"),
        ("docs/reviews/2026-12-14.md", "docs"),
        ("README.md", "docs"),
        ("docs/img/history.png", None),
        ("AGENTS.md", None),
        ("scripts/history_chart.py", None),
        ("docs/Grüße 🐈.md", "docs"),
    ],
)
def test_area_of(path, expected):
    assert hc.area_of(path) == expected


@pytest.mark.parametrize(
    ("data", "expected"),
    [(b"", 0), (b"a", 1), (b"a\n", 1), (b"a\nb", 2), (b"\n\n", 2), ("é🐈\n".encode(), 1)],
)
def test_count_lines(data, expected):
    assert hc.count_lines(data) == expected


def _git(path, *args, when=0):
    stamp = f"2026-12-14T10:{when:02d}:00+01:00"
    env = dict(os.environ, GIT_AUTHOR_DATE=stamp, GIT_COMMITTER_DATE=stamp)
    base = ["git", "-C", str(path), "-c", "user.name=T", "-c", "user.email=t@example.org"]
    base += ["-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false"]
    return subprocess.run(
        [*base, *args], check=True, capture_output=True, text=True, env=env
    ).stdout.strip()


def _commit(repo, files, message, when):
    for name, text in files.items():
        path = repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    _git(repo, "add", "-A")
    _git(repo, "commit", "-q", "-m", message, when=when)
    return _git(repo, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path):
    """main: c0 (v0.1.0, annotated) - c1 - merge of a side branch (v0.2.0, lightweight)."""
    root = tmp_path / "repo"
    subprocess.run(["git", "init", "-q", "-b", "main", str(root)], check=True)
    shas = [
        _commit(
            root,
            {
                "README.md": "# Hi\nGrüße 🐈\n",
                "docs/Grüße 🐈.md": "one\ntwo\nthree",
                "vitest.config.ts": VITEST,
                "localPipeline.sh": PIPELINE,
            },
            "docs: start",
            0,
        )
    ]
    _git(root, "tag", "-a", "v0.1.0", "-m", "v0.1.0")
    _git(root, "tag", "nightly")
    shas.append(
        _commit(
            root,
            {"pipeline/a.py": "x = 1\ny = 2\n", "src/a.ts": "a\n", "src/a.test.ts": "t\n"},
            "feat: code",
            1,
        )
    )
    _git(root, "switch", "-q", "-c", "side")
    side = _commit(
        root, {"tests/unit/a.test.ts": "1\n2\n3\n", "tests/e2e/a.spec.ts": "e\n"}, "test", 2
    )
    _git(root, "tag", "v9.0.0")
    _git(root, "switch", "-q", "main")
    _git(root, "merge", "-q", "--no-ff", "-m", "merge side", "side", when=3)
    shas.append(_git(root, "rev-parse", "HEAD"))
    _git(root, "tag", "v0.2.0")
    _git(root, "tag", "v0.3.0-rc.1")
    return root, shas, side


def test_first_parent_commits_skip_side_branch(repo):
    root, shas, side = repo
    commits = hc.first_parent_commits(root, "main")
    assert [commit.sha for commit in commits] == shas
    assert side not in shas
    assert commits[1].when == datetime(2026, 12, 14, 10, 1, tzinfo=timezone(timedelta(hours=1)))


def test_line_counts_per_area(repo):
    root, _, _ = repo
    counts = hc.line_counts(root, hc.first_parent_commits(root, "main"))
    empty = dict.fromkeys(hc.AREAS, 0)
    assert counts == [
        {**empty, "docs": 5},
        {**empty, "docs": 5, "data pipeline": 2, "game client": 1},
        {
            "data pipeline": 2,
            "game client": 1,
            "unit tests": 3,
            "browser tests": 1,
            "docs": 5,
        },
    ]


def test_releases_on_first_parent_line_only(repo):
    root, _, _ = repo
    commits = hc.first_parent_commits(root, "main")
    assert hc.releases(root, commits) == [(0, "v0.1.0"), (2, "v0.2.0")]


def test_releases_without_tags(tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    sha = _commit(tmp_path, {"README.md": "x\n"}, "docs: x", 0)
    assert hc.releases(tmp_path, [hc.Commit(sha, datetime(2026, 12, 14))]) == []


def test_thresholds(repo):
    root, _, _ = repo
    assert hc.thresholds(root) == {"Python": 99.0, "TypeScript": 97.5}


@pytest.mark.parametrize(
    ("vitest", "pipeline"),
    [("thresholds: { branches: 90 }", PIPELINE), (VITEST, "pytest --cov=tools\n")],
)
def test_thresholds_missing(tmp_path, vitest, pipeline):
    (tmp_path / "vitest.config.ts").write_text(vitest, encoding="utf-8")
    (tmp_path / "localPipeline.sh").write_text(pipeline, encoding="utf-8")
    with pytest.raises(ValueError, match="no line coverage threshold"):
        hc.thresholds(tmp_path)


def test_cache_round_trip(tmp_path):
    path = tmp_path / "docs" / "img" / "cache.json"
    assert hc.load_cache(path) == {}
    cache = {"b" * 40: {"python_lines": 99.5, "measured": "2026-12-15"}, "a" * 40: {}}
    hc.save_cache(path, cache)
    assert hc.load_cache(path) == cache
    text = path.read_text(encoding="utf-8")
    assert text.startswith('{\n  "' + "a" * 40 + '": {},\n')
    assert text.endswith('    "python_lines": 99.5\n  }\n}\n')


def _commits(count):
    return [hc.Commit(f"{index:040x}", datetime(2026, 12, 14)) for index in range(count)]


@pytest.mark.parametrize(("every", "expected"), [(0, [3, 9]), (4, [0, 3, 4, 8, 9])])
def test_samples(every, expected):
    commits = _commits(10)
    picked = hc.samples(commits, [(3, "v0.2.0")], every)
    assert picked == [commits[index] for index in expected]


def test_a_release_has_a_label_only_where_there_is_room_and_the_newest_has_one():
    flags = [(0, "a"), (50, "b"), (52, "c"), (53, "d"), (90, "e")]
    assert hc.labelled(flags, 100) == [(90, "e"), (53, "d"), (0, "a")]
    assert hc.labelled([], 100) == []


class FakeRun:
    """Stands in for subprocess.run: records calls and writes coverage reports."""

    def __init__(self, python=(0, 9, 10), typescript=(0, 98.765), timeout=False):
        self.python = python
        self.typescript = typescript
        self.timeout = timeout
        self.calls = []

    def __call__(self, command, **options):
        self.calls.append((command, options))
        assert options["timeout"] == hc.TIMEOUT
        assert options["check"] is False
        if self.timeout:
            raise subprocess.TimeoutExpired(command, options["timeout"])
        if command[0] == "npm":
            code, value = self.typescript
            report = Path(command[4].removeprefix("--coverage.reportsDirectory="))
            if value is not None:
                report.mkdir(parents=True)
                summary = {"total": {"lines": {"pct": value}}}
                (report / "coverage-summary.json").write_text(json.dumps(summary))
        else:
            code, covered, statements = self.python
            report = Path(command[-1].removeprefix("--cov-report=json:"))
            if covered is not None:
                totals = {"covered_lines": covered, "num_statements": statements}
                report.write_text(json.dumps({"totals": totals}))
        return subprocess.CompletedProcess(command, code)


def test_passes():
    assert hc.passes(FakeRun(python=(0, None, 1)), ["python"], Path()) is True
    assert hc.passes(FakeRun(python=(1, None, 1)), ["python"], Path()) is False
    assert hc.passes(FakeRun(timeout=True), ["python"], Path()) is False


def test_python_coverage(tmp_path):
    (tmp_path / "tools").mkdir()
    (tmp_path / "pipeline").mkdir()
    run = FakeRun(python=(0, 2, 3))
    report = tmp_path / "py.json"
    assert hc.python_coverage(tmp_path, report, run) == 66.67
    command, options = run.calls[0]
    assert command == [
        sys.executable,
        "-m",
        "pytest",
        "-q",
        "-p",
        "no:cacheprovider",
        "--cov=pipeline",
        "--cov=tools",
        f"--cov-report=json:{report}",
    ]
    assert options["cwd"] == tmp_path


@pytest.mark.parametrize("python", [(1, 2, 3), (0, None, 3)])
def test_python_coverage_fails(tmp_path, python):
    assert hc.python_coverage(tmp_path, tmp_path / "py.json", FakeRun(python=python)) is None


def test_typescript_coverage(tmp_path):
    tree = tmp_path / "tree"
    tree.mkdir()
    run = FakeRun(typescript=(0, 100))
    assert hc.typescript_coverage(tree, tmp_path / "whole", run) == 100.0
    run = FakeRun(typescript=(0, 99.876))
    assert hc.typescript_coverage(tree, tmp_path / "vitest", run) == 99.88
    command, options = run.calls[0]
    assert command == [
        "npm",
        "test",
        "--",
        "--coverage.reporter=json-summary",
        f"--coverage.reportsDirectory={tmp_path / 'vitest'}",
        "--coverage.thresholds.lines=0",
        "--coverage.thresholds.branches=0",
    ]
    assert options["cwd"] == tree


@pytest.mark.parametrize("typescript", [(1, 99.0), (0, None)])
def test_typescript_coverage_fails(tmp_path, typescript):
    run = FakeRun(typescript=typescript)
    assert hc.typescript_coverage(tmp_path, tmp_path / "v", run) is None


def test_measure_exports_the_commit(repo):
    root, shas, _ = repo
    (root / "node_modules").mkdir()
    seen = []

    def run(command, **options):
        seen.append(sorted(p.name for p in options["cwd"].iterdir()))
        return FakeRun()(command, **options)

    assert hc.measure(root, shas[1], run) == {"python_lines": 90.0, "typescript_lines": 98.77}
    # Both suites see the installed packages: some Python tests run Node scripts.
    assert seen[0] == seen[1]
    assert "node_modules" in seen[0]
    assert "pipeline" in seen[0]
    assert "tests" not in seen[0]


def test_measure_keeps_only_passing_runs(repo):
    root, shas, _ = repo
    (root / "node_modules").mkdir()
    assert hc.measure(root, shas[0], FakeRun(python=(2, 1, 1))) == {"typescript_lines": 98.77}


def _size(path):
    with Image.open(path) as image:
        return image.size


def test_draw_without_coverage_or_releases(tmp_path):
    out = tmp_path / "img" / "chart.png"
    counts = [dict.fromkeys(hc.AREAS, 0)]
    hc.draw(out, _commits(1), counts, [], {}, {"Python": 99.0, "TypeScript": 99.0})
    assert _size(out) == (2100, 1400)


def test_draw_with_coverage_and_releases(tmp_path):
    out = tmp_path / "chart.png"
    commits = _commits(3)
    counts = [dict.fromkeys(hc.AREAS, (step + 1) * 100) for step in range(3)]
    coverage = {
        commits[0].sha: {"python_lines": 92.0},
        commits[2].sha: {"python_lines": 99.5, "typescript_lines": 99.9},
        "f" * 40: {"python_lines": 10.0},
    }
    limits = {"Python": 99.0, "TypeScript": 98.0}
    hc.draw(out, commits, counts, [(1, "v0.2.0"), (2, "v0.3.0")], coverage, limits)
    assert _size(out) == (2100, 1400)


def test_main_draws_from_git_and_cache(repo, capsys):
    root, shas, _ = repo
    hc.save_cache(root / hc.CACHE, {shas[2]: {"python_lines": 99.5}})
    assert hc.main(["--repo", str(root)]) == 0
    assert capsys.readouterr().out == "wrote docs/img/history.png\n"
    assert _size(root / hc.OUT) == (2100, 1400)


def test_main_measures_uncached_samples(repo, monkeypatch, capsys):
    root, shas, _ = repo
    hc.save_cache(root / hc.CACHE, {shas[0]: {"python_lines": 1.0}})
    results = {shas[1]: {"python_lines": 99.1}, shas[2]: {}}
    measured = []

    def fake_measure(where, sha):
        measured.append(sha)
        assert where == root
        return results[sha]

    monkeypatch.setattr(hc, "measure", fake_measure)
    assert hc.main(["--repo", str(root), "--measure", "--every", "1"]) == 0
    assert measured == shas[1:]
    today = date.today().isoformat()
    assert hc.load_cache(root / hc.CACHE) == {
        shas[0]: {"python_lines": 1.0},
        shas[1]: {"measured": today, "python_lines": 99.1},
    }
    out, err = capsys.readouterr()
    assert f"measuring {shas[1][:10]} (2026-12-14), this takes minutes\n" in out
    assert err == f"no coverage for {shas[2][:10]}: both test runs failed\n"


def test_script_entry_point(repo, monkeypatch, capsys):
    root, _, _ = repo
    monkeypatch.setattr(sys, "argv", ["history_chart.py", "--repo", str(root)])
    with pytest.raises(SystemExit) as stop:
        runpy.run_path(hc.__file__, run_name="__main__")
    assert stop.value.code == 0
    assert "wrote docs/img/history.png" in capsys.readouterr().out
