# SPDX-License-Identifier: GPL-3.0-or-later
"""Publish a release with a stub in place of the GitHub command line (REQ-012, REQ-060)."""

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
TAG = "v0.27.0"
NOTES = f"CHANGELOG-{TAG}.md"
GAME = f"trudering-open-world-{TAG}"
SBOMS = [f"{GAME}.spdx.json", f"{GAME}.sbom.cdx.json"]
FILES = {f"{GAME}.zip": "zip", **dict.fromkeys(SBOMS, "{}"), NOTES: "## Changes\n"}

# The stub keeps the releases in releases.json: tag, draft, notes and the digest of each file.
# FAIL_AFTER=1 breaks an upload after one file.
GH = """#!{python}
import hashlib, json, os, pathlib, sys
store = pathlib.Path(os.environ["STORE"])
releases = json.loads(store.read_text()) if store.exists() else []
words = sys.argv[1:]
with open(os.environ["CALLS"], "a") as calls:
    print(*words[:2], file=calls)
def option(name):
    return words[words.index(name) + 1]
def save():
    store.write_text(json.dumps(releases))
def upload(release, paths):
    for number, path in enumerate(map(pathlib.Path, paths)):
        if os.environ.get("FAIL_AFTER") == str(number):
            save()
            sys.exit("upload failed")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if release["files"].get(path.name) and "--clobber" not in words:
            sys.exit("asset exists")
        release["files"][path.name] = digest
    save()
if words[:2] == ["release", "list"]:
    if os.environ.get("FAIL_AT") == "list":
        sys.exit("no network")
    assert option("--json") == "tagName,isDraft"
    for release in releases:
        print(release["tag"], str(release["draft"]).lower())
    sys.exit()
tag = words[2]
found = [release for release in releases if release["tag"] == tag]
# The files are the words from the folder, without the value of --notes-file.
paths = [
    word
    for before, word in zip(words[2:], words[3:])
    if word.startswith(os.environ["FOLDER"] + "/") and before != "--notes-file"
]
if words[1] == os.environ.get("FAIL_AT"):
    sys.exit("no network")
if words[1] == "create":
    assert not found and "--draft" in words and "--verify-tag" in words
    assert option("--title") == tag
    notes = pathlib.Path(option("--notes-file")).read_text()
    releases.append({{"tag": tag, "draft": True, "notes": notes, "files": {{}}}})
    upload(releases[-1], paths)
elif words[1] == "upload":
    upload(found[0], paths)
elif words[1] == "edit":
    assert "--draft=false" in words and "--verify-tag" in words
    found[0]["draft"] = False
    found[0]["notes"] = pathlib.Path(option("--notes-file")).read_text()
    save()
elif words[1] == "view":
    assert option("--json") == "assets"
    for name, digest in found[0]["files"].items():
        print(f"sha256:{{digest}}  {{name}}")
else:
    sys.exit(f"unexpected: {{words}}")
"""


def digests(folder):
    return {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in folder.iterdir()}


def write_sums(folder):
    (folder / "SHA256SUMS").unlink(missing_ok=True)
    sums = "".join(f"{digest}  {name}\n" for name, digest in sorted(digests(folder).items()))
    (folder / "SHA256SUMS").write_text(sums, encoding="utf-8")


@pytest.fixture
def release(tmp_path):
    folder = tmp_path / "release"
    folder.mkdir()
    for name, text in FILES.items():
        (folder / name).write_text(text, encoding="utf-8")
    write_sums(folder)
    stub = tmp_path / "bin" / "gh"
    stub.parent.mkdir()
    stub.write_text(GH.format(python=sys.executable), encoding="utf-8")
    stub.chmod(0o755)
    return folder


def publish(folder, *arguments, **settings):
    """Run the script. Return its result, the calls of gh and the releases on "GitHub"."""
    calls, store = folder.parent / "calls", folder.parent / "releases.json"
    calls.write_text("", encoding="utf-8")
    result = subprocess.run(
        [ROOT / "tools/publish_release.sh", *(arguments or (TAG, folder))],
        env={
            "PATH": f"{folder.parent / 'bin'}:{os.environ['PATH']}",
            "STORE": str(store),
            "CALLS": str(calls),
            "FOLDER": str(folder),
            **settings,
        },
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
        timeout=20,
    )
    verbs = [line.removeprefix("release ") for line in calls.read_text("utf-8").splitlines()]
    return result, verbs, json.loads(store.read_text("utf-8")) if store.exists() else []


def complete(folder):
    return {"tag": TAG, "draft": False, "notes": FILES[NOTES], "files": digests(folder)}


