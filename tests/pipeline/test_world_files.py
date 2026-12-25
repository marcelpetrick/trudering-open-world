# SPDX-License-Identifier: GPL-3.0-or-later
"""The size and the hash of each world file in manifest.json (REQ-080)."""

import gzip
import json

from pipeline.shapes import gzip_bytes
from pipeline.world_files import file_checks, manifest_bytes, renew_checks, unpacked

# printf 'Grüße' | sha256sum
GREETING = "Grüße".encode()
GREETING_HASH = "f83e039796c6453a10f5519e39fd113901572316a1a8ea07cb525d2801dfd074"


def test_a_packed_file_is_unpacked_and_any_other_file_stays():
    assert unpacked("walls.bin.gz", gzip_bytes(GREETING)) == GREETING
    assert unpacked("walls.bin", GREETING) == GREETING


def test_the_checks_name_size_and_hash_in_the_order_of_the_names():
    packed = gzip_bytes(GREETING)
    checks = file_checks([("ground/1_0.webp", b""), ("b.bin.gz", packed), ("a.json", GREETING)])
    assert list(checks) == ["a.json", "b.bin.gz", "ground/1_0.webp"]
    assert checks["a.json"] == {"bytes": 7, "sha256": GREETING_HASH}
    assert checks["b.bin.gz"]["bytes"] == len(packed)
    # A server may unpack the file on the way; the game then compares this size.
    assert checks["b.bin.gz"]["unpacked"] == 7
    assert checks["ground/1_0.webp"]["bytes"] == 0


def test_the_manifest_is_readable_utf_8_with_a_last_line_end():
    assert manifest_bytes({"text": "für"}) == '{\n  "text": "für"\n}\n'.encode()


def test_renewed_checks_follow_the_written_files_and_keep_the_others(tmp_path):
    (tmp_path / "a.json").write_bytes(GREETING)
    (tmp_path / "b.bin.gz").write_bytes(gzip.compress(GREETING, mtime=0))
    old = {"bytes": 1, "sha256": "old"}
    manifest = {"files": {"b": "b.bin.gz"}, "fileChecks": {"c.bin": old, "a.json": old}}
    renew_checks(manifest, tmp_path, "b.bin.gz", "a.json")
    assert list(manifest["fileChecks"]) == ["a.json", "b.bin.gz", "c.bin"]
    assert manifest["fileChecks"]["a.json"] == {"bytes": 7, "sha256": GREETING_HASH}
    assert manifest["fileChecks"]["b.bin.gz"]["unpacked"] == 7
    assert manifest["fileChecks"]["c.bin"] == old
    # A world of an older pipeline has no checks yet.
    bare = {"files": {}}
    renew_checks(bare, tmp_path, "a.json")
    assert json.loads(manifest_bytes(bare))["fileChecks"] == {
        "a.json": {"bytes": 7, "sha256": GREETING_HASH}
    }
