// screenshots-scene.js — frozen race moments for the entry screenshots
// (?shot=cover|items|finish|collision). Every scene starts a real race
// with a fixed seed, lets the countdown run through the simulation, then
// parks the field on a readable beat: the opening lap under the gantry,
// a missile away on lap two, the winning crossing, and a canyon crash.
import { showTitleScreen } from "./modes/menu-screens.js";

const STEP = 1 / 60;

function runCountdown(game) {
  for (let i = 0; i < 60 * 4 && game.race.state === "countdown"; i++) {
    game.step(STEP, { throttle: 0, steer: 0, drift: false });
  }
}

/** Put a kart on the road at a lap fraction, already rolling. */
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

/** Put a kart a given distance ahead of (or behind) the player. */
function placeRelative(game, kart, forward, lat, speed) {
  const p = game.player;
  const frac = p.sampleIdx / game.trackObj.samples.length +
    forward / game.trackObj.length;
  return placeOnTrack(game, kart, ((frac % 1) + 1) % 1, lat, speed);
}

/** Park everyone outside the named cast well behind the camera. */
function clearField(game, keep) {
  let back = -42;
  for (const kart of game.karts) {
    if (kart === game.player || keep.includes(kart)) continue;
    placeRelative(game, kart, back, back % 2 ? -3 : 3, 18);
    back -= 8;
  }
}

/** Chase framing offset to one side, road ahead kept in view. */
function frameCamera(game, back, side, height, ahead, targetUp) {
  const p = game.player;
  const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
  game.camera.eye = [
    p.x - fx * back + fz * side, p.y + height, p.z - fz * back - fx * side,
  ];
  game.camera.target = [p.x + fx * ahead, p.y + targetUp, p.z + fz * ahead];
}

/** Coins beside the lens would swell into discs; switch those off. */
function hideNearCoins(game, radius) {
  const p = game.player;
  for (const coin of game.trackObj.coins) {
    if (Math.hypot(coin.x - p.x, coin.z - p.z) < radius) coin.active = false;
  }
}

function startShotRace(game, trackId, seed, kartType = "balanced") {
  game.startRace({
    mode: "gp", trackId, laps: 3, aiCount: 9,
    difficulty: "normal", kartType, seed,
  });
  runCountdown(game);
}

