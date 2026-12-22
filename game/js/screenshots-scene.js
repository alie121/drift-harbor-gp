// screenshots-scene.js — deterministic screenshot setups (?shot=cover|collision|
// items|finish). Each scene drives the real simulation with fixed seeds and
// scripted inputs, then freezes on a readable moment of the final build.
import { aiInput, shapeAiThrottle } from "./kart/ai.js";

const STEP = 1 / 60;

function autopilot(game, kart) {
  const ctx = {
    track: game.trackObj, player: game.player, difficulty: "normal",
    rng: game.rng, items: game.items, raceTime: game.race.time,
  };
  return shapeAiThrottle(kart, aiInput(kart, ctx));
}

function runCountdown(game) {
  for (let i = 0; i < 60 * 4 && game.race.state === "countdown"; i++) {
    game.step(STEP, { throttle: 0, steer: 0, drift: false });
  }
}

function driveSeconds(game, seconds) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    game.step(STEP, autopilot(game, game.player));
  }
}

/** Place a kart on the centre line at a lap fraction with a given speed. */
function placeOnTrack(game, kart, frac, lat, speed) {
  const s = game.trackObj.sampleAt(frac);
  kart.x = s.x + s.nx * lat;
  kart.z = s.z + s.nz * lat;
  kart.y = s.y;
  kart.groundY = s.y;
  kart.heading = Math.atan2(s.tx, s.tz);
  kart.vx = s.tx * speed;
  kart.vz = s.tz * speed;
  kart.speed = speed;
  kart.sampleIdx = game.trackObj.nearestIndex(kart.x, kart.z, 0, true);
  return s;
}

