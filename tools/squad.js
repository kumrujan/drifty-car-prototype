// Bot squad (Can's idea, 22 Dec; profiles and measures from 02 game-design-tuning §7).
// ~50 headless bot profiles in 6 skill bands, run on the deterministic sim. Code only, no cost.
// Usage:
//   node tools/squad.js [--runs 20] [--json reports/squad.json] [--prev reports/squad-prev.json]
//   node tools/squad.js --shape shapes.json [--runs 100]     Daily check per band (02 §7.3 item 7)
//   add --core for core feel v1 (near miss 1.5 m / 0.2 s, re-arm 2.0 m), --risk for the Risk-taker band (02 §8)
// Bots supplement real players; they never replace playtests or store testers (02 §7.5).
'use strict';
const fs = require('fs');
const Sim = require('../src/sim.js');
const BASE = require('../config.json').values;

// 02 §7.1: beginner → expert ranges. Each band sits at a point t on that line (0 = beginner).
const BANDS = [
  { name: 'Nervous beginner', n: 10, share: 0.30, t: 0.00 },
  { name: 'Casual',           n: 10, share: 0.30, t: 0.22 },
  { name: 'Learning',         n: 10, share: 0.20, t: 0.45 },
  { name: 'Competent',        n: 8,  share: 0.12, t: 0.65 },
  { name: 'Skilled',          n: 7,  share: 0.06, t: 0.82 },
  { name: 'Expert',           n: 5,  share: 0.02, t: 1.00 }
];
// --risk (02, 26 Dec, risk and reward K1-K3): Skilled-level players who chase the wall on purpose.
// Not part of the population forecast (share 0); reported as its own band.
const RISK_BAND = { name: 'Risk-taker', n: 6, share: 0, t: 1.00, risk: true };
if (process.argv.includes('--risk')) BANDS.push(RISK_BAND);
const lerp = (a, b, t) => a + (b - a) * t;
// --core: core feel v1 (02, locked 25 Dec) on top of playtest-1: near miss 1.5 m / 0.2 s, re-arm 2.0 m.
const CORE = process.argv.includes('--core') ? { 'nearmiss.gap': 1.5, 'nearmiss.min_time': 0.2, 'nearmiss.rearm_m': 2.0 } : {};
// --block round|oval|stadium (Can, 26 Dec 22:19): centre block, start on the left lane.
if (process.argv.includes('--block')) CORE['arena.block'] = process.argv[process.argv.indexOf('--block') + 1];

// Spread inside a band by varying release_bias and hold_habit (02 §7.2).
function makeProfiles() {
  const out = [];
  BANDS.forEach((band, bi) => {
    for (let i = 0; i < band.n; i++) {
      const u = band.n === 1 ? 0.5 : i / (band.n - 1);
      out.push({
        id: `${bi}-${i}`, band: band.name,
        reaction_ms: lerp(450, 120, band.t),
        timing_noise_ms: lerp(180, 25, band.t),
        lookahead_s: lerp(0.3, 1.7, band.t),
        release_bias: lerp(-0.15, 0.15, u),                 // s
        risk_margin_m: band.risk ? lerp(0.4, 1.2, u) : lerp(8, 2.5, band.t),
        seek: band.risk ? 1 : 0,                            // risk-takers score a pass inside 1.5 m
        hold_habit: (i * 0.37) % 1,                         // 0 = taps … 1 = loops, spread
        panic_rate: lerp(0.15, 0, band.t)
      });
    }
  });
  return out;
}

// Look ahead: hold or release for `horizon` ticks. Score = ticks survived, then room left,
// with a penalty for getting closer to the wall than this player's comfort margin.
function look(run, held, horizon, margin, seek) {
  const r = Sim.cloneRun(run);
  let minClear = Infinity;
  for (let i = 0; i < horizon && !r.over; i++) { Sim.step(r, held); if (r.clearance < minClear) minClear = r.clearance; }
  if (r.over && r.endReason === 'crash') return r.tick - run.tick;
  if (seek) return horizon + Math.min(r.clearance, 4) * 0.2 - Math.max(0, margin - minClear) * 2 + (minClear < 1.5 && minClear > 0.4 ? 1.5 * seek : 0);
  return horizon + Math.min(r.clearance, 10) * 0.5 - Math.max(0, margin - minClear) * 2;
}

