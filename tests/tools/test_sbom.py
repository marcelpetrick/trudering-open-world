# SPDX-License-Identifier: GPL-3.0-or-later
"""REQ-060: both bills of materials are valid, name all that ships, and say the same."""

import copy
import hashlib
import json
import re
import runpy
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest

from tools import sbom

NAME = "trudering-open-world"
VERSION = "1.2.3"
COMMIT = "0123456789abcdef0123456789abcdef01234567"
CREATED = "2026-12-25T10:11:12Z"
WORLD = "world/turnerschule/"
PUBLIC = sbom.ROOT / "web/public"
DECODER = "node_modules/three/examples/jsm/libs/meshopt_decoder.module.js"
CORE = "node_modules/three/build/three.core.js"
SKY = "src/look/vendor/skyDome.ts"
DAYLIGHT = (
    "https://www.researchgate.net/publication/220720443_A_Practical_Analytic_Model_for_Daylight"
)
INSIDE_THREE = [
    "meshoptimizer",
    "earcut",
    "quickhull3d",
    "gl-matrix",
    "GeometricTools",
    "CubicPoly",
    "generateUUID",
]
# The code of others in our own folder for it.
OUR_COPIES = ["three.js-sky", "atmospheric-scattering"]
# The code that names no version of its source.
NO_VERSION = {*INSIDE_THREE, "atmospheric-scattering"} - {"meshoptimizer", "earcut"}


@pytest.fixture(scope="session")
def real_bundle() -> dict[str, Any]:
    """The credits and the bundle of the game as it is now."""
    return sbom.read_bundle()


@pytest.fixture
def bundle(real_bundle: dict[str, Any]) -> dict[str, Any]:
    return copy.deepcopy(real_bundle)


@pytest.fixture
def listed() -> dict[str, Any]:
    return sbom.read_list()


@pytest.fixture
def shipped(bundle: dict[str, Any]) -> list[str]:
    """What the build zip holds: the bundle and a copy of web/public."""
    copied = [path.relative_to(PUBLIC).as_posix() for path in PUBLIC.rglob("*") if path.is_file()]
    return sorted([*bundle["files"], *copied])


@pytest.fixture
def archive(tmp_path: Path) -> Path:
    path = tmp_path / f"{NAME}-v{VERSION}.zip"
    path.write_bytes(b"the build")
    return path


@pytest.fixture
def documents(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str], archive: Path
) -> tuple[dict[str, Any], dict[str, Any]]:
    """The SPDX and the CycloneDX file of the game as it is now."""
    parts = sbom.components(bundle, listed, shipped)
    game = sbom.game(bundle["about"], VERSION, COMMIT, archive)
    return sbom.spdx(game, parts, CREATED), sbom.cyclonedx(game, parts, CREATED)


def write(path: Path, document: dict[str, Any]) -> Path:
    path.write_text(json.dumps(document), encoding="utf-8")
    return path


def count_of(bundle: dict[str, Any]) -> int:
    """The game, three.js, Vite, Rolldown, the copied code, and each credit that is not for code."""
    code = {"Trudering Open World", "three.js", "meshoptimizer"}
    copied = len(INSIDE_THREE) + len(OUR_COPIES)
    return 4 + copied + sum(credit["what"] not in code for credit in bundle["credits"])


def spdx_rows(document: dict[str, Any]) -> dict[str, tuple[str, ...]]:
    """Address -> name, version, licence, supplier, credit and origin of each package."""
    return {
        package["externalRefs"][0]["referenceLocator"]: (
            package["name"],
            package.get("versionInfo", ""),
            package["licenseDeclared"],
            package["supplier"].partition(": ")[2],
            package.get("attributionTexts", [package["copyrightText"]])[0],
            package["homepage"],
        )
        for package in document["packages"]
    }


def all_parts(document: dict[str, Any]) -> list[dict[str, Any]]:
    """The parts of the game, each followed by the parts inside it."""
    return [
        inner for part in document["components"] for inner in (part, *part.get("components", []))
    ]


def cyclonedx_rows(document: dict[str, Any]) -> dict[str, tuple[str, ...]]:
    return {
        part["purl"]: (
            part["name"],
            part.get("version", ""),
            part["licenses"][0]["license"]["id"],
            part["supplier"]["name"],
            part["copyright"],
            next(link["url"] for link in part["externalReferences"] if link["type"] == "website"),
        )
        for part in [document["metadata"]["component"], *all_parts(document)]
    }


