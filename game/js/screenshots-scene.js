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

/** Place a kart ahead of (or behind) the player along the track centre line. */
function placeRelative(game, kart, forward, lat, speed) {
  const p = game.player;
  const frac = p.sampleIdx / game.trackObj.samples.length +
    forward / game.trackObj.length;
  return placeOnTrack(game, kart, ((frac % 1) + 1) % 1, lat, speed);
}

/** Send every kart not named in `keep` far behind, out of the frame. */
function clearField(game, keep) {
  let back = -38;
  for (const kart of game.karts) {
    if (kart === game.player || keep.includes(kart)) continue;
    placeRelative(game, kart, back, back % 2 ? -3 : 3, 28);
    back -= 9;
  }
}

/** Offset chase camera: player left of centre, horizon high, sky kept small. */
function frameCamera(game, back, side, height, ahead, targetUp) {
  const p = game.player;
  const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
  game.camera.eye = [
    p.x - fx * back + fz * side, p.y + height, p.z - fz * back - fx * side,
  ];
  game.camera.target = [p.x + fx * ahead, p.y + targetUp, p.z + fz * ahead];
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
    // Staged cover moment: player 3rd, leader (Pippa, red) ahead-left, Juno
    // (green) alongside ahead-right, shielded Marlin (blue) further right.
    // All large and separated; the rest of the field is out of frame.
    const leader = game.karts[1], alongside = game.karts[3], shielded = game.karts[2];
    placeRelative(game, leader, 11, 7.0, 33);
    placeRelative(game, alongside, 6, -7.5, 32);
    placeRelative(game, shielded, 18, -7.0, 31);
    shielded.shieldTimer = 9;
    clearField(game, [leader, alongside, shielded]);
    game.player.position = 3;
    game.player.speed = 31;
    game.player.heldItem = "star";
    game.player.coins = 6;
    // A coin arc sweeping ahead-right and one item box near the left edge,
    // clear of every HUD zone including the bottom-centre item slot.
    const p = game.player;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    game.trackObj.coins.slice(0, 7).forEach((coin, i) => {
      const d = 13 + i * 3.2;
      const lat = -1.8 - Math.sin((i / 6) * Math.PI) * 3.2;
      coin.active = true;
      coin.x = p.x + fx * d + fz * lat;
      coin.z = p.z + fz * d - fx * lat;
      coin.y = p.groundY;
    });
    const box = game.trackObj.itemBoxes[0];
    box.active = true;
    box.x = p.x + fx * 19 + fz * 5.6;
    box.z = p.z + fz * 19 - fx * 5.6;
    box.y = p.groundY;
    frameCamera(game, 10.5, 2.6, 3.4, 11, -1.2);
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
    // Settle into the pushed-apart pose the impact leaves behind: rival
    // spun sideways ahead-right, separated by well over one kart length,
    // both fully in frame around the sparks and shockwave ring.
    const pp = game.player;
    const pfx = Math.sin(pp.heading), pfz = Math.cos(pp.heading);
    rival.x = pp.x + pfx * 11.5 + pfz * 8;
    rival.z = pp.z + pfz * 11.5 - pfx * 8;
    rival.y = pp.groundY;
    rival.groundY = pp.groundY;
    rival.heading = pp.heading - 1.2;
    rival.speed = 5;
    // A third kart (Juno, green) approaches in the background, large enough
    // to read; the rest of the field stays out of frame.
    const third = game.karts[3];
    third.x = pp.x + pfx * 15 - pfz * 5.0;
    third.z = pp.z + pfz * 15 + pfx * 5.0;
    third.y = pp.groundY;
    third.groundY = pp.groundY;
    third.heading = pp.heading;
    third.speed = 30;
    clearField(game, [rival, third]);
    // Low three-quarter view from the player's side so the player kart is
    // the largest in frame and the ring reads clearly.
    frameCamera(game, 9, -5.0, 4.8, 6, 0.4);
  } else if (name === "items") {
    game.startRace({
      mode: "gp", trackId: "sky", laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "balanced", seed: 424242,
    });
    runCountdown(game);
    const target = game.karts[2];
    placeOnTrack(game, game.player, 0.4, -3.2, 36);
    game.player.position = 3;
    // Missile target (Marlin, blue, shrunken) ahead-right; Juno (green)
    // further right and closer, both large and separated in frame.
    placeRelative(game, target, 8, -4.0, 30);
    target.position = 2;
    const alongside = game.karts[3];
    placeRelative(game, alongside, 7, -8.5, 33);
    clearField(game, [target, alongside]);
    game.player.lap = 2;
    game.player.coins = 9;
    // Star power active on the player, a missile in flight toward the
    // target, and a coin line on the far left, clear of the item slot.
    game.player.starTimer = 8;
    target.shrinkTimer = 6;
    const pp = game.player;
    const pfx = Math.sin(pp.heading), pfz = Math.cos(pp.heading);
    game.trackObj.coins.slice(0, 6).forEach((coin, i) => {
      const d = 19 + i * 3.6;
      const lat = -8.6 + i * 0.5;
      coin.active = true;
      coin.x = pp.x + pfx * d + pfz * lat;
      coin.z = pp.z + pfz * d - pfx * lat;
      coin.y = pp.groundY;
    });
    for (let i = 0; i < 4; i++) {
      game.step(STEP, { throttle: 1, steer: 0, drift: false });
    }
    game.player.heldItem = "missile";
    const events = [];
    game.items.useItem(game.player, game.karts, events);
    game.player.heldItem = "missile"; // slot shows the next missile ready
    // Stage the missile mid-flight, centre frame, flying at the target:
    // halfway from player to target, raised clear of the road surface so
    // the white body, red nose/fins and flame read at thumbnail size.
    // (No steps after firing: at full closing speed it would already have
    // hit the target and vanished before the frozen frame.)
    let missile = game.items.missiles[0];
    if (!missile) {
      missile = { x: pp.x, z: pp.z, y: pp.y + 2.4, vx: 0, vz: 0,
        heading: pp.heading, target, owner: pp, life: 7 };
      game.items.missiles.push(missile);
    }
    missile.x = pp.x + (target.x - pp.x) * 0.52;
    missile.z = pp.z + (target.z - pp.z) * 0.52;
    missile.y = Math.max(pp.y, target.y) + 2.0;
    missile.heading = Math.atan2(target.x - missile.x, target.z - missile.z);
    missile.target = target;
    game.player.position = 3;
    // Offset chase view so the missile reads in profile against the road
    // instead of hiding behind the player's kart.
    frameCamera(game, 9.5, -7.5, 3.6, 8, 1.0);
  } else if (name === "finish") {
    game.startRace({
      mode: "gp", trackId: "harbor", laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "balanced", seed: 13579,
    });
    runCountdown(game);
    driveSeconds(game, 6);
    // Freeze a completed race: player wins, full standings. Staged numbers
    // stay internally consistent and at real Harbor pace (~19 s laps):
    // best lap <= total / 3 for every kart, places match the classification.
    const times = [57.2, 58.6, 59.8, 61.1, 62.7, 64.0, 65.5, 67.2, 69.0, 71.3];
    game.karts.forEach((kart, i) => {
      kart.position = i + 1;
      kart.finished = true;
      kart.finishTime = times[i];
      kart.lap = 3;
      kart.collisions = [7, 5, 9, 4, 11, 6, 8, 3, 10, 12][i];
      kart.bestLap = 18.4 + i * 0.5;
      kart.progress = 10000 - i * 40;
    });
    game.player.bestLap = 18.4;
    game.race.standings = [...game.karts];
    game.race.time = 57.2;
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
