# Beamer Adventure – working notes

A cute white stickman, controlled with an Xbox controller, walks/climbs over the real living room projected by a beamer. Python stdlib server (`server.py`) + static front end (`static/`: Canvas 2D, vendored Matter.js, synthesized Web Audio). Free toy, no goals.

## Rules from the user (always follow)
- **Language:** code, comments, UI text and docs in **English only**. Chat replies to the user in **German**, short; say honestly what was only simulated vs. actually played.
- **Play mode is white only:** no colours in play mode. Draw with `#fff` strokes / `#000` fills (+ white glow). Colours are allowed only in edit-mode UI. (The picture is projected; only white reads well.)
- **Action button is RT** (gamepad button 7, keyboard `C`), not B, so A (jump, always) and RT can be pressed together.
  - Hold: grab with both hands (lines, ladders, balloon strings); in the air/hanging it grabs immediately, standing it needs a ~14 frame hold. Release = let go. Triggers LT/LB/RB no longer grab.
  - Tap: crouch + pick up a marble / small ball (**only if one is really within reach**: ~80 px sideways, 70 px vertical), tap again = let go/throw (also mid-air); at the bed = lie down and sleep (wakes only after everything was released once, then stick/pad activity); next to a lying parachute = put it on, RT again on the ground = put it down; RB (`inp.blow`, keyboard `X`) in mid-air with parachute worn = open/close it (RT in the air just grabs).
- Never touch the user's `data/level.json` or POST/DELETE against the running server on port 8000. Test with headless Node sims / a project copy on another port.
- Update `README.md` and the in-game help legend (`app.js`, `HELP.play`) when controls or tools change.

## Behaviour decisions made so far
- Intro: every page load (also after `R`) the figure sleeps in a bed (bed stays as scenery), snores; wakes only by **controller** activity (keyboard only if no pad connected, mouse never); no stretching routine after waking, control is immediate.
- Objects that leave the picture are gone for good (no respawn). Balloons sway in wind; balloon string is climbable and pulls the balloon down while held (both arms animate).
- Marble crate: open top, jump in (not walk in); only marbles inside are thrown; marbles ignore the figure's torso.
- **Hot air balloon** (`J`): sails through the picture at random height, in front of everything, never stopped by lines (with or without passenger). Passenger collides only with the basket (`rideFilter`) and flies through lines; still splashes marbles when entering a crate (also from below). Marbles/balls/balloons pass through the basket (it never pushes them). Passenger status: standing needs feet really on the basket floor/rim (a passing balloon never takes anyone along automatically); airborne counts only up to ~1.3·reach above the basket, so hopping out makes everything solid again; hanging on the basket also rides.
- **Parachute** (`U`, placed item, drawn white/black): a carried parachute/trumpet is LOST on death (Y, falling out) and on every level start: it lies at its original spot again with a ping + sparkle (`loseItems` in app.js); open = fall speed limited (~1.9·√S), steerable, auto-closes on landing/grab/respawn; no fall scream while open.
- Carrying a marble must not move the figure; it can be released in mid-air.
- Death screams: per-flavour gains in `sound.js`; the user found some too loud before – keep them quiet (single falling scream must not be louder than the others).
- Fullscreen: cursor hidden in play mode, nothing but the figure/objects drawn; fullscreen persists across `R` (iframe shell in `index.html`).

