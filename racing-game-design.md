# Arcade racing game: design

Date: 2026-12-03

## Intent

A single-player 3D racing game in the browser, inspired by Asphalt. The player races five bots around one coastal circuit, drifts to earn nitro, spends it to overtake, and can crash or be crashed into. It should be fun within a minute of opening the page and run smoothly on an ordinary laptop.

## What Raymond decided

- Controls are the arrow keys plus Z, X and C. Nothing else is needed to play.
- 3D, in color, with a mini map.
- One track for now: a coastal road circuit.
- Handling is arcade (easy drifting, lots of grip) but collisions are physical. Cars have mass and get shoved, spun and flipped by a physics engine.
- Z drifts, X burns nitro, C fires a shockwave when the bar is full.
- Five bots with different skill levels on the same grid, plus an Easy / Medium / Hard setting that shifts the whole field.
- Mild catch-up help for bots.
- A wrecked, flipped or stuck car respawns on track automatically after about two seconds.
- Runs in the browser. Graphics can be modest as long as the frame rate is good. Ordinary, natural colors.

Everything below this section is my proposal unless marked otherwise.

## Goals

- 60 fps at 1080p on Raymond's Mac, which is the reference machine. There is no deadline; milestones are cut in the order sound, scenery detail, then Hard-mode ramming if the work runs long.
- A race that stays contested: the player is usually near at least one bot.
- Bots that overtake the player and each other, and that can be overtaken, without visible cheating.
- Crashes that look like the result of the hit that caused them.
- A drift and nitro loop that rewards skill: better drifting means more nitro and faster laps.

## Non-goals

More than one track or car, car upgrades, multiplayer, touch or gamepad input, music, a career mode, and saved progress beyond a best lap time.

## Anti-goals

- Bots that teleport, ignore physics, or get speed the player can see is fake.
- Handling that needs sim-racing skill on a keyboard.
- Visual effects that cost frame rate.

## Approaches considered

1. Rapier physics with its built-in raycast vehicle controller, plus arcade assists on top. Each car is a rigid body with four ray-cast wheels. Drift, steering help and stability are forces and grip changes applied by game code. Collisions between cars and with barriers come from the engine. This is the pick: it gives physical crashes for free and a known starting point for the car. The cost is that the controller is thinly documented, so handling will need tuning by trial.
2. A hand-written arcade car model with no physics engine. The car follows simple steering math and collisions are scripted. Handling is the easiest to tune this way, but crashes would be canned, which conflicts with the decision to have real collisions.
3. Rapier rigid bodies with hand-written wheel and suspension forces. This gives full control of the handling and keeps physical crashes, at the price of writing and debugging the suspension. It is the fallback if the built-in controller resists the drift model.

Raymond left the build method to me, so approach 1 is my call, with 3 as the fallback. The first build milestone tests this choice before anything else depends on it.

## Technology

- TypeScript, built with Vite.
- Three.js with the standard WebGL renderer. The WebGPU renderer is newer, slower in some scenes and not supported everywhere.
- Rapier 3D (the `@dimforge/rapier3d-compat` package) for physics.
- Vitest for tests.
- The HUD and menus are plain HTML and CSS over the canvas. The mini map is a small 2D canvas.

Physics runs at a fixed 60 steps per second. Rendering interpolates between steps so motion stays smooth at other refresh rates.

## Track

The circuit is defined by a closed curve through a list of control points, each with a position, a height and a bank angle. Everything else is generated from that curve: the road surface, the barriers, the racing line, the mini map outline and the lap progress measure.

- Lap length is about 2.5 km, road width about 14 m. A lap takes roughly a minute; a race is 3 laps.
- Features: a long start straight, fast sweeping bends along the sea, one hairpin, a short tunnel through a headland, and gentle climbs and drops. One crest is steep enough for a small jump.
- Barriers run along both sides for the whole lap, so cars cannot leave the circuit.
- Scenery is low-poly and built in code: sea, cliffs, rocks, palms, a few buildings, a sky gradient. Repeated objects are instanced.

## Car

All six cars share one physical model and differ only in paint. Each is a simple low-poly body built in code with four visible wheels.

- Up accelerates, Down brakes and then reverses, Left and Right steer. Steering angle narrows as speed rises so the car stays controllable at top speed.
- Top speed is about 250 km/h without nitro.
- Assists: extra downforce at speed, a gentle pull toward upright when airborne, and reduced steering twitch.

### Drift (Z)

Holding Z while steering cuts rear grip and lets the car rotate into the corner. The car holds a slide while Z is held, and releasing Z restores grip and straightens the car over a fraction of a second. Drifting loses a little speed and fills the nitro bar, faster at higher speed and wider angle.

### Nitro (X)

The bar runs from empty to full. It fills from drifting, airtime, near misses with other cars, and knockdowns, plus a slow trickle over time.

