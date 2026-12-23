# Drifty Car — A/B prototype (throwaway)

A throwaway browser prototype for Game Design's A/B test on what ends a Mode 1 run
(A = 60 s, B = endless). Placeholder art. **Not** the production codebase.

- Play: `https://kumrujan.github.io/drifty-car-prototype/` → A, B or Tuning.
- `src/sim.js`: deterministic simulation (fixed 60 Hz step, no randomness, seed + input log per run).
- `src/game.js`: rendering, touch input, HUD, sound, tuning panel, tester summary.
- `config.json`: remote config. Every gameplay value. Phones load it on each start.
- `tools/bot.js`: headless bot + replay determinism check (`node tools/bot.js 20`).
- `tools/build.js`: builds the site into `docs/`.
- `tools/deploy.sh "message"`: build, run the bot, commit, and publish `docs/` to the `gh-pages` branch (served by GitHub Pages).

Owner: 03 Gameplay Engineering. Plan: `claude/teams/gameplay-engineering.md` in the Drifty Car Project.

## Tools (branch `tools-shape`, 23 Dec)
- `node tools/bot.js` — the standard check (deploy.sh runs it).
- `node tools/bot.js --shape tools/shapes-sample.json --runs 200 --json reports/out.json` — Daily difficulty check per shape (02 §6.2): geometry limits, bot median vs Classic (±8%), p95, hold-forever, spawn. Accepts 02's calendar file directly.
- `node tools/squad.js --runs 20 --json reports/squad.json [--prev old.json]` — the bot squad: 50 profiles in 6 skill bands (02 §7), band medians, population forecast, threshold reach, crash heatmap, exploit checks, change watch.
- `node tools/squad.js --shape shapes.json` — Daily fairness per band (Beginner, Competent, Expert).
- Polygon arenas live in `src/sim.js` (`buildArena`, `polyDistance`, `arenaChecks`). Classic still uses the analytic ellipse, so playtest-1 replays and the config hash are unchanged.
