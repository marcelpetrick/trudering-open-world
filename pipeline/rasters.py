# SPDX-License-Identifier: GPL-3.0-or-later
import io
import math
from collections.abc import Iterator, Sequence
from contextlib import ExitStack
from dataclasses import dataclass
from pathlib import Path
from typing import cast

import numpy as np
import rasterio
from numpy.typing import NDArray
from PIL import Image, ImageEnhance
from rasterio.enums import Resampling
from rasterio.merge import merge
from rasterio.transform import from_bounds
from rasterio.warp import reproject
from shapely import contains_xy, intersects_xy
from shapely.geometry.base import BaseGeometry

from . import (
    CRS,
    EXTENT,
    GROUND_TILE_SIZE,
    STEP,
    E,
    N,
    area_bounds,
    area_shape,
    ground_used,
    home_bounds,
    legacy_area,
    projected_bounds,
    tile_origin,
)
from .deltas import pack_deltas, unpack_deltas

# The first bytes of terrain.bin. A file without them stores plain heights, not differences.
TERRAIN_MAGIC = b"TER2"
GROUND_SIZE = 4096
GROUND_TILE_PX = 1280
ROOF_INSET = 0.5
Bounds = tuple[float, float, float, float]


def mosaic(
    folder: Path, bands: int, dtype: str, nodata: int
) -> tuple[NDArray[np.number], rasterio.Affine]:
    paths = sorted(folder.glob("*.tif"))
    if not paths:
        raise ValueError(f"No GeoTIFF tiles in {folder}")
    with ExitStack() as stack:
        tiles = [stack.enter_context(rasterio.open(path)) for path in paths]
        if any(tile.crs != CRS or tile.count != bands for tile in tiles):
            raise ValueError(f"Expected {bands} band(s) in {CRS} in {folder}")
        # Keep native pixels and a border for the filters at the slice edges.
        x_res, y_res = tiles[0].res
        west, south, east, north = projected_bounds()
        col0, row0 = (~tiles[0].transform) @ (west, north)
        col1, row1 = (~tiles[0].transform) @ (east, south)
        left, top = tiles[0].transform @ (math.floor(col0) - 2, math.floor(row0) - 2)
        right, bottom = tiles[0].transform @ (math.ceil(col1) + 2, math.ceil(row1) + 2)
        return merge(
            tiles,
            bounds=(left, bottom, right, top),
            res=(x_res, y_res),
            dtype=dtype,
            nodata=nodata,
        )


def resample(
    source: NDArray[np.number],
    transform: rasterio.Affine,
    bounds: Bounds,
    size: tuple[int, int],
    nodata: int,
    method: Resampling,
) -> NDArray[np.number]:
    width, height = size
    destination = np.empty((len(source), height, width), dtype=source.dtype)
    target = from_bounds(*bounds, width, height)
    reproject(
        source,
        destination,
        src_transform=transform,
        src_crs=CRS,
        src_nodata=nodata,
        dst_transform=target,
        dst_crs=CRS,
        dst_nodata=nodata,
        resampling=method,
    )
    missing = np.any(destination == nodata, axis=0)
    if missing.any() and not legacy_area():
        rows, cols = np.nonzero(missing)
        east = target.c + target.a * (cols + 0.5)
        north = target.f + target.e * (rows + 0.5)
        missing = intersects_xy(area_shape(), east - E, N - north)
    if missing.any() or not np.isfinite(destination).all():
        raise ValueError("GeoTIFF tiles do not cover the world grid")
    return destination


@dataclass
class Terrain:
    base: int
    grid: np.ndarray
    x_min: int = -EXTENT
    z_min: int = -EXTENT

    def height(self, x: float, z: float) -> float:
        rows, cols = self.grid.shape
        col = min(max((x - self.x_min) / STEP, 0), cols - 1)
        row = min(max((z - self.z_min) / STEP, 0), rows - 1)
        i = min(int(col), cols - 2)
        j = min(int(row), rows - 2)
        u, v = col - i, row - j
        nw, ne = self.grid[j, i : i + 2].astype(float)
        sw, se = self.grid[j + 1, i : i + 2].astype(float)
        # Indexing the grid gives untyped numpy scalars; the heights are float64.
        # PlaneGeometry splits the cell along the north-east to south-west diagonal.
        if u + v <= 1:
            return cast(float, (nw + (ne - nw) * u + (sw - nw) * v) / 100)
        return cast(float, (se + (sw - se) * (1 - u) + (ne - se) * (1 - v)) / 100)

    def packed(self) -> bytes:
        """terrain.bin: each height less the one to the north, row by row as differences."""
        heights = self.grid.astype("<u2")
        steps = np.diff(heights, axis=0, prepend=heights[:1] * 0)
        return TERRAIN_MAGIC + pack_deltas(steps.ravel())


def unpack_terrain(data: bytes, width: int, height: int) -> NDArray[np.int16]:
    """The heights of terrain.bin, row by row from the north."""
    if not data.startswith(TERRAIN_MAGIC):
        raise ValueError(f"Not a terrain file of format {TERRAIN_MAGIC.decode()}")
    steps = unpack_deltas(data, len(TERRAIN_MAGIC), width * height).reshape(height, width)
    return np.cumsum(steps, axis=0, dtype="<u2").astype("<i2")


