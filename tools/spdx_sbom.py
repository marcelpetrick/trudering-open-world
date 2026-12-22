# SPDX-License-Identifier: GPL-3.0-or-later
"""Write the software bill of materials (SBOM) as a valid SPDX 2.3 JSON file.

npm lists the shipped packages, but writes a creation time with milliseconds, which SPDX does not
allow, and the placeholder version of package.json. This script corrects both and checks the
result with the validator of the SPDX project. It exits with 1 and prints each problem when the
file is not valid.

Usage: python tools/spdx_sbom.py OUTPUT.spdx.json
"""

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

from spdx_tools.spdx.parser.error import SPDXParsingError
from spdx_tools.spdx.parser.parse_anything import parse_file
from spdx_tools.spdx.validation.document_validator import validate_full_spdx_document

ROOT = Path(__file__).resolve().parent.parent
PROJECT = "https://github.com/marcelpetrick/trudering-open-world"
NPM_SBOM = ["npm", "sbom", "--sbom-format", "spdx", "--sbom-type", "application", "--omit", "dev"]


def corrected(document: dict[str, Any], version: str) -> dict[str, Any]:
    """Return npm's document with the real version, a legal time and an address of the project."""
    old = document["documentDescribes"][0]
    name = document["packages"][0]["name"]
    new = f"SPDXRef-Package-{name}-{version}"
    result: dict[str, Any] = json.loads(json.dumps(document).replace(f'"{old}"', f'"{new}"'))
    root = result["packages"][0]
    root["versionInfo"] = version
    root["homepage"] = PROJECT
    root["downloadLocation"] = f"{PROJECT}/releases/tag/v{version}"
    for reference in root["externalRefs"]:
        reference["referenceLocator"] = f"pkg:github/marcelpetrick/{name}@v{version}"
    result["name"] = f"{name}-{version}"
    result["documentNamespace"] = f"{PROJECT}/releases/download/v{version}/sbom.spdx.json"
    created = result["creationInfo"]["created"]
    result["creationInfo"]["created"] = created.partition(".")[0].removesuffix("Z") + "Z"
    return result


def problems(path: Path) -> list[str]:
    """Return what the validator of the SPDX project finds wrong with the file."""
    try:
        document = parse_file(str(path))
    except SPDXParsingError as error:
        return [str(message) for message in error.messages]
    return [message.validation_message for message in validate_full_spdx_document(document)]


def main(arguments: list[str]) -> int:
    """Write and check the file named by the only argument."""
    if len(arguments) != 1 or not arguments[0].endswith(".spdx.json"):
        print("Usage: python tools/spdx_sbom.py OUTPUT.spdx.json", file=sys.stderr)
        return 2
    output = Path(arguments[0])
    listed = subprocess.run(NPM_SBOM, cwd=ROOT, check=True, capture_output=True, text=True)
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    document = corrected(json.loads(listed.stdout), version)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(document, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    found = problems(output)
    for problem in found:
        print(f"{output}: {problem}", file=sys.stderr)
    if found:
        return 1
    print(f"{output}: valid SPDX 2.3, {len(document['packages'])} packages")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
