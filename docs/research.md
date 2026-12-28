# Research: open data for a Trudering / Waldtrudering open world

Units: MB = 10⁶ bytes, GB = 10⁹ bytes (sizes from HTTP `Content-Length` or `du -b`).

Status: phase 1 (investigation), done. Compiled and spot-checked on **2026-12-14**; the numbers are from the day named beside them. [tech.md](tech.md) says what the game uses today.

Each source was checked online. Every URL marked ✅ answered **HTTP 200 or 206** to a ranged request on that date. "Verified" means it was checked against the downloaded data itself (OSM extract or GTFS feed).

The technical side (engine, pipeline, hosting) is in [tech.md](tech.md).

---

## 1. The area

| Item | Value | Source |
|---|---|---|
| Administrative unit | Stadtbezirk 15 **Trudering-Riem** (OSM relation 52747, Wikidata Q538037) | Overpass, verified |
| District bounding box (WGS84) | 11.6437–11.7229 E, 48.0935–48.1592 N | Overpass `out bb`, verified |
| Quarters (OSM `place=*`) | Kirchtrudering, Straßtrudering, Neutrudering, Am Moosfeld, Messestadt Riem, Waldtrudering (quarters); Gartenstadt Trudering, Grenzkolonie Trudering (neighbourhoods) | OSM, verified |
| **Proposed game area** | about **11.643–11.720 E, 48.085–48.130 N**, about 5.7 × 5.0 km. This is Trudering and Waldtrudering plus the whole Truderinger Wald, which reaches south into Bezirk 16 (Waldperlach). Riemer Park / Riemer See are an optional northern extension. | derived |
| Same area in UTM 32N (EPSG:25832) | E ≈ 696.6–702.6 km, N ≈ 5329.1–5334.3 km. That needs **16 LoD2 tiles** (E 696–702 × N 5328–5334, 2 km tiles). | derived with pyproj, re-checked in review |
| Coordinate systems | All Bavarian state data uses ETRS89 / UTM 32N (EPSG:25832), heights in DHHN2016. Suggested local game origin: E 698000 / N 5332000. | LDBV |
| Terrain character | Flat Munich gravel plain, about 525–545 m a.s.l. Relief is mostly railway cuttings, gravel pits and embankments. | DGM1 |

Key quarter and station positions from OSM (lat, lon):

| Place | Lat | Lon |
|---|---|---|
| Trudering (suburb node) | 48.1232 | 11.6641 |
| Kirchtrudering | 48.1289 | 11.6687 |
| Straßtrudering | 48.1236 | 11.6692 |
| Neutrudering | 48.1177 | 11.6748 |
| Gartenstadt Trudering | 48.1131 | 11.6577 |
| Waldtrudering | 48.1110 | 11.6992 |
| S+U Trudering | 48.1260 | 11.6626 |
| S Gronsdorf | 48.1184 | 11.6988 |

---

## 2. Source overview (what to use for what)