## Structure
- `static/stickman.js` figure physics/animation (`update`, `limbs`, `draw`, `pickStep`, mantle, sleep), `static/app.js` level/items/tools/rendering, `static/input.js` keyboard/mouse/gamepad, `static/sound.js` SFX, `static/game.html` + `style.css` UI, `static/index.html` outer shell.
- Items: ladder `D`, ball `O`, balloon `G`, crate `C`, bridge `P`, cloud `W`, hot air `J`, parachute `U`, building block `T` (dynamic, inertia Infinity, carried/dropped with RT, stackable), biplane `I` (RT near it = board; `stick.seat`, app.js `stepPlanes`; A = jump out), goal flag `E` (one per level; reaching it = celebration, then `Levels.advance()` in levels.js loads the next saved level alphabetically, the last one triggers the mega celebration in app.js `stepGoal`), mask zone `Z` (black rect drawn last in play mode, over everything incl. the figure); shapes: rect `R`, line `L`; `V` visibility, `M` move, `S` spawn, `X` erase. Tab = edit mode.
- Physics is fixed 60 Hz; collision categories: figure 0x0002, planks 0x0004, balls/marbles 0x0008, basket 0x0010.
- macOS: `sed -i` needs `''`; prefer Python for multi-line edits.
- Nothing floats: blocks are dynamic; a marble crate placed in mid-air drops (at build time, runtime copy) onto the next static surface.
- A block that leaves the picture is relaunched (`relaunchBlock`): tossed up with a `boing` sound, no collisions until it passes the next surface, then reusable.
- Undo uses `e.key` (German keyboards: physical Z = Y), has redo + buttons, history persisted in localStorage; server writes backups of the old level.json to `data/backups/` (needs a server restart to take effect).
- Death/fall screams: the voice runs through its own hard compressor (ceiling) + a global limiter on the master in `sound.js`, so no flavour/pitch can jump out of the mix. If still too loud, lower the make-up gain `mk.gain` in `screamStart` (not the per-flavour gains).
- A carried block must not pass through lines/walls/other blocks: `carryGuard()` in app.js puts the figure back to its last free spot.
- Object sounds (sound.js FX clink/bounce/tok/boop/balloonFree/squeak/creak/burner + Sound.roll) are driven by Matter collisionStart and stepItems in app.js; keep them quiet.
- Named levels: `static/levels.js` (save/load/delete UI, playlist, `window.Levels`) + `/api/levels*` in server.py, files in `data/levels/` (+ background copy). app.js exposes `window.BeamerApp` for it. Every level start (page load and after the goal) is `startIntro()` = asleep in the bed.
- Edit mode keeps the black background (`B` shows the picture faintly).
- AI level building was tried and dropped (not reliably accurate); code only in branch `feature/ai-level-generator`. Do not re-add it to main.
- 2 player race: 2nd connected gamepad = `stick2` (hair, `Input.poll().p2`, figures are solid for each other via `other` + `onOther()` ground check: push, hop on top). Decided in `setupPlayers()` at every `startIntro()` (level start); winner shown as subtitle under the level title (`winner` in app.js). world code iterates `players()`, per-figure hooks come from `wire(st)`; `Stickman.respawn` must reset `lastFree` (stale value dragged the figure back after waking/respawn).
- Trumpet (edit tool `1`, item `{t:"trumpet"}`): RT near it picks it up (`takeHorn`, only one player), RB (button 5, keyboard `X`, `inp.blow`) plays (`Stickman.toot`; RT again puts it down, right stick = note, `Sound.horn(freq)`). A figure carries ONE thing: parachute OR trumpet - picking up one drops the other on the spot (`dropHeld` -> `st.dropItem`) so anyone can take it.
- Fountain (edit tool `2`, item `{t:"fountain", x, y, s}`): solid pedestal/basin; basin water = spring-column wave model (`waveStep`, the user preferred this look - the jet must follow ITS behaviour, not the other way round). Jet drops are Matter circles in their own category (JET_CAT 0x0100: touch only scenery, no drop-drop collisions = clean arcs); they splash into the columns and are absorbed, a drop that misses the basin joins the ground water (WATER_CAT 0x0020). Crests over the rim spill drops sideways. Drops see blocks only via static proxies (`blockProxies`, 0x0080). Cap 420, lifetime 840 frames.
- Water vs blocks: drops collide with a static proxy per block (`blockProxies`, category 0x0080) instead of the block itself - Matter's position correction is not mass-weighted, so real contact pushed blocks away. Drops pile up against blocks and run over them.