def test_both_files_are_valid(
    documents: tuple[dict[str, Any], dict[str, Any]], tmp_path: Path
) -> None:
    spdx, cyclonedx = documents
    assert (spdx["spdxVersion"], cyclonedx["specVersion"]) == ("SPDX-2.3", "1.7")
    assert sbom.spdx_problems(write(tmp_path / "game.spdx.json", spdx)) == []
    assert sbom.cyclonedx_problems(write(tmp_path / "game.sbom.cdx.json", cyclonedx)) == []


def test_both_files_list_the_same_components_with_the_same_licences(
    documents: tuple[dict[str, Any], dict[str, Any]], bundle: dict[str, Any]
) -> None:
    spdx, cyclonedx = (spdx_rows(documents[0]), cyclonedx_rows(documents[1]))
    assert spdx == cyclonedx
    assert len(spdx) == len(documents[0]["packages"]) == count_of(bundle)
    lock = json.loads((sbom.ROOT / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    three, vite, rolldown = (
        lock[f"node_modules/{name}"]["version"] for name in ("three", "vite", "rolldown")
    )
    licences = {row[:3] for row in spdx.values()}
    assert {
        (NAME, VERSION, "GPL-3.0-or-later"),
        ("three", three, "MIT"),
        ("vite", vite, "MIT"),
        ("rolldown", rolldown, "MIT"),
        ("LoD2 buildings", "2026-12-14", "CC-BY-4.0"),
        ("DOP40 ground and roof colours", "2024-08-24", "CC-BY-4.0"),
        ("OpenStreetMap", "2026-12-14", "ODbL-1.0"),
        ("Red Bricks 04", "2026-12-23", "CC0-1.0"),
        ("Police siren", "2026-12-22", "CC-BY-4.0"),
    } <= licences
    credits_of = {row[0]: row[4] for row in spdx.values()}
    assert credits_of["three"] == "Copyright © 2010-2026 three.js authors"
    assert credits_of["vite"].endswith("VoidZero Inc. and Vite contributors")
    assert "Konrad Gutkowski" in credits_of["Police siren"]


def test_the_decoder_inside_three_has_the_version_of_its_own_header(
    documents: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    header = (sbom.ROOT / DECODER).read_text(encoding="utf-8")[:500]
    version = re.search(r"Built from meshoptimizer (\S+)", header)
    assert version
    row = cyclonedx_rows(documents[1])[f"pkg:github/zeux/meshoptimizer@v{version[1]}"]
    assert row[:3] == ("meshoptimizer", version[1], "MIT")
    assert "Arseny Kapoulkine" in row[4]


def test_the_libraries_copied_into_three_are_in_both_files(
    documents: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    package = next(part for part in documents[0]["packages"] if part["name"] == "earcut")
    assert (package["versionInfo"], package["licenseDeclared"]) == ("3.0.2", "ISC")
    assert package["copyrightText"] == "Copyright (c) 2024, Mapbox"
    part = next(part for part in all_parts(documents[1]) if part["name"] == "quickhull3d")
    assert part["purl"] == "pkg:npm/quickhull3d"
    assert part["licenses"][0]["license"]["id"] == "MIT"
    assert "Mauricio Poppe" in part["copyright"]
    rows = cyclonedx_rows(documents[1])
    assert rows["pkg:npm/gl-matrix"] == (
        "gl-matrix",
        "",
        "MIT",
        "Brandon Jones and Colin MacKenzie IV",
        "Copyright (c) 2015-2025, Brandon Jones, Colin MacKenzie IV.",
        "https://github.com/toji/gl-matrix",
    )
    assert rows["pkg:github/pmjoniak/GeometricTools"] == (
        "GeometricTools",
        "",
        "BSL-1.0",
        "David Eberly",
        "Copyright (c) 1998-2018 David Eberly, Geometric Tools, Redmond WA 98052",
        "https://github.com/pmjoniak/GeometricTools",
    )


def test_the_minimum_elements_are_in_the_spdx_file(
    documents: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    """Supplier, name, version, unique identifier, relation, author and time."""
    document = documents[0]
    assert document["creationInfo"] == {
        "created": CREATED,
        "creators": ["Person: Marcel Petrick", f"Tool: tools/sbom.py-{VERSION}"],
    }
    packages = document["packages"]
    for package in packages:
        assert re.match(r"(Person|Organization): \S", package["supplier"])
        assert package["name"]
        assert ("versionInfo" not in package) == (package["name"] in NO_VERSION)
        assert re.match(r"\d", package.get("versionInfo", "0"))
        assert package["licenseDeclared"] == package["licenseConcluded"]
    identifiers = {package["SPDXID"] for package in packages}
    assert len(identifiers) == len(packages)
    links = {
        (link["spdxElementId"], link["relationshipType"], link["relatedSpdxElement"])
        for link in document["relationships"]
    }
    game, three = (f"SPDXRef-Package-{name}" for name in (NAME, "three"))
    inside = {f"SPDXRef-Package-{name}" for name in INSIDE_THREE}
    assert document["documentDescribes"] == [game]
    assert ("SPDXRef-DOCUMENT", "DESCRIBES", game) in links
    assert (game, "DEPENDS_ON", three) in links
    # Each part is contained once, all of them in the game but the code inside three.js.
    contained = {inner: outer for outer, kind, inner in links if kind == "CONTAINS"}
    assert contained.keys() == identifiers - {game}
    assert {inner for inner, outer in contained.items() if outer != game} == inside
    assert {contained[inner] for inner in inside} == {three}
    # What contains a part also needs it to run.
    assert {(outer, inner) for outer, kind, inner in links if kind == "DEPENDS_ON"} == {
        (outer, inner) for inner, outer in contained.items()
    }


def test_the_minimum_elements_are_in_the_cyclonedx_file(
    documents: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    document = documents[1]
    metadata = document["metadata"]
    assert metadata["timestamp"] == CREATED
    assert metadata["authors"] == [{"name": "Marcel Petrick"}]
    assert metadata["supplier"] == {"name": "Marcel Petrick", "url": [sbom.PROJECT]}
    assert metadata["tools"]["components"][0]["version"] == VERSION
    game, parts = metadata["component"], all_parts(document)
    # Nested means contained. Five parts are inside three.js, all others directly in the game.
    nested = {part["name"]: part["components"] for part in parts if "components" in part}
    assert [(name, [part["name"] for part in inner]) for name, inner in nested.items()] == [
        ("three", INSIDE_THREE)
    ]
    assert "compositions" not in document
    for part in [game, *parts]:
        assert part["supplier"]["name"]
        assert part["name"]
        assert ("version" not in part) == (part["name"] in NO_VERSION)
        assert re.match(r"\d", part.get("version", "0"))
    by_name = {part["name"]: part["bom-ref"] for part in parts}
    assert len({game["bom-ref"], *by_name.values()}) == len(parts) + 1
    needs = {entry["ref"]: entry["dependsOn"] for entry in document["dependencies"]}
    assert needs.keys() == {game["bom-ref"], *by_name.values()}
    inside = {by_name[name] for name in INSIDE_THREE}
    assert sorted(needs[game["bom-ref"]]) == sorted({*by_name.values()} - inside)
    assert needs[by_name["three"]] == sorted(inside)
    assert needs[by_name["Red Bricks 04"]] == []
    kinds = {part["name"]: part["type"] for part in parts}
    assert (game["type"], kinds["three"], kinds["Red Bricks 04"]) == (
        "application",
        "library",
        "data",
    )


def test_both_files_name_the_zip_with_its_sha_256(
    documents: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    digest = hashlib.sha256(b"the build").hexdigest()
    address = f"{sbom.PROJECT}/releases/download/v{VERSION}/{NAME}-v{VERSION}.zip"
    package = documents[0]["packages"][0]
    assert package["checksums"] == [{"algorithm": "SHA256", "checksumValue": digest}]
    assert package["packageFileName"] == f"{NAME}-v{VERSION}.zip"
    assert package["downloadLocation"] == address
    game = documents[1]["metadata"]["component"]
    assert game["hashes"] == [{"alg": "SHA-256", "content": digest}]
    assert {"type": "distribution", "url": address} in game["externalReferences"]


def test_both_files_say_which_files_come_from_a_source(
    documents: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    names = ["textures/houses/brick.webp", "textures/houses/brick-normal.webp"]
    package = next(part for part in documents[0]["packages"] if part["name"] == "Red Bricks 04")
    assert package["comment"].endswith(f"Files: {', '.join(names)}")
    part = next(part for part in documents[1]["components"] if part["name"] == "Red Bricks 04")
    assert part["properties"] == [{"name": f"{NAME}:file", "value": name} for name in names]


def test_the_serial_number_comes_from_the_version_and_the_commit(
    bundle: dict[str, Any], archive: Path
) -> None:
    def number(version: str, commit: str) -> str:
        game = sbom.game(bundle["about"], version, commit, archive)
        serial = str(sbom.cyclonedx(game, [], CREATED)["serialNumber"])
        # The address of the SPDX file must be as unique.
        assert sbom.spdx(game, [], CREATED)["documentNamespace"].endswith(
            serial.removeprefix("urn:uuid:")
        )
        return serial

    first = number(VERSION, COMMIT)
    assert UUID(first).version == 5
    assert first == number(VERSION, COMMIT)
    assert len({first, number("1.2.4", COMMIT), number(VERSION, COMMIT[::-1])}) == 3


def test_a_shipped_file_without_an_entry_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, [*shipped, "textures/new.webp", "sounds/new.wav"])
    assert error.value.args == (
        "sounds/new.wav: shipped, but it has no entry",
        "textures/new.webp: shipped, but it has no entry",
    )


def test_a_build_without_the_texts_of_the_licences_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    texts = {"LICENSE.txt", "THIRD-PARTY-NOTICES.txt"}
    bundle["files"] = [name for name in bundle["files"] if name not in texts]
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, sorted({*shipped} - texts))
    assert error.value.args == tuple(
        f"{text}: has an entry, but is not shipped" for text in sorted(texts)
    )


def test_an_entry_for_a_file_that_is_gone_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    shipped.remove("sounds/handbrake.wav")
    shipped.remove("manifest.webmanifest")
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == (
        "manifest.webmanifest: has an entry, but is not shipped",
        "sounds/handbrake.wav: has an entry, but is not shipped",
    )


def test_the_zip_of_another_build_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    """The list of packages is only true for the bundle that was looked at."""
    bundle["files"].remove("index.html")
    bundle["files"].append("assets/index-other.js")
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == (
        "assets/index-other.js: in the bundle of this checkout, but not shipped",
        "index.html: shipped, but it has no entry",
    )


def test_credits_and_entries_must_be_the_same(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    listed["source"]["Gone"] = listed["source"]["Red Bricks 04"]
    bundle["credits"].append({"what": "New", "text": "A", "licence": "CC0", "url": "https://a.org"})
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == (
        "Gone: has an entry, but no credit in the game",
        "New: has a credit in the game, but no entry",
    )


def test_names_that_look_the_same_are_the_same(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An "ä" can be one code point or two. The credit and the entry may differ in that."""
    one, two = "Einzelb\u00e4ume", "Einzelba\u0308ume"
    (tmp_path / "tools").mkdir()
    path = tmp_path / "tools/sbom_sources.toml"
    path.write_text(f'[source."{two}"]\nstate = "2025-02-13"\n', encoding="utf-8")
    monkeypatch.setattr(sbom, "ROOT", tmp_path)
    assert list(sbom.read_list()["source"]) == [one]

    def run(command: list[str], **_: object) -> subprocess.CompletedProcess[bytes]:
        text = json.dumps({"credits": [{"what": two}]}, ensure_ascii=False)
        return subprocess.CompletedProcess(command, 0, stdout=text.encode("utf-8"))

    monkeypatch.setattr(subprocess, "run", run)
    assert sbom.read_bundle() == {"credits": [{"what": one}]}


def test_a_licence_without_a_known_identifier_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    credit = next(entry for entry in bundle["credits"] if entry["what"] == "Red Bricks 04")
    credit["licence"] = "Own terms"
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == ('Red Bricks 04: no SPDX identifier is known for "Own terms"',)


@pytest.mark.parametrize(
    ("module", "problem"),
    [
        ("node_modules/left-pad/index.js", "left-pad: in the bundle, but it has no entry"),
        ("node_modules/@a/b/index.js", "@a/b: in the bundle, but it has no entry"),
        ("\0other/runtime.js", "other: in the bundle, but it has no entry"),
        (
            "node_modules/three/examples/jsm/libs/fflate.module.js",
            "node_modules/three/examples/jsm/libs/fflate.module.js:"
            " code of others in the bundle, but it has no entry",
        ),
    ],
)
def test_code_of_others_without_an_entry_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str], module: str, problem: str
) -> None:
    bundle["modules"].append(module)
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == (problem,)


@pytest.mark.parametrize(
    ("comment", "name"),
    [
        ("// copy of some/library version 1.2", "some/library"),
        (" * is a port of [hull](https://example.org/hull)", "hull"),
        ("// Port of shapes.js' function", "shapes.js"),
        ("// ported from https://example.org/x", "https://example.org/x"),
        ("// based on https://example.org/x/y.js", "https://example.org/x/y.js"),
        (
            " * Based on a view in [some example](https://example.org/x.html).",
            "https://example.org/x.html",
        ),
        ("// Formulas obtained from: https://example.org/b%C3%A9.", "https://example.org/b%C3%A9"),
        ("// loaded from 'https://example.org/model.bin'", ""),
        (
            "/*\nBased on a c++ solution in\n- http://example.org/q/1/\n*/",
            "http://example.org/q/1/",
        ),
        ("// http://stackoverflow.com/q/1/a#2", "http://stackoverflow.com/q/1/a#2"),
        ("// based on the paper\n// of last year\n// see https://example.org/x", ""),
        ("// Create a copy of the buffer", ""),
        ("// the port of the server", ""),
    ],
)
def test_a_comment_about_copied_code_needs_an_entry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, comment: str, name: str
) -> None:
    module = "node_modules/three/new.js"
    (tmp_path / module).parent.mkdir(parents=True)
    (tmp_path / module).write_text(comment, encoding="utf-8")
    (tmp_path / "ours.js").write_text(comment, encoding="utf-8")
    monkeypatch.setattr(sbom, "ROOT", tmp_path)
    assert sbom.foreign_code([module, "ours.js"]) == ({f"{module}: {name}"} if name else set())


def test_code_in_our_own_folder_for_copies_needs_an_entry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    module = "src/look/vendor/copy.ts"
    (tmp_path / module).parent.mkdir(parents=True)
    (tmp_path / module).write_text("// based on https://example.org/x", encoding="utf-8")
    monkeypatch.setattr(sbom, "ROOT", tmp_path)
    assert sbom.foreign_code([module]) == {module, f"{module}: https://example.org/x"}


def test_the_copy_of_the_sky_is_a_part_of_the_game(
    documents: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    rows = cyclonedx_rows(documents[1])
    assert rows["pkg:npm/three@0.187.0"][:4] == (
        "three.js-sky",
        "0.187.0",
        "MIT",
        "three.js authors",
    )


def test_copied_code_that_the_game_starts_to_use_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    bundle["used"][CORE].append("ShapePath")
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == (
        f"{CORE}: paper.js: code of others in the bundle, but it has no entry",
    )


def test_an_origin_without_an_entry_or_a_reason_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    del listed["embedded"][f"{SKY}: {DAYLIGHT}"]
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == (
        f"{SKY}: {DAYLIGHT}: code of others in the bundle, but it has no entry",
    )


@pytest.mark.parametrize("table", ["no_copy", "left_out"])
def test_a_reason_for_a_comment_that_is_gone_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str], table: str
) -> None:
    listed[table][f"{CORE}: gone"] = "Gone"
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == (f"{CORE}: gone: has an entry, but is not in the bundle",)


def test_each_reason_says_why_the_code_is_no_copy(listed: dict[str, Any]) -> None:
    assert all(len(reason) > 20 for reason in listed["no_copy"].values())


def test_a_package_in_another_version_than_locked_stops_the_tool(
    listed: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    folder = tmp_path / "node_modules/three"
    folder.mkdir(parents=True)
    (folder / "package.json").write_text('{"version": "0.1.0"}', encoding="utf-8")
    lock = {"packages": {"node_modules/three": {"version": "0.2.0"}}}
    (tmp_path / "package-lock.json").write_text(json.dumps(lock), encoding="utf-8")
    monkeypatch.setattr(sbom, "ROOT", tmp_path)
    with pytest.raises(sbom.SbomError, match=r"0\.1\.0 is installed, .* 0\.2\.0\. Run npm ci"):
        sbom.package("three", listed["package"]["three"])


def test_code_whose_licence_text_does_not_ship_stops_the_tool(
    bundle: dict[str, Any],
    shipped: list[str],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(sbom, "read_bundle", lambda: bundle)
    path = zipped(tmp_path, shipped, notices=TEXTS.replace("earcut, ", ""))
    assert sbom.main([str(path)]) == 1
    assert capsys.readouterr().err == "earcut: THIRD-PARTY-NOTICES.txt does not name it\n"


def test_embedded_code_that_no_longer_names_its_version_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    listed["embedded"][DECODER]["version"] = r"Made from meshoptimizer (\S+)"
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == (f"{DECODER}: does not name the version of meshoptimizer",)


def test_an_entry_for_code_that_is_gone_stops_the_tool(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    bundle["modules"] = ["src/main.ts", "node_modules/three/build/three.core.js"]
    with pytest.raises(sbom.SbomError) as error:
        sbom.components(bundle, listed, shipped)
    assert error.value.args == (
        "node_modules/three/build/three.module.js: https://www.khronos.org/registry/webgl/"
        "extensions/KHR_parallel_shader_compile/: has an entry, but is not in the bundle",
        f"{DECODER}: has an entry, but is not in the bundle",
        "node_modules/three/examples/jsm/math/ConvexHull.js: quickhull3d:"
        " has an entry, but is not in the bundle",
        "rolldown: has an entry, but is not in the bundle",
        f"{SKY}: has an entry, but is not in the bundle",
        f"{SKY}: {DAYLIGHT}: has an entry, but is not in the bundle",
        "vite: has an entry, but is not in the bundle",
    )


def test_the_table_of_map_files_in_the_documents_names_the_same_sources(
    listed: dict[str, Any], shipped: list[str]
) -> None:
    """docs/assets.md is for people, tools/sbom_sources.toml for the tool: they cannot differ."""
    text = (sbom.ROOT / "docs/assets.md").read_text(encoding="utf-8")
    table = text.partition("### Shipped map files")[2].partition("## Textures")[0]
    sources = listed["source"].values()
    names = {source["table"] for source in sources if "table" in source}
    seen = set()
    for files, made_from in re.findall(r"^\| (`.*?) \| (.*?) \|$", table, re.M):
        for file in re.findall(r"`(.+?)`", files):
            if file == "manifest.json":
                continue
            seen.add(WORLD + file)
            assert {name for name in names if name in made_from} == {
                source["table"] for source in sources if WORLD + file in source["files"]
            }, file
    assert seen == {
        file for source in sources for file in source["files"] if file.startswith(WORLD)
    }


def test_the_tables_of_textures_and_sounds_name_the_same_sources(
    bundle: dict[str, Any], listed: dict[str, Any], shipped: list[str]
) -> None:
    text = (sbom.ROOT / "docs/assets.md").read_text(encoding="utf-8")
    rows = [line for line in text.splitlines() if line.startswith("| `")]
    checked = 0
    for credit in bundle["credits"]:
        source = listed["source"].get(credit["what"], {"files": [], "table": ""})
        if "table" in source:
            continue
        for file in sbom.matching(source["files"], shipped):
            if file.endswith(".LICENSE.txt"):
                continue
            name = file.removeprefix("textures/")
            assert any(f"`{name}`" in row and f"({credit['url']})" in row for row in rows), file
            checked += 1
    assert checked > 30


def test_the_dates_are_those_of_the_world_and_of_the_documents(listed: dict[str, Any]) -> None:
    sources = listed["source"]
    dates = json.loads((PUBLIC / WORLD / "manifest.json").read_text("utf-8"))["sourceDates"]
    assert dates == {
        "dop40": sources["DOP40 ground and roof colours"]["state"],
        "trees": sources["Einzelbäume"]["state"],
    }
    assets = (sbom.ROOT / "docs/assets.md").read_text(encoding="utf-8")
    states = {
        source["state"] for source in sources.values() if source.get("table") == "OpenStreetMap"
    }
    assert [f"OpenStreetMap (state {state})" in assets for state in states] == [True]


@pytest.mark.parametrize(
    ("path", "value", "problem"),
    [
        (("timestamp",), "yesterday", "yesterday"),
        (("timestamp",), "2026-13-25T10:11:12Z", "2026-13-25"),
        (("supplier", "url"), ["https://example.org/a b"], "https://example.org/a b"),
        (("author",), "nobody", "author"),
    ],
)
def test_the_cyclonedx_check_finds_a_wrong_time_address_and_field(
    documents: tuple[dict[str, Any], dict[str, Any]],
    tmp_path: Path,
    path: tuple[str, ...],
    value: object,
    problem: str,
) -> None:
    document = documents[1]
    place = document["metadata"]
    for key in path[:-1]:
        place = place[key]
    place[path[-1]] = value
    found = sbom.cyclonedx_problems(write(tmp_path / "bad.sbom.cdx.json", document))
    assert len(found) == 1
    assert problem in found[0]


def test_the_spdx_check_finds_a_wrong_reference_and_a_wrong_time(
    documents: tuple[dict[str, Any], dict[str, Any]], tmp_path: Path
) -> None:
    document = documents[0]
    document["relationships"][0]["relatedSpdxElement"] = "SPDXRef-Package-missing"
    path = write(tmp_path / "bad.spdx.json", document)
    assert any("SPDXRef-Package-missing" in problem for problem in sbom.spdx_problems(path))
    document["creationInfo"]["created"] = "2026-12-22T22:26:01.371Z"
    assert any("22:26:01.371Z" in problem for problem in sbom.spdx_problems(write(path, document)))


TEXTS = ", ".join(["three.js", "Vite", "Rolldown", *INSIDE_THREE, *OUR_COPIES])


def zipped(folder: Path, names: list[str], notices: str = TEXTS) -> Path:
    path = folder / "game.zip"
    with zipfile.ZipFile(path, "w") as archive:
        archive.mkdir("textures")
        for name in names:
            archive.writestr(name, notices if name == sbom.NOTICES else name)
    return path


def test_writes_both_files_beside_the_zip(
    bundle: dict[str, Any],
    shipped: list[str],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(sbom, "read_bundle", lambda: bundle)
    path = zipped(tmp_path, shipped)
    assert sbom.main([str(path)]) == 0
    count = count_of(bundle)
    assert capsys.readouterr().out == (
        f"{tmp_path}/game.spdx.json: valid SPDX 2.3, {count} components\n"
        f"{tmp_path}/game.sbom.cdx.json: valid CycloneDX 1.7, {count} components\n"
    )
    spdx, cyclonedx = (
        json.loads((tmp_path / name).read_text(encoding="utf-8"))
        for name in ("game.spdx.json", "game.sbom.cdx.json")
    )
    version = (sbom.ROOT / "VERSION").read_text(encoding="utf-8").strip()
    assert spdx["packages"][0]["versionInfo"] == version
    assert cyclonedx["metadata"]["component"]["version"] == version
    assert spdx["creationInfo"]["created"] == cyclonedx["metadata"]["timestamp"]
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    assert cyclonedx["metadata"]["component"]["hashes"][0]["content"] == digest


def test_fails_when_a_file_is_not_valid(
    bundle: dict[str, Any],
    shipped: list[str],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(sbom, "read_bundle", lambda: bundle)
    monkeypatch.setitem(sbom.LICENCES, "CC0", "No-Such-Licence")
    assert sbom.main([str(zipped(tmp_path, shipped))]) == 1
    output = capsys.readouterr()
    assert output.out == ""
    assert "game.spdx.json: " in output.err
    assert "game.sbom.cdx.json: " in output.err


def test_fails_when_the_zip_and_the_list_differ(
    bundle: dict[str, Any],
    shipped: list[str],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(sbom, "read_bundle", lambda: bundle)
    path = zipped(tmp_path, [*shipped, "textures/new.webp"])
    assert sbom.main([str(path)]) == 1
    assert capsys.readouterr().err == "textures/new.webp: shipped, but it has no entry\n"
    assert [entry.name for entry in tmp_path.iterdir()] == ["game.zip"]


@pytest.mark.parametrize("arguments", [[], ["game.json"], ["a.zip", "b.zip"]])
def test_explains_its_use(arguments: list[str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys, "argv", ["sbom.py", *arguments])
    with pytest.raises(SystemExit) as stopped:
        runpy.run_path(str(sbom.ROOT / "tools" / "sbom.py"), run_name="__main__")
    assert stopped.value.code == 2
