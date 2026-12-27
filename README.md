# Trudering open world

[![CI](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/ci.yml/badge.svg)](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/ci.yml)
[![Release and Pages](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/release.yml/badge.svg)](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/marcelpetrick/trudering-open-world)](https://github.com/marcelpetrick/trudering-open-world/releases)
[![License](https://img.shields.io/github/license/marcelpetrick/trudering-open-world)](LICENSE)
[![Play in the browser](https://img.shields.io/badge/play-in%20the%20browser-e4002b?logo=googlechrome&logoColor=white)](https://marcelpetrick.github.io/trudering-open-world/)
[![Line coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmarcelpetrick%2Ftrudering-open-world%2Fbadges%2Flines.json)](docs/testing.md#coverage-gates)
[![Branch coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmarcelpetrick%2Ftrudering-open-world%2Fbadges%2Fbranches.json)](docs/testing.md#coverage-gates)
[![Tests: Vitest, pytest, Playwright](https://img.shields.io/badge/tests-Vitest%20%C2%B7%20pytest%20%C2%B7%20Playwright-6E9F18)](tests/)
[![Last commit](https://img.shields.io/github/last-commit/marcelpetrick/trudering-open-world)](https://github.com/marcelpetrick/trudering-open-world/commits/main)
[![Python 3.14](https://img.shields.io/badge/python-3.14-3776AB?logo=python&logoColor=white)](pyproject.toml)
[![Ruff](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/astral-sh/ruff/main/assets/badge/v2.json)](https://github.com/astral-sh/ruff)
[![Code style: Black](https://img.shields.io/badge/code%20style-black-000000)](https://github.com/psf/black)
[![Engine: three.js](https://img.shields.io/badge/engine-three.js-049EF4?logo=threedotjs&logoColor=white)](docs/decisions.md)
[![Data: OSM + LDBV](https://img.shields.io/badge/data-OpenStreetMap%20%2B%20LDBV-7EBC6F?logo=openstreetmap&logoColor=white)](docs/research.md)

> **TL;DR** Munich-Trudering as a free open-world game in your browser: 17,493 real buildings and 31,102 real trees of thirteen kinds from open geodata. Take two cats past garden hedges and glowing street lamps, or hop into a red hatchback, a buggy or a tank, race through a Blitzer, crash until the doors fly off, repair, explode. Play on desktop or phone.
>
> **[▶ Play now](https://marcelpetrick.github.io/trudering-open-world/)**. No install, no account.

![The red hatchback at 51 km/h on Turnerstraße, a blue estate car on the other lane, with the speedometer and the small map with the route in the corner](docs/img/readme-car.png)

## Highlights

- 🚓 **Police on your tail.** Hit four cars, signs or lamps within 30 seconds, or drive too fast past a speed check, and police cars come with blue lights and a recorded siren: up to four, and up to ten if you ram them. If they stop you, officers get out and beat you up as in a cartoon. [The rules](#controls) say how you get caught and how you escape. Press **O** to turn the chases, the arrest scene or car damage off.
- 🥖 **Run errands against the clock.** Fetch bread from a real bakery nearby, or groceries or medicine, and hurry home on foot, on the pogo stick or by car. [Collect points](#controls) for your list of best results. Twelve car repair shops paint your car in ten colours.
- 🦘 **Pogo stick.** Press **J** on foot and bounce along; hold **Space** for an 8 m leap over the lawn while the cats bound after you.
- 🏠 **Houses with character.** Street-facing front doors, garage doors, brick, clinker, wood and plaster walls, shutters and balconies, and roofs with gutters, chimneys and dormers.
- 🚪 **Go into the houses.** Walk up to a front door and press **E**. The rooms are made at that moment, for every house with a door: homes with stairs, flats, schools, shops, churches and sheds. Sometimes somebody is at home and has something to say. During a chase it is a good place to hide.
- 🧺 **Have a picnic.** Press **P** on foot to lay out tea and biscuits for yourself and the cats, even in the middle of the street.
- 🚦 **Streets with traffic.** Eight types of cars, from the small car to the delivery van and the cream taxi, brake, steer and blink. They stop at red traffic lights and roll on when they turn green. Drivers honk when they have a reason, each type of car with its own horn, and some flash their headlights. Pedestrians dodge approaching cars and shout “Pass doch auf!” or “Six seven!”
- 📸 **Speed checks.** A camera, an officer and a parked police car stand at the edge of a street, at other places in each visit. Pass faster than the limit of the street, 30 or 50 km/h, and the screen flashes red. A ticket shows your speed, and with police chases on the police car starts after you.
- 🐈 **Two cats on foot.** A chubby ginger cat and a skinny white cat follow you past street lamps, bus stops, benches, bins, hedges and fences.
- 🐦‍⬛ **Feed the crows.** Walk to the sports ground beside the Feldbergschule and press **E** to throw peanuts. The crows fly down one after another, peck, squabble and call. Feed them often and they come closer, until one or two walk with you.
- 🏫 **Explore the school yards.** The gates of the three schools stand open, for you and for a car. Inside are courts with goals and hoops, sand, slides, climbing frames and high-jump mats, placed after the [aerial photo and the map](docs/schools.md).
- 🌲 **Thirteen kinds of trees.** Spruce, blue spruce, fir, pine, larch and thuja stand in gardens and the forest, beside beech, oak, lime, birch, maple, chestnut and fruit trees.
- 🌅 **Trudering under an open sky.** Look for sky light on the windows, texture on roofs and ground, and haze beyond the trees. Every house, tree and street matches Trudering today. The world covers 1 km around each of three schools: Turnerschule, Markgrafenschule and Feldbergschule with its sports ground.
- 🛩️ **Toy airplane.** Press **V** and take off in a small yellow plane. Bank between the houses and skim the tree tops, at 79 km/h, or at up to 200 km/h with **Shift**; walls, crowns and the ground stop you softly. Press **V** again to leave it: on foot beside it, or down with a small parachute. Far from your car, tap **S** and it drives up to you.
- 💥 **Send traffic flying.** Ram a traffic car from the side and it takes off, rolls over and lands on its roof, with sparks, glass and panels. A rear hit at a red light piles up the queue. Hold **R** to repair your car.
- 🪧 **Knock over street furniture.** Hit a street sign, traffic light, lamp or bollard: the first hit bends it, the second knocks it flat with sparks, and each hit dents the car. A knocked-out traffic light goes dark.
- 🌳 **Only houses hold.** Drive through fences, and through hedges even at 10 km/h. Flatten benches and bus shelters, or fell any tree at 50 km/h. Slower hits tear its bark until it falls. The gaps stay open until you reload the page.
- 🚗 **Six gears, up to 200 km/h.** Crashes can crumple the bonnet, bend wheels until they dangle, shatter windows and send doors flying off the [red hatchback](docs/img/car-damage.png). A loose bumper drags a trail of sparks over the asphalt. Hold **R** to repair it.
- ⏱️ **A speedometer like in a car.** Watch the needle, the gear, the engine ring and the odometer while you drive; the 50 km/h mark is red. The airplane has a scale of its own, up to 220 km/h. Press **O** to turn it off.
- 🛻 **Buggy or tank instead.** Press **G** to swap the red car for an offroad buggy that jumps over kerbs and climbs banks, or for a 60 t tank that turns on the spot, rolls over trees and fences and presses cars flat. Pick one of ten colours for it, and stripes, hearts or a racing number.
- 🛹 **Jump.** Find the ten wooden ramps on the open ground around the town; one has a slope of earth before it. Take a run, fly about 40 m at 100 km/h, and beat your longest jump.
- 🔊 **Tyres and engine sound.** Feel the car lean in bends and dip under braking. Pull the handbrake with **Space** in a bend, then hold the drift with gas and steering against the slide. Hear a recorded engine pull through the gears, with a real gear lever at each shift, and the tyres change tone as you leave the asphalt. Drive over a lawn and look back: the red car, the buggy and the tank each leave their own tracks, which fade within a minute.
- 🗺️ **Find your way.** The [map in the corner](#controls) turns with you, so the way ahead is up, with an arrow for you and a red mark for your car. Press **N** to hide it. Press **M** for the big map: click a place on it, and both maps show the shortest way there. Each kind of place has a shape of its own, and the bus stops are on it.
- 📱 **Play on a phone.** Steer with the virtual stick, drag to look and pinch to zoom. Use the **Sound** box in touch settings to hear the street or mute it.

![Walking on Turnerstraße behind the red hatchback, a white cat and a ginger cat after you](docs/img/readme-walk.png)

Eight types of cars drive through the streets, from the small car to the delivery van. Come close, and you see the driver and the number plate.

![Traffic on Wasserburger Landstraße: a small red car, a grey delivery van and a white car wait in a row behind the red hatchback at the traffic lights](docs/img/readme-traffic.png)

![On the pogo stick above Turnerstraße, both cats bounding after it](docs/img/readme-pogo.png)

![The yellow toy airplane banking at 77 km/h over the trees and roofs around Turnerstraße, with its dial up to 220 km/h](docs/img/readme-plane.png)

![Under a red and white parachute after leaving the airplane high above the houses of Trudering](docs/img/readme-parachute.png)

![The three vehicles on Turnerstraße with their decals: the red car with white stripes, a yellow buggy with a racing number, and a green tank with hearts](docs/img/readme-vehicles.png)

![After a hit from behind: the bonnet of the red hatchback is folded up, glass and parts lie between the black tyre marks, and people walk by](docs/img/readme-crash.png)

![The green tank with hearts climbs over a cream taxi: the rear half of the taxi is pressed flat, and its driver walks away and says "Mir geht's gut!"](docs/img/readme-squash.png)

![A drift on Heimgartenstraße: the red hatchback stands across the street, with smoke at the rear wheels, black tyre marks on the asphalt and brown tracks on the grass](docs/img/readme-drift.png)

![The red hatchback in the air at 94 km/h after a wooden ramp beside the forest, its shadow on the grass below](docs/img/readme-jump.png)

![A plaster house with shutters, a front door and a step, beside a brick house](docs/img/readme-houses.png)

![In the living room of a house: a green armchair and a sofa, a plant, a table with a book, pictures on the yellow wall and a shelf full of books](docs/img/readme-rooms.png)

![On the red running track of the sports ground beside the Feldbergschule, with a goal and white lines on the turf](docs/img/readme-sports-ground.png)

![Feeding the crows on the sports ground: some fly down, others peck at the peanuts in front of the player and the two cats](docs/img/readme-crows.png)

## Controls

| Key | Walking | Driving | Flying |
|---|---|---|---|
| W S ↑ ↓ | walk forwards and backwards | accelerate, brake and reverse | fly forwards and backwards |
| S (tap) | call your car: it drives up to you; hold S to walk backwards | | |
| A D ← → | step left and right | steer | turn left and right |
| Shift | run; on the pogo stick: bounce faster | | fly faster |
| Mouse drag, wheel | look around, zoom | | look around, zoom |
| Space | on the pogo stick: hold to charge a big jump | handbrake | climb (hold) |
| R (hold) | repair the car within 4 m | repair the car: from 0 to 100 % in 3 s | |
| T | | in the tank: fire a paint shot | drop a balloon |
| X | | | water or paint in the balloons |
| F or Enter | get in (within 4 m of the car, also from the pogo stick) | get out | |
| G | choose the red car, the buggy, the tank, the school bus or the bicycle, and its colour (while it stands) | choose the red car, the buggy, the tank, the school bus or the bicycle, and its colour (while it stands) | choose the red car, the buggy, the tank, the school bus or the bicycle, and its colour (while it stands) |
| J | get on or off the pogo stick | | |
| P | set up or pack away a picnic (gets off the pogo stick first) | | |
| E | accept the offered errand; press it twice within 3 s to stop the running errand; when the errand is done, it closes the result; at a house door you face: go in, or out again; there E is only the door, so step away from it for an errand; on the sports ground: throw peanuts to the crows, unless an errand is offered or done; leave the ground first to stop a running errand | accept the offered errand; press it twice within 3 s to stop the running errand; when the errand is done, it closes the result | press it twice within 3 s to stop the running errand; when the errand is done, it closes the result |
| C | | paint the car at a car repair shop | sink (hold) |
| V | start the toy airplane | start the toy airplane | leave the airplane on foot: beside it on the ground, with a parachute from the air |
| U | sound off and on | sound off and on | sound off and on |
| M | show or hide the big map with the route; a click on it sets your goal | show or hide the big map with the route; a click on it sets your goal | show or hide the big map with the route; a click on it sets your goal |
| H or Esc | show or hide this help | show or hide this help | show or hide this help |
| I | show or hide About: who made the game, the project link and the libraries | show or hide About: who made the game, the project link and the libraries | show or hide About: who made the game, the project link and the libraries |
| O | show or hide the options: language, text size, car damage, police chases, the arrest scene, the turning map, the speedometer and the technical details | show or hide the options: language, text size, car damage, police chases, the arrest scene, the turning map, the speedometer and the technical details | show or hide the options: language, text size, car damage, police chases, the arrest scene, the turning map, the speedometer and the technical details |
| L | show or hide What's new: every release with its date and time | show or hide What's new: every release with its date and time | show or hide What's new: every release with its date and time |
| N | show or hide the map of the streets around you | show or hide the map of the streets around you | show or hide the map of the streets around you |

| Touch | What it does |
|---|---|
| Stick on the left | walk, steer or fly; push it far to run or to fly faster |
| Drag on the right | look around |
| Pinch | zoom |
| Walk buttons | Car (get in), Call car (when the car is farther than 8 m), Fly, Picnic, Pogo |
| Pogo buttons | Jump (hold for a big jump), Walk (get off) |
| Car buttons | Gas, Brake, Handbrake, Exit, Fix (hold to repair), Paint (at a car repair shop) |
| Fly buttons | ▲ and ▼ fly up and down, Walk leaves the airplane on foot |
| Errand button | accept the offered errand; Stop, tapped twice within 3 s, ends the running one |
| Door button | at a house door you face: go in, or out again; it stands in the place of Picnic |
| Feed button | on the sports ground: throw peanuts to the crows; it stands in the place of Pogo |
| Map button | show or hide the map of the streets around you |
| Tap on the map | open the big map with the route; drag and pinch it, and tap a place to set your goal |
| ⚙ button | look sensitivity, button opacity, sound and vibration; Vehicles opens the choice of the vehicle and its colour; Game options opens the options: language, text size, car damage, police chases, the arrest scene, the turning map, the speedometer and the technical details |
| ? button | show or hide this help; its About button shows who made the game, its Map button opens the big map, its Vehicles button opens the choice of the vehicle, its Options button opens the options, its What's new button lists the releases |

| Setting | What it does |
|---|---|
| ?quality=low | a flat sky and simpler light for slow devices; the browser remembers it |
| ?quality=high | sky dome, sky light and ground detail; the browser remembers it; with no choice, desktops get high and phones low |

![The help overlay on H: what the project is, every key per mode and the touch gestures](docs/img/help.png)

![The About overlay on I: who made the game, the project link, the version and the libraries](docs/img/about.png)

![The start view with the map of the streets around the player in the lower right corner](docs/img/minimap.png)

Press **N** to show or hide the map. On a phone it starts hidden: tap **Map** at the top. Press **M**, or tap the map, for the big map with the route to your goal.

![The big map on M: streets with their names, houses, marks with a shape for shops, the school, traffic lights and bus stops, and the green route to a goal 530 m away](docs/img/big-map.png)

Press **O** to open the options. On a phone, tap **⚙**, then **Game options**. Clear the **Car damage** box and crashes no longer harm your car. Clear the **Police chases** box and no police come. Clear the **Arrest scene** box and a catch only holds you for 5 seconds. Clear the **Map turns with me** box and north stays up on the map. Clear the **Speedometer** box and the dial goes; the text at the top then shows the speed. All five are on at first, and the browser remembers your choice.

Crash too often and the police chase you, with blue lights and a siren. The blue dots on the map are the police cars. They drive round queues, over the sidewalk if they must, and follow you off the street.

| Police chase | Rule |
|---|---|
| Chase starts | 4 hits on cars, signs, lamps or traffic lights within 30 s, or a speeding ticket |
| Police cars | 1 at once, more after 4, 25 and 50 s; 2 more for each police car you ram, at most 10 |
| Caught | police within 7 m while you move slower than 10 km/h for 1.5 s, or you get out near them |
| In a tank | stand still and an officer runs to you and pulls you out |
| In the airplane | the police follow but cannot catch you; you escape as on the ground |
| After a catch | officers get out and beat you up as in a cartoon, for at most 15 s; with the arrest scene off you are held for 5 s |
| You escape | more than 250 m away from all of them for 15 s, or 2 minutes after the start or your last hit on a police car |

Press O and clear Police chases to turn the chases off, or Arrest scene to be held without officers.

![A police chase on Turnerstraße: the red hatchback in front, a silver police car with a blue light on close behind it, and the banner "Polizei: Bitte anhalten!"](docs/img/police-chase.png)

![After a catch: two officers with batons, the player staggers with stars round the head, and the bubbles say "Halt, Bürscherl!" and "Bio-Watschn?"](docs/img/arrest.png)

Errands wait at your start place: bread from the bakery, groceries or medicine, and home again. Press **E** there, or tap **Errand**, and the clock runs. The violet way on the map and the violet beam in the street lead you to the next stop, on foot, on the pogo stick or in the car. In the car, stop there. Stand still next to a pedestrian and you may get a task for a school. At the end you see your points and your five best results, stored only in your browser. Press **E** twice to give up. Drive to a car repair shop, stop and press **C**, or tap **Paint**, to give your car a new colour. The shops are real ones, with their names from the map.

![On an errand on Wasserburger Landstraße: the violet beam at the next stop, the sign of the bakery, the clock and the distance below the street name, and the walker with the two cats](docs/img/errand.png)

On a phone, hold it either way; landscape shows more of the street. Press **H** or tap **?** to show this help in the game. It starts with a short note on what the project is. Press **I**, or the **About** button in the help, to see who made the game, the project address and the libraries. Press **L**, or the **What's new** button in the help, to see what each release brought and when.

![Touch controls, phone upright](docs/img/touch-portrait.png) ![Touch controls, phone sideways with the map open](docs/img/touch-landscape.png)

The engine is cut from [Car Engine Contact Recording - Mini Cooper S 2019 Gunning it](https://freesound.org/people/TheLittleCrow/sounds/669622/) by TheLittleCrow, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The gear lever and the handbrake are from [Some sounds](https://opengameart.org/content/some-sounds-0) by Ziph, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

The siren is [WWS Policecarsiren](https://commons.wikimedia.org/wiki/File:WWS_Policecarsiren.ogg) by Work With Sounds / Konrad Gutkowski, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), changed: cut to a loop, mono, resampled.

The crows are [Raven 2](https://freesound.org/s/67356/) by Bidone, [Raven Squawks](https://freesound.org/s/476693/) by mycompasstv and [flock of crows](https://freesound.org/s/565911/) by Fenodyrie, all [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), changed: cut to single calls and a loop, less noise, mono, resampled.

The **Sources** button lists every dataset, sound and code credit. The box at the top right shows the frames per second, and a graph of the last 10 seconds with the longest frames.

**Text size.** The options offer 80 to 200 % and Automatic, which makes the text larger on 1440p and 4K screens. **Show technical details** adds the frame rate box, small or large; it is off at first.

## Current state

**v0.32 playable preview.** Explore the areas around the Turnerschule, the Markgrafenschule and the Feldbergschule, 1 km around each, built from Bavarian survey data and OpenStreetMap. See the [roadmap](docs/plan.md), [older screenshots](docs/timeline.md) and [clips](docs/media/README.md).

![The first circle: 1 km around the Turnerschule](docs/img/turnerschule-slice-map.png)

*Map: Data source: Bavarian Surveying Administration ([Bayerische Vermessungsverwaltung – www.geodaten.bayern.de](https://www.geodaten.bayern.de)), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified (orthophoto, trees). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL (roads).*

| Document | Content |
|---|---|
| [docs/visions.md](docs/visions.md) | The product vision and working rules |
| [docs/research.md](docs/research.md) | Public data sources (OSM, Bavarian LoD2 buildings, terrain, orthophotos, single trees, GTFS) |
| [docs/tech.md](docs/tech.md) | The technical plan: stack, data pipeline, rendering and performance |
| [docs/requirements.md](docs/requirements.md) | Requirements with IDs and acceptance criteria |
| [docs/assets.md](docs/assets.md) | Sources, authors and licences of all data, textures, sounds and libraries, with links |
| [docs/decisions.md](docs/decisions.md) | Owner decisions with their reasons |
| [docs/plan.md](docs/plan.md) | The plan: steps, releases, owner wishes and risks |
| [docs/improvement_ideas.md](docs/improvement_ideas.md) | Open data we could add for a more real Trudering |
| [docs/schools.md](docs/schools.md) | The grounds of the three schools: photo, map and game compared, with pictures |
| [docs/tasks_add_more_map.md](docs/tasks_add_more_map.md) | How to add a new map area: steps and effort |
| [docs/timeline.md](docs/timeline.md) | Screenshots of each deployed version |
| [docs/glossary.md](docs/glossary.md) | Terms and data sources in plain words: ALKIS, LoD2, DOP, OSM and more |
| [docs/reviews/](docs/reviews/2026-12-14.md) | Review records: findings, evidence and resolutions |
| [docs/maintenance-deferrals.md](docs/maintenance-deferrals.md) | Dependency updates and warnings that wait for a fix or a decision |
| [docs/testing.md](docs/testing.md) | Testing strategy: levels, rules and what the pipeline checks |
| [docs/perf.md](docs/perf.md) | Frame times, budgets and how to measure them |
| [docs/workflow.md](docs/workflow.md), [AGENTS.md](AGENTS.md) | Project and workflow rules |

## Build and test

You need Bash 5.1 or later, Python 3.14, Node 24.2 or newer ([.nvmrc](.nvmrc) names the major version that CI uses), npm, Git and [ShellCheck](https://www.shellcheck.net/).

1. Run the full pipeline:

   ```sh
   ./localPipeline.sh
   ```

   It installs the pinned Python tools into `.venv` and the npm packages with `npm ci`. Then it runs every lint, format and audit check in parallel: type-aware ESLint, Prettier, Ruff, Black, mypy `--strict`, ShellCheck, shfmt, markdownlint, yamllint, actionlint, typos, zizmor, pip-audit and npm audit ([D-027](docs/decisions.md#d-027-best-practice-linters-and-audits)). The audits need network access. Then it runs the SPDX and VERSION checks, the check that every finished requirement has tests and that every test file runs in a CI job ([table](docs/testing.md#tests-of-each-requirement)), the type check, and at the same time the TypeScript unit tests (Vitest), the pipeline script tests (`node --test`, [D-009](docs/decisions.md#d-009-meshopt-compression-for-the-turnerschule-slice)) and the Python tests (pytest), each with a coverage gate: 100 % of lines, and 99 % of branches for TypeScript or 100 % for Python and the pipeline scripts ([testing.md](docs/testing.md#coverage-gates)). `tools/coverage_total.py` then adds up all three reports and checks the repository-wide gate of 99 % of lines and of branches. Last come the build, the SBOM check, the performance budget and the end-to-end tests in headless Chromium.
   It is done when the last line reads `localPipeline: PASS`. The first failure stops it with a nonzero exit code.
   Set `PW_PORT=4317 ./localPipeline.sh` to run end-to-end tests on port 4317 in another worktree. The default is 4173.
2. Start the development server:

   ```sh
   npm ci
   npm run dev
   ```

   Open the address it prints, for example <http://localhost:5173/>. It works when the Turnerschule world appears and the version label (for example `v0.32.0`) shows in the corner. Traffic is on by default. Browser tests start without traffic and switch it on with `?npc=1`.
3. Find the screenshot of the last end-to-end run in `test-results/` (`scene.png`).

GitHub Actions run the same script on every push to a branch and every pull request ([ci.yml](.github/workflows/ci.yml)), split into twelve parallel jobs. A run takes about 15 minutes, and longer on a slow runner; a job stops after 45 minutes. A release runs the same twelve jobs. To run only one part locally, set `PIPELINE_PART=checks` (everything except the browser tests), `PIPELINE_PART=drive` (the full-game tests about vehicles and the police), `PIPELINE_PART=touch` (the browser tests on phones and a tablet, and the driving and movement scenes), `PIPELINE_PART=scenes` (the scenes, except driving and movement) or `PIPELINE_PART=e2e` (the other browser tests), and optionally `PW_SHARD=1/3` for a share of the browser tests. The tests are shared by their time ([how](docs/testing.md#share-the-tests-between-the-ci-jobs)). You can see it worked when the last line reads `localPipeline: PASS`.

After all jobs pass on `main`, a last job publishes the repository-wide coverage to the `badges` branch; the two coverage badges at the top read it. The `main` branch is protected: the `checks` and `e2e` jobs are required checks (`drive`, `touch` and `scenes` run too, but do not block yet), force-pushes and deletion are blocked, and history stays linear. Dependabot reports vulnerable dependencies and opens security updates.

Mutation testing is set up but not used: the game comes first, by owner decision ([D-030](docs/decisions.md#decisions)).

### Release and deploy

Bump [VERSION](VERSION) to the next minor version, add its entry to [releases.ts](src/ui/releases.ts), commit both, then tag that commit `vX.Y.Z` and push the tag. The [release workflow](.github/workflows/release.yml) runs all tests in parallel, builds once from the tag, publishes the build zip, `SHA256SUMS`, an SBOM (list of all shipped code, data, textures and sounds) in SPDX and CycloneDX format and a changelog on the [releases page](https://github.com/marcelpetrick/trudering-open-world/releases), and deploys the same build to the [game on GitHub Pages](https://marcelpetrick.github.io/trudering-open-world/). Expect 15 to 25 minutes. Follow the [release checklist](docs/workflow.md#release-and-deploy) to verify both outcomes.

## World data

The files in `web/public/world/turnerschule/` are built offline by the Python pipeline in `pipeline/` and committed (decision D-005 in [docs/plan.md](docs/plan.md)).

1. Put the raw downloads into `data/raw/` (git ignores it). [docs/research.md](docs/research.md) lists the sources.
   - `dgm1/`: DGM1 terrain tiles (GeoTIFF)
   - `dop40/`: DOP40 orthophoto tiles (GeoTIFF)
   - `lod2/`: LoD2 building tiles (CityGML)
   - `trees/124028_baeume.gpkg`: single trees
   - `alkis/`: land use, two ZIP files ([list](docs/research.md#152-official-street-areas-alkis-tatsächliche-nutzung))
   - `osm.json`: the OpenStreetMap extract from `tools/fetch_osm.py`
2. Build the world (`./localPipeline.sh` installs the packages into `.venv` first):

   ```sh
   .venv/bin/python -m pipeline build --raw data/raw --out web/public/world/turnerschule
   ```

   It is done when it prints the size of each file and the building and tree counts. One table that only tools and tests read goes to `data/build/` (git ignores it too); name another folder with `--tables`.

## Research tools

These scripts need **Python 3.14**. The first one also needs the packages that `./localPipeline.sh` installs into `.venv`.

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

## Version

The current version is in [VERSION](VERSION). Every commit bumps the patch number, and the major number stays 0 for now.

## History

Every release and its changelog is on the [releases page](https://github.com/marcelpetrick/trudering-open-world/releases). The chart covers the commits on `main` up to v0.14; the measured coverage points end at v0.5.

![Lines per area and line coverage over the commits on main, with release flags](docs/img/history.png)

- **The bands** count lines in git at every commit on `main` (`git log --first-parent`). Nothing is checked out.
  - data pipeline: `pipeline/` (Python and the Node encoder script)
  - game client: `src/**/*.ts` without tests
  - unit tests: `tests/unit/`, `tests/pipeline/` and `tests/tools/`
  - browser tests: the code in `tests/e2e/`
  - docs: `docs/**/*.md` and `README.md`
- **The dark line** is the total. Its label shows the newest count.
- **Coverage** is line coverage: Python from pytest-cov (`tools/`, `pipeline/` and `scripts/`), TypeScript from Vitest (`src/`). The points are dated measurements, cached in [docs/img/history-coverage.json](docs/img/history-coverage.json). For each point, the commit was exported with `git archive` and its own tests were run with the packages pinned today. A gap means that the test run failed at that commit.
- **The dashed line** is the enforced minimum. It is read from `vitest.config.ts` and `localPipeline.sh`.
- **The orange flags** mark the release tags.

Redraw the chart from git and the cache (`./localPipeline.sh` installs `.venv` first):

```sh
.venv/bin/python scripts/history_chart.py
```

It is done when it prints `wrote docs/img/history.png`. It walks `main`; add `--ref <branch>` for another branch.

To add coverage points, measure the commits that are not in the cache yet. This is slow: a few minutes per commit. It needs `.venv` and `node_modules` from `./localPipeline.sh`.

```sh
.venv/bin/python scripts/history_chart.py --measure             # release tags and the newest commit
.venv/bin/python scripts/history_chart.py --measure --every 10  # also every tenth commit
```

Commit `docs/img/history.png` and `docs/img/history-coverage.json` together.

## License

The code and documentation text are GPL-3.0-or-later; see [LICENSE](LICENSE).

The map and screenshot images in `docs/img/` contain third-party data. LDBV data: Data source: Bavarian Surveying Administration (Bayerische Vermessungsverwaltung), www.geodaten.bayern.de, CC BY 4.0, modified. Map data © OpenStreetMap contributors, available under the ODbL. These images are not under the GPL.

[docs/assets.md](docs/assets.md) lists the source, author and licence of every data set, texture, sound and library. Map data © OpenStreetMap contributors, available under the ODbL. Base geodata: Bavarian Surveying Administration (Bayerische Vermessungsverwaltung), www.geodaten.bayern.de, CC BY 4.0.