export function setupShot(game, name) {
  const clearMessage = () => {
    game.hud.message.textContent = "";
    game.hud.messageUntil = 0;
  };
  if (name === "cover") {
    game.startRace({
      mode: "gp", trackId: "harbor", laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "balanced", seed: 20261222,
    });
    runCountdown(game);
    driveSeconds(game, 8.5);
    game.player.heldItem = "star";
    game.player.coins = 6;
    // A coin arc sweeping ahead of the player and a shielded rival in frame,
    // so the cover shows the new pickups and living harbor at once.
    const p = game.player;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    game.trackObj.coins.slice(0, 7).forEach((coin, i) => {
      const d = 9 + i * 3.4;
      const lat = Math.sin((i / 6) * Math.PI) * 4.2 - 2.1;
      coin.active = true;
      coin.x = p.x + fx * d + fz * lat;
      coin.z = p.z + fz * d - fx * lat;
      coin.y = p.groundY;
    });
    const shielded = game.karts[2];
    shielded.shieldTimer = 9;
    // Close chase view: the player kart and the nearest rivals fill the frame
    // as large, separated silhouettes for the cover.
    game.camera.mode = "close";
    game.camera.snapTo(game.player);
    for (let i = 0; i < 20; i++) game.camera.update(game.player, STEP);
  } else if (name === "collision") {
    game.startRace({
      mode: "gp", trackId: "canyon", laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "heavy", seed: 777001,
    });
    runCountdown(game);
    const rival = game.karts[1];
    placeOnTrack(game, game.player, 0.47, -0.6, 44);
    placeOnTrack(game, rival, 0.47, 3.2, 40);
    // Rival cuts almost square across the player's line at speed: the closing
    // speed lands in the crash tier (sparks, dust, shockwave, spin-out).
    rival.x += Math.sin(game.player.heading) * 4.2;
    rival.z += Math.cos(game.player.heading) * 4.2;
    rival.heading = game.player.heading - 1.45;
    rival.vx = Math.sin(rival.heading) * 40;
    rival.vz = Math.cos(rival.heading) * 40;
    rival.speed = 40;
    game.player.lap = 2;
    game.player.heldItem = "shield";
    game.camera.mode = "close";
    game.camera.snapTo(game.player);
    const before = game.player.collisions;
    for (let i = 0; i < 40 && game.player.collisions === before; i++) {
      game.step(STEP, { throttle: 1, steer: 0, drift: false });
    }
    // Freeze just after contact: karts pushed apart, effects still alive.
    for (let i = 0; i < 20; i++) {
      game.step(STEP, { throttle: 1, steer: 0.55, drift: false });
    }
    game.player.position = 2;
    // Settle into the pushed-apart pose the impact leaves behind, so both
    // karts read as separate silhouettes around the sparks and ring.
    const dx = rival.x - game.player.x, dz = rival.z - game.player.z;
    const dist = Math.hypot(dx, dz) || 1;
    rival.x += (dx / dist) * 2.1;
    rival.z += (dz / dist) * 2.1;
    game.player.x -= (dx / dist) * 1.2;
    game.player.z -= (dz / dist) * 1.2;
    // Low three-quarter view of both karts so the separation and the
    // shockwave ring read clearly.
    const p = game.player;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const mx = (p.x + rival.x) / 2, mz = (p.z + rival.z) / 2;
    game.camera.eye = [mx - fx * 8.5 + fz * 5.5, p.y + 3.6, mz - fz * 8.5 - fx * 5.5];
    game.camera.target = [mx + fx * 2, p.y + 1.1, mz + fz * 2];
  } else if (name === "items") {
    game.startRace({
      mode: "gp", trackId: "sky", laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "balanced", seed: 424242,
    });
    runCountdown(game);
    const target = game.karts[2];
    placeOnTrack(game, game.player, 0.4, -3.2, 36);
    placeOnTrack(game, target, 0.4, 1.6, 30);
    target.x += Math.sin(game.player.heading) * 16;
    target.z += Math.cos(game.player.heading) * 16;
    target.position = game.player.position - 1;
    // Another rival in frame on the far side, item boxes ahead on the road.
    placeOnTrack(game, game.karts[3], 0.4, 3.4, 33);
    game.karts[3].x += Math.sin(game.player.heading) * 10;
    game.karts[3].z += Math.cos(game.player.heading) * 10;
    game.player.lap = 2;
    game.player.coins = 9;
    // Star power active on the player, a missile in flight, a shrunken rival
    // and coins on the road: three new systems in one frame.
    game.player.starTimer = 8;
    target.shrinkTimer = 6;
    const pp = game.player;
    const pfx = Math.sin(pp.heading), pfz = Math.cos(pp.heading);
    game.trackObj.coins.slice(0, 6).forEach((coin, i) => {
      const d = 16 + i * 3.6;
      const lat = -7.6 + i * 0.7;
      coin.active = true;
      coin.x = pp.x + pfx * d + pfz * lat;
      coin.z = pp.z + pfz * d - pfx * lat;
      coin.y = pp.groundY;
    });
    game.player.heldItem = "missile";
    const events = [];
    game.items.useItem(game.player, game.karts, events);
    game.player.heldItem = "lightning"; // slot shows the next big item
    game.camera.mode = "close";
    game.camera.snapTo(game.player);
    // Freeze early in the flight: missile large in frame, target just ahead.
    for (let i = 0; i < 11; i++) {
      game.step(STEP, { throttle: 1, steer: 0, drift: false });
    }
    game.player.position = 3;
    // Offset chase view so the missile reads in profile against the road
    // instead of hiding behind the player's kart.
    const p = game.player;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    game.camera.eye = [p.x - fx * 7.5 + fz * 7, p.y + 3.4, p.z - fz * 7.5 - fx * 7];
    game.camera.target = [p.x + fx * 8, p.y + 1.2, p.z + fz * 8];
  } else if (name === "finish") {
    game.startRace({
      mode: "gp", trackId: "harbor", laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "balanced", seed: 13579,
    });
    runCountdown(game);
    driveSeconds(game, 6);
    // Freeze a completed race: player wins, full standings, real lap data.
    const times = [184.2, 186.8, 188.1, 190.4, 192.9, 195.2, 197.6, 200.3, 203.8, 207.5];
    game.karts.forEach((kart, i) => {
      kart.position = i + 1;
      kart.finished = true;
      kart.finishTime = times[i];
      kart.lap = 3;
      kart.collisions = [7, 5, 9, 4, 11, 6, 8, 3, 10, 12][i];
      kart.bestLap = 59.4 + i * 0.9;
      kart.progress = 10000 - i * 40;
    });
    game.player.bestLap = 59.4;
    game.race.standings = [...game.karts];
    game.race.time = 184.2;
    game.cup = {
      def: { id: "tidepool", name: "Tidepool Cup", tracks: ["harbor", "canyon", "sky"], laps: 3, difficulty: "easy" },
      raceIndex: 0, kartType: "balanced",
      standings: game.karts.map((k) => ({ name: k.name, points: 0, bestFinish: 99 })),
    };
    game.config.mode = "gp";
    game.state = "results";
    game.showResultsPanel();
    game.hud.hide();
    const p = game.player;
    game.camera.eye = [p.x - Math.sin(p.heading) * 17, p.y + 8, p.z - Math.cos(p.heading) * 17];
    game.camera.target = [p.x, p.y + 1.5, p.z];
  }
  clearMessage();
}