| Game layer | Primary source | Fallback / supplement | Licence |
|---|---|---|---|
| Building geometry with real roofs | **LDBV LoD2 CityGML** ([§4.1](#41-lod2-3d-building-models-citygml-10-)) | OSM buildings, which tag `roof:shape` on 45% of them ([§3.3](#33-buildings-20183-ways--34-relations)) | CC BY 4.0 |
| Terrain | **LDBV DGM1** 1 m ([§4.2](#42-dgm1-digital-terrain-model-1-m-)) | Copernicus GLO-30 for the far horizon | CC BY 4.0 |
| Ground texture / minimap | **LDBV DOP20 / DOP40** orthophotos ([§4.5](#45-orthophotos-dop20--dop40-)) | Bavarian web map vector tiles | CC BY 4.0 |
| Individual trees (position, height) | **LDBV Einzelbäume** ([§4.7](#47-einzelbäume-individual-tree-positions-)) | nDSM = DOM20 − DGM1, LiDAR LAZ, OSM `natural=tree` | CC BY 4.0 |
| Forest outline and species mix | OSM `landuse=forest` + `leaf_type` | Copernicus Dominant Leaf Type, LWF data, local descriptions | ODbL / open |
| Roads, paths, names, POIs | **OpenStreetMap** ([§3](#3-openstreetmap)) | ATKIS Basis-DLM, Overture Places | ODbL |
| Land use / ground materials | OSM landuse | **ALKIS Tatsächliche Nutzung** (parcel-exact) | ODbL / CC BY 4.0 |
| Public transport | **MVV GTFS** (S-Bahn + all), MVG GTFS | gtfs.de | CC BY |
| Facade / landmark reference | Wikimedia Commons, Panoramax, Mapillary | Wikipedia / Wikidata | per file, mostly CC BY-SA |
| Ambient audio / traffic density | LfU noise maps | OSM road class | CC BY 4.0 |
| "Time travel" (optional) | LDBV historical orthophotos 2003–2025, city aerials 1956–2023 | historical TK25 maps | CC BY 4.0 / to confirm |

---

## 3. OpenStreetMap

### 3.1 Access

- **Overpass API** (live queries): https://overpass-api.de/api/interpreter.
  - On 2026-12-14 the main instance returned 502 and `overpass.private.coffee` returned an empty answer.
  - <https://maps.mail.ru/osm/tools/overpass/api/interpreter> delivered the extract. The script `tools/fetch_osm.py` tries mirrors in order.
  - Send a User-Agent and an `Accept` header; one mirror answers HTTP 406 without it.
- **Geofabrik Oberbayern extract** (offline, reproducible): https://download.geofabrik.de/europe/germany/bayern/oberbayern.html.
  - `oberbayern-latest.osm.pbf` is about 249 MB, updated daily. Shapefile and GeoPackage variants are also offered.
  - Clip with `osmium extract -b 11.63,48.08,11.73,48.14`.
  - This is the recommended input for CI builds, because it does not depend on Overpass availability.
- **Overture Maps** (https://docs.overturemaps.org): release 2026-11-18.0.
  - `pip install overturemaps`, then `overturemaps download --bbox=11.643,48.085,11.72,48.13 -f geojson --type=building|place`.
  - Buildings and transportation are ODbL and mostly OSM-derived in Bavaria. **Places** (POIs, mostly CDLA-Permissive-2.0) can fill gaps in shop and venue names.
- **Licence:** ODbL 1.0. Attribution: "© OpenStreetMap contributors" with a link to https://www.openstreetmap.org/copyright. Any derived database we ship, such as our processed tiles, must also be ODbL.

### 3.2 Our extract (verified)

`tools/fetch_osm.py` downloaded bbox **48.098–48.140 N, 11.630–11.715 E** on 2026-12-14. That is slightly west and north of the proposed game area: it includes Berg am Laim and Neuperlach edges and misses the southern forest. It returned 53,002 elements: 10,751 nodes, 42,163 ways and 88 relations. Run `python3 tools/osm_inventory.py` on that extract to reproduce the numbers below. Today `tools/fetch_osm.py` takes its box from the world area in [pipeline/](../pipeline/__init__.py), so a new download gives other numbers.

### 3.3 Buildings (20,183 ways + 34 relations)

| Tag | Coverage |
|---|---|
| `building:levels` | 46.0% (2 levels: 5,195; 1 level: 2,586; 3 levels: 548; up to 11 levels) |
| `roof:shape` | 44.9% (gabled 5,321, flat 2,010, hipped 636, skillion 337, half-hipped 186, gambrel 129, mansard 96) |
| `roof:levels` | 35.2% |
| `roof:colour` / `building:colour` | 10.0% / 5.5% |
| `height` | 0.6%, effectively absent |
| `addr:housenumber` | 24.2% |
| `building:part` | 236 ways |

- Building types: `yes` 7,059, apartments 2,835, residential 2,076, garage 1,676, house 1,585, detached 1,247, semidetached_house 1,044, garages 602, terrace 441, allotment_house 343.
- Footprints: median 120 m², p90 333 m², max 38,160 m².

**Conclusion:** OSM is good enough for a first pass. Gabled two-storey houses dominate, which is typical for Waldtrudering. But heights are missing, so **LoD2 should be the authority for building geometry.**

### 3.4 Roads and paths (16,724 ways, 1,270 km, 648 named streets)

- **Drivable:**
  - residential 167 km, service 174 km, secondary 37 km, tertiary 33 km, primary 14 km
  - motorway 9.5 km (A94 along the northern edge)
  - living_street 6 km, track 18 km
- **Walk / bike:** footway 558 km (much of it sidewalks), path 203 km, cycleway 9 km, steps 450 ways.
- **Tag coverage:** surface 67%, maxspeed 12%, lanes 8%, width 4%. Lane counts and widths must be estimated by road class, or measured from DOP20.
- **Rail:** S-Bahn line Munich–Rosenheim (rail 113 km in bbox incl. yards), U2/U7 (subway 25 km, mostly tunnel).

### 3.5 Land use, nature, trees

- **Landuse (ha):** residential 1,759; **forest 736**; commercial 220; farmland 203; industrial 82; grass 76; meadow 40; railway 39; quarry 26.
- **Natural:** grassland 75 ha, wood 69 ha, scrub 27 ha, water 14 ha. **Leisure:** park 203 ha, pitches 32 ha, playgrounds 9 ha.
- **Forest polygons, `leaf_type`:** broadleaved 109, mixed 71, unknown 37, needleleaved 2.
  - This conflicts with the local description of the Truderinger Wald as mostly spruce ([§6.1](#61-truderinger-wald)). Treat OSM leaf_type as unreliable here.
- **Single trees** (`natural=tree`): 9,364. 74% have `leaf_type`; under 2% have genus (Malus, Acer, Tilia, Quercus, Betula). Hedges: 1,521 ways, 44 km. Typical of garden-city plots.

### 3.6 Named POIs in the extract (selection)

- **Churches (32 places of worship):** St. Peter und Paul (Kirchtrudering), Christi Himmelfahrt (Waldtrudering), Friedenskirche, Heilig Kreuz (Gronsdorf), Kriegergedächtniskapelle.
- **Stations:** Trudering, Gronsdorf (halt), Moosfeld, Kreillerstraße, Messestadt West/Ost, Michaelibad, Quiddestraße, Neuperlach Zentrum.
- **Parks:** Bajuwarenpark, Feldbergpark, Anne-Frank-Anger, Grünanlage an der Wasserburger Landstraße, and others.
- **Sports:** TSV Waldtrudering, Bezirkssportanlage Feldbergstraße.
- **Libraries:** Stadtbibliothek Waldtrudering.
- **Fire stations:** Freiwillige Feuerwehr, Abteilung Waldtrudering.
- **Truderinger Waldwirtschaft:** in this extract it appears only as an `amenity=restaurant` node and a `leisure=playground` way. The `amenity=biergarten` area (way 245172381, cited in [§10](#10-landmarks-worth-modelling-by-hand-osm-20-m)) exists in live OSM but is missing from the extract, because the query of that day had no `way["amenity"]`. The query in `tools/fetch_osm.py` has it now.

---

## 4. Bavarian Surveying Administration (LDBV / BVV) OpenData, the main source

- **Portal:** https://geodaten.bayern.de/opengeodata/ ✅
  - Machine-readable catalogue with 124 distributions: https://geodaten.bayern.de/opengeodata/json/opengeodata_datensaetze.json ✅
- **Licence:** **CC BY 4.0** for all products below. No registration. Terms: https://geodaten.bayern.de/odd/m/3/html/nutzungsbedingungen.html
- **Required attribution:** "Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, verändert".
- **Tiles:** file name = lower-left corner in km, EPSG:25832. `download1.bayernwolke.de` and `download2.bayernwolke.de` are mirrors.
- **Bulk download:**
  - Metalink per municipality (Munich = `09162000`): `aria2c -V --follow-metalink=mem <url.meta4>`.
  - Polygon selection: `https://geoservices.bayern.de/services/poly2metalink/metalink/<product>?data=<product>&service=polygon`.

### 4.1 LoD2 3D building models (CityGML 1.0) ✅

- **What:** every building with standard roof shapes (gable, hip, flat, ...), ridge and eave heights, function code, and address attributes.
  - Accuracy: footprint as ALKIS; ridge and eave typically ±20–30 cm; complex roofs generalised (can exceed 1 m).
  - Updated weekly per municipality.
- **Tiles:** 2 × 2 km, even km names. Pattern: `https://download1.bayernwolke.de/a/lod2/citygml/{E}_{N}.gml`, e.g. `698_5332.gml` ✅ (about 127 MB).
  - Munich Metalink: https://geodaten.bayern.de/odd/a/lod2/citygml/meta/metalink/09162000.meta4 ✅ (109 tiles, 6.5 GB).
- **Tiles for the game area:** E 696, 698, 700, 702 × N 5328, 5330, 5332, 5334, which is **16 tiles**, roughly 1–2 GB of raw GML.
- **Use:** the backbone of "real buildings". Convert to triangulated meshes in the pipeline, then add procedural facades by function code, storeys and roof type.

### 4.2 DGM1 digital terrain model, 1 m ✅

- 1 × 1 km GeoTIFF (also XYZ). Pattern: `https://download1.bayernwolke.de/a/dgm/dgm1/{E}_{N}.tif`, e.g. `698_5333.tif` ✅ (about 2.6 MB).
- About 30 tiles cover the area.
- **Use:** terrain heightfield. Downsample to 2–4 m for the game and keep 1 m along roads and railway cuttings if needed.
- **Related:** DGM5, hillshade WMS (<https://geoservices.bayern.de/od/wms/dgm/v1/relief?>), REST height service.

### 4.3 DOM20 digital surface model, 20 cm ✅

- Pattern: `https://download1.bayernwolke.de/a/dom20/DOM/32{E}_{N}_20_DOM.tif`, e.g. `32698_5334_20_DOM.tif` ✅ (30–50 MB per km²).
- **Use:** nDSM = DOM − DGM gives tree-crown heights and diameters, hedge heights, and a check on LoD2 heights.

### 4.4 Airborne LiDAR point clouds (LAZ) ✅

- Pattern: `https://geodaten.bayern.de/odd_data/laser/{E}_{N}.laz`, e.g. `698_5333.laz` ✅ (about 105 MB, flown 2023).
- Class description: https://www.ldbv.bayern.de/mam/ldbv/dateien/laserdaten_punktklassenbeschreibung.pdf
- **Use:** optional. Use it for precise tree crowns , walls and fences. Heavy, so process offline only.

### 4.5 Orthophotos DOP20 / DOP40 ✅

- **DOP20 RGB, 20 cm:** `https://download1.bayernwolke.de/a/dop20/data/32{E}_{N}.tif`, e.g. `32698_5333.tif` ✅ (about 74 MB per km²).
  - The slice tiles were **flown on 2024-08-24** (flight 124028, from the TIFF tags `BILDFLUG_DATUM` and `BILDFLUG_NUMMER` of DOP40 tile `32700_5332`).
- **DOP40 RGB:** `.../a/dop40/data/32{E}_{N}.tif`.
- **CIR (colour infrared):** polygon download only.
- **Services:** WMS https://geoservices.bayern.de/od/wms/dop/v1/dop20? and WMTS https://geoservices.bayern.de/od/wmts/geobasis/v1/1.0.0/WMTSCapabilities.xml
- **Use:**
  - ground albedo draped on terrain (Kudowa does exactly this);
  - minimap;
  - reference for road markings, parking and roof colours;
  - NDVI from CIR for grass and garden masks.

### 4.6 DOM-Mesh (textured 2.5D mesh, SLPK)

- Munich lot `124028_0` is about **119 GB**: https://download1.bayernwolke.de/p/dom-mesh-slpk/124028_0/DSM_Mesh.slpk
- Too heavy, and too "melted" for close-up play. Possibly useful for the far horizon or as a visual reference. Not needed for v1.

### 4.7 Einzelbäume (individual tree positions) ✅

- Automatically derived from DOM20, DOP20 and DGM1. Munich lot 124028 (2024, **493 MB** GeoPackage): https://geodaten.bayern.de/odd/m/8/baeume3d/data/124028_baeume.gpkg ✅
- Notes: https://www.geodaten.bayern.de/odd/m/3/html/datenhinweise/datenhinweise_einzelbaeume.html
- **Use:** **the best open source for "nice forests"**. It gives every tree in the Truderinger Wald, the gardens and the streets. Clip to the area and pack into a compact binary list of tree positions, heights and species.

### 4.8 Other LDBV products

| Product | Access | Use |
|---|---|---|
| Hausumringe (footprints, Oberbayern SHP, 174 MB) | https://geodaten.bayern.de/odd/m/3/daten/hausumringe/bezirk/data/091_Oberbayern_Hausumringe.zip | collision, 2D map (LoD2 already contains them) |
| ALKIS Tatsächliche Nutzung (GPKG ~5 GB, WMS) | https://geodaten.bayern.de/odd/m/3/daten/tn/Nutzung_kreis.gpkg | parcel-exact ground materials (garden, road, rail, forest) |
| ALKIS Parzellarkarte (WMS) | https://geoservices.bayern.de/od/wms/alkis/v1/parzellarkarte? | garden fences / hedges along plot lines |
| ATKIS Basis-DLM | https://geodaten.bayern.de/odd/m/2/basisdlm/plus/by_basisdlm_plus.zip | authoritative road/rail/water network |
| Web map vector tiles | style https://vtod1.bayernwolke.de/styles/by_style_standard.json | in-game map styling |
| Historical orthophotos 2003–2025 (WMS) ✅ | https://geoservices.bayern.de/od/wms/histdop/v1/histdop? | optional time-travel mode |
| Historical TK25 maps (PDF) | https://geodaten.bayern.de/odd/m/3/daten/historischekarten/tk25/kml/hist_tk25.kml | lore, old Trudering |
| Radwege / Wanderwege | https://geodaten.bayern.de/odd/m/2/freizeitwege/radwege/shape/radwege_shape.zip | ride routes / missions |

**Addresses:** official Hauskoordinaten are **not** open data. Use the LoD2 address attributes, OSM `addr:*` (24% coverage) or the city WFS address layer.

---

## 5. City of Munich (Landeshauptstadt München)

- **Open data portal:** https://opendata.muenchen.de (CKAN).
  - During research, some scripted requests got "Access Denied" or a JavaScript challenge. On the review recheck (2026-12-14) a plain request got HTTP 200. Expect intermittent bot protection; download by hand if needed.
  - Licence is usually **Datenlizenz Deutschland – Namensnennung 2.0** (dl-de/by-2-0), sometimes CC BY 4.0. Check each dataset.
  - Relevant datasets: Stadtbezirke, Bezirksteile, the city aerial image (20 cm, every 2 years), the official city map (WMS), MVG/MVV GTFS.
- **GeoPortal WFS:** <https://geoportal.muenchen.de/geoserver/gsm_wfs/wfs?service=WFS&request=GetCapabilities>.
  - WFS 2.0, GeoJSON/SHP output, EPSG:25832.
  - 25 feature types, including `vablock_stadtbezirk`, `vablock_bezirksteil`, `wahlraumfinder_adressen` (addresses), `erlaeuterung_strassennamen` (street-name explanations, good for in-game lore), U-Bahn stations, toilets and recycling containers.
  - It answered during research, returned HTTP 503 on a first recheck and HTTP 200 on a second recheck (all on 2026-12-14). Availability is intermittent, so cache the results.
- **GeoPortal WMS:** <https://geoportal.muenchen.de/geoserver/gsm/wms?> (159 layers):
  - historical aerial photos 1956–2023 (`luftbild_1956` … `luftbild_2023_20cm`);
  - `fusion_baumstandorte_umriss_oeff` (public trees, display only);
  - buildings, parks, zebra crossings, solar potential.
  - The licence for the historical aerials is not stated in the capabilities. **Confirm it before shipping textures.**
- **Street-tree register (Baumkataster):** not open data. The city said in 2025 that it is still being built. Use LDBV Einzelbäume instead.
- **City 3D model:** there is no separate open one. Esri's "3D-Gebäudemodell München" is a re-publication of LDBV LoD2. Use LDBV directly.

---

## 6. Forest and vegetation

### 6.1 Truderinger Wald

- OSM relation 19586599 "Truderinger Wald". Official name: "Waldgebiet bei Trudering einschl. der Friedenspromenade". Landscape protection area LSG-00120.11, Wikidata Q59643617.
- About **397 ha** (de.wikipedia "Liste Münchner Waldgebiete"). Bannwald. Largest contiguous forest within Munich. It spans Trudering-Riem and Ramersdorf-Perlach (Waldperlach), so most of it lies **south of the Bezirk 15 boundary**.
- **Character** (muenchenwiki): mostly **spruce monoculture**, mixed edges, an unfilled gravel pit in the south, the **Mariengrotte** (1933), the Kardinal-Faulhaber recreation area (1932), and the forest chapels Josefskapelle and St.-Anna-Kapelle.
- **Friedenspromenade:** a tree-lined avenue from Wasserburger Landstraße south-west into the forest. It is part of the protected area. It makes a great "nice forest" entry route.

### 6.2 Other forest data

- **Waldfunktionskarte** (Bavarian Forest Administration) WMS ✅: https://fov-web.bayern.de/server/services/fov/waldfunktionskarte/MapServer/WMSServer?service=WMS&request=GetCapabilities
  - Recreation forest, climate and noise protection forest, and more.
  - The licence is given as CC BY 4.0 in one place and CC BY-SA 4.0 in another, so **treat it as CC BY-SA 4.0**.
- **LWF "Regionale natürliche Waldzusammensetzung":** CC BY 4.0, a natural species-composition reference.
- **Copernicus HRL:** Tree Cover Density (10 m, yearly) and Dominant Leaf Type (10 m, 2018). Free account (WEkEO or CDSE). Attribution: "© European Union, Copernicus Land Monitoring Service \<year>, EEA". Use it as a coarse conifer/broadleaf mask.
- **No open species map** at tree level was found. Species must be assigned by rule:
  - spruce-dominated forest core with pine, beech, oak and birch at the edges;
  - lime, maple and chestnut on streets;
  - fruit trees (Malus is the most frequent genus in OSM) and birches in gardens;
  - cross-checked with DOP CIR and LDBV tree heights.

---

## 7. Public transport (verified against the feed)

- **MVV whole-network GTFS** ✅: https://www.mvv-muenchen.de/fileadmin/mediapool/developer/opendata/gesamt_gtfs.zip
  - Feed version **20261210**, valid 2026-12-01 to 2027-03-31.
  - Licence CC BY, credit "Münchner Verkehrs- und Tarifverbund GmbH (MVV)" with retrieval date and feed version.
  - Developer page: https://www.mvv-muenchen.de/service-hilfe/mvv-content-fuer-entwickler/
- **MVG GTFS** (U-Bahn, tram, bus) ✅: https://www.mvg.de/static/gtfs/google_transit.zip. CC BY 4.0, "Münchner Verkehrsgesellschaft (MVG)". Includes station pathways and levels.
- **Germany-wide:** https://download.gtfs.de/germany/free/latest.zip (CC BY 4.0).
- **Verified service at our stations** (stop_times joined to routes):

| Stop | Lines |
|---|---|
| Trudering, tracks 3/4 | **S4, S6** (not the S2) |
| Trudering, U-Bahn tracks 1/2 | **U2, U7** |
| Trudering, buses | 139, 185, 192, 193, 194, E185, N79 |
| Gronsdorf, tracks 1/2 | S4, S6 |
| Riem, tracks 1/2 | S2 (north of the district) |

- **Road traffic counts:** no open data found for Munich.
  - Proxies: OSM road class and maxspeed, GTFS bus frequency, LfU noise maps.
  - National search: https://mobilithek.info

---

## 8. Photos, street-level imagery, lore

- **Wikimedia Commons** (counts via the API):
  - Category:Trudering (24 subcategories);
  - **Buildings in Trudering (213 files)**;
  - Cultural heritage monuments in Trudering (20);
  - **Truderinger Wald (58)**;
  - U-Bahnhof Trudering (12);
  - street categories: Friedenspromenade, Wasserburger Landstraße, Truderinger Straße, Kirchtruderinger Straße and others.
  - Licences are per file, mostly CC BY-SA. Use them as **modelling reference**. A texture made from a CC BY-SA photo must itself be CC BY-SA, and the author must be credited. Kudowa credits every photo per material on its sources page.
- **Panoramax** ✅ (federated, STAC API): <https://api.panoramax.xyz/api/search?bbox=11.65,48.10,11.72,48.135>. It returned images, e.g. at Friedenspromenade / Wasserburger Landstraße. CC BY-SA 4.0, licence per item.
- **Mapillary:** API v4 needs a free token. CC BY-SA 4.0.
- **Wikipedia (de):** Trudering-Riem; Bahnhof München-Trudering, on the Munich–Rosenheim line, opened in 1871; St. Peter und Paul (Trudering) (Hans Döllgast, 1936, medieval tower).
  - The station article contradicts itself on the opening date: the infobox says 15 October 1871, the text says 15 March 1871. Check a primary source before using either date in the game.
- **Wikidata SPARQL** (CC0): https://query.wikidata.org/sparql. Use it for landmark lists and Commons category links (P373).
- **City WFS `erlaeuterung_strassennamen`:** explanations of street names, nice for in-game place cards.

---

## 9. Environment and optional layers

| Layer | Access | Licence | Use |
|---|---|---|---|
| LfU noise maps, Munich agglomeration ✅ | https://www.lfu.bayern.de/gdi/wms/laerm/ballungsraeume?service=WMS&request=GetCapabilities (layers `aggroadlden2022`, `aggraillden2022`, …) | CC BY 4.0 | ambient audio volume, traffic density heuristic |
| BLfD listed monuments (WMS) | https://geoservices.bayern.de/od/wms/gdi/v1/denkmal? | **CC BY-ND 4.0** | internal reference only: which buildings deserve hand modelling. Do not ship derived data. |
| Copernicus DEM GLO-30 | `s3://copernicus-dem-30m/` | free; requires its own copyright notice (DLR/Airbus, provided under COPERNICUS by the EU and ESA) if used | distant horizon (Alps backdrop) |

---

## 10. Landmarks worth modelling by hand (OSM, ±20 m)

| Landmark | Lat, Lon | Ref | Notes |
|---|---|---|---|
| S+U Trudering station (S4/S6, U2/U7) | 48.1260, 11.6626 | Q801220 | Opened 1871, bus interchange; spawn point candidate |
| St. Peter und Paul, Kirchtrudering | 48.1268, 11.6700 | way 44151754, Q2322730 | Döllgast 1934–36, medieval tower, old village core |
| Christi Himmelfahrt, Waldtrudering | 48.1108, 11.6911 | way 27597513, Q1078603 | Main Waldtrudering church |
| Friedenskirche (Lutheran) | 48.1158, 11.6789 | way 24796397 | On the Friedenspromenade |
| St. Franz Xaver, Gartenstadt | 48.1105, 11.6676 | way 40222857 | |
| St. Augustinus | 48.1176, 11.6542 | way 3689512 | |
| Heilig Kreuz Gronsdorf | 48.1211, 11.7091 | way 42297967 | |
| Kriegergedächtniskapelle | 48.1122, 11.6495 | way 44888007 | |
| Utabrunnen fountain | 48.1125, 11.7007 | node 673714799 | Waldtruderinger Straße |
| Memorial stone, 1987 plane crash | 48.1200, 11.6771 | node 980758292 | |
| Hochbunker Sonnwendjochstraße | 48.1209, 11.6454 | way 119894880 | WWII bunker |
| **Friedenspromenade** | 48.1185, 11.6835 → 48.1076, 11.6695 | ways 3552681, 28493700 | Avenue into the forest |
| **Wasserburger Landstraße** (B304) | 48.1210, 11.6654 → 48.1108, 11.7125 | Q117199499 | Main east–west road, the "highway" of the map |
| Truderinger Straße / Kreillerstraße | 48.1235, 11.6674 / 48.1250, 11.6550 | | Main roads |
| Gartenstadt Trudering | 48.1131, 11.6577 | node 310205064 | 1910s–30s villa and garden quarter |
| **Truderinger Wald** | 48.0992, 11.6822 | rel. 19586599 | 397 ha, spruce-dominated |
| Mariengrotte (1933) | 48.0992, 11.6827 | node 1754638749 | Forest grotto |
| Josefskapelle | 48.0888, 11.6771 | way 280798894 | Forest chapel (south) |
| Schwedenstein | 48.0913, 11.6784 | node 264908982 | Memorial stone |
| St.-Anna-Kapelle | 48.0850, 11.6966 | way 323698078 | |
| Truderinger Waldwirtschaft | 48.1109, 11.7105 | way 245172381 | Beer garden at the forest edge; gameplay hub |
| Bajuwarenpark / Feldbergpark / Unnützwiese | 48.1195, 11.6588 / 48.1167, 11.6646 / 48.1156, 11.6527 | | Parks |
| Graf-Spee-Platz | 48.1093, 11.6989 | rel. 6495794 | Waldtrudering square |
| Riemer Park / Riemer See (optional) | 48.1290, 11.6963 / 48.1268, 11.7056 | Q2152243 / Q1461922 | BUGA 2005 park, bathing lake, viewing tower |
| Salmdorfer Kiesgrube | 48.1178, 11.7238 | way 695741695 | Gravel-pit lake, east edge |

---

## 11. What Kudowa-Zdrój used, and our Bavarian equivalent

| Kudowa (Poland) | Purpose | Our equivalent |
|---|---|---|
| OSM Overpass + Geofabrik Lower Silesia | roads, paths, POIs | OSM Overpass + Geofabrik Oberbayern |
| GUGiK EGiB building outlines, BDOT10k | footprints, topography, road widths | LDBV LoD2 / Hausumringe, ALKIS-TN, ATKIS Basis-DLM |
| GUGiK NMT 1 m / 4 m terrain | heightfield | LDBV DGM1 |
| GUGiK NMPT + classified lidar (class 6 roofs) | roof heights, tree crowns | LDBV LoD2 (roofs already modelled), DOM20, LAZ, Einzelbäume |
| GUGiK orthophoto 10–25 cm, CIR | ground texture, planting masks | LDBV DOP20/DOP40, DOP20 CIR |
| PRG municipal boundary | play area | OSM relation 52747 / city WFS `vablock_stadtbezirk` |
| National address register | address search | LoD2 address attributes, OSM addr, city WFS addresses |
| Municipal procurement drawings | fitness trail, playground | Munich tender portal / Bezirksausschuss documents (to research per landmark) |
| Wikimedia Commons photos | facade atlases | Commons "Buildings in Trudering", Panoramax |
| Kevin MacLeod / Satie (CC BY) and freesound recordings | music, engine and footstep sounds | the same kind of CC0 / CC BY sources, credited on a sources page |

---

## 12. Attribution block (draft for the in-game sources page)

```text
Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, verändert
  (LoD2, DGM1, DOM20, Laserdaten, DOP20/DOP40, Einzelbäume, ALKIS)
Map data © OpenStreetMap contributors, ODbL – https://www.openstreetmap.org/copyright
Landeshauptstadt München – GeodatenService, dl-de/by-2-0
Fahrplandaten: Münchner Verkehrs- und Tarifverbund GmbH (MVV), CC BY (version to confirm), abgerufen <Datum>, Feed <Version>
Fahrplandaten: Münchner Verkehrsgesellschaft (MVG), CC BY 4.0
Lärmkarten: © Bayerisches Landesamt für Umwelt, CC BY 4.0
© European Union, Copernicus Land Monitoring Service <Jahr>, EEA
Photos: one line per file (author, licence, source URL, "changed"), generated from the asset manifest (REQ-009)
```

**Licence traps:**

- **ODbL:** our processed OSM-derived tiles must be ODbL.
- **CC BY-SA photos:** derived textures must be CC BY-SA.
- **BLfD:** CC BY-ND, no derived data.
- **City historical aerials:** licence unconfirmed.

---

## 13. Open questions

1. **Final play-area bounds:** answered for now. The world is 1 km around each of three schools (REQ-049, REQ-069 in [requirements.md](requirements.md#requirements)).
2. **Ground texture:** answered. The game shows the real orthophoto, colour-graded ([D-004](decisions.md#decisions)).
3. **OSM extract for the agreed bounds:** answered. `tools/fetch_osm.py` takes its box from the world area.
4. Still open: **Which landmarks get hand-made models first** (station, St. Peter und Paul, Christi Himmelfahrt, Waldwirtschaft, Mariengrotte)?

---

## 14. Focus slice: Turnerschule, 1 km radius (measured)

**Scope (vision V-07):** a 1 km circle around the Grundschule an der Turnerstraße 46, Waldtrudering.

| | Value |
|---|---|
| School location | OSM: 7 unnamed `building=school` ways, all with address Turnerstraße 46 (e.g. 27597502, 220680648). The name "Grundschule an der Turnerstraße" is assumption A-1 in [requirements.md](requirements.md#assumptions-to-confirm) and is not yet confirmed from data. |
| Centre (WGS84) | 48.1121 N, 11.6952 E |
| Centre (EPSG:25832) | **E 700606, N 5332274** |
| Circle bounding box | E 699606–701606, N 5331274–5333274 |
| Inside the circle | Graf-Spee-Platz, Christi Himmelfahrt, Utabrunnen, the S-Bahn line and S Gronsdorf (north), Wasserburger Landstraße, and a lobe of the Truderinger Wald (south-west) |

![Slice map: orthophoto, OSM roads (dark = drivable, orange = foot/path), LDBV single trees (green), 1 km circle](img/turnerschule-slice-map.png)

*Map: Datenquelle: [Bayerische Vermessungsverwaltung – www.geodaten.bayern.de](https://www.geodaten.bayern.de), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), verändert (orthophoto, trees). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL (roads).*

![Orthophoto DOP40 of the 2 × 2 km box](img/turnerschule-slice-ortho.jpg)

*DOP40 orthophoto, 2 × 2 km around the school, downscaled. Datenquelle: [Bayerische Vermessungsverwaltung – www.geodaten.bayern.de](https://www.geodaten.bayern.de), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), verändert.*

### 14.1 Input files for the slice (downloaded and measured 2026-12-14)

| Data | Tiles | Raw size |
|---|---|---|
| LoD2 CityGML (2 km tiles) | 698_5330, 698_5332, 700_5330, 700_5332 | 344 MB (57–127 MB per tile) |
| DGM1 (1 km GeoTIFF) | E 699–701 × N 5331–5333 (9 tiles) | 23 MB |
| DOP40 (1 km GeoTIFF, 2500 × 2500 px, RGB, 0.4 m, flown 2024-08-24) | the same 9 tiles | 169 MB |
| Einzelbäume, Munich lot 124028 (GeoPackage) | whole of Munich, one table per 1 km northing row, R-tree index | 493 MB |
| OSM | the existing extract ([§3.2](#32-our-extract-verified)) | 27 MB |

How to repeat it:

1. Download the tile list with `aria2c -i urls.txt`, using the URL patterns in [§4](#4-bavarian-surveying-administration-ldbv--bvv-opendata-the-main-source).
2. Count again. The analysis script of that day is not in the repo; [pipeline/](../pipeline/) reads the same files today.
3. It is complete when the numbers below come out again.

### Raw files for the world build

The [world build](../README.md#world-data) reads these files from `data/raw/` (git ignores the folder):

- `dgm1/`: DGM1 terrain tiles (GeoTIFF)
- `dop40/`: DOP40 orthophoto tiles (GeoTIFF)
- `lod2/`: LoD2 building tiles (CityGML)
- `trees/124028_baeume.gpkg`: single trees
- `alkis/`: land use, two ZIP files ([list](#152-official-street-areas-alkis-tatsächliche-nutzung))
- `osm.json`: the OpenStreetMap extract from `tools/fetch_osm.py`

One table that only tools and tests read goes to `data/build/` (git ignores it too); name another folder with `--tables`.

The two scripts for the map need **Python 3.14**. The first one also needs the packages that `./localPipeline.sh` installs into `.venv`.

1. Download the OpenStreetMap extract:

   ```sh
   .venv/bin/python tools/fetch_osm.py
   ```

   It is done when `data/raw/osm.json` exists.
2. Print the tag coverage and feature counts:

   ```sh
   python3 tools/osm_inventory.py
   ```

   It prints a building, road, landuse and tree summary.

### 14.2 Buildings (LDBV LoD2)

- **7,343 buildings** have their centroid inside the circle. OSM has 3,728 buildings in the same circle, so LoD2 also contains garages, sheds and carports.
- **Attributes per building:**
  - `function` (ALKIS code), `roofType`, `measuredHeight`;
  - `storeysAboveGround` (3,948 of 7,343);
  - address (3,329);
  - ground, eave and roof heights as generic attributes (`HoeheGrund`, `NiedrigsteTraufeDesGebaeudes`, `HoeheDach`).
- **Geometry:** one `lod2Solid` per building, plus semantic surfaces. In total there are 16,036 roof polygons, 57,062 wall polygons and 7,343 ground polygons, with 485,043 posList vertices (closing points counted twice).
  - **Estimate:** about 0.25–0.35 million triangles after triangulation. That is small enough to keep the whole slice in GPU memory.
- **Roof types** (ALKIS `roofType` codes; the meanings are the usual AdV list and still need checking against the code list):

  | Code | Meaning | Count |
  |---|---|---|
  | 1000 | flat | 3,445 (mostly garages and sheds) |
  | 3100 | gabled | 2,618 |
  | 2100 | mono-pitch | 532 |
  | 3200 | hipped | 525 |
  | 3400 | mansard | 101 |
  | 3300 | half-hipped | 60 |
  | 3500 | pyramid | 31 |
  | others | | 31 |

- **Functions:**
  - `31001_1000`: 3,237 buildings, median height 9.5 m (residential houses);
  - `31001_2000`: 2,893, median height **2.7 m**, so small outbuildings;
  - `51009_1610`: 638, median 3.0 m (roofs and carports);
  - `31001_2463`: 427, median 2.7 m (garages);
  - `31001_9998`: 115.
  - Medians were measured on tile 700_5332; the code meanings still need checking against the ALKIS code list.
- **Heights:** median 4.6 m, p90 10.5 m, maximum 30.8 m. Footprints total 55.5 ha, median 48 m².
- **Turnerstraße alone** has 85 addressed LoD2 buildings.

### 14.3 Terrain (DGM1)

- Heights 528.9–542.7 m, mean 536.8 m; the 1–99 % range is only **532.4–541.0 m**. The area is effectively flat.
- Slope p95 is 7.5°. The steepest 1 m cells (up to 74°) are local breaks such as the railway cutting (about 730 m north of the school) and embankments. The A94 is about 3 km away, outside the slice.
- **Consequence:** a 2–4 m height grid is plenty. Walking and driving need no special slope handling apart from clamping.

### 14.4 Orthophoto (DOP40)

- 0.4 m per pixel, 3 × uint8, EPSG:25832, 2,500 px per km.
- The 2 × 2 km box, re-encoded as **WebP at quality 80**:

  | Resolution | Size |
  |---|---|
  | 0.4 m | **5.9 MB** |
  | 0.8 m | 1.9 MB |
  | 1.6 m | 0.6 MB |

- **Consequence:** a full-resolution photo ground for the whole slice fits easily into a GitHub Pages site and a first download.

### 14.5 Trees (LDBV Einzelbäume)

- Fields per tree: point geometry (EPSG:25832), `ID`, `dgmhoehe` (ground height) and `baumhoehe` (**tree height**).
- **12,062 trees** in the circle. OSM has only 501 `natural=tree` nodes there.
- Heights: minimum 5.5 m (detection threshold), median 13.4 m, p90 21.5 m, maximum 38.1 m.
- Density in a 12 ha box inside the forest: **122 trees/ha**, median 18.8 m. In a 16 ha garden-city box: 37.5 trees/ha, median 12.6 m.
  - These are detected crowns, not every stem. That is enough for a dense-looking canopy, and undergrowth can be added procedurally.
- At 8 bytes per tree (a compact binary format), the slice needs **about 96 KB**.
- Species are not included and must be assigned by rule ([§6.2](#62-other-forest-data)).

### 14.6 Streets and paths (OSM, clipped to the circle)

| Class | Length |
|---|---|
| footway | 76.2 km (mostly sidewalks) |
| residential | 30.7 km |
| service | 14.4 km |
| path | 9.6 km |
| tertiary | 3.9 km |
| primary (Wasserburger Landstraße) | 3.8 km |
| track | 1.2 km |
| other | < 1 km |

- 102 named streets.
- Width and lane tags are mostly missing ([§3.4](#34-roads-and-paths-16724-ways-1270-km-648-named-streets)), so use class defaults. The default widths are in [§15.3](#153-width-defaults-for-the-first-build).
- Forest: OSM maps most of it as **multipolygon relations** (for example relation 148091), not simple ways. Use relations in the pipeline; the quick slice script counted ways only and reported just 4.8 ha.

### 14.7 Verdict for the data side

All data needed for **walking mode plus one car** exists, is open (CC BY 4.0 / ODbL) and has been tested on the real slice:

- real building shapes with roofs;
- a flat terrain;
- a photo ground;
- 12k real tree positions with heights;
- a street network with names.

Estimated shipped size for the slice: **under 15 MB**. That is an estimate:

| Part | Size |
|---|---|
| Ortho | 2–6 MB |
| Buildings | about 4–6 MB gzipped (estimate before the first build) |
| Trees | 0.1 MB |
| Roads and terrain | under 1 MB |

---

## 15. Roads, kerbs and sidewalks from data (REQ-017)

Researched on 2026-12-15 for the slice in [§14](#14-focus-slice-turnerschule-1-km-radius-measured). Counts come from the existing OSM extract ([§3.2](#32-our-extract-verified)), snapshot 2026-12-14 13:24:36 UTC, unless a line says otherwise.

**Short answer:**

- Use OSM to place streets, sidewalks and crossings.
- Estimate missing widths from `lanes` and the road class ([§15.3](#153-width-defaults-for-the-first-build)).
- Use the official ALKIS street-use polygons for the street outline. Limit through carriageways to the OSM width or lane estimate plus 0.20 m on each side. Fit sidewalks and verges into the space around the carriageway.
- Which source gives the true carriageway edge at a given spot still needs a check against the orthophoto (**not verified**).

### 15.1 OSM road tags in the slice

How it was counted:

1. Project the way vertices to EPSG:25832 and intersect each way with the 1,000 m circle.
2. Count a way once if any linear part has a positive length inside the circle. Area boundaries are left out of the line totals.
3. Tag shares count ways. `sidewalk*` means `sidewalk` or any `sidewalk:` key, including the values `no` and `separate`.

[OSM highway tagging](https://wiki.openstreetmap.org/wiki/Key:highway) · [OSM licence](https://www.openstreetmap.org/copyright)

| `highway` | Ways | km in circle | `width` | `lanes` | `sidewalk*` | `surface` |
|---|---:|---:|---:|---:|---:|---:|
| footway | 1,006 | 76.224 | 0% | 0% | 0% | 49.1% |
| residential | 132 | 30.704 | 35.6% | 31.8% | 99.2% | 100% |
| service | 384 | 14.436 | 0% | 0.5% | 0% | 35.9% |
| path | 116 | 9.603 | 4.3% | 0% | 0% | 87.1% |
| tertiary | 25 | 3.855 | 8.0% | 76.0% | 100% | 100% |
| primary | 35 | 3.826 | 0% | 100% | 100% | 100% |
| track | 6 | 1.166 | 0% | 0% | 0% | 100% |
| unclassified | 1 | 0.147 | 0% | 0% | 0% | 100% |
| living_street | 2 | 0.129 | 0% | 0% | 0% | 100% |
| bus_stop | 3 | 0.126 | 33.3% | 0% | 0% | 33.3% |
| steps | 19 | 0.076 | 5.3% | 0% | 0% | 73.7% |
| cycleway | 6 | 0.066 | 0% | 0% | 0% | 100% |
| **Total** | **1,735** | **140.357** | **3.2%** | **5.6%** | **11.0%** | **55.0%** |

- **Weighted by length,** the tag coverage in the same column order is **8.1%, 13.3%, 27.2% and 69.3%**.
- **Roads for cars** (primary, tertiary, unclassified, residential, living_street, service): **579 ways, 53.096 km**.
  - `width` or `lanes` is set on **147 ways, 29.178 km** (55.0% of their length).
  - The 47 tagged residential widths have a median of **5.4 m** (range 4.0–6.9 m).
  - **324 of 384** service ways are `service=driveway`.
- **Sidewalks:** `footway=sidewalk` gives **391 ways, 62.105 km**.
  - Surfaces: 209 asphalt, 31 paving stones, 10 unspecified paved, 141 without a surface tag. Keep tagged asphalt; use paving stones as the fallback.
  - On 113 road ways, `sidewalk:both=separate` points to a separately mapped sidewalk. [OSM sidewalk tagging](https://wiki.openstreetmap.org/wiki/Key:sidewalk)
- **Crossings:** **193** `footway=crossing` ways, **4.171 km**; **147** of them have `crossing:markings=no`.
  - A live Overpass query (2026-12-15 08:50:54 UTC) gives **395** `highway=crossing` nodes.
  - One crossing can be mapped both as a way and as a node. Match them before counting distinct crossings or painting stripes. [OSM crossing markings](https://wiki.openstreetmap.org/wiki/Key:crossing:markings)
- **Kerbs and road areas** (same live query):
  - **50** kerb nodes, all tagged `kerb=*`; **28** of them also `barrier=kerb`.
  - **0** `area:highway` polygons.
  - Four direct OSM API map queries gave the same kerb, area and crossing-node counts.
  - Our download query of that day did not fetch kerb or crossing nodes and had no `area:highway` selector; today it has all three. The extract holds two other `highway` areas with `area=yes` (one pedestrian area, one bus stop).
  - The kerb and crossing-node counts for the 2026-12-14 snapshot itself are **not verified**.
  - [OSM kerb tagging](https://wiki.openstreetmap.org/wiki/Key:kerb) · [OSM road areas](https://wiki.openstreetmap.org/wiki/Key:area:highway) · [Overpass query service](https://maps.mail.ru/osm/tools/overpass/api/interpreter) · [OSM map API](https://wiki.openstreetmap.org/wiki/API_v0.6#Retrieving_map_data_by_bounding_box:_GET_/api/0.6/map)

How to repeat the live count:

1. Query nodes with `highway=crossing`, `kerb=*` or `barrier=kerb`, and ways and relations with `area:highway`.
2. Use the bbox south/west/north/east 48.1030, 11.6816, 48.1212, 11.7088, with geometry output.
3. Clip to the circle and remove duplicates by OSM element type and ID.
4. It is complete when the counts above come out again.

### 15.2 Official street areas (ALKIS Tatsächliche Nutzung)

- **Yes, Bavaria publishes them.** LDBV ships ALKIS Tatsächliche Nutzung (TN) as monthly district Shapefile ZIPs in EPSG:25832, and as a statewide GeoPackage of about 5 GB ([§4.8](#48-other-ldbv-products)).
- The open WMS gives map pictures only. The ALKIS WFS vector service is for eligible customers only.
- **What to select:** in each ZIP, the polygons in `Nutzung.shp` with `nutzart=Straßenverkehr` (ALKIS class 42001). `Weg` and `Platz` are separate classes.
- **Licence:** CC BY 4.0. Credit the Bayerische Vermessungsverwaltung, link the source and the licence, and say what was changed.
- [Bavaria OpenData product](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=tatsaechlichenutzung) · [Format description](https://geodaten.bayern.de/odd/m/3/pdf/hinweise_daten_tn_download.pdf) · [Usage and attribution](https://www.geodaten.bayern.de/odd/m/3/html/faq.html) · [WFS access](https://geodatenonline.bayern.de/geodatenonline/seiten/wfs_alkis)

Download both ZIPs into `alkis/` under the raw data directory. Keep them outside Git.
The copies used for REQ-032 were retrieved on 2026-12-16. Run `sha256sum alkis/*.zip`
from the raw data directory and compare both hashes before rebuilding this revision.

| Official ZIP | Bytes | SHA-256 | `Straßenverkehr` polygons in the 1 km circle |
|---|---:|---|---:|
| [Kreisfreie Stadt München](https://download1.bayernwolke.de/a/tn/lkr/tn_09162.zip) | 12,567,806 | `5de0efdc27efee96a4cfe383e89791582f256eca0c9fb5fee1f1a85ca0075789` | 128 |
| [Landkreis München](https://download1.bayernwolke.de/a/tn/lkr/tn_09184.zip) | 12,392,490 | `c9b8e5d87c316f6032d5c884b72716a229a841ca8d359b878355328b8b152c1f` | 6 |
| **Total** | **24,960,296** | | **134** |

- The clipped union on the centimetre grid is **380,662 m²** (12.12% of the circle). The selected street squares add zero polygons inside this slice.
- Select `Straßenverkehr` and `Platz` labelled `Verkehrsplatz`. For an unlabelled `Platz` or `Marktplatz`, require an OSM road for cars to cross it. Keep car parks, pedestrian squares and other land uses out of this union.
- Use the parcel for the full street area, including its verges. Follow the OSM sidewalk tags for the bands within that area. Keep 0.20 m of clearance at existing lane centres wherever the parcel permits it.
- Use an explicit fitting carriageway area first. Otherwise, limit the asphalt to the width from [§15.3](#153-width-defaults-for-the-first-build) plus 0.20 m per side between junctions. Keep mapped separate sidewalks in place and reserve their space where their corridor meets the parcel edge. Fit tagged attached sidewalks between the carriageway and the parcel boundary. Use remaining space as grass. A tagged `street_side` parking strip gets paving up to its mapped width, or 2 m if it has no width tag. A parking lane is included in the road width.
- The [ten cross-sections](../tests/pipeline/test_alkis.py) compare the packed asphalt edge with the tighter of the parcel minus the sidewalk and the OSM-based limit. The physical kerb positions are **not verified** by a field survey.
- [Official district index](https://geodaten.bayern.de/odd/m/4/tn/lkr/kml/kreis.kml) · [LDBV product description](https://ldbv.bayern.de/produkte/liegenschaftsinformationen/tat_nutzung.html) · [Bavaria DOP40](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=dop40)

#### Street width and sidewalk check

Measure the packed vehicle asphalt on cross-sections perpendicular to the OSM centreline.
Use the same stations in both builds. For a side tagged `separate`, search up to 22 m
along its half-section. Count a sidewalk where at least 0.5 m of pedestrian paving
or walking asphalt crosses the section.

| Sample | Stations | Median connected asphalt before → after | Tagged separate sides with sidewalk before → after |
|---|---:|---:|---:|
| Wasserburger Landstraße | 10 | 16.15 m → 8.33 m | 3/10 → 9/10 |
| Residential streets | 10 | 5.60 m → 4.91 m | 14/15 → 14/15 |

The Wasserburger Landstraße station at Wasserturmstraße starts at the junction node and
runs within 1.1° of the Wasserturmstraße axis, so its 25.00 m of connected asphalt is the
length of the side-street mouth plus the southern carriageway, not a road width. On the
DOP40 photo the drawn mouth matches the kerbs. Across the side street's own axis the
asphalt is 8.22 m wide 8 m in, 5.98 m wide 12 m in, and 4.43 m wide from 20 m on,
inside an 8.03 m ALKIS parcel. No cap is needed. On the other nine sections, the widest
carriageway is 0.23 m over the OSM width or lane estimate. At one Heimgartenstraße
section the separate sidewalk tag has no matching pavement within the search distance.
The widths compare the mesh with the input rules. Road widths on site are **not verified**.

The 2026-12-20 fix round rechecked the shipped mesh with the same audit. All ten
cross-sections kept their widths.

| Check in the 1 km slice | Before | After |
|---|---:|---:|
| Lane stretches off the asphalt for more than 2 m | 19 (longest 39.18 m, Reiherweg) | 2 (Schneiderhofstraße tunnel) |
| Lane vertices off the asphalt, with junction curves | 116 of 13,291 | 9 of 13,360 |
| Closest pair of signal poles | 0.02 m | 0.55 m |
| Hedge footprints on the asphalt (over 0.01 m²) | 10 of 418 | 0 of 422 |
| Asphalt and flat-verge triangle overlaps | 486 (1.011 m²) | 0 |
| Tree trunks within 0.5 m of the road | 203 of 12,062 | 0 of 11,963 |

### 15.3 Width defaults for the first build

Pick the carriageway width in this order:

1. an explicit carriageway polygon, where one is mapped and fits;
2. a valid metric `width` tag;
3. `lanes` × the lane width below;
4. the class default below.

Use the list above for any stretch without an ALKIS street area. Keep one-way geometry, and use one lane where the tags say so. Use the sidewalk widths below when cutting the ALKIS street area. [OSM width semantics](https://wiki.openstreetmap.org/wiki/Key:width#Width_of_streets) · [Munich sidewalk width reference, p. 24](https://stadt.muenchen.de/dam/jcr%3A2cd6e283-3978-414c-875b-5e18bdab9ec3/VTU-2024-12-17-Abschlussbericht.pdf#page=24)

Prototype estimates in metres. The sidewalk width is per mapped side.

| `highway` | Carriageway or path | Per lane | Sidewalk, if present |
|---|---:|---:|---:|
| primary / secondary | 6.5 | 3.25 | 2.5 |
| tertiary | 6.0 | 3.0 | 2.0 |
| unclassified / residential | 5.4 | 2.7 | 1.8 |
| living_street | 4.5 shared | 2.7 | 1.8 if explicitly mapped |
| service | 3.5 | 3.0 | 1.5 if explicitly mapped |
| service=driveway | 3.0, optional | 3.0 | 1.5 if explicitly mapped |
| track | 3.0 | — | — |
| path / footway / steps | 1.5 / 1.8 / 1.5 | — | — |
| cycleway | 2.0 | — | — |
| bus_stop / pedestrian area | the mapped footprint | — | — |

### 15.4 Build recipe (first version)

Use this recipe for OSM fallback stretches and for mesh output. Use [the ALKIS rules](tech.md#b24-road-surfaces-and-ground-contact-req-017-req-032) when a street area covers the stretch.

The approach follows open road builders: OSM2World builds roads from lane and width tags, adds separate kerb and sidewalk strips, and cuts junctions from the adjacent road edges. Streets GL sorts the arms of a junction, intersects neighbouring side edges and trims the arms against a junction polygon. [OSM2World road module](https://github.com/tordanik/OSM2World/blob/8a1c17e6a25f5238ca532c9460f69401151b4fd7/core/src/main/java/org/osm2world/world/modules/RoadModule.java#L1042) · [OSM2World junctions](https://github.com/tordanik/OSM2World/blob/8a1c17e6a25f5238ca532c9460f69401151b4fd7/core/src/main/java/org/osm2world/world/network/NetworkCalculator.java#L229) · [Streets GL intersection builder](https://github.com/StrandedKitty/streets-gl/blob/2412c8ea85ea221356f0fe103e7a412743224120/src/lib/road-graph/IntersectionPolygonBuilder.ts#L128)

**Tooling:** Python 3.14 with Shapely 2.2.0, which the project already pins (BSD-3-Clause). It has every operation needed for offline GLB building. Clipper2 would add a native library and PostGIS a database, so neither is needed. [Shapely](https://pypi.org/project/shapely/) · [Clipper2 2.0.1](https://github.com/AngusJohnson/Clipper2/releases/tag/Clipper2_2.0.1) · [PostGIS 3.7.0](https://postgis.net/2026/10/PostGIS-3.7.0/)

1. **Sidewalks and kerbs.**
   - Keep a separately mapped sidewalk where it is, even when it runs behind a verge.
   - Add attached strips only on sides where `sidewalk:left/right/both` is positive. Respect `no` and `separate`. Resolve left and right in the original way direction.
   - Put a **0.12 m** grey concrete kerb where a raised sidewalk meets the road. Use tagged kerb heights where they exist and lower the kerb at mapped lowered or flush crossings.
   - Paint crossing stripes only where the markings tags say so.
2. **Junctions.**
   - Build same-level junctions at shared OSM nodes. Buffer each arm by half its width with flat caps.
   - Sort the arms by bearing, join neighbouring offsets into a local fill, and bevel sharp corners above a mitre limit of **2**.
   - Union the arm and junction polygons per level on a **0.01 m** grid. Handle bridges and tunnels separately.
   - Subtract the carriageway from the sidewalk strips. Make kerb faces only along shared edges.
   - Keep valid polygon holes and triangulate with constrained Delaunay. Build across a tile margin and clip last, so that seams share vertices.
   - [Shapely buffer](https://shapely.readthedocs.io/en/stable/reference/shapely.buffer.html) · [Precision-grid union](https://shapely.readthedocs.io/en/stable/reference/shapely.union_all.html) · [Constrained triangulation](https://shapely.readthedocs.io/en/2.2.0/reference/shapely.constrained_delaunay_triangles.html)
3. **Terrain, materials and physics.**
   - Use the existing local coordinates and terrain heights. Split long road triangles so they follow the terrain.
   - Use the road and sidewalk polygons for the ground mask, so ground materials and verge edges agree.
   - Lift the road mesh slightly and use polygon offset against z-fighting.
   - Share one surface height for drawing, walking and car contact, including the raised sidewalk. Test slow kerb mounting.
   - Use world-space UVs in metres with CC0 asphalt, paving and concrete textures. [Asphalt](https://polyhaven.com/a/clean_asphalt) · [Paving](https://polyhaven.com/a/concrete_pavement) · [Concrete](https://polyhaven.com/a/concrete_floor_02) · [CC0 licence](https://polyhaven.com/license)
   - Keep OSM-derived files (ODbL) apart from LDBV-only files (CC BY 4.0), each with its own credit.
4. **Check scenes.** Compare each with the source map and DOP40: a residential T-junction, a skew junction, a width change, a mapped crossing, a detached sidewalk and a tile seam.
   - It is done when the asphalt is continuous, no sidewalk appears twice, all triangles are valid and the collision heights match the drawn heights.

### 15.5 Street objects in the download query

Read from [tools/fetch_osm.py](../tools/fetch_osm.py) on 2026-12-15, before REQ-018. Today the query fetches both lists below, and also crossings, traffic lights, kerbs, traffic signs and `area:highway`.

What the query fetched on that day:

- all ways with `highway`, so the **3** bus-stop ways in [§15.1](#151-osm-road-tags-in-the-slice) are in the extract;
- all ways with `amenity`;
- ways with `barrier=hedge` only;
- nodes with `amenity` **only when they have a `name`**, so most benches, bins, bicycle parking and post boxes are missing.

What REQ-018 added:

| Selector | Element types |
|---|---|
| `highway=street_lamp` | nodes |
| `highway=bus_stop` | nodes (ways are already fetched) |
| `amenity=bench`, `amenity=waste_basket`, `amenity=bicycle_parking`, `amenity=post_box` | nodes, with or without a name |
| `barrier=*` | nodes and ways |

- The count of each type in the circle is **to be measured** (not verified) with a live Overpass query, independent of our download query, the same way as in [§15.1](#151-osm-road-tags-in-the-slice). Record it here; REQ-018 uses it to decide which types must have a count above 0.
- It is done when a fresh download holds each type and the REQ-018 count check passes.

**Not verified in this research:** site-specific dimensions, real junction shapes, texture look and vehicle behaviour.

---

## 16. Facade imagery and data for houses (D-010)

Researched on 2026-12-15 for the slice in [§14](#14-focus-slice-turnerschule-1-km-radius-measured). The decision is [D-010](decisions.md#d-010-procedural-facades-with-cc0-materials-and-per-building-data).

**Short answer:**

- Use procedural facades with CC0 materials on the real LoD2 geometry, plus measured roof colours.
- Open street photos may fill gaps for selected buildings, with the licence recorded per photo.
- **Google Street View, Apple Look Around and Bing Streetside are not allowed.** Their terms forbid the reuse this game needs.

### 16.1 Commercial street imagery: not allowed

| Source | Reuse or derived game data? |
|---|---|
| Google Street View / Maps Platform | **No.** The Street View rules forbid screenshots, offline copies and "Creating data from Street View images, such as digitizing or tracing information from the imagery". Maps Platform EEA §3.3.2(c): "Customer will not create content based on Google Maps Content", which expressly includes tracing building outlines from Street View. [Maps end-user terms](https://www.google.com/help/terms_maps/) · [Street View permissions](https://about.google/brand-resource-center/products-and-services/geo-guidelines/) · [Maps Platform EEA terms](https://cloud.google.com/terms/maps-platform/eea) |
| Apple Look Around | **No.** Apple Maps §1.3(iii) forbids to "create derivative works, copy, or modify any portion of the Service". §1.3(vi) forbids to "copy, extract, scrape or reutilize any portion of the Service", including building databases from it. [Apple Maps terms](https://www.apple.com/legal/internet-services/maps/terms-en.html) |
| Bing Streetside | **No** under the standard terms. Bing Maps API §2(c) forbids "tracing or extracting features from Microsoft's maps, including imagery, to create a new work". End-user §3(b) needs prior written approval to copy, distribute or make derivatives. [Bing Maps API terms](https://www.bingmapsportal.com/terms) · [Bing Maps end-user terms](https://www.bingmapsportal.com/terms/EndUserTerms) |

### 16.2 Open street photos

| Source | Photo textures and building attributes |
|---|---|
| Mapillary | Most contributor images are CC BY-SA 4.0 (§3b). Check per-image exceptions and the §11 branding and credit rules. Mapillary expressly allows publishing extracted building descriptions through OSM, or under ODbL in a public dataset. The Graph API needs a token: an unauthenticated search around 48.1121 N, 11.6952 E returned HTTP 500 (OAuth error 190). The image count in the 1 km circle is **not verified**. [Terms](https://www.mapillary.com/terms) · [API authentication](https://www.mapillary.com/developer/api-documentation#authentication) · [Derived metadata terms](https://help.mapillary.com/hc/en-us/articles/115001777705-OpenStreetMap-compatibility) |
| Panoramax | Licences vary by instance and image. IGN uses Licence Ouverte 2.0 (adaptation allowed with credit and the source update date). OSM France photos are CC BY-SA 4.0; extracted non-photo data may be published under Licence Ouverte 2.0, CC BY 4.0 or ODbL 1.0. The public federated STAC search returned nearby photos. Full coverage and usable facade views are **not verified**. [Federated licence rules](https://docs.panoramax.fr/federated-catalog/) · [IGN terms](https://panoramax.ign.fr/terms-of-service) · [Licence Ouverte terms](https://www.data.gouv.fr/pages/legal/licences/etalab-2-0) · [Search API](https://docs.panoramax.fr/federated-catalog/overview/) |
| KartaView | Street photos and 3D data are CC BY-SA 4.0 (§4). Credit Grab and the contributors. The public API supports location searches. Apply the source terms to any bulk attribute extraction. [KartaView terms](https://kartaview.org/terms) · [API FAQ](https://kartaview.org/doc/faq) |
| Wikimedia Commons | Check the licence of each file ([§8](#8-photos-street-level-imagery-lore)). Prefer CC0 or public domain for textures, or CC BY with credit. For BY-SA, follow the version on the file. Bulk attribute extraction needs separate licence and database checks. [Commons reuse terms](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia) |

### 16.3 Licence rules for photo textures

- A crop, a rectified photo or a baked photo texture keeps the obligations of the source licence.
- Ship a BY-SA texture under its own asset licence, with source, author and changes.
- Creative Commons approves a one-way route from BY-SA 4.0 adaptations to GPLv3. GPL-3.0-or-later can cover the game code on its own.
- A storey count observed by hand, or one representative wall colour, generally records a fact. Systematic extraction can still trigger platform terms and database rights.
- [CC compatible licences](https://creativecommons.org/compatible-licenses/) · [CC BY-SA 4.0 §§3–4](https://creativecommons.org/licenses/by-sa/4.0/legalcode.en) · [German Copyright Act §87b](https://www.gesetze-im-internet.de/urhg/__87b.html)

### 16.4 Official geodata for facades

| Dataset | Access, licence and format |
|---|---|
| LDBV LoD2 and orthophotos | Open, CC BY 4.0. LoD2 is CityGML in 2 km tiles ([§4.1](#41-lod2-3d-building-models-citygml-10-)). All four slice tiles have **zero** appearance or texture elements. LDBV lists LoD2 only; its leaflet puts LoD3 outside the Bavarian survey products. DOP40 and DOP20 are RGB GeoTIFF at 40 and 20 cm per pixel ([§4.5](#45-orthophotos-dop20--dop40-)). [LoD2](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=lod2) · [LoD3 product note](https://www.ldbv.bayern.de/mam/ldbv/dateien/faltblatt_geb%C3%A4udemodelle.pdf#page=1) · [DOP40](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=dop40) · [DOP20](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=dop20rgb) · [Bavaria terms](https://geodaten.bayern.de/odd/m/3/html/nutzungsbedingungen.html) |
| LDBV DOM-Mesh | Open, CC BY 4.0. A textured 2.5D surface mesh in SLPK/I3S from straight-down photos ([§4.6](#46-dom-mesh-textured-25d-mesh-slpk)). LDBV documents smeared facades and 50–200 GB per flight lot. [DOM-Mesh product](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=dommesh) · [Technical notes](https://www.geodaten.bayern.de/odd/m/3/html/datenhinweise/datenhinweise_dommesh.html) |
| Munich oblique photos and 3D mesh | The city flight report lists 5 cm oblique RGB photos (TIFF + TFW) and a textured mesh (Cesium, SLPK, OBJ). A public download, an open reuse licence and a public textured LoD2/LoD3 are **not verified**. Ordered city data needs a separate agreement for external use beyond the listed allowances (§3.4). The city's 20 cm orthophoto is a separate open WMS under dl-de/by-2-0. [Flight report §§3.1 and 3.6](https://www.connectedurbantwins.de/app/uploads/2025/12/CUT_Befliegung_Endbericht_1.0.pdf#page=8) · [Municipal terms](https://stadt.muenchen.de/dam/jcr:f522585c-757e-4f6c-a434-08acbd49d01b/20240416_Nutzungsbedingungen.pdf#page=1) · [Open WMS licence record](https://opendata.muenchen.de/dataset/luftbild) |

### 16.5 OSM appearance tags in the slice

Counted in the existing OSM extract ([§3.2](#32-our-extract-verified)), snapshot 2026-12-14. A feature counts if its centroid lies within 1,000 m of E 700606, N 5332274 (EPSG:25832). A building has `building=*` other than `no`. The last column adds 26 features that are tagged only as building parts. These are OSM features **before** matching to LoD2.

| Tag | 3,728 OSM buildings | With parts, 3,754 features |
|---|---:|---:|
| `building:colour` | 340 | 340 |
| `roof:colour` | 626 | 627 |
| `roof:material` | 11 | 11 |
| `building:material` | 6 | 6 |
| `building:levels` | 1,920 | 1,941 |
| `roof:shape` | 1,987 | 2,002 |

### 16.6 Facade recipe

1. **Shape and height** come from LoD2.
2. **Walls:** generate plaster, windows and trim with deterministic variation and tileable CC0 materials. Use OSM facade colour, material and storeys where a footprint matches reliably. Keep OSM `roof:shape` as a fallback for missing geometry, and use a tagged roof material where one exists. [CC0 legal code](https://creativecommons.org/publicdomain/zero/1.0/legalcode.en) · [Poly Haven asset licence](https://polyhaven.com/license)
3. **Roof colour:** take the median DOP40 colour inside each roof polygon, away from the edges. If the sample is poor, fall back to a valid OSM `roof:colour`, then to the procedural palette. Credit the Bayerische Vermessungsverwaltung, link CC BY 4.0 and mark the change. [Bavaria terms](https://geodaten.bayern.de/odd/m/3/html/nutzungsbedingungen.html)
4. **Open photos (optional):** add a flat colour or a storey count from a licensed open photo only where it makes a landmark recognisable. Record the photo, the credit and the licence with each observation.
5. **Publishing:** publish OSM-derived data under ODbL, with credit and a link to the derived database or the full changes. Keep independently sourced appearance data on its own terms. List all asset and data licences on the sources page (REQ-009). [OSM licence and attribution](https://www.openstreetmap.org/copyright) · [ODbL §§4.3–4.6](https://opendatacommons.org/licenses/odbl/1-0/)

## 17. Source facts for per-building appearance

The 14 December 2026 OSM extract contains 3,728 building features in the
Turnerschule circle before alignment with LoD2. Of these, 340 have
`building:colour`, 1,920 have `building:levels`, 6 have
`building:material`, 626 have `roof:colour` and 11 have `roof:material`.
See [the count method and building-part totals](#165-osm-appearance-tags-in-the-slice)
and the [OSM building tag reference](https://wiki.openstreetmap.org/wiki/Key:building).

The four local LoD2 tiles contain geometry and have no appearance elements.
DOP40 provides georeferenced RGB pixels at 0.4 m resolution. The Bavarian
Surveying Administration publishes both datasets under CC BY 4.0.
[LoD2](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=lod2) ·
[DOP40](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=dop40) ·
[Bavarian open-data terms](https://geodaten.bayern.de/odd/m/3/html/nutzungsbedingungen.html)

The OSM extract is covered by ODbL 1.0. OSM's attribution guidelines require a
credit and licence link in a distributed derivative database.
[OSM attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines) ·
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
