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

![A police chase on Turnerstraße: the red hatchback in front, a police car with a blue light close behind it](docs/img/readme-chase.gif)

> **Munich-Trudering as a free open-world game in your browser.** 17,493 real buildings and 31,102 real trees from open geodata.
> Walk with two cats, take a car, a tank, a school bus, a bicycle or an airplane, or race a friend at one keyboard. Desktop and phone, no install, no account.
>
> **[▶ Play now](https://marcelpetrick.github.io/trudering-open-world/)** · [How to play](docs/playing.md) · [What's new](https://github.com/marcelpetrick/trudering-open-world/releases)

## What you can do

- 👥 **Race a friend on one computer.** Red drives above, blue below, for three laps through the city, by day or at night. Ram each other, change the car, take the tank, and watch out for the police. [How to start it](#a-race-for-two).
- 🚗 **Drive five vehicles.** Press **G**: a car with six gears and 200 km/h (the blue one has white stripes), a buggy, a tank, a school bus, and a bicycle with a cat on its rack. Hold **Shift** for a boost of up to 5 s; it takes the bicycle from 22 to 35 km/h. Press **B** for the horn, or the bell.
- 🚕 **Take another car.** Press **F** beside one that stands: the driver gets out, and it is yours. Tiny city cars, red cars, buggies, school buses and vans drive in the traffic, too. Each type drives differently; an empty police car is the fastest, with its siren on **B**.
- 🛡️ **Open the tank garage** beside Kästlenstraße with **E**. A tank rolls out for you.
- 🚲 **Borrow a bicycle.** About 1,500 stand around the town, so one is always close by. Walk up to it, and you ride.
- 🏁 **Race against the clock.** Drive a full round through the gates of [three tracks](docs/playing.md#races), with any vehicle.
- 🚌 **Drive the school bus from stop to stop.** Stop beside the people who wait: they get on, ride along and walk home.
- 💥 **Crash, and repair in 3 seconds.** Doors fly off, trees fall, and hedges and fences give way at a small bump. Only houses hold. Hold **R** and all is whole again.
- 🚓 **Run from the police.** Pass a [speed check](docs/playing.md#police) too fast, or hit four cars, signs or lamps, and they come. Ram them and up to ten cars chase you. An officer even pulls you out of a tank. Caught? Solve a times-table question, or start again on foot.
- 🎨 **Paint the town.** Drop balloons with water or paint from the airplane, or fire paint from the tank: press **T**.
- 🛩️ **Fly.** Press **V** for a toy airplane with up to 200 km/h, and glide down with a parachute that you steer.
- 🛹 **Jump and drift.** Ten steep wooden ramps with a cheering crowd, a handbrake, and tracks on asphalt and grass.
- 🧨 **Cross the red line** at the edge of the map, and you fly back about 100 m, car and all.
- 🌙 **Drive at night.** Press **O** and choose **Night**: the stars and the moon over Trudering, street lamps, headlights and lit windows.
- 🚶 **Meet people.** Hundreds walk the streets around you, some with a dog. A fast computer shows more of them. They joke, shout and complain, with subtitles.
- 🐈 **Take your cats along.** They follow you on foot, on the pogo stick and to a picnic. Tap **S** and your car comes, too.
- 🦌 **Find the animals.** Fawns graze in the woods, now and then a wolf comes, and crows take peanuts from you.
- 🏠 **Go inside.** Every house with a door has rooms: homes, shops, schools and churches.
- 🥖 **Run errands** against the clock, with bread from a real bakery and [points for the best times](docs/playing.md#errands).
- ⌨️ **Choose your own keys.** Press **O**, then **Change the keys**. The browser remembers them, and every text names your keys.
- 🌍 **Play in your language:** English, Hrvatski, 中文 or Deutsch. Press **O** for this and all other options.

## A race for two

Two people race at one keyboard, on a computer with a window of 900 × 600 pixels or more.

1. Press **O** and choose **Race for two in the city**, or open [the game with `?race2`](https://marcelpetrick.github.io/trudering-open-world/?race2) at the end of the address. The page loads anew.
2. Hold all your keys together once. The start screen shows which of them arrive.
3. Hold **F** or **Enter** for a second, or click **Start**. Both halves count 5, 4, 3, 2, 1, START.
4. Follow the green arrow through the arches, for three laps. Your half shows laps, time, the next arch, speed, boost and health.
5. Mind the police. If both of you are wanted, more police cars go after the one who has done more damage.

| What | Red, above | Blue, below |
|---|---|---|
| Forward, brake and back, left, right | W, S, A, D | ↑, ↓, ←, → |
| Boost; on foot: run | Q | the key left of the right Shift: / on a US keyboard, - on a German one |
| Handbrake | Space | right Shift |
| Get in or out, take a car | F | Enter |
| Fire, in the tank | T | , (comma) |
| Open the tank garage | E | Backspace |
| Give up (hold for 3 s) | X | . |
| Pause | Esc | Esc |

These are the standard keys. You can [change them](docs/playing.md#own-keys). [The rules of the race](docs/playing.md#race-for-two) are in the player's guide.

![The race for two by day as an animation: blue overtakes red with boost and goes through the wide chequered arch, and later both cars slide around a tight bend, one behind the other, towards the next arch](docs/img/readme-race-two.gif)

| By day | At night |
|---|---|
| ![The race for two by day: above, the red car drives towards the wide arch with the number 2, chequered in black and white, with a solid green arrow before it; below, the blue car follows, and its driver sees the red car ahead. Each half shows laps, time, the next checkpoint, the speed, and a bar with a name each for boost and health](docs/img/readme-race-two-day.png) | ![The same place in a race at night: windows, street lamps and headlights shine, and the chequered arch and the green arrow are easy to see in both halves](docs/img/readme-race-two-night.png) |

## Gallery

| | | |
|---|---|---|
| ![The player rides a turquoise bicycle with a basket, a grey cat sits on the rack behind them](docs/img/readme-bicycle.gif) | ![A green tank with hearts fires balloons at a house; red, yellow, green and blue paint stays on its front](docs/img/readme-paint.gif) | ![The red hatchback turns over in the air high above the roofs, below it the red line with its posts, and the note “Nice try! Trudering is that way.”](docs/img/readme-red-line.png) |
| The cat rides along | Paint from the tank | Thrown back at the red line |
| ![A speed check on Zaunkönigweg: the red hatchback in front, an officer and a camera on a tripod beside the road, the notes “Police: Please stop!” and “Ticket: 52 km/h, 30 allowed”, and people round a police car farther back](docs/img/readme-blitzer.png) | ![The yellow school bus stands at a stop on Feldbergstraße with open doors; five people walk to it, get in and sit down behind the windows](docs/img/readme-bus.gif) | ![A spotted fawn on brown leaves at the edge of the wood, and a second one behind it](docs/img/readme-fawn.png) |
| A speed check with its ticket | All aboard the school bus | Fawns at the wood |
| ![The red hatchback with the boost on a long street: the dial climbs to 170 km/h while the green gauge beside it runs empty](docs/img/readme-boost.gif) | ![The yellow toy airplane banks over the roofs of Trudering at 73 km/h, a light blue water balloon hangs below it](docs/img/readme-plane.png) | ![In the living room of a house: a green armchair and a sofa, a plant, a table with a book, pictures on the yellow wall and a shelf full of books](docs/img/readme-rooms.png) |
| 5 seconds of boost | Over the roofs | At home on Reiherweg |
| ![Night on Am Hochstand: the player drives a police car at 65 km/h, its blue light shines on the road and the houses, a street lamp and some windows are lit](docs/img/readme-night-police.png) | ![The start of a race on Am Hochstand: the red hatchback before the chequered banner, the count at 2, the box “Gate 1 of 8”, an orange arrow to the first gate far ahead, and the round on the small map](docs/img/readme-race.png) | ![The start on Turnerstraße: the player with two cats behind the red hatchback, and the small map in the corner with two orange flags, the starts of races](docs/img/minimap.png) |
| A police car at night | A race to the first gate | The start, with the small map |
| ![The menu Vehicles: red car, buggy, tank, school bus and bicycle with their top speeds, and the colours, blue with white stripes](docs/img/readme-vehicles.png) | ![The options on O: a button for each language, English, Hrvatski, Chinese and Deutsch, the button for the race for two, the text size, day or night, and a box each for car damage, police chases, the arrest scene, the turning map and the speedometer](docs/img/options.png) | ![The big map on M: streets with their names, houses, marks with a shape for shops, the school, the tank garage, traffic lights and bus stops, orange flags at the starts of races, and the green route to a goal](docs/img/big-map.png) |
| Five vehicles, ten colours | Four languages, and the way to the race for two | The big map with the route |
| ![The traffic on Wasserburger Landstraße: a yellow school bus with its driver, behind it two tiny white cars with two seats, and then red buggies](docs/img/readme-traffic.png) | ![An olive tank has rolled out of a garage with an open door and black and yellow posts; the player and the two cats look at it](docs/img/tank-garage.png) | ![Bicycles in many colours stand in rows on the grass at the station; the player walks up to a row of eight, with the two cats behind](docs/img/readme-bicycles.png) |
| School buses, tiny cars and buggies in the traffic | The tank garage | Walk up to a bicycle, and off you ride |

More: [the race for two](docs/media/trudering-race-for-two-v0.42.0-4x5.mp4) and [the race at night](docs/media/trudering-race-at-night-v0.42.0-4x5.mp4), [the police chase](docs/media/trudering-police-chase-v0.30.36-4x5.mp4), [trouble in the suburb](docs/media/trudering-trouble-v0.33.0-4x5.mp4) and [funny rides](docs/media/trudering-funny-rides-v0.33.0-4x5.mp4) as videos, [all clips](docs/media/README.md) and [a picture of every release](docs/timeline.md).

## Controls

Press **H** in the game for this list. The race for two has [keys of its own](#a-race-for-two). [How to play](docs/playing.md) explains the errands, the maps, the police and the options.

<!-- markdownlint-disable MD033 -->
<details>
<summary><b>All keys, touch buttons and settings</b></summary>

| Key | Walking | Driving | Flying |
|---|---|---|---|
| W S ↑ ↓ | walk forwards and backwards | accelerate, brake and reverse | fly forwards and backwards |
| S (tap) | call your car: it drives up to you; hold S to walk backwards | | |
| A D ← → | step left and right | steer | turn left and right |
| Shift | run; on the pogo stick: bounce faster | boost (hold): five times the acceleration for up to 5 s | fly faster |
| Mouse drag, wheel | look around, zoom | look around (drag); on the way the view swings back after 2 s | look around, zoom |
| Q (hold) | | look straight back | |
| Space | on the pogo stick: hold to charge a big jump | handbrake | climb (hold) |
| R (hold) | repair the car within 4 m | repair the car: from 0 to 100 % in 3 s | |
| B | on the pogo stick: honk | honk; on the bicycle: ring the bell | honk |
| T | | in the tank: fire a paint shot | drop a balloon |
| X | | | water or paint in the balloons |
| F or Enter | get in (within 4 m of the car, also from the pogo stick); take a car that stands; to borrow a bicycle, walk up to it | get out | |
| G | choose the red car, the buggy, the tank, the school bus or the bicycle, and its colour (while it stands) | choose the red car, the buggy, the tank, the school bus or the bicycle, and its colour (while it stands) | choose the red car, the buggy, the tank, the school bus or the bicycle, and its colour (while it stands) |
| J | get on or off the pogo stick | | |
| P | set up or pack away a picnic (gets off the pogo stick first) | | |
| E | accept the offered errand; press it twice within 3 s to stop the running errand; when the errand is done, it closes the result; at a house door you face: go in, or out again; there E is only the door, so step away from it for an errand; on the sports ground: throw peanuts to the crows, unless an errand is offered or done; leave the ground first to stop a running errand | accept the offered errand; press it twice within 3 s to stop the running errand; when the errand is done, it closes the result; at the start of a race: start it, and in a race: stop it, before any errand | press it twice within 3 s to stop the running errand; when the errand is done, it closes the result |
| C | | paint the car at a car repair shop | sink (hold) |
| V | start the toy airplane | start the toy airplane | leave the airplane on foot: beside it on the ground, with a parachute from the air |
| U | sound off and on | sound off and on | sound off and on |
| M | show or hide the big map with the route; a click on it sets your goal | show or hide the big map with the route; a click on it sets your goal | show or hide the big map with the route; a click on it sets your goal |
| H or Esc | show or hide this help | show or hide this help | show or hide this help |
| I | show or hide About: who made the game, the project link and the libraries | show or hide About: who made the game, the project link and the libraries | show or hide About: who made the game, the project link and the libraries |
| O | show or hide the options: language, text size, time of day, car damage, police chases, the arrest scene, the turning map, the speedometer, the smooth picture and the technical details | show or hide the options: language, text size, time of day, car damage, police chases, the arrest scene, the turning map, the speedometer, the smooth picture and the technical details | show or hide the options: language, text size, time of day, car damage, police chases, the arrest scene, the turning map, the speedometer, the smooth picture and the technical details |
| L | show or hide What's new: every release with its date and time | show or hide What's new: every release with its date and time | show or hide What's new: every release with its date and time |
| N | show or hide the map of the streets around you | show or hide the map of the streets around you | show or hide the map of the streets around you |

| Touch | What it does |
|---|---|
| Stick on the left | walk, steer or fly; push it far to run or to fly faster |
| Drag on the right | look around |
| Pinch | zoom |
| Walk buttons | Car (get in), Take car (beside a car that stands), Call car (when the car is farther than 8 m), Fly, Picnic, Pogo |
| Pogo buttons | Jump (hold for a big jump), Horn, Walk (get off) |
| Car buttons | Gas, Brake, Boost (hold), Handbrake, Exit, Horn (on the bicycle: Bell), Fix (hold to repair), Paint (at a car repair shop), Fire (in the tank) |
| Fly buttons | ▲ and ▼ fly up and down, Drop drops a balloon, Water or Paint changes what is in it, Horn honks, Walk leaves the airplane on foot |
| Errand button | accept the offered errand; Stop, tapped twice within 3 s, ends the running one; at the start of a race it is Race |
| Door button | at a house door you face: go in, or out again; it stands in the place of Picnic |
| Feed button | on the sports ground: throw peanuts to the crows; it stands in the place of Pogo |
| Map button | show or hide the map of the streets around you |
| Tap on the map | open the big map with the route; drag and pinch it, and tap a place to set your goal |
| ⚙ button | look sensitivity, button opacity, sound and vibration; Vehicles opens the choice of the vehicle and its colour; Game options opens the options: language, text size, time of day, car damage, police chases, the arrest scene, the turning map, the speedometer, the smooth picture and the technical details |
| ? button | show or hide this help; its About button shows who made the game, its Map button opens the big map, its Vehicles button opens the choice of the vehicle, its Options button opens the options, its What's new button lists the releases |

| Setting | What it does |
|---|---|
| ?quality=low | a flat sky and simpler light for slow devices; the browser remembers it |
| ?quality=high | sky dome, sky light and ground detail; the browser remembers it; with no choice, desktops get high and phones low |

</details>

<details>
<summary><b>The rules of a police chase</b></summary>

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

</details>
<!-- markdownlint-enable MD033 -->

## Current state

**v0.43 playable preview.** The world covers 1 km around each of three schools: Turnerschule, Markgrafenschule and Feldbergschule. Streets, houses and trees stand where they stand in Trudering today. The [plan](docs/plan.md) says what comes next.

## Build and test

1. Start the game. You need Git, npm and Node 24.2 or newer:

   ```sh
   git clone https://github.com/marcelpetrick/trudering-open-world.git
   cd trudering-open-world
   npm ci
   npm run dev
   ```

   Open the address it prints. It works when the start view on Turnerstraße appears.
2. Run every check, all tests and the build. You also need Bash 5.1 or later, Python 3.14 and [ShellCheck](https://www.shellcheck.net/):

   ```sh
   ./localPipeline.sh
   ```

   It installs the pinned tools first. It is done when the last line reads `localPipeline: PASS`; the first failure stops it.

GitHub Actions run the same script on every push and pull request ([ci.yml](.github/workflows/ci.yml)). [docs/testing.md](docs/testing.md#what-the-pipeline-checks) explains the checks, the coverage gates and how to run one part alone. A version tag [releases and deploys](docs/workflow.md#release-and-deploy) the game to GitHub Pages.

## World data

The world is built from open data of the Bavarian Surveying Administration and OpenStreetMap, and committed in `web/public/world/`. To build it again:

1. Put the downloads into `data/raw/` ([the list](docs/research.md#raw-files-for-the-world-build)).
2. Run the pipeline (`./localPipeline.sh` installs its packages into `.venv` first):

   ```sh
   .venv/bin/python -m pipeline build --raw data/raw --out web/public/world/turnerschule
   ```

It is done when it prints the size of each file and the numbers of buildings and trees.

## Documents

| For players | For developers |
|---|---|
| [How to play](docs/playing.md) | [List of all documents](docs/README.md), [how it works](docs/tech.md), [decisions](docs/decisions.md), [requirements](docs/requirements.md) |
| [Pictures of every release](docs/timeline.md) | [Plan](docs/plan.md), [workflow](docs/workflow.md), [rules](AGENTS.md), [reviews](docs/reviews) |
| [The three schools: photo, map and game](docs/schools.md) | [Tests](docs/testing.md), [speed](docs/perf.md), [open updates](docs/maintenance-deferrals.md) |
| [Words explained](docs/glossary.md) | [Data sources](docs/research.md), [a new map area](docs/tasks_add_more_map.md), [ideas](docs/improvement_ideas.md) |
| [Sources and licences](docs/assets.md) | [Vision](docs/visions.md), [design of the race for two](docs/split-screen-design.md) |

## Version and history

The version is in [VERSION](VERSION) and follows Semantic Versioning. The [releases page](https://github.com/marcelpetrick/trudering-open-world/releases) has the builds and changelogs, and [a chart](docs/tech.md#b22-history-chart-matplotlib-2026-12-15) shows how the code grew.

## License

Code and documentation text: [GPL-3.0-or-later](LICENSE). The pictures in `docs/img/` show third-party map data and are not under the GPL.

Map data © OpenStreetMap contributors, available under the ODbL. Base geodata: Bavarian Surveying Administration (Bayerische Vermessungsverwaltung), www.geodaten.bayern.de, CC BY 4.0, modified. [docs/assets.md](docs/assets.md) lists the author and licence of every data set, texture, sound and library. The recorded sounds:

- The engine of the red car is cut from [Car Engine Contact Recording - Mini Cooper S 2019 Gunning it](https://freesound.org/people/TheLittleCrow/sounds/669622/) and [Car Engine Contact Recording-Mini Cooper S 2019_Gear Shift](https://freesound.org/s/669623/), both by TheLittleCrow, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
- The engines of the other vehicles, all [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), are cut from [Renault 19 underhood acceleration](https://freesound.org/s/141240/) by lovretta, [Import car revs on Chassis Dyno with Turbo](https://freesound.org/s/496171/) by editboy23, [Maserati GranTurismo Switch to Sport Mode and Launch](https://freesound.org/s/585215/) by myeclecticself, [Ford 115 T350 - Engine under exhaust](https://freesound.org/s/819018/) by Sadiquecat and [Diesel bus pulling away](https://freesound.org/s/831721/) by pnwheeler.
- The gear lever and the handbrake are from [Some sounds](https://opengameart.org/content/some-sounds-0) by Ziph, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
- The siren is [WWS Policecarsiren](https://commons.wikimedia.org/wiki/File:WWS_Policecarsiren.ogg) by Work With Sounds / Konrad Gutkowski, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), changed: cut to a loop, mono, resampled.
- The crows are [Raven 2](https://freesound.org/s/67356/) by Bidone, [Raven Squawks](https://freesound.org/s/476693/) by mycompasstv and [flock of crows](https://freesound.org/s/565911/) by Fenodyrie, all [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), changed: cut to single calls and a loop, less noise, mono, resampled.
- The driver who says "erstmal eene rochn" is [synthetic speech made for this game](https://github.com/marcelpetrick/trudering-open-world/blob/main/tools/make_voice_line.py) with Piper and the voice [Thorsten-Voice](https://github.com/thorstenMueller/Thorsten-Voice) by Thorsten Müller, then made older with Rubber Band and FFmpeg, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
