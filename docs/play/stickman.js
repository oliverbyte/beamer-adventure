// The white stickman character.
//
// Physics setup:
//  - torso + head: one real Matter.js body (gravity, collision, inertia)
//  - "leg spring": keeps the body above the ground (probe downwards); walking = velocity
//  - hands/feet: separate Verlet points (dangle, swing along), limbs drawn with 2-bone IK
//  - grabbing: a hand only grips drawn surfaces -> constraint (pendulum) between shoulder and grip point
const { Bodies, Body, Composite, Constraint, Query, Vector } = Matter;

const ARM = 17;        // length of upper/lower arm
const LEG = 22;        // length of thigh/shin
const REACH = 33;      // maximum arm reach
const STAND = 57;      // torso center -> ground distance when standing

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)); // angle to [-PI, PI]

// Two-bone IK: returns the joint (knee/elbow); "score" picks the bend direction.
function ik(a, b, l1, l2, score) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.01);
  const ang = Math.atan2(dy, dx);
  const A = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const c1 = { x: a.x + Math.cos(ang + A) * l1, y: a.y + Math.sin(ang + A) * l1 };
  const c2 = { x: a.x + Math.cos(ang - A) * l1, y: a.y + Math.sin(ang - A) * l1 };
  return score(c1) >= score(c2) ? c1 : c2;
}

class Stickman {
  constructor(engine) {
    this.engine = engine;
    this.solids = [];
    this.facing = 1;
    this.phase = 0;
    this.t = 0;
    this.nextBlink = 120;
    this.blink = 0;
    this.k = 1;            // figure scale (set from the level)
    this.onSound = null;   // set by the app: (name, volume) => play a sound effect
    this.carry = null; this.crouch = 0; this.picking = false; this.pickables = null; this.pickT = 0; this.pickPrev = false; this.chuteWorn = false; this.chuteOpen = false; this.takeChute = null; this.horn = false; this.hornT = 0; this.hornI = 0; this.takeHorn = null; this.brolly = false; this.brollyOpen = false; this.takeBrolly = null; this.seat = null; this.nearPlane = null; this.chuteSway = 0;   // action button (RT): crouch, pick up / drop small things (marbles)
    this.sleep = null; this.wakeQueue = [];   // intro: lying in bed, snoring -> wakes up -> yawns, stretches
    this.fallT = 0; this.screaming = false; this.assist = 0; this.assistTop = 0; this.mantle = null;
    this.airT = 0; this.swingT = 0; this.stepUp = [false, false]; this.stompUp = [false, false];
    this.jumpBuf = 0; this.noGrab = 0; this.idleT = 0; this.emote = null; this.lastEmote = ""; this.look = 0;  // idle animations
    this.respawn({ x: 800, y: 300 });
  }

