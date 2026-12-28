# SPDX-License-Identifier: GPL-3.0-or-later
"""Write the software bill of materials (SBOM) of a build in SPDX 2.3 and CycloneDX 1.7 (REQ-060).

Usage: python tools/sbom.py GAME.zip
GAME.zip is the packed dist folder of this checkout. The script writes GAME.spdx.json and
GAME.sbom.cdx.json beside it. Both come from one list of components: the game, the packages in its
bundle and the sources of its data, textures and sounds. Each part is known from one place only:

- the credits of the game give the text, the licence and the address of a source;
- tools/sbom_sources.toml says which files come from which source;
- the build says which packages are in the bundle (tools/sbom_bundle.ts).

It exits with 1 and prints each problem when a shipped file, a package or a credit has no entry, or
when the validator of the SPDX project or of the CycloneDX project finds a mistake.
"""

import base64
import datetime
import hashlib
import json
import re
import subprocess
import sys
import tomllib
import unicodedata
import uuid
import zipfile
from collections.abc import Iterable, Mapping
from fnmatch import fnmatchcase
from pathlib import Path
from typing import Any, NamedTuple

from cyclonedx.schema import SchemaVersion
from cyclonedx.validation.json import JsonStrictValidator
from spdx_tools.spdx.parser.error import SPDXParsingError
from spdx_tools.spdx.parser.parse_anything import parse_file
from spdx_tools.spdx.validation.document_validator import validate_full_spdx_document

ROOT = Path(__file__).resolve().parent.parent
NAME = "trudering-open-world"
PROJECT = f"https://github.com/marcelpetrick/{NAME}"
THIS = "tools/sbom.py"
# The names of the licences in the credits of the game, and their SPDX identifiers.
LICENCES = {
    "CC BY 4.0": "CC-BY-4.0",
    "CC0": "CC0-1.0",
    "CC0 1.0": "CC0-1.0",
    "ODbL 1.0": "ODbL-1.0",
    "BSD-3-Clause": "BSD-3-Clause",
}
# What the version of a source means: the keys in tools/sbom_sources.toml.
VERSIONS = {
    "state": "The version is the day that the source names for its data.",
    "download": "The source names no version; this is the day of the download.",
    "since": "The source names no version; this is the day it came into the game.",
}
# Folders in which a package keeps code of others.
FOREIGN = re.compile(r"/(libs|vendor|third[-_]party)/")
# A comment that says where copied code comes from, such as "copy of mapbox/earcut version 3.0.2",
# "a port of [quickhull3d](https://...)", "based on https://..." or "from https://...". The address
# may stand on the line after "based on". A "copy of the buffer" is none. An address of an answer
# on Stack Overflow always counts: its text has a licence of its own.
COPIED = re.compile(
    r"\bport(?:ed)? (?:of|from) \[?(?!the\b|an?\b|https?:)([\w./-]*\w)"
    r"|\bcopy of \[?([\w.-]+/[\w./-]*\w)"
    r"|\b(?:based on\b.*?(?:\n.*?)??|from:? )(https?://[^\s)]*[\w/])"
    r"|(https?://stackoverflow\.com/[^\s)]*[\w/])",
    re.IGNORECASE,
)
NOTICES = "THIRD-PARTY-NOTICES.txt"


class SbomError(Exception):
    """The build and the lists do not fit together. Each argument is one problem."""


class Component(NamedTuple):
    """One part of the release, or the game itself, in the words of both formats."""

    name: str
    version: str
    licence: str
    supplier: str  # as in SPDX: "Person: ..." or "Organization: ..."
    purl: str
    homepage: str
    credit: str  # the copyright line, or the credit that the source asks for
    note: str
    code: bool = False
    files: tuple[str, ...] = ()
    within: str = NAME  # the component that contains this one
    download: str = ""
    digest: tuple[str, str] = ("", "")  # algorithm as in CycloneDX, and hexadecimal value

    @property
    def spdx_id(self) -> str:
        return f"SPDXRef-Package-{slug(self.name)}"