def terrain(folder: Path) -> Terrain:
    nodata = -9999
    source, transform = mosaic(folder, 1, "float32", nodata)
    # The vertices include both endpoints. Move the raster edges half a cell out.
    half_step = STEP / 2
    x_min, z_min, x_max, z_max = area_bounds()
    west, south, east, north = projected_bounds()
    bounds = (west - half_step, south - half_step, east + half_step, north + half_step)
    size = ((x_max - x_min) // STEP + 1, (z_max - z_min) // STEP + 1)
    (heights,) = resample(source, transform, bounds, size, nodata, Resampling.bilinear)
    valid = heights != nodata
    # The first circles set the zero height, so nothing there moves when lower ground joins.
    west, north, east, south = home_bounds()
    home = np.s_[
        (north - z_min) // STEP : (south - z_min) // STEP + 1,
        (west - x_min) // STEP : (east - x_min) // STEP + 1,
    ]
    base = math.floor(float(heights[home][valid[home]].min()))
    heights[~valid] = base
    values = np.rint((heights.astype("float64") - base) * 100)
    if np.abs(values).max() > np.iinfo("int16").max:
        raise ValueError("Terrain elevation range exceeds Int16 centimetres")
    return Terrain(base, values.astype("<i2"), x_min, z_min)


@dataclass
class Orthophoto:
    pixels: np.ndarray
    transform: rasterio.Affine

    def webp(self) -> bytes:
        west, south, east, north = bounds = projected_bounds()
        width, height = east - west, north - south
        scale = GROUND_SIZE / max(width, height)
        pixels = self._ground_pixels(bounds, (round(width * scale), round(height * scale)))
        return _graded_webp(pixels, 80)

    def tiles(self) -> Iterator[tuple[str, bytes]]:
        """Yield tile paths and WebP bytes in row order from the north-west corner."""
        _, south, east, _ = projected_bounds()
        x_min, z_min = tile_origin()
        west, north = E + x_min, N - z_min
        size, px = GROUND_TILE_SIZE, GROUND_TILE_PX
        resolution = size / px
        for j in range(math.ceil((north - south) / size)):
            top = north - j * size
            bottom = max(top - size, south)
            height = round((top - bottom) / resolution)
            for i in range(math.ceil((east - west) / size)):
                if not ground_used(x_min + i * size, z_min + j * size, size):
                    continue
                left = west + i * size
                right = min(left + size, east)
                width = round((right - left) / resolution)
                pixels = self._ground_pixels((left, bottom, right, top), (width, height))
                if width != px or height != px:
                    # Preserve the tile scale at the edge without requiring source data beyond it.
                    pixels = np.pad(
                        pixels, ((0, 0), (0, px - height), (0, px - width)), mode="edge"
                    )
                yield f"ground/{i}_{j}.webp", _graded_webp(pixels, 78)

    def _ground_pixels(self, bounds: Bounds, size: tuple[int, int]) -> NDArray[np.number]:
        pixels = resample(self.pixels, self.transform, bounds, size, -1, Resampling.average)
        # Rectangular corners beyond the source tiles have a neutral ground colour.
        pixels[pixels == -1] = 110
        return pixels

    def roof_color(self, polygon: BaseGeometry) -> bytes | None:
        """Return the median interior colour, or None when no valid pixel centre fits."""
        interior = polygon.buffer(-ROOF_INSET)
        if interior.is_empty:
            return None
        left, bottom, right, top = interior.bounds
        inverse = ~self.transform
        x0, y0 = inverse @ (left, top)
        x1, y1 = inverse @ (right, bottom)
        col, row = max(0, math.floor(x0)), max(0, math.floor(y0))
        end_col = min(self.pixels.shape[2], math.ceil(x1))
        end_row = min(self.pixels.shape[1], math.ceil(y1))
        if col < end_col and row < end_row:
            tile = self.pixels[:, row:end_row, col:end_col]
            # The raster mosaic is north-up. Test the actual centres, including at the inset edge.
            cols = np.arange(col, end_col) + 0.5
            rows = np.arange(row, end_row) + 0.5
            x = self.transform.c + self.transform.a * cols
            y = self.transform.f + self.transform.e * rows
            mask = contains_xy(interior, x[None, :], y[:, None])
            valid = np.all(tile >= 0, axis=0)
            choices = tile[:, mask & valid]
            if choices.size:
                return linear_rgba(np.median(choices, axis=1))
        return None


def _graded_webp(pixels: NDArray[np.number], quality: int) -> bytes:
    image = Image.fromarray(pixels.transpose(1, 2, 0).astype("uint8"))
    # Lift the darkest tones and taper the adjustment to zero in the highlights.
    curve = [round(c + 10 * (1 - c / 255) ** 3) for c in range(256)]
    graded = ImageEnhance.Color(image.point(curve * 3)).enhance(0.85)
    output = io.BytesIO()
    graded.save(output, "WEBP", quality=quality)
    return output.getvalue()


def linear_rgba(rgb: Sequence[int] | NDArray[np.floating]) -> bytes:
    srgb = np.asarray(rgb) / 255
    linear = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
    return bytes([*np.rint(linear * 255).astype("uint8"), 255])
