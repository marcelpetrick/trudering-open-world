# SPDX-License-Identifier: GPL-3.0-or-later
"""The files of a built world: the size and the hash of each one in manifest.json (REQ-080).

The game compares the size, and puts the start of the hash into the address of the file, so a
browser never mixes the files of two releases.
"""

import gzip
import hashlib
import json
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any

MANIFEST = "manifest.json"


def unpacked(filename: str, data: bytes) -> bytes:
    """The content of a file that is packed with gzip (.gz); any other file as it is."""
    return gzip.decompress(data) if filename.endswith(".gz") else data


def file_check(filename: str, data: bytes) -> dict[str, int | str]:
    check: dict[str, int | str] = {
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }
    if filename.endswith(".gz"):
        # A server may unpack the file on the way; then only this size can be compared.
        check["unpacked"] = len(unpacked(filename, data))
    return check


def file_checks(files: Iterable[tuple[str, bytes]]) -> dict[str, dict[str, int | str]]:
    """The checks by file name, sorted, so equal files give equal bytes."""
    return {name: file_check(name, data) for name, data in sorted(files)}


def renew_checks(manifest: dict[str, Any], world: Path, *names: str) -> None:
    """Put the checks of the files that were just written into the manifest."""
    new = file_checks((name, (world / name).read_bytes()) for name in names)
    checks = manifest.get("fileChecks", {}) | new
    manifest["fileChecks"] = dict(sorted(checks.items()))


def manifest_bytes(manifest: Mapping[str, Any]) -> bytes:
    text = json.dumps(manifest, ensure_ascii=False, indent=2, allow_nan=False)
    return (text + "\n").encode("utf-8")
