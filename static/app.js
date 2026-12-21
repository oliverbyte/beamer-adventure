// Beamer Adventure – App: world, editor, projector calibration, background (photo/video/webcam)
(() => {
const WORLD = { w: 1600, h: 900 };
const STEP = 1000 / 60;
const { Engine, Composite, Bodies, Body, Constraint, Query, Vector } = Matter;
const $ = id => document.getElementById(id);
const stage = $("stage"), canvas = $("c"), ctx = canvas.getContext("2d");
const hud = $("hud"), panel = $("panel"), kslayer = $("kslayer");

const engine = Engine.create({ gravity: { x: 0, y: 1.2 }, positionIterations: 8, velocityIterations: 6 });
const stick = new Stickman(engine), stick1 = stick;
let stick2 = null, twoP = false, winner = 0;   // optional 2 player race: a second controller = a second figure (long hair), decided at every level start
const players = () => (twoP && stick2 ? [stick, stick2] : [stick]);
function wire(st) {   // everything a figure needs from the world; the same for player 1 and player 2
  st.nearPlane = () => {   // RT next to a parked biplane: climb in
    const r = st.w(st.loc.ref), S = st.k;
    return planes.find(p => p.onGround && !players().some(o => o !== st && o.seat && o.seat.pl === p) && Math.abs(p.x - r.x) < 70 * p.s && Math.abs(p.y - r.y - st.STAND) < 30 * S) || null;
  };
  st.nearBoat = () => {   // RT next to a row boat: climb in (up to 3 seats)
    const r = st.w(st.loc.ref), S = st.k;
    for (const bt of boats) {
      const g = boatGeo(bt.it), b = bt.body.position, taken = players().filter(o => o !== st && o.seat && o.seat.pl.bt === bt).map(o => o.seat.pl.slot);
      const slot = [1, 0, 2].find(k => !taken.includes(k));
      if (slot !== undefined && Math.abs(b.x - r.x) < g.hw + 36 * S && Math.abs(b.y - g.hh - (r.y + st.STAND)) < 45 * S)
        return { bt, slot, onGround: true, get vx() { return bt.body.velocity.x; }, seatPos: S2 => { const o = Vector.rotate({ x: (slot - 1) * 34 * g.s - bt.dir * 4, y: -g.hh - 26 * S2 + (bt.bob || 0) }, bt.body.angle); return { x: bt.body.position.x + o.x, y: bt.body.position.y + o.y, dir: bt.dir }; } };
    }
    return null;
  };
  st.takeChute = () => {   // RT near a lying parachute: put it on
    const r = st.w(st.loc.ref), S = st.k;
    const c = chutes.find(c => !c.taken && Math.abs(c.x - r.x) < 40 * S && Math.abs(c.y - r.y) < 70 * S);
    if (c) { c.taken = true; c.takenBy = st; }
    return !!c;
  };
  st.takeHorn = () => {   // RT near a lying trumpet: pick it up (only one player can have it)
    const r = st.w(st.loc.ref), S = st.k;
    const c = horns.find(c => !c.taken && Math.abs(c.x - r.x) < 40 * S && Math.abs(c.y - r.y) < 70 * S);
    if (c) { c.taken = true; c.takenBy = st; }
    return !!c;
  };
  st.takeBrolly = () => {   // RT near a lying umbrella: pick it up (only one player can have it)
    const r = st.w(st.loc.ref), S = st.k;
    const c = brollies.find(c => !c.taken && Math.abs(c.x - r.x) < 40 * S && Math.abs(c.y - r.y) < 70 * S);
    if (c) { c.taken = true; c.takenBy = st; }
    return !!c;
  };
  st.takeTorch = () => {   // RT near a lying flashlight: pick it up
    const r = st.w(st.loc.ref), S = st.k;
    const c = torches.find(c => !c.taken && Math.abs(c.x - r.x) < 40 * S && Math.abs(c.y - r.y) < 70 * S);
    if (c) { c.taken = true; c.takenBy = st; }
    return !!c;
  };
  st.nearSwitch = () => {
    const r = st.w(st.loc.ref), S = st.k;
    return level.items.some(it => it.t === "switch" && Math.abs(it.x - r.x) < 50 * S && Math.abs(it.y - r.y) < 80 * S);
  };
  st.useSwitch = () => { lightsOn = !lightsOn; Sound.play("tick"); };
  st.dropItem = (kind, x, y) => {   // swapped away: the very same item lies here now, for anyone
    const c = (kind === "horn" ? horns : kind === "brolly" ? brollies : kind === "torch" ? torches : chutes).find(c => c.takenBy === st);
    if (c) { c.taken = false; c.takenBy = null; c.x = Math.round(x); c.y = Math.round(y); }
  };
  st.onCarryLost = c => {   // the figure respawned while holding a block: if that was out of the picture, the block comes back too
    const d = dyn.find(q => q.body === c);
    if (d && c.label === "block" && (c.position.y > WORLD.h - 10 || c.position.x < 0 || c.position.x > WORLD.w)) relaunchBlock(d);
  };
  st.pickables = () => dyn.filter(d => d.marble !== undefined || (d.body.label === "ball" && d.it.r <= 18) || (d.body.label === "block" && d.it.r <= 30 && !blockCovered(d.body))).map(d => d.body);
  st.nearBed = () => bed && Math.abs(st.body.position.x - bed.x) < 55 * st.k && Math.abs(st.w(st.loc.ref).y - (bed.y - st.STAND)) < 30 * st.k ? bed : null;
  st.onSound = (name, v) => {
    if (name.startsWith("scream")) return Sound.scream(name, v);
    if (name === "horn") return Sound.horn(v);
    Sound.play(name, v);
    if (name === "land") {   // landed INSIDE a crate (jumped in): marbles fly
      const p = st.body.position;
      for (const c of crates) if (p.x > c.it.x + 8 && p.x < c.it.x + c.it.w - 8 && p.y > c.it.y - 30 * st.k && p.y < c.it.y + c.it.h) splashCrate(c, p.x);
    }
  };
}
wire(stick);

let level = { shapes: [], spawn: { x: 800, y: 300 }, keystone: [[0, 0], [1, 0], [1, 1], [0, 1]], bg: null, seeded: false, scale: 1, items: [] };
let solids = [];
let hotairs = [];             // hot air balloons {it, x, y, vx, dir, parts}
let planes = [];              // biplanes {it, x, y (wheel line), vx, vy, dir, onGround, s}
let water = [];               // fountain water: small circles {b, t}
let fountains = [];
let ropes = [];               // wind-blown climbing ropes {it, pts, seg, bodies}
let boats = [];               // row boats {it, body, px, phase, rowT}
let blockProxies = new Map();   // static stand-ins of the blocks that only water collides with (water can never push a block away)           // {it, t}
let tramps = [];              // trampolines {it, body, t (frames since the last bounce)}
let torches = [];             // flashlights lying around {it, taken}
let lightsOn = true;          // room light: with a light switch in the level it can be turned off (dark picture, only lights reveal it)
let brollies = [];            // umbrellas lying around {it, taken}
let horns = [];               // trumpets lying around {it, taken}
let chutes = [];              // parachutes lying around {it, taken}
let clouds = [];              // drifting clouds {it, x}
let crates = [];              // marble crates {it, lid, open}
let bridges = [];             // rope bridges {it, planks, cons}
let dyn = [];                 // live objects: balls and balloons {it, body, con, gone}
let mode = "play";            // play | edit | keystone
let tool = "rect";
// big level title: free position (global, not per level; Move tool drags it, the panel menu has presets)
const TITLE_PRESETS = { tl: [300, 30], tc: [800, 30], tr: [1300, 30], ml: [300, 380], mc: [800, 380], mr: [1300, 380], bl: [300, 730], bc: [800, 730], br: [1300, 730] };
let titleXY = (() => { try { const v = JSON.parse(localStorage.getItem("beamer-title-xy")); if (v && isFinite(v.x) && isFinite(v.y)) return v; } catch (e) { /* default */ } return { x: 800, y: 380 }; })();
const saveTitleXY = () => localStorage.setItem("beamer-title-xy", JSON.stringify(titleXY));
const curLevelNo = () => (window.Levels && window.Levels.info() ? window.Levels.info().idx + 1 : 1);
function titleBox() { ctx.save(); ctx.font = "bold 140px sans-serif"; const w = ctx.measureText(`LEVEL ${curLevelNo()}`).width; ctx.restore(); return { x: titleXY.x - w / 2, y: titleXY.y, w, h: 150 }; }
// the small "LEVEL i / n" indicator: movable with the Move tool, like the big title
let lvlXY = (() => { try { const v = JSON.parse(localStorage.getItem("beamer-lvl-xy")); if (v && isFinite(v.x) && isFinite(v.y)) return v; } catch (e) { /* default */ } return { x: 28, y: 22 }; })();
const saveLvlXY = () => localStorage.setItem("beamer-lvl-xy", JSON.stringify(lvlXY));
const lvlText = () => { const info = window.Levels && window.Levels.info(); return info ? `LEVEL ${info.idx + 1} / ${info.n}` : `LEVEL ${curLevelNo()}`; };
function lvlBox() { ctx.save(); ctx.font = "bold 56px sans-serif"; const w = ctx.measureText(lvlText()).width; ctx.restore(); return { x: lvlXY.x, y: lvlXY.y, w, h: 62 }; }
let showBg = false;
let draft = null, hover = null, undo = [], redo = [], drag = null, hoverPick = null;
try { undo = JSON.parse(localStorage.getItem("beamer-undo") || "[]"); } catch (e) { undo = []; }   // the undo history survives a page reload
let bgEl = null;
let box = { left: 0, top: 0, w: 1600, h: 900 };

// ---------------------------------------------------------------- Level
async function load() {
  try { level = Object.assign(level, await (await fetch("api/level")).json()); } catch (e) { console.warn(e); }
  if (!level.seeded && !level.shapes.length) {   // small demo level so there is something to climb right away
    level.shapes = [
      { t: "line", pts: [[80, 850], [1520, 850]] },
      { t: "rect", x: 560, y: 640, w: 480, h: 22 },
      { t: "rect", x: 1060, y: 470, w: 22, h: 190 },
      { t: "line", pts: [[200, 700], [380, 620], [470, 620]] },
    ];
    level.seeded = true;
  }
  level.items = level.items || [];
  for (const it of level.items) if (it.t === "cloud" && it.seed === undefined) it.seed = Math.floor(Math.random() * 1e6);   // every cloud keeps its own look
  loadBg(level.bg);
  rebuild();
  applyScale(level.scale || 1, false);
  layout();
}
let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => fetch("api/level", { method: "POST", body: JSON.stringify(level) }).catch(() => {}), 250);   // (relative URLs: the static demo on GitHub Pages has no save endpoint)
}
function rebuild() {
  solids.forEach(s => Composite.remove(engine.world, s));
  solids = [];
  const opt = { isStatic: true, friction: 0.8, label: "solid" };
  for (const s of level.shapes) {
    if (s.t === "rect") solids.push(Bodies.rectangle(s.x + s.w / 2, s.y + s.h / 2, s.w, s.h, opt));
    else for (let i = 0; i < s.pts.length; i++) {
      const [x, y] = s.pts[i];
      solids.push(Bodies.circle(x, y, 6, opt));
      if (i) {
        const [px, py] = s.pts[i - 1];
        const len = Math.hypot(x - px, y - py);
        solids.push(Bodies.rectangle((x + px) / 2, (y + py) / 2, len, 12, { ...opt, angle: Math.atan2(y - py, x - px) }));
      }
    }
  }
  // ladders: rails + rungs. Grabbable like any line, but nothing collides with them (the figure walks "through" them)
  const lopt = { isStatic: true, label: "ladder", collisionFilter: { mask: 0 } };
  for (const it of level.items) if (it.t === "ladder") {
    solids.push(Bodies.rectangle(it.x, it.y + it.h / 2, 6, it.h, lopt), Bodies.rectangle(it.x + it.w, it.y + it.h / 2, 6, it.h, lopt));
    for (let y = it.y + 10; y < it.y + it.h; y += 26) solids.push(Bodies.rectangle(it.x + it.w / 2, y, it.w, 6, lopt));
  }
  Composite.add(engine.world, solids);
  stick.solids = solids; if (stick2) stick2.solids = solids;
  for (const w of water) Composite.remove(engine.world, w.b);
  for (const px of blockProxies.values()) Composite.remove(engine.world, px);
  for (const b of boats) Composite.remove(engine.world, [b.body, b.px]);
  water = []; fountains = []; boats = []; ropes = []; blockProxies = new Map();
  // balls and balloons
  for (const d of dyn) { Composite.remove(engine.world, d.body); d.con && Composite.remove(engine.world, d.con); }
  dyn = [];
  crates = []; clouds = []; hotairs = []; chutes = []; horns = []; brollies = []; torches = []; lightsOn = true; tramps = []; planes = [];
  for (const b of bridges) Composite.remove(engine.world, [...b.planks, ...b.cons]);
  bridges = [];
  for (const it of level.items) {
    if (it.t === "ball") {
      const body = Bodies.circle(it.x, it.y, it.r, { restitution: 0.55, friction: 0.05, frictionAir: 0.003, density: 0.0004, label: "ball", collisionFilter: DYN });
      dyn.push({ it, body }); Composite.add(engine.world, body);
    } else if (it.t === "block") {   // building block: heavy, never tips over (stackable), stands in the way, can be carried
      const body = Bodies.rectangle(it.x, it.y, 2 * it.r, 2 * it.r, { friction: 0.5, frictionStatic: 0.6, restitution: 0, frictionAir: 0.012, density: 0.0012, inertia: Infinity, label: "block", collisionFilter: DYN });
      dyn.push({ it, body }); Composite.add(engine.world, body); solids.push(body);
    } else if (it.t === "balloon") dyn.push(spawnBalloon(it));
    else if (it.t === "crate") buildCrate(it);
    else if (it.t === "hotair") buildHotAir(it);
    else if (it.t === "fountain") buildFountain(it);
    else if (it.t === "boat") buildBoat(it);
    else if (it.t === "rope") buildRope(it);
    else if (it.t === "parachute") chutes.push({ it, taken: false, takenBy: null, x: it.x, y: it.y });
    else if (it.t === "umbrella") brollies.push({ it, taken: false, takenBy: null, x: it.x, y: it.y });
    else if (it.t === "torch") torches.push({ it, taken: false, takenBy: null, x: it.x, y: it.y });
    else if (it.t === "trumpet") horns.push({ it, taken: false, takenBy: null, x: it.x, y: it.y });
    else if (it.t === "trampoline") {   // thin static mat on two legs: solid (you can stand on it), stepTramps makes it bounce
      const body = Bodies.rectangle(it.x, it.y - TRAMP_TOP + 3, it.w, 6, { isStatic: true, friction: 0.8, label: "solid" });
      Composite.add(engine.world, body); solids.push(body); tramps.push({ it, body, t: 99 });
    }
    else if (it.t === "plane") buildPlane(it);
    else if (it.t === "cloud") { const r = rng(cloudSeed(it) + 99); clouds.push({ it, x: it.x, sp: 0.06 + r() * 0.3 }); }
    else if (it.t === "bridge") buildBridge(it);
  }
  updateBed();
  for (const st of players()) {   // a figure that carries an item keeps it (it must not also lie there)
    if (st.chuteWorn) { const c = chutes.find(c => !c.taken); if (c) { c.taken = true; c.takenBy = st; } }
    if (st.horn) { const c = horns.find(c => !c.taken); if (c) { c.taken = true; c.takenBy = st; } }
    if (st.brolly) { const c = brollies.find(c => !c.taken); if (c) { c.taken = true; c.takenBy = st; } }
    if (st.torch) { const c = torches.find(c => !c.taken); if (c) { c.taken = true; c.takenBy = st; } }
  }
}
const DYN = { category: 0x0008 };   // balls / marbles: collide with everything, including bridge planks
// hot air balloon: slowly sails across the picture at a random height (new height on every pass).
// Fountain: pedestal + basin (solid, the figure can stand on it) with a spout in the middle. The jet is a stream of small round water
// drops (Matter bodies that only collide with the scenery and each other): they fill the basin, spill over its rims and run off sideways.
const fountGeo = it => { const s = it.s || 1; return { s, W: 48 * s, rim: 58 * s, tip: 66 * s, r: 2.4 + 0.6 * s }; };
function buildFountain(it) {
  const o = { isStatic: true, friction: 0.05, label: "solid" }, g = fountGeo(it), s = g.s, x = it.x, y = it.y;
  const parts = [
    Bodies.rectangle(x, y - 17 * s, 16 * s, 34 * s, o),                  // pedestal column
    Bodies.rectangle(x, y - 3 * s, 46 * s, 6 * s, o),                    // foot
    Bodies.rectangle(x, y - 37 * s, 2 * g.W + 6 * s, 6 * s, o),          // basin floor (top face at y - 40 s)
    Bodies.rectangle(x - g.W, y - 49 * s, 6 * s, 18 * s, o),             // basin walls (rim at y - 58 s)
    Bodies.rectangle(x + g.W, y - 49 * s, 6 * s, 18 * s, o),
    Bodies.rectangle(x, y - 52 * s, 6 * s, 24 * s, o),                   // spout
  ];
  solids.push(...parts); Composite.add(engine.world, parts);
  const N = 28, g0 = fountGeo(it);
  fountains.push({ it, t: 0, N, h: new Array(N).fill(0), v: new Array(N).fill(0), E: 17 * g0.s });
}
const WATER_CAT = 0x0020, JET_CAT = 0x0100, WATER_LIFE = 840;
// Basin water = a row of spring-coupled columns (the classic height-field wave model: every column is pulled back to its rest level
// by a spring and passes its motion on to its neighbours, so a splash runs through the basin as a damped wave and sloshes against the walls).
// Drops of the jet that fall back into the basin splash into it; waves that rise above the rim spill over as drops that run off sideways.
function waveStep(f, s) {
  const { N, h, v } = f, k = 0.03, damp = 0.018, spread = 0.22;
  for (let i = 0; i < N; i++) { v[i] += -k * h[i] - damp * v[i]; h[i] += v[i]; }
  for (let pass = 0; pass < 4; pass++) {
    const dl = new Array(N).fill(0);
    for (let i = 0; i < N; i++) {
      const l = i > 0 ? h[i - 1] : h[i], r = i < N - 1 ? h[i + 1] : h[i];
      dl[i] = spread * (l + r - 2 * h[i]) * 0.5;
    }
    for (let i = 0; i < N; i++) { v[i] += dl[i]; h[i] += dl[i]; }
  }
  const lim = 9 * s; for (let i = 0; i < N; i++) h[i] = Math.max(-lim, Math.min(lim, h[i]));
}
function fountSurface(f, g, i) { return f.it.y - 40 * g.s - (f.E + f.h[i]); }   // y of column i's water surface
function stepWater() {
  for (const st of players()) {   // an open umbrella is a roof for the water: two invisible static slopes that follow it (the drops roll off sideways)
    if (!st.umbProxy) { st.umbProxy = [0, 1].map(() => Bodies.rectangle(-9999, -9999, 40, 6, { isStatic: true, label: "waterproxy", collisionFilter: { category: 0x0080, mask: WATER_CAT | 0x0100 } })); Composite.add(engine.world, st.umbProxy); }
    if (st.brolly && st.brollyOpen && !st.seat) {
      const h = st.frontHand(), S = st.k, W = 31 * S, H = 24 * S, bx = h.x, by = h.y - 36 * S, ang = Math.atan2(H, W), len = Math.hypot(W, H);
      st.umbProxy.forEach((q, i) => {
        const sd = i ? 1 : -1;
        if (!q.umbLen || Math.abs(q.umbLen - len) > 0.5) { Body.scale(q, len / (q.umbLen || 40), 1); q.umbLen = len; }
        Body.setAngle(q, sd * ang); Body.setPosition(q, { x: bx + sd * W / 2, y: by - H / 2 });
      });
    } else st.umbProxy.forEach(q => Body.setPosition(q, { x: -9999, y: -9999 }));
  }
  if (blockProxies.size) for (const [bl, px] of blockProxies) {   // a block that is gone (erased, removed) takes its water proxy with it
    if (!dyn.some(d => d.body === bl) || !Composite.allBodies(engine.world).includes(bl)) { Composite.remove(engine.world, px); blockProxies.delete(bl); }
  }
  if (fountains.length) for (const d of dyn) {
    if (d.body.label !== "block") continue;
    let px = blockProxies.get(d.body);
    if (!px) {
      px = Bodies.rectangle(d.body.position.x, d.body.position.y, 2 * d.it.r, 2 * d.it.r, { isStatic: true, label: "waterproxy", collisionFilter: { category: 0x0080, mask: WATER_CAT } });
      Composite.add(engine.world, px); blockProxies.set(d.body, px);
    }
    Body.setPosition(px, d.body.position);
  }
  for (const f of fountains) {
    f.t++;
    const g = fountGeo(f.it), s = g.s, v0 = 6.8 * Math.sqrt(s), x0 = f.it.x, y0 = f.it.y, inner = g.W - 3 * s, N = f.N;
    waveStep(f, s);
    f.E = Math.min(f.E, 17.4 * s);
    if (!(f.t % 3)) {
      if (water.length >= 560) { Composite.remove(engine.world, water.shift().b); }
      const b = Bodies.circle(x0 + (Math.random() - 0.5) * 2, y0 - g.tip, g.r, {
        friction: 0, frictionStatic: 0, restitution: 0.04, frictionAir: 0.002, density: 0.0006, slop: 0.3, label: "water",
        collisionFilter: { category: JET_CAT, mask: 0x0001 | 0x0080 },   // the jet drops only touch the scenery (no drop-drop collisions: a clean arc)
      });
      Body.setVelocity(b, { x: (Math.random() - 0.5) * 1.8, y: -(v0 + (Math.random() - 0.5) * 1.2) });
      Composite.add(engine.world, b); water.push({ b, t: 0, jet: true });
    }
    // drops falling into the basin splash into the surface and add to its volume
    for (let i = water.length - 1; i >= 0; i--) {
      const w = water[i], p = w.b.position, vy = w.b.velocity.y;
      if (w.jet && vy > 0 && p.y > y0 - 58 * s && Math.abs(p.x - x0) >= g.W + 3 * s) { w.jet = false; w.b.collisionFilter.category = WATER_CAT; w.b.collisionFilter.mask = 0x0001 | 0x0080 | WATER_CAT; }   // a drop that missed the basin joins the water on the ground
      if (vy > 0 && Math.abs(p.x - x0) < inner - 1 && p.y > y0 - 58 * s - 2 && p.y < y0 - 38 * s) {
        const c = Math.max(0, Math.min(N - 1, Math.floor((p.x - (x0 - inner)) / (2 * inner) * N)));
        if (p.y >= fountSurface(f, g, c) - 2) {
          const kick = Math.min(3.2 * s, vy * 0.5 * s);
          for (let d = -2; d <= 2; d++) if (c + d >= 0 && c + d < N) f.v[c + d] += kick * (d ? 0.4 / Math.abs(d) : 1);
          f.E += 0.1 * s; Composite.remove(engine.world, w.b); water.splice(i, 1);
        }
      }
    }
    // overflow: a wave that crests over the rim (or a full basin) spills a drop over that side
    if (!(f.t % 2)) {   // a steady torrent pours over both rims
      for (const side of [-1, 1]) {
        const ci = side < 0 ? 0 : N - 1, depth = f.E + f.h[ci];
        if (depth > 15 * s) {
          f.E = Math.max(15.5 * s, f.E - 0.02 * s); f.h[ci] -= 0.2 * s; f.E = Math.min(17.4 * s, f.E + 0.02 * s);
          const b = Bodies.circle(x0 + side * (g.W + 1.5 * s), y0 - 58 * s - g.r - 1, g.r, {
            friction: 0, frictionStatic: 0, restitution: 0.04, frictionAir: 0.002, density: 0.0006, slop: 0.3, label: "water",
            collisionFilter: { category: WATER_CAT, mask: 0x0001 | 0x0080 | WATER_CAT },
          });
          Body.setVelocity(b, { x: side * (3 + Math.random() * 1.8) * Math.sqrt(s), y: -0.8 });
          Composite.add(engine.world, b); water.push({ b, t: 0 });
        }
      }
    }
  }
  for (let i = water.length - 1; i >= 0; i--) {
    const w = water[i], p = w.b.position;
    if (++w.t > WATER_LIFE || p.y > WORLD.h + 60 || p.x < -60 || p.x > WORLD.w + 60) { Composite.remove(engine.world, w.b); water.splice(i, 1); }
  }
}
function drawWater() {
  ctx.save();
  for (const f of fountains) {   // basin: wavy surface over the basin floor
    const g = fountGeo(f.it), s = g.s, x0 = f.it.x, inner = g.W - 3 * s, fl = f.it.y - 40 * s;
    ctx.beginPath(); ctx.moveTo(x0 - inner, fl);
    for (let i = 0; i < f.N; i++) ctx.lineTo(x0 - inner + (i + 0.5) / f.N * 2 * inner, fountSurface(f, g, i));
    ctx.lineTo(x0 + inner, fl); ctx.closePath();
    ctx.fillStyle = "rgba(255,255,255,.28)"; ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < f.N; i++) { const px = x0 - inner + (i + 0.5) / f.N * 2 * inner, py = fountSurface(f, g, i); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.stroke();
  }
  if (water.length) {
    ctx.fillStyle = "#fff"; ctx.beginPath();
    for (const w of water) {
      const p = w.b.position, r = w.b.circleRadius * (w.t > WATER_LIFE - 60 ? (WATER_LIFE - w.t) / 60 : 1);   // shrinks away at the end of its life
      ctx.moveTo(p.x + r, p.y); ctx.arc(p.x, p.y, Math.max(0.2, r), 0, 7);
    }
    ctx.fill();
  }
  ctx.restore();
}
// Rope: hangs from its anchor all the way down (to the first surface below, else the bottom of the picture), flutters in the wind and can be
// climbed. The drawn rope is a verlet chain; thin invisible grip bodies (like ladder rails) follow it, so the hands always hold the visible rope.
function ropeLen(it) {
  let end = WORLD.h - 6;
  for (let y = it.y + 12; y < WORLD.h - 6; y += 4) if (Query.point(solids, { x: it.x, y }).some(b => b.isStatic && b.label === "solid")) { end = y - 10; break; }
  return Math.max(40, Math.min(end - it.y, it.rlen || 1e9));   // (rlen: shortened by hand with the Move tool)
}
function buildRope(it) {
  const len = ropeLen(it), N = Math.max(4, Math.round(len / 24)), seg = len / N, pts = [], bodies = [];
  for (let i = 0; i <= N; i++) pts.push({ x: it.x, y: it.y + i * seg, px: it.x, py: it.y + i * seg });
  for (let i = 0; i < N; i++) bodies.push(Bodies.rectangle(it.x, it.y + (i + 0.5) * seg, 9, seg + 6, { isStatic: true, label: "ladder", collisionFilter: { mask: 0 } }));
  Composite.add(engine.world, bodies); solids.push(...bodies);
  ropes.push({ it, pts, seg, bodies, len });
}
function stepRopes() {
  for (const r of ropes) {
    const { pts, seg, it } = r, N = pts.length - 1, t = windNow;
    for (const st of players()) for (const h of st.hands) {   // a hand that has just gripped this rope remembers where on it (segment + fraction)
      if (!h.pin || h.pin.rope || h.pin.onStr) continue;
      for (let i = 0; i < N; i++) {
        const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((h.pin.x - a.x) * dx + (h.pin.y - a.y) * dy) / l2));
        if (Math.hypot(h.pin.x - (a.x + dx * u), h.pin.y - (a.y + dy * u)) < 9) { h.pin.rope = { r, i, u }; break; }
      }
    }
    const blocked = (x, y) => Query.point(solids, { x, y }).some(b => b.label !== "ladder" && !b.isSensor);   // lines, rectangles, blocks, boats ...: the rope cannot swing through them
    let pump = 0, pumpI = N;   // a figure hanging on this rope pumps it with the left stick: pushing in time with the swing builds it up
    for (const st of players()) for (const h of st.hands) {
      const rp = h.pin && h.pin.rope;
      if (rp && rp.r === r && st.curInp && !st.seat) { pump += Math.max(-1, Math.min(1, st.curInp.move.x)); pumpI = Math.min(pumpI, rp.i); }
    }
    pump = Math.max(-1, Math.min(1, pump));
    for (const q of pts) { q.ox = q.x; q.oy = q.y; }
    for (let i = 1; i <= N; i++) {
      const q = pts[i], k = i / N, vx = (q.x - q.px) * 0.985, vy = (q.y - q.py) * 0.985;
      q.px = q.x; q.py = q.y;
      const gust = Math.sin(t * 0.021 + it.x * 0.013) * 0.5 + Math.sin(t * 0.0067 + 1.3) * 0.35 + Math.sin(t * 0.05 + i * 0.4) * 0.12;
      q.x += vx + gust * 0.045 * (0.3 + k) + (i > pumpI ? pump * 0.16 * k : 0); q.y += vy + 0.6;
    }
    for (let it2 = 0; it2 < 8; it2++) {
      pts[0].x = it.x; pts[0].y = it.y;
      for (let i = 0; i < N; i++) {
        const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, diff = (d - seg) / d;
        if (i === 0) { b.x -= dx * diff; b.y -= dy * diff; } else { a.x += dx * diff * 0.5; a.y += dy * diff * 0.5; b.x -= dx * diff * 0.5; b.y -= dy * diff * 0.5; }
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i <= N; i++) {   // a point that ended up inside something goes back (sliding along the surface where possible)
        const q = pts[i];
        if (!blocked(q.x, q.y)) continue;
        if (!blocked(q.ox, q.y)) { q.x = q.ox; q.px = q.x; }
        else if (!blocked(q.x, q.oy)) { q.y = q.oy; q.py = q.y; }
        else { q.x = q.ox; q.y = q.oy; q.px = q.x; q.py = q.y; }
      }
      for (let i = 0; i < N; i++) {   // a segment that crosses a thin line between two free points: the end points stay where they were
        const a = pts[i], b = pts[i + 1];
        if (blocked((a.x + b.x) / 2, (a.y + b.y) / 2) || blocked((a.x * 3 + b.x) / 4, (a.y * 3 + b.y) / 4) || blocked((a.x + b.x * 3) / 4, (a.y + b.y * 3) / 4)) {
          if (i > 0) { a.x = a.ox; a.y = a.oy; a.px = a.x; a.py = a.y; }
          b.x = b.ox; b.y = b.oy; b.px = b.x; b.py = b.y;
        }
      }
    }
    for (const st of players()) for (const h of st.hands) {   // the hands that hold this rope move with it, so a hanging figure swings along
      const rp = h.pin && h.pin.rope;
      if (!rp || rp.r !== r) continue;
      if (rp.lx !== undefined && (Math.abs(h.pin.x - rp.lx) > 0.5 || Math.abs(h.pin.y - rp.ly) > 0.5)) { h.pin.rope = null; continue; }   // the climbing code moved the grip: find its place on the rope again
      const a = pts[rp.i], b = pts[rp.i + 1];
      h.pin.x = a.x + (b.x - a.x) * rp.u; h.pin.y = a.y + (b.y - a.y) * rp.u; rp.lx = h.pin.x; rp.ly = h.pin.y;
      if (h.con) h.con.pointB = { x: h.pin.x, y: h.pin.y };
    }
    for (let i = 0; i < N; i++) {
      const a = pts[i], b = pts[i + 1], bd = r.bodies[i];
      Body.setPosition(bd, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); Body.setAngle(bd, Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2);
    }
  }
}
function drawRopeLine(pts) {
  ctx.save(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 3.5; ctx.lineCap = ctx.lineJoin = "round"; ctx.shadowColor = "rgba(255,255,255,.5)"; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke();
  ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y - 3, 5, 0, 7); ctx.fillStyle = "#000"; ctx.stroke(); ctx.fill();   // the anchor ring
  const e = pts[pts.length - 1]; ctx.beginPath(); ctx.arc(e.x, e.y + 3, 4, 0, 7); ctx.fill(); ctx.stroke();      // a knot at the end
  ctx.restore();
}
// Row boat: a floating hull (dynamic body, the figures stand on it like on a block). Water drops under / beside it lift it (buoyancy),
// carry it along with the stream, and only on water can the riders row it (left stick).
const boatGeo = it => { const s = it.s || 1; return { s, hw: 62 * s, hh: 9 * s }; };
function buildBoat(it) {
  const g = boatGeo(it);
  const body = Bodies.rectangle(it.x, it.y - g.hh, 2 * g.hw, 2 * g.hh, { friction: 0.5, frictionStatic: 0.6, restitution: 0, frictionAir: 0.01, density: 0.0008, label: "boat", collisionFilter: DYN });
  const px = Bodies.rectangle(it.x, it.y - g.hh - 3.5, 2 * g.hw, 2 * g.hh - 7, { isStatic: true, label: "waterproxy", collisionFilter: { category: 0x0080, mask: WATER_CAT } });
  Composite.add(engine.world, [body, px]); solids.push(body);
  boats.push({ it, body, px, phase: 0, row: 0, riders: [], wet: false, dir: 1 });
}
function stepBoats() {
  for (const bt of boats) {
    const b = bt.body, p = b.position, g = boatGeo(bt.it);
    // buoyancy per segment of the hull: the water drops that touch the hull's bottom band lift exactly that part, so a hull that hangs
    // over the end of the water (a cliff edge) loses its lift there and the engine tips it forward - and it can never float above the water
    const SEG = 10, ca = Math.cos(b.angle), sa = Math.sin(b.angle), segW = 2 * g.hw / SEG, cntSeg = new Array(SEG).fill(0), topLy = new Array(SEG).fill(1e9);   // topLy: the water surface per segment (hull frame, y down)
    let n = 0;
    for (const w of water) {
      if (w.jet) continue;
      const q = w.b.position, dx = q.x - p.x, dy = q.y - p.y, lx = dx * ca + dy * sa, ly = -dx * sa + dy * ca;
      if (Math.abs(lx) < g.hw + 8 && ly > g.hh - 14 && ly < g.hh + 40) { const sk = Math.max(0, Math.min(SEG - 1, Math.floor((lx + g.hw) / segW))); topLy[sk] = Math.min(topLy[sk], ly - (w.b.circleRadius || 3)); }
      if (Math.abs(lx) < g.hw + 8 && ly > g.hh - 14 && ly < g.hh + 3) { cntSeg[Math.max(0, Math.min(SEG - 1, Math.floor((lx + g.hw) / segW)))]++; n++; }
    }
    const standing = players().filter(st => st.grounded && !st.seat && Math.abs(st.body.position.x - p.x) < g.hw && st.body.position.y < p.y && st.body.position.y > p.y - 100 * st.k);
    const seated = players().filter(st => st.seat && st.seat.pl.bt === bt), riders = seated.concat(standing);
    bt.riders = riders; bt.wetT = n >= 1 ? 25 : Math.max(0, (bt.wetT || 0) - 1); bt.wet = bt.wetT > 0;   // (a little hysteresis: no flicker between walking and rowing)
    if (Math.abs(b.velocity.x) > 0.02) for (const st of standing) Body.translate(st.body, { x: b.velocity.x, y: 0 });   // the riders travel with the boat (they stand still on it)
    let row = 0; for (const st of seated) row += st.seat.inp && st.seat.inp.move ? st.seat.inp.move.x : 0;   // the seated figures row with the left stick
    row = Math.max(-1, Math.min(1, Math.abs(row) < 0.15 ? 0 : row));
    if (row) bt.dir = row > 0 ? 1 : -1;
    b.friction = bt.wet ? 0.02 : 0.5; b.frictionStatic = bt.wet ? 0.02 : 0.6;   // on (even a little) water the hull glides over the floor
    const full = 2.5 * g.s, wgt = (b.mass + riders.reduce((m, st) => m + st.body.mass, 0)) * 0.0012;   // the lift carries the hull AND the real weight of everybody aboard (seated or standing) - nothing more   // per segment: a trace of water ~0.9 of its share of the weight, a real water layer more than that
    // On water the hull floats on a thin film just above the ground: a spring/damper per segment keeps ~6 px of clearance (so it glides, never drags,
    // never rises higher). Where a segment hangs over an edge there is no ground / water under it: that end loses its support and the engine tips the boat.
    // the seated riders have no body of their own: their weight pushes down on the hull where they sit, so two people over an edge tip it early
    for (const st of seated) {
      const sp = st.seat.pl.seatPos(st.k);
      Body.applyForce(b, { x: sp.x, y: sp.y }, { x: 0, y: st.body.mass * 0.0012 });
    }
    const anyTop = Math.min(...topLy);
    let tipM = 0, supCnt = 0;   // moment of the hull part that hangs over an edge (no ground / water under it)
    for (let k = 0; k < SEG && bt.wet; k++) {
      const off = (k + 0.5) * segW - g.hw;
      let gap = -1;
      for (let dd = 0; dd <= 34 && gap < 0; dd += 2) if (Query.point(solids, { x: p.x + off * ca - (g.hh + dd) * sa, y: p.y + off * sa + (g.hh + dd) * ca }).some(q => q.isStatic && q.label === "solid")) gap = dd;
      if (gap < 0) { tipM += (k + 0.5) / SEG * 2 - 1; continue; }
      supCnt++;
      // follow the real water surface under this segment: too high above it = sink, below it = rise (so it never floats higher than the water stands)
      const top = topLy[k] < 1e8 ? topLy[k] : anyTop;   // a segment without a drop of its own uses the water level of the rest (a little water is enough to drive)
      const d = top > 1e8 ? -99 : g.hh - top;   // > 0: the hull bottom is under the surface
      const f = d < -2 ? 0.8 : d > 2 ? 1.08 : 0.99;
      Body.applyForce(b, { x: p.x + off * ca, y: p.y + off * sa }, { x: 0, y: -wgt / SEG * f });
    }
    let vx = b.velocity.x, vy = b.velocity.y;
    if (n > 0 && supCnt > 0) { vy = Math.max(vy * (1 - 0.1 * supCnt / SEG), -1); if (!row) vx *= 0.93; }   // (the damping only acts while something carries it - never in free fall)   // the stream does not carry it away: without rowing it comes to rest
    if (bt.wet && row) { const lim = Math.max(2.8, Math.abs(vx)); vx = Math.max(-lim, Math.min(lim, vx + row * 0.05)); }
    vx = Math.max(-4.5, Math.min(4.5, vx));
    Body.setVelocity(b, { x: vx, y: vy });
    bt.row += (bt.wet ? row : 0) * 0.16; bt.phase += (bt.wet ? Math.abs(row) : 0) * 0.16 + 0.01;
    bt.bob = n > 0 ? Math.sin(windNow * 0.05 + p.x * 0.01) * 1.2 : 0;
    if (p.y > WORLD.h + 80 || p.x < -140 || p.x > WORLD.w + 140) {   // out of the picture: back at its place
      Body.setPosition(b, { x: bt.it.x, y: bt.it.y - g.hh }); Body.setAngle(b, 0); Body.setAngularVelocity(b, 0); Body.setVelocity(b, { x: 0, y: 0 });
      sparkles.push({ x: bt.it.x, y: bt.it.y - 30, t: 0 }); Sound.play("pling");
    }
    // the tipping itself is real physics (uneven lift + gravity); a keel-like stabiliser only rights it firmly while it is in the air, so it lands flat
    const air = n === 0 && Math.abs(b.velocity.y) > 0.3;
    let av = b.angularVelocity * (air ? 0.88 : 0.97) - (air ? 0.007 : 0) * b.angle;
    if (!air && tipM) av += Math.max(-0.03, Math.min(0.03, tipM * 0.006 * (1 + 0.5 * riders.length)));   // the overhanging end drops faster and steeper
    if (Math.abs(b.angle) > 0.8) { Body.setAngle(b, Math.sign(b.angle) * 0.8); av = 0; }
    Body.setAngularVelocity(b, av);
    Body.setPosition(bt.px, { x: p.x + 3.5 * sa, y: p.y - 3.5 * ca }); Body.setAngle(bt.px, b.angle);   // (7 px gap under the hull: the water flows / lies under it)
    // nobody may end up under / inside the hull (respawn at a spawn point under it, the boat coming back onto a figure): put them on the deck
    for (const st of players()) {
      if (st.seat) continue;
      const r = st.w(st.loc.ref), dx = r.x - p.x, dy = r.y - p.y, lx = dx * ca + dy * sa, ly = -dx * sa + dy * ca;
      if (Math.abs(lx) < g.hw && ly > -g.hh - 14 * st.k && ly < g.hh + 70 * st.k) {
        st.placeRef(p.x + Math.max(-g.hw + 12, Math.min(g.hw - 12, lx)) * ca, p.y - g.hh - 2 - st.STAND, 0); st.lastFree = null;
      }
    }
  }
}
function drawBoat(it, x, by, phase, bob, ang) {
  const g = boatGeo(it), s = g.s, deck = by - 2 * g.hh + (bob || 0), hw = g.hw;
  ctx.save(); if (ang) { ctx.translate(x, by - g.hh); ctx.rotate(ang); ctx.translate(-x, -(by - g.hh)); } ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000"; ctx.lineWidth = 3; ctx.lineJoin = ctx.lineCap = "round"; ctx.shadowColor = "rgba(255,255,255,.5)"; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(x - hw - 4 * s, deck - 8 * s); ctx.lineTo(x - hw, deck); ctx.lineTo(x - hw * 0.78, by + (bob || 0)); ctx.lineTo(x + hw * 0.78, by + (bob || 0)); ctx.lineTo(x + hw, deck); ctx.lineTo(x + hw + 4 * s, deck - 8 * s);
  ctx.lineTo(x + hw - 2 * s, deck - 3 * s); ctx.lineTo(x - hw + 2 * s, deck - 3 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
  for (const sd of [-1, 1]) {   // oars swing while rowing
    const a = 0.85 + Math.sin(phase * 2 + (sd > 0 ? 0.6 : 0)) * 0.4, ox = sd * 36 * s, l = 40 * s;
    ctx.beginPath(); ctx.moveTo(x + ox - sd * Math.cos(a) * 10 * s, deck - 3 * s - Math.sin(a) * 10 * s); ctx.lineTo(x + ox + sd * Math.cos(a) * l, deck - 3 * s + Math.sin(a) * l); ctx.stroke();
  }
  ctx.restore();
}
function drawFountain(it) {
  const g = fountGeo(it), s = g.s, x = it.x, y = it.y;
  ctx.save(); ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000"; ctx.lineWidth = 3; ctx.lineJoin = ctx.lineCap = "round"; ctx.shadowColor = "rgba(255,255,255,.5)"; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(x - 23 * s, y); ctx.lineTo(x - 23 * s, y - 6 * s); ctx.lineTo(x - 8 * s, y - 6 * s); ctx.lineTo(x - 8 * s, y - 34 * s);   // foot + column
  ctx.moveTo(x + 23 * s, y); ctx.lineTo(x + 23 * s, y - 6 * s); ctx.lineTo(x + 8 * s, y - 6 * s); ctx.lineTo(x + 8 * s, y - 34 * s);
  ctx.moveTo(x - 23 * s, y); ctx.lineTo(x + 23 * s, y); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - g.W - 3 * s, y - 58 * s); ctx.lineTo(x - g.W - 3 * s, y - 34 * s); ctx.lineTo(x + g.W + 3 * s, y - 34 * s); ctx.lineTo(x + g.W + 3 * s, y - 58 * s);   // basin
  ctx.moveTo(x - g.W + 3 * s, y - 58 * s); ctx.lineTo(x - g.W + 3 * s, y - 40 * s); ctx.lineTo(x + g.W - 3 * s, y - 40 * s); ctx.lineTo(x + g.W - 3 * s, y - 58 * s);
  ctx.moveTo(x - 3 * s, y - 40 * s); ctx.lineTo(x - 3 * s, y - 64 * s); ctx.lineTo(x + 3 * s, y - 64 * s); ctx.lineTo(x + 3 * s, y - 40 * s);   // spout
  ctx.stroke(); ctx.restore();
}
// The basket is made of solid (moving) bodies: step in, ride along. y = floor of the basket.
const hotGeo = (it, x, y) => { const s = it.s || 1; return { s, hw: 30 * s, wall: 30 * s, top: y - 30 * s, C: { x, y: y - 30 * s - 96 * s }, R: 52 * s }; };
function buildHotAir(it) {
  const o = { isStatic: true, friction: 0.9, label: "solid" }, g = hotGeo(it, it.x, it.y);
  const parts = [Bodies.rectangle(it.x, it.y + 3, 2 * g.hw, 6, o), Bodies.rectangle(it.x - g.hw + 3, it.y - g.wall / 2, 6, g.wall, o), Bodies.rectangle(it.x + g.hw - 3, it.y - g.wall / 2, 6, g.wall, o)];
  parts.forEach(p => { p.collisionFilter.category = 0x0010; p.collisionFilter.mask = 0xFFFFFFFF & ~0x0008; });   // marbles / balls / balloons pass through the basket (it never pushes them away);   // so that a rider can collide with the basket only
  solids.push(...parts); Composite.add(engine.world, parts);
  const r = rng(Math.abs(Math.round(it.x * 13 + it.y * 7)) + 5);
  const y0 = freeHotY(it.s || 1, () => 300 + r() * (WORLD.h - 300 - 180), it.y);   // (a balloon placed at a mask zone's height starts elsewhere)
  const okNow = freeHotY(it.s || 1, () => it.y, null) !== null;
  const yStart = okNow ? it.y : y0;
  hotairs.push({ it, x: it.x, y: yStart, ty: yStart, sp: 0.3 + r() * 0.3, dir: 1, parts, r, t: 0, stuck: 0, burn: 120 + r() * 300 });
}
// The balloon never sails at the height of a mask zone (e.g. the TV): it would vanish behind it. Pick a height whose
// whole balloon (top of the envelope to the basket floor) clears every mask zone; `fallback` if there is no such height.
function freeHotY(s, pick, fallback) {
  const masks = level.items.filter(it => it.t === "mask");
  const ok = y => masks.every(m => y + 8 < m.y - 10 || y - 180 * s > m.y + m.h + 10);
  for (let i = 0; i < 60; i++) { const y = pick(); if (ok(y)) return y; }
  return fallback;
}
function moveHotAir(h) {
  const it = h.it, g = hotGeo(it, h.x, h.y);
  const riders = [];
  for (const st of players()) {
    const p = st.body.position;
    // standing in the basket or on its rim - or jumping up and down inside it - means riding along
    const reach = 100 * Math.max(g.s, 1) * Math.max(1, st.k);
    const riding = Math.abs(p.x - h.x) < (st.grounded ? g.hw + 16 : g.hw - 4) && p.y < h.y + 6 && p.y > h.y - (st.grounded ? g.wall + 75 * st.k : 1.3 * reach);   // a hop inside the basket stays aboard; leaving it sideways or going higher = out
    // hanging on the basket from outside (a hand grips one of its parts)?
    const hands = st.hands.filter(hd => hd.pin && (hd.pin.onHot === h || h.parts.some(b => hd.pin.x > b.bounds.min.x - 12 && hd.pin.x < b.bounds.max.x + 12 && hd.pin.y > b.bounds.min.y - 12 && hd.pin.y < b.bounds.max.y + 12)));
    for (const hd of hands) hd.pin.onHot = h;
    // standing: the feet must really be on the basket floor or its rim - a balloon sweeping past below/above never takes anyone along
    const fy = Math.max(...st.feet.map(f => f.y)), onBasket = !st.grounded || h.occupied || Math.abs(fy - h.y) < 14 * st.k || Math.abs(fy - (h.y - g.wall)) < 14 * st.k;
    if ((riding && onBasket) || hands.length > 0) riders.push({ st, hands });
  }
  const occupied = riders.length > 0;
  h.riders = riders;
  h.t++;
  // It sails at its own height, in front of the drawn lines / rectangles, and is never stopped by them - with or without
  // a passenger (the passenger ignores them too, see stepItems: only the basket itself is solid for the rider).
  if (h.ty === undefined) h.ty = h.y;
  let ny = h.y + Math.max(-0.35, Math.min(0.35, (h.ty - h.y) * 0.01)) + Math.sin(h.t * 0.012) * 0.06;
  let nx = h.x + h.sp * h.dir * (occupied ? 0.8 : 1);
  if (occupied && (nx > WORLD.w - 130 || nx < 130)) { h.dir = nx > WORLD.w / 2 ? -1 : 1; nx = h.x + h.sp * h.dir; }   // never sails off with the passenger: turns around
  if (!occupied && h.dir < 0 && nx + 2.2 * g.R < 0) h.dir = 1;   // (it only turns around on a collision or with a passenger)
  if (!occupied && nx - 2.2 * g.R > WORLD.w) { nx = -2.2 * g.R; ny = freeHotY(h.it.s || 1, () => 300 + h.r() * (WORLD.h - 300 - 180), ny); h.ty = ny; h.dir = 1; h.sp = 0.3 + h.r() * 0.3; }   // next pass: new height
  h.occupied = occupied;
  if (h.x > 0 && h.x < WORLD.w && --h.burn < 0) { h.burn = (occupied ? 300 : 500) + h.r() * 300; Sound.play("burner", occupied ? 1 : 0.6); }   // the burner fires now and then
  const dx = nx - h.x, dy = ny - h.y;
  h.x = nx; h.y = ny;
  const set = (b, ox, oy) => Body.setPosition(b, { x: h.x + ox, y: h.y + oy });
  set(h.parts[0], 0, 3); set(h.parts[1], -g.hw + 3, -g.wall / 2); set(h.parts[2], g.hw - 3, -g.wall / 2);
  if (occupied && Math.abs(dx) < 50) {
    for (const { st, hands } of riders) {
      Body.translate(st.body, { x: dx, y: dy });
      for (const hd of hands) { hd.pin.x += dx; hd.pin.y += dy; if (hd.con) hd.con.pointB = { x: hd.pin.x, y: hd.pin.y }; }   // the grips travel with the basket
    }
  } else if (!occupied && Math.abs(dx) > 50) return;
}
// marble crate: an open-topped box full of marbles. It is too high to walk into: jump in and the marbles tumble out.
function buildCrate(it0) {
  // nothing floats: a crate placed in mid-air drops straight down onto the next surface (runtime copy; the saved position is unchanged)
  let it = it0;
  // building blocks hold a crate too: use where they come to rest (blocks are built separately and move, so go by their placed spots)
  const blockTops = level.items.filter(q => q.t === "block").map(q => {
    let y = q.y;
    for (; y < WORLD.h + 40; y += 2) if (Query.region(solids, { min: { x: q.x - q.r + 2, y: y + q.r - 1 }, max: { x: q.x + q.r - 2, y: y + q.r + 3 } }).some(b => b.isStatic && b.label !== "ladder")) break;
    return { x0: q.x - q.r, x1: q.x + q.r, top: y - q.r };
  });
  const supported = dy => Query.region(solids, { min: { x: it0.x + 2, y: it0.y + it0.h + dy - 1 }, max: { x: it0.x + it0.w - 2, y: it0.y + it0.h + dy + 3 } }).some(b => b.isStatic && b.label !== "ladder")
    || blockTops.some(q => q.x1 > it0.x + 2 && q.x0 < it0.x + it0.w - 2 && q.top >= it0.y + it0.h + dy - 1 && q.top <= it0.y + it0.h + dy + 3);
  if (!supported(0)) for (let dy = 2; it0.y + it0.h + dy < WORLD.h + 40; dy += 2) if (supported(dy)) { it = { ...it0, y: it0.y + dy - 2 }; break; }
  const o = { isStatic: true, friction: 0.6, label: "solid" }, T = 8;
  const parts = [
    Bodies.rectangle(it.x + it.w / 2, it.y + it.h - T / 2, it.w, T, o),
    Bodies.rectangle(it.x + T / 2, it.y + it.h / 2, T, it.h, o),
    Bodies.rectangle(it.x + it.w - T / 2, it.y + it.h / 2, T, it.h, o),
  ];
  solids.push(...parts); Composite.add(engine.world, parts);
  crates.push({ it });
  const cols = Math.max(1, Math.floor((it.w - 2 * T - 4) / 12)), rows = Math.max(1, Math.floor((it.h - 2 * T - 10) / 12));
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    const body = Bodies.circle(it.x + T + 8 + q * 12 + (r % 2) * 3, it.y + it.h - T - 8 - r * 12, 5.5,
      { restitution: 0.45, friction: 0.02, frictionAir: 0.001, density: 0.002, label: "marble", collisionFilter: { category: 0x0008, mask: 0xFFFFFFFF & ~0x0002 } });
    Composite.add(engine.world, body); dyn.push({ it, body, marble: q * 7 + r });
  }
}
// the figure jumped into the crate: the marbles are thrown up and tumble over the rim
function splashCrate(c, x) {
  Sound.play("land", 0.6);
  const it = c.it;
  for (const d of dyn) if (d.it === it && d.marble !== undefined) {
    const q = d.body.position;
    if (q.x < it.x || q.x > it.x + it.w || q.y < it.y - 6 || q.y > it.y + it.h) continue;   // already out of the crate: leave it alone
    const side = Math.sign(d.body.position.x - x) || (Math.random() < 0.5 ? -1 : 1);
    Body.setVelocity(d.body, { x: side * (1 + Math.random() * 4), y: -3 - Math.random() * 5 });
  }
}
// rope bridge: planks on a chain between two anchors, wobbly. The figure's weight is applied to the planks it stands on.
function buildBridge(it) {
  const len = Math.hypot(it.x2 - it.x1, it.y2 - it.y1), n = Math.max(3, Math.round(len / 24)), pw = len / n * 1.025, ang = Math.atan2(it.y2 - it.y1, it.x2 - it.x1);
  const planks = [], cons = [];
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n;
    planks.push(Bodies.rectangle(it.x1 + (it.x2 - it.x1) * f, it.y1 + (it.y2 - it.y1) * f, pw * 0.94, 8,
      { angle: ang, density: 0.0006, frictionAir: 0.02, friction: 0.5, label: "plank", collisionFilter: { category: 0x0004, mask: 0x0008 } }));
  }
  const h = pw / 2;
  const link = (a, b, pa, pb) => Constraint.create({ bodyA: a, pointA: pa, bodyB: b, pointB: pb, length: 0.5, stiffness: 0.9, damping: 0.05 });
  cons.push(Constraint.create({ pointA: { x: it.x1, y: it.y1 }, bodyB: planks[0], pointB: { x: -h, y: 0 }, length: 0.5, stiffness: 0.9 }));
  for (let i = 1; i < n; i++) cons.push(link(planks[i - 1], planks[i], { x: h, y: 0 }, { x: -h, y: 0 }));
  cons.push(Constraint.create({ pointA: { x: it.x2, y: it.y2 }, bodyB: planks[n - 1], pointB: { x: h, y: 0 }, length: 0.5, stiffness: 0.9 }));
  Composite.add(engine.world, [...planks, ...cons]); solids.push(...planks);
  bridges.push({ it, planks, cons });
}
function spawnBalloon(it) {
  const body = Bodies.circle(it.x, it.y - it.len, it.r || 24, { restitution: 0.3, frictionAir: 0.05, density: 0.00015, label: "balloon" });
  const con = Constraint.create({ pointA: { x: it.x, y: it.y }, bodyB: body, length: it.len, stiffness: 0.03, damping: 0.1 });
  Composite.add(engine.world, [body, con]);
  // the string is a thin grabbable body (like a ladder) that follows anchor -> balloon every step
  const str = Bodies.rectangle(it.x, it.y - it.len / 2, it.len, 6, { isStatic: true, label: "ladder", collisionFilter: { mask: 0 }, angle: -Math.PI / 2 });
  solids.push(str);
  return { it, body, con, str, slen: it.len, held: false, sq: 100 };
}
// the figure bumps a balloon: the string comes loose and it floats away
Matter.Events.on(engine, "collisionStart", ev => {
  for (const p of ev.pairs) {
    const a = p.bodyA.parent, b = p.bodyB.parent, who = players().find(st => st.body === a || st.body === b), o = who ? (a === who.body ? b : a) : null;
    const d = o && dyn.find(d => d.body === o && d.con);
    if (d && !d.held) { Composite.remove(engine.world, d.con); dropString(d); d.con = null; Body.setVelocity(d.body, { x: who.body.velocity.x * 0.8, y: -2 }); Sound.play("balloonFree", 1); }
    // sounds of things bumping into each other: by label and impact speed
    const va = p.bodyA.velocity, vb = p.bodyB.velocity, sp = Math.hypot(va.x - vb.x, va.y - vb.y);
    const lab = [p.bodyA.label, p.bodyB.label];
    if (lab.includes("block") && sp > 1.2) Sound.play("tok", Math.min(1.2, sp / 6));
    else if (lab.includes("ball") && sp > 1.8) Sound.play("bounce", Math.min(1.2, sp / 9));
    else if (lab.includes("balloon") && sp > 0.9 && (o === null || !dyn.find(d => d.body === o && d.con))) Sound.play("boop", Math.min(1, sp / 4));
    else if (lab.includes("marble") && sp > 1.5 && Math.random() < 0.6) Sound.play("clink", Math.min(1.2, sp / 6));
  }
});
function dropString(d) {
  for (const st of players()) st.pull = null;
  if (!d.str) return;
  const i = solids.indexOf(d.str); if (i >= 0) solids.splice(i, 1);
  d.str = null;
  for (const st of players()) for (const h of st.hands) if (h.pin && h.pin.onStr === d) st.release(st.hands.indexOf(h), true);   // the string is gone
}
// The string: follows the balloon, can be climbed, and whoever hangs on it pulls the balloon down.
function stepString(d) {
  const it = d.it, b = d.body, r = it.r || 24;
  const kx = b.position.x, ky = b.position.y + r * 1.17;
  const dx = kx - it.x, dy = ky - it.y, dist = Math.hypot(dx, dy) || 1, ux = dx / dist, uy = dy / dist;
  Body.setAngle(d.str, 0); Body.scale(d.str, dist / d.slen, 1); d.slen = dist;
  Body.setAngle(d.str, Math.atan2(dy, dx)); Body.setPosition(d.str, { x: it.x + dx / 2, y: it.y + dy / 2 });
  let held = false, maxD = 0, grounded = true; const holders = [];
  for (const st of players()) for (const h of st.hands) {
    if (!h.pin) continue;
    if (!h.pin.onStr) {   // newly gripped on the string?
      const t = Math.max(0, Math.min(1, ((h.pin.x - it.x) * ux + (h.pin.y - it.y) * uy) / dist));
      if (Math.hypot(h.pin.x - (it.x + ux * dist * t), h.pin.y - (it.y + uy * dist * t)) < 9) { h.pin.onStr = d; h.pin.d = t * dist; }
    }
    if (h.pin.onStr === d) {   // the grip slides along with the string
      held = true; h.pin.d = Math.min(h.pin.d, dist - 10); maxD = Math.max(maxD, h.pin.d);
      if (!holders.includes(st)) { holders.push(st); if (!st.grounded) grounded = false; }
      h.pin.x = it.x + ux * h.pin.d; h.pin.y = it.y + uy * h.pin.d;
      if (h.con) h.con.pointB = { x: h.pin.x, y: h.pin.y };
    }
  }
  d.held = held;
  // hanging on it pulls the balloon down (never right into the hands); let go and it floats back up
  const before = d.con.length;
  if (held) d.con.length = Math.min(d.con.length, Math.max(maxD + 45, 40, d.con.length - (grounded ? 0.8 : 1.5)));   // only ever sinks while held
  else d.con.length = Math.min(it.len, d.con.length + 0.6);
  // pulling the balloon down without climbing: the hands work hand over hand (animation, see Stickman.limbs)
  return held && d.con.length < before - 0.01 ? { ux, uy, holders } : null;
}
// While riding (or hanging on) a hot air balloon the figure ignores all scenery - only the basket is solid for it.
function rideFilter() {
  for (const st of players()) {
    const h = hotairs.find(x => x.riders && x.riders.some(r => r.st === st)), b = st.body;
    if (h && !st.only) b.parts.forEach(p => (p.collisionFilter.mask = 0x0010));
    else if (!h && st.only) b.parts.forEach(p => (p.collisionFilter.mask = 0xFFFFFFFF));
    st.only = h ? h.parts : null;
  }
}
// per physics step: lift for balloons, feet push balls, objects that left the picture come back
let windNow = 0;
// walking against a block / boat shoves it along at (nearly) walking speed - the engine alone only gives a crawl, because the figure's own
// speed control is re-applied every frame
function pushThings() {
  for (const st of players()) {
    const mv = st.curInp && st.curInp.move ? st.curInp.move.x : 0;
    if (!st.grounded || st.seat || Math.abs(mv) < 0.3 || st.carry) continue;
    const dir = Math.sign(mv), r = st.w(st.loc.ref), feet = r.y + st.STAND, S = st.k;
    const bodies = dyn.filter(d => d.body.label === "block").map(d => d.body).concat(boats.map(bt => bt.body));
    for (const b of bodies) {
      const bb = b.bounds, edge = dir > 0 ? bb.min.x : bb.max.x;
      if ((edge - r.x) * dir < 0 || (edge - r.x) * dir > 20 * S) continue;   // touching, in front of us
      if (feet < bb.min.y + 6 || r.y > bb.max.y) continue;                 // our legs are beside it, not above it
      const sp = (st.curInp.run ? 6.1 : 3.4) * S * Math.abs(mv) * 0.9;
      if (Math.abs(b.velocity.x) < sp) Body.setVelocity(b, { x: dir * sp, y: b.velocity.y });
    }
  }
}
function blockCovered(b) {   // another block stands on this one: it cannot be taken away
  const strip = { min: { x: b.bounds.min.x + 2, y: b.bounds.min.y - 6 }, max: { x: b.bounds.max.x - 2, y: b.bounds.min.y + 1 } };
  return dyn.some(d => d.body !== b && d.body.label === "block" && Matter.Bounds.overlaps(d.body.bounds, strip));
}
const TRAMP_TOP = 12;   // height of the mat above the ground point
function stepTramps() {   // anything that lands on a trampoline from above is thrown back up
  for (const st of players()) st.aRecent = (st.curInp && st.curInp.jump) ? 15 : Math.max(0, (st.aRecent || 0) - 1);   // A pressed in the last ~15 frames
  for (const tr of tramps) {
    tr.t++;
    const top = tr.it.y - TRAMP_TOP, hw = tr.it.w / 2 + 2;
    for (const st of players()) {
      const b = st.body, v = b.velocity, sq = Math.sqrt(st.k);
      if (st.seat || st.hands.some(h => h.pin) || Math.abs(b.position.x - tr.it.x) > hw) continue;
      const feet = b.position.y + st.STAND, fv = Math.max(v.y, st.fallVy || 0);   // (update() already zeroed vy when the figure counts as grounded)
      const aNow = !!(st.curInp && st.curInp.jump);
      const land = fv > 2 && feet >= top - 14 && feet <= top + 10;
      const hop = aNow && v.y < -5 && feet >= top - 14 && feet <= top + 10;   // A while standing on the mat
      if (land || hop) {
        // A just before landing / on the mat: every bounce a little higher; without A the chain starts over
        st.trampLvl = (aNow || st.aRecent > 0) ? Math.min((st.trampLvl || 0) + 1, 9) : 0;
        const base = land ? Math.max(10.5, Math.min(fv * 1.05, 13)) : 10.5;
        Body.setVelocity(b, { x: v.x, y: -(base + 1.3 * st.trampLvl) * sq });
        st.airMul = (base + 1.3 * st.trampLvl) / 10.5;   // (stickman.js: higher launch = more horizontal reach)
        st.boostT = 3; st.aRecent = 0;
        st.jumpCd = 8; st.grounded = false; st.coyote = 0; st.airT = 0;
        tr.t = 0; Sound.play("boing", Math.min(0.9, 0.5 + 0.05 * st.trampLvl));
      }
    }
    for (const d of dyn) {
      const b = d.body;
      if (!(d.marble !== undefined || b.label === "ball" || b.label === "block") || b.isStatic || Math.abs(b.position.x - tr.it.x) > hw + (b.circleRadius || 0)) continue;
      const bot = b.bounds.max.y;
      if (b.velocity.y > 1.5 && bot >= top - 4 - b.velocity.y && bot <= top + 10) {
        Body.setVelocity(b, { x: b.velocity.x, y: -Math.max(9, Math.min(b.velocity.y * 1.05, 13)) });
        tr.t = 0; Sound.play("boing", 0.35);
      }
    }
  }
}
function stepItems() {
  stepTramps();
  windNow++;
  pushThings();
  stepWater();
  stepBoats();
  stepRopes();
  for (const st of players()) if (st.grounded && bridges.length && Math.abs(st.body.velocity.x) > 1 && windNow % 26 === 0 && bridges.some(br => br.planks.some(p => Math.abs(p.position.x - st.body.position.x) < 30 && Math.abs(p.position.y - st.body.position.y) < 90))) Sound.play("creak", 1);   // rope bridge creaks under foot
  for (const h of hotairs) moveHotAir(h);
  stepPlanes();
  rideFilter();
  for (const st of players()) {
    st.rideIn = st.rideIn || new Set();
    if (st.only) {   // riding in the hot air balloon: the rider passes through the crate, but still plunges into the marbles (also coming from below)
      const p = st.body.position;
      for (const c of crates) {
        const inside = p.x > c.it.x + 8 && p.x < c.it.x + c.it.w - 8 && p.y > c.it.y && p.y < c.it.y + c.it.h - 8;
        if (inside && !st.rideIn.has(c)) splashCrate(c, p.x);
        if (inside) st.rideIn.add(c); else st.rideIn.delete(c);
      }
    } else st.rideIn.clear();
  }
  const pulls = new Map();   // set by whichever balloon string is being pulled down (with several balloons the others must not cancel it)
  for (const c of clouds) { c.x += c.sp; if (c.x - 1.9 * c.it.s > WORLD.w) c.x = -1.9 * c.it.s; }   // slowly drifting right, re-enter on the left
  if (bridges.length) for (const st of players()) if (st.grounded) {   // the figure stands on planks: they carry its weight (and wobble when it walks)
    const fx = st.body.position.x, w = st.body.mass * 0.0012 * 1.5 * (st.k > 0 ? st.k : 1);
    for (const br of bridges) {
      const near = br.planks.filter(p => Math.abs(p.position.x - fx) < 30).sort((a, b) => Math.abs(a.position.x - fx) - Math.abs(b.position.x - fx)).slice(0, 2);
      if (near.length && st.body.position.y < near[0].position.y) for (const p of near) Body.applyForce(p, p.position, { x: st.body.velocity.x * w * 0.15, y: w / near.length });
    }
  }
  let rolling = 0;
  for (const d of [...dyn]) {
    const b = d.body, p = b.position;
    if (b.label === "block") {   // a block that left the picture is tossed back up (with a boing) onto the next surface and can be used again
      if (players().some(st => st.carry === b)) { /* held in the hand: it travels with the figure */ }
      else if (!d.flyUp && (p.y > WORLD.h + 120 || p.x < -120 || p.x > WORLD.w + 120 || p.y < -300)) { relaunchBlock(d); continue; }
      if (d.flyUp && p.y < d.flyUp.ys - d.it.r - 2 && b.velocity.y > -1) { b.collisionFilter.mask = 0xFFFFFFFF; b.frictionAir = 0.02; d.flyUp = null; }
    }
    // left the picture: gone for good (until the page is reloaded or the level is edited)
    if (b.label !== "block" && (p.y > WORLD.h + 200 || p.x < -200 || p.x > WORLD.w + 200 || (!d.con && p.y < -120))) {
      Composite.remove(engine.world, b); d.con && Composite.remove(engine.world, d.con);
      dropString(d); dyn.splice(dyn.indexOf(d), 1); continue;
    }
    if (b.label === "balloon") {
      // a very light breeze: slow, irregular sway (every balloon has its own phase)
      const w = windNow + (d.it.x % 97);
      Body.applyForce(b, p, { x: b.mass * 0.0012 * (0.022 * Math.sin(w * 0.021) + 0.014 * Math.sin(w * 0.057 + 1.3)), y: -b.mass * 0.0012 * (1.5 + 0.03 * Math.sin(w * 0.035)) });
      if (d.con && d.str) { const r = stepString(d); if (r) for (const st of r.holders) pulls.set(st, r); }
    }
    if ((b.label === "ball" || b.label === "block") && !b.isStatic && Math.abs(b.velocity.y) < 0.5 && Math.abs(b.velocity.x) > 0.7)
      rolling = Math.max(rolling, Math.min(1, Math.abs(b.velocity.x) / (b.label === "ball" ? 7 : 4)) * (b.label === "ball" ? 1 : 0.7));   // rolling ball / sliding block
    if (b.label === "balloon" && !d.con && p.y > 0 && p.y < WORLD.h && p.x > 0 && p.x < WORLD.w && --d.sq < 0) { d.sq = 120 + Math.random() * 240; Sound.play("squeak", 1); }   // a floating balloon squeaks now and then
    // feet and hands are not Matter bodies: push things they touch
    if (b.label !== "block") for (const st of players()) {
      const sv = st.body.velocity;
      for (const q of [...st.feet, ...st.hands]) {
        const dx = p.x - q.x, dy = p.y - q.y, dist = Math.hypot(dx, dy), rad = (b.circleRadius || 24) + 4;
        if (dist < rad && dist > 0.01) {
          const nx = dx / dist, ny = dy / dist, push = sv.x * nx + sv.y * ny;
          if (push > 0) Body.setVelocity(b, { x: b.velocity.x + nx * push * 0.9, y: b.velocity.y + ny * push * 0.9 });
        }
      }
    }
  }
  Sound.roll(rolling);
  for (const st of players()) { const pulling = pulls.get(st); st.pull = pulling ? { t: (st.pullT = (st.pullT || 0) + 0.13), ux: pulling.ux, uy: pulling.uy } : null; }
}
const snap = () => JSON.stringify({ shapes: level.shapes, items: level.items, spawn: level.spawn });
function saveUndo() { try { localStorage.setItem("beamer-undo", JSON.stringify(undo)); } catch (e) { undo.splice(0, undo.length >> 1); } }
function pushUndo() { undo.push(snap()); if (undo.length > 100) undo.shift(); redo = []; saveUndo(); }
function restoreSnap(s) { Object.assign(level, JSON.parse(s)); rebuild(); players().forEach(st => st.respawn(level.spawn)); save(); }
function doUndo() {
  const s = undo.pop(); if (!s) { Sound.play("tick", 0.3); return; }
  redo.push(snap()); saveUndo(); restoreSnap(s); Sound.play("tick");
}
function doRedo() {
  const s = redo.pop(); if (!s) return;
  undo.push(snap()); saveUndo(); restoreSnap(s); Sound.play("tick");
}
function commit(shape) { if (drawVis) shape.vis = true; Sound.play("tick"); pushUndo(); level.shapes.push(shape); rebuild(); save(); }
function commitItem(it) { Sound.play("tick"); pushUndo(); level.items.push(it); rebuild(); save(); }