// Coins per run from the run's near-miss events (02 economy v1 §8: 1 x combo, 4 s window, max x5;
// +2 per 100 m) and the K1 option (1 / 2 / 3 coins for passes within 1.5 / 1.0 / 0.5 m, x combo).
function coinsOf(r, cfg) {
  const near = r.events.filter(e => e[1] === 'near').map(e => e[0]);
  const mins = r.events.filter(e => e[1] === 'nearmin').map(e => e[2]);
  let v1 = 0, k1 = 0, combo = 0, last = -1e9;
  near.forEach((t, i) => {
    combo = t - last <= 4 * 60 ? Math.min(5, combo + 1) : 1; last = t;
    const m = mins[i] != null ? mins[i] : 1.5;
    v1 += combo; k1 += combo * (m < 0.5 ? 3 : m < 1.0 ? 2 : 1);
  });
  const mile = Math.floor(r.distance / 100) * 2;
  return { v1: v1 + mile, k1: k1 + mile };
}

function squadRun(cfg, seed, p, arena, maxTicks) {
  const rnd = Sim.rng((seed * 2654435761) ^ (p.id.charCodeAt(0) * 97 + p.id.length * 31 + Math.round(p.hold_habit * 1000)));
  const gauss = () => { let s = 0; for (let k = 0; k < 4; k++) s += rnd(); return (s - 2) / 0.577; }; // ≈ N(0,1)
  const run = Sim.createRun(cfg, seed, arena);
  const horizon = Math.max(6, Math.round(p.lookahead_s * 60));
  const delayTicks = () => Math.max(1, Math.round((p.reaction_ms + gauss() * p.timing_noise_ms) / 1000 * 60));
  Sim.step(run, true); // the start touch (ignored by the rules)
  let held = false, pending = null, lastNear = 0;
  const limit = maxTicks || 60 * 60 * 5;
  while (!run.over && run.tick < limit) {
    if (pending === null && run.tick % 3 === 0) {
      const keep = look(run, held, horizon, p.risk_margin_m, p.seek);
      const flip = look(run, !held, horizon, p.risk_margin_m, p.seek);
      // Habits: loop-lovers hang on to a hold, tap-lovers let go sooner; release_bias shifts releases.
      let bias = 0.5;
      if (held) bias += (p.hold_habit - 0.5) * 4 + p.release_bias * 20;
      else bias += (0.5 - p.hold_habit) * 2;
      // Seeing a crash coming, anyone reacts: no habit bias, and on a tie they do *something*.
      if (keep < horizon ? flip >= keep : flip > keep + bias) pending = { at: run.tick + delayTicks(), to: !held };
    }
    if (run.nearMisses > lastNear) {          // panic: a mistimed extra touch after a near miss
      lastNear = run.nearMisses;
      if (pending === null && rnd() < p.panic_rate) pending = { at: run.tick + delayTicks(), to: !held };
    }
    if (pending && run.tick >= pending.at) { held = pending.to; pending = null; }
    Sim.step(run, held);
    // Measures for the drift question (Can, 26 Dec item 6): time sliding, time steering, distance from the wall.
    run._t = (run._t || 0) + 1;
    if (Math.abs(run.slip) > 0.17) run._slide = (run._slide || 0) + 1;   // > ~10 degrees of slip
    if (held) run._held = (run._held || 0) + 1;
    run._clr = (run._clr || 0) + Math.min(run.clearance, 20);
  }
  return run;
}

const med = a => a.length ? a[Math.floor(a.length / 2)] : 0;
const pct = (a, q) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))] : 0;

// Leaderboard thresholds from 02 §7.3 item 4.
const THRESH = [['Street', 250], ['Pro', 800], ['Legend', 2000]];

function runBand(cfg, profiles, runs, arena) {
  const res = [];
  profiles.forEach(p => { for (let s = 1; s <= runs; s++) res.push({ p, r: squadRun(cfg, s, p, arena) }); });
  return res;
}

