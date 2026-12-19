// Headless climbing sim (node scripts/sim-climb.js vertical|slanted|ladder|ceiling [frames] [stickX] [run]); prints jitter metrics (TRACE=file.json dumps frames)
// Headless sim: hang on a vertical line and pull up (stick up + RT), measure jitter.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "static") + "/";
global.Matter = require(root + "vendor/matter.min.js");
const Stickman = new Function("Matter", fs.readFileSync(root + "stickman.js", "utf8") + "\nreturn Stickman;")(Matter);
const { Engine, Composite, Bodies } = Matter;
const mode = process.argv[2] || "vertical", N = +process.argv[3] || 600;
const engine = Engine.create({ gravity: { x: 0, y: 1.2 }, positionIterations: 8, velocityIterations: 6 });
const stick = new Stickman(engine); stick.onSound = () => {};
const opt = { isStatic: true, friction: 0.8, label: "solid" };
const shapes = mode === "ladder" ? [{ pts: [[400, 700], [1200, 700]] }] : mode === "ceiling" ? [{ pts: [[400, 400], [1200, 400]] }, { pts: [[400, 700], [1200, 700]] }] : mode === "vertical" ? [{ pts: [[800, 700], [800, 200]] }, { pts: [[400, 700], [1200, 700]] }]
  : [{ pts: [[800, 650], [815, 150]] }, { pts: [[400, 700], [1200, 700]] }];   // "slanted"
const solids = [];
for (const s of shapes) for (let i = 0; i < s.pts.length; i++) {
  const [x, y] = s.pts[i]; solids.push(Bodies.circle(x, y, 6, opt));
  if (i) { const [px, py] = s.pts[i - 1]; solids.push(Bodies.rectangle((x + px) / 2, (y + py) / 2, Math.hypot(x - px, y - py), 12, { ...opt, angle: Math.atan2(y - py, x - px) })); }
}
if (mode === "ladder") { const lopt = { isStatic: true, label: "ladder", collisionFilter: { mask: 0 } }, it = { x: 760, y: 250, w: 46, h: 450 };
  solids.push(Bodies.rectangle(it.x, it.y + it.h / 2, 6, it.h, lopt), Bodies.rectangle(it.x + it.w, it.y + it.h / 2, 6, it.h, lopt));
  for (let y = it.y + 10; y < it.y + it.h; y += 26) solids.push(Bodies.rectangle(it.x + it.w / 2, y, it.w, 6, lopt)); }
Composite.add(engine.world, solids); stick.solids = solids;
stick.respawn(mode === "ceiling" ? { x: 600, y: 440 } : { x: 770, y: 600 }); stick.facing = 1;
const mk = (o) => ({ move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, hasAim: false, grabL: false, grabR: false, jump: false, run: false, pick: false, padActive: true, usingPad: true, keyActive: false, ...o });
const trace = [];
for (let f = 0; f < N; f++) {
  const inp = f < 40 && mode !== 'ceiling' ? mk({}) : f < 80 ? mk({ pick: true, grabL: true, grabR: true, hasAim: true, aim: { x: mode === 'ceiling' ? 0 : 1, y: mode === 'ceiling' ? -1 : 0 } }) : mk({ pick: true, grabL: true, grabR: true, move: { x: +(process.argv[4] || 0), y: mode === 'ceiling' ? 0 : (process.env.DOWN && f > 250 ? 1 : -1) }, run: process.argv[5] === 'run' });
  stick.update(inp); Engine.update(engine, 1000 / 60); stick.fixPenetration(); stick.limbs(inp);
  const b = stick.body;
  trace.push({ f, x: b.position.x, y: b.position.y, a: b.angle, vx: b.velocity.x, vy: b.velocity.y, fl: stick.facing, pins: stick.hands.filter(h => h.pin).length, g: stick.grounded, c: stick.hands.map(h => h.pin ? Math.round(h.con.length) + '@' + Math.round(h.pin.y) : '-').join(' '), sh: Math.round(stick.sh(0).y) });
}
// metrics after frame 90
const t = trace.slice(90);
let rev = 0, dxAbs = 0, angSw = 0;
for (let i = 1; i < t.length; i++) {
  if (Math.sign(t[i].vy) !== Math.sign(t[i - 1].vy) && Math.abs(t[i].vy) > 0.3) rev++;
  dxAbs += Math.abs(t[i].x - t[i - 1].x); angSw += Math.abs(t[i].a - t[i - 1].a);
}
const ys = t.map(r => r.y), xs = t.map(r => r.x);
console.log(JSON.stringify({ mode, yStart: ys[0].toFixed(0), yEnd: ys[ys.length - 1].toFixed(0), rise: (ys[0] - ys[ys.length - 1]).toFixed(0), vyReversals: rev, xRange: (Math.max(...xs) - Math.min(...xs)).toFixed(1), xPath: dxAbs.toFixed(0), angPath: angSw.toFixed(2), pins: [...new Set(t.map(r => r.pins))], grounded: t.filter(r => r.g).length }));
if (process.env.TRACE) fs.writeFileSync(process.env.TRACE, JSON.stringify(trace));