class Game(NamedTuple):
    """The game with its maker and the zip that holds it."""

    component: Component
    maker: str
    archive: str
    identifier: uuid.UUID


def slug(name: str) -> str:
    """The name with letters, digits, dots and hyphens only."""
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^A-Za-z0-9.]+", "-", plain)


def composed(text: str) -> str:
    """The text with one code point for each accented letter, so that names can be compared."""
    return unicodedata.normalize("NFC", text)


def read_bundle() -> dict[str, Any]:
    """The maker, the credits, and the files and modules of the bundle of this checkout."""
    command = ["node", "tools/sbom_bundle.ts"]
    done = subprocess.run(command, cwd=ROOT, check=True, stdout=subprocess.PIPE)
    result: dict[str, Any] = json.loads(composed(done.stdout.decode("utf-8")))
    return result


def read_list() -> dict[str, Any]:
    path = ROOT / "tools/sbom_sources.toml"
    return tomllib.loads(composed(path.read_text(encoding="utf-8")))


def matching(patterns: Iterable[str], files: Iterable[str]) -> list[str]:
    """The files that fit a pattern, in the order of the patterns."""
    known = list(files)
    return [file for pattern in patterns for file in known if fnmatchcase(file, pattern)]


def package_of(module: str) -> str:
    """The npm package that a module of the bundle comes from; empty for our own code."""
    if module.startswith("\0"):  # a helper that a build tool adds, such as "\0vite/preload-helper"
        return module[1:].partition("/")[0]
    _, installed, path = module.rpartition("node_modules/")
    parts = path.split("/")
    return "/".join(parts[: 2 if path.startswith("@") else 1]) if installed else ""


def foreign_code(modules: Iterable[str]) -> set[str]:
    """The code of others in the packages and in our own folders for it: the file, or the file and
    the name in a comment."""
    found = set()
    for module in modules:
        if not package_of(module) and not FOREIGN.search(module):
            continue
        if FOREIGN.search(module):
            found.add(module)
        path = ROOT / module
        text = path.read_text(encoding="utf-8") if path.is_file() else ""
        found |= {f"{module}: {''.join(names)}" for names in COPIED.findall(text)}
    return found


def difference(found: set[str], entries: set[str], unlisted: str, gone: str) -> list[str]:
    return [
        *(f"{name}: {unlisted}" for name in found - entries),
        *(f"{name}: {gone}" for name in entries - found),
    ]


def problems(bundle: dict[str, Any], listed: dict[str, Any], shipped: Iterable[str]) -> list[str]:
    """Where the shipped files, the bundle, the credits and the entries do not fit together."""
    files, built, sources = set(shipped), set(bundle["files"]), listed["source"]
    patterns = [*listed["own"], *(name for source in sources.values() for name in source["files"])]
    credits_of = {credit["what"]: credit["licence"] for credit in bundle["credits"]}
    modules = bundle["modules"]
    packages = {package_of(module) for module in modules} - {""}
    left_out = {
        code
        for code, export in listed["left_out"].items()
        if export not in bundle["used"].get(code.partition(": ")[0], ())
    }
    explained = {*listed["embedded"], *listed["no_copy"], *left_out}
    foreign = foreign_code(modules)
    in_bundle = "in the bundle, but it has no entry"
    not_in_bundle = "has an entry, but is not in the bundle"
    return sorted(
        [
            *(f"{name}: in the bundle of this checkout, but not shipped" for name in built - files),
            *(
                f"{name}: shipped, but it has no entry"
                for name in files - built - set(matching(patterns, files))
            ),
            *(
                f"{pattern}: has an entry, but is not shipped"
                for pattern in set(patterns)
                if not matching([pattern], files)
            ),
            *difference(
                set(credits_of) - set(listed["code_credits"]),
                set(sources),
                "has a credit in the game, but no entry",
                "has an entry, but no credit in the game",
            ),
            *(
                f'{what}: no SPDX identifier is known for "{licence}"'
                for what, licence in credits_of.items()
                if what in sources and licence not in LICENCES
            ),
            *difference(packages, set(listed["package"]), in_bundle, not_in_bundle),
            *difference(foreign, explained, f"code of others {in_bundle}", not_in_bundle),
        ]
    )


