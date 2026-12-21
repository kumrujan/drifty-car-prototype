/* Drifty Car — THROWAWAY A/B prototype — simulation core.
 * Pure and deterministic: fixed 60 Hz step, no DOM, no clock, no Math.random.
 * The same config + seed + input log always gives the same run (on the same JS engine).
 * Coordinates: metres, origin at the arena centre, +x right, +y down (screen space).
 * Heading 0 = facing up the screen; positive = clockwise (a right turn).
 */
(function (root) {
  'use strict';

  var HZ = 60;
  var DT = 1 / HZ;
  var VERSION = 'proto-0.4';
  var SIM_VERSION = 'sim-proto-0.4'; // bumped on any change that can change a replay

  // Every gameplay value lives here and can be overridden by config.json (remote config)
  // and, on the tuning link, by the slider panel. Keys follow Game Design's tuning table (rev 4).
  var DEFAULTS = {
    'run.end_mode': 'endless',          // 'timed60' (variant A) | 'endless' (variant B)
    'run.duration': 60,                 // s, variant A only
    'run.start_touch_steers': 0,        // 0 = the touch that starts a run only starts it; 1 = it also turns Right
    'arena.classic.width': 50,          // m, ellipse
    'arena.classic.height': 96,         // m, ellipse
    'start.y_frac': 0.70,               // start point: fraction of the half-height below the centre
    'speed.cap': 24,                    // m/s, variant A (fixed)
    'speed.cap_start': 20,              // m/s, variant B
    'speed.cap_rise': 0.25,             // m/s per s, variant B
    'speed.cap_ceiling': null,          // m/s, variant B; null (or 0) = no ceiling (02, 19 Dec)
    'speed.start': 20,                  // m/s (14 in 02's table v0; raised after Can's feel note 19 Dec)
    'speed.accel_straight': 6,          // m/s^2 while not sliding
    'speed.scrub_drift': 9,             // m/s^2 at full slide
    'speed.min': 10,                    // m/s, the car never stalls
    'drift.full_scrub_angle': 35,       // deg of slide at which scrub is full and acceleration is zero
    'car.turn_rate_max': 150,           // deg/s
    'car.steer_buildup': 0.12,          // s from 0 to full turn (and back on release)
    'car.grip_while_held': 0.22,        // s, slide lag while touching: higher = longer, wider slide
    'car.grip_recovery': 0.30,          // s for grip to come back after release (~95%)
    'car.max_hold': 0,                  // s a single touch can keep steering; after it the steering fades out. 0 = off
    'car.max_hold_fade': 0.3,           // s before the limit over which the steering eases off (visible, 02 §3.11)
    'speed.min_rise': 0,                // m/s per s the minimum speed rises (Endless only). 0 = off
    'car.length': 4.0,                  // m (true scale)
    'car.width': 2.0,                   // m
    'car.hitbox_scale': 0.85,           // capsule smaller than the sprite = forgiving
    'nearmiss.gap': 1.0,                // m from the wall, no contact
    'nearmiss.min_time': 0.3,           // s inside the gap to count
    'skid.min_angle': 5                 // deg of slide before skid marks are drawn (visual only)
  };

  // Slider panel metadata: [key, min, max, step]
  var TUNING = [
    ['run.duration', 20, 120, 1],
    ['speed.cap', 16, 34, 0.5],
    ['speed.cap_start', 12, 28, 0.5],
    ['speed.cap_rise', 0, 1, 0.01],
    ['speed.cap_ceiling', 0, 80, 0.5],   // 0 = no ceiling
    ['speed.start', 6, 22, 0.5],
    ['speed.accel_straight', 1, 14, 0.1],
    ['speed.scrub_drift', 0, 20, 0.1],
    ['speed.min', 4, 16, 0.5],
    ['drift.full_scrub_angle', 10, 70, 1],
    ['car.turn_rate_max', 60, 260, 1],
    ['car.steer_buildup', 0, 0.4, 0.01],
    ['car.grip_while_held', 0.02, 0.8, 0.01],
    ['car.grip_recovery', 0.05, 1.2, 0.01],
    ['car.hitbox_scale', 0.6, 1.0, 0.01],
    ['car.max_hold', 0, 4, 0.05],
    ['car.max_hold_fade', 0, 1, 0.05],
    ['speed.min_rise', 0, 1, 0.01],
    ['arena.classic.width', 30, 70, 1],
    ['arena.classic.height', 60, 120, 1],
    ['start.y_frac', 0, 0.9, 0.01],
    ['nearmiss.gap', 0.2, 2.5, 0.05],
    ['nearmiss.min_time', 0, 1, 0.05],
    ['run.start_touch_steers', 0, 1, 1]
  ];

  // Keys whose values must stay identical between client and any future server-side replay check.
  // (Everything that changes the physics or the end of a run.)
  var REPLAY_CRITICAL = DEFAULTS_KEYS_EXCEPT(['skid.min_angle']);
  function DEFAULTS_KEYS_EXCEPT(skip) {
    var out = [];
    for (var k in DEFAULTS) if (skip.indexOf(k) < 0) out.push(k);
    return out;
  }

  function mergeConfig() {
    var out = {};
    for (var k in DEFAULTS) out[k] = DEFAULTS[k];
    for (var i = 0; i < arguments.length; i++) {
      var src = arguments[i];
      if (!src) continue;
      for (var key in src) if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) out[key] = src[key];
    }
    return out;
  }

  function configHash(cfg) {
    // FNV-1a over the replay-critical keys, sorted. Identifies the exact rules a run was played with.
    var s = REPLAY_CRITICAL.slice().sort().map(function (k) { return k + '=' + cfg[k]; }).join(';');
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  // Seeded RNG (mulberry32). Classic arena physics uses no randomness; the seed is logged per run
  // and reserved for the Daily arena shape generator and anything random added later.
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }

  // Closest point on an ellipse (semi-axes a, b) to point (px, py). Fixed 3 iterations: deterministic.
  function closestOnEllipse(px, py, a, b) {
    var ax = Math.abs(px), ay = Math.abs(py);
    var tx = 0.70710678, ty = 0.70710678;
    for (var i = 0; i < 3; i++) {
      var x = a * tx, y = b * ty;
      var ex = (a * a - b * b) * tx * tx * tx / a;
      var ey = (b * b - a * a) * ty * ty * ty / b;
      var rx = x - ex, ry = y - ey;
      var qx = ax - ex, qy = ay - ey;
      var r = Math.sqrt(rx * rx + ry * ry), q = Math.sqrt(qx * qx + qy * qy) || 1e-9;
      tx = Math.min(1, Math.max(0, (qx * r / q + ex) / a));
      ty = Math.min(1, Math.max(0, (qy * r / q + ey) / b));
      var t = Math.sqrt(tx * tx + ty * ty) || 1;
      tx /= t; ty /= t;
    }
    return [px < 0 ? -a * tx : a * tx, py < 0 ? -b * ty : b * ty];
  }

  // Signed distance from a point to the wall: positive inside the arena.
  function wallDistance(px, py, a, b) {
    var c = closestOnEllipse(px, py, a, b);
    var dx = px - c[0], dy = py - c[1];
    var d = Math.sqrt(dx * dx + dy * dy);
    var inside = (px * px) / (a * a) + (py * py) / (b * b) < 1;
    return { d: inside ? d : -d, cx: c[0], cy: c[1] };
  }

  function createRun(cfgIn, seed) {
    var cfg = mergeConfig(cfgIn);
    var a = cfg['arena.classic.width'] / 2, b = cfg['arena.classic.height'] / 2;
    var timed = cfg['run.end_mode'] === 'timed60';
    var r = {
      version: VERSION,
      cfg: cfg,
      cfgHash: configHash(cfg),
      seed: seed >>> 0,
      mode: timed ? 'timed60' : 'endless',
      a: a, b: b,
      tick: 0,
      x: 0, y: b * cfg['start.y_frac'],
      heading: 0, velAngle: 0, slip: 0,
      speed: cfg['speed.start'],
      cap: timed ? cfg['speed.cap'] : cfg['speed.cap_start'],
      steer: 0,
      holdTicks: 0,
      rawHeld: false,
      ignoreTouch: !cfg['run.start_touch_steers'],  // the start touch doesn't steer unless configured
      curDir: 0,
      nextDir: 1,                                  // every run starts on Right
      turns: 0,
      distance: 0,
      clearance: Infinity,
      nearTime: 0, nearCounted: false, nearMisses: 0,
      over: false, endReason: null, contact: null,
      inputs: [],    // [tick, code]: 1 = touch down, 0 = touch up, 2 = ignore the next touch (resume after pause)
      events: []     // [tick, name] for feedback (near misses etc.)
    };
    r.clearance = clearance(r).clear;
    return r;
  }

  // Minimum clearance between the car's capsule hitbox and the wall.
  function clearance(r) {
    var c = r.cfg, s = c['car.hitbox_scale'];
    var rad = (c['car.width'] * s) / 2;
    var half = Math.max(0, (c['car.length'] * s) / 2 - rad);
    var fx = Math.sin(r.heading), fy = -Math.cos(r.heading);
    var n = half > 0 ? Math.max(3, Math.ceil((2 * half) / rad) + 1) : 1;
    var best = Infinity, bx = 0, by = 0;
    for (var i = 0; i < n; i++) {
      var o = n === 1 ? 0 : -half + (2 * half * i) / (n - 1);
      var w = wallDistance(r.x + fx * o, r.y + fy * o, r.a, r.b);
      var cl = w.d - rad;
      if (cl < best) { best = cl; bx = w.cx; by = w.cy; }
    }
    return { clear: best, cx: bx, cy: by };
  }

  // Ignore the next touch (used when resuming after the app was backgrounded). Logged for replay.
  function ignoreNextTouch(r) {
    r.ignoreTouch = true;
    r.inputs.push([r.tick, 2]);
  }

  // Advance one fixed step. heldIn = is any finger on the screen during this step.
  function step(r, heldIn) {
    if (r.over) return;
    var c = r.cfg;
    heldIn = !!heldIn;

    if (heldIn !== r.rawHeld) {
      r.inputs.push([r.tick, heldIn ? 1 : 0]);
      r.rawHeld = heldIn;
      if (heldIn) {
        r.holdTicks = 0;
        if (!r.ignoreTouch) { r.curDir = r.nextDir; r.nextDir = -r.nextDir; r.turns++; }
      } else {
        r.ignoreTouch = false;
      }
    }
    var held = heldIn && !r.ignoreTouch;
    if (held) r.holdTicks++;
    // Optional hold limit: a touch held longer than car.max_hold stops steering (no endless donuts).
    var holdScale = 1;
    if (held && c['car.max_hold'] > 0) {
      var limit = Math.round(c['car.max_hold'] * HZ), fade = Math.round(c['car.max_hold_fade'] * HZ);
      if (r.holdTicks > limit) held = false;
      else if (fade > 0 && limit - r.holdTicks < fade) holdScale = (limit - r.holdTicks) / fade;
    }

    // Steering builds up and releases linearly.
    var target = held ? r.curDir * holdScale : 0;
    var rate = DT / Math.max(1e-3, c['car.steer_buildup']);
    if (r.steer < target) r.steer = Math.min(target, r.steer + rate);
    else if (r.steer > target) r.steer = Math.max(target, r.steer - rate);

    // The body turns; the direction of travel lags behind it. The gap is the slide.
    r.heading += (c['car.turn_rate_max'] * Math.PI / 180) * r.steer * DT;
    var tau = held ? c['car.grip_while_held'] : c['car.grip_recovery'] / 3;
    var k = 1 - Math.exp(-DT / Math.max(0.005, tau));
    r.velAngle += wrapAngle(r.heading - r.velAngle) * k;
    r.slip = wrapAngle(r.heading - r.velAngle);

    // Earned speed: straights accelerate, sliding scrubs speed.
    var t = r.tick * DT;
    if (r.mode === 'endless') {
      var ceil = c['speed.cap_ceiling'];
      r.cap = c['speed.cap_start'] + c['speed.cap_rise'] * t;
      if (ceil != null && ceil > 0) r.cap = Math.min(ceil, r.cap);
    }
    var sf = Math.min(1, Math.abs(r.slip) / (Math.max(1, c['drift.full_scrub_angle']) * Math.PI / 180));
    r.speed += (c['speed.accel_straight'] * (1 - sf) - c['speed.scrub_drift'] * sf) * DT;
    var vmin = c['speed.min'];
    if (r.mode === 'endless' && c['speed.min_rise'] > 0) vmin = Math.min(r.cap, vmin + c['speed.min_rise'] * t);
    r.speed = Math.min(r.cap, Math.max(vmin, r.speed));

    // Move along the direction of travel.
    r.x += Math.sin(r.velAngle) * r.speed * DT;
    r.y += -Math.cos(r.velAngle) * r.speed * DT;
    r.distance += r.speed * DT;
    r.tick++;

    // Wall contact ends the run.
    var cl = clearance(r);
    r.clearance = cl.clear;
    if (cl.clear <= 0) {
      r.over = true; r.endReason = 'crash'; r.contact = [cl.cx, cl.cy];
      return;
    }

    // Near miss: inside the gap for long enough, without contact. Counted once per approach.
    if (cl.clear <= c['nearmiss.gap']) {
      r.nearTime += DT;
      if (!r.nearCounted && r.nearTime >= c['nearmiss.min_time']) {
        r.nearCounted = true; r.nearMisses++; r.events.push([r.tick, 'near']);
      }
    } else { r.nearTime = 0; r.nearCounted = false; }

    // Variant A: the clock. A crash on the final tick is still a crash (checked first).
    if (r.mode === 'timed60' && r.tick >= Math.round(c['run.duration'] * HZ)) {
      r.over = true; r.endReason = 'finished';
    }
  }

  // Replay a logged run from its config, seed and input log.
  function replay(cfg, seed, inputs, maxTicks) {
    var r = createRun(cfg, seed);
    var held = false, i = 0, limit = maxTicks || 60 * 60 * 30;
    while (!r.over && r.tick < limit) {
      while (i < inputs.length && inputs[i][0] === r.tick) {
        var code = inputs[i][1];
        if (code === 2) { r.ignoreTouch = true; r.inputs.push([r.tick, 2]); }
        else held = code === 1;
        i++;
      }
      step(r, held);
    }
    return r;
  }

  function summary(r) {
    return {
      v: r.version, mode: r.mode, seed: r.seed, cfg: r.cfgHash,
      ticks: r.tick, secs: +(r.tick * DT).toFixed(3),
      dist: +r.distance.toFixed(2), end: r.endReason,
      speed: +r.speed.toFixed(2),
      crash: r.contact ? [+r.contact[0].toFixed(2), +r.contact[1].toFixed(2)] : null,
      near: r.nearMisses, turns: r.turns,
      inputs: r.inputs.map(function (e) { return e[0] * 4 + e[1]; }) // packed: tick*4 + code
    };
  }

  function unpackInputs(packed) {
    return packed.map(function (p) { return [Math.floor(p / 4), p % 4]; });
  }

  function cloneRun(r) {
    var c = {};
    for (var k in r) c[k] = r[k];
    c.inputs = r.inputs.slice(); c.events = r.events.slice();
    return c;
  }

  var Sim = {
    HZ: HZ, DT: DT, VERSION: VERSION, SIM_VERSION: SIM_VERSION,
    DEFAULTS: DEFAULTS, TUNING: TUNING, REPLAY_CRITICAL: REPLAY_CRITICAL,
    mergeConfig: mergeConfig, configHash: configHash, rng: rng,
    createRun: createRun, step: step, ignoreNextTouch: ignoreNextTouch,
    replay: replay, summary: summary, unpackInputs: unpackInputs,
    clearance: clearance, wallDistance: wallDistance, cloneRun: cloneRun
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
  else root.Sim = Sim;
})(typeof self !== 'undefined' ? self : this);
