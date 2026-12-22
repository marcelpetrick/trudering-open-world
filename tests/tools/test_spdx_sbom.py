# SPDX-License-Identifier: GPL-3.0-or-later
"""REQ-060: the SPDX bill of materials is valid and names the released version."""

import json
import runpy
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

from tools import spdx_sbom

NAME = "trudering-open-world"


def npm_document() -> dict[str, Any]:
    root = f"SPDXRef-Package-{NAME}-0.0.0"
    return {
        "spdxVersion": "SPDX-2.3",
        "dataLicense": "CC0-1.0",
        "SPDXID": "SPDXRef-DOCUMENT",
        "name": f"{NAME}@0.0.0",
        "documentNamespace": f"http://spdx.org/spdxdocs/{NAME}-0.0.0-1",
        "creationInfo": {"created": "2026-12-22T22:26:01.371Z", "creators": ["Tool: npm/cli-1"]},
        "documentDescribes": [root],
        "packages": [
            {
                "name": NAME,
                "SPDXID": root,
                "versionInfo": "0.0.0",
                "downloadLocation": "NOASSERTION",
                "filesAnalyzed": False,
                "homepage": "NOASSERTION",
                "licenseDeclared": "GPL-3.0-or-later",
                "externalRefs": [
                    {
                        "referenceCategory": "PACKAGE-MANAGER",
                        "referenceType": "purl",
                        "referenceLocator": f"pkg:npm/{NAME}@0.0.0",
                    }
                ],
            }
        ],
        "relationships": [
            {
                "spdxElementId": "SPDXRef-DOCUMENT",
                "relatedSpdxElement": root,
                "relationshipType": "DESCRIBES",
            }
        ],
    }


def write(path: Path, document: dict[str, Any]) -> Path:
    path.write_text(json.dumps(document), encoding="utf-8")
    return path


def test_corrects_time_version_and_address(tmp_path: Path) -> None:
    raw = npm_document()
    assert spdx_sbom.problems(write(tmp_path / "raw.spdx.json", raw)) != []
    fixed = spdx_sbom.corrected(raw, "1.2.3")
    assert spdx_sbom.problems(write(tmp_path / "fixed.spdx.json", fixed)) == []
    assert fixed["creationInfo"]["created"] == "2026-12-22T22:26:01Z"
    assert fixed["documentDescribes"] == [f"SPDXRef-Package-{NAME}-1.2.3"]
    assert fixed["relationships"][0]["relatedSpdxElement"] == f"SPDXRef-Package-{NAME}-1.2.3"
    package = fixed["packages"][0]
    assert package["versionInfo"] == "1.2.3"
    assert package["downloadLocation"].endswith("/releases/tag/v1.2.3")
    assert package["externalRefs"][0]["referenceLocator"].endswith(f"/{NAME}@v1.2.3")
    assert "0.0.0" not in json.dumps(fixed)


def test_a_time_without_milliseconds_stays() -> None:
    raw = npm_document()
    raw["creationInfo"]["created"] = "2026-12-22T22:26:01Z"
    assert spdx_sbom.corrected(raw, "1.2.3")["creationInfo"]["created"] == "2026-12-22T22:26:01Z"


def test_names_a_problem_of_a_file_that_can_be_read(tmp_path: Path) -> None:
    document = spdx_sbom.corrected(npm_document(), "1.2.3")
    document["relationships"][0]["relatedSpdxElement"] = "SPDXRef-Package-missing"
    found = spdx_sbom.problems(write(tmp_path / "bad.spdx.json", document))
    assert any("SPDXRef-Package-missing" in problem for problem in found)


def run_with(monkeypatch: pytest.MonkeyPatch, document: dict[str, Any]) -> None:
    def run(command: list[str], **_: object) -> subprocess.CompletedProcess[str]:
        assert command[:2] == ["npm", "sbom"]
        return subprocess.CompletedProcess(command, 0, stdout=json.dumps(document))

    monkeypatch.setattr(subprocess, "run", run)


def test_writes_a_valid_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    run_with(monkeypatch, npm_document())
    output = tmp_path / "new" / "game.spdx.json"
    assert spdx_sbom.main([str(output)]) == 0
    assert "valid SPDX 2.3, 1 packages" in capsys.readouterr().out
    version = (spdx_sbom.ROOT / "VERSION").read_text(encoding="utf-8").strip()
    assert json.loads(output.read_text(encoding="utf-8"))["name"] == f"{NAME}-{version}"


def test_fails_on_an_invalid_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    document = npm_document()
    document["packages"][0]["licenseDeclared"] = "No Such Licence"
    run_with(monkeypatch, document)
    assert spdx_sbom.main([str(tmp_path / "game.spdx.json")]) == 1
    assert "game.spdx.json: " in capsys.readouterr().err


@pytest.mark.parametrize("arguments", [[], ["game.json"], ["a.spdx.json", "b.spdx.json"]])
def test_explains_its_use(arguments: list[str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys, "argv", ["spdx_sbom.py", *arguments])
    with pytest.raises(SystemExit) as stopped:
        runpy.run_path(str(spdx_sbom.ROOT / "tools" / "spdx_sbom.py"), run_name="__main__")
    assert stopped.value.code == 2
