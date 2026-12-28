# SPDX-License-Identifier: GPL-3.0-or-later
"""Run the pipeline with stubbed toolchain commands."""

import os
import re
import shutil
import signal
import subprocess
import sys
import time
import tomllib
from contextlib import suppress
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
# Seconds. One CI run took more than 4, cause unknown; about 0.4 is normal. It must stay below the
# 30 s that a stalled stub sleeps, so a pipeline that hangs still fails.
LIMIT = 20

INSTALL_CALLS = [
    "venv --clear .venv",
    "pip requirements-dev.txt",
    "pip requirements-pipeline.txt",
    "npm ci --include=dev --no-audit --no-fund",
]

TESTS = ["vitest", "node --test", "pytest"]

LINTS = [
    "ruff",
    "black",
    "mypy",
    "eslint",
    "prettier",
    "markdownlint-cli2",
    "shellcheck",
    "shfmt",
    "yamllint",
    "actionlint",
    "typos",
    "zizmor",
    "pip-audit",
    "npm audit",
]

TOOL = """#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -eu
NODE_VERSION="${NODE_VERSION:-24.5.0}"
case "${0##*/}:$*" in
  python3:--version) echo "Python ${PYTHON_VERSION:-3.14.10}" ;;
  python3:*sys.exit*)
    # The real interpreter answers the question of the script for another version.
    minor="${PYTHON_VERSION:-3.14.10}"; minor="${minor#*.}"
    exec "$REAL_PYTHON" -c "import sys; sys.version_info = (3, ${minor%%.*}); $2"
    ;;
  python3:"-m venv "*)
    printf 'venv %s\\n' "${*:3}" >> calls
    mkdir -p .venv/bin
    cp "$0" .venv/bin/python
    ;;
  python:"-m pip "*)
    printf 'pip %s\\n' "${@: -1}" >> calls
    [[ "${FAIL_PIP:-}" != "${@: -1}" ]]
    ;;
  node:-p*"[0]"*) echo "${NODE_VERSION%%.*}" ;;
  node:-p*"[1]"*) minor="${NODE_VERSION#*.}"; echo "${minor%%.*}" ;;
  node:--version) echo "v$NODE_VERSION" ;;
  npm:"ci "*) printf 'npm %s\\n' "$*" >> calls ;;
  npm:"audit "*) echo "lint npm audit"; echo "args npm $*" ;;
  python:*|node:--test*|npm:run*|npm:test*|npx:playwright*)
    printf 'later %s %s\\n' "${0##*/}" "$*" >> calls
    printf '%s' "${PWTEST_SHARD_WEIGHTS:-}" > weights
    case "${0##*/}:$*" in
      npm:test*)
        # Vitest empties this folder when it starts, unless it is told not to.
        [[ "$*" == *--coverage.clean=false* ]] || rm -rf coverage
        echo "vitest first line"
        if [[ -n "${TESTS_STALL:-}" ]]; then
          sleep 30 &
          printf '%s\\n' "$!" > stalled-pid
          wait
        fi
        # The other two test runs end between the two lines.
        until [[ -s pytest-done && -s node-done ]]; do sleep 0.01; done
        echo "vitest last line"
        rm pytest-done node-done
        ;;
      node:--test*)
        echo "node --test output"
        echo lcov > coverage/mjs.lcov
        echo 1 > node-done
        ;;
      python:"-m pytest"*)
        echo "pytest output"
        if [[ -n "${PYTEST_FAILURE:-}" ]]; then
          until [[ -s stalled-pid ]]; do sleep 0.01; done
          echo "pytest exited 7" >&2
          exit 7
        fi
        echo 1 > pytest-done
        ;;
      python:tools/coverage_total.py*) cat coverage/mjs.lcov ;;
    esac
    ;;
  ruff:*)
    echo "lint ruff"
    echo "args ruff $*"
    if [[ -n "${BLACK_FAILURE:-}${RUFF_STALL:-}" ]]; then
      sleep 30 &
      printf '%s\\n' "$!" > stalled-pid
      wait
    fi
    ;;
  black:*)
    echo "lint black"
    echo "args black $*"
    if [[ -n "${BLACK_FAILURE:-}" ]]; then
      until [[ -s stalled-pid ]]; do sleep 0.01; done
      if [[ "$BLACK_FAILURE" == killed ]]; then
        echo "black wrapper killed" >&2
        ((PPID > 1)) && kill -KILL "$PPID"
        exit
      fi
      sleep 30 &
      printf '%s\\n' "$!" > failed-child-pid
      echo "black exited 23" >&2
      exit 23
    fi
    ;;
  npx:*) echo "lint $1"; echo "args npx $*" ;;
  shellcheck:--version) printf 'ShellCheck\\nversion: stub\\n' ;;
  *) echo "lint ${0##*/}"; echo "args ${0##*/} $*" ;;
esac
"""


