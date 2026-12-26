# SPDX-License-Identifier: GPL-3.0-or-later
import json
import struct
import subprocess
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from numpy.typing import NDArray

from . import E, N
from .appearance import building_keys
from .buildings import Building, Rings, mesh_surfaces
from .details import RoofPlan, decorate
from .rasters import Orthophoto

VERTEX_BUFFER = 34962
INDEX_BUFFER = 34963
GL_FLOAT = 5126
GL_UNSIGNED_BYTE = 5121
GL_UNSIGNED_SHORT = 5123
GL_UNSIGNED_INT = 5125


# glTF name: (numpy type, component type, accessor type, extra accessor fields)
ATTRIBUTES = {
    "TEXCOORD_0": ("<f4", GL_FLOAT, "VEC2", {}),
    "COLOR_0": ("u1", GL_UNSIGNED_BYTE, "VEC4", {"normalized": True}),
    "_WALL": ("<f4", GL_FLOAT, "SCALAR", {}),
    "_BUILDING": ("<f4", GL_FLOAT, "SCALAR", {}),
}
MATERIALS = ("Walls", "Roofs", "Plinths")
# Start a new primitive before a part outgrows 16-bit indices.
CHUNK = 65535


@dataclass
class MeshPart:
    vertices: list[NDArray[np.float64]] = field(default_factory=list)
    indices: list[int] = field(default_factory=list)
    attributes: dict[str, list[object]] = field(default_factory=dict)

    def add(
        self,
        vertices: NDArray[np.float64],
        faces: Iterable[Sequence[int]],
        **attributes: Iterable[object],
    ) -> None:
        offset = len(self.vertices)
        self.vertices.extend(vertices)
        self.indices.extend(offset + i for face in faces for i in face)
        for name, values in attributes.items():
            self.attributes.setdefault(name, []).extend(values)


@dataclass
class Mesh:
    parts: list[MeshPart] = field(default_factory=lambda: [MeshPart()])

    def add(
        self,
        vertices: NDArray[np.float64],
        faces: Iterable[Sequence[int]],
        **attributes: Iterable[object],
    ) -> None:
        last = self.parts[-1]
        if last.vertices and len(last.vertices) + len(vertices) > CHUNK:
            last = MeshPart()
            self.parts.append(last)
        last.add(vertices, faces, **attributes)


@dataclass
class Buffer:
    data: bytearray = field(default_factory=bytearray)
    views: list[dict[str, int]] = field(default_factory=list)
    accessors: list[dict[str, object]] = field(default_factory=list)

    def add(
        self, data: bytes, target: int, component: int, count: int, shape: str, **metadata: object
    ) -> int:
        self.data.extend(b"\0" * (-len(self.data) % 4))
        self.views.append(
            {
                "buffer": 0,
                "byteOffset": len(self.data),
                "byteLength": len(data),
                "target": target,
            }
        )
        self.data.extend(data)
        self.accessors.append(
            {
                "bufferView": len(self.views) - 1,
                "componentType": component,
                "count": count,
                "type": shape,
                **metadata,
            }
        )
        return len(self.accessors) - 1


def primitive(part: MeshPart, buffer: Buffer, base: float, material: int) -> dict[str, object]:
    geo = np.asarray(part.vertices, dtype="float64")
    positions = np.column_stack((geo[:, 0] - E, geo[:, 2] - base, N - geo[:, 1])).astype("<f4")
    # Keep index values below glTF's reserved primitive-restart value.
    dtype, component = (
        ("<u2", GL_UNSIGNED_SHORT) if len(positions) <= 65535 else ("<u4", GL_UNSIGNED_INT)
    )
    idx = np.asarray(part.indices, dtype=dtype)
    position = buffer.add(
        positions.tobytes(),
        VERTEX_BUFFER,
        GL_FLOAT,
        len(positions),
        "VEC3",
        min=positions.min(axis=0).tolist(),
        max=positions.max(axis=0).tolist(),
    )
    indices = buffer.add(idx.tobytes(), INDEX_BUFFER, component, len(idx), "SCALAR")
    attributes = {"POSITION": position}
    for name, values in part.attributes.items():
        dtype, component, shape, extra = ATTRIBUTES[name]
        data = np.asarray(values, dtype=dtype)
        attributes[name] = buffer.add(
            data.tobytes(), VERTEX_BUFFER, component, len(positions), shape, **extra
        )
    return {"attributes": attributes, "indices": indices, "material": material}


def glb(
    buildings: Sequence[Building],
    base: float,
    photo: Orthophoto,
    *,
    keys: dict[str, int] | None = None,
    wall_rings: dict[int, list[Rings]] | None = None,
) -> tuple[bytes, int, dict[int, tuple[int, int]]]:
    meshes = Mesh(), Mesh(), Mesh()
    if keys is None:
        keys = building_keys(buildings)
    fallbacks = 0
    shapes: dict[int, tuple[int, int]] = {}
    # All shells first: an overhang depends on the roofs beside it.
    shells = [mesh_surfaces(building) for building in buildings]
    plan = RoofPlan(buildings, [surfaces for surfaces, _ in shells])
    for house, (building, (surfaces, fallback)) in enumerate(zip(buildings, shells, strict=True)):
        fallbacks += fallback
        key = keys[building.identifier]
        if wall_rings is not None:
            wall_rings[key] = [rings for _, rings in surfaces[0]]
        shapes[key] = decorate(house, plan, photo, key, *meshes)
    buffer = Buffer()
    if not meshes[0].parts[0].indices or not meshes[1].parts[0].indices:
        raise ValueError("No complete building geometry inside the slice")
    primitives = [
        primitive(part, buffer, base, material)
        for material, mesh in enumerate(meshes)
        for part in mesh.parts
        if part.indices
    ]
    document = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": primitives}],
        "materials": [
            {"name": name, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 1}}
            for name in MATERIALS
        ],
        "accessors": buffer.accessors,
        "bufferViews": buffer.views,
        "buffers": [{"byteLength": len(buffer.data)}],
    }
    encoded = json.dumps(document, separators=(",", ":"), allow_nan=False).encode("utf-8")
    encoded += b" " * (-len(encoded) % 4)
    buffer.data.extend(b"\0" * (-len(buffer.data) % 4))
    header = struct.pack(
        "<4sIII4s", b"glTF", 2, 28 + len(encoded) + len(buffer.data), len(encoded), b"JSON"
    )
    return (
        header + encoded + struct.pack("<I4s", len(buffer.data), b"BIN\0") + buffer.data,
        fallbacks,
        shapes,
    )


def compress(model: bytes) -> bytes:
    encoder = Path(__file__).with_name("meshopt.mjs")
    output = subprocess.run(
        ["node", str(encoder)], input=model, stdout=subprocess.PIPE, check=True
    ).stdout
    if not output.startswith(b"glTF"):
        raise ValueError("Mesh encoder wrote no GLB")
    return output
