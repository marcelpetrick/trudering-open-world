# SPDX-License-Identifier: GPL-3.0-or-later
"""What the tests of the pipeline share."""

from collections.abc import Hashable
from typing import Any

import pytest


@pytest.fixture(scope="session")
def ground_pictures() -> dict[Hashable, Any]:
    """The drawn ground pictures of the small worlds, by all that they are drawn from.

    A build draws 26 of them, which takes longer than all its other steps. Nearly every small
    world has the same aerial photo, so its pictures are the same bytes each time. No test depends
    on another one: a test that does not find its pictures here draws them.
    """
    return {}
