# SPDX-License-Identifier: GPL-3.0-or-later
"""Unit and integration tests for tools/check_version.py (REQ-014)."""

import runpy
import subprocess
import sys

import pytest

from tools import check_version


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("0.1.30\n", (0, 1, 30)),
        ("0.0.0", (0, 0, 0)),
        ("1.2.3", (1, 2, 3)),
    ],
)
def test_parse_accepts_semver(text, expected):
    assert check_version.parse(text) == expected


@pytest.mark.parametrize(
    "text", ["", "0.1", "0.1.2.3", "v0.1.2", "0.01.2", "0.1.2-rc.1", " 0.1.2", "0.1.x", "0.1.٣"]
)
def test_parse_rejects_other_text(text):
    with pytest.raises(ValueError, match=r"not a MAJOR.MINOR.PATCH version"):
        check_version.parse(text)


def test_errors_for_valid_major_zero_is_empty():
    assert check_version.errors("0.2.0\n", None) == []


def test_errors_for_major_one():
    assert check_version.errors("1.0.0", None) == ["major version must stay 0, found 1.0.0"]


def test_errors_for_bad_text():
    assert check_version.errors("abc", None) == ["'abc' is not a MAJOR.MINOR.PATCH version"]


def test_errors_when_parent_has_same_version():
    assert check_version.errors("0.1.5", "0.1.5\n") == [
        "VERSION 0.1.5 equals the parent commit; bump the patch number"
    ]


def test_errors_when_parent_differs():
    assert check_version.errors("0.1.6", "0.1.5\n") == []


def _repo(tmp_path, *versions):
    run = ["git", "-C", str(tmp_path), "-c", "user.name=T", "-c", "user.email=t@example.org"]
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    for v in versions:
        (tmp_path / "VERSION").write_text(v + "\n", encoding="utf-8")
        subprocess.run([*run, "add", "VERSION"], check=True)
        subprocess.run([*run, "commit", "-q", "--allow-empty", "-m", f"chore: {v}"], check=True)


def test_parent_version_reads_previous_commit(tmp_path, monkeypatch):
    _repo(tmp_path, "0.1.0", "0.1.1")
    monkeypatch.chdir(tmp_path)
    assert check_version.parent_version() == "0.1.0\n"


def test_parent_version_is_none_on_first_commit(tmp_path, monkeypatch):
    _repo(tmp_path, "0.1.0")
    monkeypatch.chdir(tmp_path)
    assert check_version.parent_version() is None


def test_main_passes_and_prints_version(tmp_path, monkeypatch, capsys):
    _repo(tmp_path, "0.1.0", "0.1.1")
    monkeypatch.chdir(tmp_path)
    assert check_version.main(["--against-parent"]) == 0
    assert "VERSION check: PASS (0.1.1)" in capsys.readouterr().out


def test_main_fails_without_bump(tmp_path, monkeypatch, capsys):
    _repo(tmp_path, "0.1.0", "0.1.0")
    monkeypatch.chdir(tmp_path)
    assert check_version.main(["--against-parent"]) == 1
    out = capsys.readouterr().out
    assert "VERSION 0.1.0 equals the parent commit" in out
    assert "VERSION check: FAIL" in out


def test_main_without_flag_ignores_parent(tmp_path, monkeypatch, capsys):
    _repo(tmp_path, "0.1.0", "0.1.0")
    monkeypatch.chdir(tmp_path)
    assert check_version.main([]) == 0
    assert "VERSION check: PASS (0.1.0)" in capsys.readouterr().out


def test_script_entry_point(tmp_path, monkeypatch):
    _repo(tmp_path, "2.0.0")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(sys, "argv", ["check_version.py"])
    with pytest.raises(SystemExit) as stop:
        runpy.run_path(check_version.__file__, run_name="__main__")
    assert stop.value.code == 1