def test_a_new_release_is_a_draft_until_every_file_is_there(release):
    result, verbs, releases = publish(release)
    assert result.returncode == 0, result.stderr
    assert verbs == ["list", "create", "view", "edit"]
    assert releases == [complete(release)]
    assert set(releases[0]["files"]) == {*FILES, "SHA256SUMS"}
    assert result.stdout.endswith(f"Release {TAG}: published with 5 files\n")


def test_a_failed_upload_stays_a_draft_and_the_next_try_finishes_it(release):
    result, verbs, releases = publish(release, FAIL_AFTER="1")
    assert result.returncode != 0
    assert "upload failed" in result.stderr
    assert verbs == ["list", "create"]
    assert [(entry["draft"], len(entry["files"])) for entry in releases] == [(True, 1)]

    result, verbs, releases = publish(release)
    assert result.returncode == 0, result.stderr
    assert verbs == ["list", "upload", "view", "edit"]
    assert releases == [complete(release)]


def test_a_draft_with_a_file_too_many_is_not_published(release):
    draft = {"tag": TAG, "draft": True, "notes": "", "files": {"old.zip": "0"}}
    (release.parent / "releases.json").write_text(json.dumps([draft]), encoding="utf-8")
    result, verbs, releases = publish(release)
    assert result.returncode == 1
    assert verbs == ["list", "upload", "view"]
    assert releases[0]["draft"] is True
    assert "old.zip" in result.stderr
    assert result.stderr.endswith(
        f"Release {TAG}: the draft does not have the files of this build. It is not published.\n"
    )


def test_a_repeat_after_the_release_changes_nothing(release):
    publish(release)
    result, verbs, releases = publish(release)
    assert result.returncode == 0, result.stderr
    assert verbs == ["list", "view"]
    assert releases == [complete(release)]
    assert result.stdout.endswith(f"Release {TAG}: already published with these files\n")


def test_another_build_never_replaces_a_published_release(release):
    """The deploy job then does not run either, so the site and the release stay the same."""
    old = {**complete(release), "files": {"other.zip": "0"}}
    (release.parent / "releases.json").write_text(json.dumps([old]), encoding="utf-8")
    result, verbs, releases = publish(release)
    assert result.returncode == 1
    assert verbs == ["list", "view"]
    assert releases == [old]
    assert result.stderr.endswith(
        f"Release {TAG}: already published with other files. Nothing was changed.\n"
    )


def test_a_release_with_a_similar_tag_does_not_count(release):
    other = {"tag": f"{TAG}-1", "draft": False, "notes": "", "files": {}}
    (release.parent / "releases.json").write_text(json.dumps([other]), encoding="utf-8")
    result, _, releases = publish(release)
    assert result.returncode == 0, result.stderr
    assert releases == [other, complete(release)]


def test_no_answer_from_github_does_not_count_as_no_release(release):
    result, verbs, releases = publish(release, FAIL_AT="list")
    assert (result.returncode, result.stderr) == (1, "no network\n")
    assert (verbs, releases) == (["list"], [])


def test_no_answer_from_github_does_not_count_as_other_files(release):
    result, verbs, releases = publish(release, FAIL_AT="view")
    assert (result.returncode, result.stderr) == (1, "no network\n")
    assert verbs == ["list", "create", "view"]
    assert releases[0]["draft"] is True


@pytest.mark.parametrize("broken", [f"{GAME}.zip", NOTES])
def test_a_damaged_or_missing_file_stops_before_github_is_asked(release, broken):
    path = release / broken
    if broken == NOTES:
        path.unlink()
    else:
        path.write_text("damaged", encoding="utf-8")
    result, verbs, releases = publish(release)
    assert result.returncode != 0
    assert broken in result.stderr + result.stdout
    assert (verbs, releases) == ([], [])


@pytest.mark.parametrize("sbom", SBOMS)
@pytest.mark.parametrize("empty", [False, True])
def test_a_release_without_both_sboms_stops_before_github_is_asked(release, sbom, empty):
    """REQ-060: SHA256SUMS fits, so only this check can find the missing or empty file."""
    if empty:
        (release / sbom).write_text("", encoding="utf-8")
    else:
        (release / sbom).unlink()
    write_sums(release)
    result, verbs, releases = publish(release)
    assert result.returncode == 1
    assert result.stderr == f"Release {TAG}: {sbom} is missing or empty. Nothing was changed.\n"
    assert (verbs, releases) == ([], [])


def test_wrong_arguments_print_the_usage(release):
    result, verbs, _ = publish(release, TAG)
    assert (result.returncode, verbs) == (2, [])
    assert result.stderr == "Usage: tools/publish_release.sh TAG FOLDER\n"
