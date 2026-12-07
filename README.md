# Sunset Showdown

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![make.fun rank](https://make.fun/badge/best-soccer-game-20261207-1600/kalidefi420-lang/soccer-game-20261207/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![make.fun reward](https://make.fun/badge/best-soccer-game-20261207-1600/kalidefi420-lang/soccer-game-20261207/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)

A 3v3 sunset soccer game. You are the Ember Foxes against the Harbor Gulls
at Sunset Park — first to 3 goals, or the best score when the 90-minute clock
runs out. An entry for make.fun's "Make the best soccer game" bounty ($100,
50 places; closes Dec 8 2026, 19:30 Tehran).

## The game

A complete arcade match with keyboard and mouse: WASD to move, Space (hold)
to charge and aim a shot, X or click to pass, Shift to sprint on a stamina
meter. Three difficulties (Easy / Normal / Hard) change the AI speed, the
keeper's reaction and the away team's shot rate. Real throw-ins, corners and
goal kicks; a keeper who reads the shooter, crouches and dives, parrying
rebounds live; first-time finishes and through balls; a live commentary
ticker; goal celebrations with the scorer named; a momentum bar; a red
final-30-seconds clock; and golden-goal sudden death when a match is tied at
full time. Full-time screen shows shots, passes and possession.

All art is drawn in code and all sound is WebAudio synth — no external
assets, no network.

## How to play

```text
node serve.ts            # serves game/ on http://localhost:8080
```

Open http://localhost:8080 in desktop Chrome. Pick a difficulty (1 / 2 / 3
or click), press Enter to kick off, R restarts the match.

## Files

- `main.ts` — builds the entry: copies `game/` and `screenshots/` to the
  output and writes `dossier.json`.
- `game/` — the playable game as static files (`index.html` + `src/`).
- `screenshots/` — four real renders of the game itself.
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged.
