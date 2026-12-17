# SPDX-License-Identifier: GPL-3.0-or-later
"""Shared fixtures for the tool tests."""

import pytest

# Variables that point git at a repository, index or object store. A run started from a git hook
# or a sandbox can inherit them; then `git -C <tmp>` and `git init <tmp>` act on the real
# repository.
GIT_LOCATION = (
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
    "GIT_PREFIX",
)


@pytest.fixture(autouse=True)
def isolated_git(monkeypatch):
    """Every tool test sees only the throwaway repositories it creates."""
    for name in GIT_LOCATION:
        monkeypatch.delenv(name, raising=False)
