// Headless bot + determinism check for the Drifty Car prototype.
// Usage: node tools/bot.js [runsPerMode]
// The bot looks ahead by simulating "hold" vs "release" for a short horizon and picks whichever
// survives longer. It's a rough difficulty yardstick (e.g. for Daily arena checks), not a good player.
'use strict';
const Sim = require('../src/sim.js');
const BASE = require('../config.json').values; // test the live remote config, not the code defaults

function survive(run, held, horizon) {
  const r = Sim.cloneRun(run);
  for (let i = 0; i < horizon && !r.over; i++) Sim.step(r, held);
  return r.over && r.endReason === 'crash' ? i0(r, run) : horizon + r.clearance; // longer + more room is better
}
function i0(r, run) { return r.tick - run.tick; }

function botRun(cfg, seed, opts) {
  const o = Object.assign({ every: 3, horizon: 70, reaction: 0, maxTicks: 60 * 60 * 10 }, opts || {});
  const run = Sim.createRun(cfg, seed);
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

const N = +(process.argv[2] || 24);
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
  const med = a => a[Math.floor(a.length / 2)];
  console.log(`${mode}: bot runs=${N} median=${med(dists).toFixed(0)} m / ${med(secs).toFixed(1)} s, ` +
    `best=${dists[dists.length - 1].toFixed(0)} m, finished=${finished}, replay identical=${replayOK}/${N}, survived the 10-min cap=${capped}`);
}

// A "no input" run: how long does a player survive doing nothing?
for (const mode of ['timed60', 'endless']) {
  const r = Sim.createRun(Object.assign({}, BASE, { 'run.end_mode': mode }), 1);
  Sim.step(r, true);
  while (!r.over) Sim.step(r, false);
  console.log(`${mode}: no input -> ${r.endReason} after ${(r.tick / 60).toFixed(2)} s, ${r.distance.toFixed(1)} m`);
}
// Exploit check: start, then touch once and never let go ("endless donut").
for (const mode of ['timed60', 'endless']) {
  const r = Sim.createRun(Object.assign({}, BASE, { 'run.end_mode': mode }), 1);
  Sim.step(r, true);
  while (!r.over && r.tick < 30) Sim.step(r, false);
  while (!r.over && r.tick < 60 * 60 * 10) Sim.step(r, true);
  console.log(`${mode}: hold forever -> ${r.endReason || 'STILL ALIVE (exploit!)'} after ${(r.tick / 60).toFixed(1)} s`);
}
