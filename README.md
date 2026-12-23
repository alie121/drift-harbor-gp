# Drift Harbor GP — 10-Kart Grand Prix

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/alie121/drift-harbor-gp/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/alie121/drift-harbor-gp/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Entry for the make.fun bounty **"Make the best kart racer game"**
([best-kart-racer-game-20261222-1600](https://make.fun/bounty/best-kart-racer-game-20261222-1600)):
a complete, original 3D kart racer that runs offline in desktop Chrome from
static files. Raw WebGL 2 written from scratch — no libraries, no downloaded
assets, no network requests. Every mesh is procedural, every sound is
synthesised with WebAudio.

## Play

Serve `game/` over HTTP and open it in desktop Chrome (the ES modules load
over HTTP, as the kit's static-files rule intends):

```sh
node serve.ts        # then open http://localhost:8080
```

Any static file server pointed at `game/` works the same. Click once to
start audio, then race.

| Action | Keys |
| --- | --- |
| Accelerate / brake & reverse | `W`/`S` or `↑`/`↓` |
| Steer | `A`/`D` or `←`/`→` |
| Drift (hold while steering, release for mini-boost) | `Shift` or `Space` |
| Use item | `E` or `Ctrl` |
| Camera (chase / close / cockpit) | `C` |
| Pause | `Esc` or `P` |
| Menus | arrows + `Enter`, `Esc` back, or mouse |

## What's in the game

- **10 karts on the grid** — you plus 9 AI rivals with racing lines,
  rubber-banding (Normal/Hard), trap avoidance and item use.
- **3 tracks** — Harbor Circuit (flat and wide, lighthouse, boost pad before
  the final corner, dirt shortcut), Canyon Run (climbs, tunnel arch, jump
  ramp, shortcut), Sky Garden (narrow banked corners above the clouds, rough
  patch that steals grip).
- **Grand Prix** — three cups (Tidepool, Gale, Tempest) of three tracks each
  (3 laps a race, 4 in Tempest), points 10-8-6-5-4-3-2-1-0-0, cup
  standings after every race.
- **Single Race** — track, 1–5 laps, 0–9 rivals, three difficulties.
- **Time Trial** — solo, best lap/total saved, your best run replayed as a
  translucent ghost.
- **Battle** — 3 minutes; everyone starts on 10 points and a landed
  missile, oil or heavy/crash hit costs a point (shield/star/invulnerability
  protect it), most points wins.
- **7 items** from spinning boxes, weighted by position so trailing karts get
  comebacks: Turbo boost, Shield bubble, homing Missile, Oil slick,
  **Star** (8 s invincible rainbow power — faster, shrugs off hits, rams
  rivals into a spin), **Lightning** (every rival shrinks and slows for
  6 s; a shield absorbs the strike), and **Magnet** (10 s pulling nearby
  coins to you).
- **Coins** — gold lines and arcs on every track; each coin is a small
  speed kick, counted in the HUD and on the results screen.
- **Analogue speedometer** — a real gauge in the HUD corner: 0–200 km/h
  dial with tick marks and numbered majors, yellow/red boost zones, a fat
  needle that sweeps with speed, a cyan arc while boosting, and a big
  digital km/h readout under the hub.
- **Living tracks** — layered kart bodywork with spoked steering wheels,
  suited drivers who lean into corners, suspension squat/dive, exhaust
  flames and soft smoke, brake lights and contact shadows; hemisphere +
  specular + rim lighting under a three-stop sky; textured asphalt with
  tyre grooves, aggregate speckle, edge lines, kerbs, guardrails and drift
  skid marks; streak sparks and soft dust on impacts; a rotating
  lighthouse beam, a sailboat under way, shoreline foam and wave sparkle
  at the harbor, an eagle, dust devils and tumbleweed in the canyon,
  waterfall shimmer, sakura petals and balloons over the sky garden, plus
  drifting clouds, birds and falling leaves overhead. Stylized-realistic
  low-poly, all procedural WebGL2, no assets.
- **Drift mini-boosts** in three tiers (blue / orange / purple sparks),
  chevron boost pads, off-road slowdown with dust, wrong-way warning,
  mini-map.
- **Kart types** — Light, Balanced, Heavy (weight changes collision push).
- **Options** — difficulty, camera, music/effects volume, collision shake
  on/off, key rebinding, reset save. Best laps, ghosts and cup records
  persist in `localStorage` under `kartracer-save-v1`.

## Collision rules

Impacts are measured by relative speed at contact:

| Tier | Relative speed | Effect |
| --- | --- | --- |
| Light | < 15 | push apart, a few sparks, soft tap |
| Medium | 15–30 | −15% speed, 0.3 s stun, sparks + dust, small shake |
| Heavy | 30–50 | −30% speed, 0.6 s stun, 0.8 s spin-out (Heavy karts resist), shockwave ring |
| Crash | > 50 | both spin out 1.0 s, 0.4 s stun, −50% speed, hop, red edge flash, strong shake |

A shield absorbs one medium-or-heavier hit and shatters (light contact
only pushes). After any hit a
1.0 s invulnerability window turns repeat contact into push-only, so stuns
never chain. Walls bounce about 40% of the normal velocity and scrape with
sparks. Missiles count as heavy, oil as medium plus spin-out. Collision
counts are shown on the results screen, never in the HUD.

## Hand-in program

`main.ts` (Node 22.18+, no dependencies) copies `game/` and `screenshots/`
into the output directory (`MAKEFUN_OUTPUT_DIR`, or `/output` in the grader)
and writes `dossier.json` via `buildDossier` from `vendor/makefun-game.ts`
(the kit's copy, unchanged). It is deterministic: two runs write identical
bytes.

```sh
node main.ts
```

Screenshots in `screenshots/` are real renders of the game's own code,
captured from the deterministic scenes in `game/js/screenshots-scene.js`
(`?shot=cover|collision|items|scope`, fixed seeds). Cover, collision and
items are staged moments (player 3rd / crash tier / missile in flight
with a second missile in the slot) driven through the real simulation;
coin counts progress with the lap (4 → 7 → 9). The scope shot is the
real title/mode-select hub players navigate — Grand Prix, Single Race,
Time Trial and Battle, the 3 cups, 3 track maps, 7 items and the
10-kart grid parked behind the panels. Finish results and cup standings
remain part of gameplay after every race. `node tools/shot-check.mjs` recaptures all four in headless
Chrome and checks HUD overlap, panel contrast, kart box sizes and file
caps, writing `reports/shot-check.txt`.

## Rules relied on

From the kit's `RULES.txt`: the game is "static files under `game/` with no
build step: served by any static HTTP server, `game/index.html` opens in
desktop Chrome and plays with no network request" (competition description);
the `references` check explicitly allows module scripts and static imports
inside `game/`. `main.ts` at the repository root hands in `game/`,
`screenshots/` (3–4 PNG/JPEG, first by name is the cover) and `dossier.json`
written by `buildDossier`; `vendor/makefun-game.ts` is copied unchanged;
`LICENSE` is OSI-approved (MIT); screenshots show a track, karts on a grid,
items, a lap counter and the mode/cup/track scope hub; source is split into files with one clear
job each because the judge reads a source outline beside the screenshots.
Competition opening 2026-12-22T16:00:00Z (RULES.txt); this repository's
first commit 2026-12-22T16:06:03Z and its GitHub creation 2026-12-22
23:26 WIB (16:26Z) are both after the opening.

## Layout

```
main.ts                  hand-in program (Node 22)
vendor/makefun-game.ts   kit library, unchanged
game/index.html          page shell + HUD
game/css/style.css       menus and HUD
game/js/engine/          gl, math, mesh, particles, camera, input, audio
game/js/track/           Track (construction), geometry (road ribbon),
                         scenery (props), checkpoints (queries), tracks data
game/js/kart/            physics, collision tiers, items, AI drivers
game/js/race/            race state machine, Grand Prix scoring
game/js/modes/           menu screens, cup/results flow
game/js/ui/              HUD and DOM menus
game/js/effects.js       event effects, particles, ambient life
game/js/save.js          localStorage persistence
game/js/main.js          boot, fixed-step loop, rendering
serve.ts                 local static server for game/ (Node, no deps)
reports/                 outline, kit check + shot-check output, playtest record
tools/shot-check.mjs     headless-Chrome screenshot capture + objective checks
tools/pack-screenshots.py palette-pack screenshots well under the size cap
game/js/screenshots-scene.js  deterministic screenshot scenes
screenshots/             01-cover, 02-collision, 03-items, 04-scope
```

## Playtest record

2026-12-22, headless Google Chrome for Testing 159.0.8154.6 on Linux,
game served by `node serve.ts` (full detail in `reports/playtest.md`):
title → Grand Prix → cup → kart select → race driven by keyboard events
(Enter/W); full 3-lap 10-kart single races then ran through the real
simulation with autopilot input on all three tracks (10/10 classified
each in the final audit run).
Collision tiers light/medium/heavy/crash verified; a shield absorbed a
heavy hit with no spin, unshielded heavy gave 0.8 s spin + 0.6 s stun.
Time Trial: run 1 finished and saved its ghost, run 2 loaded it.
Battle ran the full 180 s to a points result. Audio is synthesised but was
not heard (headless), and human driving feel / frame rate on a real GPU /
physical keyboard play remain **not verified**.