def copyright_line(text: str) -> str:
    """The first line that names the copyright, without the marks of a comment."""
    return next(
        line.strip("/*# ") for line in text.splitlines() if re.match(r"[/*# ]*Copyright", line)
    )


def package(name: str, entry: Mapping[str, str]) -> Component:
    """An npm package as it is installed here."""
    folder = ROOT / "node_modules" / name
    about = json.loads((folder / "package.json").read_text(encoding="utf-8"))
    lock = json.loads((ROOT / "package-lock.json").read_text(encoding="utf-8"))
    locked = lock["packages"][f"node_modules/{name}"]
    if about["version"] != locked["version"]:
        raise SbomError(
            f"{name}: {about['version']} is installed, but package-lock.json has"
            f" {locked['version']}. Run npm ci."
        )
    algorithm, _, value = locked["integrity"].partition("-")
    return Component(
        name=name,
        version=about["version"],
        licence=about["license"],
        supplier=entry["supplier"],
        purl=f"pkg:npm/{name.replace('@', '%40')}@{about['version']}",
        homepage=about["homepage"],
        credit=copyright_line(next(folder.glob("LICENSE*")).read_text(encoding="utf-8")),
        note=entry["note"],
        code=True,
        download=locked["resolved"],
        digest=(algorithm.replace("sha", "SHA-"), base64.b64decode(value).hex()),
    )


def embedded(code: str, entry: Mapping[str, str]) -> Component:
    """Code of others inside a module of a package. A comment in the module has its version."""
    module = code.partition(": ")[0]
    text = (ROOT / module).read_text(encoding="utf-8")
    version = ""
    if "version" in entry:
        found = re.search(entry["version"], text)
        if found is None:
            raise SbomError(f"{module}: does not name the version of {entry['name']}")
        version = found[1]
    return Component(
        name=entry["name"],
        version=version,
        licence=entry["licence"],
        supplier=entry["supplier"],
        purl=entry["purl"] + (f"@{entry.get('tag', '')}{version}" if version else ""),
        homepage=entry["homepage"],
        credit=copyright_line(
            (ROOT / entry["text"]).read_text(encoding="utf-8") if "text" in entry else text
        ),
        note=entry["note"],
        code=True,
        within=package_of(module) or NAME,
    )


def source(credit: Mapping[str, str], entry: dict[str, Any], shipped: Iterable[str]) -> Component:
    """A source of data, textures or sounds, as the game credits it."""
    name = entry.get("name", credit["what"])
    kind = next(kind for kind in VERSIONS if kind in entry)
    return Component(
        name=name,
        version=entry[kind],
        licence=LICENCES[credit["licence"]],
        supplier=entry["supplier"],
        purl=f"pkg:generic/{slug(name).lower()}@{entry[kind]}",
        homepage=credit["url"],
        credit=credit["text"],
        note=f"{credit['what']}. {VERSIONS[kind]}",
        files=tuple(matching(entry["files"], shipped)),
    )


def components(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: Iterable[str]
) -> list[Component]:
    """Everything that ships beside our own code. Raises SbomError when something has no entry."""
    files = sorted(shipped)
    found = problems(bundle, listed, files)
    if found:
        raise SbomError(*found)
    sources = listed["source"]
    return [
        *(package(name, entry) for name, entry in listed["package"].items()),
        *(embedded(code, entry) for code, entry in listed["embedded"].items()),
        *(
            source(credit, sources[credit["what"]], files)
            for credit in bundle["credits"]
            if credit["what"] in sources
        ),
    ]


def without_text(parts: Iterable[Component], notices: str) -> list[str]:
    """The code of others whose licence is not in the text that ships beside the game."""
    return [
        f"{part.name}: {NOTICES} does not name it"
        for part in parts
        if part.code and part.name.casefold() not in notices.casefold()
    ]


