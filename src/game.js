/* Drifty Car — THROWAWAY A/B prototype — game layer (render, input, HUD, logs, tuning panel, sound).
 * Placeholder art. Physics lives in sim.js. */
(function () {
  'use strict';
  var Sim = window.Sim;
  var BOOT = window.DRIFTY || {};
  var VARIANT = BOOT.variant || 'pick';            // 'a' | 'b' | 'tune' | 'pick'
  var BASE = BOOT.base || './';
  var LS = safeStorage();

  // ---------- palette (placeholder, loosely style E: paper, ink, red) ----------
  var C = {
    paper: '#f3eee3', floor: '#f7f3ea', grid: 'rgba(27,27,27,0.045)', ink: '#1b1b1b',
    outside: '#e4ddcd', red: '#e2382b', redDark: '#9e1f16', glass: '#2b3a4a',
    skid: '20,20,20', ghost: 'rgba(27,27,27,0.22)', good: '#1c8a4a', bad: '#c62b20', flare: '#ffb21a'
  };

  // ---------- style test E / A / F (Can, 22 Dec; 04's tokens in art-assets-skins-test.md) ----------
  // Arena layers are drawn in code from Art's tokens; A and F cars are drawn in code in Art's colours until
  // Art's PNG atlases can be imported (see gameplay-engineering.md). E keeps Art's Ume sprite.
  var C_E = {}; for (var ck in C) C_E[ck] = C[ck];
  var STYLES = {
    e: { name: 'E', hud: { num: '#1b1b1b', dim: 'rgba(27,27,27,0.55)' } },
    a: { name: 'A', outside: '#0A0A1F', outsideGrid: 'rgba(45,226,230,0.10)', floor: '#15153A',
         wall: [['#FF3CAC', 0.35, 0, 18], ['#2DE2E6', 1, 0, 7], ['#2DE2E6', 0.2, -3, 0]],
         skid: '45,226,230', skidAlpha: 0.4, car: '#FF3CAC', carLine: '#FFE14D', glass: '#2DE2E6', roof: '#C2187E',
         shadow: 'halo', decor: 'diamond', ring: [18, 30], gap: 60, flare: '#FFE14D',
         hud: { num: '#FFFFFF', dim: 'rgba(45,226,230,0.85)' } },
    f: { name: 'F', outside: '#3E5C2E', floor: '#6B6F7A', floor2: '#646873', checkPt: 60,
         wall: [['#000000', 0.3, 0, 16, 'shadow'], ['#E8D21D', 1, 0, 13], ['#1A1A1A', 1, 0, 13, 'dash']],
         skid: '43,43,48', skidAlpha: 0.6, car: '#F97316', carLine: '#111111', glass: '#1E2A5A', roof: '#C2410C',
         shadow: 'hard', decor: 'trees', ring: [18, 32], gap: 55, flare: '#FFE14D', scanlines: true,
         hud: { num: '#FFE14D', dim: 'rgba(255,225,77,0.8)' } }
  };
  var styleId = (function () {
    var m = /[?&]style=([eaf])/.exec(location.search);
    if (m) { try { localStorage.setItem('drifty.style', m[1]); } catch (e) {} return m[1]; }
    var v = null; try { v = localStorage.getItem('drifty.style'); } catch (e) {}
    return v === 'a' || v === 'f' ? v : 'e';
  })();
  function ST() { return STYLES[styleId]; }
  function applyStyle() {
    for (var k in C_E) C[k] = C_E[k];
    var st = ST();
    if (styleId !== 'e') {
      C.outside = st.outside; C.floor = st.floor; C.skid = st.skid; C.red = st.car;
      C.glass = st.glass; C.redDark = st.roof; C.flare = st.flare; C.grid = 'rgba(0,0,0,0)';
    }
  }
  applyStyle();

  // ---------- config: defaults < config.json (remote) < variant < tuning panel ----------
  var remoteCfg = null, cfg = null, mode = null;
  var tuneOverrides = LS.getJSON('drifty.tune', {});
  function buildConfig() {
    var v = {};
    if (VARIANT === 'a') v['run.end_mode'] = 'timed60';
    if (VARIANT === 'b') v['run.end_mode'] = 'endless';
    if (VARIANT === 'pick') v['run.end_mode'] = LS.get('drifty.pick') === 'a' ? 'timed60' : 'endless';
    // /next/ plays core feel v1 (02, locked 25 Dec): near miss 1.5 m / 0.2 s, re-arm 2.0 m. /b/ stays on playtest-1.
    var core = BOOT.next ? { 'nearmiss.gap': 1.5, 'nearmiss.min_time': 0.2, 'nearmiss.rearm_m': 2.0 } : null;
    cfg = Sim.mergeConfig(remoteCfg, v, core, VARIANT === 'tune' ? tuneOverrides : null, gripOverride(),
      warmMode === 'warm' ? { 'speed.warmup_rise': 0.25 } : null, easyMode ? { 'speed.rise_delay': easyMode } : null,
      blockMode !== 'none' ? { 'arena.block': blockKey() } : null);
    mode = cfg['run.end_mode'] === 'timed60' ? 'timed60' : 'endless';
  }

  // ---------- canvas ----------
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = 0, H = 0, DPR = 1, safeTop = 0, safeBottom = 0;
  var L = {};               // layout
  var staticLayer = document.createElement('canvas');
  var skidLayer = document.createElement('canvas');
  var skidCtx = skidLayer.getContext('2d');

  function readSafeAreas() {
    var probe = document.getElementById('safe');
    var cs = getComputedStyle(probe);
    safeTop = parseFloat(cs.paddingTop) || 0;
    safeBottom = parseFloat(cs.paddingBottom) || 0;
  }

  function layout() {
    readSafeAreas();
    DPR = Math.min(3, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    var aw = cfg['arena.classic.width'], ah = cfg['arena.classic.height'];
    var wallM = 1.4;
    var hudH = 92;
    var top = safeTop + hudH, bottom = H - Math.max(safeBottom, 8) - 8;
    var ppm = Math.min((W - 16) / (aw + 2 * wallM), (bottom - top) / (ah + 2 * wallM));
    L = { ppm: ppm, cx: W / 2, cy: top + (bottom - top) / 2, a: aw / 2, b: ah / 2, wallM: wallM, hudTop: safeTop, hudH: hudH };
    L.box = { x: L.cx - (L.a + wallM) * ppm, y: L.cy - (L.b + wallM) * ppm, w: 2 * (L.a + wallM) * ppm, h: 2 * (L.b + wallM) * ppm };
    drawStatic();
    skidLayer.width = Math.round(L.box.w * DPR); skidLayer.height = Math.round(L.box.h * DPR);
    clearSkids();
  }

  function sx(x) { return L.cx + x * L.ppm; }
  function sy(y) { return L.cy + y * L.ppm; }

  function drawStatic() {
    staticLayer.width = canvas.width; staticLayer.height = canvas.height;
    var g = staticLayer.getContext('2d');
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.fillStyle = C.outside; g.fillRect(0, 0, W, H);
    if (styleId !== 'e') { drawStyledArena(g); return; }
    // hatch outside the arena
    g.save(); g.strokeStyle = 'rgba(27,27,27,0.07)'; g.lineWidth = 1;
    for (var i = -H; i < W + H; i += 9) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); }
    g.restore();
    // floor
    g.save();
    g.beginPath(); g.ellipse(L.cx, L.cy, L.a * L.ppm, L.b * L.ppm, 0, 0, Math.PI * 2);
    g.fillStyle = C.floor; g.fill(); g.clip();
    g.strokeStyle = C.grid; g.lineWidth = 1;
    for (var x = -30; x <= 30; x += 5) { g.beginPath(); g.moveTo(sx(x), sy(-60)); g.lineTo(sx(x), sy(60)); g.stroke(); }
    for (var y = -60; y <= 60; y += 5) { g.beginPath(); g.moveTo(sx(-30), sy(y)); g.lineTo(sx(30), sy(y)); g.stroke(); }
    g.restore();
    // wall: thick ink band outside the ellipse with guardrail ticks
    var wpx = L.wallM * L.ppm;
    g.save();
    g.beginPath(); g.ellipse(L.cx, L.cy, L.a * L.ppm + wpx / 2, L.b * L.ppm + wpx / 2, 0, 0, Math.PI * 2);
    g.lineWidth = wpx; g.strokeStyle = C.ink; g.stroke();
    g.beginPath(); g.ellipse(L.cx, L.cy, L.a * L.ppm + wpx / 2, L.b * L.ppm + wpx / 2, 0, 0, Math.PI * 2);
    g.setLineDash([wpx * 0.9, wpx * 1.6]); g.lineWidth = wpx * 0.36; g.strokeStyle = '#f3eee3'; g.stroke();
    g.restore();
    drawBlock(g, null);
    // start mark
    g.save(); g.strokeStyle = 'rgba(27,27,27,0.25)'; g.lineWidth = 2; g.setLineDash([4, 4]);
    var sp0 = startPos(), syy = sy(sp0.y + 3);
    g.beginPath(); g.moveTo(sx(sp0.x - 4), syy); g.lineTo(sx(sp0.x + 4), syy); g.stroke(); g.restore();
  }

  function drawStyledArena(g) {
    var st = ST(), k = L.ppm / 7.2, a = L.a * L.ppm, b = L.b * L.ppm, i;
    if (st.outsideGrid) {   // A: neon grid outside
      g.save(); g.strokeStyle = st.outsideGrid; g.lineWidth = 1;
      for (i = 0; i < W; i += 39 * k) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, H); g.stroke(); }
      for (i = 0; i < H; i += 39 * k) { g.beginPath(); g.moveTo(0, i); g.lineTo(W, i); g.stroke(); }
      g.restore();
    }
    // decoration in a ring outside the wall (never inside the arena)
    var r0 = st.ring[0] * k, r1 = st.ring[1] * k, gap = st.gap * k, per = 2 * Math.PI * Math.sqrt((a * a + b * b) / 2);
    var n = Math.floor(per / gap);
    for (i = 0; i < n; i++) {
      var t = (i / n) * Math.PI * 2, rr = (i % 2 ? r0 : r1);
      var px = L.cx + Math.cos(t) * (a + rr), py = L.cy + Math.sin(t) * (b + rr);
      if (py < L.hudTop + L.hudH || px < 0 || px > W) continue;
      g.save(); g.translate(px, py);
      if (st.decor === 'diamond') {
        g.rotate(Math.PI / 4); g.strokeStyle = '#FF3CAC'; g.lineWidth = 1.6 * k; g.shadowColor = '#FF3CAC'; g.shadowBlur = 6 * k;
        g.strokeRect(-5 * k, -5 * k, 10 * k, 10 * k);
      } else if (i % 3 === 2) {   // F crate
        g.fillStyle = '#8B5A2B'; g.strokeStyle = '#111'; g.lineWidth = 1.2 * k;
        g.fillRect(-8 * k, -8 * k, 16 * k, 16 * k); g.strokeRect(-8 * k, -8 * k, 16 * k, 16 * k);
      } else {                    // F polygon tree
        var s2 = (i % 3 ? 1 : 1.3) * k;
        g.fillStyle = '#2F6B2A'; g.strokeStyle = '#111'; g.lineWidth = 1.2 * k;
        g.beginPath(); g.moveTo(0, -12 * s2); g.lineTo(9 * s2, 8 * s2); g.lineTo(-9 * s2, 8 * s2); g.closePath(); g.fill(); g.stroke();
      }
      g.restore();
    }
    // floor
    g.save(); g.beginPath(); g.ellipse(L.cx, L.cy, a, b, 0, 0, Math.PI * 2); g.fillStyle = st.floor; g.fill();
    if (st.floor2) {         // F: low-contrast checker (two close greys, as Art asked)
      g.clip(); g.fillStyle = st.floor2; var c = st.checkPt * k;
      for (var yy = 0, row = 0; yy < H; yy += c, row++) for (var xx = (row % 2) * c; xx < W; xx += 2 * c) g.fillRect(xx, yy, c, c);
    }
    g.restore();
    // wall layers: `from`/`to` in pt from the collision edge (positive = outside)
    st.wall.forEach(function (Lr) {
      var col = Lr[0], al = Lr[1], from = Lr[2] * k, to = Lr[3] * k, kind = Lr[4];
      var mid = (from + to) / 2, wdt = to - from;
      g.save(); g.globalAlpha = al; g.strokeStyle = col; g.lineWidth = wdt;
      if (kind === 'shadow') {   // offset (+4,+6) but clipped to outside the collision edge
        g.beginPath(); g.rect(0, 0, W, H); g.ellipse(L.cx, L.cy, a, b, 0, 0, Math.PI * 2, true); g.clip('evenodd');
        g.beginPath(); g.ellipse(L.cx + 4 * k, L.cy + 6 * k, a + mid, b + mid, 0, 0, Math.PI * 2); g.stroke();
      } else {
        if (kind === 'dash') g.setLineDash([12 * k, 12 * k]);
        g.beginPath(); g.ellipse(L.cx, L.cy, a + mid, b + mid, 0, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    });
    drawBlock(g, st);
    if (st.scanlines) {      // F: 10% black scanlines, under the HUD
      g.save(); g.fillStyle = 'rgba(0,0,0,0.10)';
      for (i = L.hudTop + L.hudH; i < H; i += 4 * k) g.fillRect(0, i, W, 1.3 * k);
      g.restore();
    }
  }

  function clearSkids() {
    skidCtx.setTransform(1, 0, 0, 1, 0, 0);
    skidCtx.clearRect(0, 0, skidLayer.width, skidLayer.height);
    skidCtx.setTransform(DPR, 0, 0, DPR, -L.box.x * DPR, -L.box.y * DPR);
    skidCtx.lineCap = 'round';
  }

  // ---------- storage ----------
  function safeStorage() {
    var mem = {};
    var ok = false;
    try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); ok = true; } catch (e) { ok = false; }
    function get(k) { try { return ok ? localStorage.getItem(k) : (k in mem ? mem[k] : null); } catch (e) { return null; } }
    function set(k, v) { try { if (ok) localStorage.setItem(k, v); else mem[k] = v; } catch (e) { mem[k] = v; } }
    return {
      get: get, set: set,
      del: function (k) { try { if (ok) localStorage.removeItem(k); delete mem[k]; } catch (e) {} },
      getJSON: function (k, d) { try { var s = get(k); return s ? JSON.parse(s) : d; } catch (e) { return d; } },
      setJSON: function (k, v) { set(k, JSON.stringify(v)); }
    };
  }

  // ---------- best run + ghost (per variant) ----------
  function bestKey() { return 'drifty.best.' + mode + '.' + cfg['arena.classic.width'] + 'x' + cfg['arena.classic.height'] + (cfg['arena.block'] && cfg['arena.block'] !== 'none' ? '.' + cfg['arena.block'] : ''); }
  var best = null; // {dist, secs, g: [x,y,h,dist,...] every 2 ticks}
  function loadBest() { best = LS.getJSON(bestKey(), null); }

  // ---------- run logs ----------
  var LOG_KEY = 'drifty.logs';
  function appendLog(entry) {
    var logs = LS.getJSON(LOG_KEY, []);
    logs.push(entry);
    if (logs.length > 400) logs = logs.slice(logs.length - 400);
    LS.setJSON(LOG_KEY, logs);
  }

  // ---------- input ----------
  var touchCount = 0, pressedSinceStep = false, mouseDown = false, keyDown = false;
  function anyHeld() { return touchCount > 0 || mouseDown || keyDown; }
  function onPress(px, py) {
    pressedSinceStep = true;
    audio.unlock();
    handleTap(px, py);
  }
  canvas.addEventListener('touchstart', function (e) {
    e.preventDefault();
    var wasZero = touchCount === 0;
    touchCount = e.touches.length;
    if (wasZero && touchCount > 0) { var t = e.changedTouches[0]; onPress(t.clientX, t.clientY); }
  }, { passive: false });
  function touchEnd(e) { e.preventDefault(); touchCount = e.touches.length; }
  canvas.addEventListener('touchend', touchEnd, { passive: false });
  canvas.addEventListener('touchcancel', touchEnd, { passive: false });
  canvas.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
  canvas.addEventListener('mousedown', function (e) { if (e.button !== 0) return; mouseDown = true; onPress(e.clientX, e.clientY); });
  window.addEventListener('mouseup', function () { mouseDown = false; });
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space' && !e.repeat && !panelOpen()) { e.preventDefault(); keyDown = true; onPress(-1, -1); }
  });
  window.addEventListener('keyup', function (e) { if (e.code === 'Space') keyDown = false; });
  // Block Safari gestures, zoom, long-press menus and text selection.
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); }, { passive: false }); });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('dblclick', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('touchmove', function (e) {
    if (!e.target.closest || !e.target.closest('.scroll')) e.preventDefault();
  }, { passive: false });
  document.addEventListener('selectstart', function (e) { if (!e.target.closest || !e.target.closest('input')) e.preventDefault(); });

  // ---------- game state ----------
  var state = 'ready';        // ready | run | crash | result | paused
  var run = null, prev = null, runStartWall = 0, crashWall = 0, lastEndWall = 0, lastRun = null;
  var ghostSamples = [], wheelPrev = null, flares = [], smoke = [], newBest = false, runsThisSession = 0;
  var buttons = [];           // canvas buttons on ready/result screens

  function newSeed() { return (Math.floor(performance.now() * 1000) ^ (Date.now() >>> 0) ^ Math.floor(Math.random() * 4294967296)) >>> 0; }

  function startRun() {
    buildConfig();
    if (!L.ppm || cfg['arena.classic.width'] / 2 !== L.a || cfg['arena.classic.height'] / 2 !== L.b) layout();
    loadBest();
    run = Sim.createRun(cfg, newSeed());
    prev = snapshot(run);
    ghostSamples = [];
    wheelPrev = null; flares = []; smoke = []; newBest = false; crashFx = null;
    clearSkids();
    var now = performance.now();
    run.retryMs = lastEndWall ? Math.round(now - lastEndWall) : null;
    runStartWall = now;
    acc = 0; lastFrame = now;
    state = 'run';
    runsThisSession++;
    audio.runStart();
  }

  function snapshot(r) { return { x: r.x, y: r.y, h: r.heading }; }

  function endRun() {
    var s = Sim.summary(run);
    s.at = new Date().toISOString();
    s.variant = VARIANT;
    s.car = sprites[carVariant] ? carVariant : 'drawn';
    s.carId = carId;
    s.carArt = styleId === 'a' && NEON ? 'neon-v1' : 'drawn';
    s.cam = camMode;
    s.style = styleId;
    s.grip = gripMode || cfg['drift.first_mode'];
    s.warmup = cfg['speed.warmup_rise'];
    s.easy = cfg['speed.rise_delay'];
    s.chaseZoom = camMode === 'chase_rotate' ? chaseZoom : null;
    s.block = cfg['arena.block'];
    s.tests = testSwitches();
    s.retryMs = run.retryMs;
    s.session = sessionId;
    s.nthInSession = runsThisSession;
    s.tuned = VARIANT === 'tune' && Object.keys(tuneOverrides).length > 0 ? tuneOverrides : undefined;
    appendLog(s);
    lastRun = s;
    newBest = !best || run.distance > best.dist;
    if (newBest) {
      best = { dist: run.distance, secs: run.tick / Sim.HZ, g: ghostSamples };
      LS.setJSON(bestKey(), best);
    }
  }

  var sessionId = Math.floor(Date.now() / 1000).toString(36);

  // ---------- fixed-step loop ----------
  var acc = 0, lastFrame = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.25, (now - lastFrame) / 1000);
    lastFrame = now;
    if (state === 'run') {
      acc += dt;
      var steps = 0;
      while (acc >= Sim.DT && steps < 8) {
        prev = snapshot(run);
        var held = anyHeld() || pressedSinceStep;
        pressedSinceStep = false;
        Sim.step(run, held);
        afterStep();
        acc -= Sim.DT; steps++;
        if (run.over) break;
      }
      if (steps >= 8) acc = 0;
      if (run.over) {
        endRun();
        if (run.endReason === 'crash') { state = 'crash'; crashWall = now; startCrashFx(run, now); audio.crash(); vibrate(60); }
        else { state = 'result'; crashWall = now; audio.finish(); vibrate([30, 40, 30]); }
        lastEndWall = now;
      }
    } else if (state === 'crash') {
      if (now - crashWall > freezeMs()) { state = 'result'; }
    }
    if (state === 'result' && !readyTinked && now - crashWall > retryLockMs()) { readyTinked = true; if (neonCrash()) audio.sprite('crash_ready_neon'); else audio.tink(); }
    render(state === 'run' ? Math.min(1, acc / Sim.DT) : 1, now);
  }
  var readyTinked = false;
  function freezeMs() { return 350; }
  function retryLockMs() { return 450; }

  function afterStep() {
    // ghost samples every 2 ticks
    if (run.tick % 2 === 0) ghostSamples.push(+run.x.toFixed(2), +run.y.toFixed(2), +run.heading.toFixed(3), +run.distance.toFixed(1));
    // skid marks (persistent for the whole run)
    var slipDeg = Math.abs(run.slip) * 180 / Math.PI;
    var fx = Math.sin(run.heading), fy = -Math.cos(run.heading), rx = Math.cos(run.heading), ry = Math.sin(run.heading);
    var back = run.cfg['car.length'] * 0.32, side = run.cfg['car.width'] * 0.4;
    var w = [run.x - fx * back + rx * side, run.y - fy * back + ry * side, run.x - fx * back - rx * side, run.y - fy * back - ry * side];
    if (wheelPrev && slipDeg > run.cfg['skid.min_angle']) {
      var alpha = Math.min(0.6, 0.12 + slipDeg / 60);
      skidCtx.strokeStyle = 'rgba(' + skidRgb() + ',' + (styleId === 'e' ? alpha : Math.min(alpha, ST().skidAlpha)).toFixed(3) + ')';
      skidCtx.lineWidth = Math.max(1, 0.38 * L.ppm);
      skidCtx.beginPath();
      skidCtx.moveTo(sx(wheelPrev[0]), sy(wheelPrev[1])); skidCtx.lineTo(sx(w[0]), sy(w[1]));
      skidCtx.moveTo(sx(wheelPrev[2]), sy(wheelPrev[3])); skidCtx.lineTo(sx(w[2]), sy(w[3]));
      skidCtx.stroke();
    }
    wheelPrev = w;
    // Smoke (drawing only): thickens with the slide angle, capped so it never hides the car or the wall.
    if (slipDeg > run.cfg['skid.min_angle'] + 4 && smoke.length < (styleId === 'a' ? 24 : 60) && Math.random() < Math.min(0.9, slipDeg / 40)) {
      var side2 = Math.random() < 0.5 ? 0 : 2;
      smoke.push({ x: w[side2], y: w[side2 + 1], vx: (Math.random() - 0.5) * 1.2, vy: (Math.random() - 0.5) * 1.2,
                   r0: 0.5 + slipDeg / 90, t: performance.now(), life: 600 + Math.random() * 300, a: Math.min(0.32, 0.1 + slipDeg / 160) });
    }
    // near-miss feedback: a flare on the wall (never sparks: sparks read as contact)
    var ev = run.events[run.events.length - 1];
    if (ev && ev[0] === run.tick && ev[1] === 'near') {
      // The closest point on whatever the car skimmed, the centre block or the outer wall (bug, Can 27 Dec
      // 07:54: it used the outer ellipse only, so a pass on the block flared at the outer wall).
      var wd = Sim.clearance(run);
      flares.push({ x: wd.cx, y: wd.cy, t: performance.now() });
      audio.near(); vibrate(15);
    }
    audio.update(run);
  }

  // ---------- taps on menus ----------
  function handleTap(px, py) {
    if (panelOpen()) return;
    if (state === 'ready' || state === 'paused' || (state === 'result' && performance.now() - crashWall > retryLockMs())) {
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) { pressedSinceStep = false; b.fn(); return; }
      }
      if (state === 'paused') { state = 'run'; Sim.ignoreNextTouch(run); acc = 0; lastFrame = performance.now(); pressedSinceStep = true; return; }
      readyTinked = false;
      startRun();
      pressedSinceStep = true; // this touch is the start touch
    }
  }

  // ---------- pause when the app goes to the background ----------
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'run') { state = 'paused'; touchCount = 0; mouseDown = false; keyDown = false; }
    audio.suspend(document.hidden);
  });

  // ---------- rendering ----------
  // ---------- camera test: fixed (default) or follow_zoom (02 §1, 23 Dec). Drawing only. ----------
  // First-drift grip test (Can, 24 Dec; 02 owns the values): ?grip=off|first|every, or the start-screen button.
  var gripMode = (function () {
    var m = /[?&]grip=(off|first062|first|every|mid|soft1|soft2|soft3)(?![0-9a-z])/.exec(location.search);
    if (m) { LS.set('drifty.grip27c', m[1]); return m[1]; }
    // Can's core feel (27 Dec 01:19): grip "All" is the /next/ default. New storage keys (…27) so a setting
    // saved before that decision (warm-up, easy, grip) can't carry over.
    // 01:26 update: no random grip. The default is 'mid' (every drift, fixed 0.675, no speed link) until Can
    // picks one of the speed-linked soft curves. New key (…27b) so the 01:19 'every' default doesn't stick.
    var v = LS.get('drifty.grip27c'); return { off: 1, first: 1, first062: 1, every: 1, mid: 1, soft1: 1, soft2: 1, soft3: 1 }[v] ? v : (BOOT.next ? 'soft1' : null);
  })();
  // Launch Soft 1 "Calm" (bible 07:54, corrected 10:30): 02's 07:55 retune, 0.675 at <= 20 m/s -> 0.55 at 35 m/s, 0.5 s.
  var SOFT1 = { 'drift.first_mode': 'soft', 'drift.soft_speed_lo': 20, 'drift.soft_speed_hi': 35, 'drift.soft_grip_lo': 0.675, 'drift.soft_grip_hi': 0.55, 'drift.soft_time_lo': 0.5, 'drift.soft_time_hi': 0.5 };
  var GRIP_LABEL = { off: 'Grip: Normal', first: 'Grip: 1st', first062: 'Grip: 0.62', every: 'Grip: Random', mid: 'Grip: Fixed', soft1: 'Grip: Calm', soft2: 'Grip: Soft 2', soft3: 'Grip: Soft 3' };
  function gripOverride() {
    if (!gripMode) return null;
    if (gripMode === 'first062') return { 'drift.first_mode': 'first', 'drift.first_grip_min': 0.62, 'drift.first_grip_max': 0.62 };
    if (gripMode === 'mid') return { 'drift.first_mode': 'every', 'drift.first_grip_min': 0.675, 'drift.first_grip_max': 0.675 };
    // Speed-linked soft starts (03's first candidates for 02 to retune; Can picks by feel). Grip eases back
    // to normal over the time shown. 20 m/s = the start speed, 35 m/s = a long run.
    // soft1 "Calm" = Can's launch pick (see SOFT1).
    // soft2 / soft3 = 02's 07:55 retune (from 0.675 / 0.5 s at ≤ 20 m/s), testing only.
    if (gripMode === 'soft1') return SOFT1;
    if (gripMode === 'soft2') return { 'drift.first_mode': 'soft', 'drift.soft_speed_lo': 20, 'drift.soft_speed_hi': 35, 'drift.soft_grip_lo': 0.675, 'drift.soft_grip_hi': 0.675, 'drift.soft_time_lo': 0.5, 'drift.soft_time_hi': 0.8 };
    if (gripMode === 'soft3') return { 'drift.first_mode': 'soft', 'drift.soft_speed_lo': 20, 'drift.soft_speed_hi': 35, 'drift.soft_grip_lo': 0.675, 'drift.soft_grip_hi': 0.55, 'drift.soft_time_lo': 0.5, 'drift.soft_time_hi': 0.8 };
    return { 'drift.first_mode': gripMode };
  }
  // Easy-start test (02, 26 Dec, Can's "easy part ~30 s"): top and minimum speed stay flat for 20 or 30 s.
  var easyMode = (function () {
    var m = /[?&]easy=(off|20|30)(?![0-9])/.exec(location.search);
    if (m) { LS.set('drifty.easy27', m[1]); return m[1] === 'off' ? 0 : +m[1]; }
    var v = LS.get('drifty.easy27'); return v === '20' ? 20 : v === '30' ? 30 : 0;
  })();
  // Centre-block test (Can, 26 Dec 22:19 / 22:21): a block in the middle, start moved to the left lane.
  var BLOCK_ORDER = ['none', 'round', 'small', 'oval', 'stadium'];
  var blockMode = (function () {
    var m = /[?&]block=(none|off|round|small|oval|stadium)(?![a-z])/.exec(location.search);
    // Can's final arena (27 Dec 00:13): the oval block is the default on /next/. New storage key, so an
    // older Off/Round choice on a phone doesn't stick; ?block= and the button still switch it for 02.
    if (m) { var v = m[1] === 'off' ? 'none' : m[1]; LS.set('drifty.block2', v); return v; }
    var s = LS.get('drifty.block2'); return BLOCK_ORDER.indexOf(s) >= 0 ? s : (BOOT.next ? 'oval' : 'none');
  })();
  // 02's tuned block size (27 Dec): ?blocksize=1|0.85, or the Size button. 1 = the 16 x 40 Can chose.
  var blockSize = (function () {
    var m = /[?&]blocksize=(0\.85|1)(?![0-9.])/.exec(location.search);
    if (m) { LS.set('drifty.blocksize27', m[1]); return +m[1]; }
    return LS.get('drifty.blocksize27') === '0.85' ? 0.85 : 1;
  })();
  function blockKey() { return blockMode === 'oval' && blockSize === 0.85 ? 'oval85' : blockMode; }
  // Test switches that change the rules and aren't approved (bible 27 Dec 01:12: show clearly which are on).
  function testSwitches() {
    var on = [], g = BOOT.next ? (gripMode !== 'soft1' ? gripMode || 'off' : null) : (gripMode && gripMode !== 'off' ? gripMode : null);
    if (g) on.push(GRIP_LABEL[g].replace('Grip: ', 'Grip '));
    if (blockKey() !== 'oval') on.push('Block ' + blockKey());
    if (warmMode === 'warm') on.push('Warm-up');
    if (easyMode) on.push('Easy ' + easyMode + ' s');
    return on;
  }
  function resetTests() {
    gripMode = BOOT.next ? 'soft1' : 'off'; LS.set('drifty.grip27c', gripMode);
    blockMode = 'oval'; LS.set('drifty.block2', 'oval'); blockSize = 1; LS.set('drifty.blocksize27', '1');
    warmMode = 'normal'; LS.set('drifty.start27', 'normal');
    easyMode = 0; LS.set('drifty.easy27', 'off');
    buildConfig();
  }
  function blockSpec() { return Sim.BLOCKS[cfg && cfg['arena.block']] || null; }
  function startPos() { var bl = blockSpec(); return bl ? { x: bl.start.x, y: bl.start.y } : { x: 0, y: L.b * cfg['start.y_frac'] }; }
  // Island outline in screen pixels, grown outward by `grow` px (drawing only; the sim uses its own polygon).
  function islandPath(g, grow) {
    var is = blockSpec().island, ox = L.cx + is.x * L.ppm, oy = L.cy + is.y * L.ppm;
    if (is.r != null) { g.arc(ox, oy, Math.max(0.5, is.r * L.ppm + grow), 0, Math.PI * 2); return; }
    var ha = is.w / 2 * L.ppm + grow, hb = is.h / 2 * L.ppm + grow, e = 2 / (is.n || 2);
    for (var i = 0; i <= 96; i++) {
      var t = 2 * Math.PI * i / 96, c = Math.cos(t), sn = Math.sin(t);
      var px = ox + ha * (c < 0 ? -1 : 1) * Math.pow(Math.abs(c), e), py = oy + hb * (sn < 0 ? -1 : 1) * Math.pow(Math.abs(sn), e);
      if (i) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.closePath();
  }
  // The block: outside colour inside it, then the same wall layers as the outer wall, mirrored (outside = into the block).
  function drawBlock(g, st) {
    if (!blockSpec()) return;
    var k = L.ppm / 7.2;
    if (st && styleId === 'a') { drawNeonBlock(g, k); return; }
    g.save(); g.beginPath(); islandPath(g, 0); g.fillStyle = st ? (st.outside || C.outside) : C.ink; g.fill(); g.restore();
    if (!st) {   // style E: ink band like the outer wall
      var wpx = L.wallM * L.ppm;
      g.save(); g.beginPath(); islandPath(g, -wpx / 2); g.lineWidth = wpx; g.strokeStyle = C.ink; g.stroke(); g.restore();
      return;
    }
    if (st.outsideGrid) {
      g.save(); g.beginPath(); islandPath(g, 0); g.clip(); g.strokeStyle = st.outsideGrid; g.lineWidth = 1;
      for (var i = 0; i < W; i += 39 * k) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, H); g.stroke(); }
      for (i = 0; i < H; i += 39 * k) { g.beginPath(); g.moveTo(0, i); g.lineTo(W, i); g.stroke(); }
      g.restore();
    }
    st.wall.forEach(function (Lr) {
      if (Lr[4] === 'shadow') return;
      var from = Lr[2] * k, to = Lr[3] * k, mid = (from + to) / 2;
      g.save(); g.globalAlpha = Lr[1]; g.strokeStyle = Lr[0]; g.lineWidth = to - from;
      if (Lr[4] === 'dash') g.setLineDash([12 * k, 12 * k]);
      g.beginPath(); islandPath(g, -mid); g.stroke(); g.restore();
    });
  }
  // Art's block-neon-v1 (tokens.a.json v1.2 arena.block): the tube's OUTER edge is the collision edge.
  function drawNeonBlock(g, k) {
    var is = blockSpec().island, semiPt = (is.r != null ? is.r : Math.min(is.w, is.h) / 2) * 7.2, i;
    g.save(); g.beginPath(); islandPath(g, 0); g.fillStyle = '#0A0A1F'; g.fill(); g.clip();
    g.fillStyle = 'rgba(180,140,255,0.10)';             // diamond tile, 13 pt pitch, 2.2 pt
    var pitch = 13 * k, sz = 2.2 * k;
    for (var yy = 0, row = 0; yy < H; yy += pitch, row++) for (var xx = (row % 2) * pitch / 2; xx < W; xx += pitch) {
      g.beginPath(); g.moveTo(xx, yy - sz); g.lineTo(xx + sz, yy); g.lineTo(xx, yy + sz); g.lineTo(xx - sz, yy); g.closePath(); g.fill();
    }
    g.restore();
    function ring(grow, width, color, alpha) { g.save(); g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = width; g.beginPath(); islandPath(g, grow); g.stroke(); g.restore(); }
    ring(1.5 * k, 3 * k, '#2DE2E6', 0.2);                // floor-side soft glow, 0-3 pt
    g.save(); g.beginPath(); islandPath(g, 0); g.clip();  // everything else stays inside the block
    ring(-12.25 * k, 17.5 * k, '#FF3CAC', 0.35);         // pink glow 3.5-21 pt in
    ring(-3.5 * k, 7 * k, '#2DE2E6', 1);                 // cyan tube 0-7 pt in
    if (semiPt >= 45) { ring(-24 * k, 1.6 * k, '#B48CFF', 0.55); ring(-34 * k, 1.4 * k, '#FF3CAC', 0.45); }
    else if (semiPt >= 35) ring(-24 * k, 1.6 * k, '#B48CFF', 0.55);
    g.restore();
  }
  // Chase-zoom test (Can, 26 Dec 13:34: "zoom out a bit"): the chase view's width x 1 / 1.25 / 1.5.
  var chaseZoom = (function () {
    var m = /[?&]chasezoom=(1\.25|1\.5|1)(?![0-9.])/.exec(location.search);
    if (m) { LS.set('drifty.chasezoom', m[1]); return +m[1]; }
    var v = LS.get('drifty.chasezoom'); return v === '1' ? 1 : v === '1.5' ? 1.5 : 1.25;   // default 1.25 (Can's pick, 26 Dec 16:39)
  })();
  // Warm-up test (02, 26 Dec: "starts a bit slow"): the top speed rises 0.25 m/s per s faster for 15 s.
  var warmMode = (function () {
    var m = /[?&]start=(normal|warm)/.exec(location.search);
    if (m) { LS.set('drifty.start27', m[1]); return m[1]; }
    return LS.get('drifty.start27') === 'warm' ? 'warm' : 'normal';
  })();
  var camMode = (function () {
    var m = /[?&]cam=(fixed|follow|chase)/.exec(location.search);
    if (m) { var v = m[1] === 'follow' ? 'follow_zoom' : m[1] === 'chase' ? 'chase_rotate' : 'fixed'; LS.set('drifty.cam', v); return v; }
    var s = LS.get('drifty.cam'); return s === 'follow_zoom' || s === 'chase_rotate' ? s : 'fixed';
  })();
  var cam = null; // { x, y, z } smoothed
  var chase = null; // { th, z, t } for the chase camera

  // Chase camera (cam.mode = chase_rotate): the car's direction of travel always points up the screen and
  // the arena turns around it. Drawing only: physics, replays and the bot are untouched.
  // Fairness for the chase view (02 spec 26 Dec, 1.3): where the car is after cam.ahead_s if the player
  // keeps the current input, and if they switch. Two cloned short runs; drawing only.
  function chaseFutures(r) {
    var n = Math.round(cfg['cam.ahead_s'] * Sim.HZ), out = [];
    [r.rawHeld, !r.rawHeld].forEach(function (held) {
      var f = Sim.cloneRun(r);
      for (var i = 0; i < n && !f.over; i++) Sim.step(f, held);
      out.push([f.x, f.y]);
    });
    return out;
  }
  function applyChase(r, x, y, now) {
    var c = cfg, vh = (H - Math.max(safeBottom, 8) - (L.hudTop + L.hudH)) / L.ppm, vw = W / L.ppm;
    var lock = c['cam.chase_lock'] === 'body' ? r.heading : r.velAngle;
    if (!chase || state === 'ready') chase = { th: lock, z: 1, t: now, t0: now };
    var dt = Math.min(0.1, Math.max(0, (now - chase.t) / 1000)); chase.t = now;
    if (state === 'run') {
      var d = lock - chase.th; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      var stepA = d * (1 - Math.exp(-dt / Math.max(0.01, c['cam.chase_tau'])));
      var maxStep = c['cam.chase_max_rate'] * Math.PI / 180 * dt;
      chase.th += Math.max(-maxStep, Math.min(maxStep, stepA));
    }
    // Zoom from the view width rule: half width = max(17, 0.6 x speed + 2) m.
    var hw = Math.min(27, Math.max(c['cam.chase_hw_min'], c['cam.chase_hw_per_ms'] * r.speed + c['cam.chase_hw_add']) * chaseZoom);   // cam.chase_hw_max 27 m (02 §5); fairness may still widen it
    var z = (vw / 2) / hw, cy = c['cam.chase_car_y'];
    // Both futures must stay on screen with a 2 m margin, or the view zooms out (never rotates faster).
    if (state === 'run') {
      var cs = Math.cos(chase.th), sn = Math.sin(chase.th);
      chaseFutures(r).forEach(function (p) {
        var ex = p[0] - r.x, ey = p[1] - r.y;
        var side = Math.abs(ex * cs + ey * sn), fwd = ex * sn - ey * cs;   // in the view: +fwd = up the screen
        if (side > 0) z = Math.min(z, (vw / 2) / (side + 2));
        if (fwd > 0) z = Math.min(z, cy * vh / (fwd + 2));
        else z = Math.min(z, (1 - cy) * vh / (-fwd + 2));
      });
    }
    z = Math.max(0.5, z);
    chase.z += (z - chase.z) * Math.min(1, dt * 4);
    // Run start: blend from the whole-arena view into the chase view over cam.chase_blend.
    var b = state === 'run' ? Math.min(1, (now - chase.t0) / 1000 / Math.max(0.01, c['cam.chase_blend'])) : 1;
    b = b * b * (3 - 2 * b);
    var top = L.hudTop + L.hudH;
    var ax = W / 2, ay = top + cy * vh * L.ppm, zz = 1 + (chase.z - 1) * b, th = chase.th * b;
    // At b = 0 the arena sits where the fixed view draws it; at b = 1 the car is at the anchor point.
    ctx.translate(sx(x) + (ax - sx(x)) * b, sy(y) + (ay - sy(y)) * b);
    ctx.scale(zz, zz);
    ctx.rotate(-th);
    ctx.translate(-sx(x), -sy(y));
  }

  function cameraFor(r, x, y) {
    var c = cfg, bw = 2 * (L.a + L.wallM), bh = 2 * (L.b + L.wallM);
    var top = L.box.y, vw = W / L.ppm, vh = (H - Math.max(safeBottom, 8) - (L.hudTop + L.hudH)) / L.ppm;
    var span = Math.max(1, c['cam.zoom_full_at'] - c['speed.start']);
    var u = Math.min(1, Math.max(0, ((r ? r.speed : c['speed.start']) - c['speed.start']) / span));
    var z = c['cam.zoom_start'] + (1 - c['cam.zoom_start']) * u;
    // Cap the zoom so at least cam.min_visible of the arena is always on screen.
    for (var k = 0; k < 40 && z > 1; k++) {
      var frac = Math.min(1, vw / z / bw) * Math.min(1, vh / z / bh);
      if (frac >= c['cam.min_visible']) break;
      z -= 0.01;
    }
    z = Math.max(1, z);
    var sp = r ? r.speed : 0, dx = r ? Math.sin(r.velAngle) : 0, dy = r ? -Math.cos(r.velAngle) : -1;
    function place(zz) {
      var lead = c['cam.lead_frac'] * (vh / zz) / 2;
      var fx = x + dx * lead, fy = y + dy * lead;
      var hw = Math.max(0, bw / 2 - vw / zz / 2), hh = Math.max(0, bh / 2 - vh / zz / 2);
      return { x: Math.min(hw, Math.max(-hw, fx)), y: Math.min(hh, Math.max(-hh, fy)), z: zz };
    }
    // Fairness (02, cam.ahead_s): the point the car reaches in ahead_s must be on screen with a margin,
    // or the camera zooms out further until it is (down to the whole arena at z = 1).
    var ahead = sp * c['cam.ahead_s'], tx = x + dx * ahead, ty = y + dy * ahead, m = 2;
    var p = place(z);
    for (var it = 0; it < 40 && z > 1; it++) {
      if (Math.abs(tx - p.x) <= vw / z / 2 - m && Math.abs(ty - p.y) <= vh / z / 2 - m) break;
      z = Math.max(1, z - 0.01); p = place(z);
    }
    return p;

  }

  function applyCamera(alpha, r, now) {
    if (camMode === 'fixed' || !r || state === 'ready') { cam = null; chase = null; return; }
    var x = r.x, y = r.y;
    if (state === 'run' && prev) { x = prev.x + (r.x - prev.x) * alpha; y = prev.y + (r.y - prev.y) * alpha; }
    var top = L.hudTop + L.hudH, bottom = H - Math.max(safeBottom, 8) - 8;
    ctx.beginPath(); ctx.rect(0, top, W, bottom - top); ctx.clip();   // the HUD band never covers the arena
    if (camMode === 'chase_rotate') { applyChase(r, x, y, now); return; }
    var t = cameraFor(r, x, y);
    if (!cam) cam = t;
    else { cam.x += (t.x - cam.x) * 0.18; cam.y += (t.y - cam.y) * 0.18; cam.z += (t.z - cam.z) * 0.1; }
    ctx.translate(L.cx, L.cy); ctx.scale(cam.z, cam.z); ctx.translate(-(L.cx + cam.x * L.ppm), -(L.cy + cam.y * L.ppm));
  }

  function render(alpha, now) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (camMode !== 'fixed' && run && state !== 'ready') { ctx.fillStyle = C.outside; ctx.fillRect(0, 0, W, H); }
    ctx.save();
    var shk = crashShake(now); if (shk) ctx.translate(shk[0], shk[1]);
    applyCamera(alpha, run, now);
    if (camMode === 'chase_rotate' && run && state !== 'ready') {   // the outside area reaches past the arena box when turned
      ctx.fillStyle = C.outside; ctx.fillRect(L.box.x - W, L.box.y - H, L.box.w + 2 * W, L.box.h + 2 * H);
    }
    ctx.drawImage(staticLayer, 0, 0, W, H);
    ctx.drawImage(skidLayer, L.box.x, L.box.y, L.box.w, L.box.h);

    var r = run;
    // smoke puffs (under the car, over the skids)
    var SMOKE = { e: '170,165,160', a: '150,110,220', f: '190,190,190' }[styleId];
    for (var si = smoke.length - 1; si >= 0; si--) {
      var p = smoke[si], age = (now - p.t) / p.life;
      if (age > 1) { smoke.splice(si, 1); continue; }
      var px = p.x + p.vx * age, py = p.y + p.vy * age;
      if (styleId === 'a' && NEON && neonImg && neonImg.complete) {      // Art: scale 0.33 -> 0.83, alpha 0.6 -> 0
        if (neonFrame('smoke_puff', px, py, 0, 0.6 * (1 - age), 0.33 + 0.5 * age)) continue;
      }
      ctx.fillStyle = 'rgba(' + SMOKE + ',' + (p.a * (1 - age)).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(sx(px), sy(py), (p.r0 + age * 1.6) * L.ppm, 0, Math.PI * 2); ctx.fill();
    }
    // flares
    for (var i = flares.length - 1; i >= 0; i--) {
      var f = flares[i], age = (now - f.t) / 450;
      if (age > 1) { flares.splice(i, 1); continue; }
      ctx.save(); ctx.globalAlpha = 1 - age; ctx.fillStyle = C.flare;
      ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), (0.8 + age * 2.2) * L.ppm, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    // ghost of the best run
    if (best && best.g && best.g.length && r && (state === 'run' || state === 'paused')) {
      var gi = Math.max(0, Math.floor(r.tick / 2) - 1) * 4;
      if (gi + 2 < best.g.length) drawCar(best.g[gi], best.g[gi + 1], best.g[gi + 2], true, 0);
    }
    // Neon Night crash: scorch on the wall, then the violet world dim under the car (Art crash-neon-v1)
    if (crashFx && neonCrash()) drawCrashUnder(now);
    // car
    if (r) {
      var x = r.x, y = r.y, h = r.heading;
      if (state === 'run' && prev) { x = prev.x + (r.x - prev.x) * alpha; y = prev.y + (r.y - prev.y) * alpha; h = prev.h + (r.heading - prev.h) * alpha; }
      drawCar(x, y, h, false, r.over ? 0 : r.nextDir, r.rawHeld && !r.ignoreTouch);
      if (r.contact && (state === 'crash' || state === 'result')) {
        if (crashFx && neonCrash()) drawCrashOver(now); else drawImpact(r.contact[0], r.contact[1], now);
      }
    } else {
      var sp = startPos(); drawCar(sp.x, sp.y, 0, false, 1, false);
    }
    ctx.restore();
    if (crashFx && neonCrash()) drawCrashFlash(now);
    drawHud(now);
    // "Speed up!" callout when the easy-start plateau ends (02 spec §6)
    if (run && state === 'run' && cfg['speed.rise_delay'] > 0) {
      var tr = run.tick * Sim.DT - cfg['speed.rise_delay'];
      if (tr >= 0 && tr < 1.2) {
        if (!run._speedUp) { run._speedUp = true; audio.near(); vibrate(20); }
        ctx.save(); ctx.globalAlpha = tr < 0.9 ? 1 : (1.2 - tr) / 0.3;
        text('SPEED UP!', W / 2, L.hudTop + L.hudH + 46, 30, styleId === 'a' ? '#FFE45C' : C.ink, 'center', 900);
        ctx.restore();
      }
    }
    buttons = [];
    if (state === 'ready') drawReady();
    if (state === 'paused') drawCenterCard(['Paused', 'Touch to resume'], null);
    if (state === 'result') drawResult(now);
  }

  // Art's Ume v0 sprites (throwaway, art-assets-ume-v0.md): nose points +x, drawn 36 x 22 pt at 7.2 pt/m.
  var SPR = window.DRIFTY_SPRITES || {};
  var sprites = {};
  ['a', 'b', 'c', 'shadow'].forEach(function (k) {
    var src = SPR['ume-v0-' + k];
    if (!src) return;
    var im = new Image(); im.onload = function () { sprites[k] = im; }; im.src = src;
  });
  var carVariant = (function () {
    var m = /[?&]car=([abc])/.exec(location.search);
    if (m) { LS.set('drifty.car', m[1]); return m[1]; }
    return LS.get('drifty.car') || 'a';
  })();

  // Per-car engine voice and skid colour: Art's neon-v1 tokens (tokens.a.json -> cars.<car>), 25 Dec.
  // Cosmetic only. Voice: two oscillators (t2 at sub x pitch, level g2), low-pass cut + cutPerMs x speed,
  // optional amplitude LFO (lfoHz, lfoDepth). Skid colours are Art's for Neon Night; E and F keep their own.
  var CAR_PROFILES = {
    ume:    { name: 'Ume',    voice: { t1: 'sawtooth', t2: 'sawtooth', sub: 1,   g2: 0.6, detune: 7,  base: 55, perMs: 4.2, cut: 600, cutPerMs: 22, lfoHz: 0,  lfoDepth: 0 },    skidA: '255,60,172' },
    matcha: { name: 'Matcha', voice: { t1: 'square',   t2: 'sawtooth', sub: 1,   g2: 0.6, detune: 4,  base: 42, perMs: 3.4, cut: 480, cutPerMs: 18, lfoHz: 0,  lfoDepth: 0 },    skidA: '157,255,92' },
    yuzu:   { name: 'Yuzu',   voice: { t1: 'pulse25',  t2: null,       sub: 1,   g2: 0,   detune: 0,  base: 78, perMs: 5.2, cut: 900, cutPerMs: 26, lfoHz: 18, lfoDepth: 0.3 },  skidA: '255,177,61' },
    ramune: { name: 'Ramune', voice: { t1: 'sawtooth', t2: 'sine',     sub: 0.5, g2: 0.5, detune: 0,  base: 46, perMs: 3.8, cut: 520, cutPerMs: 20, lfoHz: 0,  lfoDepth: 0 },    skidA: '155,123,255' },
    mochi:  { name: 'Mochi',  voice: { t1: 'triangle', t2: 'sawtooth', sub: 1,   g2: 0.6, detune: 10, base: 64, perMs: 4.6, cut: 700, cutPerMs: 24, lfoHz: 7,  lfoDepth: 0.15 }, skidA: '255,255,255' }
  };
  var CAR_ORDER = ['ume', 'matcha', 'yuzu', 'ramune', 'mochi'];
  var carId = (function () {
    var m = /[?&]carid=(ume|matcha|yuzu|ramune|mochi)/.exec(location.search);
    if (m) { LS.set('drifty.carid', m[1]); return m[1]; }
    var v = LS.get('drifty.carid'); return CAR_PROFILES[v] ? v : 'ume';
  })();
  function carProfile() { return CAR_PROFILES[carId] || CAR_PROFILES.ume; }
  function skidRgb() { return styleId === 'a' ? carProfile().skidA : C.skid; }

  // Neon Night cars: Art's neon-v1 atlas (5 approved cars, nose +x, @3x = 1/3 pt per px at 7.2 pt/m).
  var NEON = window.DRIFTY_NEON || null, neonImg = null;
  if (NEON) { neonImg = new Image(); neonImg.src = NEON.img; }
  function neonFrame(name, x, y, h, alpha, scale) {
    var f = NEON && NEON.frames[name];
    if (!f || !neonImg || !neonImg.complete) return false;
    var k = L.ppm / 7.2 / 3 * (scale || 1), w = f.frame.w * k, hh = f.frame.h * k;
    ctx.save(); ctx.translate(sx(x), sy(y)); ctx.rotate(h - Math.PI / 2);
    if (alpha != null) ctx.globalAlpha = alpha;
    ctx.drawImage(neonImg, f.frame.x, f.frame.y, f.frame.w, f.frame.h, -w / 2, -hh / 2, w, hh);
    ctx.restore();
    return true;
  }

  function drawCar(x, y, h, ghost, nextDir, holding) {
    var len = cfg['car.length'] * L.ppm, wid = cfg['car.width'] * L.ppm;
    if (styleId === 'a' && NEON) {
      if (ghost) { if (neonFrame('car_ghost_' + carId, x, y, h)) return; }
      else {
        neonFrame('car_shadow', x, y, h);
        if (neonFrame('car_' + carId, x, y, h)) { drawChevron(x, y, h, len, wid, nextDir, holding); return; }
      }
    }
    if (!ghost && styleId !== 'e') { drawStyledCar(x, y, h); drawChevron(x, y, h, len, wid, nextDir, holding); return; }
    if (!ghost && sprites[carVariant]) {
      // true scale on any screen: the sprite is 7.2 pt per metre at its native size
      var k = L.ppm / 7.2, w = 36 * k, hh = 22 * k;
      if (sprites.shadow) {
        ctx.save(); ctx.translate(sx(x) + 1.5 * k, sy(y) + 2 * k); ctx.rotate(h - Math.PI / 2);
        ctx.drawImage(sprites.shadow, -w / 2, -hh / 2, w, hh); ctx.restore();
      }
      ctx.save(); ctx.translate(sx(x), sy(y)); ctx.rotate(h - Math.PI / 2);
      ctx.drawImage(sprites[carVariant], -w / 2, -hh / 2, w, hh); ctx.restore();
      drawChevron(x, y, h, len, wid, nextDir, holding);
      return;
    }
    ctx.save();
    ctx.translate(sx(x), sy(y)); ctx.rotate(h);
    if (ghost) {
      ctx.fillStyle = C.ghost; roundRect(-wid / 2, -len / 2, wid, len, wid * 0.3); ctx.fill();
      ctx.restore(); return;
    }
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; roundRect(-wid / 2 + 1.5, -len / 2 + 2, wid, len, wid * 0.32); ctx.fill();
    // body
    ctx.fillStyle = C.red; ctx.strokeStyle = C.ink; ctx.lineWidth = Math.max(1.5, L.ppm * 0.22);
    roundRect(-wid / 2, -len / 2, wid, len, wid * 0.32); ctx.fill(); ctx.stroke();
    // windscreen + roof
    ctx.fillStyle = C.glass; roundRect(-wid * 0.36, -len * 0.2, wid * 0.72, len * 0.2, wid * 0.12); ctx.fill();
    ctx.fillStyle = C.redDark; roundRect(-wid * 0.34, len * 0.02, wid * 0.68, len * 0.26, wid * 0.12); ctx.fill();
    // headlights
    ctx.fillStyle = '#fff6c8';
    ctx.fillRect(-wid * 0.4, -len / 2 + 1, wid * 0.22, len * 0.06); ctx.fillRect(wid * 0.18, -len / 2 + 1, wid * 0.22, len * 0.06);
    ctx.restore();
    drawChevron(x, y, h, len, wid, nextDir, holding);
  }

  // A and F cars: Art's own car designs from its StyleA / StyleF boards (Gate 0 canvas), drawn as
  // vector sprites, nose up (board units: body 84 long). Replaced by Art's PNGs once they can be imported.
  var STYLE_CAR = (function () {
    var defs = '<defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>';
    function img(b) {
      var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="300" viewBox="-32 -50 64 100">' + defs + b + '</svg>';
      var im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); return im;
    }
    return { a: img('<rect x="-25" y="-31" width="11" height="19" rx="4" fill="#1A1424"/><rect x="14" y="-31" width="11" height="19" rx="4" fill="#1A1424"/><rect x="-25" y="13" width="11" height="19" rx="4" fill="#1A1424"/><rect x="14" y="13" width="11" height="19" rx="4" fill="#1A1424"/><rect x="-21" y="-42" width="42" height="84" rx="15" fill="#FF3CAC" stroke="#FFE45C" stroke-width="2" filter="url(#glow)"/><polygon points="-21,-27 0,-42 0,42 -21,27" fill="#C8207F" opacity="0.55"/><polygon points="0,-42 21,-27 9,-20" fill="#FFFFFF" opacity="0.22"/><polygon points="-15,-15 15,-15 12,-3 -12,-3" fill="#2DE2E6"/><rect x="-13" y="-3" width="26" height="22" rx="6" fill="#FF7CC8"/><polygon points="-11,21 11,21 14,29 -14,29" fill="#2DE2E6" opacity="0.9"/><circle cx="-12" cy="-37" r="3.6" fill="#FFF6C2"/><circle cx="12" cy="-37" r="3.6" fill="#FFF6C2"/><rect x="-20" y="34" width="40" height="6" rx="3" fill="#1A1424" opacity="0.85"/>'), f: img('<polygon points="-16,-36 22,-30 24,46 -14,46" fill="#000" opacity=".3"/><polygon points="-26,-30 -14,-30 -14,-12 -26,-12" fill="#151515"/><polygon points="14,-30 26,-30 26,-12 14,-12" fill="#151515"/><polygon points="-26,14 -14,14 -14,32 -26,32" fill="#151515"/><polygon points="14,14 26,14 26,32 14,32" fill="#151515"/><polygon points="-12,-44 12,-44 21,-30 21,36 14,42 -14,42 -21,36 -21,-30" fill="#F25C2A"/><polygon points="-12,-44 0,-44 0,42 -14,42 -21,36 -21,-30" fill="#B83A12"/><polygon points="-15,-16 15,-16 12,-3 -12,-3" fill="#2A3550"/><polygon points="-12,-3 12,-3 13,19 -13,19" fill="#FF9466"/><polygon points="-12,-3 0,-3 0,19 -13,19" fill="#B83A12" opacity=".6"/><polygon points="-12,21 12,21 15,30 -15,30" fill="#2A3550"/><polygon points="-15,-41 -8,-41 -8,-37 -15,-37" fill="#FFF6B0"/><polygon points="8,-41 15,-41 15,-37 8,-37" fill="#FFF6B0"/><polygon points="-24,34 24,34 24,41 -24,41" fill="#151515"/>') };
  })();

  function drawStyledCar(x, y, h) {
    var k = L.ppm / 7.2, u = 40 * k / 84, im = STYLE_CAR[styleId];   // same 40 pt length as before
    if (!im || !im.complete) return;
    ctx.save(); ctx.translate(sx(x), sy(y)); ctx.rotate(h);
    ctx.drawImage(im, -32 * u, -50 * u, 64 * u, 100 * u);
    ctx.restore();
  }

  function drawChevron(x, y, h, len, wid, nextDir, holding) {
    // next-direction chevron beside the car (on the car's side; shape, not colour)
    if (nextDir) {
      ctx.save(); ctx.translate(sx(x), sy(y)); ctx.rotate(h);
      var off = wid * 0.5 + L.ppm * 1.1, s = L.ppm * 0.9;
      ctx.translate(nextDir * off, -len * 0.05);
      ctx.globalAlpha = holding ? 0.35 : 0.95;
      ctx.fillStyle = styleId === 'a' ? '#2DE2E6' : styleId === 'f' ? '#FFE14D' : C.ink;
      ctx.beginPath();
      ctx.moveTo(nextDir * s, 0); ctx.lineTo(-nextDir * s * 0.4, -s); ctx.lineTo(-nextDir * s * 0.05, 0); ctx.lineTo(-nextDir * s * 0.4, s);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  // ---------- Neon Night crash moment (04's crash-neon-v1, timeline in art-assets-crash-neon-v1.md §2) ----------
  var CRASH = window.DRIFTY_CRASH || null, crashImg = null, crashFx = null;
  if (CRASH) { crashImg = new Image(); crashImg.src = CRASH.img; }
  var reduceMotion = (function () { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } })();
  function neonCrash() { return styleId === 'a' && !!CRASH; }
  function startCrashFx(r, now) {
    if (!r.contact) { crashFx = null; return; }
    var cxm = r.contact[0], cym = r.contact[1];
    // inward normal of the ellipse wall at the contact point (gradient of x²/a² + y²/b²)
    var nx = -cxm / (L.a * L.a), ny = -cym / (L.b * L.b), nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
    var bl = blockSpec();
    if (bl && Math.hypot(cxm / L.a, cym / L.b) < 0.8) {   // hit the centre block: the normal points away from it
      var is = bl.island, ia = is.r != null ? is.r : is.w / 2, ib = is.r != null ? is.r : is.h / 2;
      nx = (cxm - is.x) / (ia * ia); ny = (cym - is.y) / (ib * ib); nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
    }
    var base = Math.atan2(ny, nx), sparks = [];
    for (var i = 0; i < 10; i++) sparks.push(base + (i / 9 - 0.5) * Math.PI);   // spread ±90° around the inward normal
    crashFx = { t: now, x: cxm, y: cym, nx: nx, ny: ny, sparks: sparks };
  }
  function crashFrame(name, xm, ym, rot, alpha, scale) {
    var f = CRASH && CRASH.frames[name];
    if (!f || !crashImg || !crashImg.complete) return;
    var k = L.ppm / 7.2 / 3 * (scale || 1), w = f.frame.w * k, h = f.frame.h * k;
    ctx.save(); ctx.translate(sx(xm), sy(ym)); ctx.rotate(rot || 0);
    if (alpha != null) ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.drawImage(crashImg, f.frame.x, f.frame.y, f.frame.w, f.frame.h, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  function upright() { return camMode === 'chase_rotate' && chase ? chase.th : 0; }   // keeps text level in the chase view
  function crashShake(now) {
    if (!crashFx || !neonCrash() || reduceMotion) return null;
    var t = (now - crashFx.t) / 1000; if (t > 0.12) return null;
    var a = 3 * (1 - t / 0.12);
    return [Math.sin(t * 190) * a, Math.cos(t * 230) * a];
  }
  function drawCrashUnder(now) {
    var t = now - crashFx.t;
    // scorch on the wall band: x along the wall tangent, +y toward the arena centre; stays until retry
    crashFrame('crash_scorch', crashFx.x, crashFx.y, Math.atan2(-crashFx.nx, crashFx.ny), 1);
    // world dim #2A1A5E 0 -> 45% over 150 ms (the car, ring, sparks and HIT stay bright: drawn after this)
    var d = 0.45 * Math.min(1, t / 150);
    ctx.fillStyle = 'rgba(42,26,94,' + d.toFixed(3) + ')';
    ctx.fillRect(L.box.x - W, L.box.y - H, L.box.w + 2 * W, L.box.h + 2 * H);
  }
  function drawCrashOver(now) {
    var t = now - crashFx.t;
    // shockwave: 6 frames x 50 ms (Reduce Motion: frames 2 and 4 only)
    var fi = Math.floor(t / 50);
    if (reduceMotion) fi = t < 150 ? 2 : (t < 300 ? 4 : 99);
    if (fi < 6) crashFrame('crash_ring_' + fi, crashFx.x, crashFx.y, 0, 1);
    // sparks: 10, 90 pt/s, fade to 0 by 420 ms, nose = direction of travel
    if (t < 420) {
      var dist = 90 / 7.2 * (t / 1000);
      crashFx.sparks.forEach(function (a) {
        crashFrame('crash_spark', crashFx.x + Math.cos(a) * dist, crashFx.y + Math.sin(a) * dist, a, 1 - t / 420);
      });
    }
    // HIT sign: from 40 ms, 26 pt toward the centre, scale 1.2 -> 1.0 over 80 ms, then holds
    if (t >= 40) {
      var sc = t < 120 ? 1.2 - 0.2 * (t - 40) / 80 : 1, off = 26 / 7.2;
      crashFrame('crash_hit_neon', crashFx.x + crashFx.nx * off, crashFx.y + crashFx.ny * off, upright(), 1, sc);
    }
  }
  function drawCrashFlash(now) {
    // one edge flash: a 46 pt screen-edge ring, #D9FFFF 55% -> 0 over 120 ms; never full-screen, never red
    var t = now - crashFx.t; if (t > 120) return;
    var a = 0.55 * (1 - t / 120) * (reduceMotion ? 0.5 : 1), e = 46;
    function band(x0, y0, x1, y1, rx, ry, rw, rh) {
      var g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(217,255,255,' + a.toFixed(3) + ')'); g.addColorStop(1, 'rgba(217,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(rx, ry, rw, rh);
    }
    band(0, 0, 0, e, 0, 0, W, e); band(0, H, 0, H - e, 0, H - e, W, e);
    band(0, 0, e, 0, 0, 0, e, H); band(W, 0, W - e, 0, W - e, 0, e, H);
  }

  function drawImpact(x, y, now) {
    var p = sx(x), q = sy(y), R = L.ppm * 2.4;
    ctx.save(); ctx.translate(p, q);
    ctx.fillStyle = '#ffd400'; ctx.strokeStyle = C.ink; ctx.lineWidth = 2;
    ctx.beginPath();
    for (var i = 0; i < 16; i++) {
      var a = (i / 16) * Math.PI * 2, rr = i % 2 ? R * 0.45 : R;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  function font(px, weight) { return (weight || 800) + ' ' + px + 'px "Avenir Next", "Helvetica Neue", Arial, sans-serif'; }
  function text(s, x, y, px, color, align, weight) {
    ctx.font = font(px, weight); ctx.fillStyle = color || C.ink; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }

  function drawHud(now) {
    var top = L.hudTop, mid = top + 40;
    var r = run;
    var dist = r ? r.distance : 0;
    var HC = ST().hud;
    text(Math.floor(dist) + ' m', W / 2, mid, 40, HC.num);
    // pace vs best (true numbers only)
    if (r && best && best.g && best.g.length && (state === 'run' || state === 'paused' || (state !== 'ready' && !newBest))) {
      var gj = Math.floor(r.tick / 2) - 1;
      var gi = gj * 4 + 3;
      var ref = gj < 0 ? 0 : (gi < best.g.length ? best.g[gi] : best.dist);
      var d = Math.round(dist - ref);
      text((d >= 0 ? '+' : '−') + Math.abs(d) + ' m vs best', W / 2, mid + 32, 15, d >= 0 ? C.good : C.bad, 'center', 700);
    } else if (best) {
      text('Best ' + Math.floor(best.dist) + ' m', W / 2, mid + 32, 15, HC.num, 'center', 700);
    }
    // left: variant tag; right: clock (A) or speed (B)
    text(mode === 'timed60' ? 'Time Attack (parked)' : 'Endless Drift', 14, top + 18, 12, HC.dim, 'left', 700);
    var tsw = testSwitches();
    if (tsw.length) text('TESTS ON (' + tsw.length + ')', 14, top + 34, 11, '#FFC400', 'left', 800);   // short: clear of the distance
    if (mode === 'timed60') {
      var left = Math.max(0, cfg['run.duration'] - (r ? r.tick / Sim.HZ : 0));
      var col = left <= 10 && state === 'run' ? C.bad : C.ink;
      text(left.toFixed(1), W - 16, mid, 30, col, 'right');
      text('sec', W - 16, mid + 26, 11, HC.dim, 'right', 700);
    } else {
      var sp = r ? r.speed : cfg['speed.start'];
      var cap = r ? r.cap : cfg['speed.cap_start'];
      text(Math.round(sp * 3.6) + '', W - 16, mid, 30, HC.num, 'right');
      text('km/h · max ' + Math.round(cap * 3.6), W - 16, mid + 26, 11, HC.dim, 'right', 700);
    }
    if (r && state === 'run') text('near ×' + r.nearMisses, 14, mid + 26, 11, HC.dim, 'left', 700);
  }

  function addButton(label, x, y, w, h, fn, style) {
    ctx.save();
    ctx.fillStyle = style === 'primary' ? C.red : '#ffffff';
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2;
    roundRect(x + 3, y + 3, w, h, 10); ctx.fillStyle = C.ink; ctx.fill();
    roundRect(x, y, w, h, 10); ctx.fillStyle = style === 'primary' ? C.red : '#ffffff'; ctx.fill(); ctx.stroke();
    ctx.restore();
    text(label, x + w / 2, y + h / 2 + 1, w < 100 ? 12 : 14, style === 'primary' ? '#fff' : C.ink, 'center', 800);
    buttons.push({ x: x, y: y, w: w, h: h, fn: fn });
  }

  function drawCenterCard(lines, sub) {
    var cw = Math.min(W - 48, 320), chh = 64 + lines.length * 30 + (sub ? 22 : 0);
    var x = W / 2 - cw / 2, y = blockSpec() ? L.hudTop + L.hudH + 14 : L.cy - chh / 2;   // with a centre block the card sits at the top, so the block shows
    ctx.save();
    roundRect(x + 4, y + 4, cw, chh, 14); ctx.fillStyle = C.ink; ctx.fill();
    roundRect(x, y, cw, chh, 14); ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.fill();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    for (var i = 0; i < lines.length; i++) text(lines[i], W / 2, y + 40 + i * 30, i === 0 ? 24 : 16, C.ink, 'center', i === 0 ? 900 : 700);
    if (sub) text(sub, W / 2, y + chh - 26, 12, 'rgba(27,27,27,0.6)', 'center', 600);
    return { x: x, y: y, w: cw, h: chh };
  }

  function drawReady() {
    var first = !LS.get('drifty.played');
    var lines = ['Touch to start'];
    if (first) lines.push('Hold = turn. Each touch turns', 'the other way. First one: right.');
    var card = drawCenterCard(lines, best ? 'Best ' + Math.floor(best.dist) + ' m' : null);
    drawMenuButtons(card.y + card.h + 18);
  }

  function drawMenuButtons(y) {
    var bw = 120, gap = 10, n = 0, items = [];
    var tests = testSwitches();
    if (tests.length) { text('TEST SWITCHES ON: ' + tests.join(' · '), W / 2, y + 2, 12, '#C98A00', 'center', 800); y += 18; }
    items.push(['My runs', openSummary]);
    if (VARIANT === 'tune') items.push(['Tuning', openPanel]);
    if (VARIANT === 'pick') items.push([mode === 'timed60' ? 'Play Endless' : 'Play Time Attack', function () { LS.set('drifty.pick', mode === 'timed60' ? 'b' : 'a'); buildConfig(); loadBest(); layout(); run = null; state = 'ready'; }]);
    items.push(['Style ' + styleId.toUpperCase(), function () { styleId = { e: 'a', a: 'f', f: 'e' }[styleId]; try { localStorage.setItem('drifty.style', styleId); } catch (e) {} applyStyle(); layout(); }]);
    items.push([{ fixed: 'Cam: Fixed', follow_zoom: 'Cam: Follow', chase_rotate: 'Cam: Chase' }[camMode], function () { camMode = { fixed: 'follow_zoom', follow_zoom: 'chase_rotate', chase_rotate: 'fixed' }[camMode]; LS.set('drifty.cam', camMode); cam = null; chase = null; }]);
    var gm = cfg ? cfg['drift.first_mode'] : 'off';
    var gl = gripMode || (gm === 'off' ? 'off' : gm);
    // Cycle: the default (fixed) → the three soft candidates → normal grip. Random grip ('every', 'first') was
    // turned down (Can, 01:26) and is left out of the cycle; ?grip= still reaches it.
    items.push([GRIP_LABEL[gl] || 'Grip: Normal', function () { gripMode = { soft1: 'soft2', soft2: 'soft3', soft3: 'mid', mid: 'off', off: 'soft1' }[gl] || 'soft1'; LS.set('drifty.grip27c', gripMode); buildConfig(); }]);
    if (camMode === 'chase_rotate') items.push([{ 1: 'Zoom: 1x', 1.25: 'Zoom: 1.25x', 1.5: 'Zoom: 1.5x' }[chaseZoom], function () { chaseZoom = { 1: 1.25, 1.25: 1.5, 1.5: 1 }[chaseZoom]; LS.set('drifty.chasezoom', String(chaseZoom)); }]);
    // Easy and Warm-up buttons removed (Can turned both down, 26 Dec); ?easy= and ?start=warm still work for 02,
    // and either one shows in the yellow test line above the buttons while it's on.
    items.push([{ none: 'Block: Off', round: 'Block: Round', small: 'Block: Small', oval: 'Block: Oval', stadium: 'Block: Stad.' }[blockMode], function () { blockMode = BLOCK_ORDER[(BLOCK_ORDER.indexOf(blockMode) + 1) % BLOCK_ORDER.length]; LS.set('drifty.block2', blockMode); buildConfig(); loadBest(); layout(); run = null; }]);
    // Size button removed (Can, 27 Dec 01:19: 16 x 40 stays); ?blocksize=0.85 still works for 02.
    if (testSwitches().length) items.push(['Reset tests', function () { resetTests(); loadBest(); layout(); run = null; }, 'primary']);
    items.push(['Car: ' + carProfile().name, function () { carId = CAR_ORDER[(CAR_ORDER.indexOf(carId) + 1) % CAR_ORDER.length]; LS.set('drifty.carid', carId); }]);
    items.push([audio.muted() ? 'Sound: off' : 'Sound: on', function () { audio.toggle(); }]);
    // Up to 4 buttons per row, so the labels stay readable on a 390 pt screen.
    var perRow = 4;
    for (var row = 0; row * perRow < items.length; row++) {
      var part = items.slice(row * perRow, row * perRow + perRow), rbw = bw;
      var total = part.length * rbw + (part.length - 1) * gap;
      if (total > W - 24) { rbw = (W - 24 - (part.length - 1) * gap) / part.length; total = W - 24; }
      var x = W / 2 - total / 2;
      for (var i = 0; i < part.length; i++) addButton(part[i][0], x + i * (rbw + gap), y + row * 46, rbw, 36, part[i][1], part[i][2]);
    }
    // version + config id, bottom
    text(Sim.VERSION + ' · cfg ' + Sim.configHash(cfg) + (VARIANT === 'tune' && Object.keys(tuneOverrides).length ? ' · tuned' : ''), W / 2, H - Math.max(safeBottom, 8) - 2, 10, ST().hud.dim, 'center', 600);
  }

  function drawResult(now) {
    LS.set('drifty.played', '1');
    var s = lastRun;
    var lines = [];
    var head = s.end === 'finished' ? 'Finished!' : 'Crashed';
    lines.push(head);
    lines.push(Math.floor(s.dist) + ' m  ·  ' + s.secs.toFixed(1) + ' s');
    if (newBest) lines.push('New best!');
    else if (best) lines.push(Math.ceil(best.dist - s.dist) + ' m short of your best');
    var ready = now - crashWall > retryLockMs();
    var card = drawCenterCard(lines, ready ? 'Tap anywhere to retry' : ' ');
    if (ready) drawMenuButtons(card.y + card.h + 18);
  }

  // ---------- haptics (Android only: iOS Safari has no vibration API) ----------
  function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

  // ---------- sound: engine + tyre synthesised in code (placeholder) ----------
  var audio = (function () {
    var ac = null, master, eng1, eng2, eng2Gain, engGain, engFilter, noiseSrc, tyreGain, tyreFilter, lfo, lfoGain, pulse25 = null;
    var muted = LS.get('drifty.muted') === '1';
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) {}
    function init() {
      var A = window.AudioContext || window.webkitAudioContext;
      if (!A) return;
      ac = new A();
      master = ac.createGain(); master.gain.value = muted ? 0 : 0.55; master.connect(ac.destination);
      engFilter = ac.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 900;
      engGain = ac.createGain(); engGain.gain.value = 0;
      eng1 = ac.createOscillator(); eng1.type = 'sawtooth';
      eng2 = ac.createOscillator(); eng2.type = 'square'; eng2.detune.value = 9;
      eng2Gain = ac.createGain(); eng2Gain.gain.value = 0.35;
      eng1.connect(engFilter); eng2.connect(eng2Gain); eng2Gain.connect(engFilter); engFilter.connect(engGain); engGain.connect(master);
      lfo = ac.createOscillator(); lfo.frequency.value = 0; lfoGain = ac.createGain(); lfoGain.gain.value = 0;
      lfo.connect(lfoGain); lfoGain.connect(engGain.gain); lfo.start();
      // 25% pulse wave (Yuzu) as a Fourier series
      var N = 32, re = new Float32Array(N), im = new Float32Array(N);
      for (var n = 1; n < N; n++) re[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.25);
      pulse25 = ac.createPeriodicWave(re, im);
      eng1.start(); eng2.start();
      var buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      noiseSrc = ac.createBufferSource(); noiseSrc.buffer = buf; noiseSrc.loop = true;
      tyreFilter = ac.createBiquadFilter(); tyreFilter.type = 'bandpass'; tyreFilter.frequency.value = 1800; tyreFilter.Q.value = 6;
      tyreGain = ac.createGain(); tyreGain.gain.value = 0;
      noiseSrc.connect(tyreFilter); tyreFilter.connect(tyreGain); tyreGain.connect(master); noiseSrc.start();
    }
    // Art's crash sounds for Neon Night: one MP3 sound sprite (sfx-crash-neon-v1.json), decoded once.
    var crashBuf = null;
    function loadCrashSfx() {
      if (!window.DRIFTY_CRASH || crashBuf) return;
      try {
        var b64 = window.DRIFTY_CRASH.sfx.split(',')[1], bin = atob(b64), u = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        ac.decodeAudioData(u.buffer, function (buf) { crashBuf = buf; }, function () {});
      } catch (e) {}
    }
    function playSprite(name) {
      var sp = window.DRIFTY_CRASH && window.DRIFTY_CRASH.sprites[name]; if (!sp || !crashBuf) return;
      var src = ac.createBufferSource(), g = ac.createGain(); g.gain.value = 0.9;
      src.buffer = crashBuf; src.connect(g); g.connect(master);
      src.start(0, sp.start, sp.end - sp.start);
    }
    function unlock() { try { if (!ac) { init(); loadCrashSfx(); } if (ac && ac.state === 'suspended') ac.resume(); } catch (e) {} }
    function blip(freq, dur, type, vol, slideTo) {
      if (!ac || muted) return;
      var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol || 0.3, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
    }
    return {
      unlock: unlock,
      muted: function () { return muted; },
      toggle: function () { muted = !muted; LS.set('drifty.muted', muted ? '1' : '0'); if (master) master.gain.value = muted ? 0 : 0.55; },
      suspend: function (hidden) { try { if (!ac) return; if (hidden) ac.suspend(); else ac.resume(); } catch (e) {} },
      runStart: function () {
        if (!ac) return;
        var v = carProfile().voice, lvl = 0.1;   // this car's engine voice (tamed level, Art specs 3.1b)
        if (v.t1 === 'pulse25') eng1.setPeriodicWave(pulse25); else eng1.type = v.t1;
        if (v.t2) eng2.type = v.t2;
        eng1.detune.value = -v.detune; eng2.detune.value = v.detune; eng2Gain.gain.value = v.g2;
        lfo.frequency.value = v.lfoHz; lfoGain.gain.value = lvl * v.lfoDepth;
        engGain.gain.setTargetAtTime(lvl, ac.currentTime, 0.05);
      },
      update: function (r) {
        if (!ac) return;
        var v = carProfile().voice, t = ac.currentTime, f = v.base + r.speed * v.perMs;
        eng1.frequency.setTargetAtTime(f, t, 0.04); eng2.frequency.setTargetAtTime(f * v.sub, t, 0.04);
        engFilter.frequency.setTargetAtTime(v.cut + r.speed * v.cutPerMs, t, 0.05);
        var slip = Math.min(1, Math.abs(r.slip) / 0.6);
        tyreGain.gain.setTargetAtTime(slip > 0.12 ? slip * 0.22 : 0, t, 0.04);
        tyreFilter.frequency.setTargetAtTime(1400 + slip * 900, t, 0.05);
      },
      crash: function () {
        if (!ac) return;
        // engine fades over 150 ms, tyre stops (Art crash-neon-v1)
        engGain.gain.setTargetAtTime(0, ac.currentTime, 0.05); tyreGain.gain.setTargetAtTime(0, ac.currentTime, 0.01); lfoGain.gain.value = 0;
        if (neonCrash() && crashBuf) { playSprite('crash_hit_neon'); return; }
        blip(160, 0.35, 'square', 0.5, 40); blip(90, 0.25, 'sawtooth', 0.4, 30);
      },
      sprite: function (name) { if (ac && crashBuf) playSprite(name); else blip(1800, 0.12, 'sine', 0.12); },
      finish: function () {
        if (!ac) return;
        engGain.gain.setTargetAtTime(0, ac.currentTime, 0.1); tyreGain.gain.setTargetAtTime(0, ac.currentTime, 0.05);
        blip(660, 0.15, 'triangle', 0.3); setTimeout(function () { blip(880, 0.3, 'triangle', 0.3); }, 140);
      },
      tink: function () { blip(1800, 0.12, 'sine', 0.12); },
      near: function () { blip(1200, 0.08, 'triangle', 0.12, 2000); }
    };
  })();

  // ---------- overlays: tuning panel + tester summary (DOM) ----------
  var overlay = document.getElementById('overlay');
  function panelOpen() { return !overlay.hidden; }
  function closeOverlay() { overlay.hidden = true; overlay.innerHTML = ''; buildConfig(); loadBest(); layout(); run = null; state = 'ready'; }
  function el(tag, attrs, html) { var e = document.createElement(tag); for (var k in attrs || {}) e.setAttribute(k, attrs[k]); if (html != null) e.innerHTML = html; return e; }

  function openPanel() {
    overlay.innerHTML = ''; overlay.hidden = false;
    var box = el('div', { class: 'panel scroll' });
    box.appendChild(el('h2', null, 'Tuning <small>applies from the next run</small>'));
    var modeRow = el('div', { class: 'row' });
    modeRow.appendChild(el('label', null, 'run.end_mode'));
    var sel = el('select');
    ['timed60', 'endless'].forEach(function (m) { var o = el('option', { value: m }, m === 'timed60' ? 'timed60 · A Time Attack' : 'endless · B Endless Drift'); if (cfg['run.end_mode'] === m) o.selected = true; sel.appendChild(o); });
    sel.onchange = function () { tuneOverrides['run.end_mode'] = sel.value; LS.setJSON('drifty.tune', tuneOverrides); };
    modeRow.appendChild(sel); box.appendChild(modeRow);
    Sim.TUNING.forEach(function (t) {
      var key = t[0], row = el('div', { class: 'row' });
      var lab = el('label', null, key + (key in tuneOverrides ? ' •' : ''));
      var show = function (v) { return key === 'speed.cap_ceiling' && !(v > 0) ? 'none' : String(v); };
      var val = el('span', { class: 'val' }, show(cfg[key]));
      var inp = el('input', { type: 'range', min: t[1], max: t[2], step: t[3], value: cfg[key] == null ? 0 : cfg[key] });
      inp.oninput = function () { var v = +inp.value; val.textContent = show(v); tuneOverrides[key] = v; LS.setJSON('drifty.tune', tuneOverrides); lab.textContent = key + ' •'; };
      row.appendChild(lab); row.appendChild(val); row.appendChild(inp); box.appendChild(row);
    });
    var bar = el('div', { class: 'bar' });
    var copy = el('button', null, 'Copy values');
    copy.onclick = function () { buildConfig(); copyText(JSON.stringify(Object.assign({ cfg: Sim.configHash(cfg) }, tuneOverrides), null, 1), copy); };
    var reset = el('button', null, 'Reset to config.json');
    reset.onclick = function () { tuneOverrides = {}; LS.setJSON('drifty.tune', {}); closeOverlay(); openPanel(); };
    var done = el('button', { class: 'primary' }, 'Done');
    done.onclick = closeOverlay;
    bar.appendChild(copy); bar.appendChild(reset); bar.appendChild(done);
    box.appendChild(bar);
    overlay.appendChild(box);
  }

  function copyText(s, btn) {
    var ok = function () { var t = btn.textContent; btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = t; }, 1200); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s).then(ok, function () { prompt('Copy:', s); });
    else prompt('Copy:', s);
  }

  function median(a) { if (!a.length) return null; var b = a.slice().sort(function (x, y) { return x - y; }); var m = Math.floor(b.length / 2); return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }

  function statsFor(logs, m) {
    var rs = logs.filter(function (l) { return l.mode === m; });
    if (!rs.length) return null;
    var first10 = rs.slice(0, 10);
    var d = rs.map(function (l) { return l.dist; });
    var retry = rs.map(function (l) { return l.retryMs; }).filter(function (x) { return x != null && x < 60000; });
    return {
      runs: rs.length,
      first: rs[0].dist, firstSecs: rs[0].secs,
      med10: median(first10.map(function (l) { return l.dist; })),
      med: median(d), best: Math.max.apply(null, d), worst: Math.min.apply(null, d),
      medSecs: median(rs.map(function (l) { return l.secs; })),
      under5: Math.round(100 * rs.filter(function (l) { return l.secs < 5; }).length / rs.length),
      retry: retry.length ? median(retry) / 1000 : null,
      finished: rs.filter(function (l) { return l.end === 'finished'; }).length
    };
  }

  function summaryText(name) {
    var logs = LS.getJSON(LOG_KEY, []);
    var out = ['Drifty Car prototype — tester summary', 'Tester: ' + (name || '?') + ' · ' + new Date().toLocaleString(), 'Build: ' + Sim.VERSION + ' · link: ' + VARIANT, ''];
    [['timed60', 'A · Time Attack (60 s)'], ['endless', 'B · Endless Drift']].forEach(function (p) {
      var s = statsFor(logs, p[0]);
      if (!s) { out.push(p[1] + ': not played'); return; }
      out.push(p[1] + ': ' + s.runs + ' runs');
      out.push('  first run: ' + s.first.toFixed(0) + ' m in ' + s.firstSecs.toFixed(1) + ' s');
      out.push('  median (first 10): ' + s.med10.toFixed(0) + ' m · median all: ' + s.med.toFixed(0) + ' m in ' + s.medSecs.toFixed(1) + ' s');
      out.push('  best: ' + s.best.toFixed(0) + ' m · spread best/median: ' + (s.med > 0 ? (s.best / s.med).toFixed(2) : '-') + '×');
      out.push('  retry (crash → next run), median: ' + (s.retry != null ? s.retry.toFixed(2) + ' s' : '-'));
      out.push('  runs under 5 s: ' + s.under5 + '%' + (p[0] === 'timed60' ? ' · finished 60 s: ' + s.finished : ''));
    });
    return out.join('\n');
  }

  function openSummary() {
    overlay.innerHTML = ''; overlay.hidden = false;
    var box = el('div', { class: 'panel scroll' });
    box.appendChild(el('h2', null, 'Tester summary'));
    var name = el('input', { type: 'text', placeholder: 'Your first name', value: LS.get('drifty.tester') || '', class: 'name' });
    name.oninput = function () { LS.set('drifty.tester', name.value); pre.textContent = summaryText(name.value); };
    box.appendChild(name);
    var pre = el('pre', null); pre.textContent = summaryText(name.value);
    box.appendChild(pre);
    var bar = el('div', { class: 'bar' });
    var send = el('button', { class: 'primary' }, 'Send');
    send.onclick = function () { shareLogs(name.value, send); };
    var clear = el('button', null, 'Clear my runs');
    clear.onclick = function () {
      if (confirm('Delete all runs and bests on this phone? Do this only before a new tester starts.')) {
        LS.del(LOG_KEY);
        ['timed60', 'endless'].forEach(function (m) { for (var k in localStorage) if (k.indexOf('drifty.best.' + m) === 0) LS.del(k); });
        LS.del('drifty.played');
        pre.textContent = summaryText(name.value);
      }
    };
    var done = el('button', null, 'Close');
    done.onclick = closeOverlay;
    bar.appendChild(send); bar.appendChild(clear); bar.appendChild(done);
    box.appendChild(bar);
    overlay.appendChild(box);
  }

  function shareLogs(name, btn) {
    var textS = summaryText(name);
    var payload = JSON.stringify({ tester: name, ua: navigator.userAgent, at: new Date().toISOString(), build: Sim.VERSION, runs: LS.getJSON(LOG_KEY, []) });
    var fname = 'drifty-runs-' + (name || 'tester').replace(/[^A-Za-z0-9]+/g, '-') + '.json';
    try {
      var file = new File([payload], fname, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], text: textS, title: 'Drifty Car test' }).catch(function () {});
        return;
      }
    } catch (e) {}
    if (navigator.share) { navigator.share({ text: textS + '\n\n' + payload, title: 'Drifty Car test' }).catch(function () {}); return; }
    copyText(textS + '\n\n' + payload, btn);
  }

  // ---------- boot ----------
  window.addEventListener('resize', function () { if (cfg) layout(); });
  window.addEventListener('orientationchange', function () { setTimeout(function () { if (cfg) layout(); }, 200); });

  window.__drifty = { openSummary: function () { openSummary(); }, openPanel: function () { openPanel(); }, state: function () { return state; } };
  function boot() {
    buildConfig(); loadBest(); layout();
    requestAnimationFrame(frame);
  }
  fetch(BASE + 'config.json', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .catch(function () { return null; })
    .then(function (j) { remoteCfg = j && j.values ? j.values : j; boot(); });
})();