function summarize(list) {
  const d = list.map(x => x.r.distance).sort((a, b) => a - b);
  const t = list.map(x => x.r.tick / 60).sort((a, b) => a - b);
  return { runs: list.length, median_m: Math.round(med(d)), p90_m: Math.round(pct(d, 0.9)), max_m: Math.round(d[d.length - 1] || 0),
    median_s: +med(t).toFixed(1), p90_s: +pct(t, 0.9).toFixed(1), max_s: +(t[t.length - 1] || 0).toFixed(1),
    near_per_run: +(list.reduce((s, x) => s + x.r.nearMisses, 0) / Math.max(1, list.length)).toFixed(2),
    rewind_eligible: +(list.filter(x => x.r.tick / 60 >= 10).length / Math.max(1, list.length)).toFixed(3),
    coins_per_run: +(list.reduce((s, x) => s + coinsOf(x.r).v1, 0) / Math.max(1, list.length)).toFixed(1),
    coins_k1_per_run: +(list.reduce((s, x) => s + coinsOf(x.r).k1, 0) / Math.max(1, list.length)).toFixed(1),
    slide_share: +(list.reduce((s, x) => s + (x.r._slide || 0), 0) / Math.max(1, list.reduce((s, x) => s + (x.r._t || 0), 0))).toFixed(2),
    hold_share: +(list.reduce((s, x) => s + (x.r._held || 0), 0) / Math.max(1, list.reduce((s, x) => s + (x.r._t || 0), 0))).toFixed(2),
    turns_per_min: +(list.reduce((s, x) => s + x.r.turns, 0) / Math.max(1e-9, list.reduce((s, x) => s + x.r.tick / 3600, 0))).toFixed(1),
    mean_wall_m: +(list.reduce((s, x) => s + (x.r._clr || 0), 0) / Math.max(1, list.reduce((s, x) => s + (x.r._t || 0), 0))).toFixed(1),
    near_per_min: +(list.reduce((s, x) => s + x.r.nearMisses, 0) / Math.max(1e-9, list.reduce((s, x) => s + x.r.tick / 3600, 0))).toFixed(2) };
}

