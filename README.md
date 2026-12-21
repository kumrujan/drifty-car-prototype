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
