# SPDX-License-Identifier: GPL-3.0-or-later
"""Load the Playwright configuration without starting a browser or server."""

import functools
import json
import os
import re
import subprocess
from pathlib import Path

import pytest

from tools import check_requirement_tests as check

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
    """D-026: the touch and scenes jobs take their projects, the e2e shards take the others."""
    full, e2e, touch, scenes = (projects(part) for part in ("all", "e2e", "touch", "scenes"))
    devices = ["iphone-14", "iphone-14-landscape", "pixel-7", "ipad-pro-11"]
    assert touch == ["scene-build", *devices, "scenes-motion"]
    assert scenes == ["scene-build", "scenes", "production"]
    assert e2e == ["chromium"]
    # The build for the scenes has no tests of its own, so both parts may have it.
    assert sorted([*e2e, *touch, *scenes[1:]]) == sorted(full)


def test_scenes_with_a_reference_picture_never_run_beside_the_full_game():
    """D-026: a busy second worker can delay a picture, so these scenes have their own job."""
    others = [*browser_tests("e2e"), *browser_tests("touch")]
    beside = set(re.findall(r"(\S+\.spec\.ts):", "\n".join(others)))
    assert {"smoke.spec.ts", "touch.spec.ts"} <= beside
    pictures = {
        str(path.relative_to(ROOT / "tests/e2e"))
        for path in (ROOT / "tests/e2e/scenes").glob("*.spec.ts")
        if "toHaveScreenshot" in path.read_text(encoding="utf-8")
    }
    assert len(pictures) >= 5
    assert not beside & pictures


# The jobs of ci.yml. The checks and e2e names are required checks on GitHub: do not change them.
JOBS = [
    ("checks", None),
    ("e2e", "1/3"),
    ("e2e", "2/3"),
    ("e2e", "3/3"),
    ("touch", None),
    ("scenes", None),
]


def test_ci_starts_each_job_once():
    workflow = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    jobs = re.findall(r"- part: (\w+)(?:\n +shard: (\d/\d))?\n", workflow)
    assert [(part, shard or None) for part, shard in jobs] == JOBS
    shard = "${{ matrix.shard && format(' {0}', matrix.shard) || '' }}"
    assert f"    name: localPipeline.sh (${{{{ matrix.part }}}}{shard})\n" in workflow


def test_every_browser_test_runs_in_exactly_one_job():
    everything = browser_tests("all")
    jobs = [browser_tests(part, shard) for part, shard in JOBS if part != "checks"]
    assert all(jobs)
    assert len(everything) == len(set(everything))
    assert sorted(test for job in jobs for test in job) == sorted(everything)


def test_the_table_of_tests_names_the_job_of_every_browser_test_file():
    """REQ-074: the jobs in docs/testing.md are those in which Playwright runs the files."""
    listed = {
        (f"tests/e2e/{path}", part)
        for part in ("e2e", "touch", "scenes")
        for path in re.findall(r"(\S+\.spec\.ts):", "\n".join(browser_tests(part)))
    }
    files = [path for path in check.test_files(ROOT) if path.startswith("tests/e2e/")]
    assert listed == {(path, check.runner_of(path).job.split()[0]) for path in files}


@functools.cache
def browser_tests(part, shard=None):
    """The tests that localPipeline.sh runs with these settings, as Playwright lists them."""
    env = os.environ.copy()
    env.pop("PW_PORT", None)
    env["PIPELINE_PART"] = part
    shard_args = [f"--shard={shard}"] if shard else []
    result = subprocess.run(
        ["npx", "playwright", "test", "--list", *shard_args],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
        timeout=60,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    lines = (line.strip() for line in result.stdout.splitlines())
    return [line for line in lines if line.startswith("[")]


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