function applyScale(v, persist = true) {
  level.scale = v; stick.k = v; if (stick2) stick2.k = v;
  $("scale").value = v; $("scaleval").textContent = v.toFixed(2).replace(/0$/, "") + "x";
  players().forEach(st => st.respawn(level.spawn));
  if (persist) save();
}
$("titlepos").onchange = e => { const v = TITLE_PRESETS[e.target.value]; if (v) { titleXY = { x: v[0], y: v[1] }; saveTitleXY(); nextUI.preview = 150; } e.target.blur(); };   // preset; Move tool: drag the title freely
$("scale").oninput = e => applyScale(parseFloat(e.target.value));
$("scale").onchange = e => e.target.blur();   // give focus back so Space (jump) does not move the slider

// ---------------------------------------------------------------- Background
for (const v of [$("bgvideo"), $("cam")]) {
  v.hidden = false;
  v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none";
}
function loadBg(bg) {
  level.bg = bg; bgEl = null;
  if (!bg) return;
  const url = bg.url + "?t=" + Date.now();
  if (bg.type === "image") { const im = new Image(); im.onload = () => (bgEl = im); im.src = url; }
  else { const v = $("bgvideo"); v.src = url; v.play().catch(() => {}); bgEl = v; }
}
async function upload(blob, type) {
  const r = await fetch("/api/background", { method: "POST", headers: { "Content-Type": type }, body: blob });
  const j = await r.json();
  if (j.error) return alert(j.error);
  loadBg(j.bg); save();
}
$("file").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  if (!f.type) return alert("Unknown file type - please use JPG, PNG, MP4 or WebM.");
  upload(f, f.type); e.target.value = "";
};
let camStream = null, rec = null;
async function startCam() {
  if (camStream) return;
  camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  const cam = $("cam"); cam.srcObject = camStream; await cam.play(); bgEl = cam;
}
function stopCam() { camStream && camStream.getTracks().forEach(t => t.stop()); camStream = null; }
$("btn-photo").onclick = async e => {
  const b = e.currentTarget;
  try {
    if (!camStream) { await startCam(); b.textContent = "📸 Take it now"; return; }
    const cam = $("cam"), c = document.createElement("canvas");
    c.width = cam.videoWidth; c.height = cam.videoHeight; c.getContext("2d").drawImage(cam, 0, 0);
    stopCam(); b.textContent = "📷 Webcam photo";
    c.toBlob(bl => upload(bl, "image/jpeg"), "image/jpeg", 0.92);
  } catch (err) { alert("Camera: " + err.message); }
};
$("btn-rec").onclick = async e => {
  const b = e.currentTarget;
  try {
    if (rec) { rec.stop(); return; }
    await startCam();
    const mime = MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "video/mp4";
    const chunks = [];
    rec = new MediaRecorder(camStream, { mimeType: mime });
    rec.ondataavailable = ev => chunks.push(ev.data);
    rec.onstop = () => { rec = null; stopCam(); b.textContent = "⏺ Webcam video"; b.classList.remove("rec"); upload(new Blob(chunks, { type: mime }), mime); };
    rec.start(); b.textContent = "⏹ Stop"; b.classList.add("rec");
  } catch (err) { alert("Camera: " + err.message); }
};
$("btn-rmbg").onclick = async () => {
  if (!level.bg && !bgEl) return;
  if (rec) rec.stop();
  stopCam();
  const v = $("bgvideo"); v.pause(); v.removeAttribute("src"); v.load();
  await fetch("/api/background", { method: "DELETE" });
  loadBg(null); save();
};
function drawCover(el, alpha) {
  const iw = el.naturalWidth || el.videoWidth, ih = el.naturalHeight || el.videoHeight;
  if (!iw) return;
  const s = Math.max(WORLD.w / iw, WORLD.h / ih);
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.drawImage(el, (WORLD.w - iw * s) / 2, (WORLD.h - ih * s) / 2, iw * s, ih * s);
  ctx.restore();
}

