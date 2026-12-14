# SPDX-License-Identifier: GPL-3.0-or-later
import json
import struct
from dataclasses import dataclass, field

import numpy as np

from . import E, N
from .buildings import mesh_surfaces

VERTEX_BUFFER = 34962
INDEX_BUFFER = 34963
GL_FLOAT = 5126
GL_UNSIGNED_BYTE = 5121
GL_UNSIGNED_SHORT = 5123
GL_UNSIGNED_INT = 5125


@dataclass
class MeshPart:
    vertices: list = field(default_factory=list)
    indices: list = field(default_factory=list)
    colors: bytearray = field(default_factory=bytearray)

    def add(self, vertices, faces, color):
        offset = len(self.vertices)
        self.vertices.extend(vertices)
        self.indices.extend(offset + i for face in faces for i in face)
        if color is not None:
            self.colors.extend(color * len(vertices))


@dataclass
class Buffer:
    data: bytearray = field(default_factory=bytearray)
    views: list = field(default_factory=list)
    accessors: list = field(default_factory=list)

    def add(self, data, target, component, count, shape, **metadata):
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


def primitive(part, buffer, base, material):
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
    if part.colors:
        attributes["COLOR_0"] = buffer.add(
            part.colors, VERTEX_BUFFER, GL_UNSIGNED_BYTE, len(positions), "VEC4", normalized=True
        )
    return {"attributes": attributes, "indices": indices, "material": material}


def glb(buildings, base, photo):
    walls, roofs = MeshPart(), MeshPart()
    fallbacks = 0
    for building in buildings:
        (wall_faces, roof_faces), fallback = mesh_surfaces(building)
        fallbacks += fallback
        for (vertices, faces), _ in wall_faces:
            walls.add(vertices, faces, None)
        for (vertices, faces), polygon in roof_faces:
            roofs.add(vertices, faces, photo.roof_color(polygon))
    buffer = Buffer()
    if not walls.indices or not roofs.indices:
        raise ValueError("No complete building geometry inside the slice")
    primitives = [primitive(walls, buffer, base, 0), primitive(roofs, buffer, base, 1)]
    document = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": primitives}],
        "materials": [
            {"name": name, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 1}}
            for name in ("Walls", "Roofs")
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
    )
