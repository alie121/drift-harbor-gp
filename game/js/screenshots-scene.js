// screenshots-scene.js — deterministic screenshot setups (?shot=cover|collision|
// items|scope). Each scene drives the real simulation with fixed seeds and
// scripted inputs, then freezes on a readable moment of the final build.
import { aiInput, shapeAiThrottle } from "./kart/ai.js";
import { showTitleScreen } from "./modes/menu-screens.js";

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
    placeRelative(game, leader, 9, 4.6, 33);
    placeRelative(game, alongside, 10.2, -8.8, 32);
    placeRelative(game, shielded, 16, -4.5, 31);
    shielded.shieldTimer = 9;
    const pack = [game.karts[4], game.karts[5], game.karts[6], game.karts[8]];
    placeRelative(game, pack[0], 13, 7.5, 31);
    placeRelative(game, pack[1], 20, 2.0, 30);
    placeRelative(game, pack[2], 24, -7.0, 30);
    // Foreground-left rival fills the empty asphalt apron beside the
    // speedometer without out-sizing the player.
    placeRelative(game, pack[3], 7.0, 9.0, 32);
    clearField(game, [leader, alongside, shielded, ...pack]);
    game.player.position = 3;
    game.player.speed = 34;
    game.player.boostTimer = 1.4;
    // Mid-drift on boost: turned front wheels and a leaned body sell the
    // foreground action instead of a parked-looking rear view.
    game.player.steer = 0.55;
    game.player.drifting = true;
    game.player.heldItem = "star";
    game.player.coins = 4;
    // A coin arc sweeping ahead and one item box up the road, clear of
    // every HUD zone including the bottom-centre item slot.
    const p = game.player;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    game.trackObj.coins.slice(0, 6).forEach((coin, i) => {
      const d = 15 + i * 3.0;
      const lat = 4.9 - Math.sin((i / 5) * Math.PI) * 0.8;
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
    // Twin drift skid marks arcing in from behind the player fill the
    // lower foreground with the slide the pose is selling, instead of
    // empty asphalt. Same quad format the live drift system records.
    game.skids = [];
    for (const side of [-1, 1]) {
      let prev = null;
      for (let d = 1.1; d <= 8.6; d += 0.75) {
        const frac = 0.03 - d / game.trackObj.length;
        const smp = game.trackObj.sampleAt(((frac % 1) + 1) % 1);
        const lat = 1.5 + side * 1.06 - d * d * 0.035;
        const pt = [smp.x + smp.nx * lat, smp.z + smp.nz * lat, smp.y];
        if (prev) {
          game.skids.push([prev[0], prev[1], pt[0], pt[1],
            Math.max(prev[2], pt[2]) + 0.19, smp.tz, smp.tx]);
        }
        prev = pt;
      }
    }
    // The foreground-left rival leaves its own skid pair, so the
    // asphalt between it and the player carries motion too.
    for (const side of [-1, 1]) {
      let prev = null;
      for (let d = 1.1; d <= 7.6; d += 0.75) {
        const frac = 0.03 + (7.0 - d) / game.trackObj.length;
        const smp = game.trackObj.sampleAt(((frac % 1) + 1) % 1);
        const lat = 9.0 + side * 1.06 + d * d * 0.02;
        const pt = [smp.x + smp.nx * lat, smp.z + smp.nz * lat, smp.y];
        if (prev) {
          game.skids.push([prev[0], prev[1], pt[0], pt[1],
            Math.max(prev[2], pt[2]) + 0.19, smp.tz, smp.tx]);
        }
        prev = pt;
      }
    }
    // A third skid sweep through the centre foreground, arcing from
    // behind the camera up toward the leader, so the broad asphalt
    // between the foreground rival and the player carries the pack's
    // motion instead of sitting empty.
    for (const side of [-1, 1]) {
      let prev = null;
      for (let d = -7.5; d <= 8.5; d += 0.8) {
        const frac = 0.03 + d / game.trackObj.length;
        const smp = game.trackObj.sampleAt(((frac % 1) + 1) % 1);
        const lat = 5.6 + side * 1.06 - (d + 7.5) * 0.09;
        const pt = [smp.x + smp.nx * lat, smp.z + smp.nz * lat, smp.y];
        if (prev) {
          game.skids.push([prev[0], prev[1], pt[0], pt[1],
            Math.max(prev[2], pt[2]) + 0.19, smp.tz, smp.tx]);
        }
        prev = pt;
      }
    }
    game.particles.clear();
    // Drift sparks at the rear tyres, so the
    // foreground action reaches the bottom of the frame.
    for (const side of [-1, 1]) {
      const wx = p.x - fx * 1.2 + fz * side * 1.06;
      const wz = p.z - fz * 1.2 - fx * side * 1.06;
      game.particles.burst(wx, p.groundY + 0.35, wz, 18, 0x54c8ff, 3.4, 0.45, "spark", 0.13);
    }
    game.particles.update(0.08);
    // Closer and lower than a chase view, three-quarter on the player:
    // the kart fills the foreground and the empty asphalt apron below
    // it shrinks, while the field ahead still reads.
    frameCamera(game, 6.7, 2.1, 2.35, 7.8, 0.15);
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
    placeOnTrack(game, game.player, 0.589, 2.1, 17);
    // Rival spun across the player's line just ahead-right, close enough
    // that the spark burst bridges the two large karts in centre frame.
    placeRelative(game, rival, 5.0, -3.6, 9);
    rival.heading = game.player.heading - 0.85;
    rival.vx = Math.sin(rival.heading) * 9;
    rival.vz = Math.cos(rival.heading) * 9;
    rival.speed = 9;
    rival.wobble = 1;
    game.player.wobble = 0.7;
    game.player.lap = 2;
    game.player.coins = 7;
    game.player.heldItem = "shield";
    game.player.position = 2;
    game.race.time = 41.2;
    // Third kart farther up the road on the asphalt, clear of the
    // crash pair so the field still reads.
    const third = game.karts[3];
    placeRelative(game, third, 17.4, 0.8, 30);
    clearField(game, [rival, third]);
    // Coins near the camera read as giant discs; keep the crash clean.
    for (const coin of game.trackObj.coins) {
      if (Math.hypot(coin.x - game.player.x, coin.z - game.player.z) < 24) coin.active = false;
    }
    const cx = (game.player.x + rival.x) / 2;
    const cz = (game.player.z + rival.z) / 2;
    const cy = game.player.groundY;
    // Crash skid arcs trailing in from behind the player, so the
    // foreground slope carries the slide instead of sitting empty.
    game.skids = [];
    for (const side of [-1, 1]) {
      let prev = null;
      for (let d = 1.1; d <= 7.6; d += 0.75) {
        const frac = 0.589 - d / game.trackObj.length;
        const smp = game.trackObj.sampleAt(((frac % 1) + 1) % 1);
        const lat = 2.1 + side * 1.06 + d * d * 0.03;
        const pt = [smp.x + smp.nx * lat, smp.z + smp.nz * lat, smp.y];
        if (prev) {
          game.skids.push([prev[0], prev[1], pt[0], pt[1],
            Math.max(prev[2], pt[2]) + 0.19, smp.tz, smp.tx]);
        }
        prev = pt;
      }
    }
    game.particles.clear();
    game.particles.burst(cx, cy + 1.5, cz, 22, 0xffc400, 10.5, 0.7, "spark", 0.105);
    game.particles.burst(cx, cy + 1.5, cz, 12, 0xff6a00, 9.5, 0.65, "spark", 0.1);
    game.particles.burst(cx, cy + 1.6, cz, 6, 0xffffff, 14, 0.55, "spark", 0.09);
    game.particles.burst(cx, cy + 0.5, cz, 3, 0xd8c9a8, 4, 0.8, "dust", 0.1);
    game.particles.shockwave(cx, cy, cz, 0xffd23e, 7, 0.75);
    game.particles.shockwave(cx, cy, cz, 0xffffff, 5, 0.6);
    game.particles.update(0.09);
    game.hud.flash("CRASH!", 1.1);
    // Closer and lower: both karts dominate and the empty banked slope
    // that filled the lower frame is cropped to a foreground edge.
    frameCamera(game, 6.9, -1.9, 2.45, 5.0, 0.95);
  } else if (name === "items") {
    game.startRace({
      mode: "gp", trackId: "sky", laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "balanced", seed: 424242,
    });
    runCountdown(game);
    // One clean item moment with a clear focal hierarchy: the yellow
    // player is the largest kart in the foreground, the missile flies
    // centre-frame at the blue target, the green rival is smaller up
    // the road. No star rainbow or shrink competing; timer matches lap 2.
    const target = game.karts[2];
    placeOnTrack(game, game.player, 0.42, -3.0, 36);
    game.player.position = 3;
    placeRelative(game, target, 16.0, 3.4, 30);
    target.position = 2;
    const alongside = game.karts[3];
    placeRelative(game, alongside, 15, -8.6, 33);
    const pack = [game.karts[4], game.karts[5]];
    placeRelative(game, pack[0], 23, 7.0, 31);
    placeRelative(game, pack[1], 24, -2.5, 30);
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
    // Slightly closer to the player and offset toward the camera side
    // of the flight line, so the fat body shows in three-quarter
    // profile instead of a fin-dominated rear view.
    missile.x = pp.x + (target.x - pp.x) * 0.3 - pfz * 1.0;
    missile.z = pp.z + (target.z - pp.z) * 0.3 + pfx * 1.0;
    missile.y = Math.max(pp.y, target.y) + 2.3;
    missile.heading = Math.atan2(target.x - missile.x, target.z - missile.z);
    missile.target = target;
    game.player.position = 3;
    game.player.speed = 36;
    // Coins near the camera read as giant discs stealing the frame;
    // keep only the distant arc up the road.
    for (const coin of game.trackObj.coins) {
      if (Math.hypot(coin.x - pp.x, coin.z - pp.z) < 21) coin.active = false;
    }
    // Staging starts past the kerb tyre stack that used to out-size the
    // missile; the chase view keeps player and missile dominant.
    frameCamera(game, 7.5, -1.3, 2.9, 8.5, 0.85);
  } else if (name === "scope") {
    // The mode-select hub itself: modes, 3 cups, 3 track maps, 7 items
    // and the 10-kart grid, with the parked grid and harbor alive in
    // the centre gap between the panels. This is the real title screen
    // players navigate, frozen from a fixed camera.
    // Seed a plausible finished-cup record through the real save state
    // (Tidepool: 3 races, 10 pts a win, so 26 is a strong but legal
    // total) so the hub shows earned progression, not a blank record.
    game.save.cups = { ...(game.save.cups || {}), tidepool: 26 };
    showTitleScreen(game);
    game.attractTime = 14;
    const s = game.trackObj.sampleAt(0.995);
    const ahead = game.trackObj.sampleAt(0.045);
    // Higher and farther back than a chase view so several grid rows
    // show in the centre gap — the 10-kart claim is visible, not just
    // asserted by the dots on the right panel.
    game.camera.eye = [s.x - s.tx * 24 + s.nx * 2.2, s.y + 9.5, s.z - s.tz * 24 + s.nz * 2.2];
    game.camera.target = [ahead.x, ahead.y + 1.4, ahead.z];
  }
  // Keep the collision tier flash; clear stale messages elsewhere.
  if (name !== "collision") clearMessage();
}