// ---------------------------------------------------------------- Layout & keystone
function homography(src, dst) {
  const A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u, u], [0, 0, 0, x, y, 1, -x * v, -y * v, v]);
  }
  for (let c = 0; c < 8; c++) {                 // Gaussian elimination
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) if (r !== c) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row, i) => row[8] / row[i]);
}
function layout() {
  const W = innerWidth, H = innerHeight;
  const w = Math.min(W, H * 16 / 9), h = w * 9 / 16;
  box = { left: (W - w) / 2, top: (H - h) / 2, w, h };
  Object.assign(stage.style, { left: box.left + "px", top: box.top + "px", width: w + "px", height: h + "px" });
  if (mode === "edit") stage.style.transform = "none";
  else {
    const k = level.keystone.map(([fx, fy]) => [fx * w, fy * h]);
    const m = homography([[0, 0], [w, 0], [w, h], [0, h]], k);
    stage.style.transform = `matrix3d(${m[0]},${m[3]},0,${m[6]},${m[1]},${m[4]},0,${m[7]},0,0,1,0,${m[2]},${m[5]},0,1)`;
  }
  kslayer.querySelectorAll(".kh").forEach((el, i) => {
    el.style.left = box.left + level.keystone[i][0] * w + "px";
    el.style.top = box.top + level.keystone[i][1] * h + "px";
  });
}
for (let i = 0; i < 4; i++) {
  const el = document.createElement("div"); el.className = "kh"; kslayer.appendChild(el);
  el.onpointerdown = e => {
    el.setPointerCapture(e.pointerId);
    el.onpointermove = ev => {
      level.keystone[i] = [(ev.clientX - box.left) / box.w, (ev.clientY - box.top) / box.h];
      layout();
    };
    el.onpointerup = () => { el.onpointermove = null; save(); };
  };
}
addEventListener("resize", layout);

