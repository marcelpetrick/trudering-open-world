# Assets: where everything comes from

This file lists every data set, texture, sound, model, font and library that the game ships, with its source, author and licence. The game shows the same credits under **Sources**.

How to keep it complete:

1. Before you add a file from somewhere else, check that its licence fits GPL-3.0-or-later ([tech.md](tech.md)) and get the owner's yes for the download.
2. Add a row here with the source link, the author, the licence and what was changed.
3. Add the same credit to the Sources list in the code.
4. Add the file to its source in [tools/sbom_sources.toml](../tools/sbom_sources.toml), with a date. The software bill of materials (SBOM) of the release needs it.
5. Run `npx vitest run tests/unit/ui/assets.test.ts`. It passes when every shipped file and every credit in the code is named here.
6. Run `.venv/bin/python -m pytest tests/tools/test_sbom.py`. It passes when every shipped file has a source there and the tables here name the same sources.

## Licences used

| Licence | What it asks for | Used for |
|---|---|---|
| [GPL-3.0-or-later](../LICENSE) | share changes under the same licence | the project's own code, texts and models |
| [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | name the source, link the licence, say what was changed | Bavarian survey data, the siren recording |
| [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | name OpenStreetMap; share a derived database under the same licence | OpenStreetMap data |
| [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | nothing; we name the authors anyway | textures, the engine, gear lever and handbrake recordings |
| MIT | keep the copyright notice | libraries |

## Map data

| Data | Source | Licence | Credit | What we made of it |
|---|---|---|---|---|
| Buildings (LoD2, 6 tiles) | [LDBV open data, LoD2](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=lod2) | CC BY 4.0 | Bayerische Vermessungsverwaltung (LDBV), changed | walls and roofs as 3D meshes, footprints for collisions |
| Terrain (DGM1, 18 tiles) | [LDBV open data](https://www.geodaten.bayern.de) | CC BY 4.0 | Bayerische Vermessungsverwaltung (LDBV), changed | heights on a 2 m grid |
| Aerial photos (DOP40, 18 tiles, flown 2024-08-24) | [LDBV open data, DOP40](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=dop40) | CC BY 4.0 | Bayerische Vermessungsverwaltung (LDBV), changed | colours of the ground and the roofs |
| Single trees (Einzelbäume, state 2025-02-13) | [LDBV tree file](https://geodaten.bayern.de/odd/m/8/baeume3d/data/124028_baeume.gpkg) | CC BY 4.0 | Bayerische Vermessungsverwaltung (LDBV), changed | place, height and crown of 31,102 trees |
| Land use (ALKIS Tatsächliche Nutzung) | [LDBV open data, land use](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=tatsaechlichenutzung) | CC BY 4.0 | Bayerische Vermessungsverwaltung (LDBV), changed | outlines of the streets |
| OpenStreetMap (state 2026-12-14) | [OpenStreetMap](https://www.openstreetmap.org/copyright), read through the [Overpass API](https://overpass-api.de/) | ODbL 1.0 | © OpenStreetMap contributors | streets, lanes, sidewalks, signs, street furniture, tree species, building tags |

The link to the survey office for all its data: [www.geodaten.bayern.de](https://www.geodaten.bayern.de). [pipeline/](../pipeline/) turns the raw data into the files below; [research.md](research.md) describes each data set.

### Shipped map files

All of them are in [web/public/world/turnerschule/](../web/public/world/turnerschule/).

| File | Made from |
|---|---|
| `manifest.json` | list of the files with their sizes and SHA-256, area, dates and credits |
| `terrain.bin.gz` | DGM1 |
| `buildings.glb.gz` | LoD2, DGM1, DOP40 (roof colours) |
| `building-appearance-osm.json.gz` | OpenStreetMap building tags, matched to the LoD2 buildings |
| `collision.bin.gz` | LoD2 |
| `ground.webp` and `ground/*.webp` | DOP40 |
| `landclass.png` | OpenStreetMap |
| `trees.bin` | tree data; trees on a street are moved with OpenStreetMap and ALKIS |
| `tree-landclass.bin` | tree data, OpenStreetMap, ALKIS |
| `roads.bin.gz` | OpenStreetMap, ALKIS |
| `sports.bin` | OpenStreetMap (pitches, track, sand), DOP40 (which surfaces and lines a pitch has) |
| `yard-turner.bin` | OpenStreetMap (courts, lanes, sand), DOP40 (goals, nets, and sand without an outline in the map) |
| `yard-markgraf.bin` | OpenStreetMap (courts, lanes, sand), DOP40 (goals, nets, and sand without an outline in the map) |
| `yard-feldberg.bin` | OpenStreetMap (courts, lanes, sand), DOP40 (goals, nets, and sand without an outline in the map) |
| `roadgraph.json` | OpenStreetMap, ALKIS, LoD2 (to keep clear of houses) |
| `signs.json` | OpenStreetMap, ALKIS, LoD2 (to keep clear of houses) |
| `streetlife.json` | OpenStreetMap, ALKIS, LoD2 (to keep clear of houses) |
| `wildlife.bin.gz` | OpenStreetMap, ALKIS, LoD2: where an animal of the wood can stand, from the land classes, houses, lanes and street life |
| `shops.json` | OpenStreetMap (names and places of the shops, ODbL), LoD2 (walls for the signs) |

## Textures

All of them are CC0 1.0. We scaled them and saved them as WebP. Licence pages: [Poly Haven](https://polyhaven.com/license), [ambientCG](https://docs.ambientcg.com/license/).

| File in [web/public/textures/](../web/public/textures/) | Source | Author |
|---|---|---|
| `houses/plaster-smooth.webp`, `houses/plaster-smooth-normal.webp` | [Beige Wall 001](https://polyhaven.com/a/beige_wall_001) | Dimitrios Savva, Rico Cilliers, Poly Haven |
| `houses/plaster-rough.webp`, `houses/plaster-rough-normal.webp` | [Beige Wall 002](https://polyhaven.com/a/beige_wall_002) | Dimitrios Savva, Rico Cilliers, Poly Haven |
| `houses/brick.webp`, `houses/brick-normal.webp` | [Red Bricks 04](https://polyhaven.com/a/red_bricks_04) | Rob Tuytel, Poly Haven |
| `houses/clinker.webp`, `houses/clinker-normal.webp` | [Factory Brick](https://polyhaven.com/a/factory_brick) | Rob Tuytel, Poly Haven |
| `houses/wood.webp`, `houses/wood-normal.webp` | [Brown Planks 05](https://polyhaven.com/a/brown_planks_05) | Rob Tuytel, Poly Haven |
| `houses/plinth.webp`, `houses/plinth-normal.webp` | [Plaster Grey 04](https://polyhaven.com/a/plaster_grey_04) | Rob Tuytel, Poly Haven |
| `houses/roof-tiles.webp`, `houses/roof-tiles-normal.webp` | [Grey Roof 01](https://polyhaven.com/a/grey_roof_01) | Rob Tuytel, Poly Haven |
| `asphalt.webp` | [Asphalt 02](https://polyhaven.com/a/asphalt_02) | Rob Tuytel, Poly Haven |
| `grass.webp` | [Leafy Grass](https://polyhaven.com/a/leafy_grass) | Charlotte Baglioni, Poly Haven |
| `forest-floor.webp` | [Forest Floor](https://polyhaven.com/a/forest_floor) | eye-candy.xyz, Poly Haven |
| `roads/asphalt.webp` | [Clean Asphalt](https://polyhaven.com/a/clean_asphalt) | Dimitrios Savva, Poly Haven |
| `roads/paving.webp` | [Concrete Pavement](https://polyhaven.com/a/concrete_pavement) | Charlotte Baglioni, Poly Haven |
| `roads/concrete.webp` | [Concrete Floor 02](https://polyhaven.com/a/concrete_floor_02) | Rob Tuytel, Poly Haven |
| `trees/broadleaf.webp`, `trees/conifer.webp` | leaf scans [LeafSet014](https://ambientcg.com/a/LeafSet014), [LeafSet019](https://ambientcg.com/a/LeafSet019), [LeafSet024](https://ambientcg.com/a/LeafSet024); the bark is drawn by [our script](../tools/build_tree_atlases.py) | Lennart Demes, ambientCG |

Windows, doors, shutters, sign faces, clouds and sky have no image files. The game draws them in code.

### How the house images were made

The images in `houses/` hold brightness, not colour: the wall and roof colours come from the map data. Two files belong to each finish: `<name>.webp` (brightness and a weak tint, mean 0.35 in linear light) and `<name>-normal.webp` (relief). Walls have 512 × 512 pixels, roof tiles 1024 × 1024. Together the 14 files have 928 kB.

To make them again, put the 1K JPG files of Poly Haven (colour and `nor_gl`) in one folder and run `tools/house_textures.sh <that folder> web/public/textures/houses`. It needs ImageMagick 7. It is done when `git status` shows no changed image. The script does this:

1. Colour: change to linear light (`-colorspace RGB`), scale, and divide by a blurred copy of the image. That removes large patches, for example the brown ones in Factory Brick. Multiply by 0.35 and change back to sRGB.
2. Lower the saturation: Red Bricks 04 to 28 %, Factory Brick to 60 %, Brown Planks 05 to 80 %, Plaster Grey 04 to 50 %. Use grey for both Beige Walls and Grey Roof 01. Raise the contrast of the Beige Walls (power 4 and 3).
3. Beige Wall 002 is a strip of 4:1 that does not repeat upwards. Blend its upper and lower edge into a copy shifted by half its height, then stack it four times. Give every row and every column of both Beige Walls the same mean, in the colour and in the relief. Without that, faint bands show on white walls.
4. Relief: scale, and move the mean of red and green to 50 %, so a flat wall points straight out.
5. Save as WebP: colour with quality 80 to 85, relief with quality 80 to 90 and `-define webp:use-sharp-yuv=1`.

## Sounds

| Sound | Source | Licence |
|---|---|---|
| tyres, brakes, wind, propeller, tank tracks, footsteps, crashes, pogo stick, picnic, horn, voices, and a second engine, gear shift, handbrake, siren and caw for while a recording is not loaded | made in the browser with the Web Audio API ([src/audio/](../src/audio/)); no recordings | GPL-3.0-or-later (own work) |

The engine, the gear lever, the handbrake, the siren and the crows are recordings, and one line of a driver is synthetic speech. They are in [web/public/sounds/](../web/public/sounds/), about 600 kB together. The crows load when the player comes near them, the others after the game has started.

| File | Source | Author | Licence | What was changed |
|---|---|---|---|---|
| `sounds/engine-930.wav`, `sounds/engine-1800.wav`, `sounds/engine-2700.wav`, `sounds/engine-4050.wav`, `sounds/engine-5250.wav` | [Car Engine Contact Recording - Mini Cooper S 2019 Gunning it](https://freesound.org/people/TheLittleCrow/sounds/669622/) | TheLittleCrow | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | cut to five loops at fixed engine speeds, mono, resampled, level evened: whole engine cycles, cross-faded at the seam, 16,000 Hz, 16-bit, by [our script](../tools/cut_car_sounds.py) |
| `sounds/gear-shift-1.wav`, `sounds/gear-shift-2.wav`, `sounds/gear-shift-3.wav`, `sounds/gear-shift-4.wav`, `sounds/handbrake.wav` | [Some sounds](https://opengameart.org/content/some-sounds-0) (`gear01`, `gear07`, `gear10`, `gear11`, `handbrake`) | Ziph | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | cut short, mono, resampled: 0.32 s for a shift and 0.48 s for the handbrake, 22,050 Hz, 16-bit, by [our script](../tools/cut_car_sounds.py) |
| `sounds/police-siren.wav` | [WWS Policecarsiren](https://commons.wikimedia.org/wiki/File:WWS_Policecarsiren.ogg), the siren of a police car of the city of Essen | Work With Sounds / Konrad Gutkowski | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | cut to a loop, mono, resampled: one two-tone period of 1.46 s, cross-faded at the seam, 22,050 Hz, 16-bit, by [our script](../tools/cut_siren_loop.py) |
| `sounds/crow-calls.wav` (calls 1 to 5) | [Raven 2](https://freesound.org/s/67356/) | Bidone | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | cut to single calls, less noise, mono, resampled: 16,000 Hz, 16-bit, by [our script](../tools/cut_crow_calls.py) |
| `sounds/crow-calls.wav` (calls 6 and 7) | [Raven Squawks](https://freesound.org/s/476693/), ravens (*Corvus corax*) in Alaska | mycompasstv | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | the same; the traffic below 900 Hz is cut away |
| `sounds/crow-flock.wav` | [flock of crows](https://freesound.org/s/565911/), carrion crows (*Corvus corone*) in Lübeck | Fenodyrie | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | cut to a loop of 3.6 s, less noise, mono, resampled: 11,025 Hz, 16-bit, by the same script |
| `sounds/driver-smoke.wav` | [Synthetic speech made for this game](https://github.com/marcelpetrick/trudering-open-world/blob/main/tools/make_voice_line.py): the driver who smokes says "erstmal eene rochn" | made for this game, no recording of a person | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | made with eSpeak NG, Rubber Band and FFmpeg: 2.07 s, mono, 16,000 Hz, 16-bit, by [our script](../tools/make_voice_line.py) |

Each credit is also in a file beside the sounds (`sounds/engine.LICENSE.txt`, `sounds/levers.LICENSE.txt`, `sounds/police-siren.LICENSE.txt`, `sounds/crow-calls.LICENSE.txt`, `sounds/crow-flock.LICENSE.txt` and `sounds/driver-smoke.LICENSE.txt`), in the game under **Sources** and in the [README](../README.md#controls).

To cut the engine and lever sounds again:

1. Download the two recordings from the pages above. Put each in its own new, empty folder outside the repository.
2. Decode the engine: `ffmpeg -i 669622_5672786-hq.mp3 -ac 1 -ar 32000 -c:a pcm_s16le engine.wav`.
3. Unpack the lever sounds: `unzip all-in-one_0.zip -d ziph`.
4. Run `python3 tools/cut_car_sounds.py engine.wav ziph` in the repository root.

It is done when the script prints one line for each of the ten files and their total size, and `python3 -m pytest tests/tools/test_cut_car_sounds.py` passes.

To make the line of the driver again:

1. Install `espeak-ng`, `rubberband` and `ffmpeg`. The pipeline does not need them.
2. Run `python3 -m tools.make_voice_line` in the repository root. `--voice m7` tries another voice, and `--output <file>` writes it elsewhere.

It is done when the script prints the length and the size of the file, and `python3 -m pytest tests/tools/test_make_voice_line.py` passes.

To put a better recording of the line in its place, change only the file. The game plays whatever is in it, from its start to its end:

1. Bring it into the right form: `ffmpeg -i <recording> -ac 1 -ar 16000 -c:a pcm_s16le web/public/sounds/driver-smoke.wav`. It needs 1.6 to 2.24 s, at most 90 kB, a peak between 0.5 and 0.95, a mean level (RMS) between 0.08 and 0.2, and silence at both ends. A voice from our own script needs no more than this.
2. For a real speaker or another source, change the credit too. Write the speaker, the source and the licence into `sounds/driver-smoke.LICENSE.txt`, `smokeCredit` in [credits.ts](../src/audio/credits.ts), the table above, the [README](../README.md) and [sbom_sources.toml](../tools/sbom_sources.toml). Correct the texts in the [test of the credits](../tests/unit/audio/credits.test.ts) and [of the sources](../tests/unit/ui/sources.test.ts).
3. Ask a real speaker for a written yes to the licence, and keep it.

It is done when `npx vitest run tests/unit/audio tests/unit/ui/sources.test.ts` and `python3 -m pytest tests/tools/test_make_voice_line.py tests/tools/test_sbom.py` pass.

## Prepared: the stars of the night

The night of [REQ-075](requirements.md#requirements) needs a star catalogue. The script and the [reader](../src/night/stars.ts) are ready. The game does not ship the file yet: the [SBOM check](../tools/sbom.py) refuses a file whose source has no credit in the game.

| File | Source | Author | Licence | What is changed |
|---|---|---|---|---|
| `stars/stars.bin` | [d3-celestial](https://github.com/ofrohn/d3-celestial), `data/stars.6.json`, based on the XHIP catalogue | Olaf Frohn | [BSD-3-Clause](https://github.com/ofrohn/d3-celestial/blob/master/LICENSE): keep the copyright notice and the licence text | cut to the stars up to magnitude 5.5, rounded, colours worked out from B-V, packed, by [our script](../tools/cut_stars.py) |

To ship it, do all of this in one change:

1. Put `stars.6.json` into an empty folder outside the repository, with its licence beside it as `LICENSE.d3-celestial.txt`.
2. Run `python3 tools/cut_stars.py <that folder>/stars.6.json` in the repository root. It prints `2851 stars, 25667 bytes` and writes `stars/stars.bin` and `stars/stars.LICENSE.txt` into [web/public/](../web/public/).
3. Add `starCredit` from [src/night/credits.ts](../src/night/credits.ts) to the list in [src/ui/sources.ts](../src/ui/sources.ts), and the same entry to [its test](../tests/unit/ui/sources.test.ts), which counts the credits.
4. Add `"BSD-3-Clause": "BSD-3-Clause"` to `LICENCES` in [tools/sbom.py](../tools/sbom.py), and a `[source."Stars"]` with both files to [tools/sbom_sources.toml](../tools/sbom_sources.toml).
5. Move the row above to a table of the shipped files, add BSD-3-Clause to the [licences used](#licences-used), and remove this section.

It is done when `npx vitest run tests/unit/ui tests/unit/night` and `.venv/bin/python -m pytest tests/tools/test_sbom.py` pass.

## Models and characters

The red car, the buggy, the tank, the airplane, the school bus, the bicycle, the decals, the parachute, the traffic cars, the police cars and officers, the player, the pedestrians, the three cats, the dogs, the crows, the fawns, the wolf, the balloons, the trees, the rooms and their furniture, the pogo stick, the picnic, the wooden ramps, the street lamps, the traffic lights and the street furniture are our own work. The code in [src/](../src/) builds them from simple shapes; there are no model files. Licence: GPL-3.0-or-later.

## Fonts and icons

The game ships no font. It uses the font of your system (`system-ui`). The symbols on the buttons are Unicode characters.

## Libraries

| Library | Used for | Licence |
|---|---|---|
| [three](https://github.com/mrdoob/three.js/blob/r188/LICENSE) (three.js) | 3D graphics, with its add-ons for unpacking, shapes and scratches | MIT |
| [meshoptimizer](https://github.com/zeux/meshoptimizer/blob/master/LICENSE.md) | packs the building file; the unpacking part comes with three.js | MIT |
| [earcut](https://github.com/mapbox/earcut/blob/v3.0.2/LICENSE) 3.0.2 | cuts flat shapes into triangles; copied into three.js | ISC |
| [quickhull3d](https://github.com/mauriciopoppe/quickhull3d/blob/master/LICENSE) | finds the hull around points; rewritten for three.js | MIT |
| [gl-matrix](https://github.com/toji/gl-matrix/blob/master/LICENSE.md) | inverts a 4 x 4 matrix; rewritten for three.js | MIT |
| [GeometricTools](https://github.com/pmjoniak/GeometricTools) | finds the distance of a ray and a line; rewritten for three.js | BSL-1.0 |
| [CubicPoly](https://stackoverflow.com/a/23980479) by cfh | a smooth curve through points; rewritten for three.js | CC BY-SA 3.0 |
| [generateUUID](https://stackoverflow.com/a/21963136) by Jeff Ward | random names of objects; changed for three.js | CC BY-SA 4.0 |
| [three.js-sky](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/objects/Sky.js) 0.187.0 | the sky, copied into [skyDome.ts](../src/look/vendor/skyDome.ts) | MIT |
| [atmospheric-scattering](https://github.com/SimonWallner/kocmoc-demo) by Simon Wallner | the colour of the sky; rewritten for three.js | MIT |
| [Vite](https://github.com/vitejs/vite/blob/main/LICENSE) | builds the game; its small helpers that load the parts of the game are in the bundle | MIT |

The build writes two files beside the game: `THIRD-PARTY-NOTICES.txt` with the copyright lines and the licence texts of these libraries, as the MIT, the ISC, the Boost (BSL-1.0) and the Creative Commons licence ask, and `LICENSE.txt` with the licence of the game. The **Sources** dialog links both.

The exact versions are in [package-lock.json](../package-lock.json) and in the game under **About**. Each [release](https://github.com/marcelpetrick/trudering-open-world/releases) has a software bill of materials (SBOM) in SPDX and in CycloneDX format. It lists everything on this page that ships, with version or date, licence and credit ([how](tech.md#b52-the-software-bill-of-materials-req-060)). The other build and test tools are not part of the game; [package.json](../package.json), [requirements-pipeline.txt](../requirements-pipeline.txt) and [requirements-dev.txt](../requirements-dev.txt) list them.

## Pictures and videos in this repository

The pictures in [docs/img/](img/) and the clips in [docs/media/](media/README.md) show the game or its map data. They were made for this project and contain the map data above, so keep its credits when you reuse them: Bayerische Vermessungsverwaltung (LDBV), CC BY 4.0, changed; © OpenStreetMap contributors, ODbL.
