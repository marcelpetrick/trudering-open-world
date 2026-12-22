# SPDX-License-Identifier: GPL-3.0-or-later
"""Load the Playwright configuration without starting a browser or server."""

import json
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize(
    ("value", "port"),
    [(None, 4173), ("4392", 4392), ("01", 1), ("65535", 65535)],
)
def test_configured_port(value, port):
    result = load_config(value)
    assert result.returncode == 0, result.stderr
    url = f"http://127.0.0.1:{port}/"
    assert json.loads(result.stdout)[:3] == [
        url,
        url,
        f"npm run preview -- --port {port} --strictPort",
    ]


@pytest.mark.parametrize(
    "value", ["", "0", "65536", "-1", "1.5", "1e3", " 4392", "abc", "\uff11\uff12"]
)
def test_invalid_port(value):
    result = load_config(value)
    assert result.returncode == 1, result.stdout
    assert "Error: PW_PORT must be an integer from 1 to 65535" in result.stderr


def test_the_parts_of_ci_together_run_every_browser_project_once():
    """D-026: the touch job takes the devices, the e2e shards take every other project."""
    full, e2e, touch = (projects(part) for part in ("all", "e2e", "touch"))
    assert touch == ["iphone-14", "iphone-14-landscape", "pixel-7", "ipad-pro-11"]
    assert "chromium" in e2e
    assert sorted(e2e + touch) == sorted(full)


def projects(part):
    result = load_config(None, PIPELINE_PART=part)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)[3:]


def load_config(value, **settings):
    env = os.environ.copy()
    env.pop("PW_PORT", None)
    env.pop("PIPELINE_PART", None)
    env.update(settings)
    if value is not None:
        env["PW_PORT"] = value
    return subprocess.run(
        [
            "node",
            "--input-type=module",
            "--eval",
            """
              import config from './playwright.config.ts';
              console.log(JSON.stringify([
                config.use.baseURL, config.webServer.url, config.webServer.command,
                ...config.projects.map(({ name }) => name),
              ]));
            """,
        ],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
        timeout=10,
    )
