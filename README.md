[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/jarvis-yim/kart-racer-game-20261223/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/jarvis-yim/kart-racer-game-20261223/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

# TURBO KART GP 🏎️

A top-down kart racer in a single static page: 8 karts, 3 tracks, 3 laps,
drift boosts, item boxes and banana peels. All art is procedural canvas
drawing and all sound is synthesized WebAudio — no assets, no network,
runs fully offline.

## Features

- **3 tracks** — Sunny Circuit, Harbor Loop and Volcano GP, each a closed
  Catmull-Rom spline with kerbs, sand runoff, tire stacks and themed scenery
- **7 AI rivals** with racing lines, apex cutting, corner braking, lane
  wandering, overtaking avoidance, item usage and gentle rubber-banding
- **Drift boost** — hold drift through a corner to charge blue, then orange
  sparks; release for a mini-turbo
- **Item boxes** — TURBO boost, SHIELD bubble (blocks one banana) and BANANA
  peel; racers further back draw stronger items
- **Full race flow** — track/difficulty select, start lights countdown,
  live position (1st–8th), lap counter, lap times + best lap, minimap,
  standings tower, speedometer with boost/drift bar, wrong-way warning,
  finish standings with total times and an S–D rating
- **Off-track slowdown**, kart-to-kart collisions, spin-outs, particles,
  screen shake and boost vignette
- **Synthesized audio** — engine pitch follows speed, chiptune loop,
  countdown beeps, pickups, bumps and fanfares
- Seeded RNG via `?seed=` and screenshot deep links
  `?shot=cover|race|item|finish`

## Controls

| Action | Keys | Touch / mouse |
| --- | --- | --- |
| Steer | ◀ ▶ or A / D | ◀ ▶ buttons |
| Accelerate / brake-reverse | ▲ ▼ or W / S | GAS / BRAKE buttons |
| Drift (hold in corners) | SHIFT or X | DRIFT button |
| Use item | SPACE or C | ITEM button |
| Pause | P or ESC | — |
| Mute | M | — |
| Restart / quit (pause & finish screens) | R / Q | on-screen buttons |

## Play locally

```sh
node serve.ts
# open http://localhost:8080
```

Or just open `game/index.html` in a browser — it is fully static.

## Layout

- `game/` — the game itself (`index.html` + `src/*.js` ES modules)
- `main.ts` — copies `game/` and `screenshots/` to the output dir and
  writes `dossier.json` via `vendor/makefun-game.ts`
- `serve.ts` — tiny static server for local play
- `screenshots/` — cover, race, boost and finish shots

MIT licensed — see `LICENSE`.