export function setupShot(game, name) {
  const clearMessage = () => {
    game.hud.message.textContent = "";
    game.hud.messageUntil = 0;
  };
  if (name === "cover") {
    // Lap one on the harbor straight, running at the start gantry with
    // the pack strung ahead, a shield in the slot and the lap counter
    // up; the player kart is the largest thing in the foreground.
    startShotRace(game, "harbor", 20261222);
    placeOnTrack(game, game.player, 0.955, 0.2, 30);
    game.player.lap = 1;
    game.player.coins = 3;
    game.player.heldItem = "shield";
    const cast = [
      [game.karts[1], 14.5, -10.5, 31],
      [game.karts[2], 13.5, 6.5, 30],
      [game.karts[3], 20, -3.4, 29],
      [game.karts[4], 22, 3.2, 29],
      [game.karts[5], 25, 0.2, 28],
      [game.karts[6], 9, 9.5, 30],
    ];
    for (const [kart, fwd, lat, spd] of cast) placeRelative(game, kart, fwd, lat, spd);
    clearField(game, cast.map(([kart]) => kart));
    game.race.time = 16.2;
    hideNearCoins(game, 22);
    const p = game.player;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const box = game.trackObj.itemBoxes[0];
    box.active = true;
    box.x = p.x + fx * 16 + fz * 3.2;
    box.z = p.z + fz * 16 - fx * 3.2;
    box.y = p.groundY;
    game.race.updatePositions();
    game.player.position = 3;
    frameCamera(game, 6.6, 1.3, 2.6, 14, 1.6);
  } else if (name === "items") {
    // Lap two in the Sky Garden: the missile is already away and homing
    // on the kart up the road, a second missile waiting in the slot.
    startShotRace(game, "sky", 424242);
    const target = game.karts[2];
    const alongside = game.karts[3];
    placeOnTrack(game, game.player, 0.42, -2.2, 34);
    game.player.lap = 2;
    game.player.coins = 6;
    game.player.heldItem = "missile";
    placeRelative(game, target, 15.5, 2.6, 30);
    placeRelative(game, alongside, 11.5, -5.6, 31);
    clearField(game, [target, alongside]);
    const pp = game.player;
    const pfx = Math.sin(pp.heading), pfz = Math.cos(pp.heading);
    game.items.missiles.length = 0;
    game.items.missiles.push({
      x: pp.x + (target.x - pp.x) * 0.38 - pfz * 0.8,
      z: pp.z + (target.z - pp.z) * 0.38 + pfx * 0.8,
      y: Math.max(pp.y, target.y) + 1.8,
      vx: 0, vz: 0,
      heading: Math.atan2(target.x - pp.x, target.z - pp.z),
      target, owner: pp, life: 7, age: 1,
    });
    game.race.time = 38.6;
    hideNearCoins(game, 14);
    game.race.updatePositions();
    game.player.position = 3;
    frameCamera(game, 7.2, -1.1, 2.8, 10, 0.9);
  } else if (name === "finish") {
    // Final lap at the harbor line: player first across the checkers
    // under the gantry, the chase pair small enough behind to stay
    // clearly beaten.
    startShotRace(game, "harbor", 20261222);
    placeOnTrack(game, game.player, 0.978, 0.3, 32);
    game.player.lap = 3;
    game.player.lapStarted = true;
    game.player.coins = 8;
    game.player.heldItem = "boost";
    game.player.boostTimer = 0.8;
    const second = game.karts[1];
    const third = game.karts[2];
    placeRelative(game, second, 9, 7, 28);
    placeRelative(game, third, 14, -9.5, 27);
    const fourth = game.karts[3];
    placeRelative(game, fourth, 12.5, 12.5, 26);
    clearField(game, [second, third, fourth]);
    game.race.time = 62.4;
    hideNearCoins(game, 18);
    game.race.updatePositions();
    game.player.position = 1;
    second.position = 2;
    third.position = 3;
    frameCamera(game, 7.0, 2.8, 2.7, 12, 1.4);
  } else if (name === "collision") {
    // Canyon contact on lap two: rival slewed across the player's line,
    // spark burst at the touch point and the tier flash up.
    startShotRace(game, "canyon", 777001, "heavy");
    const rival = game.karts[1];
    const third = game.karts[3];
    placeOnTrack(game, game.player, 0.589, 1.6, 18);
    placeRelative(game, rival, 4.6, -2.8, 10);
    rival.heading = game.player.heading - 0.7;
    rival.wobble = 1;
    game.player.wobble = 0.7;
    game.player.lap = 2;
    game.player.coins = 5;
    game.player.heldItem = "shield";
    game.race.time = 41.2;
    placeRelative(game, third, 14, 10.5, 28);
    const fourth = game.karts[4];
    placeRelative(game, fourth, 11, -9.5, 29);
    clearField(game, [rival, third, fourth]);
    const cx = (game.player.x + rival.x) / 2;
    const cz = (game.player.z + rival.z) / 2;
    game.particles.clear();
    game.particles.burst(cx, game.player.groundY + 1.4, cz, 18, 0xffc400, 8, 0.6, "spark", 0.1);
    game.particles.update(0.08);
    hideNearCoins(game, 16);
    game.hud.flash("CRASH!", 1.1);
    game.race.updatePositions();
    game.player.position = 2;
    frameCamera(game, 6.8, -2.8, 2.5, 6.5, 0.9);
  } else if (name === "scope") {
    // Not part of the shipped set any more; the title hub still answers
    // to its old name so stray links land somewhere sensible.
    showTitleScreen(game);
  }
  if (name !== "collision") clearMessage();
}
