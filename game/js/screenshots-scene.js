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
    // Cinematic cover: low close chase camera, player kart large in the
    // lower-centre foreground on boost, rivals flanking left and right and
    // more of the 10-kart field strung out ahead so the scope reads. The
    // road and kerbs fill the lower frame; no empty off-road corner.
    placeOnTrack(game, game.player, 0.03, 1.5, 34);
    game.race.time = 8.5;
    const leader = game.karts[1], alongside = game.karts[3], shielded = game.karts[2];
    placeRelative(game, leader, 10, 5.0, 33);
    placeRelative(game, alongside, 10.5, -8.4, 32);
    placeRelative(game, shielded, 16, -4.5, 31);
    shielded.shieldTimer = 9;
    const pack = [game.karts[4], game.karts[5], game.karts[6], game.karts[8]];
    placeRelative(game, pack[0], 13, 7.5, 31);
    placeRelative(game, pack[1], 20, 2.0, 30);
    placeRelative(game, pack[2], 24, -7.0, 30);
    placeRelative(game, pack[3], 9, -8.5, 32);
    clearField(game, [leader, alongside, shielded, ...pack]);
    game.player.position = 3;
    game.player.speed = 34;
    game.player.boostTimer = 1.4;
    game.player.heldItem = "star";
    game.player.coins = 6;
    // A coin arc sweeping ahead and one item box up the road, clear of
    // every HUD zone including the bottom-centre item slot.
    const p = game.player;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    game.trackObj.coins.slice(0, 6).forEach((coin, i) => {
      const d = 15 + i * 3.0;
      const lat = 5.2 - Math.sin((i / 5) * Math.PI) * 1.6;
      coin.active = true;
      coin.x = p.x + fx * d + fz * lat;
      coin.z = p.z + fz * d - fx * lat;
      coin.y = p.groundY;
    });
    const box = game.trackObj.itemBoxes[0];
    box.active = true;
    box.x = p.x + fx * 18 + fz * 6.2;
    box.z = p.z + fz * 18 - fx * 6.2;
    box.y = p.groundY;
    game.particles.clear();
    frameCamera(game, 7.8, 2.0, 2.8, 9.5, -0.8);
  } else if (name === "collision") {
    game.startRace({
      mode: "gp", trackId: "canyon", laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "heavy", seed: 777001,
    });
    runCountdown(game);
    // Kart-vs-kart crash frozen at contact on the asphalt: both karts
    // large in the centre of frame, rival spun across the player's line,
    // sparks and thin shockwave rings at the contact point, tier flash
    // up. Timer and speed match a lap-2 impact still rolling.
    const rival = game.karts[1];
    placeOnTrack(game, game.player, 0.47, 4.4, 17);
    // Rival right against the player's flank on the asphalt (lateral gap
    // 2.8, barely ahead), spun across the player's line, so the contact
    // point sits between two large karts dominating the centre frame.
    placeRelative(game, rival, 3.6, -0.6, 9);
    rival.heading = game.player.heading - 0.85;
    rival.vx = Math.sin(rival.heading) * 9;
    rival.vz = Math.cos(rival.heading) * 9;
    rival.speed = 9;
    rival.wobble = 1;
    game.player.wobble = 0.7;
    game.player.lap = 2;
    game.player.coins = 3;
    game.player.heldItem = "shield";
    game.player.position = 2;
    game.race.time = 41.2;
    // Third kart up the road on the asphalt near the player's side, not
    // stranded on the sand at this bend.
    const third = game.karts[3];
    placeRelative(game, third, 13, 6.6, 30);
    clearField(game, [rival, third]);
    const cx = (game.player.x + rival.x) / 2;
    const cz = (game.player.z + rival.z) / 2;
    const cy = game.player.groundY;
    game.particles.clear();
    game.particles.burst(cx, cy + 1.5, cz, 38, 0xffd23e, 12, 0.75, "spark", 0.14);
    game.particles.burst(cx, cy + 1.5, cz, 18, 0xff8c1a, 9, 0.7, "spark", 0.13);
    game.particles.burst(cx, cy + 0.5, cz, 7, 0xd8c9a8, 5, 0.85, "dust", 0.16);
    game.particles.shockwave(cx, cy, cz, 0xffd23e, 7, 0.75);
    game.particles.shockwave(cx, cy, cz, 0xffffff, 5, 0.6);
    game.particles.update(0.14);
    game.hud.flash("CRASH!", 1.1);
    frameCamera(game, 8.0, 0.8, 3.0, 3.6, 0.9);
  } else if (name === "items") {
    game.startRace({
      mode: "gp", trackId: "sky", laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "balanced", seed: 424242,
    });
    runCountdown(game);
    // One clean item moment: a missile in flight toward the blue target
    // ahead-right, green rival alongside, two more karts up the road.
    // No star rainbow or shrink competing with the missile; timer
    // matches lap 2.
    const target = game.karts[2];
    placeOnTrack(game, game.player, 0.4, -3.2, 36);
    game.player.position = 3;
    placeRelative(game, target, 10.5, -4.0, 30);
    target.position = 2;
    const alongside = game.karts[3];
    placeRelative(game, alongside, 7, -9.5, 33);
    const pack = [game.karts[4], game.karts[5]];
    placeRelative(game, pack[0], 20, 8.0, 31);
    placeRelative(game, pack[1], 21, -2.0, 30);
    clearField(game, [target, alongside, ...pack]);
    game.player.lap = 2;
    game.player.coins = 9;
    const pp = game.player;
    const pfx = Math.sin(pp.heading), pfz = Math.cos(pp.heading);
    for (let i = 0; i < 4; i++) {
      game.step(STEP, { throttle: 1, steer: 0, drift: false });
    }
    game.particles.clear();
    game.race.time = 38.6;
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
    missile.x = pp.x + (target.x - pp.x) * 0.58;
    missile.z = pp.z + (target.z - pp.z) * 0.58;
    missile.y = Math.max(pp.y, target.y) + 1.7;
    missile.heading = Math.atan2(target.x - missile.x, target.z - missile.z);
    missile.target = target;
    game.player.position = 3;
    game.player.speed = 36;
    // Offset chase view so the missile reads in profile against the road
    // instead of hiding behind the player's kart.
    frameCamera(game, 7.6, -5.6, 3.1, 7.5, 0.7);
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
    game.camera.eye = [p.x - Math.sin(p.heading) * 23 - Math.cos(p.heading) * 6, p.y + 11, p.z - Math.cos(p.heading) * 23 + Math.sin(p.heading) * 6];
    game.camera.target = [p.x, p.y + 1.5, p.z];
  }
  // Keep the collision tier flash; clear stale messages elsewhere.
  if (name !== "collision") clearMessage();
}