// ---------------------------------------------------------------- Modes
const HELP = {
  play: "Left stick: walk (press it: run) / swing · Right stick: reach hands\nA: jump · RT = action: hold to grab a line / ladder / balloon string (in the air or hanging, release to let go) · tap: crouch + pick up a marble, tap again: drop it · tap at the bed: lie down · tap near a parachute: put it on (RT again: put it down), RB in mid-air: open / close it · tap near an umbrella: pick it up (RB opens / closes it, RT again puts it down) · tap near a flashlight: pick it up (RB on / off, right stick aims the beam, RT again puts it down) · tap next to a light switch: flip it (dark picture: only flashlights and your own glow reveal it) · tap next to a row boat: climb in (left stick rows on water, RT again: get out) · tap near a trumpet: pick it up (one thing at a time, the old one drops), RT again: put it down, RB: play (right stick = note) · 2 controllers = 2 player race (player 2 has long hair; first at the flag wins the level) · reach the finish flag (bottom right): cheering, then the next saved level starts in the bed · Start button: edit mode\n(Keyboard: WASD, Space, C = action like RT, hold a mouse button = grab) · R: reload page",
  edit: "Draw the surfaces the figure may walk on and climb.\nRight click = erase · Cmd+Z = undo, Cmd+Shift+Z = redo · B = show the background picture (edit mode stays black) · Tab/Start = back to play · K = calibrate projector · Shift+R = reload page",
  keystone: "Drag the four corners until the image fits the wall.\nK = done",
};
function setMode(m) {
  if (draft) draft = null;
  mode = m; if (m !== "play") { goalT = 0; megaParty = false; }
  document.body.classList.toggle("edit", m === "edit");
  document.body.dataset.mode = m;
  panel.hidden = m !== "edit";
  kslayer.hidden = m !== "keystone";
  if (m !== "play") Sound.scream("screamStop", 1);   // physics is paused: cut a running scream
  $("modelabel").textContent = { play: "PLAY", edit: "EDIT", keystone: "CALIBRATE" }[m];
  $("help").textContent = HELP[m];
  if (m !== "edit") stopCam();
  layout();
}
function updateSndBtn() {
  const st = Sound.status(), b = $("btn-snd");
  const label = { on: "🔊", muted: "🔇", locked: "🔈 sound starts with your first click / key press" }[st];
  if (b.textContent !== label) b.textContent = label;
}
$("btn-snd").onclick = e => { e.currentTarget.blur(); Sound.toggleMute(); updateSndBtn(); };
setInterval(updateSndBtn, 500);
// Fullscreen belongs to the OUTER page (index.html) so it survives reloading the game with "R".
// (Opened directly as game.html there is no outer page: it falls back to this document.)
const FS = (() => { try { return window.parent !== window ? window.parent.document : document; } catch (e) { return document; } })();
function toggleFullscreen() {
  if (FS.fullscreenElement) FS.exitFullscreen();
  else FS.documentElement.requestFullscreen().catch(err => alert("Fullscreen: " + err.message));
}
$("btn-full").onclick = e => { e.currentTarget.blur(); Sound.unlock(); toggleFullscreen(); }; // blur so Space (jump) does not re-trigger it
function updateFsUi() {
  document.body.classList.toggle("fs", !!FS.fullscreenElement);
  $("btn-full").textContent = FS.fullscreenElement ? "⛶ Exit fullscreen" : "⛶ Fullscreen";
  layout();
}
FS.addEventListener("fullscreenchange", updateFsUi);
updateFsUi();   // after a reload inside fullscreen the game starts in fullscreen mode right away
// the edit panel and the legend can be dragged (by the panel title / the legend itself); position is remembered
function makeDraggable(el, handle, key) {
  const place = (x, y) => {
    x = Math.max(0, Math.min(innerWidth - 60, x)); y = Math.max(0, Math.min(innerHeight - 30, y));
    Object.assign(el.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
  };
  try { const s = JSON.parse(localStorage.getItem(key)); if (s) place(s.x, s.y); } catch (e) {}
  handle.style.cursor = "move";
  handle.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const mv = ev => place(ev.clientX - dx, ev.clientY - dy);
    const up = () => {
      removeEventListener("mousemove", mv); removeEventListener("mouseup", up);
      const q = el.getBoundingClientRect(); localStorage.setItem(key, JSON.stringify({ x: q.left, y: q.top }));
    };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  });
}
makeDraggable(panel, panel.querySelector("h3"), "beamer-panel-pos");
makeDraggable($("help"), $("help"), "beamer-help-pos");
document.querySelectorAll("[data-tool]").forEach(b => (b.onclick = () => setTool(b.dataset.tool)));
$("undoBtn").onclick = () => doUndo();
$("redoBtn").onclick = () => doRedo();
let drawVis = false;   // line / rectangle tools exist in two flavours: invisible (match real things in the photo) and visible (projected)
function setTool(t) {
  drawVis = t === "vline" || t === "vrect";
  tool = drawVis ? t.slice(1) : t; draft = null; canvas.style.cursor = "";
  document.querySelectorAll("[data-tool]").forEach(b => b.classList.toggle("on", b.dataset.tool === t));
}

addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT") return;
  const meta = e.metaKey || e.ctrlKey;
  // (e.key, not e.code: on a German keyboard the physical "Z" key is "Y")
  const kz = (e.key || "").toLowerCase();
  if (meta && (kz === "z" || e.code === "KeyZ") && !e.altKey) { e.preventDefault(); return e.shiftKey ? doRedo() : doUndo(); }
  if (meta && kz === "y") { e.preventDefault(); return doRedo(); }
  // R reloads the page with the latest code (in edit mode R is the rectangle tool: use Shift+R there)
  if (e.code === "KeyR" && !meta && (mode !== "edit" || e.shiftKey)) { location.reload(); return; }
  if (e.code === "Tab") { e.preventDefault(); setMode(mode === "edit" ? "play" : "edit"); }
  else if (e.code === "KeyK") setMode(mode === "keystone" ? "play" : "keystone");
  else if (e.code === "KeyF") toggleFullscreen();
  else if (e.code === "KeyB") showBg = !showBg;
  else if (e.code === "KeyN") { Sound.toggleMute(); updateSndBtn(); }
  else if (e.code === "KeyH") hud.classList.toggle("dim");
  else if (mode === "edit") {
    if (e.code === "KeyR") setTool("rect");
    else if (e.code === "KeyL") setTool("line");
    else if (e.code === "KeyQ") setTool("vline");
    else if (e.code === "KeyA") setTool("vrect");
    else if (e.code === "KeyS") setTool("spawn");
    else if (e.code === "KeyX") setTool("erase");
    else if (e.code === "KeyM") setTool("move");
    else if (e.code === "KeyV" && hover) {   // toggle "visible" of the line / rectangle under the mouse
      const i = hit(hover);
      if (i >= 0) { pushUndo(); level.shapes[i].vis = !level.shapes[i].vis; save(); Sound.play("tick"); }
    }
    else if (e.code === "KeyD") setTool("ladder");
    else if (e.code === "KeyO") setTool("ball");
    else if (e.code === "KeyG") setTool("balloon");
    else if (e.code === "KeyC") setTool("crate");
    else if (e.code === "KeyW") setTool("cloud");
    else if (e.code === "KeyJ") setTool("hotair");
    else if (e.code === "KeyU") setTool("parachute");
    else if (e.code === "Digit1") setTool("trumpet");
    else if (e.code === "Digit2") setTool("fountain");
    else if (e.code === "Digit3") setTool("boat");
    else if (e.code === "Digit4") setTool("rope");
    else if (e.code === "Digit5") setTool("umbrella");
    else if (e.code === "Digit6") setTool("trampoline");
    else if (e.code === "Digit7") setTool("torch");
    else if (e.code === "Digit8") setTool("switch");
    else if (e.code === "KeyE") setTool("goal");
    else if (e.code === "KeyT") setTool("block");
    else if (e.code === "KeyI") setTool("plane");
    else if (e.code === "KeyZ" && !e.metaKey && !e.ctrlKey) setTool("mask");
    else if (e.code === "KeyP") setTool("bridge");
    else if (e.code === "Enter") finishLine();
    else if (e.code === "Escape") draft = null;
  }
});

