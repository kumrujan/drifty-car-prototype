// Near-miss position check (bug, Can 27 Dec 07:54): every counted near miss must flare on the obstacle the car
// skimmed. Runs the squad-style bot on Classic with the block; for each 'near' event, the point from
// Sim.clearance must be within 0.05 m of the block or the outer wall, and on the one that is closer to the car.
'use strict';
const Sim = require('../src/sim.js');
const BASE = require('../config.json').values;
const cfg = Sim.mergeConfig(BASE, { 'run.end_mode': 'endless', 'arena.block': 'oval', 'nearmiss.gap': 1.5, 'nearmiss.min_time': 0.2, 'nearmiss.rearm_m': 2.0 });
const bl = Sim.BLOCKS.oval.island;
const onBlock = (x, y) => Math.abs(Math.hypot((x - bl.x) / (bl.w / 2), (y - bl.y) / (bl.h / 2)) - 1) < 0.01;
const onWall = (x, y, r) => Math.abs(Math.hypot(x / r.a, y / r.b) - 1) < 0.01;
let block = 0, wall = 0, bad = 0;
for (let seed = 1; seed <= 300; seed++) {
  const r = Sim.createRun(cfg, seed); Sim.step(r, true);
  let held = false;
  while (!r.over && r.tick < 60 * 60) {
    if (r.tick % 6 === 0) {                       // greedy look-ahead driver, randomised by seed
      let best = null;
      for (const h of [held, !held]) { const c = Sim.cloneRun(r); let n = 0; while (!c.over && n < 50 + (seed % 30)) { Sim.step(c, h); n++; } if (!best || n > best.n) best = { n, h }; }
      held = best.h;
    }
    const nm = r.nearMisses; Sim.step(r, held);
    if (r.nearMisses !== nm) {
      const c = Sim.clearance(r), b = onBlock(c.cx, c.cy), w = onWall(c.cx, c.cy, r);
      const dB = Math.hypot((r.x - bl.x) / (bl.w / 2), (r.y - bl.y) / (bl.h / 2)) - 1, dW = 1 - Math.hypot(r.x / r.a, r.y / r.b);
      const nearer = dB * (bl.w / 2) < dW * r.a ? 'block' : 'wall';   // rough, only for the cross-check
      if (b) block++; else if (w) wall++; else bad++;
      if ((b && nearer !== 'block' && dW * r.a > 3) || (w && nearer !== 'wall' && dB * (bl.w / 2) > 3)) bad++;
    }
  }
}
console.log(`near misses: ${block} on the block, ${wall} on the outer wall, ${bad} misplaced`);
process.exit(bad ? 1 : 0);
