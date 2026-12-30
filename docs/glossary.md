# Glossary

Terms and data sources used in this project, in plain words. Each entry says what the term means and how the game uses it.

## ALKIS

**ALKIS** is the official German land register map. In Bavaria the Bavarian survey office keeps it (Bayerische Vermessungsverwaltung, often called the "Landesvermessungsamt"). The name stands for _Amtliches Liegenschaftskatasterinformationssystem_, roughly "official real-estate cadastre information system".

- **What it holds:** every parcel of land in the state, with its exact outline and what it is used for.
- **Actual use:** the use layer is called _Tatsächliche Nutzung_ (TN). Each parcel has a use class, such as housing, forest or street traffic (_Straßenverkehr_, class 42001).
- **How the game uses it:** the street-traffic parcels give the real outline of each street and junction ([REQ-032](requirements.md#requirements), [D-022](decisions.md#decisions)).
- **Licence:** open data under CC BY 4.0. The game credits it in the Sources dialog as "Bayerische Vermessungsverwaltung, verändert".
- **Size:** for the Trudering area, two district downloads of about 25 MB, with 134 street parcels in the first 1 km circle ([research.md §15.2](research.md#152-official-street-areas-alkis-tatsächliche-nutzung)).
- **Limit:** a street parcel covers more than the asphalt. It also holds sidewalks, grass verges and parking strips. So the pipeline caps the carriageway at the real road width from OpenStreetMap (`width`, or lanes × lane width) and turns the rest of the parcel into sidewalk or verge. The first build without this cap paved far too much at Wasserburger Landstraße ([review](reviews/2026-12-16.md)).

## Other terms

| Term | Meaning | Use in the game |
|---|---|---|
| LoD2 | Official 3D building models with standard roof shapes (gable, hip, flat), ridge and eave heights | building and roof shapes ([research.md §4.1](research.md#41-lod2-3d-building-models-citygml-10-)) |
| DOP20 / DOP40 | Official aerial photos (orthophotos) with 0.2 m / 0.4 m pixels | ground texture; roof colours ([REQ-034](requirements.md#requirements)) |
| DGM | Digital terrain model: the height of the bare ground | terrain heights |
| OSM | OpenStreetMap, the free world map made by volunteers (ODbL) | road centre lines, widths, lanes, tags for shops, lamps, benches and more |
| CC0 | "No rights reserved": free to use without credit | wall and roof materials ([D-024](decisions.md#decisions)) |
| LOD | Level of detail: simpler models for things far away | trees: LOD 0 below 30 m, 1 up to 80 m, 2 up to 250 m, impostor beyond; traffic and parked cars: 0 below 20 m, 1 beyond |
| Split picture | One canvas in two parts: red above, blue below | the [race for two](playing.md#race-for-two) |
| Racer | One of the two people of the race for two, red or blue | their car, keys and half have the same colour |
| Arch | A frame over the whole street that a racer has to go through | the start line and the five checkpoints of the race for two |
| Gate | Two posts of a race against the clock; in the code also an arch | [three tracks](playing.md#races) |
| Set of keys | The keys for one player, for red or for blue | [own keys](playing.md#own-keys) |
| Draw call | One request from the game to the graphics card to draw something | the start view has a limit ([D-025](decisions.md#decisions), [today's numbers](perf.md)) |
