# SPDX-License-Identifier: GPL-3.0-or-later
"""The tool tests build throwaway git repositories; they must never touch the real one (REQ-012)."""

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GIT_TESTS = [
    "tests/tools/test_check_version.py",
    "tests/tools/test_changelog.py",
    "tests/tools/test_history_chart.py",
]


def _git(repo, *args):
    return subprocess.run(
        ["git", "-C", str(repo), *args], check=True, capture_output=True, text=True
    ).stdout


def test_inherited_git_location_does_not_leak_into_the_tests(tmp_path):
    # A run started from a git hook or a sandbox can inherit GIT_DIR and GIT_WORK_TREE.
    # Then `git -C <tmp>` and `git init <tmp>` act on that repository instead of the tmp one.
    decoy = tmp_path / "decoy"
    work = tmp_path / "work"
    work.mkdir()
    subprocess.run(["git", "init", "-q", str(decoy)], check=True)
    env = {
        **os.environ,
        "GIT_DIR": str(decoy / ".git"),
        "GIT_WORK_TREE": str(work),
        "GIT_INDEX_FILE": str(decoy / ".git" / "index"),
    }
    result = subprocess.run(
        [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "--no-cov", *GIT_TESTS],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stdout[-2000:] + result.stderr[-2000:]
    assert _git(decoy, "for-each-ref") == ""
    worktree = subprocess.run(
        ["git", "-C", str(decoy), "config", "--get", "core.worktree"], check=False
    )
    assert worktree.returncode == 1  # not set
    assert list(work.iterdir()) == []
