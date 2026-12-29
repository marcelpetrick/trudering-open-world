# SPDX-License-Identifier: GPL-3.0-or-later
"""REQ-080: nothing in this repository can signal a process that it did not start.

The pids 0, 1 and -1 can reach every process of the user. So each place that sends a signal is in
this list with the reason why it is safe, and a new one fails here until somebody has checked it.
"""

import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SUFFIXES = {"", ".py", ".ts", ".js", ".mjs", ".sh", ".yml", ".yaml", ".html", ".toml", ".json"}
# The licence, the names of packages that the build tools bring along, and this file.
SKIPPED = {"LICENSE", "package-lock.json", "tests/tools/test_signals.py"}

SENDS = re.compile(r"\b(?:kill|pkill|killall|killpg|send_signal|terminate|tree-kill)\b")

KNOWN = {
    "localPipeline.sh": [
        # A comment.
        '# Kill the process group of one job. "kill -- -1" would signal every process of ',
        # kill_group refuses all but a pid above 1; the pids are the jobs of the script.
        'kill -KILL -- "-$1" 2>/dev/null || true',
        # Signal 0 only asks whether the job still runs.
        'if kill -0 "$pid" 2>/dev/null; then',
        # The pid is $! of the job that the script has just started.
        'kill -TERM "$jobs_pid" 2>/dev/null || true',
    ],
    "src/fx/softGround.ts": [
        # A worker of the page, not a process.
        "worker?.terminate();",
    ],
    "src/meadow/open.ts": [
        # A worker of the page, not a process.
        "worker.terminate();",
    ],
    "src/roads/layGround.ts": [
        # A worker of the page, not a process.
        "worker.terminate();",
    ],
    "src/roads/load.ts": [
        # A worker of the page, not a process.
        "worker.terminate();",
    ],
    "tests/tools/test_local_pipeline.py": [
        # The parent is the job that the script under test has started.
        '((PPID > 1)) && kill -KILL "$PPID"',
        # The tests of kill_group read what a stand-in for kill prints.
        '"""REQ-080: "kill -- -1" signals every process of the user, so no test here send',
        r'assert group_kill("4242") == "kill -KILL -- -4242\n"',
        '"""Run kill_group of the script with a stub in place of kill, and return what it',
        r"""stub = 'kill() { printf "kill %s\\n" "$*"; }\n'""",
        # kill_child refuses a pid below 2; its test replaces both calls.
        "(os.killpg if group else os.kill)(pid, signal.SIGKILL)",
        'monkeypatch.setattr(os, "kill", lambda *args: sent.append(args))',
        'monkeypatch.setattr(os, "killpg", lambda *args: sent.append(args))',
        # The object of a process that the test has started.
        "process.send_signal(signum)",
        "process.terminate()",
        # The shell that the test has started signals itself, and only with a pid above 1.
        'signal_self() { ((BASHPID > 1)) && kill -TERM "$BASHPID"; }',
    ],
    "tests/unit/fx/softGround.test.ts": [
        # The stand-in for that worker of the page.
        "terminate: ReturnType<typeof vi.fn>;",
        "terminate = vi.fn();",
        "expect(worker.terminate).toHaveBeenCalledOnce();",
        "expect(made[0]?.terminate).toHaveBeenCalledOnce();",
    ],
    "tests/unit/meadow/open.test.ts": [
        # The stand-in for that worker of the page.
        "terminate = vi.fn();",
        "expect(workers[0]?.terminate).toHaveBeenCalledOnce();",
        "expect(workers[0]?.terminate).toHaveBeenCalledOnce();",
    ],
    "tests/unit/roads/layGround.test.ts": [
        # The stand-in for that worker of the page.
        "terminate = vi.fn();",
        "expect(worker.terminate).not.toHaveBeenCalled();",
        "expect(worker.terminate).toHaveBeenCalledTimes(1);",
        "expect(worker.terminate).toHaveBeenCalledTimes(1);",
    ],
    "tests/unit/roads/load.test.ts": [
        # The stand-in for that worker of the page.
        "readonly terminate = vi.fn();",
        "expect(worker.terminate).toHaveBeenCalledTimes(1);",
    ],
}


def senders(text):
    # The start of a line is enough to know it.
    return [line.strip()[:80] for line in text.splitlines() if SENDS.search(line)]


def test_only_checked_places_send_a_signal():
    """REQ-080: every line with a word for sending a signal is known, with the reason."""
    listed = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    ).stdout.split("\0")
    files = [
        name
        for name in listed
        if Path(name).suffix in SUFFIXES and name not in SKIPPED and (ROOT / name).is_file()
    ]
    assert "localPipeline.sh" in files
    found = {name: senders((ROOT / name).read_text(encoding="utf-8")) for name in files}
    assert {name: lines for name, lines in found.items() if lines} == KNOWN


@pytest.mark.parametrize(
    "line",
    [
        "kill -9 -1",
        "  if true; then kill 1; fi",
        "pgrep node | xargs kill -9",
        "sudo pkill node",
        "os.killpg(0, 9)",
        "process.kill(-1)",
        "child.kill('SIGTERM')",
        'import kill from "tree-kill";',
        'if kill -0 "$pid"; then',
        "run: pkill -f vite",
        'execSync("kill -9 " + pid)',
        'subprocess.run(["kill", "-9", "-1"])',
    ],
)
def test_the_search_finds_each_way_to_send_a_signal(line):
    """REQ-080: the search itself works."""
    assert senders(line) == [line.strip()]


@pytest.mark.parametrize("line", ["kill_group 5", "skill = kills(3)", "terminated = True"])
def test_the_search_leaves_other_words_alone(line):
    """REQ-080: a longer word that contains one of them sends no signal."""
    assert senders(line) == []