def game(about: Mapping[str, str], version: str, commit: str, archive: Path) -> Game:
    """The game in its zip. The same version and commit always give the same identifier."""
    component = Component(
        name=NAME,
        version=version,
        licence=about["licence"],
        supplier=f"Person: {about['maker']}",
        purl=f"pkg:github/marcelpetrick/{NAME}@v{version}",
        homepage=about["project"],
        credit=f"Copyright {about['maker']}",
        note="Browser 3D open world of Munich Trudering / Waldtrudering",
        code=True,
        download=f"{PROJECT}/releases/download/v{version}/{archive.name}",
        digest=("SHA-256", hashlib.sha256(archive.read_bytes()).hexdigest()),
    )
    identifier = uuid.uuid5(uuid.NAMESPACE_URL, f"{PROJECT}/tree/{commit}#v{version}")
    return Game(component, about["maker"], archive.name, identifier)


def spdx_package(part: Component) -> dict[str, Any]:
    algorithm, digest = part.digest
    files = f" Files: {', '.join(part.files)}" if part.files else ""
    return {
        "name": part.name,
        "SPDXID": part.spdx_id,
        **({"versionInfo": part.version} if part.version else {}),
        "supplier": part.supplier,
        "downloadLocation": part.download or "NOASSERTION",
        "filesAnalyzed": False,
        "homepage": part.homepage,
        "licenseConcluded": part.licence,
        "licenseDeclared": part.licence,
        "copyrightText": part.credit if part.code else "NOASSERTION",
        **({} if part.code else {"attributionTexts": [part.credit]}),
        **(
            {"checksums": [{"algorithm": algorithm.replace("-", ""), "checksumValue": digest}]}
            if digest
            else {}
        ),
        "primaryPackagePurpose": "LIBRARY" if part.code else "OTHER",
        "comment": f"{part.note}{files}",
        "externalRefs": [
            {
                "referenceCategory": "PACKAGE-MANAGER",
                "referenceType": "purl",
                "referenceLocator": part.purl,
            }
        ],
    }


def spdx(game: Game, parts: list[Component], created: str) -> dict[str, Any]:
    """The SPDX file as a dictionary."""
    root = game.component
    identifiers = {part.name: part.spdx_id for part in [root, *parts]}
    links = [("SPDXRef-DOCUMENT", "DESCRIBES", root.spdx_id)]
    for part in parts:
        outer = identifiers[part.within]
        links += [(outer, "CONTAINS", part.spdx_id), (outer, "DEPENDS_ON", part.spdx_id)]
    described = {
        **spdx_package(root),
        "packageFileName": game.archive,
        "primaryPackagePurpose": "APPLICATION",
    }
    return {
        "spdxVersion": "SPDX-2.3",
        "dataLicense": "CC0-1.0",
        "SPDXID": "SPDXRef-DOCUMENT",
        "name": f"{root.name}-{root.version}",
        "documentNamespace": f"{PROJECT}/releases/tag/v{root.version}/{game.identifier}",
        "creationInfo": {
            "created": created,
            "creators": [f"Person: {game.maker}", f"Tool: {THIS}-{root.version}"],
        },
        "documentDescribes": [root.spdx_id],
        "packages": [described, *map(spdx_package, parts)],
        "relationships": [
            {"spdxElementId": outer, "relationshipType": kind, "relatedSpdxElement": inner}
            for outer, kind, inner in links
        ],
    }


