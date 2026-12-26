// Scripted edge-lapper (bible 27 Dec, 03): a driver whose only plan is to lap the outer wall at a
// fixed distance, the line Can found wins on the open oval. Each 0.05 s it tries "keep" and "switch"
// over a 0.85–1.1 s search and picks the one that stays nearest its target distance from the OUTER
// wall without crashing. Compared on the open oval and on Classic with the oval block.
// Usage: node tools/lapper.js [--secs 120]
'use strict';
const Sim = require('../src/sim.js');
const BASE = require('../config.json').values;
const CORE = { 'run.end_mode': 'endless', 'nearmiss.gap': 1.5, 'nearmiss.min_time': 0.2, 'nearmiss.rearm_m': 2.0 };
const secs = process.argv.includes('--secs') ? +process.argv[process.argv.indexOf('--secs') + 1] : 120;

function outerDist(r) {                       // distance to the outer ellipse along the ray from the centre
  const rho = Math.sqrt((r.x * r.x) / (r.a * r.a) + (r.y * r.y) / (r.b * r.b)) || 1e-9;
  const R = Math.sqrt(r.x * r.x + r.y * r.y) / rho;
  return (1 - rho) * R;
}
// Small search: 4 decisions of 0.25 s (1 s ahead). Returns the best mean |outer - target| over a path
// that survives, or Infinity if every path crashes.
function plan(r, held, target, depth, w) {
  let best = Infinity;
  for (const h of [held, !held]) {
    const c = Sim.cloneRun(r); let err = 0, n = 0;
    for (let i = 0; i < 15 && !c.over; i++) { Sim.step(c, h); err += Math.abs(outerDist(c) - target) + w * Math.abs(c.slip); n++; }
    if (c.over) continue;
    const rest = depth > 1 ? plan(c, h, target, depth - 1, w) : 0;
    if (rest === Infinity) continue;
    best = Math.min(best, err / n + rest);
  }
  return best;
}
function lap(cfg, target, depth, seed, w) {
  const r = Sim.createRun(cfg, seed); Sim.step(r, true);
  let held = false, t = 0, slide = 0, outer = 0;
  while (!r.over && r.tick < secs * 60) {
    if (r.tick % 6 === 0) {
      let best = null;
      for (const h of [held, !held]) {
        const c = Sim.cloneRun(r); let err = 0, n = 0;
        for (let i = 0; i < 6 && !c.over; i++) { Sim.step(c, h); err += Math.abs(outerDist(c) - target) + w * Math.abs(c.slip); n++; }
        const sc = c.over ? Infinity : err / n + plan(c, h, target, depth, w);
        if (!best || sc < best.s) best = { s: sc, h };
      }
      held = best.h;
    }
    Sim.step(r, held); t++;
    if (Math.abs(r.slip) > 0.17) slide++;
    outer += outerDist(r);
  }
  return { m: r.distance, s: r.tick / 60, alive: !r.over, slide: slide / Math.max(1, t), outer: outer / Math.max(1, t), turns: r.turns / Math.max(1e-9, r.tick / 3600) };
}
const arenas = { 'open oval': Object.assign({}, BASE, CORE), 'oval block (Classic, 27 Dec)': Object.assign({}, BASE, CORE, { 'arena.block': 'oval' }) };
for (const [name, cfg] of Object.entries(arenas)) {
  const res = [];
  for (const target of [2, 3, 4, 6, 8]) for (const look of [4, 5]) for (const w of [0, 6]) res.push(Object.assign({ target, look: look * 0.25 + 0.1, w }, lap(cfg, target, look, 1, w)));
  res.sort((p, q) => q.m - p.m);
  const alive = res.filter((x) => x.alive).length, med = res[Math.floor(res.length / 2)];
  const b = res[0];
  const byT = {};
  res.forEach((x) => { byT[x.target] = Math.max(byT[x.target] || 0, x.s); });
  console.log('  longest run by target distance from the outer wall: ' + Object.keys(byT).sort((p, q) => p - q).map((k) => `${k} m → ${byT[k].toFixed(1)} s`).join(', '));
  const lo = res.filter((x) => x.alive).sort((p, q) => p.slide - q.slide)[0];
  if (lo) console.log(`  least-sliding survivor: target ${lo.target} m, ${Math.round(lo.slide * 100)}% sliding, ${Math.round(lo.turns)} turns/min, ${Math.round(lo.m)} m, outer wall ${lo.outer.toFixed(1)} m`);
  console.log(`${name}: ${res.length} lapper settings, ${alive} alive at ${secs} s; best ${Math.round(b.m)} m / ${b.s.toFixed(1)} s (target ${b.target} m, look ${b.look} s, slide ${Math.round(b.slide * 100)}%, ${Math.round(b.turns)} turns/min, outer wall ${b.outer.toFixed(1)} m); median ${Math.round(med.m)} m / ${med.s.toFixed(1)} s`);
}
