// Headless bot + determinism check for the Drifty Car prototype.
// Usage:
//   node tools/bot.js [runsPerMode]                 the standard check (deploy.sh runs it)
//   node tools/bot.js --shape shapes.json [--runs 200] [--json out.json]
//        Daily difficulty check (02 game-design-tuning §6.2) for every shape in the file.
//        The file is 02's calendar ({"days":[{date, shape, islands}]}) or a list of {name, shape, islands}.
// The bot looks ahead by simulating "hold" vs "release" for a short horizon and picks whichever
// survives longer. It's a rough difficulty yardstick, not a good player.
'use strict';
const fs = require('fs');
const path = require('path');
const Sim = require('../src/sim.js');
const BASE = require('../config.json').values; // test the live remote config, not the code defaults

function survive(run, held, horizon) {
  const r = Sim.cloneRun(run);
  for (let i = 0; i < horizon && !r.over; i++) Sim.step(r, held);
  return r.over && r.endReason === 'crash' ? r.tick - run.tick : horizon + r.clearance; // longer + more room is better
}

function botRun(cfg, seed, opts, arena) {
  const o = Object.assign({ every: 3, horizon: 70, maxTicks: 60 * 60 * 10 }, opts || {});
  const run = Sim.createRun(cfg, seed, arena);
  let held = true; // the start touch
  Sim.step(run, true);
  held = false;
  while (!run.over && run.tick < o.maxTicks) {
    if (run.tick % o.every === 0) {
      const keep = survive(run, held, o.horizon);
      const flip = survive(run, !held, o.horizon);
      if (flip > keep + 0.5) held = !held;
    }
    Sim.step(run, held);
  }
  return run;
}

function noInput(cfg, arena) {
  const r = Sim.createRun(cfg, 1, arena);
  Sim.step(r, true);
  while (!r.over && r.tick < 60 * 60) Sim.step(r, false);
  return r;
}
function holdForever(cfg, arena) {
  const r = Sim.createRun(cfg, 1, arena);
  Sim.step(r, true);
  while (!r.over && r.tick < 30) Sim.step(r, false);
  while (!r.over && r.tick < 60 * 60 * 10) Sim.step(r, true);
  return r;
}

const med = a => a[Math.floor(a.length / 2)];
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];

// ------------------------------------------------------------------------------------------------
// Daily difficulty check (--shape)
// ------------------------------------------------------------------------------------------------
const MAX_TICKS_DAILY = 60 * 60 * 5; // 02: no run past 5 min

function batch(cfg, arena, runs) {
  const dists = [], secs = [];
  let capped = 0;
  for (let s = 1; s <= runs; s++) {
    const r = botRun(cfg, s, { horizon: 40 + (s % 5) * 10, maxTicks: MAX_TICKS_DAILY }, arena);
    dists.push(r.distance); secs.push(r.tick / 60);
    if (!r.over) capped++;
  }
  dists.sort((a, b) => a - b); secs.sort((a, b) => a - b);
  return { median_m: med(dists), p95_s: pct(secs, 0.95), max_s: secs[secs.length - 1], capped };
}

function checkShape(cfg, entry, runs, classicMedian) {
  const arena = Sim.buildArena({ shape: entry.shape, islands: entry.islands || [] });
  const geo = Sim.arenaChecks(arena, cfg);
  const b = batch(cfg, arena, runs);
  const hf = holdForever(cfg, arena), ni = noInput(cfg, arena);
  const ratio = b.median_m / classicMedian;
  const res = {
    name: entry.name || entry.date || JSON.stringify(entry.shape),
    shape: entry.shape, islands: entry.islands || [],
    geometry: {
      min_curve_r_m: +geo.minCurveR.toFixed(1), area_ratio: +geo.areaRatio.toFixed(3),
      not_a_copy: geo.notCopy, island_gap_m: geo.islandGap == null ? null : +geo.islandGap.toFixed(1)
    },
    check: {
      bot_median_m: Math.round(b.median_m), classic_ratio: +ratio.toFixed(3),
      p95_s: Math.round(b.p95_s), max_s: Math.round(b.max_s), capped_at_5min: b.capped,
      hold_forever_s: +(hf.tick / 60).toFixed(1), no_input_s: +(ni.tick / 60).toFixed(1)
    }
  };
  const fails = [];
  if (geo.minCurveR < 14) fails.push('curve<14m');
  if (Math.abs(geo.areaRatio - 1) > 0.10) fails.push('area±10%');
  if (!geo.notCopy) fails.push('copy-of-classic');
  if (geo.islandGap != null && geo.islandGap < 14) fails.push('island-gap<14m');
  if (Math.abs(ratio - 1) > 0.08) fails.push('median±8%');
  if (b.p95_s >= 180) fails.push('p95>=3min');
  if (b.capped > 0) fails.push('run>5min');
  if (hf.tick / 60 >= 10) fails.push('hold-forever>=10s');
  if (ni.tick / 60 < 3) fails.push('spawn<3s');
  res.pass = fails.length === 0;
  res.fails = fails;
  return res;
}

