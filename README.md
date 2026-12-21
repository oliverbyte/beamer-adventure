# Beamer Adventure

**[▶ Play the demo in your browser](https://oliverbyte.github.io/beamer-adventure/play/)** · **[Project page](https://oliverbyte.github.io/beamer-adventure/)**

[![Beamer Adventure demo video - click to watch on Instagram](docs/screenshot.png)](https://www.instagram.com/p/DhIT0pToNPf/)

*Click the picture to watch the demo video (Instagram) - GitHub does not allow embedding videos from other sites in a README.*

A cute white stickman that you steer with an Xbox controller and that climbs over your real
living room - projected with a beamer. Physics-based (Matter.js), no dependencies besides Python 3.

## Run

```bash
python3 server.py --open   # starts the server and opens Chrome (app window) with sound enabled right away
# or just double-click start.command
python3 server.py          # server only: open http://localhost:8000 yourself
```

1. Pair the Xbox controller with the Mac via Bluetooth.
2. Connect the LG projector (AirPlay or HDMI) as an **extended display**
   (System Settings -> Displays), drag the browser window onto it and press `F` for fullscreen.
3. Open `http://localhost:8000` in Chrome or Safari and press any controller button.

## Intro

Every time the page loads (also after `R`) the figure lies in a bed at the start point and snores. As soon as you touch the
controller (stick, button) or a key it wakes up and stands (with a short yawn if you let it) - you can walk right away.

## Controls

| Xbox | Action |
|---|---|
| Left stick | walk / swing while hanging; up = pull up, down = let down (under a ceiling line up does nothing; on a wall/line/ladder the figure always faces what it holds) |
| Press left stick (L3) | run while walking; running jumps go much farther; hanging along a line: faster hand over hand, and climbing up a rope / vertical line / wall is faster too (keyboard: `Q`) |
| Right stick | reach the hands in that direction |
| A | jump (while hanging: let go and jump off) |
| RT | action button (so A + RT work with one thumb/finger each). Hold: grab with both hands (lines, ladders, balloon strings; release = let go). Tap: crouch, pick up the nearest marble (small ball, only if one is really within reach) and stand up holding it; tap again: let go; next to the bed: lie down and sleep (move the stick to wake up); next to a parachute: put it on (RT again: put it down), then `RB` (keyboard `X`) in mid-air opens / closes it and you glide down (keyboard: `C`) |
| RB | use what you carry: open / close the parachute in mid-air, play the trumpet (right stick = note), open / close the umbrella; keyboard `X` |
| Start | toggle edit mode |

Keyboard fallback: WASD/arrows, Space, hold left/right mouse button to reach towards the cursor and grab.
Other keys: `R` reload the page with the latest code (`Shift+R` in edit mode, where `R` is the rectangle tool), `Tab` edit mode, `K` projector calibration, `F` fullscreen, `B` show background faintly, `H` hide HUD.

**2 player race (optional):** connect a second controller and every level (re)start is a race: player 2 is the figure with long fine hair and stands next to the bed, both play at the same time and are solid for each other: you can push the other one or hop onto their head. Whoever touches the flag first is shown as `PLAYER n WINS` under the level title during the celebration. Player 2 can do everything player 1 can (marbles, bed, balloons, parachute, biplane, hot air balloon, blocks); `Y` on controller 2 puts them back at the start. A second controller joins as soon as it is detected (also in the middle of a level); if it is gone when a level starts, the game is a 1 player game again. The keyboard / mouse always belong to player 1.

Hanging: jump up to a drawn line/ceiling and hold RT (in the air, or standing: hold a little longer) with the right stick pointing up to grab it.
Push the left stick left/right to brachiate hand over hand (one trigger is enough); press A to let go and jump off.
You cannot pull yourself up through a ceiling from below.

Falling out of the picture: the figure screams, the scream fades away, then it hangs from the nearest
ledge (top corner of a platform / end of a line) and climbs back up by itself. Press A to cancel the
automatic climb, (on the keyboard `Backspace` goes back to the spawn point).

Climbing: grab a wall or ledge, keep pushing the left stick up and the figure reels itself in and
re-grips hand over hand - up walls and over top edges.

## Levels, goal flag and level sequence

- **Save / load:** in edit mode (`Tab`) the panel has a **Levels** section: type a name and *Save*, pick one in the list and *Load* / delete it.
  Saved levels (shapes, items, start point, figure size and the background picture) live in `data/levels/`. `Cmd+Z` undoes a load.
- **Goal flag** (tool `E`, one per level): a chequered finish flag. When the stickman reaches it, it cheers (hops, confetti, fanfare)
  and then the **next saved level** starts - again in the bed at the start. Levels are played in **alphabetical order** (name them
  `01 …`, `02 …`; numbers sort numerically). When the **last** level's goal is reached the figure gets the **mega celebration**
  (fireworks, confetti, long fanfare - no text) and the sequence starts again with the first level. The current position is shown top left
  (`LEVEL 2 / 5`) and as a big title when a level starts. With only one (or no) saved level the figure just restarts in the bed.
- **Level title position:** the big title can be dragged with the Move tool (`M`, drag the dashed "LEVEL n" box) or set from presets in the panel; it is remembered in the browser and the same for all levels.
- **Edit mode stays black:** the background photo is only shown if you press `B`.

## Experiment: AI-built levels (dropped)

I tried to let an AI (vision model) build levels from a webcam photo of the room, with calibration markers projected by the beamer.
It works in principle, but the result is **not reliably accurate** (missed door frames, light switches, TV edges, shapes off by tens of
pixels), so it was removed from the game. The code is only kept in the git branch `feature/ai-level-generator`.

## Sound

All sound effects are synthesized live (Web Audio, no audio files): footsteps, jump, landing thud,
grip/release, swinging whoosh, stomping, head scratching, yawning, a little dance beat ...
Browsers only allow audio after a click or key press. Started with `--open` / `start.command`, Chrome gets
an autoplay flag (own profile in `.chrome-profile`), so sound is on immediately - even with only the controller.
Opened in a normal browser, sound starts with the first click or key press (the Fullscreen button counts).
`N` or the speaker button mutes/unmutes. Sound goes to the Mac's output, so pick the output you want
(e.g. the AirPlay speaker) in System Settings -> Sound.
Code: `static/sound.js`, triggers are the `snd(...)` calls in `static/stickman.js`.

## Customize your environment

1. Press `Tab` (or Start) to enter edit mode.
2. Upload a photo/video of your wall or record one with the webcam (an iPhone also works as a webcam
   via Continuity Camera). Use 16:9 - the image is cropped to the projector's aspect ratio.
3. Draw rectangles and lines over everything the figure should walk on or climb
   (`R` invisible rectangle, `A` visible rectangle, `L` invisible line, `Q` visible line, `S` start bed, `X` erase, right click erases, Cmd+Z undoes).
   Drag the edit panel by its title (and the legend by itself) to move it out of the way; positions are remembered.
   Invisible lines/rectangles match things in your photo; visible ones are projected as a white line/box. Press `V`
   over an existing one to toggle it.
   Real objects: `D` ladder (drag down/up; the figure grabs rungs and rails and climbs it), `O` ball (click, drag = size;
   it rolls away when you walk into it; once it falls out of the picture it is gone until reload), `G` balloon (click where it is tied, drag up = string length; bump it and it
   floats away for good; you can also grab and climb its string, and hanging on it pulls the balloon down). `C` marble crate (drag a box; it is open at the top and too high to walk into - jump in and the marbles tumble out), `P` wobbly rope bridge (drag from
   anchor to anchor; it sags and swings when you walk on it). `W` cloud (click, drag = size; it drifts slowly across the picture and comes back on the left). `J` hot air balloon (click = basket floor, drag = size; it sails slowly across the picture at a new random height on every pass - climb into the basket and ride along; it turns around instead of carrying you out of the picture). `U` parachute (click = where it lies; pick it up with RT and glide from any height). `1` trumpet (click = where it lies; tap RT next to it to pick it up, `RB` (keyboard `X`) plays it - the right stick picks the note, without it a little tune plays - and RT again puts it down; only one player can have it at a time. Dying (falling out of the picture, `Y`) or starting a level empties your hands: the item is back at its original spot with a ping and a sparkle. You carry one thing at a time: picking up the trumpet drops a worn parachute on the spot, and the other way round, so anyone can take it from there). `2` overflowing fountain (click = ground, drag = size; the basin water is a spring-column wave model: the jet's drops fall back in on clean arcs and splash waves that slosh against the walls, and what crests over the rim runs off sideways as drops that pile up against building blocks; water is purely scenery, nothing collides with the figure). `3` row boat (click = bottom centre, drag = size; it floats on water: drops under it lift it, the stream carries it along. Walk up and tap RT to climb in (up to 3 figures sit in it), the left stick rows it left and right (it already glides on a thin film of water and does not drag over the floor; on dry ground it stays put), tap RT again to get out. The fountain's overflow is now a rushing torrent that runs over all surfaces. A boat that leaves the picture comes back at its place with a ping). `4` rope (click = where it hangs from, it then hangs down to the first surface below or the bottom of the picture; drag = top and free end where you pull it, like a line, flutters in the wind and can be climbed like a ladder - hold RT, left stick up/down; hanging on it, left/right on the stick pumps it into a swing; with `M` drag the handle at its free end to make it shorter). `5` umbrella (click = where it lies; RT next to it picks it up, RB opens / closes it, RT again puts it down; open, it keeps the water of the fountain off you: the drops bounce off the canopy and run off to the sides; it is one of the things you carry one at a time, like the parachute and the trumpet). `6` trampoline (click = ground point, drag sideways = width; stand on it like on any surface; whatever lands on it from above - you, marbles, balls, blocks - is thrown back up higher than a jump, with a boing; the mat sags and wobbles). `7` flashlight (click = where it lies; RT next to it picks it up, RB switches it on / off, the right stick aims the beam (without it: straight ahead), RT again puts it down; the beam stops at walls and lines and is a faint white haze; one of the things you carry one at a time). `8` light switch (click = centre of the wall plate; tap RT next to it to flip it. The light starts on at every level start; with it off the whole picture goes (almost) black - only flashlight beams, a small glow around each figure and the switch itself reveal it). `T` building block (click = centre, drag = size; heavy, never tips, you can stand on it; take it with RT like a marble, set it down or drop it again with RT - also while jumping, so you can build stacks; a block that falls out of the picture is tossed back up with a boing onto the next surface, blocks and crates never float, a crate placed in mid-air drops onto the next surface). `I` biplane (click = wheel line, drag = size, and the drag direction is the way the nose points - drag to the left for a plane facing left; it sits where you put it - walk up and tap RT to climb in. Left stick: right/left = throttle and direction, up = climb / take off, down = dive; it is drawn in front of everything and flies (and taxis) through lines and everything else like the hot air balloon; with a pilot nothing stops it. There is no level end in any direction: you may fly out of the picture (and are invisible there), but only a short way - turn round and you are straight back. An empty plane drops onto the next surface. A = jump out in the air (then RB opens the parachute), RT = get out at any time; in flight the plane falls and comes back at its place with a ping). `Z` mask zone (drag a rectangle, e.g. over the TV: in play mode it is pure black, everything in it - the figure, the hot air balloon, the biplane - disappears). `M` moves/erases them like any other shape; with `M` you can also drag the start bed, the big level title and the small `LEVEL i / n` indicator. While hanging, the legs just dangle.
4. `Tab` again to play. During play the photo is hidden (black = no light from the projector).

## Calibrate the projector

Press `K`, drag the four corner handles until the grid matches your wall (keystone correction).
Saved automatically.

## Files

- `server.py` - static server + `/api/level`, `/api/background` (stores into `data/`)
- `static/index.html` - outer shell holding the game in an iframe (so `R` reload keeps fullscreen); `static/game.html` is the game page
- `static/stickman.js` - character, physics, grabbing, drawing
- `static/app.js` - world, editor, calibration, background, main loop
- `static/sound.js` - synthesized sound effects
- `static/input.js` - Xbox gamepad + keyboard/mouse input

## Undo and backups

Edit mode: `Cmd+Z` undo, `Cmd+Shift+Z` (or `Cmd+Y`) redo, also as buttons in the panel. The last 100 steps are kept in the browser and survive a page reload. Additionally the server copies the previous `data/level.json` to `data/backups/level-<date>-<time>.json` before saving (at most one every 20 s, newest 200 kept) - copy one back over `data/level.json` (with the server stopped) to restore an older state. Restart the server once to enable the backups.

## GitHub Pages

`docs/` is the project page (`docs/index.html`) and `docs/play/` the playable demo (a copy of `static/` plus `demo/level.json` as `api/level`). After changing anything in `static/` run `scripts/build-pages.sh` and commit `docs/`. Your own `data/` is never committed (see `.gitignore`).

## License

Copyright (C) 2026 Oliver Byte. Beamer Adventure is free software, licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). The bundled [Matter.js](https://brm.io/matter-js/) (`static/vendor/matter.min.js`) is MIT-licensed.