// Crash heatmap: where on the wall (angle around the centre, 12 sectors), how fast, how long in.
function heatmap(list) {
  const sectors = new Array(12).fill(0);
  list.forEach(({ r }) => {
    if (!r.contact) return;
    const ang = Math.atan2(r.contact[0], -r.contact[1]);              // 0 = top, clockwise
    sectors[Math.floor(((ang + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 6)) % 12]++;
  });
  return { by_clock_sector: sectors, note: 'sector 0 = 12 o\'clock (top), clockwise' };
}

function exploitChecks(cfg) {
  const hf = Sim.createRun(cfg, 1); Sim.step(hf, true);
  while (!hf.over && hf.tick < 30) Sim.step(hf, false);
  while (!hf.over && hf.tick < 60 * 60 * 10) Sim.step(hf, true);
  const spam = Sim.createRun(cfg, 1); Sim.step(spam, true);   // tap-spam: 3 ticks down, 3 up
  while (!spam.over && spam.tick < 60 * 60 * 10) Sim.step(spam, Math.floor(spam.tick / 3) % 2 === 0);
  return { hold_forever_s: +(hf.tick / 60).toFixed(1), tap_spam_m: Math.round(spam.distance), tap_spam_s: +(spam.tick / 60).toFixed(1) };
}

function runSquad(argv) {
  const runs = argv.includes('--runs') ? +argv[argv.indexOf('--runs') + 1] : 20;
  const out = argv.includes('--json') ? argv[argv.indexOf('--json') + 1] : null;
  const prevFile = argv.includes('--prev') ? argv[argv.indexOf('--prev') + 1] : null;
  const cfg = Object.assign({}, BASE, { 'run.end_mode': 'endless' }, CORE);
  const profiles = makeProfiles();
  const t0 = Date.now();
  const all = runBand(cfg, profiles, runs);
  const bands = {};
  BANDS.forEach(b => { bands[b.name] = summarize(all.filter(x => x.p.band === b.name)); });
  // Population mix: weight each band's runs by its assumed share of real players.
  const mix = [];
  BANDS.forEach(b => {
    const d = all.filter(x => x.p.band === b.name).map(x => x.r.distance);
    d.forEach(v => mix.push({ v, w: b.share / d.length }));
  });
  mix.sort((a, b) => a.v - b.v);
  const quant = q => { let acc = 0; for (const m of mix) { acc += m.w; if (acc >= q) return Math.round(m.v); } return Math.round(mix[mix.length - 1].v); };
  // Share of players reaching each threshold with their BEST of `runs` runs (a day's play), by band.
  const reach = {};
  THRESH.forEach(([name, m]) => {
    let share = 0;
    BANDS.forEach(b => {
      const ps = profiles.filter(p => p.band === b.name);
      const ok = ps.filter(p => all.some(x => x.p === p && x.r.distance >= m)).length;
      share += b.share * ok / ps.length;
    });
    reach[name] = +share.toFixed(3);
  });
  const report = {
    tool: 'squad.js', sim: Sim.SIM_VERSION, config: Sim.configHash(Sim.mergeConfig(cfg)), profiles: profiles.length,
    runs_per_profile: runs, bands,
    population: { p50_m: quant(0.5), top10_m: quant(0.9), top1_m: quant(0.99) },
    reach_with_best_of_day: reach,
    crash_heatmap: heatmap(all),
    exploits: exploitChecks(cfg),
    seconds: Math.round((Date.now() - t0) / 1000)
  };
  const ex = report.exploits;
  report.exploit_ok = ex.hold_forever_s < 10 && ex.tap_spam_m < (bands['Competent'].median_m || Infinity) &&
    Object.values(bands).every(b => b.max_s < 300);
  if (prevFile && fs.existsSync(prevFile)) {          // change watch: >10% moves since last night
    const prev = JSON.parse(fs.readFileSync(prevFile, 'utf8')), moved = [];
    Object.keys(bands).forEach(k => {
      const a = prev.bands && prev.bands[k] ? prev.bands[k].median_m : 0, b = bands[k].median_m;
      if (a && Math.abs(b - a) / a > 0.10) moved.push(`${k} median ${a} → ${b} m`);
    });
    report.change_watch = moved;
  }
  console.log(`Bot squad: ${profiles.length} profiles × ${runs} runs, config ${report.config}, ${report.seconds} s`);
  BANDS.forEach(b => { const s = bands[b.name]; console.log(`  ${b.name.padEnd(17)} median ${s.median_m} m / ${s.median_s} s, p90 ${s.p90_m} m, max ${s.max_m} m (${s.max_s} s), near/run ${s.near_per_run} (${s.near_per_min}/min), coins/run ${s.coins_per_run} (K1 ${s.coins_k1_per_run}), slide ${(s.slide_share*100).toFixed(0)}%, hold ${(s.hold_share*100).toFixed(0)}%, turns/min ${s.turns_per_min}, wall ${s.mean_wall_m} m, rewind-eligible ${(s.rewind_eligible * 100).toFixed(0)}%`); });
  console.log(`  Population (by band share): p50 ${report.population.p50_m} m, top 10% ${report.population.top10_m} m, top 1% ${report.population.top1_m} m`);
  console.log(`  Reach with best of ${runs} runs: Street ${(reach.Street * 100).toFixed(0)}%, Pro ${(reach.Pro * 100).toFixed(0)}%, Legend ${(reach.Legend * 100).toFixed(1)}% (02 targets ~50 / ~15 / ~2%)`);
  console.log(`  Exploits: hold-forever ${ex.hold_forever_s} s, tap-spam ${ex.tap_spam_m} m → ${report.exploit_ok ? 'OK' : 'CHECK'}`);
  if (report.change_watch) console.log(`  Change watch: ${report.change_watch.length ? report.change_watch.join('; ') : 'nothing moved >10%'}`);
  if (out) { fs.writeFileSync(out, JSON.stringify(report, null, 2)); console.log('Wrote ' + out); }
}

// Daily fairness per band (02 §7.3 item 7): Beginner, Competent and Expert must each be within ±8%.
function runShapes(argv) {
  const file = argv[argv.indexOf('--shape') + 1];
  const runs = argv.includes('--runs') ? +argv[argv.indexOf('--runs') + 1] : 10;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const entries = Array.isArray(data) ? data : data.days;
  const cfg = Object.assign({}, BASE, { 'run.end_mode': 'endless' }, CORE);
  const profiles = makeProfiles();
  const pick = ['Nervous beginner', 'Competent', 'Expert'];
  const medFor = arena => {
    const o = {};
    pick.forEach(b => {
      const d = runBand(cfg, profiles.filter(p => p.band === b), runs, arena).map(x => x.r.distance).sort((a, c) => a - c);
      o[b] = med(d);
    });
    return o;
  };
  const classic = medFor(Sim.buildArena({ shape: { type: 'superellipse', w: 50, h: 96, n: 2 } }));
  console.log('Classic per band: ' + pick.map(b => `${b} ${classic[b].toFixed(0)} m`).join(', '));
  entries.forEach(e => {
    const m = medFor(Sim.buildArena({ shape: e.shape, islands: e.islands || [] }));
    const ratios = pick.map(b => m[b] / classic[b]);
    const ok = ratios.every(r => Math.abs(r - 1) <= 0.08);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${e.name || e.date}: ` + pick.map((b, i) => `${b.split(' ').pop()} ×${ratios[i].toFixed(2)}`).join(', '));
  });
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--shape')) runShapes(argv); else runSquad(argv);
}
module.exports = { makeProfiles, squadRun, BANDS };
