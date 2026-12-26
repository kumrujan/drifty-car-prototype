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
  var VERSION = 'proto-0.5-next';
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
    // Centre block (Can, 26 Dec 22:19: "a block in the middle ... keeps the player pressing to drift").
    // 'none' | 'round' | 'oval' | 'stadium' (BLOCKS below). Replay-critical: it changes the arena.
    'arena.block': 'none',
    'speed.cap': 24,                    // m/s, variant A (fixed)
    'speed.cap_start': 20,              // m/s, variant B
    'speed.cap_rise': 0.25,             // m/s per s, variant B
    'speed.warmup_rise': 0,             // extra m/s per s for the first warmup_time s (02, 26 Dec: 0.25 to try; 0 = playtest-1)
    'speed.warmup_time': 15,            // s
    'speed.rise_delay': 0,              // s the top and minimum speed stay flat before rising (02, 26 Dec: "easy part"; 0 = playtest-1)
    'nearmiss.rearm_m': 0,              // m: a near miss re-arms only once the car is this far from the wall (0 = leaving the gap; core feel v1: 2.0)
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
    // Can's "first drift" request (24 Dec), for 02 to tune; off by default. Not a rule until Can approves.
    // While a drift is in its first drift.first_time seconds, grip is multiplied by a seeded random
    // factor in [min, max] (< 1 = slipperier, a longer slide). One draw per drift, from the run seed.
    'drift.first_mode': 'off',          // 'off' | 'first' (only the run's first drift) | 'every' (every drift)
    'drift.first_time': 0.5,            // s of low grip at the start of the drift
    'drift.first_grip_min': 0.55,       // grip multiplier range (1 = normal)
    'drift.first_grip_max': 0.8,
    // 'soft' (Can, 27 Dec 01:26: "no random grip, but a grip softer in the beginning of the drift and normal
    // afterwards, correlated to speed"): no randomness. At touch-down the car's speed sets the starting grip
    // multiplier and how long it takes to ease back to 1 (linear), between speed_lo and speed_hi.
    'drift.soft_speed_lo': 20, 'drift.soft_speed_hi': 35,      // m/s
    'drift.soft_grip_lo': 0.675, 'drift.soft_grip_hi': 0.675,  // starting multiplier at speed_lo / speed_hi
    'drift.soft_time_lo': 0.5, 'drift.soft_time_hi': 0.5,      // s to ease back to normal grip
    'skid.min_angle': 5,                // deg of slide before skid marks are drawn (visual only)
    // Camera test (02 game-design-tuning §1, 23 Dec). Drawing only: not replay-critical.
    'cam.mode': 'fixed',                // 'fixed' | 'follow_zoom' (the start-screen button overrides it per phone)
    'cam.zoom_start': 1.2,              // zoom at the run start (02, 24 Dec)
    'cam.zoom_full_at': 35,             // m/s: the whole arena is back on screen at this speed
    'cam.min_visible': 0.7,             // share of the arena that's always on screen (caps the zoom)
    'cam.lead_frac': 0.45,              // the view shifts toward travel by up to this share of its half-height
    'cam.ahead_s': 0.8,                 // fairness: always show at least this many seconds of travel ahead
    // Chase camera (Can, 25 Dec: car always points up, the ground turns). Provisional keys for 02.
    'cam.chase_lock': 'travel',         // 'travel' = smoothed direction of travel (no spin in a drift) | 'body'
    'cam.chase_tau': 0.20,              // s, time constant of the view's rotation (02 spec 26 Dec)
    'cam.chase_max_rate': 180,          // deg/s the view may rotate at most (motion comfort)
    'cam.chase_hw_min': 17,             // m; half the view width = max(hw_min, hw_per_ms x speed + hw_add) (02 spec)
    'cam.chase_hw_per_ms': 0.6,
    'cam.chase_hw_add': 2,
    'cam.chase_blend': 0.3,             // s, blend from the whole-arena view into chase at the run start
    'cam.chase_car_y': 0.55             // where the car sits, from the top of the view (0.5 = centre)
  };

  // Slider panel metadata: [key, min, max, step]
  var TUNING = [
    ['run.duration', 20, 120, 1],
    ['speed.cap', 16, 34, 0.5],
    ['speed.cap_start', 12, 28, 0.5],
    ['speed.cap_rise', 0, 1, 0.01],
    ['speed.warmup_rise', 0, 1, 0.05],
    ['speed.rise_delay', 0, 40, 1],
    ['speed.warmup_time', 0, 30, 1],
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
    ['run.start_touch_steers', 0, 1, 1],
    ['cam.zoom_start', 1, 1.6, 0.05],
    ['cam.zoom_full_at', 20, 50, 1],
    ['cam.min_visible', 0.5, 1, 0.05],
    ['cam.lead_frac', 0.2, 0.5, 0.05],
    ['cam.ahead_s', 0.6, 1.2, 0.05],
    ['cam.chase_tau', 0.1, 0.45, 0.01],
    ['cam.chase_max_rate', 90, 360, 10],
    ['cam.chase_hw_min', 10, 30, 0.5],
    ['cam.chase_car_y', 0.45, 0.7, 0.01],
    ['drift.first_time', 0.1, 1.5, 0.05],
    ['drift.first_grip_min', 0.2, 1, 0.05],
    ['drift.first_grip_max', 0.2, 1, 0.05]
  ];

  // Keys whose values must stay identical between client and any future server-side replay check.
  // (Everything that changes the physics or the end of a run.)
  var REPLAY_CRITICAL = DEFAULTS_KEYS_EXCEPT(['skid.min_angle']);
  function DEFAULTS_KEYS_EXCEPT(skip) {
    var out = [];
    for (var k in DEFAULTS) if (skip.indexOf(k) < 0 && k.indexOf('cam.') !== 0) out.push(k); // camera = drawing only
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

  // One mulberry32 draw from the run's own RNG state (kept as a number so runs clone exactly).
  function nextRand(r) {
    r.rngState = (r.rngState + 0x6D2B79F5) >>> 0;
    var t = r.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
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

  // ---------------------------------------------------------------------------------------------
  // Polygon arenas (Daily shapes, 02 game-design-tuning §6): a superellipse outer wall with an
  // optional egg taper, plus 0–2 circular islands (holes). Built once per arena; collision is the
  // nearest polygon edge (exact up to POLY_RANGE m; farther distances are reported as POLY_RANGE,
  // which no rule needs: near miss 1 m, wall glow 3 m). Inside/outside is an even-odd ray test,
  // so islands are holes. Classic without islands keeps the analytic ellipse above.
  // Note: shape building uses Math.cos/pow; the production sim.ts uses its own deterministic maths.
  var POLY_OUTER = 256, POLY_ISLAND = 64, POLY_CELL = 2, POLY_RANGE = 6;

  function superellipsePoint(t, a, b, n, egg) {
    var c = Math.cos(t), s = Math.sin(t), e = 2 / n;
    var y = b * (s < 0 ? -1 : 1) * Math.pow(Math.abs(s), e);
    var x = a * (c < 0 ? -1 : 1) * Math.pow(Math.abs(c), e);
    return [x * (1 + egg * (y / b)), y];   // egg > 0: the bottom (start) end is wider, the top end tighter
  }

  // Outer wall points, evenly spaced by arc length (so every edge is about the same length).
  function outerPoints(shape) {
    var a = shape.w / 2, b = shape.h / 2, n = shape.n || 2, egg = shape.egg || 0, M = 4096;
    var dense = [], cum = [0];
    for (var i = 0; i < M; i++) dense.push(superellipsePoint((2 * Math.PI * i) / M, a, b, n, egg));
    for (i = 1; i <= M; i++) {
      var p = dense[i - 1], q = dense[i % M];
      cum.push(cum[i - 1] + Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1])));
    }
    var out = [], j = 0, total = cum[M];
    for (i = 0; i < POLY_OUTER; i++) {
      var target = (total * i) / POLY_OUTER;
      while (cum[j + 1] < target) j++;
      var f = (target - cum[j]) / ((cum[j + 1] - cum[j]) || 1);
      var p0 = dense[j], p1 = dense[(j + 1) % M];
      out.push([p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f]);
    }
    return out;
  }

  function ringArea(pts) {
    var s = 0;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i], q = pts[(i + 1) % pts.length];
      s += p[0] * q[1] - q[0] * p[1];
    }
    return s / 2;
  }

  // arena = { shape: {type:'superellipse'|'ellipse', w, h, n, egg}, islands: [{x, y, r}] }
  // Centre blocks for the test (02 + Can): size in metres; each moves the start to the bottom-left lane (5.5 m from the wall), heading up.
  var BLOCKS = {
    round:   { island: { x: 0, y: 0, r: 9 },                          start: { x: -14, y: 30 } },
    small:   { island: { x: 0, y: 0, r: 6 },                          start: { x: -14, y: 30 } },
    oval:    { island: { x: 0, y: 0, w: 16, h: 40, n: 2 },            start: { x: -14, y: 30 } },
    // 02's tuned size (27 Dec, game-design-tuning §1): 15% smaller, start 7.5 m from the wall. Waits for Can's OK.
    oval85:  { island: { x: 0, y: 0, w: 13.6, h: 34, n: 2 },          start: { x: -12, y: 30 } },
    stadium: { island: { x: 0, y: 0, w: 14, h: 46, n: 4 },            start: { x: -14, y: 30 } }
  };
  var blockCache = {};
  function blockArena(cfg) {
    var name = cfg['arena.block'], bl = BLOCKS[name];
    if (!bl) return null;
    var key = name + ':' + cfg['arena.classic.width'] + 'x' + cfg['arena.classic.height'];
    if (!blockCache[key]) blockCache[key] = buildArena({ shape: { type: 'ellipse', w: cfg['arena.classic.width'], h: cfg['arena.classic.height'] }, islands: [bl.island] });
    return blockCache[key];
  }
  function islandRing(is) {
    var ring = [];
    for (var i = 0; i < POLY_ISLAND; i++) {
      var t = (2 * Math.PI * i) / POLY_ISLAND;
      if (is.r != null) ring.push([is.x + is.r * Math.cos(t), is.y + is.r * Math.sin(t)]);
      else { var p = superellipsePoint(t, is.w / 2, is.h / 2, is.n || 2, 0); ring.push([is.x + p[0], is.y + p[1]]); }
    }
    return ring;
  }

  function buildArena(arena) {
    var shape = arena.shape || arena, islands = arena.islands || [];
    var outer = outerPoints(shape);
    if (ringArea(outer) < 0) outer.reverse();            // interior on the left of every outer edge
    var rings = [outer];
    for (var k = 0; k < islands.length; k++) {
      var ring = islandRing(islands[k]);
      if (ringArea(ring) > 0) ring.reverse();            // holes wind the other way
      rings.push(ring);
    }
    var E = [];                                          // [ax, ay, bx, by]
    rings.forEach(function (rg) {
      for (var i = 0; i < rg.length; i++) { var p = rg[i], q = rg[(i + 1) % rg.length]; E.push([p[0], p[1], q[0], q[1]]); }
    });
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    outer.forEach(function (p) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); });
    var pad = POLY_RANGE + POLY_CELL;
    minX -= pad; minY -= pad; maxX += pad; maxY += pad;
    var cols = Math.ceil((maxX - minX) / POLY_CELL), rows = Math.ceil((maxY - minY) / POLY_CELL);
    var reach = POLY_RANGE + POLY_CELL * Math.SQRT1_2;   // any edge within POLY_RANGE of a point in the cell
    var cells = new Array(cols * rows), rowEdges = new Array(rows);
    for (var ry = 0; ry < rows; ry++) {
      var y0 = minY + ry * POLY_CELL, y1 = y0 + POLY_CELL, re = [];
      for (var e = 0; e < E.length; e++) {
        var lo = Math.min(E[e][1], E[e][3]), hi = Math.max(E[e][1], E[e][3]);
        if (hi >= y0 && lo <= y1) re.push(e);
      }
      rowEdges[ry] = re;
      for (var cx = 0; cx < cols; cx++) {
        var mx = minX + (cx + 0.5) * POLY_CELL, my = y0 + 0.5 * POLY_CELL, list = [];
        for (e = 0; e < E.length; e++) if (segDist(mx, my, E[e]).d <= reach) list.push(e);
        cells[ry * cols + cx] = list;
      }
    }
    // Far from the walls: a 1 m distance field (exact at its nodes, bilinear in between). Only used
    // beyond POLY_RANGE, where no rule needs centimetres, so the bot keeps its sense of "room".
    var fc = Math.ceil(maxX - minX) + 1, fr = Math.ceil(maxY - minY) + 1, field = new Float64Array(fc * fr);
    for (var fy = 0; fy < fr; fy++) for (var fx = 0; fx < fc; fx++) {
      var best = Infinity, px = minX + fx, py = minY + fy;
      for (e = 0; e < E.length; e++) { var dd = segDist(px, py, E[e]).d; if (dd < best) best = dd; }
      field[fy * fc + fx] = best;
    }
    var a = shape.w / 2, b = shape.h / 2;
    return { E: E, cells: cells, rowEdges: rowEdges, cols: cols, rows: rows, minX: minX, minY: minY,
      field: field, fc: fc, fr: fr,
      outer: outer, holes: rings.slice(1), a: a, b: b, shape: shape, islands: islands };
  }

  function segDist(px, py, e) {
    var dx = e[2] - e[0], dy = e[3] - e[1], l2 = dx * dx + dy * dy;
    var t = l2 > 0 ? ((px - e[0]) * dx + (py - e[1]) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    var cx = e[0] + dx * t, cy = e[1] + dy * t, ex = px - cx, ey = py - cy;
    return { d: Math.sqrt(ex * ex + ey * ey), cx: cx, cy: cy };
  }

  function polyInside(P, px, py) {
    var ry = Math.floor((py - P.minY) / POLY_CELL);
    if (ry < 0 || ry >= P.rows) return false;
    var list = P.rowEdges[ry], inside = false;
    for (var i = 0; i < list.length; i++) {
      var e = P.E[list[i]];
      if ((e[1] > py) !== (e[3] > py) && px < e[0] + ((py - e[1]) * (e[2] - e[0])) / (e[3] - e[1])) inside = !inside;
    }
    return inside;
  }

  // Signed distance to the nearest wall of a polygon arena: positive inside.
  function polyDistance(P, px, py) {
    var inside = polyInside(P, px, py);
    var cx = Math.floor((px - P.minX) / POLY_CELL), ry = Math.floor((py - P.minY) / POLY_CELL);
    var best = POLY_RANGE, bx = px, by = py;
    if (cx >= 0 && cx < P.cols && ry >= 0 && ry < P.rows) {
      var list = P.cells[ry * P.cols + cx];
      for (var i = 0; i < list.length; i++) {
        var s = segDist(px, py, P.E[list[i]]);
        if (s.d < best) { best = s.d; bx = s.cx; by = s.cy; }
      }
    }
    if (best >= POLY_RANGE) {
      var gx = Math.min(P.fc - 1.000001, Math.max(0, px - P.minX)), gy = Math.min(P.fr - 1.000001, Math.max(0, py - P.minY));
      var ix = Math.floor(gx), iy = Math.floor(gy), tx = gx - ix, ty = gy - iy, F = P.field, w = P.fc;
      best = (F[iy * w + ix] * (1 - tx) + F[iy * w + ix + 1] * tx) * (1 - ty) +
             (F[(iy + 1) * w + ix] * (1 - tx) + F[(iy + 1) * w + ix + 1] * tx) * ty;
      if (best < POLY_RANGE) best = POLY_RANGE;          // never closer than the exact check allows
    }
    return { d: inside ? best : -best, cx: bx, cy: by };
  }

  // Shape checks from 02's Daily spec §6.1 (geometry only; the bot check is in tools/bot.js).
  function arenaChecks(P, cfg) {
    var o = P.outer, N = o.length, minR = Infinity, k = 4;
    for (var i = 0; i < N; i++) {                        // circumradius through points k apart
      var p = o[(i - k + N) % N], q = o[i], s = o[(i + k) % N];
      var A = Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]));
      var B = Math.sqrt((s[0] - q[0]) * (s[0] - q[0]) + (s[1] - q[1]) * (s[1] - q[1]));
      var C = Math.sqrt((s[0] - p[0]) * (s[0] - p[0]) + (s[1] - p[1]) * (s[1] - p[1]));
      var cross = Math.abs((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]));
      if (cross > 1e-9) minR = Math.min(minR, (A * B * C) / (2 * cross));
    }
    var area = Math.abs(ringArea(o));
    P.holes.forEach(function (h) { area -= Math.abs(ringArea(h)); });
    var cw = cfg['arena.classic.width'], ch = cfg['arena.classic.height'];
    var classicArea = Math.PI * (cw / 2) * (ch / 2);
    var sh = P.shape, n = sh.n || 2, egg = sh.egg || 0;
    var notCopy = n >= 2.2 || Math.abs(sh.w / sh.h - cw / ch) / (cw / ch) >= 0.04 || egg >= 0.05;
    var islandGap = Infinity;
    P.islands.forEach(function (is, j) {
      var wall = Infinity;
      for (var e = 0; e < POLY_OUTER; e++) wall = Math.min(wall, segDist(is.x, is.y, P.E[e]).d);
      islandGap = Math.min(islandGap, wall - is.r);
      P.islands.forEach(function (o2, m) {
        if (m > j) islandGap = Math.min(islandGap, Math.sqrt((is.x - o2.x) * (is.x - o2.x) + (is.y - o2.y) * (is.y - o2.y)) - is.r - o2.r);
      });
    });
    return {
      minCurveR: minR, areaRatio: area / classicArea, notCopy: notCopy,
      islandGap: P.islands.length ? islandGap : null,
      ok: minR >= 14 && Math.abs(area / classicArea - 1) <= 0.10 && notCopy && (!P.islands.length || islandGap >= 14)
    };
  }

  function isClassicArena(arena) {
    if (!arena) return true;
    var sh = arena.shape || arena;
    return (!arena.islands || !arena.islands.length) && (sh.type === 'ellipse' || !sh.type);
  }

  function createRun(cfgIn, seed, arena) {
    var cfg = mergeConfig(cfgIn);
    var a = cfg['arena.classic.width'] / 2, b = cfg['arena.classic.height'] / 2;
    var poly = null;
    if (!arena && cfg['arena.block'] && cfg['arena.block'] !== 'none') arena = blockArena(cfg);
    if (!isClassicArena(arena)) {
      poly = arena.E ? arena : buildArena(arena);        // accept a prebuilt arena (fast for batches)
      a = poly.a; b = poly.b;
    } else if (arena && (arena.shape || arena).w) {      // {type:'ellipse', w, h}: analytic, any size
      a = (arena.shape || arena).w / 2; b = (arena.shape || arena).h / 2;
    }
    var timed = cfg['run.end_mode'] === 'timed60';
    var r = {
      version: VERSION,
      cfg: cfg,
      cfgHash: configHash(cfg),
      seed: seed >>> 0,
      mode: timed ? 'timed60' : 'endless',
      a: a, b: b, poly: poly,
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
      rngState: (seed ^ 0x9E3779B9) >>> 0,         // mulberry32 state as a plain number (cloneRun copies it)
      drifts: 0, firstLeft: 0, firstMul: 1, softStart: 1, softTicks: 1,
      over: false, endReason: null, contact: null,
      inputs: [],    // [tick, code]: 1 = touch down, 0 = touch up, 2 = ignore the next touch (resume after pause)
      events: []     // [tick, name] for feedback (near misses etc.)
    };
    var bl = BLOCKS[cfg['arena.block']];
    if (bl && poly && poly === blockCache[cfg['arena.block'] + ':' + cfg['arena.classic.width'] + 'x' + cfg['arena.classic.height']]) {
      r.x = bl.start.x; r.y = bl.start.y;   // edge start (Can, 22:21): bottom-left lane, heading up past the block; the first touch (Right) turns round the top
    }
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
      var w = r.poly ? polyDistance(r.poly, r.x + fx * o, r.y + fy * o) : wallDistance(r.x + fx * o, r.y + fy * o, r.a, r.b);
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
        if (!r.ignoreTouch) {
          r.curDir = r.nextDir; r.nextDir = -r.nextDir; r.turns++;
          // First-drift grip (off by default): one seeded draw per drift, so replays stay exact.
          var fm = c['drift.first_mode'];
          r.drifts++; r.firstLeft = 0;
          if (fm === 'soft') {
            var u = Math.max(0, Math.min(1, (r.speed - c['drift.soft_speed_lo']) / Math.max(1e-6, c['drift.soft_speed_hi'] - c['drift.soft_speed_lo'])));
            r.softStart = c['drift.soft_grip_lo'] + (c['drift.soft_grip_hi'] - c['drift.soft_grip_lo']) * u;
            r.firstLeft = r.softTicks = Math.max(1, Math.round((c['drift.soft_time_lo'] + (c['drift.soft_time_hi'] - c['drift.soft_time_lo']) * u) * HZ));
            r.firstMul = r.softStart;
          } else if (fm === 'every' || (fm === 'first' && r.drifts === 1)) {
            var lo = c['drift.first_grip_min'], hi = Math.max(lo, c['drift.first_grip_max']);
            r.firstMul = lo + (hi - lo) * nextRand(r);
            r.firstLeft = Math.round(c['drift.first_time'] * HZ);
          }
        }
      } else {
        r.ignoreTouch = false;
        r.firstLeft = 0;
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
    if (held && r.firstLeft > 0) {
      if (c['drift.first_mode'] === 'soft') r.firstMul = r.softStart + (1 - r.softStart) * (1 - r.firstLeft / r.softTicks);   // eases back to 1
      tau = tau / Math.max(0.05, r.firstMul); r.firstLeft--;
    }
    var k = 1 - Math.exp(-DT / Math.max(0.005, tau));
    r.velAngle += wrapAngle(r.heading - r.velAngle) * k;
    r.slip = wrapAngle(r.heading - r.velAngle);

    // Earned speed: straights accelerate, sliding scrubs speed.
    var t = r.tick * DT;
    if (r.mode === 'endless') {
      var ceil = c['speed.cap_ceiling'];
      var te = Math.max(0, t - c['speed.rise_delay']);
      r.cap = c['speed.cap_start'] + c['speed.cap_rise'] * te + c['speed.warmup_rise'] * Math.min(t, c['speed.warmup_time']);
      if (ceil != null && ceil > 0) r.cap = Math.min(ceil, r.cap);
    }
    var sf = Math.min(1, Math.abs(r.slip) / (Math.max(1, c['drift.full_scrub_angle']) * Math.PI / 180));
    r.speed += (c['speed.accel_straight'] * (1 - sf) - c['speed.scrub_drift'] * sf) * DT;
    var vmin = c['speed.min'];
    if (r.mode === 'endless' && c['speed.min_rise'] > 0) vmin = Math.min(r.cap, vmin + c['speed.min_rise'] * Math.max(0, t - c['speed.rise_delay']));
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
      r.nearTime += DT; r.nearMin = Math.min(r.nearMin == null ? Infinity : r.nearMin, cl.clear);
      if (!r.nearCounted && r.nearTime >= c['nearmiss.min_time']) {
        r.nearCounted = true; r.nearMisses++; r.events.push([r.tick, 'near']);
      }
    } else {
      // output only (not part of the rules): how close the counted pass came, for coin and squad reports
      if (r.nearCounted && r.nearMin != null) r.events.push([r.tick, 'nearmin', +r.nearMin.toFixed(3)]);
      r.nearMin = null;
      r.nearTime = 0; if (cl.clear > Math.max(c['nearmiss.gap'], c['nearmiss.rearm_m'])) r.nearCounted = false;
    }

    // Variant A: the clock. A crash on the final tick is still a crash (checked first).
    if (r.mode === 'timed60' && r.tick >= Math.round(c['run.duration'] * HZ)) {
      r.over = true; r.endReason = 'finished';
    }
  }

  // Replay a logged run from its config, seed and input log.
  function replay(cfg, seed, inputs, maxTicks, arena) {
    var r = createRun(cfg, seed, arena);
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
    HZ: HZ, DT: DT, VERSION: VERSION, SIM_VERSION: SIM_VERSION, BLOCKS: BLOCKS, blockArena: blockArena,
    DEFAULTS: DEFAULTS, TUNING: TUNING, REPLAY_CRITICAL: REPLAY_CRITICAL,
    mergeConfig: mergeConfig, configHash: configHash, rng: rng,
    createRun: createRun, step: step, ignoreNextTouch: ignoreNextTouch,
    replay: replay, summary: summary, unpackInputs: unpackInputs,
    clearance: clearance, wallDistance: wallDistance, cloneRun: cloneRun,
    buildArena: buildArena, polyDistance: polyDistance, arenaChecks: arenaChecks
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
  else root.Sim = Sim;
})(typeof self !== 'undefined' ? self : this);