function runShapes(argv) {
  const file = argv[argv.indexOf('--shape') + 1];
  const runs = argv.includes('--runs') ? +argv[argv.indexOf('--runs') + 1] : 200;
  const out = argv.includes('--json') ? argv[argv.indexOf('--json') + 1] : null;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const entries = Array.isArray(data) ? data : data.days;
  const cfg = Object.assign({}, BASE, { 'run.end_mode': 'endless' });

  // Baseline: Classic built through the same polygon path, so both sides use identical collision code.
  const t0 = Date.now();
  const classicPoly = Sim.buildArena({ shape: { type: 'superellipse', w: cfg['arena.classic.width'] || 50, h: cfg['arena.classic.height'] || 96, n: 2 } });
  const base = batch(cfg, classicPoly, runs);
  const baseAnalytic = batch(cfg, undefined, runs);
  console.log(`Classic baseline (${runs} bot runs, config ${Sim.configHash(Sim.mergeConfig(cfg))}): ` +
    `median ${base.median_m.toFixed(0)} m (analytic ellipse: ${baseAnalytic.median_m.toFixed(0)} m), p95 ${base.p95_s.toFixed(0)} s`);

  const results = [];
  for (const e of entries) {
    const r = checkShape(cfg, e, runs, base.median_m);
    results.push(r);
    const g = r.geometry, c = r.check;
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}: median ${c.bot_median_m} m (×${c.classic_ratio}), p95 ${c.p95_s} s, ` +
      `hold-forever ${c.hold_forever_s} s, no input ${c.no_input_s} s | curve ${g.min_curve_r_m} m, area ×${g.area_ratio}` +
      `${g.island_gap_m != null ? ', island gap ' + g.island_gap_m + ' m' : ''}${r.fails.length ? '  [' + r.fails.join(', ') + ']' : ''}`);
  }
  console.log(`${results.filter(r => r.pass).length}/${results.length} shapes pass. ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
  if (out) {
    fs.writeFileSync(out, JSON.stringify({
      tool: 'bot.js --shape', sim: Sim.SIM_VERSION, config: Sim.configHash(Sim.mergeConfig(cfg)), runs,
      classic: { bot_median_m: Math.round(base.median_m), analytic_median_m: Math.round(baseAnalytic.median_m), p95_s: Math.round(base.p95_s) },
      results
    }, null, 2));
    console.log('Wrote ' + path.resolve(out));
  }
}

// ------------------------------------------------------------------------------------------------
// Standard check
// ------------------------------------------------------------------------------------------------
function runStandard(N) {
  for (const mode of ['timed60', 'endless']) {
    const cfg = Object.assign({}, BASE, { 'run.end_mode': mode });
    const dists = [], secs = [];
    let finished = 0, replayOK = 0, capped = 0;
    for (let s = 1; s <= N; s++) {
      const r = botRun(cfg, s, { horizon: 40 + (s % 5) * 10 });
      dists.push(r.distance); secs.push(r.tick / 60);
      if (r.endReason === 'finished') finished++;
      const re = Sim.replay(cfg, r.seed, r.inputs, r.over ? undefined : r.tick);
      if (!r.over) capped++;
      if (re.tick === r.tick && re.distance === r.distance && re.endReason === r.endReason) replayOK++;
    }
    dists.sort((a, b) => a - b); secs.sort((a, b) => a - b);
    console.log(`${mode}: bot runs=${N} median=${med(dists).toFixed(0)} m / ${med(secs).toFixed(1)} s, ` +
      `best=${dists[dists.length - 1].toFixed(0)} m, finished=${finished}, replay identical=${replayOK}/${N}, survived the 10-min cap=${capped}`);
  }
  // A "no input" run: how long does a player survive doing nothing?
  for (const mode of ['timed60', 'endless']) {
    const r = noInput(Object.assign({}, BASE, { 'run.end_mode': mode }));
    console.log(`${mode}: no input -> ${r.endReason} after ${(r.tick / 60).toFixed(2)} s, ${r.distance.toFixed(1)} m`);
  }
  // Exploit check: start, then touch once and never let go ("endless donut").
  for (const mode of ['timed60', 'endless']) {
    const r = holdForever(Object.assign({}, BASE, { 'run.end_mode': mode }));
    console.log(`${mode}: hold forever -> ${r.endReason || 'STILL ALIVE (exploit!)'} after ${(r.tick / 60).toFixed(1)} s`);
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--shape')) runShapes(argv);
  else runStandard(+(argv[0] || 24));
}
module.exports = { botRun, batch, noInput, holdForever, checkShape };