// ---------------------------------------------------------------- Editor mouse
const toWorld = e => {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * WORLD.w, y: (e.clientY - r.top) / r.height * WORLD.h };
};
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / l2));
  return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
}
function itemHit(p) {
  for (let i = level.items.length - 1; i >= 0; i--) {
    const it = level.items[i];
    if (it.t === "hotair" ? (() => { const g = hotGeo(it, it.x, it.y); return Math.hypot(p.x - g.C.x, p.y - g.C.y) < g.R || (Math.abs(p.x - it.x) < g.hw && p.y > it.y - g.wall && p.y < it.y + 6); })()
      : it.t === "rope" ? Math.abs(p.x - it.x) < 14 && p.y > it.y - 12 && p.y < it.y + 140
      : it.t === "boat" ? (() => { const g = boatGeo(it); return Math.abs(p.x - it.x) < g.hw + 6 && p.y > it.y - 3 * g.hh - 10 && p.y < it.y + 8; })()
      : it.t === "fountain" ? (() => { const g = fountGeo(it); return Math.abs(p.x - it.x) < g.W + 8 && p.y > it.y - g.tip - 4 && p.y < it.y + 6; })()
      : it.t === "trampoline" ? Math.abs(p.x - it.x) < it.w / 2 + 6 && p.y > it.y - 24 && p.y < it.y + 8
      : it.t === "torch" ? Math.abs(p.x - it.x) < 30 && p.y > it.y - 22 && p.y < it.y + 8
      : it.t === "switch" ? Math.abs(p.x - it.x) < 26 && Math.abs(p.y - it.y) < 34
      : it.t === "parachute" ? Math.hypot(p.x - it.x, p.y - it.y + 10) < 24
      : it.t === "umbrella" ? Math.abs(p.x - it.x) < 32 && p.y > it.y - 20 && p.y < it.y + 8
      : it.t === "trumpet" ? Math.abs(p.x - it.x) < 32 && p.y > it.y - 28 && p.y < it.y + 8
      : it.t === "goal" ? Math.abs(p.x - it.x) < 40 && p.y > it.y - 110 && p.y < it.y + 8
      : it.t === "cloud" ? Math.abs(p.x - it.x) < 1.7 * it.s && Math.abs(p.y - it.y) < 0.9 * it.s
      : it.t === "plane" ? Math.abs(p.x - it.x) < 60 * (it.s || 1) && p.y > it.y - 75 * (it.s || 1) && p.y < it.y + 6
      : it.t === "block" ? Math.abs(p.x - it.x) < it.r + 4 && Math.abs(p.y - it.y) < it.r + 4
      : it.t === "mask" ? p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h
      : it.t === "crate" ? p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h
      : it.t === "bridge" ? segDist(p, [it.x1, it.y1], [it.x2, it.y2]) < 16
      : it.t === "ladder" ? p.x >= it.x - 8 && p.x <= it.x + it.w + 8 && p.y >= it.y && p.y <= it.y + it.h
      : it.t === "ball" ? Math.hypot(p.x - it.x, p.y - it.y) < it.r + 6
      : (() => {   // balloon: its whole body (an ellipse, scales with r), the string and the tie point
        const r = it.r || 24, dx = (p.x - it.x) / (r * 1.15 + 10), dy = (p.y - (it.y - it.len)) / (r * 1.45 + 10);
        return dx * dx + dy * dy < 1 || segDist(p, [it.x, it.y], [it.x, it.y - it.len + r]) < 12 || Math.hypot(p.x - it.x, p.y - it.y) < 14;
      })()) return i;
  }
  return -1;
}
// scale handles of placed objects (Move tool): ball radius, ladder height/width, balloon string length/size
function itemHandles(it) {
  if (it.t === "hotair") { const g = hotGeo(it, it.x, it.y); return [{ n: "s", x: it.x + g.R, y: g.C.y }]; }
  if (it.t === "boat") { const g = boatGeo(it); return [{ n: "s", x: it.x + g.hw + 6 * g.s, y: it.y - g.hh }]; }
  if (it.t === "fountain") { const g = fountGeo(it); return [{ n: "s", x: it.x + g.W + 3 * g.s, y: it.y - g.rim }]; }
  if (it.t === "cloud") return [{ n: "s", x: it.x + 1.6 * it.s, y: it.y + 0.3 * it.s }];
  if (it.t === "parachute" || it.t === "trumpet" || it.t === "umbrella" || it.t === "goal" || it.t === "torch" || it.t === "switch") return [];
  if (it.t === "rope") return [{ n: "rlen", x: it.x, y: it.y + ropeLen(it) }];
  if (it.t === "trampoline") return [{ n: "w", x: it.x + it.w / 2, y: it.y - TRAMP_TOP }];
  if (it.t === "crate" || it.t === "mask") return [{ n: "br", x: it.x + it.w, y: it.y + it.h }];
  if (it.t === "bridge") return [{ n: "a", x: it.x1, y: it.y1 }, { n: "b", x: it.x2, y: it.y2 }];
  if (it.t === "plane") return [{ n: "s", x: it.x + 62 * (it.s || 1) * (it.dir || 1), y: it.y }];
  if (it.t === "ball" || it.t === "block") return [{ n: "r", x: it.x + it.r, y: it.y }];
  if (it.t === "ladder") return [{ n: "top", x: it.x + it.w / 2, y: it.y }, { n: "bot", x: it.x + it.w / 2, y: it.y + it.h }, { n: "w", x: it.x + it.w, y: it.y + it.h / 2 }];
  const r = it.r || 24;
  return [{ n: "len", x: it.x, y: it.y - it.len - r * 1.2 }, { n: "r", x: it.x + r * 0.92, y: it.y - it.len }];
}
function hit(p) {
  for (let i = level.shapes.length - 1; i >= 0; i--) {
    const s = level.shapes[i];
    if (s.t === "rect" ? p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h
        : s.pts.some((q, k) => k && segDist(p, s.pts[k - 1], q) < 14)) return i;
  }
  return -1;
}
const rectCorners = s => [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]];
// Move tool: what is under the mouse? A line point / rectangle corner (reshape) or a whole shape (move)
function pick(p) {
  { const bx = bed ? bed.x : level.spawn.x, by = bed ? bed.y : level.spawn.y + 30;   // the bed IS the start-point icon
    if (Math.abs(p.x - bx) < 55 && p.y > by - 50 && p.y < by + 12) return { kind: "spawn" }; }
  for (let i = level.items.length - 1; i >= 0; i--) {
    const h = itemHandles(level.items[i]).find(h => Math.hypot(h.x - p.x, h.y - p.y) < 11);
    if (h) return { i, kind: "scale", n: h.n };
  }
  const ii = itemHit(p);
  if (ii >= 0) return { i: ii, kind: "item" };
  for (let i = level.shapes.length - 1; i >= 0; i--) {
    const sh = level.shapes[i];
    const pts = sh.t === "rect" ? rectCorners(sh) : sh.pts;
    const k = pts.findIndex(q => Math.hypot(q[0] - p.x, q[1] - p.y) < 11);
    if (k >= 0) return { i, kind: "point", k };
  }
  const i = hit(p);
  if (i >= 0) return { i, kind: "all" };
  const lb = lvlBox();
  if (p.x >= lb.x && p.x <= lb.x + lb.w && p.y >= lb.y && p.y <= lb.y + lb.h) return { kind: "lvl" };   // the small level indicator
  const tb = titleBox();
  return p.x >= tb.x && p.x <= tb.x + tb.w && p.y >= tb.y && p.y <= tb.y + tb.h ? { kind: "title" } : null;   // the big level title (global)
}
function startDrag(p) {
  const pk = pick(p);
  if (!pk) return;
  if (pk.kind === "lvl") { drag = { ...pk, p0: p, o: { ...lvlXY } }; canvas.style.cursor = "grabbing"; return; }
  if (pk.kind === "title") { drag = { ...pk, p0: p, o: { ...titleXY } }; canvas.style.cursor = "grabbing"; return; }
  pushUndo();
  if (pk.kind === "spawn") { drag = { ...pk, p0: p, o: { ...level.spawn }, b0: { ...(bed || level.spawn) } }; canvas.style.cursor = "grabbing"; return; }
  if (pk.kind === "scale") { drag = pk; canvas.style.cursor = "grabbing"; return; }
  if (pk.kind === "item") { const it = level.items[pk.i]; drag = { ...pk, p0: p, o: { ...it } }; canvas.style.cursor = "grabbing"; return; }
  drag = pk.kind === "all"
    ? { ...pk, p0: p, orig: JSON.parse(JSON.stringify(level.shapes[pk.i])) }
    : pk;
  canvas.style.cursor = "grabbing";
}
function doDrag(p) {
  if (drag.kind === "spawn") {   // like the goal flag: moves with the mouse by the same offset; settles on the floor on release
    const dx = Math.round(p.x - drag.p0.x), dy = Math.round(p.y - drag.p0.y);
    level.spawn = { x: drag.o.x + dx, y: drag.o.y + dy, bed: true }; bed = { x: drag.b0.x + dx, y: drag.b0.y + dy };
    return;
  }
  if (drag.kind === "lvl") {
    const lb = lvlBox();
    lvlXY = { x: Math.round(Math.max(0, Math.min(WORLD.w - lb.w, drag.o.x + p.x - drag.p0.x))), y: Math.round(Math.max(0, Math.min(WORLD.h - lb.h, drag.o.y + p.y - drag.p0.y))) };
    saveLvlXY();
    return;
  }
  if (drag.kind === "title") {
    titleXY = { x: Math.round(Math.max(150, Math.min(WORLD.w - 150, drag.o.x + p.x - drag.p0.x))), y: Math.round(Math.max(0, Math.min(WORLD.h - 150, drag.o.y + p.y - drag.p0.y))) };
    saveTitleXY(); $("titlepos").value = ""; nextUI.preview = 5;
    return;
  }
  if (drag.kind === "scale") {
    const it = level.items[drag.i], n = drag.n;
    if (it.t === "hotair") it.s = Math.max(0.4, Math.min(2.5, Math.round((p.x - it.x) / 52 * 20) / 20));
    else if (it.t === "fountain") it.s = Math.max(0.4, Math.min(2.5, Math.round((p.x - it.x) / 51 * 20) / 20));
    else if (it.t === "boat") it.s = Math.max(0.5, Math.min(2.5, Math.round((p.x - it.x) / 68 * 20) / 20));
    else if (it.t === "plane") it.s = Math.max(0.5, Math.min(2, Math.round(Math.abs(p.x - it.x) / 62 * 20) / 20));
    else if (it.t === "cloud") it.s = Math.max(20, Math.min(160, Math.round((p.x - it.x) / 1.6)));
    else if (it.t === "mask") { it.w = Math.max(20, Math.round(p.x - it.x)); it.h = Math.max(20, Math.round(p.y - it.y)); }
    else if (it.t === "crate") { it.w = Math.max(60, Math.round(p.x - it.x)); it.h = Math.max(56, Math.round(p.y - it.y)); }
    else if (it.t === "bridge") { it[n === "a" ? "x1" : "x2"] = Math.round(p.x); it[n === "a" ? "y1" : "y2"] = Math.round(p.y); }
    else if (it.t === "trampoline") it.w = Math.max(50, Math.min(260, Math.round(Math.abs(p.x - it.x) * 2)));
    else if (it.t === "rope") it.rlen = Math.max(40, Math.round(p.y - it.y));   // drag the free end: shorter (or back down to the floor)
    else if (it.t === "block") it.r = Math.max(12, Math.min(60, Math.round(Math.max(Math.abs(p.x - it.x), Math.abs(p.y - it.y)))));
    else if (it.t === "ball") it.r = Math.max(10, Math.min(120, Math.round(Math.hypot(p.x - it.x, p.y - it.y))));
    else if (it.t === "ladder") {
      if (n === "bot") it.h = Math.max(60, Math.round(p.y - it.y));
      else if (n === "top") { const b = it.y + it.h; it.y = Math.round(Math.min(p.y, b - 60)); it.h = b - it.y; }
      else it.w = Math.max(30, Math.round(p.x - it.x));
    } else if (n === "len") it.len = Math.max(40, Math.min(600, Math.round(it.y - p.y - (it.r || 24) * 1.2)));
    else it.r = Math.max(12, Math.min(80, Math.round(Math.hypot(p.x - it.x, p.y - (it.y - it.len)) / 0.92)));
    return;
  }
  if (drag.kind === "item") {
    const it = level.items[drag.i], dx = Math.round(p.x - drag.p0.x), dy = Math.round(p.y - drag.p0.y);
    if (it.t === "bridge") { it.x1 = drag.o.x1 + dx; it.y1 = drag.o.y1 + dy; it.x2 = drag.o.x2 + dx; it.y2 = drag.o.y2 + dy; }
    else { it.x = drag.o.x + dx; it.y = drag.o.y + dy; }
    return;
  }
  const s = level.shapes[drag.i];
  if (drag.kind === "all") {
    const dx = p.x - drag.p0.x, dy = p.y - drag.p0.y, o = drag.orig;
    if (s.t === "rect") { s.x = Math.round(o.x + dx); s.y = Math.round(o.y + dy); }
    else s.pts = o.pts.map(([x, y]) => [Math.round(x + dx), Math.round(y + dy)]);
  } else if (s.t === "line") s.pts[drag.k] = [Math.round(p.x), Math.round(p.y)];
  else {   // rectangle corner: the opposite corner stays fixed
    const [ox, oy] = rectCorners(s)[(drag.k + 2) % 4];
    s.x = Math.round(Math.min(ox, p.x)); s.y = Math.round(Math.min(oy, p.y));
    s.w = Math.max(6, Math.round(Math.abs(p.x - ox))); s.h = Math.max(6, Math.round(Math.abs(p.y - oy)));
  }
}
function erase(p) {
  const ii = itemHit(p);
  if (ii >= 0) { pushUndo(); level.items.splice(ii, 1); rebuild(); save(); return; }
  const i = hit(p); if (i < 0) return;
  pushUndo(); level.shapes.splice(i, 1); rebuild(); save();
}
function finishLine() {
  if (draft && draft.t === "line" && draft.pts.length > 1) commit({ t: "line", pts: draft.pts });
  draft = null;
}
canvas.addEventListener("mousedown", e => {
  if (mode !== "edit") return;
  const p = toWorld(e);
  if (e.button === 2 || tool === "erase") return erase(p);
  if (e.button !== 0) return;
  if (["ladder", "ball", "balloon", "crate", "bridge", "cloud", "hotair", "fountain", "boat", "rope", "parachute", "trumpet", "umbrella", "goal", "mask", "block", "plane", "trampoline", "torch", "switch"].includes(tool)) draft = { t: tool, x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  else if (tool === "rect") draft = { t: "rect", x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  else if (tool === "line") {
    if (!draft) draft = { t: "line", pts: [], cur: p };
    draft.pts.push([Math.round(p.x), Math.round(p.y)]);
  } else if (tool === "move") startDrag(p);
  else if (tool === "spawn") {
    pushUndo(); level.spawn = { x: Math.round(p.x), y: Math.round(p.y), bed: true }; bed = { x: level.spawn.x, y: level.spawn.y };
    moveStart(); save();
  }
});
canvas.addEventListener("dblclick", () => { if (mode === "edit") { if (draft && draft.pts) draft.pts.pop(); finishLine(); } });
addEventListener("mousemove", e => {
  const p = toWorld(e);
  Input.mouse.x = p.x; Input.mouse.y = p.y;
  hud.classList.remove("idle"); document.body.style.cursor = "";
  clearTimeout(mm.t); mm.t = setTimeout(() => { if (mode === "play") document.body.style.cursor = "none"; }, 2500);
  if (mode !== "edit") return;
  hover = p;
  if (drag) doDrag(p);
  if (tool === "move") {   // hand cursor when something can be grabbed
    const pk = drag || pick(p);
    canvas.style.cursor = drag ? "grabbing" : !pk ? "" : pk.kind === "point" || pk.kind === "scale" ? "nwse-resize" : "grab";
    hoverPick = drag ? null : pk;
  } else { canvas.style.cursor = ""; hoverPick = null; }
  if (draft && draft.x0 !== undefined) { draft.x1 = p.x; draft.y1 = p.y; }
  if (draft && draft.t === "line") draft.cur = p;
});
const mm = {};
addEventListener("mouseup", () => {
  if (drag) { const wasSpawn = drag.kind === "spawn"; drag = null; canvas.style.cursor = "grab"; rebuild(); if (wasSpawn) moveStart(); save(); }
  if (mode === "edit" && draft && ["ladder", "ball", "balloon", "crate", "bridge", "cloud", "hotair", "fountain", "boat", "rope", "parachute", "trumpet", "umbrella", "goal", "mask", "block", "plane", "trampoline", "torch", "switch"].includes(draft.t)) {
    const d = draft, dx = d.x1 - d.x0, dy = d.y1 - d.y0; draft = null;
    if (d.t === "rope") {   // click: hangs down to the floor; drag: top and free end as you pull it (like a line)
      if (Math.abs(dy) < 20) commitItem({ t: "rope", x: Math.round(d.x0), y: Math.round(d.y0) });
      else commitItem({ t: "rope", x: Math.round(d.x0), y: Math.round(Math.min(d.y0, d.y1)), rlen: Math.max(40, Math.round(Math.abs(dy))) });
    }
    else if (d.t === "boat") commitItem({ t: "boat", x: Math.round(d.x0), y: Math.round(d.y0), s: Math.max(0.5, Math.min(2.5, Math.round(Math.hypot(dx, dy) / 62 * 20) / 20 || 1)) });
    else if (d.t === "fountain") commitItem({ t: "fountain", x: Math.round(d.x0), y: Math.round(d.y0), s: Math.max(0.4, Math.min(2.5, Math.round(Math.hypot(dx, dy) / 48 * 20) / 20 || 1)) });
    else if (d.t === "hotair") commitItem({ t: "hotair", x: Math.round(d.x0), y: Math.round(d.y0), s: Math.max(0.4, Math.min(2.5, Math.round(Math.hypot(dx, dy) / 52 * 20) / 20 || 1)) });
    else if (d.t === "cloud") commitItem({ t: "cloud", seed: d.seed || Math.floor(Math.random() * 1e6), x: Math.round(d.x0), y: Math.round(d.y0), s: Math.max(20, Math.min(160, Math.round(Math.hypot(dx, dy)) || 60)) });
    else if (d.t === "plane") commitItem({ t: "plane", dir: dx < 0 ? -1 : 1, x: Math.round(d.x0), y: Math.round(d.y0), s: Math.max(0.5, Math.min(2, Math.round(Math.hypot(dx, dy) / 62 * 20) / 20 || 1)) });
    else if (d.t === "block") commitItem({ t: "block", x: Math.round(d.x0), y: Math.round(d.y0), r: Math.max(12, Math.min(60, Math.round(Math.hypot(dx, dy) / 2) * 1 || 18)) });
    else if (d.t === "mask") {
      if (Math.abs(dx) > 10 && Math.abs(dy) > 10) commitItem({ t: "mask", x: Math.round(Math.min(d.x0, d.x1)), y: Math.round(Math.min(d.y0, d.y1)), w: Math.round(Math.abs(dx)), h: Math.round(Math.abs(dy)) });
    } else if (d.t === "crate") {
      const w = Math.max(60, Math.abs(dx) < 30 ? 100 : Math.round(Math.abs(dx))), h = Math.max(56, Math.abs(dy) < 30 ? 64 : Math.round(Math.abs(dy)));
      commitItem({ t: "crate", x: Math.round(Math.min(d.x0, d.x1)), y: Math.round(Math.min(d.y0, d.y1)), w, h });
    } else if (d.t === "bridge") {
      if (Math.hypot(dx, dy) > 80) commitItem({ t: "bridge", x1: Math.round(d.x0), y1: Math.round(d.y0), x2: Math.round(d.x1), y2: Math.round(d.y1) });
    } else if (d.t === "ladder") {
      const h = Math.max(90, Math.round(Math.abs(dy)));
      commitItem({ t: "ladder", x: Math.round(d.x0 - 23), y: Math.round(dy < 0 ? d.y0 - h : d.y0), w: 46, h });
    } else if (d.t === "ball") commitItem({ t: "ball", x: Math.round(d.x0), y: Math.round(d.y0), r: Math.max(14, Math.min(90, Math.round(Math.hypot(dx, dy)) || 28)) });
    else if (d.t === "parachute") commitItem({ t: "parachute", x: Math.round(d.x0), y: Math.round(d.y0) });
    else if (d.t === "trampoline") commitItem({ t: "trampoline", x: Math.round(d.x0), y: Math.round(d.y0), w: Math.max(50, Math.min(260, Math.round(Math.abs(dx) * 2) || 100)) });
    else if (d.t === "torch") commitItem({ t: "torch", x: Math.round(d.x0), y: Math.round(d.y0) });
    else if (d.t === "switch") commitItem({ t: "switch", x: Math.round(d.x0), y: Math.round(d.y0) });
    else if (d.t === "umbrella") commitItem({ t: "umbrella", x: Math.round(d.x0), y: Math.round(d.y0) });
    else if (d.t === "trumpet") commitItem({ t: "trumpet", x: Math.round(d.x0), y: Math.round(d.y0) });
    else if (d.t === "goal") { Sound.play("tick"); pushUndo(); level.items = level.items.filter(i => i.t !== "goal"); level.items.push({ t: "goal", x: Math.round(d.x0), y: Math.round(d.y0) }); rebuild(); save(); }   // only one goal per level
    else commitItem({ t: "balloon", x: Math.round(d.x0), y: Math.round(d.y0), len: Math.max(60, Math.min(500, Math.round(-dy) || 140)) });
  }
  if (mode === "edit" && draft && draft.t === "rect") {
    const x = Math.min(draft.x0, draft.x1), y = Math.min(draft.y0, draft.y1);
    const w = Math.abs(draft.x1 - draft.x0), h = Math.abs(draft.y1 - draft.y0);
    if (w > 6 && h > 6) commit({ t: "rect", x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
    draft = null;
  }
});

// ---------------------------------------------------------------- Intro: the figure sleeps in a bed
let bed = null;   // { x, y (floor) }
function updateBed() {   // the bed stands on the floor below the start point (stays there for good)
  const sp = level.spawn;
  if (sp.bed) { bed = { x: sp.x, y: sp.y }; return; }   // placed / moved by hand: the bed stays exactly there
  // legacy start point (figure position): the bed stands on the floor below it; nothing below the start point: the bed goes to the nearest spot (sideways) that has a floor below
  for (const dx of [0, ...Array.from({ length: 150 }, (_, i) => [(i + 1) * 4, -(i + 1) * 4]).flat()]) {
    const x = sp.x + dx;
    if (x < 0 || x > WORLD.w) continue;
    for (let y = sp.y; y < WORLD.h; y += 2) if (stick.floor({ x, y })) { bed = { x, y }; return; }
  }
  bed = null;
}
// start point changed: bed, start point and figure always move together (figure lies in the bed again)
function moveStart() {
  if (bed) level.spawn = { x: Math.round(bed.x), y: Math.round(bed.y), bed: true };   // start point = the bed, exactly where it was put
  updateBed();
  stick.respawn(level.spawn);
  if (bed) stick.lieDown(bed);
}
const padsConnected = () => [...((navigator.getGamepads && navigator.getGamepads()) || [])].filter(p => p && p.connected).length;
// every level start: two controllers = 2 players (player 2 stands next to the bed), otherwise back to 1 player
function setupPlayers() {
  const want = padsConnected() >= 2;
  winner = 0;
  if (!want) {
    if (stick2) { Composite.remove(engine.world, stick2.body); stick2 = null; }
    stick.other = null; twoP = false;
    return;
  }
  if (!stick2) {
    stick2 = new Stickman(engine); stick2.hair = true;
    wire(stick2);
  }
  stick2.k = level.scale || 1; stick2.solids = solids; twoP = true;
  stick.other = stick2; stick2.other = stick;   // the figures are solid for each one another (push, hop on top)
  const b = bed || level.spawn, S = stick2.k;
  stick2.respawn({ x: b.x + 70 * S, y: b.y - 50 * S }); stick2.facing = -1;
}
function startIntro() {
  setupPlayers();
  players().forEach(st => loseItems(st, false));   // a new level / reload starts with empty hands (the items lie at their places)
  if (!bed) return;   // every page load starts with the figure asleep in bed
  stick.lieDown(bed);
}
function drawBed(front) {
  if (!bed) return;
  const sleeper = players().find(st => st.sleep && st.sleep.phase === "sleep") || stick;
  const S = stick.k, x = bed.x, y = bed.y, sl = sleeper.sleep && sleeper.sleep.phase === "sleep";
  ctx.save(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 4; ctx.lineJoin = ctx.lineCap = "round";
  if (!front) {
    ctx.beginPath();
    ctx.moveTo(x - 62 * S, y); ctx.lineTo(x - 62 * S, y - 46 * S);                // headboard
    ctx.moveTo(x + 76 * S, y); ctx.lineTo(x + 76 * S, y - 28 * S);                // footboard
    ctx.moveTo(x - 62 * S, y - 16 * S); ctx.lineTo(x + 76 * S, y - 16 * S);       // mattress
    ctx.moveTo(x - 50 * S, y - 16 * S); ctx.lineTo(x - 50 * S, y);                // legs
    ctx.moveTo(x + 64 * S, y - 16 * S); ctx.lineTo(x + 64 * S, y);
    ctx.stroke();
    ctx.lineWidth = 3; ctx.beginPath();                                           // pillow
    ctx.moveTo(x - 58 * S, y - 16 * S); ctx.quadraticCurveTo(x - 58 * S, y - 28 * S, x - 40 * S, y - 27 * S);
    ctx.quadraticCurveTo(x - 22 * S, y - 28 * S, x - 20 * S, y - 16 * S); ctx.stroke();
  } else if (sl) {   // blanket over the legs, and the snoring "z z Z"
    ctx.beginPath(); ctx.moveTo(x + 2 * S, y - 16 * S); ctx.quadraticCurveTo(x + 4 * S, y - 36 * S, x + 24 * S, y - 33 * S);
    ctx.quadraticCurveTo(x + 48 * S, y - 38 * S, x + 70 * S, y - 31 * S); ctx.lineTo(x + 74 * S, y - 16 * S); ctx.closePath();
    ctx.fillStyle = "#000"; ctx.fill(); ctx.stroke();
    const hd = sleeper.w(sleeper.loc.head);
    ctx.fillStyle = "#fff"; ctx.textAlign = "center";
    for (let n = 0; n < 3; n++) {
      const ph = (sleeper.sleep.t * 0.007 + n / 3) % 1;
      ctx.globalAlpha = Math.sin(ph * Math.PI);
      ctx.font = `bold ${Math.round((14 + n * 6) * S)}px sans-serif`;
      ctx.fillText(n ? "Z" : "z", hd.x - 6 * S + ph * 34 * S, hd.y - 24 * S - ph * 56 * S);
    }
  }
  ctx.restore();
}
// ---------------------------------------------------------------- Rendering
function drawLadder(it) {
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 5; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(it.x, it.y); ctx.lineTo(it.x, it.y + it.h); ctx.moveTo(it.x + it.w, it.y); ctx.lineTo(it.x + it.w, it.y + it.h); ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath(); for (let y = it.y + 10; y < it.y + it.h; y += 26) { ctx.moveTo(it.x, y); ctx.lineTo(it.x + it.w, y); } ctx.stroke();
}
function drawBall(x, y, r, a) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.strokeStyle = "#fff"; ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.stroke();
  ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.moveTo(0, -r); ctx.arc(0, 0, r * 0.55, -1.57, 1.57); ctx.stroke();
  ctx.restore();
}
function drawBalloon(ax, ay, b, tied, r = 24) {
  const s = r / 24;   // (ax, ay): where the string is tied, b: balloon centre
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
  const kx = b.x, ky = b.y + 28 * s;
  if (tied) { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo((ax + kx) / 2 + (kx - ax) * 0.15, (ay + ky) / 2, kx, ky); ctx.stroke(); }
  else { ctx.beginPath(); ctx.moveTo(kx, ky); ctx.quadraticCurveTo(kx + 8, ky + 22, kx - 4, ky + 44); ctx.stroke(); }
  ctx.fillStyle = "rgba(255,255,255,.2)"; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(b.x, b.y, 22 * s, 27 * s, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(kx - 5, ky + 5); ctx.lineTo(kx, ky - 1); ctx.lineTo(kx + 5, ky + 5); ctx.closePath(); ctx.fillStyle = "#fff"; ctx.fill();
  ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(b.x - 7 * s, b.y - 9 * s, 11 * s, 3.6, 4.5); ctx.stroke();
}
function drawVisibleShapes() {   // lines / rectangles marked "visible" are projected as real objects
  ctx.strokeStyle = "#fff"; ctx.lineCap = ctx.lineJoin = "round";
  for (const s of level.shapes) {
    if (!s.vis) continue;
    if (s.t === "rect") { ctx.fillStyle = "rgba(255,255,255,.12)"; ctx.lineWidth = 4; ctx.fillRect(s.x, s.y, s.w, s.h); ctx.strokeRect(s.x, s.y, s.w, s.h); }
    else if (s.pts.length) { ctx.lineWidth = 6; ctx.beginPath(); s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
  }
}
const cloudCache = {};
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const cloudSeed = it => it.seed !== undefined ? it.seed : Math.abs(Math.round(it.x * 31 + it.y * 17 + it.s * 7));
function cloudBlobs(seed) {   // every cloud gets its own arrangement of puffs
  const r = rng(seed), n = 4 + Math.floor(r() * 3), blobs = [];
  for (let i = 0; i < n; i++) {
    const mid = Math.sin(Math.PI * (i + 0.5) / n), br = 0.4 + 0.38 * mid + r() * 0.16;
    blobs.push([-1.15 + 2.3 * (i + 0.5) / n + (r() - 0.5) * 0.25, 0.5 - br * (0.7 + r() * 0.25), br]);
  }
  return blobs;
}
function drawPlane(x, y, s, dir, tilt, prop) {   // little biplane, (x, y) = wheel line below the middle; white outline only
  ctx.save(); ctx.translate(x, y); ctx.scale(dir * s, s); ctx.rotate(tilt || 0);
  ctx.strokeStyle = "#fff"; ctx.fillStyle = "rgba(255,255,255,.14)"; ctx.lineWidth = 3.5 / Math.sqrt(s); ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(-56, -40); ctx.lineTo(-38, -36); ctx.lineTo(-30, -26); ctx.lineTo(22, -22); ctx.quadraticCurveTo(46, -22, 46, -36); ctx.lineTo(46, -48); ctx.quadraticCurveTo(46, -62, 20, -60); ctx.lineTo(-20, -52); ctx.lineTo(-44, -50); ctx.closePath(); ctx.fill(); ctx.stroke();   // fuselage
  ctx.beginPath(); ctx.moveTo(-56, -40); ctx.lineTo(-62, -64); ctx.lineTo(-48, -52); ctx.stroke();   // tail fin
  ctx.beginPath(); ctx.moveTo(-58, -38); ctx.lineTo(-40, -42); ctx.stroke();   // tail plane
  ctx.fillStyle = "rgba(255,255,255,.14)";
  ctx.beginPath(); ctx.rect(-30, -78, 66, 6); ctx.fill(); ctx.stroke();   // upper wing
  ctx.beginPath(); ctx.rect(-26, -36, 58, 5); ctx.fill(); ctx.stroke();   // lower wing
  ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-18, -72); ctx.lineTo(-20, -36); ctx.moveTo(26, -72); ctx.lineTo(24, -36); ctx.moveTo(-18, -72); ctx.lineTo(24, -36); ctx.stroke();   // struts
  ctx.lineWidth = 3.5 / Math.sqrt(s);
  ctx.beginPath(); ctx.ellipse(-4, -58, 14, 4, 0, Math.PI, 0); ctx.stroke();   // cockpit rim
  ctx.beginPath(); ctx.moveTo(12, -22); ctx.lineTo(8, -8); ctx.moveTo(30, -24); ctx.lineTo(34, -8); ctx.stroke();   // landing gear
  ctx.beginPath(); ctx.arc(8, -5, 6, 0, 7); ctx.arc(34, -5, 6, 0, 7); ctx.stroke();   // wheels
  ctx.beginPath(); ctx.moveTo(46, -42); ctx.lineTo(52, -42); ctx.stroke();   // spinner
  const a = Math.sin(prop * 0.9) ;   // propeller (blurs when fast)
  ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(52, -42 - 20 * a); ctx.lineTo(52, -42 + 20 * a); ctx.stroke();
  ctx.restore();
}
// A carried block is not a free ghost: it must not be pushed through lines, walls (crate!) or other blocks.
// If it would overlap one, the figure is put back to where it last was free (walking into the wall just stops).
function ballGuard(st) {   // a ball only counts as its outer shell: if the body ended up inside one (e.g. squeezed between figure and floor), the figure is put back on its surface
  if (st.seat || st.sleep || st.mantle) return;
  const b = st.body, S = st.k, a = b.angle, ux = Math.sin(a), uy = -Math.cos(a);
  const ax = b.position.x + ux * 30 * S, ay = b.position.y + uy * 30 * S, bx = b.position.x - ux * 12 * S, by = b.position.y - uy * 12 * S;   // head centre .. lower torso
  for (const d of dyn) {
    const ball = d.body;
    if (ball.label !== "ball" || ball === st.carry) continue;
    const R = ball.circleRadius + 9 * S, c = ball.position, vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((c.x - ax) * vx + (c.y - ay) * vy) / (vx * vx + vy * vy)));
    const px = ax + vx * t, py = ay + vy * t;
    let nx = px - c.x, ny = py - c.y, dist = Math.hypot(nx, ny);
    if (dist >= R - 1) continue;
    if (dist < 0.01) { nx = 0; ny = -1; dist = 1; }
    nx /= dist; ny /= dist;
    const push = R - dist;
    Body.translate(b, { x: nx * push, y: ny * push });
    const v = b.velocity, vn = v.x * nx + v.y * ny;
    if (vn < 0) Body.setVelocity(b, { x: v.x - nx * vn, y: v.y - ny * vn });
    Body.setVelocity(ball, { x: ball.velocity.x - nx * Math.max(0, -vn) * 0.3, y: ball.velocity.y - ny * Math.max(0, -vn) * 0.3 });
  }
}
function carryGuard(stick = stick1) {
  const c = stick.carry;
  if (!c || c.label !== "block") { stick.carryOk = null; return; }
  const q = stick.body.position, r = (c.bounds.max.x - c.bounds.min.x) / 2;
  const blocked = (dx, dy) => {   // block rect, a bit smaller, shifted by (dx, dy); the lower part is left out (feet level)
    const reg = { min: { x: c.position.x + dx - r + 3, y: c.position.y + dy - r + 3 }, max: { x: c.position.x + dx + r - 3, y: c.position.y + dy + r - 9 } };
    return Query.region(solids, reg).some(b => b !== c && b.label !== "ladder" && b.collisionFilter.category !== 0x0010 && !b.isSensor)   // (not the balloon basket: that one carries us);
  };
  const ok = () => { stick.carryOk = { x: q.x, y: q.y, cx: c.position.x, cy: c.position.y }; };
  if (!stick.carryOk) { ok(); return; }
  if (!blocked(0, 0)) { ok(); return; }
  const tries = [[stick.carryOk.x - q.x, 0], [0, stick.carryOk.y - q.y], [stick.carryOk.x - q.x, stick.carryOk.y - q.y]];
  for (const [dx, dy] of tries) {
    if (!blocked(dx, dy)) {
      Body.translate(stick.body, { x: dx, y: dy });
      const v = stick.body.velocity; Body.setVelocity(stick.body, { x: dx ? 0 : v.x, y: dy ? 0 : v.y });
      Body.setPosition(c, { x: c.position.x + dx, y: c.position.y + dy });
      for (const q of [...stick.feet, ...stick.hands]) if (!q.pin) { q.x += dx; q.y += dy; q.px += dx; q.py += dy; }   // limbs were already placed for the old spot
      return;
    }
  }
  // nothing worked (e.g. the block swung to the other side when the figure turned round): back to the last free state, absolutely
  const o = stick.carryOk, ddx = o.x - q.x, ddy = o.y - q.y;
  Body.translate(stick.body, { x: ddx, y: ddy }); Body.setVelocity(stick.body, { x: 0, y: 0 });
  Body.setPosition(c, { x: o.cx, y: o.cy });
  for (const h of [...stick.feet, ...stick.hands]) if (!h.pin) { h.x += ddx; h.y += ddy; h.px += ddx; h.py += ddy; }
}
function relaunchBlock(d) {
  const b = d.body, r = d.it.r, tops = solids.filter(q => q.isStatic && q.label !== "ladder");
  const topAt = x => {   // y of the first surface seen from below at x (its top face), or null
    let y = WORLD.h - 4;
    for (; y > 0; y -= 4) if (Query.point(tops, { x, y }).length) break;
    if (y <= 0) return null;
    for (; y > 0 && Query.point(tops, { x, y }).length; y -= 2);   // up through the surface to its top
    return y;
  };
  // never come back inside a mask zone (the TV): look for the nearest x with a surface whose landing spot is not masked
  const masks = level.items.filter(it => it.t === "mask");
  const masked = (x, y) => masks.some(m => x > m.x - r && x < m.x + m.w + r && y > m.y - r && y < m.y + m.h + r + 70);
  const x0 = Math.max(60, Math.min(WORLD.w - 60, b.position.x));
  let x = x0, ys = null;
  for (let o = 0; o < WORLD.w && ys === null; o += 20) for (const sx of o ? [o, -o] : [0]) {
    const cx = x0 + sx, y = cx < 40 || cx > WORLD.w - 40 ? null : topAt(cx);
    if (y !== null && !masked(cx, y - r)) { x = cx; ys = y; break; }
  }
  if (ys === null) { x = d.it.x; ys = d.it.y + r; }   // nothing to land on: back to where it was placed
  const startY = WORLD.h + 40, apex = ys - r - 70, g = engine.gravity.y * engine.gravity.scale * 16.667 * 16.667;
  Body.setPosition(b, { x, y: startY });
  Body.setVelocity(b, { x: 0, y: -Math.sqrt(2 * g * Math.max(60, startY - apex)) });
  b.collisionFilter.mask = 0; b.frictionAir = 0;   // flies through everything on the way up
  d.flyUp = { ys };
  Sound.play("boing", 1);
}
function drawBlock(x, y, r, a) {   // building block: a plain filled white square
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.fillStyle = "#fff"; ctx.shadowColor = "rgba(255,255,255,.5)"; ctx.shadowBlur = 8;
  ctx.fillRect(-r, -r, 2 * r, 2 * r);
  ctx.restore();
}
function drawMaskZone(x, y, w, h) {   // editor view of a mask zone
  ctx.save(); ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "#fff"; ctx.setLineDash([8, 6]); ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
  ctx.font = "14px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText("mask", x + 6, y + 18); ctx.restore();
}
// ---- biplane: parked where it was placed (it never floats: it drops onto the next surface), RT next to it = climb in,
// left stick: x = throttle / direction, y = climb / dive, A = jump out, RT on the ground = climb out. It ignores lines in flight (like the
// hot air balloon, drawn in front of everything) - only an empty plane lands on / rests on surfaces; with a pilot just the picture's bottom edge stops it.
function planeSupport(p) {   // a static top surface under the wheels?
  const s = p.s, hit = Query.region(solids, { min: { x: p.x - 4 * s, y: p.y - 2 }, max: { x: p.x + 36 * s, y: p.y + 4 } });
  return hit.some(b => b.isStatic && b.label !== "ladder" && Query.point([b], { x: p.x + 16 * s, y: p.y - 12 * s }).length === 0);
}
function buildPlane(it) {
  const s = it.s || 1, p = { it, s, x: it.x, y: it.y, vx: 0, vy: 0, dir: it.dir || 1, onGround: true, tilt: 0, prop: 0, t: 0 };
  p.seatPos = S => ({ x: p.x - p.dir * 6 * s, y: p.y - 50 * s, dir: p.dir });
  if (!planeSupport(p)) { p.onGround = false; p.vy = 1; }   // placed in mid-air: it just falls onto the next surface
  planes.push(p);
}
function stepPlanes() {
  if (!planes.some(p => players().some(st => st.seat && st.seat.pl === p))) Sound.engine(-1);
  for (const p of planes) {
    const pst = players().find(st => st.seat && st.seat.pl === p), pilot = !!pst, c = pilot && pst.seat.inp ? pst.seat.inp.move : { x: 0, y: 0 };
    p.t++;
    if (!pilot && p.hadPilot && !p.onGround) p.crash = true;   // the pilot got out in flight: it falls and then comes back at its original place
    p.hadPilot = pilot; if (pilot) p.crash = false;
    if (pilot) p.prop += 0.7 + Math.abs(p.vx) * 0.12; else p.prop += Math.max(0, 0.5 - p.t * 0) * (p.onGround ? 0 : 0.5);
    if (pilot) Sound.engine(Math.min(1, Math.hypot(p.vx, p.vy) / 6.5));   // engine drone follows the speed
    if (p.onGround) {
      p.vy = 0;
      p.vx += pilot ? (c.x * 6 - p.vx) * 0.02 : -p.vx * 0.1;   // roll
      if (pilot && Math.abs(p.vx) > 3.6 && c.y < -0.4) { p.onGround = false; p.vy = -1.2; }   // take off
      p.x += p.vx;
      if (p.onGround && !pilot && !planeSupport(p)) p.onGround = false;   // (with a pilot it may taxi across anything)
    } else {
      const lift = Math.min(1, Math.abs(p.vx) / 4.2);
      p.vx += pilot ? (c.x * 6.4 - p.vx) * 0.015 : -p.vx * 0.005;
      p.vy += ((pilot ? c.y * 3.2 * lift : 0) - p.vy) * 0.05 + 0.1 * (1 - lift);   // stalls and sinks when too slow
      if (!pilot) p.vy = Math.min(p.vy + 0.05, 6);
      p.x += p.vx; p.y += p.vy;
      if (!pilot && p.vy >= 0 && planeSupport(p)) { p.onGround = true; p.vy = 0; p.vx *= 0.6; }
      if (!pilot && p.y > WORLD.h - 6) { p.y = WORLD.h - 6; p.onGround = true; p.vy = 0; }   // an empty plane comes to rest on the picture's bottom edge
    }
    // no level end left / right: the plane may leave the picture (and is then invisible), but only a little way - so
    // turning round brings it straight back, however long it has been gone
    const off = 120 + 90 * p.s;
    const offY = 120 + 180 * p.s;   // (the plane is tall, and its wings stick out above)
    if (pilot && !p.onGround) { if (p.y < -offY) { p.y = -offY; p.vy = Math.max(0, p.vy); } else if (p.y > WORLD.h + 120 + 80 * p.s) { p.y = WORLD.h + 120 + 80 * p.s; p.vy = Math.min(0, p.vy); } }
    if (p.x < -off) { p.x = -off; p.vx = Math.max(0, p.vx); } else if (p.x > WORLD.w + off) { p.x = WORLD.w + off; p.vx = Math.min(0, p.vx); }
    if (Math.abs(p.vx) > 0.5) p.dir = Math.sign(p.vx);
    p.tilt += ((p.onGround ? 0 : Math.max(-0.5, Math.min(0.5, p.vy * 0.12))) - p.tilt) * 0.1;
    if (p.crash && !pilot && p.onGround) {   // landed: back to where it was placed, with a ping and a sparkle
      p.crash = false; p.x = p.it.x; p.y = p.it.y; p.vx = p.vy = 0; p.dir = p.it.dir || 1; p.tilt = 0; p.onGround = true;
      if (!planeSupport(p)) { p.onGround = false; p.vy = 1; }
      sparkles.push({ x: p.x + 14 * p.s, y: p.y - 30 * p.s, t: 0 }); Sound.play("pling");
    }
  }
}
// sparkles where an item comes back
const sparkles = [];
function loseItems(st, fx = true) {   // dying / new level: the carried parachute / trumpet is gone and lies at its original spot again (ping + sparkle)
  const had = st.horn || st.chuteWorn || st.brolly || st.torch;
  st.loseHeld();
  for (const list of [chutes, horns, brollies, torches]) for (const c of list) if (c.takenBy === st) {
    c.taken = false; c.takenBy = null; c.x = c.it.x; c.y = c.it.y;
    if (fx) sparkles.push({ x: c.x, y: c.y - 12, t: 0 });
  }
  if (fx && had) Sound.play("pling");
}
function drawSparkles() {
  ctx.save(); ctx.strokeStyle = "#fff"; ctx.fillStyle = "#fff"; ctx.lineCap = "round"; ctx.shadowColor = "#fff"; ctx.shadowBlur = 10;
  for (let i = sparkles.length - 1; i >= 0; i--) {
    const sp = sparkles[i], u = sp.t++ / 70;
    if (u >= 1) { sparkles.splice(i, 1); continue; }
    ctx.globalAlpha = 1 - u;
    for (let k = 0; k < 7; k++) {   // twinkling stars flying outwards
      const a = k * 0.9 + i, d = 8 + u * 46, x = sp.x + Math.cos(a) * d, y = sp.y + Math.sin(a) * d * 0.8 - u * 14, r = (1 - u) * 5 * (0.6 + 0.4 * Math.sin(sp.t * 0.5 + k));
      ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke();
    }
    const R = 16 * (1 - u * 0.5); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sp.x - R, sp.y); ctx.lineTo(sp.x + R, sp.y); ctx.moveTo(sp.x, sp.y - R); ctx.lineTo(sp.x, sp.y + R); ctx.stroke();
  }
  ctx.restore();
}
function drawTrumpetItem(x, y) {   // trumpet lying on the ground (x,y = ground point); same size as the one in the hand
  const k = stick.k || 1;
  ctx.save(); ctx.translate(x - 20 * k, y - 9 * k); ctx.scale(k, k); ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000"; ctx.lineWidth = 3; ctx.lineJoin = ctx.lineCap = "round"; ctx.shadowColor = "rgba(255,255,255,.5)"; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(28, 0); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(15, -6, 8, 5, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(28, -2); ctx.lineTo(42, -10); ctx.lineTo(42, 10); ctx.lineTo(28, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}
function drawTrampoline(x, y, w, t) {   // x,y = ground point; t = frames since the last bounce (the mat sags and wobbles)
  const top = y - TRAMP_TOP, sag = t < 40 ? 9 * Math.exp(-t / 9) * Math.cos(t * 0.55) : 0, hw = w / 2;
  ctx.save(); ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000"; ctx.lineWidth = 3; ctx.lineJoin = ctx.lineCap = "round"; ctx.shadowColor = "rgba(255,255,255,.5)"; ctx.shadowBlur = 8;
  ctx.beginPath(); for (const sx of [-1, 1]) { ctx.moveTo(x + sx * (hw - 6), top + 2); ctx.lineTo(x + sx * (hw - 2), y); } ctx.stroke();   // legs
  ctx.beginPath(); ctx.moveTo(x - hw, top); ctx.quadraticCurveTo(x, top + 2 * sag, x + hw, top); ctx.lineTo(x + hw, top + 5); ctx.quadraticCurveTo(x, top + 5 + 2 * sag, x - hw, top + 5); ctx.closePath(); ctx.fill(); ctx.stroke();   // mat
  ctx.lineWidth = 2; ctx.beginPath(); for (let i = 1; i < 6; i++) { const f = i / 6, px = x - hw + w * f, py = top + 2 * sag * 2 * f * (1 - f); ctx.moveTo(px, py + 1); ctx.lineTo(px, py + 5); } ctx.stroke();   // springs / stitches
  ctx.restore();
}
function drawTorchItem(x, y) {   // flashlight lying on the ground (x,y = ground point)
  const k = stick.k || 1;
  ctx.save(); ctx.translate(x, y - 5 * k); ctx.scale(k * 1.3, k * 1.3); ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000"; ctx.lineWidth = 2.4; ctx.lineJoin = ctx.lineCap = "round"; ctx.shadowColor = "rgba(255,255,255,.5)"; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.roundRect(-14, -3.5, 20, 7, 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(6, -3.5); ctx.lineTo(13, -6.5); ctx.lineTo(13, 6.5); ctx.lineTo(6, 3.5); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}
function drawSwitch(x, y, on) {   // wall light switch (x,y = centre of the plate); the lever is up when the light is on
  ctx.save(); ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000"; ctx.lineWidth = 3; ctx.lineJoin = ctx.lineCap = "round"; ctx.shadowColor = on ? "#fff" : "rgba(255,255,255,.4)"; ctx.shadowBlur = on ? 12 : 6;
  ctx.beginPath(); ctx.roundRect(x - 15, y - 24, 30, 48, 6); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(x - 7, y - 14, 14, 28, 4); ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.roundRect(x - 6, on ? y - 13 : y, 12, 13, 3); ctx.fill();
  ctx.restore();
}
// ---- light: with a switch in the level and the light off the picture goes dark; flashlights (beam stops at walls) and a small glow around
// every figure / switch reveal it. White only: beams add a faint white haze on top.
const darkC = document.createElement("canvas"); darkC.width = WORLD.w; darkC.height = WORLD.h;
function stepBeams() {
  for (const st of players()) {
    if (!st.torch) { st.beam = null; continue; }
    const i = st.curInp || {}, h = st.frontHand();
    const want = i.hasAim && i.aim && Math.hypot(i.aim.x, i.aim.y) > 0.3 ? Math.atan2(i.aim.y, i.aim.x) : (st.facing > 0 ? 0 : Math.PI);
    if (st.torchAng === undefined) st.torchAng = want;
    let da = want - st.torchAng; da = Math.atan2(Math.sin(da), Math.cos(da)); st.torchAng += da * 0.3;
    if (!st.torchOn) { st.beam = null; continue; }
    const a = st.torchAng, S = st.k, o = { x: h.x + Math.cos(a) * 22 * S, y: h.y + Math.sin(a) * 22 * S }, R = 560, half = 0.36, pts = [o];
    for (let r = 0; r <= 20; r++) {
      const ra = a - half + 2 * half * r / 20, dx = Math.cos(ra), dy = Math.sin(ra);
      let d = 0;
      while (d < R) { d += 12; if (Query.point(solids, { x: o.x + dx * d, y: o.y + dy * d }).some(b => b.label !== "ladder" && !b.isSensor && b.collisionFilter.category !== 0x0010)) break; }
      pts.push({ x: o.x + dx * Math.min(d, R), y: o.y + dy * Math.min(d, R) });
    }
    st.beam = { o, pts, R };
  }
}
function drawLighting() {
  const dark = !lightsOn && level.items.some(it => it.t === "switch"), beams = players().filter(st => st.beam).map(st => st.beam);
  if (dark) {
    const d = darkC.getContext("2d");
    d.globalCompositeOperation = "source-over"; d.clearRect(0, 0, WORLD.w, WORLD.h); d.fillStyle = "rgba(0,0,0,.97)"; d.fillRect(0, 0, WORLD.w, WORLD.h);
    d.globalCompositeOperation = "destination-out";
    const glow = (x, y, r, a) => { const g = d.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, "rgba(0,0,0,0)"); d.fillStyle = g; d.beginPath(); d.arc(x, y, r, 0, 7); d.fill(); };
    for (const st of players()) glow(st.body.position.x, st.body.position.y, 85 * st.k + 20, 0.6);
    for (const it of level.items) if (it.t === "switch") glow(it.x, it.y, 55, 0.8);
    for (const c of torches) if (!c.taken) glow(c.x, c.y, 40, 0.5);
    for (const bm of beams) {
      d.save(); d.beginPath(); bm.pts.forEach((q, i) => (i ? d.lineTo(q.x, q.y) : d.moveTo(q.x, q.y))); d.closePath(); d.clip();
      const g = d.createRadialGradient(bm.o.x, bm.o.y, 0, bm.o.x, bm.o.y, bm.R); g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.65, "rgba(0,0,0,.85)"); g.addColorStop(1, "rgba(0,0,0,0)");
      d.fillStyle = g; d.fillRect(0, 0, WORLD.w, WORLD.h); d.restore();
    }
    d.globalCompositeOperation = "source-over";
    ctx.drawImage(darkC, 0, 0, WORLD.w, WORLD.h);
  }
  for (const bm of beams) {   // the visible beam: a faint white haze
    ctx.save(); ctx.beginPath(); bm.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath();
    const g = ctx.createRadialGradient(bm.o.x, bm.o.y, 0, bm.o.x, bm.o.y, bm.R); g.addColorStop(0, "rgba(255,255,255,.34)"); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.fill(); ctx.restore();
  }
}
function drawBrollyItem(x, y) {   // closed umbrella lying on the ground (x,y = ground point)
  const k = stick.k || 1;
  ctx.save(); ctx.translate(x, y - 5 * k); ctx.scale(k, k); ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000"; ctx.lineWidth = 3; ctx.lineJoin = ctx.lineCap = "round"; ctx.shadowColor = "rgba(255,255,255,.5)"; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(8, 0); ctx.stroke();
  ctx.beginPath(); ctx.arc(-26, -4, 4, Math.PI / 2, Math.PI * 1.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-4, -5); ctx.lineTo(24, 0); ctx.lineTo(-4, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}
function drawChutePack(x, y) {   // folded parachute lying on the ground (x,y = ground point)
  ctx.save(); ctx.fillStyle = "#000"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.shadowColor = "rgba(255,255,255,.5)"; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.roundRect(x - 13, y - 20, 26, 20, 5); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 13, y - 10); ctx.lineTo(x + 13, y - 10); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y - 10, 3, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); ctx.restore();
}
function drawCloud(x, y, s, seed = 0) {
  const key = seed + ":" + Math.round(s), W = Math.ceil(4.6 * s), H = Math.ceil(2.8 * s);
  let c = cloudCache[key];
  if (!c) {   // outline of the union of the puffs, rendered once per cloud and size
    if (Object.keys(cloudCache).length > 120) for (const k in cloudCache) delete cloudCache[k];
    const blobs = cloudBlobs(seed);
    c = cloudCache[key] = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"), put = grow => { g.beginPath(); for (const [bx, by, br] of blobs) { g.moveTo(W / 2 + bx * s + br * s + grow, H / 2 + by * s); g.arc(W / 2 + bx * s, H / 2 + by * s, br * s + grow, 0, 7); } g.fill(); };
    g.fillStyle = "#fff"; put(2); g.globalCompositeOperation = "destination-out"; put(-2);
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 0.1; g.fillStyle = "#fff"; put(-2);
  }
  ctx.drawImage(c, x - W / 2, y - H / 2);
}
function drawHotAir(it, x, y) {
  const g = hotGeo(it, x, y), s = g.s, C = g.C, R = g.R;
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 3.5; ctx.lineJoin = ctx.lineCap = "round";
  const a = 0.6, skirtY = C.y + R * Math.sin(a) + 12 * s;
  ctx.beginPath(); ctx.arc(C.x, C.y, R, a, Math.PI - a, true);   // balloon (over the top)
  ctx.lineTo(x - 15 * s, skirtY); ctx.lineTo(x + 15 * s, skirtY); ctx.closePath();
  ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fill(); ctx.stroke();
  ctx.lineWidth = 2; ctx.beginPath();   // panels
  ctx.ellipse(C.x, C.y, R * 0.42, R, 0, 0, Math.PI * 2); ctx.moveTo(C.x - R * 0.9, C.y + R * 0.15); ctx.lineTo(C.x + R * 0.9, C.y + R * 0.15);
  ctx.stroke();
  ctx.beginPath();   // ropes
  ctx.moveTo(x - 15 * s, skirtY); ctx.lineTo(x - g.hw + 2, g.top); ctx.moveTo(x + 15 * s, skirtY); ctx.lineTo(x + g.hw - 2, g.top);
  ctx.stroke();
  ctx.lineWidth = 4; ctx.beginPath();   // basket
  ctx.moveTo(x - g.hw, g.top); ctx.lineTo(x - g.hw + 3, y + 4); ctx.lineTo(x + g.hw - 3, y + 4); ctx.lineTo(x + g.hw, g.top);
  ctx.stroke();
  ctx.lineWidth = 1.5; ctx.beginPath();   // wickerwork
  for (let k = 1; k < 4; k++) { const yy = g.top + (y - g.top) * k / 4; ctx.moveTo(x - g.hw + 2, yy); ctx.lineTo(x + g.hw - 2, yy); }
  ctx.stroke();
}
function drawCrate(it) {   // open box: left wall, floor, right wall
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(it.x, it.y); ctx.lineTo(it.x, it.y + it.h); ctx.lineTo(it.x + it.w, it.y + it.h); ctx.lineTo(it.x + it.w, it.y); ctx.stroke();
  ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(it.x + 8, it.y + 8); ctx.lineTo(it.x + 8, it.y + it.h - 8); ctx.lineTo(it.x + it.w - 8, it.y + it.h - 8); ctx.lineTo(it.x + it.w - 8, it.y + 8); ctx.stroke();
}
function drawBridge(it, planks) {
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.lineCap = "round";
  if (!planks) { const n = Math.max(3, Math.round(Math.hypot(it.x2 - it.x1, it.y2 - it.y1) / 24)); planks = []; for (let i = 0; i < n; i++) planks.push({ a: { x: it.x1 + (it.x2 - it.x1) * i / n, y: it.y1 + (it.y2 - it.y1) * i / n }, b: { x: it.x1 + (it.x2 - it.x1) * (i + 1) / n, y: it.y1 + (it.y2 - it.y1) * (i + 1) / n } }); }
  else planks = planks.map(p => { const v = p.vertices; return { a: { x: (v[0].x + v[3].x) / 2, y: (v[0].y + v[3].y) / 2 }, b: { x: (v[1].x + v[2].x) / 2, y: (v[1].y + v[2].y) / 2 } }; });
  ctx.lineWidth = 7; ctx.beginPath(); for (const p of planks) { ctx.moveTo(p.a.x, p.a.y); ctx.lineTo(p.b.x, p.b.y); } ctx.stroke();
  ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(it.x1, it.y1);
  for (const p of planks) ctx.lineTo(p.b.x, p.b.y);
  ctx.stroke();
  ctx.fillStyle = "#fff"; for (const [x, y] of [[it.x1, it.y1], [it.x2, it.y2]]) { ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); }
}
function drawMarble(d) {
  const p = d.body.position; ctx.fillStyle = `rgba(255,255,255,${0.55 + 0.4 * ((d.marble % 5) / 4)})`;
  ctx.beginPath(); ctx.arc(p.x, p.y, 5.5, 0, 7); ctx.fill();
}
// finish flag ("Goal"): pole with a waving black/white chequered flag (white glow like everything in play mode)
function drawGoal(x, y, cheer) {
  const t = performance.now() / 1000, H = 100, fw = 58, fh = 36, sp = cheer ? 2 : 1;
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.shadowColor = "#fff"; ctx.shadowBlur = cheer ? 22 : 12;
  ctx.strokeStyle = "#fff"; ctx.fillStyle = "#fff"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - H); ctx.moveTo(x - 13, y); ctx.lineTo(x + 13, y); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y - H - 4, 4, 0, 7); ctx.fill();
  const wave = u => Math.sin(t * 4 * sp + u * 3.2) * 3.5 * u;
  const top = u => ({ x: x + fw * u, y: y - H + wave(u) }), bot = u => ({ x: x + fw * u, y: y - H + fh + wave(u) });
  const cell = (c, r, cols, rows) => {
    const u0 = c / cols, u1 = (c + 1) / cols, a0 = top(u0), b0 = bot(u0), a1 = top(u1), b1 = bot(u1), v0 = r / rows, v1 = (r + 1) / rows;
    const P = (a, b, v) => ({ x: a.x + (b.x - a.x) * v, y: a.y + (b.y - a.y) * v });
    return [P(a0, b0, v0), P(a1, b1, v0), P(a1, b1, v1), P(a0, b0, v1)];
  };
  ctx.shadowBlur = 0; ctx.fillStyle = "#000";
  const outline = [top(0), top(0.5), top(1), bot(1), bot(0.5), bot(0)];
  ctx.beginPath(); outline.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#fff";
  for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) if ((c + r) % 2 === 0) { const q = cell(c, r, 4, 3); ctx.beginPath(); q.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y))); ctx.closePath(); ctx.fill(); }
  ctx.shadowBlur = cheer ? 22 : 12; ctx.lineWidth = 2;
  ctx.beginPath(); outline.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.stroke();
  ctx.restore();
}
function drawConfetti(g, wide) {   // white confetti while the figure celebrates (wide: all over the picture)
  ctx.save(); ctx.fillStyle = "#fff"; ctx.shadowColor = "#fff"; ctx.shadowBlur = 6;
  const n = wide ? 140 : 40, spread = wide ? WORLD.w : 320, cx = wide ? WORLD.w / 2 : g.x, top = wide ? -40 : g.y - 230, fall = wide ? WORLD.h + 80 : 300;
  for (let i = 0; i < n; i++) {
    const a = (Math.sin(i * 12.9898) * 43758.5453) % 1, b = (Math.sin(i * 78.233) * 12345.678) % 1;
    const x = cx + (a - 0.5) * spread + Math.sin(goalT * 0.05 + i) * 14, y = top + (((goalT * (1.4 + Math.abs(b))) + Math.abs(a) * 400) % fall);
    ctx.save(); ctx.translate(x, y); ctx.rotate(goalT * 0.1 + i); ctx.fillRect(-3, -1.5, 6, 3); ctx.restore();
  }
  ctx.restore();
}
function drawFireworks() {   // mega celebration: white firework bursts
  ctx.save(); ctx.strokeStyle = "#fff"; ctx.shadowColor = "#fff"; ctx.shadowBlur = 12; ctx.lineCap = "round";
  for (let k = 0; k < 7; k++) {
    const T = goalT + k * 13, t = T % 80, seed = Math.floor(T / 80) * 7 + k * 31;
    const h1 = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1, h2 = Math.abs(Math.sin(seed * 78.233) * 12345.678) % 1;
    const cx = 160 + h1 * (WORLD.w - 320), cy = 110 + h2 * 380, r = 6 + t * 3.4;
    ctx.globalAlpha = Math.max(0, 1 - t / 80); ctx.lineWidth = 3;
    for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r * 0.6, cy + Math.sin(a) * r * 0.6); ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); ctx.stroke(); }
  }
  ctx.restore();
}
function drawItems() {
  drawVisibleShapes();
  if (mode === "play") {   // live objects
    for (const it of level.items) if (it.t === "ladder") drawLadder(it);
    for (const c of clouds) drawCloud(c.x, c.it.y, c.it.s, cloudSeed(c.it));
    for (const it of level.items) if (it.t === "fountain") drawFountain(it);
    for (const r of ropes) drawRopeLine(r.pts);
    for (const bt of boats) drawBoat(bt.it, bt.body.position.x, bt.body.position.y + boatGeo(bt.it).hh, bt.row, bt.bob, bt.body.angle);
    drawWater();
    for (const h of hotairs) drawHotAir(h.it, h.x, h.y);
    for (const tr of tramps) drawTrampoline(tr.it.x, tr.it.y, tr.it.w, tr.t);
    for (const c of chutes) if (!c.taken) drawChutePack(c.x, c.y);
    for (const c of horns) if (!c.taken) drawTrumpetItem(c.x, c.y);
    for (const c of brollies) if (!c.taken) drawBrollyItem(c.x, c.y);
    for (const c of torches) if (!c.taken) drawTorchItem(c.x, c.y);
    for (const it of level.items) if (it.t === "switch") drawSwitch(it.x, it.y, lightsOn);
    for (const it of level.items) if (it.t === "goal") { drawGoal(it.x, it.y, goalT > 0); if (goalT > 0 && !megaParty) drawConfetti(it); }
    for (const c of crates) drawCrate(c.it);
    for (const b of bridges) drawBridge(b.it, b.planks);
    for (const d of dyn) {
      if (d.marble !== undefined) drawMarble(d);
      else if (d.body.label === "block") drawBlock(d.body.position.x, d.body.position.y, d.it.r, d.body.angle);
      else if (d.body.label === "ball") drawBall(d.body.position.x, d.body.position.y, d.it.r, d.body.angle);
      else drawBalloon(d.it.x, d.it.y, d.body.position, !!d.con, d.it.r || 24);
    }
    for (const p of planes) drawPlane(p.x, p.y, p.s, p.dir, p.tilt, p.prop);   // the biplane flies in front of everything
  } else for (const it of level.items) {   // editor: as placed
    if (it.t === "ladder") drawLadder(it);
    else if (it.t === "ball") drawBall(it.x, it.y, it.r, 0);
    else if (it.t === "hotair") drawHotAir(it, it.x, it.y);
    else if (it.t === "fountain") drawFountain(it);
    else if (it.t === "boat") drawBoat(it, it.x, it.y, 0, 0);
    else if (it.t === "rope") drawRopeLine([{ x: it.x, y: it.y }, { x: it.x, y: Math.min(WORLD.h - 6, it.y + ropeLen(it)) }]);
    else if (it.t === "parachute") drawChutePack(it.x, it.y);
    else if (it.t === "trumpet") drawTrumpetItem(it.x, it.y);
    else if (it.t === "umbrella") drawBrollyItem(it.x, it.y);
    else if (it.t === "trampoline") drawTrampoline(it.x, it.y, it.w, 99);
    else if (it.t === "torch") drawTorchItem(it.x, it.y);
    else if (it.t === "switch") drawSwitch(it.x, it.y, true);
    else if (it.t === "goal") drawGoal(it.x, it.y, false);
    else if (it.t === "block") drawBlock(it.x, it.y, it.r, 0);
    else if (it.t === "plane") drawPlane(it.x, it.y, it.s || 1, it.dir || 1, 0, 0);
    else if (it.t === "mask") drawMaskZone(it.x, it.y, it.w, it.h);
    else if (it.t === "cloud") drawCloud(it.x, it.y, it.s, cloudSeed(it));
    else if (it.t === "crate") { drawCrate(it); ctx.fillStyle = "#fff"; for (let i = 0; i < 8; i++) { ctx.beginPath(); ctx.arc(it.x + 16 + (i % 4) * 12, it.y + it.h - 16 - Math.floor(i / 4) * 12, 5.5, 0, 7); ctx.fill(); } }
    else if (it.t === "bridge") drawBridge(it, null);
    else drawBalloon(it.x, it.y, { x: it.x, y: it.y - it.len }, true, it.r || 24);
  }
  if (mode === "edit" && draft && draft.x0 !== undefined && ["ladder", "ball", "balloon", "crate", "bridge", "cloud", "hotair", "fountain", "boat", "rope", "parachute", "trumpet", "umbrella", "goal", "mask", "block", "plane", "trampoline", "torch", "switch"].includes(draft.t)) {
    ctx.globalAlpha = 0.6;
    const dx = draft.x1 - draft.x0, dy = draft.y1 - draft.y0;
    if (draft.t === "ladder") { const h = Math.max(90, Math.abs(dy)); drawLadder({ x: draft.x0 - 23, y: dy < 0 ? draft.y0 - h : draft.y0, w: 46, h }); }
    else if (draft.t === "parachute") drawChutePack(draft.x0, draft.y0);
    else if (draft.t === "trumpet") drawTrumpetItem(draft.x0, draft.y0);
    else if (draft.t === "umbrella") drawBrollyItem(draft.x0, draft.y0);
    else if (draft.t === "torch") drawTorchItem(draft.x0, draft.y0);
    else if (draft.t === "switch") drawSwitch(draft.x0, draft.y0, true);
    else if (draft.t === "trampoline") drawTrampoline(draft.x0, draft.y0, Math.max(50, Math.min(260, Math.abs(dx) * 2 || 100)), 99);
    else if (draft.t === "goal") drawGoal(draft.x0, draft.y0, false);
    else if (draft.t === "plane") drawPlane(draft.x0, draft.y0, Math.max(0.5, Math.min(2, Math.hypot(dx, dy) / 62 || 1)), dx < 0 ? -1 : 1, 0, 0);
    else if (draft.t === "block") drawBlock(draft.x0, draft.y0, Math.max(12, Math.min(60, Math.hypot(dx, dy) / 2 || 18)), 0);
    else if (draft.t === "mask") drawMaskZone(Math.min(draft.x0, draft.x1), Math.min(draft.y0, draft.y1), Math.abs(dx), Math.abs(dy));
    else if (draft.t === "hotair") drawHotAir({ s: Math.max(0.4, Math.min(2.5, Math.hypot(dx, dy) / 52 || 1)) }, draft.x0, draft.y0);
    else if (draft.t === "rope") { const ddy = draft.y1 - draft.y0; drawRopeLine(Math.abs(ddy) < 20 ? [{ x: draft.x0, y: draft.y0 }, { x: draft.x0, y: WORLD.h - 6 }] : [{ x: draft.x0, y: Math.min(draft.y0, draft.y1) }, { x: draft.x0, y: Math.max(draft.y0, draft.y1) }]); }
    else if (draft.t === "boat") drawBoat({ s: Math.max(0.5, Math.min(2.5, Math.hypot(dx, dy) / 62 || 1)) }, draft.x0, draft.y0, 0, 0);
    else if (draft.t === "fountain") drawFountain({ x: draft.x0, y: draft.y0, s: Math.max(0.4, Math.min(2.5, Math.hypot(dx, dy) / 48 || 1)) });
    else if (draft.t === "cloud") drawCloud(draft.x0, draft.y0, Math.max(20, Math.min(160, Math.hypot(dx, dy) || 60)), draft.seed = draft.seed || Math.floor(Math.random() * 1e6));
    else if (draft.t === "crate") drawCrate({ x: Math.min(draft.x0, draft.x1), y: Math.min(draft.y0, draft.y1), w: Math.max(60, Math.abs(dx)), h: Math.max(56, Math.abs(dy)) }, null);
    else if (draft.t === "bridge") drawBridge({ x1: draft.x0, y1: draft.y0, x2: draft.x1, y2: draft.y1 }, null);
    else if (draft.t === "ball") drawBall(draft.x0, draft.y0, Math.max(14, Math.min(90, Math.hypot(dx, dy) || 28)), 0);
    else drawBalloon(draft.x0, draft.y0, { x: draft.x0, y: draft.y0 - Math.max(60, Math.min(500, -dy || 140)) }, true);
    ctx.globalAlpha = 1;
  }
}
function drawShape(s, color, fill) {
  ctx.strokeStyle = color; ctx.fillStyle = fill;
  if (s.t === "rect") { ctx.lineWidth = 2; ctx.fillRect(s.x, s.y, s.w, s.h); ctx.strokeRect(s.x, s.y, s.w, s.h); }
  else if (s.pts.length) {
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath(); s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineWidth = 12; ctx.globalAlpha = 0.3; ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.stroke();
  }
}
function render() {
  ctx.clearRect(0, 0, WORLD.w, WORLD.h);
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, WORLD.w, WORLD.h);
  if (mode === "keystone") {
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.fillStyle = "#fff"; ctx.font = "28px sans-serif";
    for (let x = 0; x <= WORLD.w; x += 100) { ctx.globalAlpha = x % 400 ? 0.25 : 0.7; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD.h); ctx.stroke(); }
    for (let y = 0; y <= WORLD.h; y += 100) { ctx.globalAlpha = y % 400 ? 0.25 : 0.7; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD.w, y); ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.lineWidth = 6; ctx.strokeRect(3, 3, WORLD.w - 6, WORLD.h - 6);
    ctx.fillText("Beamer-Kalibrierung – Ecken ziehen", 40, 70);
  } else if (mode === "edit") {
    if (bgEl && showBg) drawCover(bgEl, 0.6);   // edit mode stays black; B shows the background picture
    level.shapes.forEach((s, i) => {
      const hot = tool === "erase" && hover && hit(hover) === i;
      drawShape(s, hot ? "#f55" : "#5df", hot ? "rgba(255,80,80,.3)" : "rgba(80,220,255,.22)");
    });
    if (tool === "move") {
      const hl = drag || hoverPick;   // highlight what would be grabbed
      { const tb = titleBox(), on = hl && hl.kind === "title"; ctx.save(); ctx.setLineDash([10, 8]); ctx.strokeStyle = on ? "#fd5" : "rgba(255,221,85,.55)"; ctx.lineWidth = on ? 3 : 2; ctx.strokeRect(tb.x, tb.y, tb.w, tb.h);
        ctx.fillStyle = "rgba(255,255,255,.3)"; ctx.font = "bold 140px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillText(`LEVEL ${curLevelNo()}`, titleXY.x, titleXY.y);
        ctx.font = "16px sans-serif"; ctx.fillStyle = "#fd5"; ctx.fillText("level title - drag", titleXY.x, tb.y + tb.h + 4); ctx.restore(); }
      { const lb = lvlBox(), on = hl && hl.kind === "lvl"; ctx.save(); ctx.setLineDash([8, 6]); ctx.strokeStyle = on ? "#fd5" : "rgba(255,221,85,.55)"; ctx.lineWidth = on ? 3 : 2; ctx.strokeRect(lb.x, lb.y, lb.w, lb.h);
        ctx.fillStyle = "rgba(255,255,255,.3)"; ctx.font = "bold 56px sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillText(lvlText(), lb.x, lb.y); ctx.restore(); }
      if (hl && hl.kind === "all") drawShape(level.shapes[hl.i], "#fd5", "rgba(255,220,80,.3)");
      ctx.fillStyle = "#fff";
      for (const s of level.shapes) for (const [x, y] of s.t === "rect" ? rectCorners(s) : s.pts) {
        ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill();
      }
      for (const it of level.items) for (const h of itemHandles(it)) {
        ctx.fillStyle = "#fd5"; ctx.fillRect(h.x - 6, h.y - 6, 12, 12);
      }
      if (hl && hl.kind === "point") {
        const sh = level.shapes[hl.i], q = (sh.t === "rect" ? rectCorners(sh) : sh.pts)[hl.k];
        ctx.strokeStyle = "#fd5"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(q[0], q[1], 11, 0, 7); ctx.stroke();
      }
    }
    if (draft && draft.t === "rect") {
      drawShape({ t: "rect", x: Math.min(draft.x0, draft.x1), y: Math.min(draft.y0, draft.y1), w: Math.abs(draft.x1 - draft.x0), h: Math.abs(draft.y1 - draft.y0) }, "#fd5", "rgba(255,220,80,.25)");
    }
    if (draft && draft.t === "line") drawShape({ t: "line", pts: [...draft.pts, [draft.cur.x, draft.cur.y]] }, "#fd5", "");
  } else if (showBg && bgEl) drawCover(bgEl, 0.3);
  if (mode !== "keystone") drawItems();
  if (mode !== "keystone") drawBed(false);
  if (mode === "play") drawSparkles();
  if (mode !== "edit") { stick.draw(ctx); if (twoP && stick2) stick2.draw(ctx); }   // edit mode: the bed alone marks the start point
  if (mode !== "keystone") drawBed(true);
  if (mode === "play") { stepBeams(); drawLighting(); }
  if (mode === "play") drawLevelTitle();
  else if (mode === "edit" && nextUI.preview > 0) { drawBanner((window.Levels && window.Levels.info() ? window.Levels.info().idx + 1 : 1), Math.min(1, nextUI.preview / 20)); nextUI.preview--; }
  if (mode === "play") {   // mask zones (e.g. the TV): nothing is projected there - not the figure, not the balloon, nothing
    ctx.fillStyle = "#000";
    for (const it of level.items) if (it.t === "mask") ctx.fillRect(it.x, it.y, it.w, it.h);
  }
}

