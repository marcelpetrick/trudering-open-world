# SPDX-License-Identifier: GPL-3.0-or-later
"""Unit and integration tests for tools/check_spdx.py (REQ-010)."""

import runpy
import subprocess
import sys

import pytest

from tools import check_spdx

TAG = "SPDX-License-Identifier: GPL-3.0-or-later"


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (f"# {TAG}\nprint()\n", True),
        (f"#!/usr/bin/env bash\n# {TAG}\n", True),
        (f"<!doctype html>\n<!-- {TAG} -->\n", True),
        (f"#!/bin/sh\n\n\n# {TAG}\n", False),
        (f"a\nb\n# {TAG}\n", False),
        ("# SPDX-License-Identifier: MIT\n", False),
        ("", False),
        (f"// {TAG} — Grüße 🐈\n", True),
    ],
)
def test_has_spdx(text, expected):
    assert check_spdx.has_spdx(text) is expected


@pytest.mark.parametrize(
    ("path", "expected"),
    [
        ("tools/a.py", True),
        ("localPipeline.sh", True),
        ("src/main.ts", True),
        ("eslint.config.js", True),
        ("index.html", True),
        ("src/style.css", True),
        (".github/workflows/ci.yml", True),
        (".yamllint.yaml", True),
        ("pyproject.toml", True),
        (".markdownlint-cli2.jsonc", True),
        ("package.json", False),
        ("README.md", False),
        ("docs/img/a.png", False),
        ("VERSION", False),
        ("SRC/MAIN.TS", True),
    ],
)
def test_is_source(path, expected):
    assert check_spdx.is_source(path) is expected


def test_missing_reports_only_files_without_header(tmp_path):
    good = tmp_path / "good.py"
    good.write_text(f"# {TAG}\n", encoding="utf-8")
    bad = tmp_path / "bad.ts"
    bad.write_text("export {};\n", encoding="utf-8")
    other = tmp_path / "notes.md"
    other.write_text("no header\n", encoding="utf-8")
    assert check_spdx.missing([str(good), str(bad), str(other)]) == [str(bad)]


def test_main_returns_1_and_names_the_file(tmp_path, capsys):
    bad = tmp_path / "bad.sh"
    bad.write_text("echo hi\n", encoding="utf-8")
    assert check_spdx.main([str(bad)]) == 1
    out = capsys.readouterr().out
    assert f"missing SPDX header: {bad}" in out
    assert "SPDX check: FAIL (1 of 1 source files)" in out


def test_main_returns_0_when_all_have_headers(tmp_path, capsys):
    good = tmp_path / "good.py"
    good.write_text(f"# {TAG}\n", encoding="utf-8")
    assert check_spdx.main([str(good)]) == 0
    assert "SPDX check: PASS (1 source files)" in capsys.readouterr().out


def test_git_files_lists_regular_tracked_and_untracked_files_only(tmp_path, monkeypatch):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / ".gitignore").write_text("ignored.py\n", encoding="utf-8")
    (tmp_path / "kept.py").write_text(f"# {TAG}\n", encoding="utf-8")
    (tmp_path / "ignored.py").write_text("x = 1\n", encoding="utf-8")
    (tmp_path / "dangling.py").symlink_to(tmp_path / "nowhere.py")
    monkeypatch.chdir(tmp_path)
    assert check_spdx.git_files() == [".gitignore", "kept.py"]
    assert check_spdx.main([]) == 0


def test_script_entry_point_exits_with_main_result(tmp_path, monkeypatch):
    bad = tmp_path / "bad.py"
    bad.write_text("x = 1\n", encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["check_spdx.py", str(bad)])
    with pytest.raises(SystemExit) as stop:
        runpy.run_path(check_spdx.__file__, run_name="__main__")
    assert stop.value.code == 1