@pytest.fixture
def pipeline(tmp_path):
    shutil.copy2(ROOT / "localPipeline.sh", tmp_path)
    for filename in ("requirements-dev.txt", "requirements-pipeline.txt"):
        (tmp_path / filename).write_text("tool==1\n", encoding="utf-8")
    subprocess.run(["git", "init", "--quiet"], cwd=tmp_path, check=True)
    (tmp_path / ".gitignore").write_text(".venv/\nbin/\n", encoding="utf-8")
    bin_path = tmp_path / "bin"
    bin_path.mkdir()
    stub = bin_path / "stub"
    stub.write_text(TOOL, encoding="utf-8")
    stub.chmod(0o755)
    for name in (
        "python3",
        "node",
        "npm",
        "npx",
        "ruff",
        "black",
        "mypy",
        "shellcheck",
        "shfmt",
        "yamllint",
        "actionlint",
        "typos",
        "zizmor",
        "pip-audit",
    ):
        (bin_path / name).symlink_to(stub.name)

    def run(on_start=None, **settings):
        env = dict(os.environ, PATH=f"{bin_path}:{os.environ['PATH']}", TMPDIR=str(tmp_path))
        env["REAL_PYTHON"] = sys.executable
        # A CI job sets its own part and shard, and CI itself; each test chooses them itself.
        for name in ("CI", "PIPELINE_PART", "PW_SHARD"):
            env.pop(name, None)
        env.update(settings)
        with subprocess.Popen(
            ["./localPipeline.sh"],
            cwd=tmp_path,
            env=env,
            text=True,
            encoding="utf-8",
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        ) as process:
            try:
                if on_start:
                    on_start(process)
                output, _ = process.communicate(timeout=LIMIT)
            except subprocess.TimeoutExpired:
                kill_child(process.pid, group=True)
                for name in ("stalled-pid", "failed-child-pid"):
                    child = tmp_path / name
                    if child.is_file():
                        kill_child(int(child.read_text(encoding="utf-8")))
                process.communicate(timeout=LIMIT)
                pytest.fail(f"The pipeline did not stop its jobs within {LIMIT} seconds")
        calls = tmp_path / "calls"
        return (
            process.returncode,
            output,
            calls.read_text(encoding="utf-8").splitlines() if calls.is_file() else [],
        )

    return run


@pytest.mark.parametrize("pid", ["", "0", "1", "-1", "01", "12 1", "abc"])
def test_group_kill_refuses_a_pid_that_would_reach_other_processes(pid):
    """REQ-080: "kill -- -1" signals every process of the user, so no test here sends a signal."""
    assert group_kill(pid) == ""


def test_group_kill_signals_the_group_of_a_real_job():
    assert group_kill("4242") == "kill -KILL -- -4242\n"


def group_kill(pid):
    """Run kill_group of the script with a stub in place of kill, and return what it would do."""
    script = (ROOT / "localPipeline.sh").read_text(encoding="utf-8")
    body = script[script.index("kill_group() {") :]
    body = body[: body.index("\n}\n") + 3]
    stub = 'kill() { printf "kill %s\\n" "$*"; }\n'
    return subprocess.run(
        ["bash", "-euc", f'{stub}{body}kill_group "$1"', "bash", pid],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
        timeout=LIMIT,
    ).stdout


