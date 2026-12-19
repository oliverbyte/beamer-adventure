// Unified input: Xbox controller (Gamepad API, Bluetooth) with keyboard/mouse as a fallback.
//
// Xbox mapping:
//   left stick   walk / swing while hanging, up = pull up, down = let down
//   right stick  reach the hands in that direction
//   LT / RT      hold with left / right hand (LB / RB work too)
//   L3 (press left stick)  run - and jump farther while running
//   A            jump (while hanging: let go and jump off)
//   Y            back to start    Start button  toggle edit mode
const Input = (() => {
  const keys = new Set();
  const edge = { jump: false, respawn: false, menu: false };
  const mouse = { x: 0, y: 0, l: false, r: false, moved: 0 }; // x,y in world coordinates (set by app.js)
  let padPrev = [], padPrev2 = [];
  let padName = null;

  addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT") return;
    if (!keys.has(e.code)) {
      if (e.code === "Space") edge.jump = true;
      if (e.code === "KeyY" || e.code === "Backspace") edge.respawn = true;
    }
    keys.add(e.code);
    if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
  });
  addEventListener("keyup", e => keys.delete(e.code));
  addEventListener("blur", () => keys.clear());
  addEventListener("mousedown", e => { if (e.button === 0) mouse.l = true; if (e.button === 2) mouse.r = true; });
  addEventListener("mouseup", e => { if (e.button === 0) mouse.l = false; if (e.button === 2) mouse.r = false; });
  addEventListener("contextmenu", e => e.preventDefault());
  addEventListener("gamepadconnected", e => { padName = e.gamepad.id; });
  addEventListener("gamepaddisconnected", () => { padName = null; });

  const dz = (x, y, d = 0.15) => {
    const m = Math.hypot(x, y);
    if (m < d) return { x: 0, y: 0, m: 0 };
    const k = (m - d) / (1 - d) / m; // radial deadzone, smooth
    return { x: x * k, y: y * k, m: Math.min(1, (m - d) / (1 - d)) };
  };

  function poll() {
    const s = {
      move: { x: 0, y: 0 }, aim: { x: 0, y: 0, m: 0 }, hasAim: false,
      grabL: false, grabR: false, run: false, jump: edge.jump, respawn: edge.respawn, menu: edge.menu,
      usingPad: false, padName, padActive: false, pick: false, keyActive: keys.size > 0,
    };
    edge.jump = edge.respawn = edge.menu = false;

    // Keyboard / mouse
    const k = c => keys.has(c);
    s.move.x = (k("KeyD") || k("ArrowRight") ? 1 : 0) - (k("KeyA") || k("ArrowLeft") ? 1 : 0);
    s.move.y = (k("KeyS") || k("ArrowDown") ? 1 : 0) - (k("KeyW") || k("ArrowUp") ? 1 : 0);
    s.grabL = mouse.l || k("ShiftLeft");
    s.grabR = mouse.r || k("ShiftRight") || k("KeyE");
    s.run = k("KeyQ");
    s.pick = k("KeyC");
    s.blow = k("KeyX");   // play the trumpet (RB on the controller)   // crouch + pick up (keyboard); B on the controller
    s.mouse = mouse;

    // Controller
    const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
    const conn = [...pads].filter(p => p && p.connected);
    const gp = conn[0];
    if (gp) {
      s.usingPad = true;
      s.padName = gp.id;
      const b = i => (gp.buttons[i] ? gp.buttons[i].value > 0.4 || gp.buttons[i].pressed : false);
      const pressed = i => b(i) && !padPrev[i];
      const l = dz(gp.axes[0], gp.axes[1]);
      const r = dz(gp.axes[2], gp.axes[3], 0.25);
      if (l.m) { s.move.x = l.x; s.move.y = l.y; }
      if (r.m) { s.aim = r; s.hasAim = true; }
      s.anyPress = gp.buttons.some(x => x.pressed);   // used to unlock audio
      s.padActive = s.anyPress || l.m > 0 || r.m > 0;   // the controller is being used right now
      s.pick = s.pick || b(7);   // RT: the universal action button (A stays free for jumping, both can be pressed at once)
      s.run = s.run || b(10);  // left stick pressed
      s.blow = s.blow || b(5);   // RB: play the trumpet
      if (pressed(0)) s.jump = true;
      if (pressed(3)) s.respawn = true;
      if (pressed(9)) s.menu = true;
      padPrev = gp.buttons.map((_, i) => b(i));
    }
    // second controller = player 2 (2 player game); the keyboard / mouse always belong to player 1
    const gp2 = conn[1];
    if (gp2) {
      const b = i => (gp2.buttons[i] ? gp2.buttons[i].value > 0.4 || gp2.buttons[i].pressed : false);
      const l = dz(gp2.axes[0], gp2.axes[1]), r = dz(gp2.axes[2], gp2.axes[3], 0.25);
      s.p2 = {
        move: { x: l.x, y: l.y }, aim: r.m ? r : { x: 0, y: 0, m: 0 }, hasAim: !!r.m, grabL: false, grabR: false,
        run: b(10), blow: b(5), jump: b(0) && !padPrev2[0], respawn: b(3) && !padPrev2[3], pick: b(7),
        usingPad: true, padName: gp2.id, padActive: gp2.buttons.some(x => x.pressed) || l.m > 0 || r.m > 0, keyActive: false,
        anyPress: gp2.buttons.some(x => x.pressed),
      };
      padPrev2 = gp2.buttons.map((_, i) => b(i));
    } else padPrev2 = [];
    s.pads = conn.length;
    return s;
  }

  return { poll, mouse, keys };
})();
