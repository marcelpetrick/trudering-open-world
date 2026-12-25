# Article bullet points

Ten talking points for an article about the project, as of v0.5.1 (2026-12-15).
Several points are old now: the [README](../README.md) says what the game can do today.
Pair them with the screenshots in [timeline.md](timeline.md).

1. **The idea: your own neighbourhood as a playable open world.**
   A 3D browser game of Munich Trudering and Waldtrudering, with real streets, real houses and real trees.
   You walk around, get into a red car and drive. The name is "Trudering open world".
   Describe it as an "open-world sandbox" or a "drive-and-explore game".
   Do not compare it to trademarked game titles.

2. **Inspired by the Kudowa-Zdrój project.**
   A hobbyist with no game background turned a Polish hometown into a 3D game in about three weeks of spare time, with AI coding agents and open geodata
   ([blog post](https://quesma.com/blog/i-talked-my-hometown-into-a-3d-game-with-an-old-echo-dot/)).
   We took the idea, not the code. That code has no licence, so this is a strict clean-room rebuild:
   no code, models, textures or tuning values, only public facts and general techniques.

3. **A fixed anchor: a 1 km circle around the Turnerschule.**
   Turnerstraße 46 is the centre. The circle holds 7,343 buildings and 12,062 single trees, each with its real height.
   A small, fixed area lets us measure everything, test against it and judge quality honestly before going bigger.

4. **All data is open and official.**
   - Bavarian Surveying Administration (LDBV), CC BY 4.0: LoD2 3D buildings with real roof shapes, DGM1 terrain (1 m), DOP40 aerial photos as the ground texture, and the single-tree dataset (Einzelbäume).
   - OpenStreetMap (ODbL): roads, paths, street names, hedges and points of interest.
   - Roof colours are sampled from the aerial photo. An in-game "Sources" button credits every dataset.

5. **How it is built.**
   A Python 3.14 pipeline turns the heavy geodata offline into compact, compressed 3D files.
   The browser loads only the finished world and renders it with three.js.
   It is a static web app on GitHub Pages: no server, no install, just a link.

6. **Developed like a real product, even as a toy.**
   Requirements with IDs and acceptance criteria, recorded owner decisions with reasons, unit, integration and end-to-end browser tests, a 99 % line-coverage gate, and one local pipeline script that CI runs too.
   Conventional Commits, releases only from version tags, with checksums, an SBOM and a changelog.
   Subagents do small tasks, and every change is reviewed in a fresh context. Licence: GPL-3.0-or-later.

7. **Fast, visible progress.**
   - v0.1.41: a rough fly-over of the real world.
   - v0.2.18: a walking pedestrian who collides with walls and tree trunks.
   - v0.4.0: a drivable car.
   - v0.5.0: a jointed walker with planted feet, walk, run and idle gaits, and eased turns.

   All of this happened in about a day and a half. The four screenshots make a good "evolution" strip.

8. **Small details that add life.**
   Trees sway in the wind and have three levels of detail. Munich's blue-and-white street-name signs stand at the corners.
   All sound is procedural: engine revs, gear shifts, brake squeal and footsteps are made live in the browser, without a single sound file.

9. **Next challenge: any starting point, not just one.**
   The pipeline already takes a centre and a radius.
   - All of Bavaria: the LDBV data covers the whole state under the same licence, so a new start point is mostly a pipeline rerun.
   - Other German states: many publish open LoD2 data too. Check each state before claiming it.
   - Worldwide: fall back to OpenStreetMap outlines with tagged heights and levels, plus global terrain.

   The open questions are streaming tiles while the player moves, and keeping download size and frame rate sane.
   A good hook: "Where should I drop you?"

10. **Honest status: early, rough in places, lots of potential.**
    The graphics are a first pass. Still missing: NPCs (pedestrians and lane-following traffic are a planned requirement), the two cat companions (a chubby red one and a skinny white one), car damage and respawn, a speed camera that flashes above 50 km/h, and phone polish.
    Closing line: it is open source, so anyone can follow along, and maybe build their own neighbourhood next.

## Links and credits for the article

- Live game: <https://marcelpetrick.github.io/trudering-open-world/>
- Repository: <https://github.com/marcelpetrick/trudering-open-world>
- Put this credit under every screenshot that shows the aerial photo:
  "Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, verändert".
  Add "© OpenStreetMap contributors (ODbL)" when roads or street names are visible.
