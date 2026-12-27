<!-- markdownlint-disable MD041 -->

This is the text of the owner of 2026-12-26, word for word: the 23 change requests CR-01 to CR-23; the links to the requirements are in the [table below the text](#requirements-of-the-change-requests).

# Trudering Open World — change requests

All change requests in this document apply to the existing game in [marcelpetrick/trudering-open-world](https://github.com/marcelpetrick/trudering-open-world). Each checkbox describes a playtest or review that can be used to accept the change. Suggested controls, timings and dialogue are identified where the exact choice is open.

## Prioritized implementation plan

Start in planning mode. Inspect the current repository, identify requests already implemented, map dependencies and shared files, then record the work order and acceptance checks before editing. The following order is proposed for the build.

| Order | Work | Exit check |
| --- | --- | --- |
| 1 · Measure first | Profile current pedestrian and traffic density (CR-20). Identify the frame-time budget and target device profiles. | Save repeatable baseline routes, counts and timings before increasing density. |
| 2 · Shared controls and immediate improvements | Start localization (CR-06), then repair, boost, horns, paint stripes, summon, hedges, map markers and higher jump ramps (CR-01, 05, 10–12, 14, 18, 22). | Review keyboard and touch bindings, translated controls and vehicle behavior together. |
| 3 · World and street life | School map accuracy, pedestrians with dogs, reactions, school bus, adaptive population, forest wildlife and the kids’ bicycle (CR-07–09, 13, 20–21, 23). | Verify mapped features and passenger behavior. Repeat the density benchmark with the new actors active. |
| 4 · Pursuits | Speed checks, reinforcements and tank extraction (CR-02–04). | Exercise a ten-car chase with traffic present and check frame times and gameplay. |
| 5 · Flight and paint | Airplane speed, steerable parachute, balloon drops and tank paint shots (CR-19, 15–17). | Playtest flight at full speed, landing, impacts and reload. |
| 6 · Integrated release review | Revisit all twenty-three requests, localization coverage and performance on the combined build. | Rerun acceptance checks and benchmark routes. Record measured results and outstanding blockers. |

Use **up to eight concurrent subagents** during implementation. Assign independent work by subsystem and give shared input, simulation and localization files a single integration owner. Between stages, have a reviewer inspect the integrated changes against the acceptance checks. Fix findings, rerun affected tests and repeat the review before dependent work proceeds.

## CR-01 · Hold to repair in three seconds

Increase the existing hold-to-repair rate to 100 percentage points in three seconds. Apply the rate both to the R key and to the touch **Fix** button, wherever repair is already available.

- [ ] From zero health, a continuous three-second hold reaches 100%. From 50%, it takes 1.5 seconds.
- [ ] Releasing the control stops repair at the current value. Holding it again resumes. Verify the timing at different frame rates.

## CR-02 · Random roadside speed checks

Randomly choose suitable roadside locations for speed cameras (Blitzer). Place a patrol car and a visible officer nearby at every active camera. Orient the camera toward the traffic it monitors and give the patrol car a route onto the road.

- [ ] Across several new sessions, camera locations vary. At each location, drive past at the local limit, then above it. Only the speeding pass produces a flash and an on-screen ticket.
- [ ] With police chases enabled, that ticket starts a pursuit immediately. Remaining in the detection zone produces only one ticket for that pass. The existing police-chase option still controls whether officers pursue.

## CR-03 · Escalating police reinforcements

During a chase, ramming or driving over another patrol car calls in more officers in pursuing cars. Dispatch has an unlimited supply over the course of a pursuit, with a maximum of **ten pursuing police cars visible on screen at once**.

- [ ] Repeatedly hit separate patrol cars. Pursuit builds until ten cars can be seen actively following the player. A sustained collision with one car counts as one incident.
- [ ] Continue beyond the first ten dispatched cars. As cars drop out, replacements can arrive by road. Check the visible cap during arrivals as well as during steady pursuit.

## CR-04 · Officers can pull the player from a stopped tank

During a pursuit, a tank that gets stuck and stands still briefly gives an officer time to approach on foot and pull the player out. Measure movement on the ground so a tank pushing against a wall counts as stopped even with the accelerator held.

- [ ] With the tank pinned and an officer nearby, the officer reaches the hull, the player visibly exits, and the game enters its caught state exactly once.
- [ ] A brief pause, an officer still too far away, or driving clear before the officer reaches the hull does not trigger extraction. Start playtesting with a two-second standstill and tune the delay.

## CR-05 · Shift boost and tachometer gauge

While driving, hold **Shift** to boost. Apply **5× the current vehicle’s normal acceleration** before traction limits. Keep the vehicle’s own handling and surface grip in the calculation. Add a charge gauge beside the tachometer. On foot, Shift still runs.

- [ ] A full charge supports five seconds of continuous boost. From empty, the gauge reaches 100% after twenty seconds without boost. Suggested partial-use behavior is linear drain and recharge, so a one-second burst recovers in four seconds.
- [ ] Compare the same vehicle and starting speed with and without boost. Verify the acceleration multiplier, then repeat on asphalt and grass and during a turn. Boost must respect the available tyre grip. Keep the existing top-speed setting.
- [ ] Make boost available through the driving touch controls and show when it is active or depleted.

## CR-06 · Language selection and complete localization

English is the default. Add **English**, **Hrvatski**, **中文（简体）** and **Deutsch** to Options. Simplified Chinese is the proposed written form for Mandarin. Apply the selection immediately and remember it after reload.

- [ ] Move all player-facing strings into translation resources, including existing menus, help, control hints, HUD, missions, options, tickets, chase and repair messages, boost and horn labels, and dialogue subtitles.
- [ ] Check that all four languages cover the same keys, formatted values, and plural forms where needed. Play through the new features in each language and check Chinese glyphs, Croatian diacritics and longer German labels on desktop and phone.
- [ ] German and Polish street dialogue can retain its spoken character while subtitles follow the selected UI language.

## CR-07 · Pedestrians walking dogs

Add leashed dogs to some pedestrian routes. Include at least three distinguishable breeds, for example a poodle with a rounded coat, a German shepherd with upright ears and a small Chihuahua. Match the pedestrians’ existing blocky art style.

- [ ] Spot all three breeds in play. Each dog has a visible leash connected to its walker.
- [ ] Follow a pair through a corner, a pause and a jog. The dog follows the same accessible route and adjusts its pace without dragging the leash through fences or leaving its walker behind.

## CR-08 · Near-miss heckles, angry motorists and witnesses to damage

Expand the existing pedestrian lines with funny shouts and quieter afterthoughts. When the player narrowly misses a pedestrian, that pedestrian reacts. When the player crashes into an occupied civilian car, the car stops and **at least one occupant gets out and yells at the player**. Pick a line that fits the incident. Avoid repeating a line immediately or playing a crowd of overlapping voices.

| Trigger | Suggested German line | Suggested Polish line |
| --- | --- | --- |
| Pedestrian dodges, then mutters | „Und ich zahl sonst Eintritt für die Achterbahn.“ | „A ja jeszcze płacę za kolejkę górską…” |
| Dog walker checks the leash | „Alles dran, Waldi? Gut. Bei mir auch.“ | „Wszystkie łapy całe, Fafik? U mnie też.” |
| Rear-ended driver steps out | „Wolltest du mit? Ich hab auch Türen!“ | „Podwieźć cię? Przecież mam drzwi!” |
| Owner inspects the dent | „Mei. Jetzt ist die andere Seite zu glatt.“ | „No pięknie. Teraz z drugiej strony jest za gładko.” |

Occasionally, after getting out and reacting to the crash, the driver looks at the damage, says **„erstmal eene rochn“**, then takes out a cigarette and lights it. Preserve the dialect wording in the German audio and subtitle. Provide localized subtitles through CR-06.

- [ ] Trigger this variant and check the sequence: the driver exits the damaged car, delivers the line, then visibly lights the cigarette. The sequence plays once for that incident. Other crashes still draw from the existing reactions.
- [ ] Trigger a near miss, a rear-end collision and a repeat encounter. Confirm that the correct character reacts, that an occupant actually exits the struck car, and that further physics contacts from the same crash do not restart the scene.

When the avatar damages property on foot or in a vehicle, a nearby pedestrian who sees it turns toward the avatar and yells. Use the existing dialogue and subtitle system. Give witnesses lines that fit the damage, such as „Die Hecke hat dir doch nix getan!“ after the player crushes a hedge.

- [ ] Break a fence or knock down a sign in view of a bystander. The witness addresses the player when the damage occurs. Harmless contact, an unrelated traffic collision or a pedestrian out of sight does not trigger this reaction.
- [ ] Crush several hedge sections in one pass. Treat the pass as one incident and stagger witness and driver reactions so the lines can be heard.

## CR-09 · Recheck aerial and map features around all three schools

Review the three existing 1 km school areas against the latest suitable Bavarian orthophotos and OpenStreetMap features available to the project. Compare the shipped geometry with both sources, correct discrepancies, and record the imagery date and map extract used. Where imagery hides a feature or sources disagree, record the uncertainty.

| Project school | Map anchor | Specific review |
| --- | --- | --- |
| Turnerschule | Turnerstraße 46 | Trace the school grounds, playground footprints, fence runs, gates, entrances and sports areas. |
| Markgrafenschule | Markgrafenstraße 33 | Check the same features and their orientation relative to buildings, paths and streets. |
| Feldbergschule | Feldbergstraße 85 | Check the same features, including the explicitly requested Sportplatz, its outline, access and boundaries. |

- [ ] Walk the approaches and inspect each site from above. Verify the position, scale and orientation of playgrounds, fences and sports facilities against the references, including missing or misplaced features around the grounds.
- [ ] Check that visible gates and paths are passable where mapped and that intact fence collision follows the visible fence. Record a before/after view per school and any unresolved feature for later verification.

School anchors and coverage come from the [project requirements, including REQ-049 and REQ-069](https://github.com/marcelpetrick/trudering-open-world/blob/main/docs/requirements.md). The [project data-source notes](https://github.com/marcelpetrick/trudering-open-world/blob/main/docs/research.md) describe the survey and map datasets. The aerial comparison is implementation work to be carried out.

## CR-10 · A horn for every vehicle type

Provide one consistent **Honk** hotkey. Give each player-controlled vehicle type a recognizable sound. Suggested sounds include a two-tone car horn, a short buggy beep, a low tank horn and a playful signal for the toy airplane. Include the pogo stick’s ride mode with a small bell or squeak. Expose the action in touch controls and translated help.

- [ ] Select an unused binding after checking the current control map. Suggested key: **B**, if free. **H** already opens Help.
- [ ] Cycle through every playable vehicle type, press the same key and verify the corresponding sound. Swap vehicles and repeat. Honking respects mute and a key press produces one clean onset.

## CR-11 · Blue regular car with twin white stripes

When the player selects the **regular car** and the **blue** colour together, show a blue muscle-car-style finish with **two white longitudinal racing stripes**. The requested visual reference is the blue cheat-code car from Age of Empires. Use the game’s own car mesh and an original stripe treatment. Run both stripes over the hood, roof and trunk with a visible blue gap between them.

- [ ] Select the regular car in blue. Check the two stripes from the front, above and behind, both in the picker (where previewed) and while driving.
- [ ] Change only the colour, then change only the vehicle type. This special finish appears only for the blue regular car. Switch back to restore it.

## CR-12 · Tap S on foot to summon the car

When the player is a pedestrian, a single tap of **S** calls their car using the existing summon behavior. The car drives to the player. The documented control currently requires two taps. To preserve backward walking on the same key, treat a short press and release as a summon and a sustained press as movement.

- [ ] Leave the car behind, walk away, then tap S once. The existing car drives to the player and stops within boarding distance.
- [ ] Hold S to walk backward, then release it. Releasing after a hold does not summon the car. Repeated taps during an active summon do not dispatch a second car.
- [ ] In a vehicle, S continues to perform its existing driving or flying action. Update the translated keyboard help and keep the existing touch **Call car** action available.

## CR-13 · Drive a school bus and carry passengers between bus stops

Add a school bus to the existing vehicle selector. Place waiting pedestrians at mapped bus stops (Bushaltestellen). When the player brings the bus to a full stop alongside a waiting area, pedestrians there automatically board. They ride along until the player stops at another bus stop, where they get off onto the pavement. If people are waiting there too, arriving passengers get off first, then the waiting group boards.

- [ ] Select the school bus, drive to a stop with waiting pedestrians, and come to a full stop. Watch the waiting pedestrians enter the bus and travel with it.
- [ ] Drive past a second stop without stopping, then stop between bus stops. Passengers stay aboard in both cases.
- [ ] Stop at a different mapped bus stop with nobody waiting. Passengers still get off and continue as pedestrians. Repeat at a stop with a waiting group to verify drop-off and pickup in the same visit.
- [ ] Remain parked after boarding. The same riders stay aboard until a later stop, and each passenger boards or exits only once per visit.
- [ ] Include the bus in the per-vehicle horn check (CR-10) and translate its vehicle-picker label (CR-06).

## CR-14 · All cars can crush hedges at 10 km/h

Make hedges easy to drive through. A single impact at 10 km/h must crush the struck hedge section and let the vehicle pass. Apply this to every drivable road vehicle, including the regular car, buggy, tank and school bus.

- [ ] With each vehicle, drive straight into an intact hedge at 10 km/h with boost off. On first contact, the struck section visibly gives way and the vehicle passes through the opening.
- [ ] Repeat above 10 km/h and verify the same behavior. Test the speed at impact so collision-induced slowing does not prevent the hedge from giving way.

## CR-15 · Steer the parachute and animate the landing

After leaving the airplane with V, the player can steer the open parachute gently left or right. Gravity keeps the character descending throughout the turn.

- [ ] Jump from the same position and heading three times. Neutral input, left input and right input produce three visibly different landing points. Suggested controls are A/D, the arrow keys and equivalent touch controls.
- [ ] At touchdown the character plants their feet, bends their knees to absorb the landing, and straightens as the canopy settles. Play the animation once and transition smoothly to walking.

## CR-16 · Drop water or paint balloons from the airplane

While flying, let the player choose and drop water or paint balloons. Both burst with a large visible splash and an audible splat on first contact with a pedestrian, the ground or a building.

- [ ] Drop each type over open ground and against a house. Water sprays outward and dissipates. Paint leaves a coloured splatter on the surface it hits, including vertical walls.
- [ ] Hit a pedestrian with each type. Suggested reactions are shaking off water droplets and inspecting a coloured blotch on their clothing. Each balloon bursts once.
- [ ] Provide keyboard and touch actions for choosing and dropping balloons. Keep V available for the parachute jump and include the new controls in translated help.

## CR-17 · Fire paint balloons from the tank

Give the tank a dedicated firing hotkey. Each press while ready launches one paint balloon in a visible arcade-style arc. The balloon bursts against the first house, street or other solid scenery it touches, leaving a coloured splat at the contact point. Reuse the paint effect from CR-16.

- [ ] From the tank, use a free key binding to send a balloon toward a nearby facade, then try open ground. The player can see the balloon arc through the air and the paint appear where it lands.
- [ ] After each shot, show a reload indicator. Pressing or holding the key during reload cannot queue extra shots. Once ready, a fresh press fires the next balloon. Suggested initial reload time for playtesting is two seconds.
- [ ] Check that firing and honking use different controls. Include the firing action in translated keyboard help and the tank’s touch controls.

## CR-18 · Make map markers larger and easier to spot

Increase the on-screen size of existing map markers, especially on the full map opened with **M**. Give the icons a contrasting outline or backplate so locations remain easy to spot over streets, buildings and green areas. Keep each marker anchored to its actual map position as the view pans or zooms.

- [ ] Open the full map at its default zoom. Compare the same view before and after the change. The player, destination and existing points of interest are visibly larger and distinguishable at a glance.
- [ ] Zoom out to the widest overview, then zoom in on a busy area. Maintain a legible minimum icon size and keep nearby markers distinguishable. Enlarged icons must still indicate the correct location.
- [ ] Check the full map on desktop and phone, then check the smaller HUD map. Scale markers for each view so they remain visible while leaving nearby streets readable.

## CR-19 · Raise the airplane’s top speed to 200 km/h

Let the toy airplane launched with **V** reach **200 km/h** in level flight, matching the requested top speed of the red car. Use the existing flight controls, including **Shift** to fly faster.

- [ ] Launch with V, fly straight and level, and hold the fastest forward-flight input. The airplane accelerates to 200 km/h and holds that speed under continued input.
- [ ] Verify actual horizontal travel at top speed. In nine seconds of straight, level flight at a steady 200 km/h, the airplane covers approximately 500 metres.

## CR-20 · Add pedestrians and civilian traffic when performance allows

Make quiet streets feel inhabited with more walking pedestrians and moving civilian cars. Establish how much simulation and rendering time is available before raising either population. Use the measurements to choose count limits and thresholds for each supported performance profile.

- [ ] **Baseline first.** On desktop and a representative phone, repeat the same route through a quiet street, a busy junction and a chase. Record the device, browser, settings, visible pedestrian and car counts, median and 95th-percentile frame times, and noticeable stalls. Set the target frame-time budget before comparing builds.
- [ ] **Test capacity.** Repeat with pedestrians and cars increased separately, then together. Choose a cap from the measured results. Confirm that the player actually encounters more of both on the quiet route.
- [ ] **Adapt gradually.** After a sustained interval below the frame-time budget, add small batches on valid routes just outside the player's view. At the budget, pause optional spawns. Under sustained load, let distant ambient actors leave and use a cooldown before increasing density again.
- [ ] **Protect active gameplay.** Keep visible actors, pursuing police, boarding passengers and pedestrians currently interacting with the player. Reserve capacity for those systems when choosing the ambient cap.
- [ ] **Review the integrated result.** Compare baseline and final measurements on the same routes. Check for frame-time spikes, visible popping, and repeated spawn/despawn cycles. If the target device has no spare capacity, retain its measured baseline density.

## CR-21 · Frequent fawns and occasional wolves in wooded areas

Populate mapped woodland with plenty of fawns (young deer) and only a few wolves. A player exploring forest paths should regularly spot fawns between the trees. Seeing a wolf should be an occasional encounter. Choose spawn points on accessible forest ground and use separate population limits for the two species.

- [ ] Walk the same woodland route across several spawn seeds. Record sightings by species. Fawns should be easy to find and consistently outnumber wolves across the sample. Confirm a wolf can appear without requiring one on every visit.
- [ ] Inspect spawn locations near woodland boundaries. Both species should appear on forest ground, clear of buildings, roads and obstacles.
- [ ] Include a woodland route in the CR-20 performance comparison. When frame time is tight, pause new wildlife spawns and preserve the preference for fawns when spawning resumes.

## CR-22 · Higher ramps and applause for each new ramp jump

Raise the takeoff end of the existing vehicle ramps and adjust their slope and collision surface together. Keep the approach smooth so vehicles can drive onto the ramp and launch higher. Play a short crowd sample with cheering and clapping when a vehicle leaves a ramp and begins a new jump.

- [ ] Compare jumps before and after the change using the same vehicle, ramp, approach and entry speed. The revised ramp gives a higher peak and more airtime. Check each existing ramp for a catch at the base or an obstruction in the flight path.
- [ ] Take off, land, then jump again. Hear the crowd once per takeoff, including jumps shorter than the personal record. Bounces on landing, driving alongside a ramp and ordinary kerbs do not trigger it. The cue respects the existing sound toggle.

## CR-23 · Kids’ bicycle with a cat on the rear rack

Add a small, player-rideable bicycle with a handlebar bell, a front basket and a rear luggage rack (Gepäckträger). One cat perches on the rear rack as a passenger. Give the pair a playful detail: when the rider rings the bell, the cat briefly perks up its ears, then resumes watching the street.

- [ ] Mount the bike, steer, brake and dismount. While pedalling, the rider’s feet follow the pedals on opposite sides of the crank, knees bending in turn. When coasting, the feet rest on the pedals while the wheels keep turning.
- [ ] Inspect the moving bike from the side. The basket is visible at the front and exactly one cat rides on the rear rack. Its tail bobs over bumps and it stays seated through turns and stops.
- [ ] Press the shared horn key or tap its touch control (CR-10). Hear a bicycle-bell ring and see the cat react. The bell respects mute. Include the bike and bell labels in all four UI languages (CR-06).

## Requirements of the change requests

This table is not part of the owner's text. The first requirement of each row holds the main change. In the requirements, a mark such as CR-01.2 names the second checkbox of CR-01. The state is in the [plan](plan.md#change-requests-of-2026-12-26).

| Request | Requirements | Choices |
|---|---|---|
| CR-01 · Hold to repair in three seconds | [REQ-030](requirements.md#requirements), [REQ-036](requirements.md#requirements) | [A-28](requirements.md#assumptions-to-confirm) |
| CR-02 · Random roadside speed checks | [REQ-094](requirements.md#requirements), [REQ-022](requirements.md#requirements) | [A-94](requirements.md#assumptions-to-confirm), [A-14](requirements.md#assumptions-to-confirm) |
| CR-03 · Escalating police reinforcements | [REQ-061](requirements.md#requirements), [REQ-051](requirements.md#requirements), [REQ-082](requirements.md#requirements) | [A-61](requirements.md#assumptions-to-confirm), [A-50](requirements.md#assumptions-to-confirm), [A-53](requirements.md#assumptions-to-confirm), [A-79](requirements.md#assumptions-to-confirm) |
| CR-04 · Officers can pull the player from a stopped tank | [REQ-095](requirements.md#requirements), [REQ-051](requirements.md#requirements) | [A-95](requirements.md#assumptions-to-confirm) |
| CR-05 · Shift boost and tachometer gauge | [REQ-085](requirements.md#requirements) | [A-85](requirements.md#assumptions-to-confirm), [A-63](requirements.md#assumptions-to-confirm) |
| CR-06 · Language selection and complete localization | [REQ-084](requirements.md#requirements) | [A-84](requirements.md#assumptions-to-confirm) |
| CR-07 · Pedestrians walking dogs | [REQ-087](requirements.md#requirements), [REQ-026](requirements.md#requirements) | [A-87](requirements.md#assumptions-to-confirm), [A-7](requirements.md#assumptions-to-confirm), [A-59](requirements.md#assumptions-to-confirm) |
| CR-08 · Near-miss heckles, angry motorists and witnesses to damage | [REQ-088](requirements.md#requirements), [REQ-028](requirements.md#requirements), [REQ-031](requirements.md#requirements) | [A-88](requirements.md#assumptions-to-confirm), [A-25](requirements.md#assumptions-to-confirm), [A-29](requirements.md#assumptions-to-confirm) |
| CR-09 · Recheck aerial and map features around all three schools | [REQ-089](requirements.md#requirements), [REQ-018](requirements.md#requirements), [REQ-049](requirements.md#requirements), [REQ-069](requirements.md#requirements), [REQ-070](requirements.md#requirements) | [A-89](requirements.md#assumptions-to-confirm), [A-7](requirements.md#assumptions-to-confirm), [A-67](requirements.md#assumptions-to-confirm), [A-69](requirements.md#assumptions-to-confirm) |
| CR-10 · A horn for every vehicle type | [REQ-086](requirements.md#requirements) | [A-86](requirements.md#assumptions-to-confirm), [A-81](requirements.md#assumptions-to-confirm) |
| CR-11 · Blue regular car with twin white stripes | [REQ-083](requirements.md#requirements) | [A-80](requirements.md#assumptions-to-confirm) |
| CR-12 · Tap S on foot to summon the car | [REQ-071](requirements.md#requirements), [REQ-006](requirements.md#requirements), [REQ-030](requirements.md#requirements) | [A-70](requirements.md#assumptions-to-confirm) |
| CR-13 · Drive a school bus and carry passengers between bus stops | [REQ-090](requirements.md#requirements), [REQ-058](requirements.md#requirements) | [A-90](requirements.md#assumptions-to-confirm) |
| CR-14 · All cars can crush hedges at 10 km/h | [REQ-059](requirements.md#requirements) | [A-57](requirements.md#assumptions-to-confirm) |
| CR-15 · Steer the parachute and animate the landing | [REQ-071](requirements.md#requirements) | [A-70](requirements.md#assumptions-to-confirm) |
| CR-16 · Drop water or paint balloons from the airplane | [REQ-096](requirements.md#requirements) | [A-96](requirements.md#assumptions-to-confirm) |
| CR-17 · Fire paint balloons from the tank | [REQ-097](requirements.md#requirements), [REQ-058](requirements.md#requirements) | [A-97](requirements.md#assumptions-to-confirm), [A-58](requirements.md#assumptions-to-confirm) |
| CR-18 · Make map markers larger and easier to spot | [REQ-063](requirements.md#requirements), [REQ-054](requirements.md#requirements) | [A-62](requirements.md#assumptions-to-confirm), [A-48](requirements.md#assumptions-to-confirm) |
| CR-19 · Raise the airplane’s top speed to 200 km/h | [REQ-057](requirements.md#requirements), [REQ-064](requirements.md#requirements) | [A-56](requirements.md#assumptions-to-confirm), [A-63](requirements.md#assumptions-to-confirm) |
| CR-20 · Add pedestrians and civilian traffic when performance allows | [REQ-091](requirements.md#requirements), [REQ-026](requirements.md#requirements) | [A-91](requirements.md#assumptions-to-confirm), [A-18](requirements.md#assumptions-to-confirm), [A-59](requirements.md#assumptions-to-confirm) |
| CR-21 · Frequent fawns and occasional wolves in wooded areas | [REQ-092](requirements.md#requirements) | [A-92](requirements.md#assumptions-to-confirm) |
| CR-22 · Higher ramps and applause for each new ramp jump | [REQ-067](requirements.md#requirements) | [A-66](requirements.md#assumptions-to-confirm) |
| CR-23 · Kids’ bicycle with a cat on the rear rack | [REQ-093](requirements.md#requirements), [REQ-058](requirements.md#requirements), [REQ-068](requirements.md#requirements) | [A-93](requirements.md#assumptions-to-confirm), [A-57](requirements.md#assumptions-to-confirm), [A-68](requirements.md#assumptions-to-confirm) |
