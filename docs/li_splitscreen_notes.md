# Facts about the split-screen race, for a post

Each number comes from the code, the tests or a measurement of 2026-12-30. The sources stand at the end.

## In one line

- Two people, one keyboard, one browser tab: a race through the real streets of Trudering, a district of Munich.

## The race

- Red drives in the upper half, blue in the lower half. Each player has their own camera, car, keys, engine sound and display.
- No account, no server, no install. The game runs in the browser, and the best times stay there.
- One lap is about 1.4 km, and three laps are about 4.1 km. A careful driver without traffic needs about 4 minutes and 20 seconds.
- One start arch and five checkpoints stand on real streets: Bahnstraße, Kästlenstraße, Reiherweg, Turnerstraße, Fährtwegl and Stieglitzweg.
- There are two ways from checkpoint 3 to checkpoint 4: 301 m with tight bends, or 327 m on the main road. Our test driver is 2.2 s faster on the longer one.
- A large green arrow above each player points to their own next arch.
- The race begins by day or at night, by chance.

## What makes it fun

- The city goes on: traffic, people with dogs, buses and police share the street with the race.
- Is the car a wreck? Go on by foot, borrow a bicycle, or take the next car from the traffic. Your laps and your time stay with you.
- A tank stands in a garage beside Kästlenstraße. Whoever opens it and gets in first has it. It fires paint.
- A tank across a checkpoint is a legal move.
- You may ram your rival. The car in which your rival started stays theirs. Any other one that they leave empty is free.
- The police hunt whoever breaks the rules. If both do, they hunt both, and up to seven of the ten police cars go after the worse one.
- The clock runs on while the police hold you.

## How it was built

- The wish came in the evening of 2026-12-29. The race was released in the morning of 2026-12-30, less than 14 hours after the release before it.
- The game was made for one player. So first the inside was rebuilt for a list of players, and then the race came on top.
- 46 commits. 249 source files changed, with 17,700 new lines. The tests grew by 22,400 lines, more than the game.
- More than 10,000 unit tests, and browser tests that play the real game: countdown, ramming, wreck, arrest, tank, finish and names.
- A recorded run of the one-player game was compared with the new code, step by step, so nothing changed for one player by accident.
- Each part was reviewed in a fresh context before its merge. One of the faults found: on a Mac a car could drive on after somebody pressed Cmd.
- Ten keys for each player, chosen for a German keyboard. Blue does not use the right Ctrl key: with the W of red it would close the browser tab.
- The start screen tests the keyboard, because many keyboards drop keys when two people press at once.

## Speed

- 60 pictures per second at 1920 × 1080 with two views, by day and at night, on a laptop with a built-in graphics chip (Intel Iris Xe).
- Each picture shows the city twice, once for each player.
- After the release a profile found the worst brakes. The red car now needs 11 drawing commands instead of 55, and it looks the same. A picture of the race needs about 235 commands instead of 379.
- The first version sent 1.1 MB to the graphics chip in each picture, because each half threw away what the other one had chosen. Now it is 36 kB by day.

## Honest limits

- It needs a real keyboard. It does not run by touch.
- Both start in the same kind of car, one red and one blue.
- It was not tested in Safari or on a real Mac.

## Links and credits

- Play: <https://marcelpetrick.github.io/trudering-open-world/?race2>
- Code: <https://github.com/marcelpetrick/trudering-open-world>, GPL-3.0-or-later
- Name the map data in the post: Bayerische Vermessungsverwaltung (CC BY 4.0, changed) and © OpenStreetMap contributors (ODbL). The clips show it in every picture. The sounds that need a credit stand in [media/README.md](media/README.md).

## Where the numbers come from

- The course: [split-screen-design.md](split-screen-design.md) and its [test on the shipped map](../tests/unit/race/cityCourse.real.test.ts).
- Speed: [perf.md](perf.md#v0410-against-v0400), and [the profile after it](perf.md#the-race-for-two-before-v0420-req-073).
- Commits and lines: `git rev-list --count v0.40.0..v0.41.0` and `git diff --shortstat v0.40.0 v0.41.0 -- src` (or `tests`).
- Reviews: [reviews/2026-12-30.md](reviews/2026-12-30.md).