// ---------------------------------------------------------------- Main loop
// ---- goal: celebration; then the next saved level (alphabetical order) starts in the bed. After the LAST level: mega celebration, then level 1 again
let goalT = 0, partyLen = 240, megaParty = false, advancing = false;
const GOAL_WAIT = 100, MEGA_PARTY = 900;
const nextUI = { banner: 0, preview: 0 };   // frames left of the big "LEVEL n / N" title (preview: shown in edit mode after changing its position)
function drawBanner(n, alpha) {   // the big level title at its position
  ctx.save(); ctx.fillStyle = "#fff"; ctx.shadowBlur = 0; ctx.textBaseline = "top";   // (text is flat: no glow / shadow)
  ctx.globalAlpha = Math.max(0, alpha); ctx.textAlign = "center"; ctx.font = "bold 140px sans-serif"; ctx.fillText(`LEVEL ${n}`, titleXY.x, titleXY.y);
  ctx.restore();
}
function endParty() {
  advancing = true; megaParty = false;
  const done = ok => { if (!ok) stick.respawn(level.spawn); advancing = false; for (const st of players()) { st.fellOut = 0; st.assist = 0; }  startIntro(); nextUI.banner = 220; Sound.play("respawn"); };   // every level starts asleep in the bed
  Promise.resolve(window.Levels ? window.Levels.advance() : false).then(done, () => done(false));
}
function stepGoal() {
  const g = level.items.find(i => i.t === "goal");
  if (!g || advancing) { if (!g) goalT = 0; return; }
  if (goalT > 0) {
    if (++goalT >= partyLen + GOAL_WAIT) { goalT = 0; endParty(); }
    return;
  }
  for (const [n, st] of [[1, stick], [2, twoP ? stick2 : null]]) {
    if (!st) continue;
    const p = st.body.position;
    if (st.grounded && !st.seat && !st.locked() && Math.abs(p.x - g.x) < 46 * st.k && p.y > g.y - 120 * st.k && p.y < g.y + 30) {
      megaParty = !!(window.Levels && window.Levels.isLast());
      partyLen = megaParty ? MEGA_PARTY : 240;
      goalT = 1; winner = twoP ? n : 0; st.celebrate(partyLen); Sound.play(megaParty ? "megaFanfare" : "fanfare");
      break;
    }
  }
}
// level number (only when a playlist of saved levels exists) and the celebration overlays; drawn before the mask zones: nothing is shown inside them
function drawLevelTitle() {
  const info = window.Levels && window.Levels.info();
  ctx.save(); ctx.fillStyle = "#fff"; ctx.shadowBlur = 0; ctx.textBaseline = "top";
  if (info) {
    ctx.globalAlpha = 1; ctx.font = "bold 56px sans-serif"; ctx.textAlign = "left"; ctx.fillText(`LEVEL ${info.idx + 1} / ${info.n}`, lvlXY.x, lvlXY.y);
    if (nextUI.banner > 0) drawBanner(info.idx + 1, Math.min(1, nextUI.banner / 40, (220 - nextUI.banner) / 30));
  }
  if (nextUI.banner > 0) nextUI.banner--;
  if (winner && goalT > 0) {   // 2 player game: who reached the flag first, as a subtitle under the level title
    const a = Math.min(1, goalT / 30);
    if (info) drawBanner(info.idx + 1, a);
    ctx.globalAlpha = a; ctx.textAlign = "center"; ctx.font = "bold 28px sans-serif"; ctx.fillText(`PLAYER ${winner} WINS`, titleXY.x, titleXY.y + 158);
  }
  ctx.restore();
  if (megaParty && goalT > 0) {
    drawFireworks(); drawConfetti(null, true);
  }
}
let last = performance.now(), acc = 0, padTxt = "", pendingJump = false, pendingJump2 = false;
const IDLE_INP = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0, m: 0 }, hasAim: false, grabL: false, grabR: false, run: false, jump: false, pick: false, usingPad: true, padActive: false, keyActive: false };
function frame(now) {
  acc += Math.min(100, now - last); last = now;
  const inp = Input.poll();
  if (inp.anyPress) Sound.unlock();   // (a gamepad press only counts as a gesture in some browsers)
  if (inp.p2 && inp.p2.jump) pendingJump2 = true;
  if (inp.p2 && inp.p2.anyPress) Sound.unlock();
  if (twoP && stick2 && inp.p2 && inp.p2.respawn) { stick2.fellOut = 0; stick2.assist = 0; loseItems(stick2); stick2.respawn(level.spawn); Sound.play("respawn"); }
  if (inp.jump) pendingJump = true;   // a frame can run without a physics step (120 Hz displays): don't lose the press
  if (inp.menu) setMode(mode === "edit" ? "play" : "edit");
  if (inp.respawn) { goalT = 0; megaParty = false; stick.fellOut = 0; stick.assist = 0; loseItems(stick); stick.respawn(level.spawn); Sound.play("respawn"); }
  const nm = id => (id || "").replace(/\(.*?\)/g, "").trim().slice(0, 28) || "controller";
  const n = inp.pads || 0;
  const txt2 = n === 0 ? "no controller - press a button on the Xbox controller"
    : n === 1 ? "🎮 1 controller: " + nm(inp.padName)
    : `🎮 ${n} controllers: P1 ${nm(inp.padName)} · P2 ${nm(inp.p2 && inp.p2.padName)}` + (twoP ? " · 2 player race" : " · joining...") + (n > 2 ? ` (${n - 2} more ignored)` : "");
  if (txt2 !== padTxt) { padTxt = txt2; $("pad").textContent = txt2; }
  // browsers only list a controller after its first button press
  // (a 2nd controller joins at once, any time; it only leaves at a level start or while player 1 still sleeps)
  if (mode === "play" && !advancing && goalT === 0 && ((inp.pads >= 2 && !twoP) || (inp.pads < 2 && twoP && stick.sleep && stick.sleep.phase === "sleep"))) setupPlayers();
  while (acc >= STEP) {
    if (mode === "play") {
      inp.jump = pendingJump; pendingJump = false;
      const inp2 = twoP && stick2 ? { ...IDLE_INP, ...(inp.p2 || {}), jump: pendingJump2 } : null;   // (controller 2 gone mid-level: player 2 just stands)
      pendingJump2 = false;
      const act = [[stick, inp], ...(inp2 ? [[stick2, inp2]] : [])];
      for (const [st, i] of act) {
        if (st.assist > 0) {
          if (i.jump) st.assist = 0;   // A: let go
          else {   // hold on with both hands, lean gently towards the wall and keep pulling up
            Object.assign(i, st.assistInput()); i.run = false; i.hasAim = false;
          }
        }
        st.curInp = i;
        st.update(i);
      }
      stepItems();
      Engine.update(engine, STEP);
      for (const [st, i] of act) { ballGuard(st); st.fixPenetration(); st.limbs(i); carryGuard(st); }   // (guard after limbs: it must test the block where it really is now, not where it was a frame ago)
      stepGoal();
      for (const [st] of act) {
        const p = st.body.position;
        // fell out of the picture: scream, fade away, then respawn with a happy "yip"
        // (while the rescue climb is running the figure may hang below the picture edge: much bigger margin,
        //  otherwise a ledge near the bottom would trigger "fell out" again and again)
        const my = st.assist > 0 ? 300 : 40, mx = st.assist > 0 ? 300 : 80;
        if (!st.fellOut && !st.seat && (p.y > WORLD.h + my || p.x < -mx || p.x > WORLD.w + mx)) {
          st.fellOut = 70;
          st.fallAt = { x: Math.max(0, Math.min(WORLD.w, p.x)), y: Math.min(WORLD.h, p.y) };   // where we left the picture
          if (!st.screaming) { st.screaming = true; Sound.scream("scream", 1); }
          Sound.scream("screamFade", 1);
        }
        if (st.fellOut && --st.fellOut === 0) {
          // instead of teleporting to the start, hang from the nearest ledge and climb back up
          const edge = Stickman.nearestEdge(level.shapes, st.fallAt, q => st.solid(q), st.k);
          loseItems(st);   // dying: the carried items go back to their places
          if (edge) { st.rescueAt(edge); Sound.play("gasp"); }
          else { st.respawn(level.spawn); Sound.play("respawn"); }
        }
        if (st.assist > 0) {   // automatic climbing after a rescue: ends when standing again (or on A / timeout)
          if (st.assistDone()) st.assist = 0;                                        // made it
          else if (--st.assist === 0) { st.respawn(level.spawn); Sound.play("respawn"); }   // gave up: back to start
        }
      }
    }
    acc -= STEP;
  }
  render();
  requestAnimationFrame(frame);
}

window.BeamerApp = {   // for levels.js (named levels, level sequence)
  get level() { return level; }, get players() { return { stick, stick2, twoP, winner }; }, rebuild, pushUndo, save, loadBg, applyScale, startIntro, nextUI,
};
setTool("rect");
setMode("play");
load().then(() => { nextUI.banner = 220; startIntro(); requestAnimationFrame(frame); });
})();