  // ---------- Rescue: after falling out of the picture ----------
  // Nearest climbable ledge to point F: the top corner of a rectangle or the end of a line
  // (only ones with free space next to them). Returns { face, top, out } or null.
  // Only surfaces the figure can STAND on count: tops of rectangles at least ~30*S wide and line ends whose
  // last segment is nearly horizontal and long enough. Returns null if there is none (-> respawn at the start).
  static nearestEdge(shapes, F, isSolid, S = 1) {
    const cand = [], flat = (p, q) => Math.abs(q[0] - p[0]) >= 30 * S && Math.abs(q[1] - p[1]) <= 0.36 * Math.abs(q[0] - p[0]);
    for (const s of shapes) {
      if (s.t === "rect") {
        if (s.w < 30 * S) continue;
        cand.push({ face: s.x, top: s.y, out: -1 });
        cand.push({ face: s.x + s.w, top: s.y, out: 1 });
      } else if (s.pts.length > 1) {
        const n = s.pts.length, a = s.pts[0], a2 = s.pts[1], b = s.pts[n - 1], b2 = s.pts[n - 2];
        const o1 = Math.sign(a[0] - a2[0]) || -1, o2 = Math.sign(b[0] - b2[0]) || 1;
        if (flat(a, a2)) cand.push({ face: a[0] + o1 * 6, top: a[1] - 6, out: o1 });
        if (flat(b, b2)) cand.push({ face: b[0] + o2 * 6, top: b[1] - 6, out: o2 });
      }
    }
    let best = null, bd = Infinity;
    for (const c of cand) {
      if (isSolid({ x: c.face + c.out * 24, y: c.top + 24 })) continue;   // wall/neighbour right there
      const d = Math.hypot(c.face - F.x, c.top - F.y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  // Rescue climb finished? Standing on the ground, clearly above the ledge we climbed.
  // Where the rescued figure should stand: well inside the surface it climbed onto
  // (the middle of a small platform, or at least a body width away from the edges of a big one).
  standSpot() {
    const S = this.k, r = this.w(this.loc.ref), sy = this.surfaceY(r.x, r.y + 10 * S);
    if (sy === null) return r.x;
    const y = sy + 3;
    let L = r.x, R = r.x;
    for (let i = 0; i < 300 && this.floor({ x: L - 3, y }); i++) L -= 3;
    for (let i = 0; i < 300 && this.floor({ x: R + 3, y }); i++) R += 3;
    const m = 26 * S;
    return L + m > R - m ? (L + R) / 2 : clamp(r.x, L + m, R - m);
  }
  assistDone() {
    const S = this.k, r = this.w(this.loc.ref);
    if (!this.grounded || r.y > this.assistTop - 20 * S) return false;
    return Math.abs(r.x - this.standSpot()) < 5 * S && Math.abs(this.body.velocity.x) < 0.8;
  }
  // Virtual stick/trigger input while the rescue climb is running
  assistInput() {
    const S = this.k, r = this.w(this.loc.ref);
    const onTop = this.grounded && r.y < this.assistTop - 10 * S;
    if (!onTop) return { grabL: true, grabR: true, move: { x: this.facing * 0.25, y: -1 } };
    const dx = this.standSpot() - r.x;                       // walk to the safe spot, then stop
    return { grabL: false, grabR: false, move: { x: Math.abs(dx) < 4 * S ? 0 : clamp(dx / 14, -0.7, 0.7), y: 0 } };
  }
  // Hang from that ledge with both hands (the app then lets the figure climb up by itself)
  rescueAt(c) {
    const S = this.k;
    this.respawn({ x: c.face + c.out * 14 * S, y: c.top + 42 * S });
    this.needRelease = false;   // (the rescue grips by itself)
    this.facing = -c.out;
    [0, 1].forEach(i => {
      const q = { x: c.face + c.out * 0.5, y: c.top + (8 + i * 5) * S };
      this.pinAt(i, q, Vector.magnitude(Vector.sub(this.sh(i), q)));
    });
    this.assist = 300;   // frames of automatic climbing
    this.assistTop = c.top;
  }

  // ---------- Setup ----------
  respawn(s) {
    this.only = null;
    this.leaveSeat();
    this.sleep = null; this.wakeQueue = [];
    if (this.carry) { const c = this.dropCarry(); this.onCarryLost && this.onCarryLost(c); }   // (respawn, e.g. after falling out of the picture)
    this.crouch = 0; this.picking = false; this.pickT = 0; this.chuteOpen = false;
    this.releaseAll();
    this.needRelease = true;
    this.mantle = null;
    if (this.screaming) { this.screaming = false; this.snd("screamStop", 1); }
    this.fallT = 0;
    const S = this.k;
    this.ARM = ARM * S; this.LEG = LEG * S; this.REACH = REACH * S; this.STAND = STAND * S;
    if (this.body) Composite.remove(this.engine.world, this.body);
    const torso = Bodies.rectangle(s.x, s.y, 20 * S, 44 * S, { chamfer: { radius: 9 * S } });
    const head = Bodies.circle(s.x, s.y - 30 * S, 10 * S);
    const body = Body.create({
      parts: [torso, head], friction: 0, frictionStatic: 0, frictionAir: 0.012,
      restitution: 0, label: "stick",
    });
    body.parts.forEach(p => { p.collisionFilter.category = 0x0002; if (this.group) p.collisionFilter.group = this.group; });   // (2 players: a shared negative group = they pass through each other)
    this.hairPts = null; this.lastFree = null;   // (a stale last-free spot made fixPenetration drag the figure "back" after a respawn / waking up)   // own category: marbles can be set to ignore the torso (see app.js)
    Composite.add(this.engine.world, body);
    this.body = body;
    const L = p => Vector.rotate(Vector.sub(p, body.position), -body.angle);
    this.loc = {
      ref: L(s), hip: L({ x: s.x, y: s.y + 14 * S }), neck: L({ x: s.x, y: s.y - 18 * S }),
      head: L({ x: s.x, y: s.y - 30 * S }),
      sh: [L({ x: s.x - 3 * S, y: s.y - 11 * S }), L({ x: s.x + 3 * S, y: s.y - 11 * S })], // left, right
    };
    const sh = this.sh(0), hip = this.w(this.loc.hip);
    this.hands = [0, 1].map(i => {
      const p = this.sh(i);
      return { x: p.x, y: p.y + 20 * S, px: p.x, py: p.y + 20 * S, pin: null, con: null };
    });
    this.feet = [0, 1].map(i => ({ x: hip.x + (i ? 6 : -6) * S, y: hip.y + 20 * S, px: hip.x, py: hip.y + 20 * S }));
    this.idleT = 0; this.emote = null;
    this.grounded = false; this.coyote = 0; this.jumpCd = 0; this.climbCd = 0; this.airborne = false; this.hanging = false;
    void sh;
  }

  snd(name, v = 1) { if (this.onSound) this.onSound(name, v); }
  w(l) { return Vector.add(this.body.position, Vector.rotate(l, this.body.angle)); }
  sh(i) { return this.w(this.loc.sh[i]); }
  solid(p) { return Query.point(this.only || this.solids, p).some(b => b !== this.carry); }   // (a carried block is not part of the world)   // (`only`: while riding a balloon just its basket counts)
  // Safety net, called after every physics step: the grip ropes are strong and can pull the torso INTO a thin line
  // (it would end up on the other side). If the torso centre is inside something solid, push the body back out
  // to the side it came from.
  fixPenetration() {
    const b = this.body, S = this.k;
    if (this.mantle || this.sleep || this.seat) return;
    const r = this.w(this.loc.ref), pts = [r, { x: r.x - 6 * S, y: r.y }, { x: r.x + 6 * S, y: r.y }];
    const inside = (dx, dy) => pts.some(p => this.floor({ x: p.x + dx, y: p.y + dy }));
    if (inside(0, 0)) {
      const pv = this.lastFree || r;
      const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]].sort((a, c) => ((pv.x - r.x) * c[0] + (pv.y - r.y) * c[1]) - ((pv.x - r.x) * a[0] + (pv.y - r.y) * a[1]));
      for (let d = 2; d <= 40 * S; d += 2) {
        const dir = dirs.find(([dx, dy]) => !inside(dx * d, dy * d));
        if (dir) {
          Body.translate(b, { x: dir[0] * d, y: dir[1] * d });
          const v = b.velocity, into = v.x * dir[0] + v.y * dir[1];
          if (into < 0) Body.setVelocity(b, { x: v.x - dir[0] * into, y: v.y - dir[1] * into });
          break;
        }
      }
    } else {
      // tunnelled through a thin wall in one step (the torso centre is free again, but on the other side)?
      const pv = this.lastFree;
      if (pv && !this.assist) {
        const n = Math.ceil(Math.hypot(r.x - pv.x, r.y - pv.y) / 3);
        for (let i = 1; i < n; i++) {
          const p = { x: pv.x + (r.x - pv.x) * i / n, y: pv.y + (r.y - pv.y) * i / n };
          if (this.floor(p)) {   // went through something: back to where we were
            Body.translate(b, { x: pv.x - r.x, y: pv.y - r.y }); Body.setVelocity(b, { x: 0, y: 0 });
            return;
          }
        }
      }
      this.lastFree = { x: r.x, y: r.y };
    }
  }
  // like solid(), but ladders do not count: they can be gripped, yet are no floor, ceiling or wall
  floor(p) { return Query.point(this.only || this.solids, p).some(b => b.label !== "ladder" && b !== this.carry); }

  // ---------- Ground ----------
  // ground = solid, but a steep / vertical line is a wall, not something to stand on (else the figure "lands" on the line it climbs)
  onOther(p) { return !!(this.other && this.other.body && !this.only && Query.point([this.other.body], p).length); }   // 2 players: the other figure is solid too (push it, hop onto it)
  groundAt(p) { return this.onOther(p) || Query.point(this.only || this.solids, p).some(b => b.label !== "ladder" && b !== this.carry && !(b.label === "solid" && b.angle && Math.abs(Math.cos(b.angle)) < 0.6)); }
  groundDist(ref) {
    let best = Infinity;
    const S = this.k;
    for (const ox of [-7 * S, 0, 7 * S]) {
      for (let dy = 10 * S; dy <= this.STAND + 24 * S; dy += 3) {
        if (this.groundAt({ x: ref.x + ox, y: ref.y + dy })) { best = Math.min(best, dy); break; }
      }
    }
    return best;
  }
  surfaceY(x, y0) {
    for (let y = y0; y < y0 + 64 * this.k; y += 2) if (this.floor({ x, y }) || this.onOther({ x, y })) return y;
    return null;
  }

  // ---------- Grabbing ----------
  tryGrab(i) {
    const h = this.hands[i], sh = this.sh(i);
    const S = this.k;
    const pts = [{ x: h.x, y: h.y }];
    for (const r of [9 * S, 18 * S, 26 * S]) for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      pts.push({ x: h.x + Math.cos(a) * r, y: h.y + Math.sin(a) * r });
    }
    for (const p of pts) {
      if (!this.solid(p)) continue;
      if (this.assist > 0 && Query.point(this.solids, p).every(b => b.label === "ladder")) continue;
      // walk towards the shoulder until we reach the surface
      const q = { x: p.x, y: p.y };
      const d = Vector.normalise(Vector.sub(sh, q));
      for (let n = 0; n < 40 && this.solid(q); n++) { q.x += d.x; q.y += d.y; }
      const dist = Vector.magnitude(Vector.sub(q, sh));
      if (dist > this.REACH + 6 * S) continue;
      this.pinAt(i, q, dist);
      return true;
    }
    return false;
  }
  pinAt(i, q, dist) {
    const h = this.hands[i];
    h.pin = q;
    h.con = Constraint.create({
      bodyA: this.body, pointA: this.loc.sh[i], pointB: q,
      length: clamp(dist, this.minLen(q, i), this.REACH), stiffness: 0.6, damping: 0.1,
    });
    Composite.add(this.engine.world, h.con);
    this.snd("grab", 0.8 + Math.random() * 0.4);
  }
  // Hand over hand: look for a higher grip (up the wall, over the top edge)
  climbStep(i, fast = false) {   // fast (left stick pressed): longer grabs up the wall / rope
    const h = this.hands[i], sh = this.sh(i), f = this.facing, S = this.k;
    let best = null; const cands = [];
    // (ladder rungs are thin: probe in fine steps when there are ladders)
    const radii = [this.REACH - 2 * S, 24 * S, 14 * S];
    if (this.solids.some(b => b.label === "ladder")) { radii.length = 0; for (let r = this.REACH - 2 * S; r >= 12 * S; r -= 3.5 * S) radii.push(r); }
    const dirs = [[0, -1], [f * 0.15, -1], [f * 0.35, -0.9], [f * 0.7, -0.7], [f, -0.2], [f * 0.8, 0.5], [f * 0.4, 0.9]];
    for (const [dx, dy] of dirs) {
      for (const r of radii) {
        const p0 = { x: sh.x + dx * r, y: sh.y + dy * r };
        if (!this.solid(p0)) continue;
        if (this.assist > 0 && Query.point(this.solids, p0).every(b => b.label === "ladder")) continue;   // the automatic rescue climb only uses lines / rectangles, never a rope, string or ladder
        // two ways out of the solid: towards the shoulder (wall face) or straight up (top face)
        const toSh = Vector.normalise(Vector.sub(sh, p0));
        const onLadder = Query.point(this.solids, p0).some(b => b.label === "ladder");   // rails: also grip from the side
        for (const d of onLadder ? [toSh, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }] : [toSh, { x: 0, y: -1 }]) {
          const q = { x: p0.x, y: p0.y };
          for (let n = 0; n < 60 && this.solid(q); n++) { q.x += d.x; q.y += d.y; }
          if (this.solid(q)) continue;
          const dist = Vector.magnitude(Vector.sub(q, sh));
          if (dist > this.REACH + 6 * S || q.y > h.pin.y - 3 * S || this.throughSolid(sh, q)) continue;
          cands.push({ q, dist });
        }
      }
    }
    // steady climbing: take the highest grip that is only a comfortable step up (not a lunge to full reach), except a top edge (mantle)
    const goal = sh.y - (fast ? 1.0 : 0.85) * this.REACH;
    const top = cands.filter(c => this.isTopFace(c.q)), inReach = cands.filter(c => c.q.y >= goal);
    const pool = top.length ? top : inReach.length ? inReach : cands;
    for (const c of pool) if (!best || (pool === cands ? c.q.y > best.q.y : c.q.y < best.q.y)) best = c;
    if (!best) return false;
    this.release(i, true);
    this.pinAt(i, best.q, best.dist);
    return true;
  }
  // Climbing DOWN: the hand slides down the wall / line / ladder (follows its surface); at the end of the wall it lets go
  slideDown(i, dy) {
    const h = this.hands[i], f = this.facing, S = this.k, y = h.pin.y + dy, rp = h.pin.rope;
    if (rp) {   // on a rope: slide along the rope itself (it may be swinging, a straight-down search would lose it); the end of the rope stops us
      const pts = rp.r.pts, N = pts.length - 1;
      let seg = rp.i, u = rp.u + dy / rp.r.seg;
      while (u > 1 && seg < N - 1) { u -= 1; seg++; }
      u = Math.min(u, 1);
      const a = pts[seg], b = pts[seg + 1];
      h.pin.x = a.x + (b.x - a.x) * u; h.pin.y = a.y + (b.y - a.y) * u;
      rp.i = seg; rp.u = u; rp.lx = h.pin.x; rp.ly = h.pin.y;
      return true;
    }
    for (let ox = -6 * S; ox <= 12 * S; ox += 1) {
      const p0 = { x: h.pin.x + f * ox, y };
      if (!this.solid(p0)) continue;
      const q = { x: p0.x, y };
      for (let n = 0; n < 30 && this.solid(q); n++) q.x -= f;
      if (this.solid(q) || Math.abs(q.x - h.pin.x) > 8 * S) return false;
      h.pin.x = q.x; h.pin.y = y;   // (the constraint's pointB is this very object)
      return true;
    }
    return false;
  }
  // Is this grip on the underside of something (ceiling)? Solid above and to both sides above it.
  // (A wall face has free space on one side, so it does not count.)
  isCeiling(q) {
    const S = this.k, y = q.y - 4 * S;
    return this.floor({ x: q.x, y }) && this.floor({ x: q.x - 5 * S, y }) && this.floor({ x: q.x + 5 * S, y });
  }
  // Would reaching from the shoulder up to grip q mean reaching THROUGH something (e.g. from below
  // through a thin line to its top face)? Checks the column straight above the shoulder.
  throughSolid(sh, q) {
    const S = this.k, top = q.y + 3 * S;
    if (top >= sh.y) return false;
    for (let y = sh.y - 3 * S; y >= top; y -= 3) if (this.floor({ x: sh.x, y })) return true;
    return false;
  }
  // Shortest allowed arm length for the grip of hand i at point q. Hanging under a ceiling the torso
  // reaches 11*S above the shoulder, so the shoulder must stay at least ~15*S BELOW the surface -
  // whatever the sideways offset of the grip (two grips left and right of the body would otherwise
  // pull the torso up INTO the line, and the physics then jitters / flings the figure).
  minLen(q, i) {
    const S = this.k;
    if (!this.isCeiling(q)) {
      const onLadder = [[-4, 0], [4, 0], [0, -4], [0, 4]].some(([dx, dy]) => Query.point(this.solids, { x: q.x + dx, y: q.y + dy }).some(b => b.label === "ladder"));
      return (this.isTopFace(q) || onLadder ? 6 : 11) * S;   // on a wall the torso (half width 10*S) must stay outside it
    }   // on a wall the torso (half width 10*S) must stay outside it
    return Math.min(this.REACH, Math.hypot(this.sh(i).x - q.x, 15 * S));
  }
  // Is this grip on the TOP face of something (free space above, solid just below)?
  isTopFace(q) {
    const S = this.k;
    return this.floor({ x: q.x, y: q.y + 4 * S }) && !this.floor({ x: q.x, y: q.y - 5 * S });
  }
  // Monkey bars: move the rear hand forward along the surface (ahead in direction d = +1/-1)
  traverseStep(i, d, fast = false) {
    const h = this.hands[i], sh = this.sh(i), S = this.k;
    const RE = this.REACH * (fast ? 1.3 : 1), ahead = (fast ? 3 : 5) * S;   // fast: reaches further per grip
    const dirs = [[d * 0.25, -1], [d * 0.6, -0.8], [d * 0.9, -0.45], [d, -0.1], [d * 0.9, 0.3]];
    let best = null;
    for (const [dx, dy] of dirs) {
      for (const r of [RE + 4 * S, RE - 2 * S, this.REACH - 2 * S, 24 * S, 14 * S]) {
        const p0 = { x: sh.x + dx * r, y: sh.y + dy * r };
        if (!this.solid(p0)) continue;
        const toSh = Vector.normalise(Vector.sub(sh, p0));
        const q = { x: p0.x, y: p0.y };
        for (let n = 0; n < 60 && this.solid(q); n++) { q.x += toSh.x; q.y += toSh.y; }
        if (this.solid(q)) continue;
        const dist = Vector.magnitude(Vector.sub(q, sh));
        if (dist > RE + 6 * S || d * q.x < d * h.pin.x + ahead || this.throughSolid(sh, q)) continue;
        if (!best || d * q.x > d * best.q.x) best = { q, dist };
      }
    }
    if (!best) return false;
    this.release(i, true);
    this.pinAt(i, best.q, best.dist);
    return true;
  }
  release(i, quiet = false) {
    const h = this.hands[i];
    if (h.pin && !quiet) this.snd("release");
    if (h.con) Composite.remove(this.engine.world, h.con);
    h.con = null; h.pin = null;
  }
  releaseAll() { if (this.hands) { this.release(0); this.release(1); } }

  // Turning around: mirror the pose around the body axis and swap left/right,
  // so the arm/leg that was in front is now behind (instead of swinging through the body).
  mirrorPose() {
    this.snd("turn");
    const cx = this.w(this.loc.hip).x;
    const flip = o => { const vx = o.x - o.px; o.x = 2 * cx - o.x; o.px = o.x - vx; }; // keep the world velocity
    const swap = a => { [a[0], a[1]] = [a[1], a[0]]; };
    this.feet.forEach(flip); swap(this.feet);
    this.phase += Math.PI;
    if (!this.hands[0].pin && !this.hands[1].pin) { this.hands.forEach(flip); swap(this.hands); }
  }

  // ---------- idle emotes ----------
  startEmote() {
    const all = [["scratch", 190], ["wave", 150], ["stretch", 170], ["hop", 80], ["dance", 220], ["look", 200], ["stomp", 150], ["turn", 210]];
    const pool = all.filter(e => e[0] !== this.lastEmote);
    const [name, dur] = pool[Math.floor(Math.random() * pool.length)];
    this.emote = { name, dur, t: 0 }; this.lastEmote = name;
    if (name === "stretch") this.snd("yawn");
  }
  celebrate(dur) {   // arrived at the goal: cheer with both arms up and hop around (locks the controls until it is over)
    this.emote = { name: "cheer", dur, t: 0, wake: true }; this.lastEmote = "cheer"; this.idleT = 0;
  }
  // where a hand should go during the current emote (null = normal idle arm)
  emoteHand(i, sh) {
    const S = this.k, f = this.facing, side = i ? 1 : -1, t = this.emote.t, front = i === (f > 0 ? 1 : 0);
    switch (this.emote.name) {
      case "scratch": {                         // scratch the head
        if (!front) return null;
        const hd = this.w(this.loc.head);
        return { x: hd.x + f * 9 * S + Math.sin(t * 0.6) * 4 * S, y: hd.y - 3 * S + Math.cos(t * 0.5) * 3 * S, k: 0.4 };
      }
      case "wave":
        return front ? { x: sh.x + f * 8 * S + Math.sin(t * 0.5) * 10 * S, y: sh.y - 29 * S, k: 0.35 } : null;
      case "yawn": {                            // hand in front of the mouth
        if (!front) return null;
        const hd = this.w(this.loc.head);
        return { x: hd.x + f * 7 * S, y: hd.y + 9 * S, k: 0.25 };
      }
      case "stomp": return { x: sh.x + side * 9 * S, y: sh.y + 22 * S, k: 0.2 };   // arms hang stiffly
      case "stretch": return { x: sh.x + side * 7 * S, y: sh.y - 30 * S, k: 0.2 };
      case "hop": return { x: sh.x + side * 12 * S, y: sh.y - 26 * S, k: 0.3 };
      case "cheer": {   // both arms up, pumping
        const ph = t * 0.35 + i * 1.3;
        return { x: sh.x + side * (12 + Math.sin(ph) * 4) * S, y: sh.y - 30 * S - Math.abs(Math.sin(ph)) * 9 * S, k: 0.3 };
      }
      case "dance": {
        const ph = t * 0.22 + i * Math.PI;
        return { x: sh.x + side * (10 + Math.sin(ph) * 6) * S, y: sh.y - 8 * S - Math.sin(ph) * 22 * S, k: 0.35 };
      }
    }
    return null;
  }

  // ---------- action button (RT): crouch, grab a marble, let go ----------
  carryR(c) { return c.circleRadius || (c.bounds.max.x - c.bounds.min.x) / 2; }
  frontHand() { return this.hands[this.facing > 0 ? 1 : 0]; }
  dropCarry() {
    const c = this.carry; this.carry = null;
    c.collisionFilter.mask = this.carryMask === undefined ? 0xFFFFFFFF : this.carryMask;
    Body.setStatic(c, false);
    return c;
  }
  // B tap: crouch, reach for the nearest marble, grab it and stand up again holding it. B tap again: let go.
  pickStep(inp, pins) {
    const S = this.k, press = !!inp.pick && !this.pickPrev;
    this.pickPrev = !!inp.pick;
    const blowPress = !!inp.blow && !this.blowPrev; this.blowPrev = !!inp.blow;
    if (blowPress && !this.locked() && !this.seat) {   // RB: use the carried item
      if (this.horn) this.toot(inp);   // play the trumpet
      else if (this.brolly) { this.brollyOpen = !this.brollyOpen; this.snd("grab"); }   // umbrella: open / close
      else if (this.torch) { this.torchOn = !this.torchOn; this.snd("grab"); }   // flashlight: on / off
      else if (this.chuteWorn && !this.grounded && !pins) { this.chuteOpen = !this.chuteOpen; this.snd("chute"); }   // parachute: open / cut away in mid-air
    }
    const ok = this.grounded && !pins && !this.locked();
    if (press && this.carry && !this.locked()) {   // second tap: let go - anywhere, also in mid-air or while hanging (the marble keeps the figure's speed)
      // let go / throw: the marble keeps the figure's speed and gets an extra push forward when we are moving or in the air
      const S2 = this.k, v = this.body.velocity, air = !this.grounded, f = this.facing;
      const c = this.dropCarry();
      if (c.label === "block") {   // a block is simply set down / dropped in front (so blocks can be stacked, also while jumping)
        Body.setPosition(c, { x: this.body.position.x + f * (this.carryR(c) + 11 * S2), y: c.position.y });
        Body.setVelocity(c, { x: v.x * 0.8 + f * (air ? 1.2 : 0), y: air ? v.y * 0.8 : 0 });
      } else {
        Body.setPosition(c, { x: c.position.x + f * 6 * S2, y: c.position.y });   // out of the body, so it does not hit the torso
        Body.setVelocity(c, { x: v.x * 1.5 + f * (air ? 4.5 : Math.abs(v.x) > 1 ? 1.5 : 0) * S2, y: v.y * 1.2 - (air ? 1.5 : 0) });
      }
      this.snd("release");
    } else if (press && ok && this.nearBed && this.nearBed()) {
      const bd = this.nearBed(); this.lieDown(bd); this.sleep.calm = false;   // B at the bed: lie down and sleep
    } else if (press && ok && this.nearPlane && this.nearPlane()) {
      this.boardPlane(this.nearPlane());   // RT at a parked biplane: climb in
    } else if (press && ok && this.nearSwitch && this.nearSwitch()) {
      this.useSwitch(); this.snd("grab");   // RT at a light switch: flip it
    } else if (press && ok && this.nearBoat && this.nearBoat()) {
      this.boardPlane(this.nearBoat());   // RT at a row boat: climb in (same seat logic; RT again gets you out)
    } else if (press && ok) {
      // only one thing can be carried (parachute OR trumpet): picking up another drops the old one right here, for anyone to take
      if (!this.chuteWorn && this.takeChute && this.takeChute()) { this.dropHeld("horn"); this.dropHeld("brolly"); this.dropHeld("torch"); this.chuteWorn = true; this.snd("grab"); }   // found a parachute: put it on
      else if (!this.horn && this.takeHorn && this.takeHorn()) { this.dropHeld("chute"); this.dropHeld("brolly"); this.dropHeld("torch"); this.horn = true; this.snd("grab"); }   // found a trumpet: pick it up (only one player can)
      else if (!this.brolly && this.takeBrolly && this.takeBrolly()) { this.dropHeld("chute"); this.dropHeld("horn"); this.dropHeld("torch"); this.brolly = true; this.brollyOpen = false; this.snd("grab"); }   // found an umbrella: pick it up
      else if (!this.torch && this.takeTorch && this.takeTorch()) { this.dropHeld("chute"); this.dropHeld("horn"); this.dropHeld("brolly"); this.torch = true; this.torchOn = false; this.snd("grab"); }   // found a flashlight: pick it up (RB switches it on / off)
      else if (this.torch) { this.dropHeld("torch"); this.snd("release"); }   // RT again: put the flashlight down
      else if (this.brolly) { this.dropHeld("brolly"); this.snd("release"); }   // RT again: put the umbrella down
      else if (this.horn) { this.dropHeld("horn"); this.snd("release"); }   // RT again: put the trumpet down (it lies here for anyone)
      else if (this.chuteWorn) { this.dropHeld("chute"); this.snd("release"); }   // RT again: take the parachute off and put it down
      else {
        const r = this.w(this.loc.ref);
        if (this.pickables && this.pickables().some(c => Math.abs(c.position.x - r.x) < 80 * S && Math.abs(c.position.y - r.y) < 70 * S)) this.pickT = 80;   // first tap: crouch and reach for a marble - only if one is really within reach
      }
    }
    if (!ok) this.pickT = 0;
    const reaching = this.pickT > 0;
    if (reaching) {
      this.pickT--;
      if (!this.carry && this.pickables) {
        const h = this.frontHand(), r = this.w(this.loc.ref);
        let best = null, bd = 1e9, inReach = false;
        for (const c of this.pickables()) {   // anything within grabbing distance wins (also the lower block of a stack); otherwise head for the nearest
          const d = Math.hypot(c.position.x - h.x, c.position.y - h.y), near = d < 13 * S + this.carryR(c);
          if (Math.abs(c.position.y - r.y) < 70 * S && ((near && !inReach) || (near === inReach && d < bd))) { bd = d; best = c; inReach = near; }
        }
        if (best && bd < 13 * S + this.carryR(best)) {
          this.carry = best; this.carryMask = best.collisionFilter.mask;
          best.collisionFilter.mask = 0;   // a carried marble must not collide with the figure (it would push it away)
          Body.setStatic(best, true); this.snd("grab"); this.pickT = 0;
        }
        else if (best && Math.abs(best.position.x - r.x) < 80 * S && Math.abs(best.position.x - r.x) > 14 * S) {
          inp.move.x = Math.sign(best.position.x - r.x) * 0.5;   // shuffle towards the marble while crouching
        }
      }
    }
    if (this.hornT > 0) this.hornT--;
    this.picking = this.pickT > 0 || !!this.carry;   // front hand reaches / holds
    this.crouch += ((this.pickT > 0 ? 1 : 0) - this.crouch) * 0.2;
    if (this.crouch < 0.02) this.crouch = 0;
  }
  // dying / a new level: whatever we carried is gone (the app puts it back where it belongs)
  loseHeld() { this.torch = false; this.torchOn = false; this.beam = null; this.brolly = false; this.brollyOpen = false; this.horn = false; this.hornT = 0; this.chuteWorn = false; this.chuteOpen = false; }
  // put the carried parachute / trumpet down at our feet (kind = what we are holding)
  dropHeld(kind) {
    if (kind === "horn" ? !this.horn : kind === "brolly" ? !this.brolly : kind === "torch" ? !this.torch : !this.chuteWorn) return;
    const r = this.w(this.loc.ref), gd = this.groundDist(r);
    if (kind === "horn") this.horn = false; else if (kind === "torch") { this.torch = false; this.torchOn = false; this.beam = null; } else if (kind === "brolly") { this.brolly = false; this.brollyOpen = false; } else { this.chuteWorn = false; this.chuteOpen = false; }
    if (this.dropItem) this.dropItem(kind, r.x + this.facing * 4 * this.k, r.y + (isFinite(gd) ? gd : this.STAND));
  }
  // trumpet: the right stick picks the note (up = higher); without it a little tune plays
  toot(inp) {
    const TUNE = [0, 4, 7, 4, 0, 2, 4, 2, 7, 9, 7, 4], SC = [0, 2, 4, 5, 7, 9, 11, 12];
    const semi = inp.hasAim && inp.aim ? SC[Math.max(0, Math.min(7, Math.round((0.5 - inp.aim.y * 0.5) * 7)))] : TUNE[this.hornI++ % TUNE.length];
    this.hornT = 32; this.snd("horn", 261.63 * Math.pow(2, semi / 12));
  }
  // where the front hand goes while B is held: to the nearest pickable thing, or (carrying) in front of the body
  pickHand(sh) {
    const S = this.k, f = this.facing;
    if (this.carry) return { x: sh.x + f * 15 * S, y: sh.y + 22 * S, k: 0.3 };
    let best = null, bd = 1e9;
    const lo = { x: sh.x + f * 18 * S, y: sh.y + 31 * S };   // crouched hand position: aim at what is nearest to it (not the top of a stack)
    if (this.pickables) for (const c of this.pickables()) {
      const d = Math.hypot(c.position.x - lo.x, c.position.y - lo.y);
      if (d < bd) { bd = d; best = c; }
    }
    if (best) bd = Math.hypot(best.position.x - sh.x, best.position.y - sh.y);
    if (best && bd < this.REACH * 1.5) return { x: best.position.x, y: best.position.y, k: 0.35 };
    return { x: sh.x + f * 18 * S, y: sh.y + 31 * S, k: 0.25 };   // reach down in front
  }

  // ---------- before the physics step ----------
  // Inputs are ignored while sleeping and during the wake-up yawn / stretch
  // ---------- biplane: sit in the cockpit (the app moves the plane; this keeps the figure in the seat) ----------
  boardPlane(pl) {
    this.releaseAll();
    this.crouch = 0; this.pickT = 0; this.picking = false; this.emote = null; this.chuteOpen = false;
    this.seat = { pl, inp: null, mask: this.body.parts.map(p => p.collisionFilter.mask) };
    this.body.parts.forEach(p => (p.collisionFilter.mask = 0));
    this.snd("grab");
  }
  leaveSeat(vx = 0, vy = 0) {
    const sp = this.seat; if (!sp) return;
    this.body.parts.forEach((p, i) => (p.collisionFilter.mask = sp.mask[i]));
    this.seat = null; this.jumpCd = 12; this.noGrab = 30; this.coyote = 0; this.idleT = 240;
    Body.setVelocity(this.body, { x: vx, y: vy });
  }
  seatUpdate(inp) {
    const sp = this.seat, pl = sp.pl, S = this.k;
    sp.inp = inp; this.lastFree = null; this.grounded = false; this.hanging = false; this.airborne = false; this.chuteOpen = false;
    const press = !!inp.pick && !this.pickPrev; this.pickPrev = !!inp.pick;
    const pos = pl.seatPos(S);
    this.facing = pos.dir;
    this.placeRef(pos.x, pos.y, 0);
    if (inp.jump || press) {   // A: jump out (also in mid-air - open the parachute with RB); RT: get out at any time (in flight the plane falls and comes back at its place)
      const air = !pl.onGround;
      this.leaveSeat(pl.vx * 0.9, inp.jump ? -7 * Math.sqrt(S) : air ? 0 : -2);
      this.snd(inp.jump ? "jump" : "grab", 0.7);
    }
  }
  locked() { return !!this.sleep || this.wakeQueue.length > 0 || !!(this.emote && this.emote.wake); }
  static neutral(inp) { return { ...inp, move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, hasAim: false, grabL: false, grabR: false, jump: false, run: false }; }
  // Lie in bed (bed = { x, y: floor level below the bed }) and snore until the user touches something.
  lieDown(bed) {
    this.respawn({ x: bed.x, y: bed.y - 60 * this.k });
    this.facing = 1;
    this.sleep = { phase: "sleep", t: 0, bed, mask: this.body.parts.map(p => p.collisionFilter.mask) };
    this.body.parts.forEach(p => (p.collisionFilter.mask = 0));
  }
  placeRef(x, y, ang) {
    const b = this.body;
    Body.setAngle(b, ang);
    const cur = this.w(this.loc.ref);
    Body.setPosition(b, { x: b.position.x + x - cur.x, y: b.position.y + y - cur.y });
    Body.setVelocity(b, { x: 0, y: 0 }); Body.setAngularVelocity(b, 0);
  }
  sleepUpdate(inp) {
    const s = this.sleep, S = this.k, bed = s.bed, WAKE = 70;
    s.t++; this.grounded = false; this.hanging = false; this.airborne = false;
    const lyingY = bed.y - 22 * S, standY = bed.y - this.STAND + 2 * S;
    if (s.phase === "sleep") {
      this.placeRef(bed.x, lyingY + Math.sin(s.t * 0.05) * 1.2 * S, -Math.PI / 2);   // breathing
      if (s.t % 150 === 30) this.snd("snore");
      const m = inp.move;
      const active = inp.padActive || (!inp.usingPad && inp.keyActive);
      if (!active) s.calm = true;   // after lying down by button press: wake only after everything was released once
      if (s.t > 30 && active && s.calm !== false) {   // wakes by moving the controller (or a key, if there is no controller); the mouse does not count
      s.phase = "wake"; s.t = 0; }
    } else {
      const u = Math.min(1, s.t / WAKE), e = u * u * (3 - 2 * u);
      // sit up first (angle), then rise
      const ua = Math.min(1, u * 1.4), ea = ua * ua * (3 - 2 * ua);
      this.placeRef(bed.x, lyingY + (standY - lyingY) * e - Math.sin(Math.PI * u) * 6 * S, -Math.PI / 2 * (1 - ea));
      if (s.t >= WAKE) {
        this.body.parts.forEach((p, i) => (p.collisionFilter.mask = s.mask[i]));
        this.placeRef(bed.x, standY, 0);
        // standing up inside a line / wall would make the physics shove the figure far away: pick the nearest free spot instead
        const hit = () => Query.collides(this.body, this.solids.filter(o => o !== this.carry)).length > 0;
        if (hit()) {
          search: for (let dy = 0; dy <= 60; dy += 3) for (const dx of [0, 6, -6, 12, -12, 20, -20, 30, -30]) {
            this.placeRef(bed.x + dx * S, standY - dy * S, 0);
            if (!hit()) break search;
          }
          if (hit()) this.placeRef(bed.x, standY, 0);   // nothing free nearby: stay put
        }
        this.sleep = null; this.idleT = 240;
        // no stretching routine any more: control is free right away; a short yawn plays only while the figure stands still
        this.emote = { name: "yawn", dur: 90, t: 0 }; this.lastEmote = "yawn"; this.snd("yawn");
      }
    }
  }
  update(inp0) {
    if (this.sleep) return this.sleepUpdate(inp0);
    if (this.seat) return this.seatUpdate(inp0);
    const inp = this.locked() ? Stickman.neutral(inp0) : inp0;
    // RT (inp.pick) is the universal action button: while hanging or in the air it grabs (both hands, like the old trigger);
    // standing it needs a longer hold (a short tap crouches / picks up / puts on the parachute, see pickStep)
    this.pickHold = inp.pick ? (this.pickHold || 0) + 1 : 0;
    if (inp.pick && !this.carry && (this.hands.some(h => h.pin) || !this.grounded || this.pickHold > 14)) {
      inp.grabL = inp.grabR = true;
      if (inp0 !== inp) inp0.grabL = inp0.grabR = true;
    }
    const b = this.body, mv = inp.move, S = this.k, sqS = Math.sqrt(S), vy0 = b.velocity.y;
    if (this.boostT > 0) this.boostT--;   // (trampoline launches may exceed the normal speed cap for a moment)
    this.fallVy = vy0;   // fall speed before this frame's ground handling zeroes it (trampolines read it)
    this.t++;
    if (this.jumpCd > 0) this.jumpCd--;
    if (inp.jump) this.jumpBuf = 8; else if (this.jumpBuf > 0) this.jumpBuf--;   // jump buffer: a press just before landing still counts
    // hanging on a wall / line / ladder (not under a ceiling): always face the thing we hold, stick sideways does not turn us
    const wallGrips = this.grounded ? [] : this.hands.map((h, i) => (h.pin && !this.isCeiling(h.pin) ? h.pin.x - this.sh(i).x : 0)).filter(dx => Math.abs(dx) > 3 * S);
    const wallHang = this.wallHang = wallGrips.length > 0;
    if (wallHang) {
      const f = Math.sign(wallGrips.reduce((a, b) => a + b, 0));
      if (f && f !== this.facing) { this.facing = f; this.mirrorPose(); }
    } else if (!this.grounded && this.hands.some(h => h.pin && !this.isCeiling(h.pin))) {
      // holding a rope / thin vertical grip (hand right at the shoulder line): keep facing it too, the stick cannot turn us away
    } else if (Math.abs(mv.x) > 0.2 && Math.sign(mv.x) !== this.facing) {
      this.facing = Math.sign(mv.x);
      this.mirrorPose();
    }

    // grab / release
    // While hanging and moving sideways, either trigger makes BOTH hands grip (needed to brachiate).
    // After jumping off, grabbing is blocked for a moment so the hands do not snap straight back.
    if (this.noGrab > 0) this.noGrab--;
    const sideways = this.hands.some(h => h.pin) && Math.abs(mv.x) > 0.4 && (inp.grabL || inp.grabR);
    if (this.needRelease && !inp.grabL && !inp.grabR) this.needRelease = false;   // after a respawn the grab button must be let go once before anything is gripped (no automatic climbing up a rope / string)
    const want = this.noGrab > 0 || this.needRelease ? [false, false] : [inp.grabL || sideways, inp.grabR || sideways];
    for (let i = 0; i < 2; i++) {
      if (want[i] && !this.hands[i].pin) this.tryGrab(i);
      if (!want[i] && this.hands[i].pin) this.release(i);
      const h = this.hands[i];
      if (h.pin && Vector.magnitude(Vector.sub(this.sh(i), h.pin)) > this.REACH + 30 * S) this.release(i);
    }
    // ground
    const ref = this.w(this.loc.ref);
    const gd = this.groundDist(ref);
    this.grounded = gd < this.STAND + 6 * S && this.jumpCd === 0;
    // landing thud (louder the harder we hit the ground)
    if (!this.grounded) this.airT++;
    else { if (this.airT > 8 && vy0 > 2) this.snd("land", clamp(vy0 / 10, 0.25, 1)); this.airT = 0; }
    // mantle finished: standing on top, so let go of grips that are below the shoulder
    if (this.grounded) for (let i = 0; i < 2; i++) {
      const h = this.hands[i];
      if (h.pin && h.pin.y > this.sh(i).y + 4 * S) this.release(i);
    }
    const pinned = this.hands.filter(h => h.pin);
    const pins = pinned.length;
    this.coyote = this.grounded ? 6 : Math.max(0, this.coyote - 1);
    this.hanging = pins > 0 && !this.grounded;

    // falling fast for a while -> scream until we land (thud) or grab something (gasp)
    const fastFall = !this.grounded && !pins && vy0 > 8 * sqS;
    this.fallT = fastFall ? this.fallT + 1 : this.grounded || pins ? 0 : this.fallT;
    if (fastFall && this.fallT === 10 && !this.screaming) { this.screaming = true; this.snd("scream"); }
    if (this.screaming) {
      if (this.grounded || pins) {
        this.screaming = false;
        this.snd("screamStop", this.grounded ? 1 : 0);
        this.snd(this.grounded ? "splat" : "gasp");
      } else this.snd("screamPitch", vy0 / sqS);
    }
    let vx = b.velocity.x, vy = b.velocity.y;

    // idle animations: after a few quiet seconds the figure plays a funny little emote
    const hopping = this.emote && this.emote.name === "hop";
    const still = (this.grounded || hopping) && !pins && Math.abs(mv.x) < 0.2 && Math.abs(mv.y) < 0.2 &&
      !inp.jump && !inp.grabL && !inp.grabR && !inp.hasAim && Math.abs(vx) < 0.4 * S;
    const waking = this.wakeQueue.length > 0 || !!(this.emote && this.emote.wake);
    if (!still && !waking) { this.idleT = 0; this.emote = null; }
    else {
      this.idleT++;
      if (!this.emote && this.wakeQueue.length) {   // wake-up routine: yawn, then stretch
        const [name, dur] = this.wakeQueue.shift();
        this.emote = { name, dur, t: 0, wake: true }; this.lastEmote = name;
        if (name === "yawn") this.snd("yawn"); else if (name === "stretch") this.snd("groan");
      } else if (!this.emote && this.idleT > 240) this.startEmote();
      else if (this.emote && ++this.emote.t >= this.emote.dur) { this.emote = null; this.idleT = 150; }
      const em = this.emote;
      if (em && em.name === "scratch" && em.t % 7 === 3) this.snd("scratch");
      if (em && em.name === "cheer" && em.t % 70 === 10) this.snd("yahoo", 0.8);
      if (em && em.name === "dance") { if (em.t % 14 === 0) this.snd("beat"); else if (em.t % 14 === 7) this.snd("hat"); }
      // look around: turn to the other side, look, turn back, look again
      if (this.emote && this.emote.name === "turn" && [35, 100, 150].includes(this.emote.t)) {
        this.facing = -this.facing; this.mirrorPose();
      }
    }

    this.pickStep(inp, pins);
    if (this.grounded) {
      this.airMul = 1;
      let dy = clamp((gd - this.STAND * (1 - 0.4 * this.crouch)) * 0.35, -8 * S, 8 * S);   // crouching: stand lower
      if (pins && dy > 0) dy = 0;              // don't suck downwards while holding on
      Body.setPosition(b, { x: b.position.x, y: b.position.y + dy });
      if (!pins || vy > 0) vy = Math.min(vy, 0);
      const run = inp.run && Math.abs(mv.x) > 0.3;
      const target = mv.x * (pins ? 1.6 : run && !this.crouch ? 6.1 : 3.4 * (1 - 0.5 * this.crouch)) * S;
      vx += (target - vx) * 0.22;
      const lean = clamp(vx * 0.03, -0.22, 0.22) + this.facing * 0.32 * this.crouch;
      Body.setAngle(b, wrap(b.angle) * (pins ? 0.8 : 0.75) + lean * (pins ? 0 : 0.25));
      Body.setAngularVelocity(b, 0);
    } else if (pins) {
      // Hanging: free pendulum, lightly damped; stick swings, up/down = reel in / let out
      if (wallHang) { Body.setAngle(b, wrap(b.angle) * 0.6); Body.setAngularVelocity(b, 0); }   // on a wall / line the body hangs upright (no tilting / flapping)
      else Body.setAngularVelocity(b, b.angularVelocity * 0.96 - wrap(b.angle) * 0.006);
      if (!wallHang) Body.applyForce(b, b.position, { x: mv.x * 0.00018 * (inp.run ? 1.8 : 1) * b.mass, y: 0 });   // (faster: the body keeps up with the hands)
      const sp = Math.hypot(b.velocity.x, b.velocity.y);
      if (--this.swingT <= 0 && sp > 2.5) { this.snd("swing", clamp(sp / 7, 0.3, 1)); this.swingT = 22; }
    } else {
      // Air: some steering, the figure slowly rights itself
      const am = this.airMul || 1;   // after a high trampoline launch: the longer flight carries further (more air speed and steering)
      const cap = Math.max(4.2 * S * am, Math.abs(vx));   // never slow down a running jump
      vx += mv.x * 0.07 * S * am; vx = clamp(vx, -cap, cap);
      Body.setAngularVelocity(b, b.angularVelocity * 0.95 - wrap(b.angle) * 0.004);
    }
    for (let i = 0; i < 2; i++) {
      const h = this.hands[i];
      // hanging under a ceiling line: pushing up must not pull the body/legs up (looks silly and twists the figure)
      if (!h.pin) continue;
      let dl = (this.isCeiling(h.pin) ? Math.max(0, mv.y) : mv.y) * (inp.run && mv.y < 0 ? 3.2 : 1.8) * S;   // (left stick pressed: reel in faster)
      if ((wallHang || h.pin.rope) && mv.y > 0.2 && !this.isCeiling(h.pin) && !this.grounded) {   // (a swinging rope hangs plumb under the hands, so it never counts as a "wall" - the rope path of slideDown handles it)   // going down a wall: slide the grips down, keep the arm length
        if (!this.slideDown(i, mv.y * 1.5 * S)) this.release(i);
        continue;
      }
      h.con.length = clamp(h.con.length + dl, this.minLen(h.pin, i), this.REACH);
    }
    if (this.climbCd > 0) this.climbCd--;
    const stale = pinned.some(h => !h.pin);   // a hand let go during this step (end of the wall while sliding down): skip the grip steps this frame
    if (!stale && pins && mv.y < -0.4 && this.climbCd === 0 && !pinned.some(h => this.isCeiling(h.pin))) {   // no pulling yourself up through a ceiling
      const i = pins === 2 ? (this.hands[0].pin.y > this.hands[1].pin.y ? 0 : 1) : this.hands.findIndex(h => h.pin);
      const fastUp = !!inp.run;   // left stick pressed = faster hand over hand upwards too (rope, vertical line, wall)
      if (this.hands[i].con.length <= (fastUp ? 18 : 12) * S && this.climbStep(i, fastUp)) { this.climbCd = fastUp ? 4 : 10; this.climbTgt = (this.climbTgt || 0) + Math.PI; }   // each pull = one leg step
    } else if (!stale && pins === 2 && this.hanging && Math.abs(mv.x) > 0.4 && (mv.y > -0.4 || pinned.some(h => this.isCeiling(h.pin))) && this.climbCd === 0) {
      // hanging with both hands + stick sideways = brachiate hand over hand (monkey bars)
      const d = Math.sign(mv.x), rear = this.hands[0].pin.x * d < this.hands[1].pin.x * d ? 0 : 1;
      const fast = !!inp.run;   // left stick pressed = faster hand over hand: shorter pause, longer reach, hands may swap if one cannot move on
      if (this.traverseStep(rear, d, fast) || (fast && this.traverseStep(1 - rear, d, fast))) { this.climbCd = fast ? 4 : 8;
        this.climbTgt = (this.climbTgt || 0) + Math.PI * 0.6; }
    }

    // mantle (press-up): hands are on a top surface and we are fully pulled in. Scripted like a real climb-up:
    // 1) pull until the chest is level with the surface, 2) lean forward over the edge and swing a foot up,
    // 3) push up with the hands and stand. The hands stay on their grips, the body does not collide meanwhile.
    const topGrips = pins && mv.y < -0.4 && this.climbCd === 0
      ? pinned.filter(h => h.con && h.con.length <= 9 * S && this.isTopFace(h.pin)) : [];
    if (topGrips.length) {
      const gx = topGrips.reduce((a, h) => a + h.pin.x, 0) / topGrips.length;
      const gy = topGrips.reduce((a, h) => a + h.pin.y, 0) / topGrips.length;
      // the surface must be wide enough to stand on, in the direction we are facing: on top of a thin (e.g. vertical)
      // line there is nothing to climb onto - the figure would end up on the other side of it
      const f0 = this.facing, standable = [6, 13].every(dx => this.floor({ x: gx + f0 * dx * S, y: gy + 4 * S }));
    if (standable) {
      const g = this.hands.map(h => (h.pin && topGrips.includes(h) ? { x: h.pin.x, y: h.pin.y } : { x: gx, y: gy }));
      const r0 = this.w(this.loc.ref);
      this.releaseAll();
      this.mantle = { gx, gy, g, f: this.facing, t: 0, N: 44, a0: b.angle, p0: { x: r0.x, y: r0.y }, mask: b.parts.map(p => p.collisionFilter.mask) };
      b.parts.forEach(p => (p.collisionFilter.mask = 0));
      this.jumpCd = 12; this.noGrab = 40; this.climbCd = 50; this.coyote = 0;
      this.snd("jumpoff", 0.4);
    }
    }
    if (this.mantle) {
      const m = this.mantle, f = m.f, u = ++m.t / m.N, ease = x => x * x * (3 - 2 * x);
      // waypoints for the torso centre (relative to the grips) and its lean
      const W = [
        { u: 0, x: m.p0.x, y: m.p0.y, a: 0 },
        { u: 0.38, x: m.gx - f * 4 * S, y: m.gy + 13 * S, a: 0 },          // chest at the edge, head above it
        { u: 0.72, x: m.gx + f * 9 * S, y: m.gy - 15 * S, a: f * 0.5 },    // leaning over the edge, foot is up
        { u: 1, x: m.gx + f * 13 * S, y: m.gy - 44 * S, a: 0 },            // standing
      ];
      let k = 1; while (k < W.length - 1 && u > W[k].u) k++;
      const A = W[k - 1], B = W[k], s = ease(clamp((u - A.u) / (B.u - A.u), 0, 1));
      const px = A.x + (B.x - A.x) * s, py = A.y + (B.y - A.y) * s, pa = A.a + (B.a - A.a) * s;
      // place the torso so that its centre is (px, py)
      const cur = this.w(this.loc.ref);
      Body.setPosition(b, { x: b.position.x + px - cur.x, y: b.position.y + py - cur.y });
      Body.setAngle(b, pa); Body.setAngularVelocity(b, 0);
      this.facing = f;
      vx = 0; vy = 0;
      if (m.t >= m.N) {
        b.parts.forEach((p, i) => (p.collisionFilter.mask = m.mask[i]));
        this.mantle = null; vx = f * 0.8 * S; vy = 0;
      }
    }

    // jump / jump off
    if (inp.jump) {
      if (pins) {
        this.releaseAll();
        vy = -7 * sqS; vx += mv.x * 4 * S; this.jumpCd = 10; this.coyote = 0; this.noGrab = 18; this.snd("jumpoff");
      }
    }
    if (this.jumpBuf > 0 && !pins) {
      if (this.coyote > 0) {
        this.jumpBuf = 0;
        // running jump: the faster you run, the higher and much farther you go
        const sprint = clamp((Math.abs(vx) / S - 3.4) / (6.1 - 3.4), 0, 1);
        vx *= 1 + 0.15 * sprint;
        vy = -9.2 * sqS * (1 + 0.1 * sprint); this.jumpCd = 12; this.coyote = 0; this.grounded = false;
        this.snd("jump", 0.75 + 0.35 * sprint);
        if (sprint > 0.6) this.snd("yahoo");   // long running jump: "Ya-hoo!"
      }
    }
    if (this.emote && this.emote.name === "cheer" && this.grounded && this.jumpCd === 0 && this.emote.t % 45 === 12) {
      vy = -6.2 * sqS; this.jumpCd = 8; this.coyote = 0; this.snd("jump", 0.5);   // victory hops
    }
    if (this.emote && this.emote.name === "hop" && this.grounded && this.jumpCd === 0 && (this.emote.t === 10 || this.emote.t === 45)) {
      vy = -5.5 * sqS; this.jumpCd = 8; this.coyote = 0;   // little hop in place
      this.snd("jump", 0.45);
    }
    if (this.chuteOpen) {
      if (this.grounded || pins || this.locked()) this.chuteOpen = false;
      else {   // glide: slow descent, gentle steering
        vy = Math.min(vy, 1.9 * sqS);
        vx += (mv.x * 3.8 * S - vx) * 0.05;
      }
    }
    this.chuteSway += ((this.chuteOpen ? -vx / S * 0.04 : 0) - this.chuteSway) * 0.1;
    if (pins) { const sp = Math.hypot(vx, vy), cap = 12 + 6 * S; if (sp > cap) { vx *= cap / sp; vy *= cap / sp; } }   // a re-grip must never snap the body away
    vx = clamp(vx, -14 * S - 6, 14 * S + 6); vy = Math.max(vy, -(this.boostT > 0 ? 24 * sqS : 12 * sqS + 4));   // safety cap: never launch like a rocket
    Body.setVelocity(b, { x: vx, y: vy });
    this.airborne = !this.grounded;
  }

  // ---------- after the physics step: hands & feet ----------
  // vertical offset of hand i along the string while pulling it down: grab high, pull down, let go (hands alternate)
  pullOff(i) {
    const u = (this.pull.t / (2 * Math.PI) + i * 0.5) % 1, S = this.k;
    return (u < 0.6 ? 16 - 32 * u / 0.6 : -16 + 32 * (u - 0.6) / 0.4) * S;
  }
  // Long fine hair (player 2): thin Verlet strands hanging from the head
  stepHair() {
    const S = this.k, head = this.w(this.loc.head), N = 9, M = 9, L = 5 * S;
    const roots = [];
    for (let k = 0; k < N; k++) {
      const a = -Math.PI / 2 + (k - (N - 1) / 2) * 0.42 + this.body.angle;   // spread over the top / back of the head
      roots.push({ x: head.x + Math.cos(a) * 9 * S, y: head.y + Math.sin(a) * 9 * S });
    }
    if (!this.hairPts || Math.hypot(this.hairPts[0][0].x - roots[0].x, this.hairPts[0][0].y - roots[0].y) > 60 * S) {
      this.hairPts = roots.map(r => Array.from({ length: M }, (_, j) => ({ x: r.x, y: r.y + j * L, px: r.x, py: r.y + j * L })));
    }
    this.hairPts.forEach((st, k) => {
      st[0].x = st[0].px = roots[k].x; st[0].y = st[0].py = roots[k].y;
      for (let j = 1; j < M; j++) {
        const p = st[j], vx = (p.x - p.px) * 0.96, vy = (p.y - p.py) * 0.96;
        p.px = p.x; p.py = p.y; p.x += vx; p.y += vy + 0.4 * S;
      }
      for (let it = 0; it < 4; it++) for (let j = 1; j < M; j++) {
        const a = st[j - 1], p = st[j], dx = p.x - a.x, dy = p.y - a.y, d = Math.hypot(dx, dy) || 1;
        const e = (d - L) / d;
        if (j === 1) { p.x -= dx * e; p.y -= dy * e; } else { a.x += dx * e * 0.5; a.y += dy * e * 0.5; p.x -= dx * e * 0.5; p.y -= dy * e * 0.5; }
      }
    });
  }
  // the trumpet: at the mouth while playing (with a rising note), otherwise held loosely in the front hand
  drawHorn(ctx, head) {
    const S = this.k, f = this.facing, playing = this.hornT > 0;
    let x, y, a;
    if (playing) { x = head.x + f * 8 * S; y = head.y + 6 * S; a = -0.3; } else { const h = this.frontHand(); x = h.x; y = h.y; a = 1.1; }
    ctx.save(); ctx.translate(x, y); ctx.scale(f * S, S); ctx.rotate(a);
    ctx.lineWidth = 2.4 / Math.sqrt(S); ctx.shadowBlur = 6;
    ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(24, 0); ctx.stroke();                 // mouthpiece + tube
    ctx.beginPath(); ctx.ellipse(13, 5.5, 7, 4.5, 0, 0, Math.PI * 2); ctx.stroke();      // the coil
    ctx.fillStyle = "#000"; ctx.beginPath(); ctx.moveTo(24, -2); ctx.lineTo(36, -9); ctx.lineTo(36, 9); ctx.lineTo(24, 2); ctx.closePath(); ctx.fill(); ctx.stroke();   // bell
    ctx.restore();
    if (playing) {
      const p = 1 - this.hornT / 32;
      ctx.save(); ctx.fillStyle = "#fff"; ctx.shadowBlur = 0; ctx.globalAlpha = 1 - p; ctx.font = `bold ${16 * S}px sans-serif`; ctx.textAlign = "center";
      ctx.fillText(p < 0.5 ? "♪" : "♫", x + f * (38 * S + p * 36 * S), y - 6 * S - p * 34 * S); ctx.restore();
    }
  }
  // the umbrella: closed it hangs from the front hand like a walking stick, open its canopy is held over the head
  // the flashlight: held in the front hand, pointing along the beam (torchAng is set by the app from the right stick / facing)
  drawTorch(ctx) {
    const S = this.k, h = this.frontHand(), a = this.torchAng !== undefined ? this.torchAng : (this.facing > 0 ? 0 : Math.PI);
    ctx.save(); ctx.translate(h.x, h.y); ctx.rotate(a); ctx.scale(S, S);
    ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000"; ctx.lineWidth = 2.4 / Math.sqrt(S); ctx.lineJoin = ctx.lineCap = "round"; ctx.shadowColor = "#fff"; ctx.shadowBlur = this.torchOn ? 10 : 5;
    ctx.beginPath(); ctx.roundRect(-6, -3.5, 20, 7, 2); ctx.fill(); ctx.stroke();                                   // handle
    ctx.beginPath(); ctx.moveTo(14, -3.5); ctx.lineTo(21, -6.5); ctx.lineTo(21, 6.5); ctx.lineTo(14, 3.5); ctx.closePath(); ctx.fill(); ctx.stroke();   // lamp head
    if (this.torchOn) { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(21, 0, 2, 5.5, 0, 0, 7); ctx.fill(); }   // lit lens
    ctx.restore();
  }
  drawBrolly(ctx, head) {
    const S = this.k, f = this.facing, h = this.frontHand();
    ctx.save(); ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000"; ctx.lineWidth = 2.4 / Math.sqrt(S); ctx.lineCap = ctx.lineJoin = "round"; ctx.shadowBlur = 6;
    if (this.brollyOpen) {
      const bx = h.x, by = h.y - 36 * S, W = 31 * S, H = 24 * S;   // the canopy sits well above the head, the pole runs from the hand up into it
      ctx.beginPath(); ctx.moveTo(bx, h.y + 6 * S); ctx.lineTo(bx, by - H - 3 * S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - W, by);
      ctx.bezierCurveTo(bx - W, by - H * 1.1, bx - W * 0.4, by - H * 1.15, bx, by - H);
      ctx.bezierCurveTo(bx + W * 0.4, by - H * 1.15, bx + W, by - H * 1.1, bx + W, by);
      for (let k = 0; k < 3; k++) { const x1 = bx + W - (k + 1) * (2 * W / 3); ctx.quadraticCurveTo(x1 + W / 3, by + 7 * S, x1, by); }   // scalloped rim
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.translate(h.x, h.y); ctx.rotate(f * 0.35);
      ctx.beginPath(); ctx.moveTo(0, 6 * S); ctx.lineTo(0, -34 * S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 6 * S); ctx.arc(-4 * S, 6 * S, 4 * S, 0, Math.PI); ctx.stroke();       // the hook handle
      ctx.beginPath(); ctx.moveTo(-5 * S, -14 * S); ctx.lineTo(0, -40 * S); ctx.lineTo(5 * S, -14 * S); ctx.closePath(); ctx.fill(); ctx.stroke();   // the furled canopy
    }
    ctx.restore();
  }
  drawHair(ctx) {
    if (!this.hairPts) return;
    ctx.save(); ctx.lineWidth = 1.3 * Math.pow(this.k, 0.7); ctx.shadowBlur = 3;
    for (const st of this.hairPts) {
      ctx.beginPath(); ctx.moveTo(st[0].x, st[0].y);
      for (let j = 1; j < st.length; j++) ctx.lineTo(st[j].x, st[j].y);
      ctx.stroke();
    }
    ctx.restore();
  }
  limbs(inp0) {
    if (this.hair) this.stepHair();
    const inp = this.locked() ? Stickman.neutral(inp0) : inp0;
    const b = this.body, S = this.k;
    if (this.wallHang && !this.grounded) Body.setAngle(b, wrap(b.angle) * 0.5);   // constraints must not tilt the body while climbing a wall
    const vxs = b.velocity.x;
    const aimDir = i => {
      let d = null;
      if (inp.hasAim) d = { x: inp.aim.x, y: inp.aim.y };
      else if (!inp.usingPad && (inp.grabL || inp.grabR)) {
        const sh = this.sh(i);
        d = { x: inp.mouse.x - sh.x, y: inp.mouse.y - sh.y };
      } else if (inp.grabL || inp.grabR) d = { x: this.facing * 0.6, y: -1 };
      if (!d) return null;
      d = Vector.normalise(d);
      return Vector.rotate(d, (i ? 1 : -1) * 0.12);
    };

    // hands
    for (let i = 0; i < 2; i++) {
      const h = this.hands[i], sh = this.sh(i), side = i ? 1 : -1;
      if (h.pin) {
        h.x = h.px = h.pin.x; h.y = h.py = h.pin.y;
        if (h.pin.onStr && this.pull && this.climbCd === 0) {   // pulling a string down: hands alternately grab high, pull down, let go
          const off = this.pullOff(i);   // big hand-over-hand strokes
          h.x = h.px = h.pin.x + this.pull.ux * off; h.y = h.py = h.pin.y + this.pull.uy * off;
          const sh = this.sh(i), dx = h.x - sh.x, dy = h.y - sh.y, dd = Math.hypot(dx, dy);
          if (dd > this.REACH) { h.x = h.px = sh.x + dx / dd * this.REACH; h.y = h.py = sh.y + dy / dd * this.REACH; }
        }
        continue;
      }
      if (this.mantle && this.mantle.t < this.mantle.N * 0.9) { const g = this.mantle.g[i]; h.x = h.px = g.x; h.y = h.py = g.y; continue; }
      const vx = (h.x - h.px) * 0.88, vy = (h.y - h.py) * 0.88;
      h.px = h.x; h.py = h.y; h.x += vx; h.y += vy + 0.28 * S;
      const oh = this.hands[1 - i];
      if (this.pull && oh.pin && oh.pin.onStr && this.climbCd === 0) {   // only one hand holds the string: the other one pulls along beside it
        const off = this.pullOff(i);
        h.x += (oh.pin.x + this.pull.ux * off + side * 5 * S - h.x) * 0.5; h.y += (oh.pin.y + this.pull.uy * off - h.y) * 0.5;
        const dx = h.x - sh.x, dy = h.y - sh.y, d = Math.hypot(dx, dy);
        if (d > this.REACH) { h.x = sh.x + dx / d * this.REACH; h.y = sh.y + dy / d * this.REACH; }
        continue;
      }
      const dir = aimDir(i);
      let tx, ty, k;
      const eh = this.emote && !dir ? this.emoteHand(i, sh) : null;
      if (this.picking && h === this.frontHand()) { const p = this.pickHand(sh); tx = p.x; ty = p.y; k = p.k; }
      else if (this.seat) { tx = sh.x + this.facing * 17 * S; ty = sh.y + 15 * S; k = 0.4; }   // hands on the stick
      else if (this.chuteOpen) { tx = sh.x + side * 10 * S; ty = sh.y - 22 * S; k = 0.25; }
      else if (this.brolly && this.brollyOpen && h === this.frontHand()) { tx = sh.x + this.facing * 5 * S; ty = sh.y - 14 * S; k = 0.3; }   // the umbrella is held up over the head
      else if (eh) { tx = eh.x; ty = eh.y; k = eh.k; }
      else if (dir) { tx = sh.x + dir.x * this.REACH; ty = sh.y + dir.y * this.REACH; k = 0.3; }
      else {
        const sway = Math.sin(this.phase + i * Math.PI) * clamp(Math.abs(vxs) * 3, 0, 16 * S);
        tx = sh.x + side * 3 * S + sway; ty = sh.y + 31 * S; k = 0.1;
        if (this.sleep) { const o = Vector.rotate({ x: side * 3 * S, y: 31 * S }, b.angle); tx = sh.x + o.x; ty = sh.y + o.y; k = 0.3; }   // lying: arms along the body
      }
      h.x += (tx - h.x) * k; h.y += (ty - h.y) * k;
      const dx = h.x - sh.x, dy = h.y - sh.y, d = Math.hypot(dx, dy);
      if (d > this.REACH) { h.x = sh.x + dx / d * this.REACH; h.y = sh.y + dy / d * this.REACH; }
    }

    const en = this.emote ? this.emote.name : "";
    this.look = (en === "look" || en === "turn") ? Math.sin(this.emote.t * 0.09) * 2.2 : this.look * 0.8;
    // feet
    const hip = this.w(this.loc.hip);
    if (this.grounded) this.phase += vxs * 0.085 / S;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i];
      if (this.grounded && !this.mantle) {
        const ph = this.phase + i * Math.PI;
        const amp = clamp(Math.abs(vxs) * 4.5, 0, 26 * S);
        const tx = hip.x + Math.sin(ph) * amp + (i ? 6 : -6) * S * (amp < 2 ? 1 : 0.3);
        const sy = this.surfaceY(tx, hip.y + 4 * S);
        const lift = amp > 1 ? Math.max(0, Math.cos(ph)) * Math.min(14 * S, amp * 0.7) : 0;
        const cph = Math.cos(ph);
        const up = amp > 1.5 && cph > 0.3;            // foot is in the air
        if (this.stepUp[i] && !up && cph <= 0.3) this.snd("step", clamp(Math.abs(vxs) / (5 * S), 0.35, 1.2));
        this.stepUp[i] = up;
        const sUp = en === "stomp" && Math.sin(this.emote.t * 0.42 + i * Math.PI) > 0.15;
        if (this.stompUp[i] && !sUp) this.snd("stomp");
        this.stompUp[i] = sUp;
        const stomp = en === "stomp" ? Math.max(0, Math.sin(this.emote.t * 0.42 + i * Math.PI)) * 11 * S : 0;  // lift, then stamp down
        const tap = en === "dance" ? Math.max(0, Math.sin(this.emote.t * 0.22 + i * Math.PI)) * 6 * S : 0;  // foot tapping
        const ty = (sy === null ? hip.y + (this.STAND - 14 * S) : sy) - lift - tap - stomp;
        f.x += (tx - f.x) * 0.55; f.y += (ty - f.y) * 0.55;
        f.px = f.x; f.py = f.y;
      } else {
        this.stepUp[i] = false; this.stompUp[i] = false;
        const vx = (f.x - f.px) * 0.93, vy = (f.y - f.py) * 0.93;
        f.px = f.x; f.py = f.y; f.x += vx; f.y += vy + 0.3 * S;
        let tx = hip.x + (i ? 5 : -5) * S, ty = hip.y + 30 * S, kf = 0.04;
        if (this.sleep) { const o = Vector.rotate({ x: (i ? 5 : -5) * S, y: 30 * S }, b.angle); tx = hip.x + o.x; ty = hip.y + o.y; kf = 0.4; }
        if (this.seat) { tx = hip.x + this.facing * (15 + i * 5) * S; ty = hip.y + 11 * S; kf = 0.5; }   // sitting: legs forward
        // hanging: under a ceiling the legs simply dangle; climbing up a wall / vertical line they help a little (alternating knee)
        if (this.hanging && !this.mantle && this.hands.some(h => h.pin && !this.isCeiling(h.pin))) {
          // calm: the leg cycle is driven by the real upward speed of the body (no pulses), feet only lift, they never push sideways
          const vyc = this.body.velocity.y;
          this.climbPh = (this.climbPh || 0) + Math.max(0, -vyc) * 0.1 / S;
          const up = Math.max(0, Math.sin(this.climbPh + i * Math.PI));
          const sw = this.climbSw = (this.climbSw || 0) + ((vyc < -0.25 ? 1 : 0) - (this.climbSw || 0)) * 0.06;
          ty -= (1 + 7 * up) * S * sw;
          kf = 0.12;
        }
        f.x += (tx - f.x) * kf; f.y += (ty - f.y) * kf;
        if (this.mantle) {   // swing the leading foot up onto the surface first, then the other one
          const m = this.mantle, u = m.t / m.N, lead = i === (m.f > 0 ? 1 : 0);
          const from = lead ? 0.3 : 0.55;
          if (u > from) {
            const tx2 = m.gx + m.f * (lead ? 12 : 3) * S, ty2 = m.gy - 1;
            f.x += (tx2 - f.x) * 0.3; f.y += (ty2 - f.y) * 0.3; f.px = f.x; f.py = f.y;
          }
        }
        const dx = f.x - hip.x, dy = f.y - hip.y, d = Math.hypot(dx, dy);
        const max = this.LEG * 2 - S;
        if (d > max) { f.x = hip.x + dx / d * max; f.y = hip.y + dy / d * max; }
      }
    }
    if (this.carry) {   // the carried marble sits in the front hand
      const h = this.frontHand();
      const cr = this.carry.label === "block" ? this.carryR(this.carry) : 0;   // a block is held in front of the chest
      Body.setPosition(this.carry, { x: h.x + this.facing * cr * 0.6, y: h.y - 2 * S - cr * 0.3 });
    }
  }

  // ---------- Drawing ----------
  draw(ctx) {
    const b = this.body, f = this.facing, S = this.k;
    const hip = this.w(this.loc.hip), neck = this.w(this.loc.neck), head = this.w(this.loc.head);
    ctx.save();
    ctx.strokeStyle = "#fff"; ctx.fillStyle = "#fff";
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(255,255,255,.55)"; ctx.shadowBlur = 14;
    ctx.lineWidth = 5.5 * Math.pow(S, 0.7);

    // legs
    for (const ft of this.feet) {
      const knee = ik(hip, ft, this.LEG, this.LEG, p => f * (p.x - hip.x));
      ctx.beginPath(); ctx.moveTo(hip.x, hip.y); ctx.lineTo(knee.x, knee.y); ctx.lineTo(ft.x, ft.y);
      ctx.lineTo(ft.x + f * 6 * S, ft.y); ctx.stroke();
    }
    // torso
    ctx.beginPath(); ctx.moveTo(neck.x, neck.y); ctx.lineTo(hip.x, hip.y); ctx.stroke();
    // arms
    for (let i = 0; i < 2; i++) {
      const sh = this.sh(i), h = this.hands[i], side = i ? 1 : -1;
      const el = ik(sh, h, this.ARM, this.ARM, p => side * (p.x - sh.x) * 0.5 + (p.y - sh.y) * 0.5);
      ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(el.x, el.y); ctx.lineTo(h.x, h.y); ctx.stroke();
      if (h.pin) { ctx.beginPath(); ctx.arc(h.x, h.y, 3.5 * S, 0, 7); ctx.fill(); }
    }
    if (this.horn) this.drawHorn(ctx, head);
    if (this.brolly) this.drawBrolly(ctx, head);
    if (this.torch) this.drawTorch(ctx);
    // parachute: backpack when worn, canopy when open
    if (this.chuteWorn) {
      ctx.save(); ctx.shadowBlur = 6;
      if (this.chuteOpen) {
        const cx = head.x + this.chuteSway * 40 * S, cy = head.y - 62 * S, w = 36 * S;
        ctx.lineWidth = 1.5 * S + 0.5; ctx.globalAlpha = 0.7;
        for (let i = 0; i < 2; i++) { const sh = this.sh(i); for (const px of [cx - w, cx + w]) { ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(px, cy); ctx.stroke(); } }
        ctx.globalAlpha = 0.9; ctx.fillStyle = "#000"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(cx - w, cy); ctx.quadraticCurveTo(cx, cy - 46 * S, cx + w, cy); ctx.quadraticCurveTo(cx, cy + 8 * S, cx - w, cy); ctx.fill(); ctx.stroke();
      } else {
        const mx = (neck.x + hip.x) / 2 - f * 6 * S, my = (neck.y + hip.y) / 2;
        ctx.fillStyle = "#000"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.rect(mx - 4 * S, my - 9 * S, 8 * S, 16 * S); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
    if (this.hair) this.drawHair(ctx);   // long fine hair (behind the head)
    // head
    const en = this.emote ? this.emote.name : "";
    ctx.translate(head.x, head.y); ctx.rotate(b.angle + (en === "look" ? this.look * 0.05 : 0)); ctx.scale(S, S);
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fillStyle = "#000"; ctx.fill();
    ctx.lineWidth = 4.5; ctx.stroke();
    ctx.shadowBlur = 0; ctx.fillStyle = "#fff";

    // face
    if (--this.nextBlink <= 0) { this.blink = 7; this.nextBlink = 120 + Math.random() * 200; }
    const yawning = en === "stretch" || en === "yawn";
    const eyeH = yawning || this.sleep ? 0.4 : this.blink > 0 ? (this.blink--, 0.5) : 2;
    for (const ex of [-3.2, 3.2]) {
      ctx.beginPath(); ctx.ellipse(f * 3.5 + ex + this.look, -1.5, 1.7, eyeH, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (yawning) ctx.ellipse(f * 4, 4.5, 2.6, 3.8, 0, 0, Math.PI * 2);                       // yawn
    else if (this.sleep) ctx.ellipse(f * 4, 4.5, 1.8, 1.1 + 0.9 * Math.abs(Math.sin(this.sleep.t * 0.05)), 0, 0, Math.PI * 2);   // snoring
    else if (en === "scratch") { ctx.moveTo(f * 4 - 2.5, 4); ctx.lineTo(f * 4 + 2.5, 4.5); }  // hmm...
    else if (this.airborne || this.hanging) ctx.ellipse(f * 4, 4.5, 1.8, 2.4, 0, 0, Math.PI * 2); // "oh!"
    else ctx.arc(f * 4, 2.5, 3.2, 0.15 * Math.PI, 0.85 * Math.PI);                          // smile
    ctx.stroke();
    ctx.restore();
  }
}
