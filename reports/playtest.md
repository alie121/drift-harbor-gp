# Playtest record — Drift Harbor GP

Date: 2026-12-22 (night WIB). Browser: headless Google Chrome for Testing
159.0.8154.6 (Playwright Chromium), OS: Linux 7.0.0-58-generic, SwiftShader
software GL. Game served by `node serve.ts` on localhost (static HTTP, ES
modules), viewport 1280×720.

Timing verification: competition opening 2026-12-22T16:00:00Z (kit
RULES.txt / kit check `competition_open`); first commit 9af700e
2026-12-22T16:06:03Z; GitHub repo alie121/drift-harbor-gp created
2026-12-22 23:26 WIB (16:26Z). All after the opening.

| Step | Result |
| --- | --- |
| Title screen loads served over HTTP, "Grand Prix" visible | pass |
| Keyboard Enter: title → Choose a Cup | pass |
| Keyboard Enter: cup → Choose Your Kart | pass |
| Keyboard Enter: Start Race → countdown, 10 karts | pass |
| Keyboard W held 2.5 s after countdown: player accelerates (speed 13.4), race running | pass |
| Full Grand Prix Harbor race, 3 laps, 10 karts (autopilot input through the real simulation after the keyboard start) | pass — player finished 9th, 9/10 classified when results closed the race, best lap 18.3 s, 18 collisions, race state results |
| Collision tiers at relative speed 10/20/40/60 | pass — light / medium / heavy / crash |
| Shield absorbs heavy hit | pass — result "shielded", spin 0, shield consumed |
| Unshielded heavy hit | pass — spin 0.8 s, stun 0.6 s |
| Time Trial run 1 (Harbor, 1 lap) | pass — finished, ghost saved (121 samples) |
| Time Trial run 2 | pass — ghost loaded for replay |
| Battle (Canyon, 180 s) to timer end | pass — results state at 183.0 s sim, points tallied |
| Screenshots ?shot=cover/collision/items/finish render | pass — retaken 1280×720, visually checked full-size + contact sheet |
| Audio heard | not verified (headless; sounds are synthesised in code) |
| Human driving feel / real-GPU frame rate | not verified (SwiftShader software rendering) |
| Physical keyboard play | not verified (keyboard events were dispatched headlessly) |
| Finish in 1st place by a human | not verified (autopilot finished 9th) |

Console: no page errors during the run (two 404s for favicon only).

## Revision playtest — 2026-12-23 (speedometer + polish)

Automated suite `node tools/playtest.mjs` (headless Chrome, SwiftShader):
**all 51 checks pass**, no console/page errors. Covered: title/cup/single/
options menus, keyboard W/A/E/C, countdown, pause/resume/restart/quit,
full 3-lap single races finished on all 3 tracks (Harbor P10 10/10
classified, Canyon P9 10/10, Sky Garden P8 8/10 — results open 10 s after
the player finishes), cup race 1 points + next-race flow, time-trial ghost
saved (369 samples) and loaded, full 180 s battle to results, all 7 items
used by player and missile by AI, collision tiers light/medium/heavy/crash,
shield absorbs heavy, drift + release mini-boost, off-road slowdown,
wrong-way warning, all 3 tracks render with the analogue speedometer HUD,
audio API calls without error (ctx running; not heard), window resize.
Step+render measured 2.8 fps equivalent under SwiftShader software GL at
1280x720 (~200k vertices/frame); real-GPU frame rate remains unverified.
Screenshot suite `node tools/shot-check.mjs`: all checks pass (120 PASS),
including speedometer presence/readout/size per racing shot.

## Final audit revision — 2026-12-23 evening WIB

Full audit (screenshots, code, outline/README, kit requirements) fixed:
continuous unwrapped race progress across the start line (leader no longer
teleports to last), lap timing from first start-line crossing, AI
stuck-recovery reversing out of walls/piles (Sky Garden single race went
from 6/10 classified in 176 s to 10/10 in 59 s), battle points lost only on
landed hits, boost-pad once-per-pass cooldown, save-data sanitisation,
keyboard kart select, dynamic start lamps, speedometer/minimap layout.
Automated suite: **all 51 checks pass**, no console/page errors; single
races Harbor P10 10/10, Canyon P10 10/10, Sky Garden P9 10/10; battle
180 s to results. Screenshot suite: all checks pass. Audio heard, human
feel, real-GPU fps and final rank remain unverified (headless limits).
