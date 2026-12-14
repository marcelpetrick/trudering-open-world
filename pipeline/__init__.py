# SPDX-License-Identifier: GPL-3.0-or-later
"""Build the Turnerschule world from local geodata."""

E = 700606
N = 5332274
CRS = "EPSG:25832"
RADIUS = 1000
EXTENT = 1100
STEP = 2
GRID_SIZE = 2 * EXTENT // STEP + 1
BOUNDS = (E - EXTENT, N - EXTENT, E + EXTENT, N + EXTENT)
