# SPDX-License-Identifier: GPL-3.0-or-later
"""Read the workflow files of GitHub Actions and run their shell steps (REQ-012, D-026)."""

import os
import re
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
FOLDER = ROOT / ".github/workflows"
CI = yaml.safe_load((FOLDER / "ci.yml").read_text(encoding="utf-8"))
RELEASE = yaml.safe_load((FOLDER / "release.yml").read_text(encoding="utf-8"))
TIME_OF_TAG = "$" + "{{ needs.tag.outputs.release-time }}"
ON = True  # YAML 1.1 reads the key "on" as a truth value.
READ = {"contents": "read"}


def step(job, name):
    return next(step for step in job["steps"] if step["name"] == name)


def actions(job):
    return [step["uses"].partition("@")[0] for step in job["steps"] if "uses" in step]


def run_step(job, name, cwd, **env):
    """Run the shell text of a step as the runner does: from a file."""
    script = cwd / "step.sh"
    script.write_text(step(job, name)["run"], encoding="utf-8")
    return subprocess.run(
        ["bash", "-e", script],
        cwd=cwd,
        env={"PATH": os.environ["PATH"], **env},
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
        timeout=20,
    )


def test_a_tag_starts_only_the_release():
    assert CI[ON]["push"] == {"branches": ["**"]}
    assert set(CI[ON]) == {"push", "pull_request"}
    assert RELEASE[ON] == {"push": {"tags": ["v*"]}}


def test_the_job_names_on_branches_are_those_that_the_branch_protection_requires():
    """D-026: GitHub knows a required check only by its name."""
    assert list(CI["jobs"]) == ["pipeline", "badges"]
    names = [
        f"localPipeline.sh ({' '.join(entry.values())})"
        for entry in CI["jobs"]["pipeline"]["strategy"]["matrix"]["include"]
    ]
    assert names == [
        "localPipeline.sh (checks)",
        "localPipeline.sh (e2e 1/3)",
        "localPipeline.sh (e2e 2/3)",
        "localPipeline.sh (e2e 3/3)",
        "localPipeline.sh (drive 1/4)",
        "localPipeline.sh (drive 2/4)",
        "localPipeline.sh (drive 3/4)",
        "localPipeline.sh (drive 4/4)",
        "localPipeline.sh (touch 1/2)",
        "localPipeline.sh (touch 2/2)",
        "localPipeline.sh (scenes 1/2)",
        "localPipeline.sh (scenes 2/2)",
    ]
    assert CI["jobs"]["pipeline"]["strategy"]["fail-fast"] is False


def test_the_release_runs_the_same_jobs_as_ci():
    """REQ-012, D-026: a job or a setting that changes in one file must change in both."""
    ci, release = CI["jobs"]["pipeline"], RELEASE["jobs"]["tests"]
    assert release["strategy"] == ci["strategy"]
    assert release["timeout-minutes"] == ci["timeout-minutes"]
    assert release["runs-on"] == ci["runs-on"]
    only_in_ci = {"Cache Playwright browsers", "Upload the coverage badges"}
    names = [used["name"] for used in ci["steps"] if used["name"] not in only_in_ci]
    assert [used["name"] for used in release["steps"]] == names
    for name in names:
        ours, theirs = step(release, name), step(ci, name)
        assert ours.get("uses") == theirs.get("uses")
        assert ours.get("if") == theirs.get("if")
    ours, theirs = (step(job, "Run ./localPipeline.sh") for job in (release, ci))
    assert ours == {**theirs, "env": {**theirs["env"], "RELEASE_TIME": TIME_OF_TAG}}
    # The names differ, so a red release never counts as a red required check of the commit.
    assert release["name"] == ci["name"].replace("localPipeline.sh", "Release test")


def test_the_release_is_published_only_after_all_tests_and_the_build():
    jobs = RELEASE["jobs"]
    assert {name: job.get("needs") for name, job in jobs.items()} == {
        "tag": None,
        "tests": "tag",
        "build": "tag",
        "publish": ["tests", "build"],
        "deploy": ["build", "publish"],
    }
    # Without a condition GitHub starts a job only when every job before it is green.
    assert not [name for name, job in jobs.items() if "if" in job]