def kill_child(pid, *, group=False):
    """Kill one child of a test. The pids 0 and 1 and negative ones would reach other processes."""
    assert pid > 1, f"refusing to signal pid {pid}"
    with suppress(ProcessLookupError):
        (os.killpg if group else os.kill)(pid, signal.SIGKILL)


@pytest.mark.parametrize("pid", [-1, 0, 1])
@pytest.mark.parametrize("group", [False, True])
def test_kill_child_refuses_a_pid_that_would_reach_other_processes(monkeypatch, pid, group):
    """REQ-080: the helper of these tests has the same guard as the script."""
    sent = []
    monkeypatch.setattr(os, "kill", lambda *args: sent.append(args))
    monkeypatch.setattr(os, "killpg", lambda *args: sent.append(args))
    with pytest.raises(AssertionError, match="refusing to signal"):
        kill_child(pid, group=group)
    assert sent == []


def lint_logs(output):
    return [line for line in output.splitlines() if line.startswith("lint ")]


def lint_commands(output):
    return [line.removeprefix("args ") for line in output.splitlines() if line.startswith("args ")]


def assert_job_stopped(pid_file):
    pid = pid_file.read_text(encoding="utf-8").strip()
    result = subprocess.run(
        ["ps", "-o", "stat=", "-p", pid],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
        timeout=4,
    )
    assert result.stderr == ""
    if result.returncode == 0:
        assert result.stdout.strip().startswith("Z"), result.stdout
    else:
        assert result.returncode == 1
        assert result.stdout == ""


def test_pipeline_rejects_bash_5_0_before_setup(pipeline, tmp_path):
    startup = tmp_path / "bash-env"
    startup.write_text("BASH_VERSION='5.0.18(1)-release'\n", encoding="utf-8")

    code, output, calls = pipeline(BASH_ENV=str(startup))
    assert output == (
        "localPipeline: FAIL: Bash 5.1 or later is required (found 5.0.18(1)-release)\n"
    )
    assert code == 1
    assert calls == []


def with_sorted_tests(calls):
    """The calls with the three test runs in the order of TESTS: they start at the same time."""
    starts = ("later npm test", "later node --test", "later python -m pytest")
    places = [place for place, call in enumerate(calls) if call.startswith(starts)]
    assert len(places) == len(starts)
    assert places == list(range(places[0], places[0] + len(starts)))
    ordered = [next(calls[place] for place in places if calls[place].startswith(s)) for s in starts]
    return [*calls[: places[0]], *ordered, *calls[places[-1] + 1 :]]


@pytest.mark.parametrize(
    ("ci", "version_flag", "browser_flag", "coverage_scope", "time_limit"),
    [
        ("false", "", "", "", ""),
        (
            "true",
            " --against-parent",
            " --with-deps",
            " --cov=pipeline --cov=scripts",
            " --global-timeout=2400000",
        ),
    ],
)
def test_installs_run_on_every_invocation(
    pipeline, tmp_path, ci, version_flag, browser_flag, coverage_scope, time_limit
):
    if coverage_scope:
        (tmp_path / "pipeline").mkdir()
        (tmp_path / "scripts").mkdir()

    code, output, first = pipeline(NODE_ENV="production", CI=ci)
    assert code == 0, output
    assert with_sorted_tests(first) == [
        *INSTALL_CALLS,
        "later python tools/check_spdx.py",
        f"later python tools/check_version.py{version_flag}",
        "later python tools/check_requirement_tests.py",
        "later npm run typecheck",
        "later npm test -- --coverage.clean=false --testTimeout=20000 --hookTimeout=40000",
        "later node --test --experimental-test-coverage"
        " --test-coverage-include=pipeline/**/*.mjs --test-coverage-lines=100"
        " --test-coverage-branches=100"
        " --test-reporter=spec --test-reporter-destination=stdout"
        " --test-reporter=lcov --test-reporter-destination=coverage/mjs.lcov"
        " tests/pipeline/*.test.mjs",
        f"later python -m pytest -q --durations=30 --cov=tools{coverage_scope}"
        " --cov-branch --cov-report=term-missing"
        " --cov-report=json:coverage/python.json --cov-fail-under=100",
        "later python tools/coverage_total.py --reports coverage --badges coverage/badges"
        " --min-lines 99 --min-branches 99",
        "later npm run build",
        "later python -m zipfile -c coverage/trudering-open-world.zip dist/.",
        "later python tools/sbom.py coverage/trudering-open-world.zip",
        f"later npx playwright install{browser_flag} chromium",
        "later npx playwright test -c tests/perf/bench.config.ts budget.spec.ts",
        f"later npx playwright test{time_limit}",
    ]
    assert lint_logs(output) == [f"lint {name}" for name in LINTS]

    code, output, both = pipeline(NODE_ENV="production", CI=ci)
    assert code == 0, output
    assert both[: len(first)] == first
    assert with_sorted_tests(both[len(first) :]) == with_sorted_tests(first)
    assert output.splitlines()[-1] == "localPipeline: PASS"


