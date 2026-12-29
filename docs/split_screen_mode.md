# Trudering Open World — split-screen city race

Two people play on one machine in one browser tab. Each has a camera, an avatar and a car. They can take different streets, meet at the next arch and see who made the better choice. The city, race clock and high scores all run locally.

## From the starting grid to the finish

- **Stage the race.** Either player can select Start on the race start screen. Use one shared instance of the regular city, with moving traffic and pedestrians active throughout the race. Paint a black-and-white chequered start/finish line across the road beneath the first arch. Place both players side by side just behind it in separate cars of the same model and condition.
- **Start together.** Both views show the same countdown: **5 → 4 → 3 → 2 → 1 → START**. Hold both cars on the grid until START, then release them and start the shared clock on the same simulation tick. The initial crossing begins the route and earns no lap.
- **Stack the views.** Give each player a full-width view with a horizontal divider. Proposed assignment: red on top, blue below. Each camera follows its own avatar, including on foot. Both players can see each other whenever they are within the camera's view.
- **Choose your route.** Each arch and its crossing zone span the full street from kerb to kerb. Crossing from either direction counts, including at the start/finish line, when that gate is next in the racer’s sequence. For the first course, use one start/finish arch and five checkpoints. Pick at least one pair of gates with two viable approaches, such as a longer straight road and a shorter route with tight turns.
- **Follow your own arrow.** Each half of the screen shows a large neon-green arrow floating above the racer’s head or vehicle, visible above pedestrians and traffic and pointing directly toward that player's next arch, even when the players are chasing different gates. Show completed laps from 0/3 to 3/3. Credit a lap only after that player crosses every checkpoint in order and returns across the finish line. Waiting under an arch earns no extra crossings.
- **Keep racing after a wreck.** The driver gets out and continues on foot. They can take an NPC car, grab a parked bicycle or pick up the garage tank. Cars generally offer more speed than cycling or walking. Repair is disabled for the whole race, including replacement vehicles. The next gate, lap count and timer stay with the avatar through every change.
- **Race through the live city.** Shortcuts are legal as long as gates are crossed in order. Rivals can ram one another, hit NPC traffic and destroy scenery under the regular game's rules. Players cannot steal the other racer's car. Each player's usual vehicle-entry key works for eligible vehicles.
- **Police arrests.** When police catch a racer, the regular police beating animation plays at the arrest location. The race clock keeps running while the arrested player is detained. The other player can keep driving and see the same arrest in progress when passing the scene.
- **Turbo belongs to the car.** Each car tracks its own boost charge. Using red's boost leaves blue's charge untouched. Changing cars gives the driver access to the charge already in that vehicle.
- **Tank blockades.** Parking the tank across a gate or the finish line is a legal tactic, even if it blocks passage completely. The gate still requires an actual crossing.
- **Rematch.** Race Again starts a fresh city with ordinary traffic and pedestrians, intact scenery and the tank back in its garage. Reset vehicle damage, boost, arrests, timers and lap progress. Keep the saved local high scores.
- **Record the result.** The fastest time over three complete laps wins. Offer each finisher a name entry and save their course, name and elapsed time in a local high-score list, fastest first. An incomplete race has no three-lap time. The original finish rule lets the runner-up complete their race. Defer keyboard name entry until racing has ended so typing cannot affect a racer still driving. See the remaining clarification below.

## One German QWERTZ keyboard

Both players use the same keyboard on one computer. Red sits on the left and blue on the right. Proposed default bindings use the main keyboard and work without a number pad.

| Action | Red | Blue |
| --- | --- | --- |
| Accelerate / move forward | W | ↑ |
| Brake or reverse / move back | S | ↓ |
| Steer or move left / right | A / D | ← / → |
| Turbo boost (hold) | Q | - (German hyphen key, immediately left of right Shift) |
| Handbrake (hold) | Space (Leertaste) | Right Shift (Umschalt rechts) |
| Enter / leave a vehicle | F | Enter (Eingabe) |
| Interact / open garage | E | Backspace (Rücktaste) |

Show each player's own key in their on-screen prompts. Use physical key codes, including Minus on the German keycap (browser code `Slash`) and `ShiftRight`. The suggested right Ctrl (Strg rechts) would combine with red's W into the browser's close-tab shortcut, so use the hyphen key for boost.

During play, handle both players' held keys independently and suppress normal page actions such as scrolling with Space or the arrows. Clear held inputs when focus is lost. Test on a real German keyboard with red holding W + D + Q while blue holds ↑ + ← + right Shift. Repeat with boost and handbrake swapped between players to catch keys that the keyboard fails to register together.

## Tank garage in the city

In free roam or during a race, approach the large garage on foot and press the interaction key (E for red, Backspace for blue) to open it. Show the interaction prompt within reach of the door. Once the opening is clear, the tank rolls onto the forecourt, stops and becomes available through the usual vehicle-entry control. In shared play, both players see the same door and tank. Simultaneous interaction must produce only one rollout.

## First playable check

Update traffic, vehicle damage, garage state and race time once per simulation step. Render the same city from two cameras, each with its own inputs and race display. Check any existing logic that activates traffic only near one avatar. A car must keep moving near the blue player even when the red player is across town.

Start with two cars, two street routes and a single arch. Drive apart, take an NPC car and meet again. Check that the other view shows the correct driver and damage, and that crossing the arch advances only the player who crossed it. Test simultaneous steering and braking on the intended input devices before laying out the full course.

## Remaining clarification

The original request lets each player finish. The later phrase “both stop” could refer to a shared pause or to ending both runs at the first finish. Confirm which behavior is intended. For the prototype, assume ordered gate crossings count on foot, on a bicycle and in any eligible vehicle.