def test_every_job_has_only_the_rights_that_it_needs():
    assert CI["permissions"] == RELEASE["permissions"] == READ
    rights = {
        f"{file}: {name}": job["permissions"]
        for file, workflow in (("ci", CI), ("release", RELEASE))
        for name, job in workflow["jobs"].items()
    }
    assert rights == {
        "ci: pipeline": READ,
        "ci: badges": {"contents": "write"},
        "release: tag": READ,
        "release: tests": READ,
        "release: build": READ,
        "release: publish": {"contents": "write"},
        "release: deploy": {"pages": "write", "id-token": "write"},
    }
    assert CI["jobs"]["badges"]["if"] == (
        "github.event_name == 'push' && github.ref == 'refs/heads/main'"
    )


def test_no_job_of_the_release_uses_a_cache():
    """A cache that somebody else could fill must not reach the published files."""
    for name, job in RELEASE["jobs"].items():
        assert "actions/cache" not in actions(job)
        for used in job["steps"]:
            settings = used.get("with", {})
            assert "cache" not in settings, name
            if used.get("uses", "").startswith("actions/setup-node@"):
                assert settings["package-manager-cache"] is False


def test_a_job_stops_after_its_steps_so_that_a_hanging_run_still_leaves_a_report():
    for workflow in (CI, RELEASE):
        assert all(job["timeout-minutes"] <= 45 for job in workflow["jobs"].values())
    pipeline = CI["jobs"]["pipeline"]
    tests = step(pipeline, "Run ./localPipeline.sh")
    script = (ROOT / "localPipeline.sh").read_text(encoding="utf-8")
    browser_minutes = int(re.search(r"--global-timeout=(\d+)", script)[1]) / 60_000
    assert (browser_minutes, tests["timeout-minutes"], pipeline["timeout-minutes"]) == (40, 43, 45)
    # A job over its limit counts as cancelled, and then no step with failure() runs.
    assert step(pipeline, "Upload the Playwright report")["if"] == (
        "failure() && matrix.part != 'checks'"
    )


def test_no_other_run_cancels_a_release():
    assert RELEASE["concurrency"] == {
        "group": "release-$" + "{{ github.ref }}",
        "cancel-in-progress": False,
    }
    assert RELEASE["jobs"]["deploy"]["concurrency"] == {
        "group": "pages",
        "cancel-in-progress": False,
    }
    # A newer push to a branch replaces its older run.
    assert CI["concurrency"] == {"group": "ci-$" + "{{ github.ref }}", "cancel-in-progress": True}


def test_the_release_is_built_once_and_a_repeated_job_finds_the_same_files():
    """deploy-pages stops when a run has two artifacts of one name, so each attempt has its own."""
    text = (FOLDER / "release.yml").read_text(encoding="utf-8")
    assert text.count("npm run build") == 1
    build, publish, deploy = (RELEASE["jobs"][name] for name in ("build", "publish", "deploy"))
    attempt = "-$" + "{{ github.run_attempt }}"
    assert build["outputs"] == {
        "files": f"release-files{attempt}",
        "site": f"github-pages{attempt}",
    }
    files = step(build, "Upload the release files")["with"]
    site = step(build, "Upload the Pages artifact")["with"]
    assert (files["name"], site["name"]) == (build["outputs"]["files"], build["outputs"]["site"])
    # GitHub allows a repeat for 30 days.
    assert files["retention-days"] == site["retention-days"] == 30
    assert files["if-no-files-found"] == "error"
    assert step(publish, "Download the release files")["with"]["name"] == (
        "$" + "{{ needs.build.outputs.files }}"
    )
    assert step(deploy, "Deploy to GitHub Pages")["with"]["artifact_name"] == (
        "$" + "{{ needs.build.outputs.site }}"
    )


