# Split screen: the design

Status: design of 2026-12-29, built for v0.41.0. It stays as it was planned, so "today" means the game before the race. How the game works now is in [tech.md B70](tech.md#b70-the-race-for-two-req-104), [B71](tech.md#b71-own-keys-req-106), [B69](tech.md#b69-the-tank-garage-req-105) and [the interfaces](tech.md#the-interfaces-req-104). The line numbers are those of commit `ad921b3`. The wish is in [split_screen_mode.md](split_screen_mode.md); each sentence there is a criterion.

**Built in another way than planned:**

- The keys are in [keyTable.ts](../src/input/keyTable.ts) and [keyStore.ts](../src/input/keyStore.ts), and the dialog is in [keysDialog.ts](../src/ui/keysDialog.ts); there is no `src/input/actions.ts` and no `src/input/dialog.ts`.
- The results are in [resultScreen.ts](../src/modes/cityRace/view/resultScreen.ts), and "Race again" is in [goTo.ts](../src/modes/goTo.ts); there is no `cityRace/results` and no `cityRace/again.ts`.
- The two wanted racers do not have five police cars each (A-416): the worse one gets up to seven of the ten (owner, 2026-12-30).
- Both racers can fire the garage tank (owner, 2026-12-30): red with T, blue with the comma key. The key tables below do not have it.
- [main.ts](../src/main.ts) has 1,464 lines. The plan was less than 600.
- Not built: the question before the page closes in a race (section 5.2), the red flash in the view of blue (section 11, point 10), and the empty tank that either racer may take at once (section 10, question 6). [tech.md B70](tech.md#b70-the-race-for-two-req-104) lists them.

The new requirements are REQ-104 (split-screen race), REQ-105 (tank garage) and REQ-106 (own keys). They go into [requirements.md](requirements.md) with their first task. Assumptions start at A-410.

A **player** is one person at the keyboard. An **avatar** is their figure. A **view** is one rectangle of the canvas with its camera and its display. A **step** is 1/60 s of game time.

## 1. The result

1. The game gets a list of players. One player is a list with one entry and runs the same code.
2. The code has five layers: input, players, city, views and modes. Each layer may import only what section 3.3 allows, and a test enforces it.
3. The city steps once for each step. It gets the list of players and knows none of them by name.
4. Each player owns their input, avatar, vehicle, camera and progress. The boost charge belongs to the vehicle.
5. Each view draws the one scene with `setViewport` and `setScissor` on the one canvas.
6. A mode is a table of rules and a set of lists. A part asks for a rule, such as "may repair", and never for the mode.
7. [main.ts](../src/main.ts) shrinks from 2,400 lines to less than 600. It only joins the parts.
8. The work has 21 tasks. Four come first and one after the other. Then up to eight people work at once.
9. A prototype drew two views. The processor needs 1.4 to 2.3 times as long for a picture (section 4). The time on the graphics card is not verified.
10. The course is found and proved on the shipped map: 1,365 m or 1,391 m for a lap, about 87 s and 85 s for a careful driver (section 6).

## 2. Inventory

**Shared** means once for the city. **Twice** means once for each player or each view. **Off** means that the rules of the race switch it off; free roam keeps it. The last column names the task of section 8 that adapts the part.

### 2.1 The player and the vehicle

| Part | Where it reads one player today | In the design | Smallest change | Task |
|---|---|---|---|---|
| State of the player | [play.ts:58](../src/game/play.ts#L58) | twice | `Play` stays as it is and becomes a field of `Player` | T2 |
| The object for features | [features.ts:54](../src/game/features.ts#L54) | shared, with lists | `players`, `views` and `rules` replace `play`, `player()` and `camera` | T2 |
| Frame | [frame.ts:33](../src/game/frame.ts#L33), one mode for all | shared | each slot says for whom it runs: city, player or view | T2 |
| Place of the player | [main.ts:661](../src/main.ts#L661) | twice | a method of `Player` | T4 |
| Driving | [driving.ts:114](../src/game/driving.ts#L114) | twice | split it: the vehicle's own step for each player, the rest once (next row) | T6 |
| Steps of others inside driving | [driving.ts:202](../src/game/driving.ts#L202), [driving.ts:171](../src/game/driving.ts#L171) | shared | they move into the step of the city, else falling posts and police run twice as fast | T6 |
| Two player cars that touch | no code: [index.ts:688](../src/npc/index.ts#L688) knows traffic only | shared | a contact between each pair of players with the same box test; both get damage | T6 |
| Boost | [boostFeature.ts:18](../src/car/boostFeature.ts#L18), one charge for all vehicles | twice | the charge moves into the vehicle; a taken car brings the charge that is in it | T6 |
| Wreck and new car | [session.ts:42](../src/car/session.ts#L42) | twice | `canRespawn` comes from the rules: no new car in the race, the driver gets out | T6 |
| Repair by key or in the shop | [driving.ts:443](../src/game/driving.ts#L443) | off | rule `repair`; it covers replacement vehicles too, because the driver has the rule and not the car | T6 |
| Taking a car | [takeCar.ts:124](../src/game/takeCar.ts#L124) | twice | a vehicle has an owner; a car that belongs to the rival is not in the list (rule below) | T7 |
| Left cars | [takeCar.ts:128](../src/game/takeCar.ts#L128) | shared | one list with an owner in each entry | T7 |
| Borrowed bicycles | [borrowBike.ts:150](../src/game/borrowBike.ts#L150) | twice, places shared | the places stay one list; "near" is asked for each player | T7 |
| Walking | [main.ts:1715](../src/main.ts#L1715) | twice | moves into a file of its own and gets a `Player` | T4, T7 |
| Figure | [main.ts:921](../src/main.ts#L921) | twice | one model for each player; blue gets another jacket | T7 |
| Two avatars on foot | no code | shared | each avatar is an obstacle for the other, as a passer-by is | T7 |
| Houses, door and rooms | [main.ts:1641](../src/main.ts#L1641) | off | a room fills the whole picture, and no gate is in a house | T7 |
| Toy airplane and parachute | [scene.ts:215](../src/plane/scene.ts#L215) | off | no key in the owner's list; an airplane would pass over the route | T7 |
| Pogo stick | [main.ts:1301](../src/main.ts#L1301) | off | no key in the owner's list | T7 |
| Picnic | [main.ts:1322](../src/main.ts#L1322) | off | no key in the owner's list; it slows a race down | T7 |
| Cats | [main.ts:1779](../src/main.ts#L1779) | off | they follow one figure; the owner does not name them for the race | T7 |
| Called car | [carCall.ts:91](../src/game/carCall.ts#L91) | off | tapping S on foot would call the wreck; S is red's way back | T7 |
| Vehicle menu, paint, stickers | [overlayKeys.ts:11](../src/ui/overlayKeys.ts#L11) | off | both racers have the same model in the same condition | T14 |
| Garage of the menu | [change.ts:179](../src/car/change.ts#L179), "the only model in the scene" | twice | the garage holds a list of models; each has an owner | T6 |
| Horn and siren | [honk.ts:28](../src/game/honk.ts#L28) | off | no key in the owner's list; it gets a `Player` all the same | T7 |
| Edge of the map | [open.ts:76](../src/border/open.ts#L76), [toss.ts:198](../src/border/toss.ts#L198) | twice | one throw for each player | T7 |

**Who owns a vehicle in the race.** The car of the start belongs to its racer for the whole race, also when it stands empty or burnt. Every other vehicle, the garage tank too, belongs to a racer only while they sit in it. So nobody takes the rival's car, and an empty tank across a gate can be driven away by either.

The race keeps the wish with each "off": the owner lists the keys of the race and the ways to go on (NPC car, parked bicycle, garage tank). None of the parts above is among them.

### 2.2 The city

| Part | Where it reads one player today | In the design | Smallest change | Task |
|---|---|---|---|---|
| People and traffic | [simulation.ts:269](../src/npc/simulation.ts#L269), one place | shared | the view gets a list of places, walkers and cars | T8 |
| New cars and people | [spawn.ts:27](../src/npc/spawn.ts#L27) | shared | a ring around each player; the limit stays one for the city (section 3.5) | T8 |
| Cars that leave | [spawn.ts:28](../src/npc/spawn.ts#L28) | shared | a car goes only when it is far from every player and in no view | T8 |
| Crash with the traffic | [index.ts:438](../src/npc/index.ts#L438), [index.ts:440](../src/npc/index.ts#L440) | twice | one record for each player; the answer names who drove | T8 |
| Message about a crash | [main.ts:1423](../src/main.ts#L1423) | twice | the message carries the player | T8 |
| Drawing of the crowd | [index.ts:639](../src/npc/index.ts#L639) | once for each view | split `update` into `step` and `show(view)` | T8 |
| Size of the crowd | [governor.ts:266](../src/npc/governor.ts#L266) | shared | it reads the time of the whole picture; two views have levels of their own | T20 |
| Traffic of the menu vehicles (REQ-103) | in work on another branch | shared | T8 starts when it is merged | T8 |
| Police | [scene.ts:138](../src/police/scene.ts#L138) | shared city part, one case for each player | section 3.4 | T9 |
| Arrest | [arrestStage.ts:51](../src/police/arrestStage.ts#L51) | twice | one stage for each case; both views see both | T9 |
| Question after a catch | [quizScene.ts:103](../src/police/quizScene.ts#L103); it stops the world at [main.ts:2151](../src/main.ts#L2151) | off | the race clock must go on, so no question and no impounded car; the driver is free at the place | T9 |
| Way home | [sendHome.ts:50](../src/police/sendHome.ts#L50) | off | it belongs to the question | T9 |
| Speed checks | [main.ts:1994](../src/main.ts#L1994) | shared | each player is measured; the time comes from the steps | T9 |
| Breakable things | [main.ts:560](../src/main.ts#L560) | shared | none; both players hit the same list | T6 |
| Ramps and stunts | [main.ts:530](../src/main.ts#L530) | shared, one eye | takes the vehicle as an argument | T6 |
| Balloons and tank gun | [scene.ts:38](../src/throws/scene.ts#L38) | off | no key in the owner's list (question 1) | T7 |
| Races against the clock | [open.ts:56](../src/race/open.ts#L56) | off | no other start line works while a race runs | T14 |
| Errands | [main.ts:858](../src/main.ts#L858) | off | E belongs to the garage; an errand has a clock of its own | T14 |
| Bus guests | [main.ts:2263](../src/main.ts#L2263) through features.ts | off | they wait for the player's bus | T14 |
| Wild animals | [forest.ts:65](../src/wildlife/forest.ts#L65) | shared | nearest player | T8 |
| Crows | [main.ts:1654](../src/main.ts#L1654) | shared | nearest player; feeding is off in the race | T8 |

### 2.3 The picture

| Part | Where it follows one camera today | In the design | Smallest change | Task |
|---|---|---|---|---|
| Drawing | [main.ts:1976](../src/main.ts#L1976), [install.ts:44](../src/look/install.ts#L44) | for each view | `render(view)`; the counts start again once for each picture, not for each view | T10 |
| Camera and field of view | [main.ts:1065](../src/main.ts#L1065), [main.ts:1073](../src/main.ts#L1073) | for each view | the camera moves into `View`; a half gets less height, not less width | T10 |
| Speed blur | [main.ts:490](../src/main.ts#L490) | for each view | a field of the view | T10 |
| Sun shadows | [shadows.ts:60](../src/shadows.ts#L60), [shadows.ts:61](../src/shadows.ts#L61) | for each view | one set of lights, one set of maps for each view; the maps change before the view is drawn | T10 |
| Houses, roads, far trees | [ranges.ts:81](../src/look/ranges.ts#L81) | for each view | none; it already asks the camera that draws | – |
| Near trees | [main.ts:2115](../src/main.ts#L2115) | shared | the nearest eye counts; it needs no new sorting (section 4) | T10 |
| Tiles of ground and road | [main.ts:2120](../src/main.ts#L2120) | shared | keep the tiles near any eye | T10 |
| House levels | [buildingLod.ts:107](../src/look/buildingLod.ts#L107) | shared | nearest eye | T10 |
| Street furniture, parked cars, signs | [main.ts:2119](../src/main.ts#L2119) | for each view | one buffer for each view, so that no buffer changes twice in a picture | T10 |
| Grass | [meadow.ts:162](../src/meadow/meadow.ts#L162) | for each view | a second set of blades; fewer blades with two views | T10 |
| Contact shade | [main.ts:1950](../src/main.ts#L1950) | for each view | as the street furniture | T10 |
| Night lamps | [lamps.ts:106](../src/night/lamps.ts#L106), [lamps.ts:113](../src/night/lamps.ts#L113) | for each view | the race follows the option for day and night (A-417), so each view needs the lamps near its own eye | T10 |
| Particles | [index.ts:66](../src/fx/index.ts#L66) | shared | the size of a point follows the height of the view that draws | T10 |
| Shake | [main.ts:2109](../src/main.ts#L2109) | for each view | only the player who was hit | T10 |
| Picture size | [fitPicture.ts:53](../src/look/fitPicture.ts#L53) | shared | one size for the canvas; calm means that all players are calm | T20 |
| "Is it seen" | [main.ts:799](../src/main.ts#L799) | shared | true when any view sees the place | T10 |
| Arrows and arches | [gates.ts:123](../src/race/gates.ts#L123) | arches shared, arrow for each view | the arrow has a layer for each view, and only that camera sees the layer | T15 |

### 2.4 Page, sound and keys

| Part | Where | In the design | Smallest change | Task |
|---|---|---|---|---|
| Notes | [main.ts:497](../src/main.ts#L497) | for each view | each view has a box in the page; a part asks the player for theirs | T11 |
| Gauges and speedometer | [main.ts:1247](../src/main.ts#L1247) | for each view | find by the box of the view, not by an id of the page | T11 |
| Health bar, mode label, buttons | [main.ts:1845](../src/main.ts#L1845) | for each view | as above | T11 |
| Minimap and big map | [minimap.ts:14](../src/ui/minimap.ts#L14), [bigMap.ts:38](../src/ui/bigMap.ts#L38) | off | the owner asks for an arrow that points straight to the next arch; M and N are not in the key list | T15 |
| Key line and key hints | [keyHint.ts:76](../src/ui/keyHint.ts#L76), [keyLine.ts:26](../src/ui/keyLine.ts#L26) | for each view | the name of the key comes from the keys of that player | T17 |
| Speech bubbles and subtitles | [subtitlesFeature.ts:5](../src/ui/subtitlesFeature.ts#L5) | shared | who is near any player speaks; the subtitle shows in the view of that player | T11 |
| Help, options, news, about | [overlayKeys.ts:9](../src/ui/overlayKeys.ts#L9) | off while racing | open again before and after | T14 |
| Touch controls | [dom.ts:407](../src/touch/dom.ts#L407) | off | the mode needs a keyboard (decision D-e); the entry says why | T15 |
| Mouse look | [pointer.ts:38](../src/game/pointer.ts#L38) | off in the race | one mouse for two people is unfair; each camera follows its avatar | T14 |
| Sound: ear | [main.ts:678](../src/main.ts#L678), [main.ts:683](../src/main.ts#L683) | shared, two ears | each source is as loud as for the nearer ear | T12 |
| Sound: engine | [main.ts:300](../src/main.ts#L300), one engine voice | twice | a voice for each player's vehicle | T12 |
| Keys | [main.ts:1538](../src/main.ts#L1538), [main.ts:1566](../src/main.ts#L1566) | shared listener, one state for each player | section 5 | T5 |

## 3. Architecture

### 3.1 Three ways, and the choice

| | A: layers with a list of players | B: a whole game object for each player | C: "the current player" is switched |
|---|---|---|---|
| Idea | the city steps once and gets the list; a player is an object | two `Game` objects share the scene and the crowd | one `play` that points to red, then to blue |
| First change | large: main.ts and driving.ts are split | medium | small |
| Shared things step once | by structure: only the city steps them | each part must ask "am I the first?" | each part must ask "did I run already?" |
| State hidden in closures | becomes visible, because a player is an argument | doubled, also where it must be shared (police, crowd) | leaks from red to blue: wheel turn, boost charge, crash records |
| One player | list with one entry | special case of the sharing | same as today |
| A third player or another mode | the list gets longer | a third game object with more sharing | more switching |
| Can a test guard it | yes: import rules and a count of steps | hardly | no |

**Choice: A.** B and C are faster to show, but both need the question "am I first" in many files. The owner forbids exactly that. The prototype used C for the picture only, and there it was enough to measure.

A fourth way, a simulation in a worker that sends pictures of its state, is not chosen. It changes the timing of everything and solves no problem of this wish.

### 3.2 Components

**Purpose:** shows which part owns what, and who may call whom, as planned. The diagram of the built game is in [tech.md B11a](tech.md#b11a-architecture-c4). **Level:** C4 component view. **Scope:** the game client in the browser, during a city race. Style as in [tech.md](tech.md).

```mermaid
flowchart TB
  red(["<b>Red</b><br/>[Person]"])
  blue(["<b>Blue</b><br/>[Person]"])
  subgraph client["Game client [Container: TypeScript, WebGL2]"]
    main["<b>main.ts</b><br/>[Component]<br/>joins the parts"]
    input["<b>Input</b><br/>[Component: src/input]<br/>keys to actions of a player"]
    modes["<b>Modes</b><br/>[Component: src/modes]<br/>rules, course, laps, clock"]
    players["<b>Players</b><br/>[Component: src/players]<br/>avatar, vehicle, camera, progress"]
    city["<b>City</b><br/>[Component: src/city, npc, police, street]<br/>steps once for all"]
    views["<b>Views</b><br/>[Component: src/views, look]<br/>rectangle, shadows, display"]
    frame["<b>Frame</b><br/>[Component: src/game/frame.ts]<br/>order of the parts"]
  end
  store[("<b>Local storage</b><br/>[Browser]<br/>keys, best times")]
  red -->|"presses keys"| input
  blue -->|"presses keys"| input
  main -->|"creates and joins"| frame
  frame -->|"runs for each player"| players
  frame -->|"runs once for each step"| city
  frame -->|"runs for each view"| views
  players -->|"read their actions from"| input
  players -->|"ask for rules, report crossings to"| modes
  players -->|"touch things and cars in"| city
  views -->|"read place and camera of"| players
  views -->|"draw the scene of"| city
  views -->|"show laps and clock of"| modes
  input -->|"reads and saves own keys in"| store
  modes -->|"save best times in"| store
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef data fill:#dddddd,stroke:#888888,color:#000
  class main,input,modes,players,city,views,frame component
  class red,blue person
  class store data
```

### 3.3 Borders

| Layer | Owns | May import | Must not know |
|---|---|---|---|
| `src/input` | table of actions, sets of keys, pressed keys | text | players, vehicles |
| `src/modes` | `Rules`, course, laps, clock, results | input, storage | three.js outside its `view` files, main.ts |
| `src/players` | `Player`: actions, `Play`, figure, camera state | input, car, character, types of the city | views, a mode by name, another player |
| `src/city`, npc, police, street | crowd, police cases, breakables, garage, contacts | car, roads, guard | views, red or blue, which mode runs |
| `src/views`, look | camera, rectangle, shadows, display | players and city, read only | input, rules |
| `main.ts` | nothing | all | – |

The central types, written in T2:

```ts
interface Player {
  readonly id: number; // 0, 1, …; never compared with a fixed number outside src/modes
  readonly actions: PlayerActions; // what this person presses now
  readonly play: Play; // today's state, unchanged
  place(): PlayerPlace;
}
interface View {
  readonly player: Player;
  readonly camera: PerspectiveCamera;
  readonly rectangle: Rectangle; // shares of the canvas
  readonly page: HTMLElement; // the box of its display
}
interface Rules {
  readonly repair: boolean;
  readonly newCarAfterWreck: boolean;
  readonly question: boolean;
  readonly seats: ReadonlySet<Seat>; // no airplane, pogo stick or room in the race
  readonly actions: ReadonlySet<ActionId>;
}
```

**What enforces it:**

- [moduleBorders.test.ts](../tests/unit/moduleBorders.test.ts) gets the table above as a list of forbidden imports. It has the helper already: [moduleBorders.test.ts:10](../tests/unit/moduleBorders.test.ts#L10).
- The same test counts the lines of main.ts: at most 600.
- ESLint `no-restricted-imports` for each folder shows the same error in the editor ([eslint.config.js](../eslint.config.js) uses this rule already).
- ESLint `no-restricted-syntax` forbids `event.code`, `event.key` and texts such as `"KeyW"` outside `src/input`. Text fields are exceptions that the list names.
- A unit test steps the city with two players and counts: each city part ran once for each step.
- A unit test searches `src` outside `src/modes` for the name of the mode and expects nothing.

### 3.4 One step and one picture

**For whom a slot runs.** Each slot of [frame.ts:69](../src/game/frame.ts#L69) gets one more word: `city`, `player` or `view`. The frame calls a `player` slot once for each player and a `view` slot once for each view. With one player the order is today's order.

**Step by step.** Today each part runs all steps of a picture before the next part begins. For two racers this is unfair: red would drive two steps before blue moves. So the frame gets two groups:

- **Once for each step:** posts, picnic, plane, taking a car, bicycles, boost, vehicles, throws, race, walkers, edge of the map, police, crows, and the movement of people and traffic. All but the last count in steps already.
- **Once for each picture,** with its seconds: clock of the page, sight, door, cameras, cats, sounds, sun, and everything in the picture list.

People and traffic get the seconds of the picture today ([main.ts:1803](../src/main.ts#L1803)). T8 gives them steps.

**This changes something for one player.** At 60 pictures a second there is one step in each picture, and the order stays as it is. Below that, a picture has two or more steps, and the parts now take turns after each step. The game then runs the same at every picture rate, which it does not do today. T1 records both cases before T2 begins: with one step the state must stay equal; with two steps the difference is written down, and the new state must be that of the run with one step. The only exception is what depends on the last picture: cars and people appear and leave where nobody looks, and that is asked once for each picture. This is assumption A-419 and question 7.

One step of the race:

1. Input: each player's actions are read once.
2. Rules: before START the vehicles are held.
3. Each player: boost, then vehicle or walk.
4. Contacts between the players, solved for both at once, so that the order of the list does not matter.
5. City, once: breakables, police, garage, people and traffic, animals.
6. Progress: did the way of this step cross the next gate of that player? The clock counts one step.
7. Each player: the figure. The cameras follow once for each picture.

One picture:

1. Shared: tiles, trees and house levels for all eyes; particles.
2. For each view: rectangle, shadow maps, street furniture, grass, contact shade, crowd, arrow, then draw.
3. For each view: its display. It changes at most once for each picture.

**The finish** is taken inside the step: the share of the way at which the line was crossed gives the exact time. Two racers in the same step are ordered by it. An equal time is a draw.

**The police** keep one part for the city: cars, routes, sirens. Each wanted player has a case with their stars, catch and arrest. The limit of ten cars ([squad.ts:4](../src/police/squad.ts#L4)) counts for the city; two wanted racers get at most five each. A police car belongs to one case, so it never turns from red to blue. An arrest holds only its player. The arrest is filmed by the camera of that player's view alone; the other view keeps its own camera and sees the same figures. The question after a catch is part of [REQ-100](requirements.md); leaving it out in this mode is assumption A-418.

### 3.5 Two places alive with the same limits

- The place of each player counts. When they are more than 360 m apart (twice the ring of 180 m), each gets half of the limits: 30 cars and half of the people. When they are together, they share the whole.
- The number for a player changes by one car at a time, so nothing vanishes when they part.
- A car goes away only when it is more than 200 m from every player and no view sees it. A car near blue goes on while red is across the town.
- The search for new places costs one ring for each player. The search is one part of the "people" and "traffic" times in section 4; its double cost is not verified.

### 3.6 What main.ts becomes

| Lines today | What | Goes to | Task |
|---|---|---|---|
| from [main.ts:381](../src/main.ts#L381) | camera, resize, look, flash | `src/views/open.ts` | T3 |
| from [main.ts:560](../src/main.ts#L560) | posts, breakables, crowd, police models, garage | `src/city/open.ts` | T3 |
| from [main.ts:1916](../src/main.ts#L1916) | effects, pose, contact, drawing | `src/views/picture.ts` | T3 |
| from [main.ts:900](../src/main.ts#L900) | play, figure, cats, picnic, pogo, plane | `src/players/open.ts` | T4 |
| from [main.ts:1715](../src/main.ts#L1715) | walking, line, streets, people | `src/players/onFoot.ts`, `src/city/step.ts` | T4 |
| from [main.ts:1432](../src/main.ts#L1432) | menus, gauges, buttons, maps, dial | `src/ui/page.ts` | T4 |
| from [main.ts:1538](../src/main.ts#L1538) | keys and focus | `src/input/open.ts` | T5 |
| from [main.ts:1985](../src/main.ts#L1985) | the list of the parts | stays, about 250 lines | – |
| from [main.ts:2263](../src/main.ts#L2263) | features and test view | stays, about 150 lines | – |

T3 and T4 only move code. The recorded run must stay equal to the last bit.

## 4. What two views cost

The prototype adds `?twice=dx,dz`. The top half shows the player's camera. The bottom half shows a camera that is moved by dx and dz metres. It draws the crowd in both halves, so the second place is as full as the first. It is a patch outside the repository: `scratch/split42/twice.patch`.

**Counts,** quality high, 1280 × 720, second view 400 m east and 100 m north. Calls and triangles include the shadow maps.

| Place | One view: calls | Triangles | Two views, trees for both eyes: calls | Triangles | Two views, trees sorted for each: calls | Triangles |
|---|---|---|---|---|---|---|
| Start | 163 | 603,932 | 202 | 806,263 | 196 | 594,363 |
| Junction | 90 | 467,665 | 155 | 635,868 | 144 | 520,658 |
| Forest | 52 | 421,996 | 88 | 1,006,938 | 85 | 588,622 |

**Time of the processor** in the scenes of [perf.md](perf.md), with a software graphics driver, in ms for each picture:

| Scene | One view: mean | p95 | Two views: mean | p95 | Pictures over 16.7 ms | Upload for each picture |
|---|---|---|---|---|---|---|
| start | 4.56 | 6.80 | 8.23 | 10.02 | 0 % | 1.1 MB (25 KB before) |
| drive50 | 4.44 | 6.26 | 10.02 | 14.19 | 0.72 % (0.06 % before) | 2.9 MB (0.9 MB before) |
| junction | 4.85 | 6.87 | 9.24 | 12.52 | 0.33 % | 1.1 MB (20 KB before) |
| forest | 3.57 | 4.80 | 4.86 | 6.30 | 0 % | 46 KB (14 KB before) |

The simulation did not get slower (junction: 0.44 ms and 0.47 ms), because the city stepped once. The drawing call did: 1.85 ms and 5.40 ms at the junction.

**Not in the prototype:** the second car and figure, the second display, a second chase, two rings of new cars. **Not verified:** the time on the graphics card. It has to be measured on the laptop, with the patch. The start value is about 10.3 ms for one view on the laptop ([perf.md](perf.md)), so little room is left at 60 pictures a second.

**What the numbers decide:**

1. **Buffers for each view.** Street furniture, signs and contact shade fill one buffer twice in a picture. Probably that is most of the 1.1 MB (not measured for each part). With a buffer for each view only the changes go up.
2. **Trees for the nearest eye.** Sorting the trees again for each view saves up to 41 % of the triangles, but costs up to 1.9 ms of processor time for each view and up to 1.3 MB. Both ways gave the same picture. Measure on the graphics card; begin with the nearest eye.
3. **One set of lights.** The prototype has a second set of sun lights. The number of shader programs rose from 82 to 125. Probably the lights are the cause (not verified). The design keeps one set and changes only the maps.
4. **What to lower, in this order,** until two views keep 60 pictures a second: the far shadow map of the two views is drawn in turns; grass at half density; the reach of the near trees; people from 500 to 350; then the picture size of [REQ-073](requirements.md). The number of cars stays, because the traffic is part of the race.

## 5. Keyboard

### 5.1 Keys of the race

Codes are places on the keyboard (`KeyboardEvent.code`), so they hold for every layout. The label is that of a German keyboard.

| Action | Red: code | Label | Blue: code | Label | Today this key means |
|---|---|---|---|---|---|
| Forward | `KeyW` | W | `ArrowUp` | ↑ | both keys move the one player |
| Back, brake | `KeyS` | S | `ArrowDown` | ↓ | the same; a tap of S calls the car |
| Left | `KeyA` | A | `ArrowLeft` | ← | the same |
| Right | `KeyD` | D | `ArrowRight` | → | the same |
| Boost (hold), run on foot | `KeyQ` | Q | `Slash` | - | Q looks back; `Slash` is free |
| Handbrake | `Space` | Leertaste | `ShiftRight` | ⇧ right | right Shift is boost and run |
| Enter, leave | `KeyF` | F | `Enter` | ↵ | both keys enter |
| Interact, garage | `KeyE` | E | `Backspace` | ⌫ | `Backspace` is free |
| Give up (hold 3 s) | `KeyX` | X | `Period` | . | X loads the plane; `Period` is free |
| Pause for both | `Escape` | Esc | `Escape` | Esc | closes a window |
| Sound on or off, shared | `KeyU` | U | `KeyU` | U | the same |

The table of today is [actionTable.ts:60](../src/game/actionTable.ts#L60). "Give up" and "Pause" are assumptions (A-410, A-411). Running with the boost key is A-412: the owner lists no key for it, and on foot the key is free.

**Off during the race:** look back, call, horn, tank gun (T), load, vehicles (G), pogo (J), picnic (P), paint (C), fly (V), repair (R), map (M), minimap (N), help (H), about (I), options (O), news (L).

### 5.2 Keys that the browser or the system keeps

These facts are known behaviour of browsers and systems. They were **not verified** here on real devices; T13 checks each one by hand.

| Key | What happens | What the design does |
|---|---|---|
| Ctrl+W, Ctrl+T, Ctrl+N | the browser closes or opens a tab; a page cannot stop it | no Ctrl in any set; during a race the page asks before it closes (`beforeunload`) |
| Space, arrows, `Backspace`, `Slash` | the page scrolls, goes back or searches | `preventDefault` on key down for every key of a running set |
| Enter, Space | press a focused button | the focus moves to the canvas at the start; the rule of [input.ts:104](../src/game/input.ts#L104) stays |
| F1, F3, F5, F11, F12, Tab, Alt | belong to the browser | cannot be chosen as own keys |
| Escape | also leaves full screen | pauses, and never does more |
| Shift pressed five times; right Shift held for 8 s | Windows may offer sticky or filter keys | the start screen says how to turn it off; blue can choose another handbrake |
| Too many keys at once | cheap keyboards drop some | the start screen has a key test: it lights up each key that arrives. Red W+D+Q with blue ↑+←+right Shift, then boost and handbrake swapped |

**Loss of focus:** `blur` and `visibilitychange` clear the held keys of all players, as [main.ts:1566](../src/main.ts#L1566) does for one today. A key that is still down counts again only after it was released. In the race the game also pauses.

### 5.3 Own keys (REQ-106)

- **One table.** `src/input/actions.ts` lists the actions, the seats where each works, and the standard keys of three sets: alone, red, blue. A saved set lies on top and holds only the differences.
- **One reader.** `src/input` turns `event.code` into actions of a player. Nobody else reads a key code (rule in 3.3). Today these files do: actionTable.ts, input.ts, minimap.ts, bigMap.ts, overlayKeys.ts, audio/settings.ts, keyHint.ts, touch/core.ts, main.ts. T2 moves their key constants to `src/input/keys.ts` first, so that later tasks do not meet in `src/ui` and `src/audio`.
- **Storage:** `trudering-open-world.keys` holds `{ "version": 1, "sets": { "red": { "boost": ["KeyQ"] } } }`.

| Case | What happens |
|---|---|
| The key is taken in the same set | the dialog names the action and offers to swap. Two actions that never meet may share a key, as Space does for handbrake and jump: the test compares their seats |
| The key belongs to the other racer | the same offer; red and blue may never share a key |
| The key is a shared one (Escape, U in the race; H, O, M … alone) | refused, with the name of the action |
| The browser keeps the key | refused, with the reason; the list is in one place |
| Storage is blocked or full | the keys hold until the page closes, and the dialog says so |
| The saved text is broken, or an action or code in it is unknown | that entry is dropped, the rest stays |
| An older version | a function lifts it to the next version; a newer version than the game knows is left alone and the standard keys apply |
| A game update gives a new action a key that the player uses elsewhere | the player's choice wins; the new action shows as "no key" in the dialog |
| Back to standard | for one action, one set, or all |
| Name of a key | `navigator.keyboard.getLayoutMap()` where it exists; else a table for German and US places; Shift, Space and arrows have names in the four languages |

**Texts.** Every text that names a key gets a placeholder. They are in the key line ([en.ts:73](../src/text/en.ts#L73)), the help ([enMenus.ts:101](../src/text/enMenus.ts#L101)) and in sentences ([en.ts:302](../src/text/en.ts#L302)), in `en`, `de`, `hr` and `zh`. A test searches the texts for key names that are no placeholder. Touch texts name buttons and stay.

**The dialog** is part of the options. A list of actions for each set; Enter on a row waits for the next key; Escape cancels; Delete goes back to standard. It works with the keyboard alone, and a screen reader hears each change.

## 6. The course and the garage

Found and proved on the shipped map with [realWorld.ts](../tests/unit/realWorld.ts). x goes east and z goes south, in metres. The heading is 0 for +z and grows towards +x.

| Gate | Street | x | z | Heading | Kerb to kerb | Between the posts |
|---|---|---|---|---|---|---|
| Start and finish | Bahnstraße | 43.0 | -466.3 | -34.1° | 6.0 m | 9.5 m |
| 1 | Kästlenstraße | -68.3 | -290.8 | -31.7° | 5.2 m | 9.5 m |
| 2 | Reiherweg | -124.8 | -132.5 | 52.4° | 5.6 m | 9.5 m |
| 3 | Turnerstraße | 50.7 | -197.9 | 138.6° | 5.7 m | 9.5 m |
| 4 | Fährtwegl | -122.2 | -506.9 | 146.6° | 4.8 m | 9.5 m |
| 5 | Stieglitzweg | -19.9 | -534.4 | 56.5° | 5.3 m | 9.5 m |

**Wider arches** (owner, 2026-12-31: "the gates over the streets for the race have to be wider. more space."). Until v0.42.0 the posts stood at the kerbs. Now 9.5 m are clear between them. Three arches moved along their street to free ground: gate 2 by 8 m, away from a wall 5.8 m beside the middle; gate 3 by 5 m, away from a lamp; gate 4 by 2.5 m, away from the crown of a pine.

**Two ways from gate 3 to gate 4.** They part behind gate 3 and meet again before gate 4:

| Way | Through | Metres where they differ | Lap | Time from gate 3 to 4 | Lap time |
|---|---|---|---|---|---|
| Short, with tight turns | Scheibmeirstraße, Kästlenstraße | 301 | 1,365 m | 33.9 s | 87.2 s |
| Longer and straighter | Turnerstraße, Wasserburger Landstraße | 327 | 1,391 m | 31.7 s | 85.0 s |

The times are of the careful driver of [driver.ts](../tests/unit/race/driver.ts) in the red car, without boost and without traffic. The short way is 2.2 s slower for this driver. It rewards the handbrake. The long way uses the main road, where more traffic is likely (not measured). Whether both feel worth taking is a question for a test drive (T21). Three laps take about 4 min 20 s.

**The grid.** Both cars stand 1.5 m behind the line, 1.55 m left and right of the middle: red at (46.3, -468.4) and blue at (43.7, -470.1). 1.3 m are free between them. Bahnstraße is straight for 40 m ahead.

**The garage of the tank** stands on a free lawn beside Kästlenstraße: middle (-61.7, -350.1), door towards 59.7°. The house takes 11 m × 6.2 m and the forecourt 12 m. The tank is 7.7 m long and 3.7 m wide. The carriageway begins 22.5 m from the middle of the garage. The ground rises by at most 0.27 m. The course passes it twice on the short way.

**What proves each fact.** The script is `scratch/split42/cityCourse.real.test.ts`. It passed with 10 of 10 tests, ESLint and Prettier. T14 moved it to [tests/unit/race/](../tests/unit/race/cityCourse.real.test.ts), where it reads the lists of the game.

| Fact | Check in the script |
|---|---|
| A gate spans the full street and more | the surface is read every 5 cm for 15 m to both sides: one carriageway, and it ends at least 1.5 m inside the posts. This check threw out a place on Wasserburger Landstraße, where the other carriageway lies beyond a strip |
| Posts are free | nothing solid within 1 m of a post, and no crown of a tree in a post or in the banner |
| Every vehicle passes | a box as wide as the clear way is free from 6 m before each gate to 6 m behind it |
| Two cars fit side by side | both boxes with 30 cm around them are free, and all corners are on the carriageway |
| Both ways are real | the careful driver takes both from both places, without a hit |
| A lap has 1.2 to 1.8 km | length of both lines |
| The garage hides nothing | no road, path, wall, tree or mapped area under it; pictures of the place show a lawn |
| The tank gets out | its box is free on each half metre from the garage to the street |
| It is away from other starts and ramps | more than 60 m and 20 m |

The gates of today count from one side and up to 25 m beside the posts ([run.ts:16](../src/race/run.ts#L16)). The new check counts from both sides and only between the posts. An arch at the wrong time does nothing.

**A tank across a gate** fills the whole street: it is 7.7 m long, and the streets are 4.8 to 6.0 m wide. Between the posts 1.8 m stay free since the arches are wider (2026-12-31). So somebody on foot or on a bicycle gets by over the sidewalk, and a car only when it squeezes past. The gate needs a real crossing between the posts. The rival can also push the tank, wait, or enter it when it is empty (section 2.1). The racer who sits in it loses the same time. This is question 6.

**The line** is a chequered band across the road under the first arch, from kerb to kerb, laid on the ground like the marks of the road. A drive over the sidewalk beside it counts too, when it is between the posts. It belongs to the arch, so it goes when the race goes.

**The garage in the game (REQ-105).** One state for the city: shut, opening, rolling, standing outside. The first press of either player starts it; a second press changes nothing. The tank rolls only when the opening is clear. If something blocks the forecourt, it waits. A tank that stands outside is an ordinary left vehicle that anybody on foot may enter. The prompt shows within 5 m of the door (A-413). In free roam it works with E for one player. Garage and tank come back with a new city only.

## 7. Race Again

| | Reset part by part | Load the page again |
|---|---|---|
| Fresh city | only if every part has a correct reset: crowd, police, posts, trees, fences, parked cars, dents, marks, pieces, garage, left cars, bicycles, borrow lists, timers | by nature |
| Cost to write | large: about 20 parts, and each new part must join | small: one entry in the session storage |
| Risk | a leftover of the race before, found late | a wait |
| Wait | short | the whole start of the game; the time on the laptop is not measured |
| High scores | stay | stay, they are in the local storage |
| Sound and full screen | stay | sound needs a key press, and Start is one; full screen by F11 should stay (not verified) |

**Choice: load the page again.** The owner asks for a fresh city, and only this way proves it. The page writes "city race" and the vehicle into the session storage and loads. The start reads it, opens the start screen of the race and removes the entry. Start then begins the countdown. The game needs no reset code, and one player has no new path.

If the wait on the laptop is longer than 15 s, T19 looks at the slowest part of the start first, before anybody writes a reset.

## 8. The tasks

### 8.1 Order

```mermaid
flowchart LR
  T1["T1 Recorded run"] -->|"proves"| T2["T2 Interfaces"]
  T2 -->|"types"| T3["T3 main.ts: city, picture"]
  T3 -->|"same file"| T4["T4 main.ts: players, page"]
  T4 -->|"opens the front"| Front["T5 to T12<br/>eight people at once"]
  Front -->|"T5, T6, T8, T10 are enough to begin"| T13["T13 First playable check"]
  Front -->|"T5: one table"| T17["T17 Own keys"]
  Front -->|"T7: entering the tank"| T16["T16 Tank garage"]
  T17 -->|"needed to finish"| T13
  T16 -->|"needed to finish"| T13
  T13 -->|"two racers"| Mode["T14, T15, T18, T19, T20"]
  Mode -->|"all merged"| T21["T21 Acceptance"]
```

**Purpose:** shows which task waits for which. **Scope:** T1 to T21.

T1 to T4 have one person at a time. T3 and T4 hand every part a list with one entry. So nobody in the front touches main.ts, except T5 for the block of the keys. T7 and T8 wait until the traffic of REQ-103 is merged, because it changes `src/npc`, `src/cars` and `takeCar.ts`.

**T13 has two halves.** It begins early, as soon as T5, T6, T8 and T10 are merged: two cars, two routes, one arch, drive apart and meet. It is done when T7, T11, T16 and T17 are merged too: then a racer takes an NPC car, each view has its own race display, the garage steps once, and both people play with their own keys. T9 and T12 are not needed for it.

**No two tasks of the front share a file.** T11 has `src/ui` without `keyHint.ts`, `keyLine.ts`, `helpTables.ts` and `optionsOverlay.ts`; those belong to T17. T17 alone changes the texts that exist. T14, T15, T16 and T18 bring their texts in new files that load with their part.

### 8.2 List

"Lines" is a rough guess of changed lines with tests. Moved lines are not counted.

| Task | Outcome | Files | Needs | Tests that can fail | Risk | Lines |
|---|---|---|---|---|---|---|
| T1 Recorded run | six runs with fixed steps, seeds and keys give the same state each time; recorded with one and with two steps in a picture | `tests/perf/recorded.spec.ts`, `src/perf`, `src/game/debug.ts`; clocks and chance in `src/border`, `src/wildlife`, `src/riders`, `src/plane` | – | browser: two runs are equal; one changed key makes them differ | hidden clocks make it flicker | 700 |
| T2 Interfaces | `Player`, `View`, `Rules`, owner of a vehicle, key constants in one file, slots with a scope, one list pass for each step, border test | `src/players`, `src/views`, `src/modes`, `src/input/keys.ts`, `src/game/frame.ts`, `features.ts`, [moduleBorders.test.ts](../tests/unit/moduleBorders.test.ts) | T1 | unit: scope and order with one and two players; borders; browser: recorded run with one step equal, with two steps as in 3.4 | the type of `Game` reaches 13 features | 1,200 |
| T3 main.ts, first half | city and picture have files of their own | `src/main.ts`, `src/city/open.ts`, `src/views` | T2 | recorded run; reference pictures | order of creation changes | 900 |
| T4 main.ts, second half | players and page have files of their own; main.ts under 700 lines | `src/main.ts`, `src/players`, `src/ui/page.ts` | T3 | recorded run; line count | as T3 | 1,000 |
| T5 Input | one table, one reader, a state for each player; main.ts under 600 lines | `src/input`, `src/game/input.ts`, `actionTable.ts`, `actions.ts`, `src/touch/core.ts` | T4 | unit: red and blue at once, blur, focus; lint rule; browser: every key of today still works | a hidden reader of a key | 1,200 |
| T6 Vehicles | a player's own step; boost in the vehicle; contact of two vehicles | `src/game/driving.ts`, `src/car` | T4 | unit: contact is equal when the list is turned round; charge stays in a left car; no repair by rule; recorded run | the feel of driving changes | 1,400 |
| T7 On foot | walking, taking, bicycles and edge for each player | `src/players/onFoot.ts`, `src/game/takeCar.ts`, `borrow*.ts`, `src/border`, `src/throws`, `src/plane`, `src/pogo`, `src/picnic`, `src/cats`, `src/inside`, `src/game/honk.ts` | T4, REQ-103 | unit: the rival's car is not offered, also when left; two avatars do not overlap; recorded run | many small parts | 1,400 |
| T8 Crowd | places as a list; step and show are apart | `src/npc`, `src/wildlife`, `src/crows` | T4, REQ-103 | unit: a car near blue moves on while red is 1 km away; the limit holds; no car vanishes in a view; recorded run | time for the search | 1,300 |
| T9 Police | a case for each player; arrest in both views | `src/police` | T4 | unit: two cases, ten cars; the clock of the race runs on during an arrest; no question by rule; recorded run with a chase | two chases cross | 1,400 |
| T10 Views | two rectangles, each with shadows, furniture, grass and shade | `src/views`, `src/shadows.ts`, `src/look`, `src/meadow`, `src/trees`, `src/roads`, `src/street/index.ts`, `src/signs`, `src/fx`, `src/night` | T4 | browser: a picture of two views; one view equals the reference; counts of calls | graphics card time | 1,500 |
| T11 Page | a box for each view with notes, gauges, dial, hints | `src/ui` without the files of T17, `index.html` | T4 | browser: notes of red show at the top only; one view looks as before | styles by id | 1,100 |
| T12 Sound | two ears, two engines | `src/audio` | T4 | unit: nearer ear counts; two engines are not louder than the limit | muddy mix | 800 |
| T13 First playable check | two cars, two routes, one arch, shared step; drive apart, take an NPC car, meet; garage, damage, traffic and clock step once | `src/modes/cityRace`, one browser test | begin: T5, T6, T8, T10; end: T7, T11, T16, T17 | browser: only who crosses goes on; the other view shows driver and damage; a car near blue moves on; by hand: real keyboard | finds what the front missed | 700 |
| T14 Race rules | rules, course, grid, countdown 5 to START, laps 0/3 to 3/3, give up, pause | `src/modes/cityRace`, course test of section 6 | T13 | unit: both directions, wrong order, waiting under an arch, same step, on foot, blockade; course test | gate skipped at speed | 1,100 |
| T15 Start screen and signs | entry, key test, arches, chequered line, neon arrow, lap display, red and blue frames | `src/modes/cityRace/view` with its texts | T13 | browser: either player starts; hidden on touch with the reason; each view has its own arrow above the traffic | too much on a half picture | 1,300 |
| T16 Tank garage | garage, door, rollout; race and free roam (REQ-105) | `src/city/garage` with its texts | T7 | unit: two presses in one step give one rollout; blocked forecourt; browser: E in free roam | the tank stands in the door | 900 |
| T17 Own keys | dialog, storage, names of keys, placeholders in all texts (REQ-106) | `src/input/dialog.ts`, `src/text`, and in `src/ui`: `optionsOverlay.ts`, `helpTables.ts`, `keyHint.ts`, `keyLine.ts` | T5 | unit: every row of the table in 5.3; browser: change a key with the keyboard alone, reload, play | a text is missed | 1,300 |
| T18 Results | runner-up may finish, names, list of best times | `src/modes/cityRace/results`, storage | T14 | unit: order, tie, given up has no time, name by grapheme (accents, emoji); browser: no name field while one still races | keys of the race land in the name | 800 |
| T19 Race Again | new city by loading, race screen comes back | `src/modes/cityRace/again.ts`, start of main.ts | T15, T18 | browser: after damage, felled posts and a tank outside all is new, best times stay | the wait | 400 |
| T20 Speed | levels for two views, order of section 4 | `src/npc/governor*.ts`, `src/look/fitPicture.ts`, `tests/perf` | T10, T14 | new scene "two racers"; start code budget | not 60 pictures a second | 700 |
| T21 Acceptance | every sentence of the wish has a check; help, README, tech section after B67, pictures | `docs`, `tests/e2e` | all | a whole race of three laps in a browser test; test drive by two people | the feel of the course | 900 |

T14, T15 and T20 can run at the same time after T13. T18 follows T14, and T19 follows T15 and T18. T16 and T17 run beside the rest of the front.

### 8.3 How a task shows that one player notices nothing

- **Recorded run (T1).** It does not exist today. The nearest thing is `?profile` with an end state of a few values ([perf/hooks.ts](../src/perf/hooks.ts)). Six runs: walk, drive, crash and repair, chase and arrest, short race, bicycle. Every 60 steps it writes the place, speed and damage of the player, all traffic, people, police, broken things and the state of the random numbers. T2 to T12 must give equal values.
- **Reference pictures** stay the same without new ones.
- **Speed scenes** of [perf.md](perf.md) are not slower than before within their noise.
- **Start code** grows by at most 3 KB over all tasks together. The mode, its course, the dialog for the keys and the garage load when somebody chooses or needs them. The budget test is [budget.spec.ts](../tests/perf/budget.spec.ts); T2 adds the smaller limit.

### 8.4 Where each part of the wish is met

| Wish | Section | Task |
|---|---|---|
| Either starts; one city; side by side; same model | 5.1, 6 | T14, T15 |
| Countdown 5 to START, one clock, held cars, first crossing earns no lap | 3.4 | T14 |
| Two views, red above blue, each camera follows its avatar | 2.3, 3.4 | T10, T15 |
| Full-width arches, both directions, own sequence, two ways | 6 | T14 |
| Neon-green arrow, laps, no gain by waiting | 2.3 | T14, T15 |
| Wreck: on foot, NPC car, bicycle or tank; no repair | 2.1 | T6, T7, T16 |
| Ramming, scenery, no theft from the rival | 2.1 | T6, T7 |
| Arrest in the city, clock runs on, visible to both | 3.4 | T9 |
| Boost belongs to the car | 2.1 | T6 |
| Tank garage, one rollout, blockade is legal | 6 | T14, T16 |
| Race Again, fresh city, best times stay | 7 | T19 |
| Fastest time, names, runner-up may finish | 8.2 | T18 |
| Keys, prompts, focus, key test | 5 | T5, T15, T17 |
| First playable check | 8.2 | T13 |

## 9. Ten ways in which this can fail

| | What goes wrong | What the design does |
|---|---|---|
| 1 | The graphics card is too slow for two views | T10 is measured before T14 starts; section 4 has the list of what to lower; the picture size follows the load |
| 2 | Something in the city steps twice for two players | only city slots step it; a test counts the steps |
| 3 | A hidden value in a closure mixes red and blue | each part gets the player as an argument; every test of T6 to T9 runs with two players in both orders |
| 4 | The redesign changes the game for one player | T1 comes first; T3 and T4 only move code |
| 5 | A keyboard drops keys, and one racer loses control | key test before the start, own keys, real keyboards in T13 |
| 6 | The right Shift opens a system window in the race | `blur` pauses the race and clears the keys; the start screen warns; blue can choose another key |
| 7 | Traffic is thin or cars vanish when the players part | half of the limit for each place, slow change, "far from all and seen by none" |
| 8 | A fast car jumps over a gate, or both finish in one step | the way of the step is cut with the line; the share of the step orders the two |
| 9 | Eight people change the same files | the front starts after T4; section 8.2 gives each task its own files; main.ts is closed |
| 10 | The race cannot go on: wreck in a bad place, tank in a narrow street, one player gone | on foot every gate counts; an empty tank belongs to nobody; "give up" ends the race for one |

Also likely: the rival drives away in a car whose owner is on foot. The owner test in T7 covers it, also for a wreck.

## 10. Questions for the owner

Each has a default. Work does not wait.

| | Question | Without an answer |
|---|---|---|
| 1 | May the garage tank fire in the race? The key list has no key for it. | No. It may push, block and crush. |
| 2 | May Escape pause the race for both? The clock stands still then. | Yes. Loss of the window does the same. |
| 3 | "Race Again" loads the page and shows the loading bar. Is that wait fine? | Yes, because the city is then surely fresh. |
| 4 | On a slow graphics card: fewer people and less grass first, or a less sharp picture first? | Fewer people and less grass first. |
| 5 | Which car do both get? | The red hatchback; blue gets the same car in blue. |
| 6 | A tank across a gate closes the whole street. May the rival enter it when it is empty? | Yes. Only the car of the start is safe from the rival. |
| 7 | Below 60 pictures a second the game will run a little differently for one player too, the same at every picture rate. Is that right? | Yes, because a fair race needs it. |

**Assumptions** that go into [requirements.md](requirements.md) with their task: A-410 hold X or `Period` for 3 s to give up; A-411 Escape pauses; A-412 the boost key runs on foot; A-413 the garage prompt shows within 5 m; A-414 a name has up to 12 visible characters and the list keeps ten times; A-415 equal times share a place; A-416 at most five police cars for each of two wanted racers; A-417 the race runs by day or at night, as the options say (owner 2026-12-29: "and the night mode works as well?"); A-418 no question and no impounded car after an arrest in the race; A-419 all moving parts take turns after each step.

## 11. Corrections after the first review

A review in a fresh context on 2026-12-29 found eleven faults. These corrections are binding; where they differ from the text above, they win.

| | Correction | Task |
|---|---|---|
| 1 | After a wreck a racer may get on a bicycle. Today a wreck forbids it ([borrowBike.ts](../src/game/borrowBike.ts)); the condition holds only while the rule `newCarAfterWreck` is true. | T7 |
| 2 | Traffic and people take fixed steps, and the picture blends the last two poses. A fast display has pictures without a step, and nothing may judder there. The recorded run has such pictures too. | T1, T8 |
| 3 | The boost charge belongs to the vehicle only when a rule says so. In free roam it stays with the player as today ([A-85](requirements.md#assumptions-to-confirm)). In the race a car of the street starts with a full charge, and a left car charges on. | T6 |
| 4 | Before the front starts, the calls of the police in the driving and in taking a car, the step of the people and the readers of keys take the player as an argument. `src/city/step.ts` belongs to T8. | T4 |
| 5 | The first playable check needs T5, T6, T7, T8 and T10 only. The race display, own keys and the garage are checked when they are merged. | T13 |
| 6 | Who has finished cannot block the other one: the controls lock, and the racer goes off the road with the vehicle that they sit in. An empty tank stays, because a blockade is legal. | T14 |
| 7 | In a race no left car of the start and no tank is cleared away. For all others the game asks for every player and every view. | T7 |
| 8 | At night the light cone of the rival is drawn as that of a traffic car, and their lamps shine. The speed scene of the race has a night run. | T10, T20 |
| 9 | No traffic comes onto the grid and the 40 m ahead of it from the start screen until START. | T14 |
| 10 | The red flash of a speed check is a field of the view, so the flash of one does not blind the other. | T11 |
| 11 | The arrow always shows from START on, also near the arch. An arch is neutral, and only the arrow says whose turn it is. It is a solid body: a round shaft and a cone with light and shade (owner, 2026-12-31). | T15 |

**The shorter way to the first race:** T10 begins with the shared buffers of the prototype, and without grass and contact shade while there are two views. Chases stay off in the race until T9 is merged. T9, T12, T16, T18 and T19 follow after the first race.

**Two views on the graphics card,** measured on 2026-12-29 on the laptop with the prototype, 1280 × 720, high quality, second view 400 m east and 100 m north, one run each, mean of the graphics card in ms for each picture:

| Scene | One view | Two views | Two views at night |
|---|---:|---:|---:|
| start | 10.1 | 10.6 | 10.4 |
| drive50 | 10.2 | 11.0 | 11.3 |
| junction | 10.6 | 9.8 | 11.3 |
| forest | 10.8 | 10.0 | 10.4 |

Fewer than 0.3 % of the pictures took longer than 16.7 ms. Two views were no slower in some scenes; a card that raises its clock under load is a likely reason (not checked). So nothing has to be lowered to begin with.