- Pressing X starts a burn that raises acceleration and top speed until the bar empties.
- A marker sweeps along the bar during the first moment of a burn. Pressing X again inside the marked zone gives a perfect nitro: a stronger boost from the same fuel.
- Pressing X again outside the zone, or after the marker has gone, stops the burn and keeps what is left in the bar. There is no penalty, so the player can save toward a shockwave.
- Pressing C with a full bar fires the shockwave: the strongest and shortest boost, using the whole bar. Hitting another car during a shockwave hits it much harder.

### Camera

A chase camera follows behind the car on a spring. The field of view widens with speed and more under nitro, and the camera shakes briefly on impact.

## Collisions, wrecks and respawn

Car bodies collide with each other and with barriers through the physics engine. Two rules sit on top:

- Takedown bonus: a car that hits another while drifting or in a shockwave delivers a stronger shove and earns nitro if the other car wrecks.
- A car is wrecked when it takes an impact above a threshold, stays upside down for more than about 1.5 seconds, or makes no progress for about 3 seconds. The wreck tumbles freely for about two seconds, then the car reappears at the nearest point on the track, facing forward at low speed, and cannot collide with other cars for a moment so it is not hit again at once.

Barriers are forgiving. Scraping or glancing off one costs speed and never wrecks the car. Only a near head-on hit into a barrier at high speed counts as a wreck. Car-to-car hits use a lower threshold.

The same rules apply to the player and to bots.

## Bots

Bots drive the same car through the same inputs as the player: steer, throttle, brake, drift, nitro. They have no separate physics.

- Line: each bot follows a racing line stored as a sideways offset from the track's center curve, steering toward a point ahead of it. The look-ahead distance grows with speed.
- Speed: a target speed for each part of the lap is worked out in advance from how sharp the corner is. The bot brakes to meet it.
- Overtaking: when a slower car is close ahead, the bot shifts its line to the side with more room and passes. Bots also steer around wrecks.
- Nitro: bots drift in corners that suit it, earn nitro the same way the player does, and use it on straights.
- Skill: each bot has its own values for corner speed, braking distance, steering precision, mistake rate, nitro use and aggression. The five bots are spread from slow to fast. The Easy / Medium / Hard setting shifts all of them.
- Shockwave and ramming: bots fire the shockwave on straights when their bar is full. On Easy and Medium they never aim at another car. On Hard, the two most aggressive bots will take a side-by-side chance to shove the player while drifting or in a shockwave.
- Catch-up (my call on the mechanism): a bot far ahead of the player eases off through its driving, with earlier braking and lower corner speed, worth up to about 5% of lap pace. A bot far behind first drives at the top of its skill range and fills nitro faster. If that is not enough it also gets up to 5% more engine power, which is too small to see from the player's seat. The effect fades to zero near the player. If the field still spreads out in testing, I keep the catch-up mild and narrow the skill spread between bots instead.
- Difficulty changes only the bots' skill values, never the car.

## Race flow

1. Title screen with the difficulty choice. Arrows move, Z confirms.
2. Grid start with the player in sixth and a 3-2-1 countdown.
3. Three laps. Position is ranked by laps completed and distance along the track. Checkpoints stop a lap from counting if the car skipped part of it or drove backward.
4. Results screen with finishing order, race time and best lap. Z restarts.

Esc pauses. This is the one key beyond the arrows and Z, X, C, and the game is fully playable without it.

## HUD

- Speed, position (for example 3 / 6), lap count, current and best lap time.
- Nitro bar, with the perfect-nitro zone shown during a burn.
- Mini map in a corner: the track outline, a dot per car, and the player's dot larger and in a different color. North stays up.
- A wrong-way warning.

## Sound

Engine tone, tire squeal, nitro and impact sounds, all synthesized in the browser with no audio files. This is the first thing to cut if time is short.

## Performance

One sun light, simple or blob shadows, no post-processing. Instanced scenery, shared materials, and a draw-call budget of about 200.

## Testing

- Unit tests for the logic that does not need a screen: track curve and progress measure, lap and position ranking, the nitro bar, bot steering and speed targets.
- A headless race test that runs the physics without rendering and checks that all five bots finish three laps without getting stuck, on each difficulty.
- I run the game in the browser at each milestone to check handling, frame rate and visuals.

## Build order

1. Project setup, the track generated from its curve, and one car the player can drive and drift around it. The built-in vehicle controller stays if the car is stable at 250 km/h, takes the crest without flipping, and holds a controllable slide through the hairpin with Z. Otherwise I switch to hand-written wheel forces before going on.
2. Nitro, shockwave, drift tuning and the chase camera.
3. Laps, checkpoints, positions, HUD and mini map.
4. Bots that follow the line, hold a speed profile and finish a race.
5. Overtaking, car-to-car collisions, takedowns, wrecks and respawn.
6. Difficulty setting, catch-up, title and results screens, sound, scenery and performance tuning.

## Left to the builder

Exact numbers for handling, nitro, wreck thresholds and bot skill. The control points of the circuit. The look of the car and scenery within the constraints above.