@pytest.mark.parametrize(("tag", "code"), [("v0.27.0", 0), ("v0.27.1", 1), ("0.27.0", 1)])
def test_a_tag_that_is_not_the_version_stops_the_release_at_once(tmp_path, tag, code):
    """REQ-014: the tag of a release is its VERSION."""
    (tmp_path / "VERSION").write_text("0.27.0\n", encoding="utf-8")
    result = run_step(
        RELEASE["jobs"]["tag"], "Check that the tag matches VERSION", tmp_path, TAG=tag
    )
    assert result.returncode == code
    assert result.stderr == ("" if code == 0 else f"Tag {tag} does not match VERSION 0.27.0\n")


def test_the_tests_and_the_build_get_the_same_release_time(tmp_path):
    """REQ-055: the tests see the page with the time that the release shows."""
    tag = RELEASE["jobs"]["tag"]
    output = tmp_path / "output"
    result = run_step(tag, "Choose the time of the release", tmp_path, GITHUB_OUTPUT=str(output))
    assert result.returncode == 0, result.stderr
    assert re.fullmatch(
        r"release-time=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n", output.read_text(encoding="utf-8")
    )
    assert tag["outputs"] == {"release-time": "$" + "{{ steps.time.outputs.release-time }}"}
    tests = step(RELEASE["jobs"]["tests"], "Run ./localPipeline.sh")
    assert tests["env"]["RELEASE_TIME"] == TIME_OF_TAG
    assert step(RELEASE["jobs"]["build"], "Build")["env"] == {"RELEASE_TIME": TIME_OF_TAG}


def test_the_release_files_are_the_zip_both_sboms_the_changelog_and_their_sums(tmp_path):
    """REQ-060: one tool writes both SBOMs from the zip. The published names stay the same."""
    build = RELEASE["jobs"]["build"]
    # The tool builds the bundle again in memory: only the same time gives the same file names.
    assert step(build, "Package the release files")["env"] == {"RELEASE_TIME": TIME_OF_TAG}
    (tmp_path / "dist").mkdir()
    (tmp_path / "dist/index.html").write_text("game", encoding="utf-8")
    stubs = {
        "bin/zip": 'echo zip > "$4"',
        "bin/python3": 'echo "$*"',
        ".venv/bin/python": 'echo "$*" > call\necho {} > "${2%.zip}.spdx.json"\n'
        'echo {} > "${2%.zip}.sbom.cdx.json"',
    }
    for name, text in stubs.items():
        stub = tmp_path / name
        stub.parent.mkdir(parents=True, exist_ok=True)
        stub.write_text(f"#!/bin/sh\n{text}\n", encoding="utf-8")
        stub.chmod(0o755)
    path = f"{tmp_path / 'bin'}:{os.environ['PATH']}"
    result = run_step(build, "Package the release files", tmp_path, PATH=path, TAG="v0.27.0")
    assert result.returncode == 0, result.stderr
    game = "trudering-open-world-v0.27.0"
    assert (tmp_path / "call").read_text(encoding="utf-8") == (
        f"tools/sbom.py release/{game}.zip\n"
    )
    files = {
        f"{game}.zip",
        f"{game}.spdx.json",
        f"{game}.sbom.cdx.json",
        "CHANGELOG-v0.27.0.md",
    }
    sums = (tmp_path / "release/SHA256SUMS").read_text(encoding="utf-8").splitlines()
    assert {line.partition("  ")[2] for line in sums} == files
    assert {path.name for path in (tmp_path / "release").iterdir()} == {*files, "SHA256SUMS"}


def test_a_branch_never_sets_the_release_time():
    """REQ-055: an empty RELEASE_TIME stops the build."""
    assert "RELEASE_TIME" not in (FOLDER / "ci.yml").read_text(encoding="utf-8")


def test_a_signal_to_the_step_reaches_the_pipeline_script(tmp_path):
    """The runner signals only the shell of the step. The script then names the job that hangs."""
    script = tmp_path / "localPipeline.sh"
    script.write_text('#!/bin/sh\necho "$$ $PPID"\nexit 7\n', encoding="utf-8")
    script.chmod(0o755)
    result = run_step(CI["jobs"]["pipeline"], "Run ./localPipeline.sh", tmp_path)
    assert result.returncode == 7
    assert result.stdout.split()[1] == str(os.getpid())