def cyclonedx_component(part: Component, others: Iterable[Component] = ()) -> dict[str, Any]:
    """The part with those of the others that are inside it."""
    algorithm, digest = part.digest
    inner = [cyclonedx_component(other) for other in others if other.within == part.name]
    links = [{"type": "website", "url": part.homepage}]
    if part.download:
        links.append({"type": "distribution", "url": part.download})
    return {
        "type": "library" if part.code else "data",
        "bom-ref": part.purl,
        "supplier": {"name": part.supplier.partition(": ")[2]},
        "name": part.name,
        **({"version": part.version} if part.version else {}),
        "description": part.note,
        **({"hashes": [{"alg": algorithm, "content": digest}]} if digest else {}),
        "licenses": [{"license": {"id": part.licence, "acknowledgement": "declared"}}],
        "copyright": part.credit,
        "purl": part.purl,
        "externalReferences": links,
        "properties": [{"name": f"{NAME}:file", "value": file} for file in part.files],
        **({"components": inner} if inner else {}),
    }


def cyclonedx(game: Game, parts: list[Component], created: str) -> dict[str, Any]:
    """The CycloneDX file as a dictionary."""
    root = game.component
    return {
        "$schema": "http://cyclonedx.org/schema/bom-1.7.schema.json",
        "bomFormat": "CycloneDX",
        "specVersion": "1.7",
        "serialNumber": f"urn:uuid:{game.identifier}",
        "version": 1,
        "metadata": {
            "timestamp": created,
            "tools": {
                "components": [{"type": "application", "name": THIS, "version": root.version}]
            },
            "authors": [{"name": game.maker}],
            "component": {**cyclonedx_component(root), "type": "application"},
            "supplier": {"name": game.maker, "url": [PROJECT]},
        },
        "components": [
            cyclonedx_component(part, parts) for part in parts if part.within == root.name
        ],
        "dependencies": [
            {
                "ref": outer.purl,
                "dependsOn": sorted(part.purl for part in parts if part.within == outer.name),
            }
            for outer in [root, *parts]
        ],
    }


def spdx_problems(path: Path) -> list[str]:
    """What the validator of the SPDX project finds wrong with the file."""
    try:
        document = parse_file(str(path))
    except SPDXParsingError as error:
        return [str(message) for message in error.messages]
    return [message.validation_message for message in validate_full_spdx_document(document)]


def cyclonedx_problems(path: Path) -> list[str]:
    """Where the file breaks the official schema, which is part of the CycloneDX library."""
    validator = JsonStrictValidator(SchemaVersion.V1_7)
    found = validator.validate_str(path.read_text(encoding="utf-8"), all_errors=True)
    return [f"{error.data.json_path}: {error.data.message}" for error in found or ()]


def main(arguments: list[str]) -> int:
    """Write and check both files for the zip named by the only argument."""
    if len(arguments) != 1 or not arguments[0].endswith(".zip"):
        print(f"Usage: python {THIS} GAME.zip", file=sys.stderr)
        return 2
    archive = Path(arguments[0])
    with zipfile.ZipFile(archive) as packed:
        shipped = [name for name in packed.namelist() if not name.endswith("/")]
        notices = packed.read(NOTICES).decode("utf-8") if NOTICES in shipped else ""
    bundle = read_bundle()
    try:
        parts = components(bundle, read_list(), shipped)
        if missing := without_text(parts, notices):
            raise SbomError(*missing)
    except SbomError as error:
        print(*error.args, sep="\n", file=sys.stderr)
        return 1
    head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, check=True, capture_output=True)
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    described = game(bundle["about"], version, head.stdout.decode("ascii").strip(), archive)
    created = datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    valid, invalid = [], []
    for suffix, kind, write, check in (
        (".spdx.json", "SPDX 2.3", spdx, spdx_problems),
        (".sbom.cdx.json", "CycloneDX 1.7", cyclonedx, cyclonedx_problems),
    ):
        path = archive.with_suffix(suffix)
        text = json.dumps(write(described, parts, created), indent=2, ensure_ascii=False)
        path.write_text(f"{text}\n", encoding="utf-8")
        invalid += [f"{path}: {problem}" for problem in check(path)]
        valid.append(f"{path}: valid {kind}, {len(parts) + 1} components")
    if invalid:
        print(*invalid, sep="\n", file=sys.stderr)
        return 1
    print(*valid, sep="\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
