# SPDX-License-Identifier: GPL-3.0-or-later
"""Unit and integration tests for tools/changelog.py."""

import runpy
import subprocess
import sys

import pytest

from tools import changelog

SHA = "0123456789abcdef0123456789abcdef01234567"


@pytest.mark.parametrize(
    ("subject", "expected"),
    [
        ("feat(world): add trees", ("feat", "world", False, "add trees")),
        ("fix: handle an empty field", ("fix", None, False, "handle an empty field")),
        ("feat(api)!: drop v1", ("feat", "api", True, "drop v1")),
        ("docs(readme): Grüße 🐈", ("docs", "readme", False, "Grüße 🐈")),
        ("Merge branch main", None),
        ("feat:missing space", None),
        ("Feat: capital type", None),
    ],
)
def test_parse(subject, expected):
    assert changelog.parse(subject) == expected


@pytest.mark.parametrize(
    ("subject", "expected"),
    [
        ("feat: a", "Features"),
        ("fix: a", "Fixes"),
        ("perf: a", "Performance"),
        ("docs: a", "Documentation"),
        ("chore: a", "Other changes"),
        ("random text", "Other changes"),
    ],
)
def test_section(subject, expected):
    assert changelog.section(subject) == expected


def test_render_groups_in_fixed_order_and_marks_breaking():
    text = changelog.render(
        "v0.2.0",
        [
            (SHA, "chore: tidy"),
            (SHA, "fix(hud): show version"),
            (SHA, "feat(scene)!: new sky"),
            (SHA, "Initial import"),
        ],
    )
    assert text == (
        "## v0.2.0\n"
        "\n"
        "### Features\n"
        "\n"
        "- **BREAKING** **scene:** new sky (0123456)\n"
        "\n"
        "### Fixes\n"
        "\n"
        "- **hud:** show version (0123456)\n"
        "\n"
        "### Other changes\n"
        "\n"
        "- chore: tidy (0123456)\n"
        "- Initial import (0123456)\n"
    )


def test_render_without_commits():
    assert changelog.render("v0.2.1", []) == "## v0.2.1\n\nNo changes.\n"


def _git(path, *args):
    base = ["git", "-C", str(path), "-c", "user.name=T", "-c", "user.email=t@example.org"]
    return subprocess.run([*base, *args], check=True, capture_output=True, text=True).stdout


@pytest.fixture
def repo(tmp_path, monkeypatch):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    _git(tmp_path, "commit", "-q", "--allow-empty", "-m", "chore: start")
    _git(tmp_path, "tag", "-a", "v0.1.0", "-m", "v0.1.0")
    _git(tmp_path, "commit", "-q", "--allow-empty", "-m", "feat(car): drive")
    _git(tmp_path, "commit", "-q", "--allow-empty", "-m", "fix: brake")
    _git(tmp_path, "tag", "v0.2.0")
    monkeypatch.chdir(tmp_path)
    return tmp_path


def test_previous_tag(repo):
    assert changelog.previous_tag("v0.2.0") == "v0.1.0"
    assert changelog.previous_tag("v0.1.0") is None


def test_commits_in_range_newest_first(repo):
    subjects = [subject for _, subject in changelog.commits("v0.1.0..v0.2.0")]
    assert subjects == ["fix: brake", "feat(car): drive"]


def test_main_prints_changes_since_previous_tag(repo, capsys):
    assert changelog.main(["v0.2.0"]) == 0
    out = capsys.readouterr().out
    assert out.startswith("## v0.2.0\n\n### Features\n\n- **car:** drive (")
    assert "- brake (" in out
    assert "chore: start" not in out


def test_main_first_tag_uses_full_history(repo, capsys):
    assert changelog.main(["v0.1.0"]) == 0
    assert "- chore: start (" in capsys.readouterr().out


def test_main_fails_for_unknown_tag(repo, capsys):
    assert changelog.main(["v9.9.9"]) == 1
    assert "unknown tag: v9.9.9" in capsys.readouterr().err


def test_main_without_tag_prints_usage(capsys):
    assert changelog.main([]) == 2
    assert "usage: changelog.py TAG" in capsys.readouterr().err


def test_script_entry_point(repo, monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["changelog.py", "v0.2.0"])
    with pytest.raises(SystemExit) as stop:
        runpy.run_path(changelog.__file__, run_name="__main__")
    assert stop.value.code == 0
    assert "## v0.2.0" in capsys.readouterr().out
