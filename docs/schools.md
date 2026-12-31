# The three schools: photo, map and game

This page compares the grounds of the three schools with the aerial photo and with the map. It says what the game had before, what it has now, and what stays open. The owner asked for it in [CR-09](change-requests-2026-12-26.md); the requirement is [REQ-089](requirements.md#requirements).

**Result.** The houses, the streets and the Sportplatz at Feldbergstraße were right. The gates in the fences were closed, one hoop and two goals stood in the wrong place, and the yards had no sports areas and no play equipment. All of this is corrected. What nobody can see on the photo is in the list [What stays open](#what-stays-open).

## Sources

| Source | State | Used for |
|---|---|---|
| Aerial photo DOP40, one pixel is 0.4 m | flown on 2024-08-24 | goals, hoops, nets, mats, play equipment, sand without an outline in the map |
| OpenStreetMap | extract of 2026-12-14, 13:24:36 UTC | outlines of courts, lanes and playgrounds, fences, gates |
| Official land use (ALKIS) | 2026-11-15 | the limits of the school grounds, only in the survey |

The survey looked at the photo by eye. Every place, size and count of the game on this page was compared with the shipped files in [web/public/world/turnerschule](../web/public/world/turnerschule/) on 2026-12-27.

## How to read the tables

- A place is x, z in metres: x grows to the east, z grows to the south. The start of the game is near 0, 0.
- **In the photo** and **In the map** say what each source shows. A dash means: the source does not show it, or the survey notes nothing.
- **In the game** says what is there now. *New* means: the game did not have it before. *As before* means: it was right.
- "Way" and "node" are the numbers of the thing in OpenStreetMap.

## Rules for all three schools

- **Gates.** A gate of the map opens the fence. Its width comes from the map; without one it is 3 m. The leaves stand open. A gate that the map calls locked stays closed. In the whole world 23 fences have 30 openings, and 3 hedges have 4.
- **Fences.** The look comes from the map where it names the type, else from a rule. A fence without a height in the map is 1 m high. A whole fence stops everybody on foot, and falls at a small bump of a car (REQ-059, [A-7](requirements.md#assumptions-to-confirm)).
- **Nets.** The photo shows seven nets. It does not show their height; 4 m is a guess ([A-89](requirements.md#assumptions-to-confirm)).
- **Loading.** Each yard has its own small file. The game loads it within 750 m and draws it within 600 m.

## Turnerschule (Turnerstraße 46)

**Before:** closed fences with a look by chance, and the photo on the ground. There was no goal, no play equipment and no court.

| Thing | Place (x, z) | In the photo | In the map | In the game |
|---|---|---|---|---|
| Houses and streets | – | yes | yes | as before |
| Entrance | -33.6, -54.2 | – | no entrance | as before, set by hand |
| Gate in the south | 78.6, 192.7 | – | node 12795236744, 4 m, metal | new: open, 4 m |
| Gate for people at Turnerstraße | -66.7, -89.4 | – | node 2297694383, 2 m | new: open, 2 m |
| Gate at Turnerstraße | -55.0, -99.0 | – | node 2297694386, 3.6 m | new: open, 3.6 m |
| Gate in the north | -32.5, -123.6 | – | node 12802489095, no width | new: open, 3 m |
| Gate in the north-east | 22.7, -66.1 | – | node 12795236736, no width | new: open, 3 m |
| Two more gates | -75.0, -75.6 and -114.9, -55.4 | – | nodes 12802388853 and 12795236730 | as before: the fence has a gap there |
| Wooden fence | around the grounds | – | ways 1382046940, 1382789616 and 1382789619, `paling` | new look: pickets, 1 m high |
| Tartan court | 59.9, 70.7 | red court, a part under trees | way 48920300, 1,092 m² | new: red court without lines |
| Running lane | 73.7, 63.2 | red strip | way 220680657, 6 m wide | new: red lane without lines |
| Long jump pit | 50.1, 45.4 | under a green cover | way 1382053200, 7 × 7 m | new: sand |
| Net south of the court | 64.5, 95.5 to 83.6, 79.6 | yes | – | new: 25 m long |
| Two goals on the meadow | 97.2, 107.6 and 49.5, 147.7 | yes, 5 m wide | only the pitch, way 48920299, larger than on the photo | new: they face each other, 62 m apart; no lines |
| Large playground | 11.2, 40.0 | soil and sand, mostly under trees | way 1382046948, 407 m² | new: sand |
| Its equipment | 11.2, 44.7 and 9.0, 39.0 | unsure, trees hide it | climbing frame, no place | new: climbing frame and beam |
| Small playground | -64.4, 10.0 | unsure: a ring at -67.4, 1.4 | way 1382046951, 12 m² | new: sand and climbing frame, as in the map |
| Beam | -52.5, 13.0 | unsure: a line in bare soil | – | new: beam |

| Before | Now |
|---|---|
| [![The south side of the Turnerschule from the street before: a closed wall of brown boards](img/schools/turner-foot-before.webp)](img/schools/turner-foot-before.webp) | [![The same place now: a fence of pickets with an open gate 4 m wide, and a goal on the meadow behind it](img/schools/turner-foot-after.webp)](img/schools/turner-foot-after.webp) |
| [![The meadow of the Turnerschule from above before: a pale red area at the trees and an empty meadow](img/schools/turner-above-before.webp)](img/schools/turner-above-before.webp) | [![The same view now: a red court with a net and a running lane, and two white goals on the meadow](img/schools/turner-above-after.webp)](img/schools/turner-above-after.webp) |

## Markgrafenschule (Markgrafenstraße 33)

**Before:** a closed fence beside the large court, and the photo on the ground. There was no goal, no hoop and no playground.

| Thing | Place (x, z) | In the photo | In the map | In the game |
|---|---|---|---|---|
| Houses, streets and lamps | – | yes | yes | as before |
| Entrance | -1455.2, 425.8 | – | no entrance | as before, set by hand |
| North gate of the large court | -1536.0, 253.5 | – | node 7391608886, no width | new: open, 3 m |
| South gate of the large court | -1439.5, 379.2 | – | node 7391608887, no width | new: open, 3 m |
| Fence of the large court | in two pieces, 226 m and 9 m | – | way 1297453383, no type | as before, now with the gates |
| Large court | -1444.4, 324.9 | red tartan | way 1297453382, 3,247 m² | new: red court |
| Handball court on it | -1433, 341 | lines | – | new: lines of 40 × 20 m |
| Two handball goals | -1445.6, 325.5 and -1420.4, 356.5 | yes | – | new: 3 m wide, 40 m apart |
| Four hoops | -1422.5, 333.5 and -1444.5, 349.0; -1451.5, 324.0 and -1470.0, 301.5 | yes | – | new: two pairs, 27 m and 29 m apart |
| Net on the large court | -1475.2, 304.9 to -1463.4, 295.8 | yes | – | new: 15 m long |
| Second court | -1385.1, 393.4 | red tartan | way 172263647, 579 m² | new: red court |
| Two hoops on it | -1378.0, 383.5 and -1395.5, 401.5 | yes | – | new: 25 m apart |
| Net beside it | -1391, 410 to -1370, 390 | yes | – | new: 29 m long |
| Long jump | -1378.2, 377.5 and -1374.5, 373.8 | pit under a green cover | ways 1297453381 and 220676307 | new: red run-up and sand |
| Sprint lanes | -1341.8, 404.8 | red strip | way 172263648, 65 × 5 m | new: four lanes of 1.22 m; the lines are less sure |
| Playground of the school | -1378.5, 482.7 | sand with equipment | – | new: 214 m² of sand |
| Its equipment | -1379.0, 483.5 | yes, the direction is unsure | – | new: tower with a slide |
| Playground in the park | -1418.1, 299.8 and -1410.4, 314.1 | sand in two parts | way 25852064, one area of 629 m² | new: sand of 248 m² and 218 m², as on the photo |
| Its equipment | -1423.0, 295.0; -1412.0, 313.0; -1407.5, 314.5 | yes | climbing frame and slide, no place | new: tower with a slide, two climbing frames |

| Before | Now |
|---|---|
| [![The park beside the Markgrafenschule before: bare pale ground without equipment](img/schools/markgraf-foot-before.webp)](img/schools/markgraf-foot-before.webp) | [![The same place now: two areas of sand with a climbing frame and a tower with a slide](img/schools/markgraf-foot-after.webp)](img/schools/markgraf-foot-after.webp) |
| [![The Markgrafenschule from above before: pale red areas without lines](img/schools/markgraf-above-before.webp)](img/schools/markgraf-above-before.webp) | [![The same view now: two red courts, one with handball lines, sprint lanes, nets, and a tower on the playground of the school](img/schools/markgraf-above-after.webp)](img/schools/markgraf-above-after.webp) |

## Feldbergschule (Feldbergstraße 85) with the Sportplatz

**Before:** the Sportplatz was complete. Beside the school one hoop and two goals stood in the wrong place. The meadow and the inner yard were empty.

| Thing | Place (x, z) | In the photo | In the map | In the game |
|---|---|---|---|---|
| Sportplatz: outline, way in and limits | middle at -2139, -380 | yes | pitches, track and one fence | as before: pitches, track, court, 8 masts, high fence with open gates |
| Houses of the school | – | yes | yes | as before |
| Entrance | -1970.6, -518.3 | – | – | as before, set by hand |
| Hoop west of the school | -2133.6, -620.5 | yes, at the long north side | way 799417941, one hoop, no place | moved by 8.8 m and turned by 90° |
| North goal beside it | -2139.5, -608.5 | yes | only the pitch, way 903087571 | moved by 1.2 m |
| South goal | -2150.3, -581.0 | yes | only the pitch | moved by 2.4 m |
| Two nets behind these goals | -2146.7, -611.6 to -2130.0, -605.1; -2158.5, -580.8 to -2142.0, -574.4 | yes | – | new: 18 m long each |
| Two nets between the pitches with artificial turf | -2174.1, -438.6 to -2111.3, -415.0; -2210.7, -346.0 to -2148.2, -322.9 | yes, from mast to mast | – | new: 67 m long each; they end beside the west fence, up to 1.5 m before the mast |
| Mats of the high jump | -2111, -340 and -2076, -332 | blue, and white under a cover; the direction is unsure | – | new: 9 × 7 m blue, 7 × 5 m white |
| Two goals on the meadow of the school | -2080.1, -677.0 and -2004.2, -648.4 | yes, large | no pitch | new: 7.32 m wide, 81 m apart; no lines |
| Sand with a climbing rock | -1996.6, -643.0 | yes | – | new: 89 m² of sand; a climbing frame stands for the rock |
| Two play areas in the inner yard | -2063.2, -521.3 and -2047.9, -514.7 | yes, a part under trees | – | new: sand of 41 m² and 71 m², with a climbing frame and a beam |
| Three table tennis tables | -2022.0, -512.0; -2018.5, -510.4; -2015.0, -508.8 | **not confirmed**: paving at two places, a tree at the third | – | as before, because [REQ-069](requirements.md#requirements) asks for tables |

| Before | Now |
|---|---|
| [![The asphalt pitches west of the Feldbergschule before: the hoop stands at the far short side](img/schools/feldberg-foot-before.webp)](img/schools/feldberg-foot-before.webp) | [![The same place now: the hoop stands at the long north side on the right, and a high net hangs behind the goal](img/schools/feldberg-foot-after.webp)](img/schools/feldberg-foot-after.webp) |
| [![The meadow of the Feldbergschule from above before: a pale patch and the outline of a goal, both only on the ground](img/schools/feldberg-above-before.webp)](img/schools/feldberg-above-before.webp) | [![The same view now: a white goal with a net, and a climbing frame on the sand](img/schools/feldberg-above-after.webp)](img/schools/feldberg-above-after.webp) |

## What stays open

No newer photo and no visit is planned ([A-89](requirements.md#assumptions-to-confirm)). Somebody who knows the places can settle these points.

| Where | What is open | Why |
|---|---|---|
| Turnerschule | the equipment of both playgrounds, and the beam at -52.5, 13.0 | trees hide it; for the small playground the photo and the map differ |
| Turnerschule | the south third of the meadow | trees hide it |
| Turnerschule | things at 74, 84.5; 28, 122; 52.5, 115.4 | the photo shows a frame, a platform and a ring of stones, but not what they are; nothing is placed |
| Turnerschule | a tree in the gate at -32.5, -123.6, 1 m from its middle, and one beside the gate at 78.6, 192.7 | the trees come from the survey of the trees; a car gets through beside them |
| Turnerschule | the 2 m gate at -66.7, -89.4 | it is for people: another mapped fence stands 5 m from it |
| Markgrafenschule | the grass pitch, way 111408110 | the photo shows only worn grass at -1382.5, 413.5 and -1347, 451 and no goal; nothing is placed |
| Markgrafenschule | things at -1477, 297 and -1400.3, 463.4 | the shape is not clear; nothing is placed |
| Markgrafenschule | the gate at -1360.4, 486.3, node 2297652311 | the map has no fence there; no fence is invented |
| Markgrafenschule | the pitch of way 172263642 | the map calls it a building, too, and a house stands on 589 of its 649 m²; no pitch is drawn |
| Feldbergschule | the gates at -1985.7, -555.6; -1942.7, -519.9; -1966.6, -472.1 | the map has no fence there, and trees hide the limit; no fence is invented |
| Feldbergschule | the three table tennis tables | see the table above |
| Feldbergschule | the slab at -2048, -455 and the pond at -2086, -537 | no model; they show only in the photo on the ground |
| all three | painted lines for practice on the yards, and sheds | no model; they show only in the photo on the ground |
| all three | the height of the nets, and of each fence without a height in the map | a photo from above does not show it |
| the game | a car that breaks a mat sinks into it for the eye (seen on 2026-12-27) | the cause is in the code of the game, not in the map |

## How to check it

1. Compare the shipped map with the numbers of the survey:

   ```sh
   .venv/bin/python -m pytest tests/pipeline/test_gates.py tests/pipeline/test_yards.py tests/pipeline/test_sports.py tests/pipeline/test_world_acceptance.py
   ```

   All tests pass. The [last file](../tests/pipeline/test_world_acceptance.py) holds the places of the goals, hoops, nets, equipment and gates, and allows 5 cm for the equipment.
2. Check that a car gets through the gates, and that the fence beside a gate falls at its bump:

   ```sh
   npx vitest run tests/unit/street tests/unit/sport tests/unit/guard/worldFiles.real.test.ts
   ```

   All tests pass. The [test on the shipped map](../tests/unit/street/breakables.real.test.ts) drives at 10 km/h through six gates of the Turnerschule and the Markgrafenschule, both ways.
3. Walk and drive in the browser:

   ```sh
   npm run build && npx playwright test --project=scenes tests/e2e/scenes/gates.spec.ts tests/e2e/scenes/school.spec.ts
   ```

   All tests pass: [the south gate of the Turnerschule](../tests/e2e/scenes/gates.spec.ts) and [a gate of the Sportplatz](../tests/e2e/scenes/school.spec.ts).
4. Look for yourself. Open the game with one of these endings of the address. You see the picture *Now* of the same name.

   | Picture | Ending of the address |
   |---|---|
   | Turnerschule on foot | `?view=84,16.4,200,70,15.5,181` |
   | Turnerschule from above | `?view=65,95,230,45,14,85` |
   | Markgrafenschule on foot | `?view=-1396,15.3,322,-1420,14,300` |
   | Markgrafenschule from above | `?view=-1345,105,580,-1420,12,360` |
   | Feldbergschule on foot | `?view=-2122,9,-600,-2138,7,-614` |

How the pipeline builds the yards is in [tech.md B34a](tech.md#b34a-the-sports-ground-and-the-school-req-069).

*The pictures show the game. The ground in them is made from the aerial photo: Bayerische Vermessungsverwaltung (LDBV), CC BY 4.0, changed. Map data © OpenStreetMap contributors, ODbL ([sources and licences](assets.md#pictures-and-videos-in-this-repository)).*