def test_pipeline_rejects_python_older_than_3_14_before_setup(pipeline):
    """REQ-011: the pipeline needs Python 3.14."""
    code, output, calls = pipeline(PYTHON_VERSION="3.13.9")
    assert code == 1
    assert output.endswith("localPipeline: FAIL: Python 3.13.9 is older than 3.14\n")
    assert calls == []
    code, output, calls = pipeline(PYTHON_VERSION="3.15.0")
    assert code == 0, output
    assert calls[: len(INSTALL_CALLS)] == INSTALL_CALLS


def test_the_repository_builds_no_container_image():
    """REQ-013: no container file in git, and no workflow builds or publishes an image."""
    names = subprocess.run(
        ["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.casefold()
    assert "localpipeline.sh" in names
    assert not re.search(r"dockerfile|containerfile|docker-compose|compose\.ya?ml", names)
    for workflow in (ROOT / ".github/workflows").glob("*.yml"):
        text = workflow.read_text(encoding="utf-8").casefold()
        assert not re.search(
            r"docker|podman|buildah|ghcr\.io|^\s*(container|packages):", text, re.M
        )


@pytest.mark.parametrize("version", ["24.2.0", "24.11.3", "25.0.0", "26.1.0"])
def test_pipeline_accepts_node_24_2_or_later(pipeline, version):
    code, output, calls = pipeline(NODE_VERSION=version)
    assert code == 0, output
    assert f"node v{version}," in output
    assert calls[: len(INSTALL_CALLS)] == INSTALL_CALLS


@pytest.mark.parametrize("version", ["24.1.0", "24.0.9", "23.11.0", "22.20.1"])
def test_pipeline_rejects_node_older_than_24_2_before_setup(pipeline, version):
    code, output, calls = pipeline(NODE_VERSION=version)
    assert code == 1
    assert (
        f"localPipeline: FAIL: node v{version} is older than 24.2 (the mesh encoder needs it)\n"
        in output
    )
    assert calls == []
    assert lint_logs(output) == []


def test_the_three_test_runs_overlap_and_each_prints_in_one_piece(pipeline, tmp_path):
    """REQ-012: Vitest ends last here, but its two lines and those of the others do not mix."""
    code, output, _ = pipeline()
    assert code == 0, output
    lines = [re.sub(r"\d+\.\d+s$", "TIME", line) for line in output.splitlines()]
    start = lines.index("vitest first line")
    assert lines[start : start + 7] == [
        "vitest first line",
        "vitest last line",
        "    vitest: TIME",
        "node --test output",
        "    node --test: TIME",
        "pytest output",
        "    pytest: TIME",
    ]
    assert [line.strip() for line in lines if line.endswith(": TIME")][-3:] == [
        f"{name}: TIME" for name in TESTS
    ]


def test_an_old_coverage_report_does_not_survive_and_a_new_one_does(pipeline, tmp_path):
    """REQ-045: Vitest must not empty the folder while the other two write their reports."""
    old = tmp_path / "coverage" / "old.json"
    old.parent.mkdir()
    old.write_text("{}", encoding="utf-8")
    code, output, _ = pipeline(PIPELINE_PART="checks")
    assert code == 0, output
    assert [path.name for path in old.parent.iterdir()] == ["mjs.lcov"]


def test_first_failed_test_run_stops_the_others_and_skips_later_steps(pipeline, tmp_path):
    code, output, calls = pipeline(TESTS_STALL="1", PYTEST_FAILURE="1")
    assert code == 1, output
    assert "pytest exited 7" in output
    assert output.endswith("localPipeline: FAIL: pytest\n")
    assert "vitest first line" not in output
    assert not [call for call in calls if "coverage_total" in call or "run build" in call]
    assert_job_stopped(tmp_path / "stalled-pid")


def test_failed_pip_install_stops_pipeline(pipeline):
    code, output, calls = pipeline(FAIL_PIP="requirements-pipeline.txt")
    assert code == 1, output
    assert calls == INSTALL_CALLS[:3]
    assert lint_logs(output) == []


def test_pipeline_rejects_symlinked_venv(pipeline, tmp_path):
    target = tmp_path / "external"
    target.mkdir()
    sentinel = target / "keep"
    sentinel.write_text("external file\n", encoding="utf-8")
    venv = tmp_path / ".venv"
    venv.symlink_to(target, target_is_directory=True)

    code, output, calls = pipeline()
    assert code == 1, output
    assert "localPipeline: FAIL: .venv is a symlink" in output
    assert calls == []
    assert venv.resolve() == target
    assert sentinel.read_text(encoding="utf-8") == "external file\n"


def test_first_failed_lint_cancels_stalled_job_and_skips_later_steps(pipeline, tmp_path):
    code, output, calls = pipeline(BLACK_FAILURE="exit")
    assert code == 1, output
    assert "black exited 23" in output
    assert "localPipeline: FAIL: black --check" in output
    assert lint_logs(output) == ["lint black"]
    assert calls == INSTALL_CALLS
    assert_job_stopped(tmp_path / "stalled-pid")
    assert_job_stopped(tmp_path / "failed-child-pid")


def test_killed_lint_wrapper_cancels_stalled_job_and_reports_its_log(pipeline, tmp_path):
    code, output, calls = pipeline(BLACK_FAILURE="killed")
    assert code == 1, output
    assert "black wrapper killed" in output
    assert "localPipeline: FAIL: black --check" in output
    assert lint_logs(output) == ["lint black"]
    assert calls == INSTALL_CALLS
    assert_job_stopped(tmp_path / "stalled-pid")


def session_processes(session):
    """Return the PIDs of live (not zombie) processes in the session."""
    result = subprocess.run(
        ["ps", "-e", "-o", "pid=,sid=,stat="],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
        timeout=4,
    )
    rows = (line.split() for line in result.stdout.splitlines())
    return [int(pid) for pid, sid, stat in rows if int(sid) == session and stat[0] != "Z"]


def wait_for_session_end(session):
    deadline = time.monotonic() + 1
    while (alive := session_processes(session)) and time.monotonic() < deadline:
        time.sleep(0.01)
    return alive


@pytest.mark.parametrize(
    ("signum", "expected_code"),
    [(signal.SIGTERM, 143), (signal.SIGINT, 130)],
)
@pytest.mark.parametrize(
    ("stall", "unfinished", "text"),
    [("RUFF_STALL", "ruff check", "lint ruff"), ("TESTS_STALL", "vitest", "vitest first line")],
)
def test_signal_to_pipeline_stops_every_job_and_shows_the_unfinished_one(
    pipeline, tmp_path, signum, expected_code, stall, unfinished, text
):
    """REQ-012: a run that hangs is stopped by GitHub with a signal; the log must name the job."""
    stalled = tmp_path / "stalled-pid"
    survivors = []
    leftovers = []

    def interrupt(process):
        deadline = time.monotonic() + LIMIT
        while not (stalled.is_file() and stalled.read_text(encoding="utf-8").strip()):
            assert time.monotonic() < deadline, "the stalled job did not start"
            time.sleep(0.01)
        process.send_signal(signum)
        process.wait(timeout=LIMIT)
        # The job runner removes its mktemp results directory last, in its EXIT trap.
        leftovers.extend(path.name for path in tmp_path.glob("tmp.*"))
        survivors.extend(wait_for_session_end(process.pid))
        for pid in survivors:
            kill_child(pid)

    code, output, calls = pipeline(on_start=interrupt, **{stall: "1"})
    assert leftovers == []
    assert survivors == []
    assert code == expected_code, output
    assert calls[: len(INSTALL_CALLS)] == INSTALL_CALLS
    assert not [call for call in calls if "coverage_total" in call]
    assert f'localPipeline: stopped while "{unfinished}" was running:\n' in output
    assert text in output
    assert "localPipeline: PASS" not in output


def run_job_functions(tmp_path, body):
    """Start a shell with only the job functions of the script, in its own session."""
    script = (ROOT / "localPipeline.sh").read_text(encoding="utf-8")
    functions = script[script.index("start_job() {") : script.index("start_lints() {")]
    return subprocess.Popen(
        ["bash", "-euo", "pipefail", "-c", f"{functions}\n{body}"],
        cwd=tmp_path,
        env=dict(os.environ, TMPDIR=str(tmp_path)),
        text=True,
        encoding="utf-8",
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )


def output_and_survivors(process):
    """Wait for the shell, then stop what it left behind and return its output and those PIDs."""
    with process:
        with suppress(subprocess.TimeoutExpired):
            process.wait(timeout=LIMIT)
        survivors = wait_for_session_end(process.pid)
        for pid in survivors:
            kill_child(pid)
        output, _ = process.communicate(timeout=LIMIT)
    return output, survivors


def test_a_signal_while_the_jobs_are_polled_is_never_lost(tmp_path):
    """REQ-012: Bash skips the commands of a trap that is due at a "continue", so one TERM was lost.

    The poll does not pause here, so about one round in ten hit such a moment before the repair:
    60 rounds miss the fault about twice in 1000 runs.
    """
    # The outer shell waits only after it has set its traps; the inner one sleeps when it polls.
    ready = [tmp_path / "waiting", tmp_path / "polling"]
    body = """
    wait() { : >waiting; builtin wait "$@"; }
    sleep() { : >polling; }
    start_all() { for name in 1 2 3 4 5 6 7 8; do start_job "$name" command sleep 30; done; }
    in_parallel start_all
    """
    for _ in range(60):
        for path in ready:
            path.unlink(missing_ok=True)
        process = run_job_functions(tmp_path, body)
        deadline = time.monotonic() + LIMIT
        while not all(path.exists() for path in ready):
            assert time.monotonic() < deadline, "the poll did not start"
            time.sleep(0.001)
        process.terminate()
        _, survivors = output_and_survivors(process)
        assert survivors == []
        assert process.returncode == 143


def test_a_signal_before_the_pid_of_a_job_is_noted_still_stops_that_job(tmp_path):
    """REQ-012: the shell signals itself between the start of a job and the line that notes it."""
    body = r"""
    start_all() { start_job "first" command sleep 30; }
    set -T
    signal_self() { ((BASHPID > 1)) && kill -TERM "$BASHPID"; }
    trap '[[ "$BASH_COMMAND" != "job_pids[\$!]="* ]] || signal_self' DEBUG
    run_jobs start_all &
    wait "$!"
    """
    process = run_job_functions(tmp_path, body)
    output, survivors = output_and_survivors(process)
    assert survivors == []
    assert process.returncode == 1
    assert 'localPipeline: stopped while "first" was running:\n' in output
    assert list(tmp_path.glob("tmp.*")) == []


def test_unfinished_jobs_without_a_log_file_do_not_end_the_clean_up(tmp_path):
    """REQ-012: a signal can come before a job has opened its log file."""
    body = """
    results_dir=missing job_names=(first second)
    declare -A job_pids=([4242]=0 [4243]=1)
    show_unfinished_jobs
    echo "clean-up goes on"
    """
    process = run_job_functions(tmp_path, body)
    output, survivors = output_and_survivors(process)
    assert survivors == []
    assert process.returncode == 0
    assert sorted(output.splitlines()) == [
        "clean-up goes on",
        'localPipeline: stopped while "first" was running:',
        'localPipeline: stopped while "second" was running:',
    ]


def later_steps(calls):
    return [line.removeprefix("later ") for line in calls if line.startswith("later")]


def test_default_part_runs_every_step_and_all_browser_tests(pipeline):
    code, output, calls = pipeline()
    assert code == 0, output
    steps = later_steps(calls)
    assert any(step.startswith("npm test ") for step in steps)
    assert any(step.startswith("python -m pytest") for step in steps)
    assert "npm run build" in steps
    assert steps[-1] == "npx playwright test"
    assert lint_logs(output)
    assert output.rstrip().endswith("localPipeline: PASS")


@pytest.mark.parametrize(("shard", "runs"), [("", True), ("1/3", True), ("2/3", False)])
def test_benchmark_budget_runs_before_browser_suite_on_one_shard(pipeline, shard, runs):
    code, output, calls = pipeline(PW_SHARD=shard)
    assert code == 0, output
    steps = later_steps(calls)
    gate = "npx playwright test -c tests/perf/bench.config.ts budget.spec.ts"
    if runs:
        assert steps[-2] == gate
    else:
        assert gate not in steps


def test_checks_part_runs_everything_but_the_browser_tests(pipeline):
    """REQ-060: it ends with the SBOM, which needs the build."""
    code, output, calls = pipeline(PIPELINE_PART="checks")
    assert code == 0, output
    steps = later_steps(calls)
    assert any(step.startswith("npm test ") for step in steps)
    assert any(step.startswith("python -m pytest") for step in steps)
    assert steps[-3:] == [
        "npm run build",
        "python -m zipfile -c coverage/trudering-open-world.zip dist/.",
        "python tools/sbom.py coverage/trudering-open-world.zip",
    ]
    assert not [step for step in steps if step.startswith("npx playwright")]
    assert lint_logs(output)
    assert output.rstrip().endswith("localPipeline: PASS")


def test_e2e_part_builds_and_runs_one_shard_of_the_browser_tests(pipeline):
    code, output, calls = pipeline(PIPELINE_PART="e2e", PW_SHARD="2/3")
    assert code == 0, output
    steps = later_steps(calls)
    assert [step for step in steps if not step.startswith("npx playwright install")] == [
        "npm run build",
        "npx playwright test --shard=2/3",
    ]
    assert [line for line in calls if not line.startswith("later")] == [INSTALL_CALLS[-1]]
    assert lint_logs(output) == []
    assert output.rstrip().endswith("localPipeline: PASS")


@pytest.mark.parametrize(
    ("part", "shard", "weights"),
    [
        ("e2e", "1/3", "56:27:40"),
        ("e2e", "3/3", "56:27:40"),
        ("drive", "4/4", "17:19:29:29"),
        ("touch", "1/2", "40:36"),
        ("scenes", "1/2", "27:24"),
        # Any other number of shards gets equal numbers of tests.
        ("e2e", "1/2", ""),
        ("all", "1/3", ""),
        ("e2e", "", ""),
    ],
)
def test_the_shards_of_ci_share_the_time_and_not_the_number_of_tests(
    pipeline, tmp_path, part, shard, weights
):
    """D-026: each part has its own shares, so no part gets those of another one."""
    code, output, _ = pipeline(PIPELINE_PART=part, PW_SHARD=shard)
    assert code == 0, output
    assert (tmp_path / "weights").read_text(encoding="utf-8") == weights


@pytest.mark.parametrize("part", ["drive", "touch", "scenes"])
def test_other_browser_parts_run_their_tests_without_the_budget(pipeline, part):
    """The Playwright configuration keeps only the projects of this part."""
    code, output, calls = pipeline(PIPELINE_PART=part, PW_SHARD="1/2")
    assert code == 0, output
    steps = later_steps(calls)
    assert [step for step in steps if not step.startswith("npx playwright install")] == [
        "npm run build",
        "npx playwright test --shard=1/2",
    ]
    assert lint_logs(output) == []
    assert output.rstrip().endswith("localPipeline: PASS")


@pytest.mark.parametrize(
    ("settings", "message"),
    [
        ({"PIPELINE_PART": "lint"}, 'unknown PIPELINE_PART "lint"'),
        ({"PW_SHARD": "two"}, 'PW_SHARD must look like 2/3, not "two"'),
        ({"PW_SHARD": "4/3"}, 'PW_SHARD must look like 2/3, not "4/3"'),
    ],
)
def test_invalid_part_settings_stop_before_setup(pipeline, settings, message):
    code, output, calls = pipeline(**settings)
    assert code == 1
    assert f"localPipeline: FAIL: {message}" in output
    assert calls == []


def test_every_lint_runs_with_its_strict_settings_and_file_list(pipeline, tmp_path):
    """REQ-046: each best-practice lint runs on its files and fails the run on any finding."""
    for name in ("notes.md", "ci.yml", "tool.py"):
        (tmp_path / name).write_text("x\n", encoding="utf-8")

    code, output, _ = pipeline()
    assert code == 0, output
    files = ".gitignore calls ci.yml localPipeline.sh notes.md"
    files += " requirements-dev.txt requirements-pipeline.txt tool.py"
    assert lint_commands(output) == [
        "ruff check .",
        "black --check --workers 1 .",
        "mypy --strict pipeline tools scripts",
        "npx eslint .",
        f"npx prettier --check --ignore-unknown {files}",
        "npx markdownlint-cli2 notes.md",
        "shellcheck localPipeline.sh",
        "shfmt --diff --indent 2 --case-indent localPipeline.sh",
        "yamllint --strict ci.yml",
        "actionlint ",
        "typos --force-exclude ci.yml localPipeline.sh notes.md tool.py",
        "zizmor --offline .github/workflows",
        "pip-audit --strict --disable-pip --no-deps --cache-dir .pip-audit-cache"
        " --ignore-vuln CVE-2026-137940"
        " -r requirements-dev.txt -r requirements-pipeline.txt",
        "npm audit --include=dev --audit-level=high",
    ]


def test_lint_configuration_enables_the_best_practice_rule_sets():
    """REQ-046: the configuration files turn on the broad and type-aware rule sets."""
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    rules = project["tool"]["ruff"]["lint"]["select"]
    assert {"SIM", "C4", "PTH", "RUF", "PT", "N", "PL", "S"} <= set(rules)
    assert project["tool"]["mypy"]["strict"] is True
    words = project["tool"]["typos"]["default"]["extend-words"]
    assert {"lod": "lod", "ned": "ned"}.items() <= words.items()
    assert "codespell" not in project["tool"]
    eslint = (ROOT / "eslint.config.js").read_text(encoding="utf-8")
    assert "tseslint.configs.strictTypeChecked" in eslint
    assert "tseslint.configs.stylisticTypeChecked" in eslint
    assert "projectService: true" in eslint
    shellcheck = (ROOT / ".shellcheckrc").read_text(encoding="utf-8").splitlines()
    assert "enable=all" in shellcheck


def test_coverage_gates_in_the_configuration_files():
    """REQ-074: 100 % lines and at least 99 % branches, also outside localPipeline.sh."""
    vitest = (ROOT / "vitest.config.ts").read_text(encoding="utf-8")
    gate = re.search(r"thresholds: \{\s*lines: (\d+),\s*branches: (\d+),", vitest)
    assert gate, "vitest.config.ts has no gate for lines and branches"
    assert (int(gate[1]), int(gate[2])) == (100, 99)
    coverage = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["tool"][
        "coverage"
    ]
    assert coverage == {"run": {"branch": True}, "report": {"fail_under": 100}}
