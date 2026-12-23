// effects.js — race event effects: kart exhaust/drift particles, collision and
// item event handling (sounds, shake, flashes), vignette and ambient life
// (clouds, birds, boats, tumbleweed) drawn each frame.
import { clamp, formatTime, ordinal } from "./engine/math.js";
import { ball, box, cone, ellipsoid, quad, rgb, shade, tri, tube } from "./engine/mesh.js";

export function emitKartFx(game, kart, dt) {
  const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
  if (kart.drifting && Math.abs(kart.speed) > 14) {
    const tier = kart.driftTime > 1.7 ? 0xb46bff : kart.driftTime > 1.05 ? 0xff8c1a : 0x54c8ff;
    game.particles.burst(kart.x - fx * 1.2, kart.y + 0.35, kart.z - fz * 1.2,
      2, tier, 3.2, 0.4, "spark", 0.15);
    // Skid marks under both rear wheels while the slide lasts.
    if (!kart.airborne) {
      for (const side of [-1, 1]) {
        const wx = kart.x - fx * 1.12 + fz * side * 1.06;
        const wz = kart.z - fz * 1.12 - fx * side * 1.06;
        const key = `${kart.id}:${side}`;
        const prev = game.skidPrev?.[key];
        if (prev && Math.hypot(wx - prev[0], wz - prev[1]) > 0.7) {
          game.skids.push([prev[0], prev[1], wx, wz, kart.groundY + 0.19, fz, fx]);
          if (game.skids.length > 900) game.skids.splice(0, game.skids.length - 900);
        }
        (game.skidPrev ??= {})[key] = [wx, wz];
      }
    }
  } else if (game.skidPrev) {
    delete game.skidPrev[`${kart.id}:-1`];
    delete game.skidPrev[`${kart.id}:1`];
  }
  if (kart.starTimer > 0) {
    const cols = [0xff5d5d, 0xffd23e, 0x4ecb71, 0x3e9bff, 0xff5d8f];
    game.particles.burst(kart.x, kart.y + 1.1, kart.z, 2,
      cols[Math.floor(game.ambientTime * 8 + kart.id) % cols.length],
      3.6, 0.55, "spark", 0.2);
  }
  if (kart.magnetTimer > 0 && game.rng() < 0.5) {
    game.particles.burst(kart.x, kart.y + 1.4, kart.z, 1, 0xff5d8f, 2.4, 0.4, "spark", 0.15);
  }
  if (kart.boostTimer > 0) {
    game.particles.burst(kart.x - fx * 1.9, kart.y + 0.55, kart.z - fz * 1.9,
      2, 0xffa53e, 2.2, 0.32, "flame", 0.34);
  }
  // Soft exhaust puffs while the engine works, denser under boost.
  if (Math.abs(kart.speed) > 6 && game.rng() < (kart.boostTimer > 0 ? 0.85 : 0.3)) {
    const side = game.rng() < 0.5 ? -0.3 : 0.3;
    game.particles.burst(
      kart.x - fx * 1.95 + fz * side, kart.y + 0.42, kart.z - fz * 1.95 - fx * side,
      1, 0xd8dee8, 1.1, 0.65, "smoke", 0.17);
  }
  if (kart.offroad && Math.abs(kart.speed) > 10 && game.rng() < 0.75) {
    game.particles.burst(kart.x - fx * 1.2, kart.y + 0.3, kart.z - fz * 1.2,
      1, 0xcbb27a, 2.2, 0.5, "dust", 0.15);
  }
  if (kart.scraping && Math.abs(kart.speed) > 12 && game.rng() < 0.8) {
    game.particles.burst(kart.x, kart.y + 0.6, kart.z, 1, 0xffd23e, 5, 0.35, "spark", 0.13);
  }
}

export function handleRaceEvents(game, events) {
  for (const e of events) {
    const mine = e.kart?.isPlayer || e.a?.isPlayer || e.b?.isPlayer;
    switch (e.type) {
      case "countdown":
        game.audio.countdown(e.count === 0);
        game.hud.flash(e.count === 0 ? "GO!" : String(e.count), 0.85);
        break;
      case "go":
        game.hud.flash("GO!", 0.9);
        break;
      case "contact": {
        const counts = { light: 5, medium: 14, heavy: 32, crash: 42 };
        const sparkSize = { light: 0.17, medium: 0.2, heavy: 0.24, crash: 0.26 }[e.tier];
        game.particles.burst(e.x, e.y, e.z, counts[e.tier], 0xffd23e, 12, 0.75, "spark", sparkSize);
        if (e.tier === "heavy" || e.tier === "crash") {
          game.particles.burst(e.x, e.y, e.z, 14, 0xff8c1a, 9, 0.7, "spark", 0.21);
        }
        if (e.tier !== "light") {
          game.particles.burst(e.x, e.y - 0.3, e.z, 10, 0xd8c9a8, 5, 0.85, "dust", 0.26);
        }
        if (e.tier === "heavy" || e.tier === "crash") {
          game.particles.shockwave(e.x, Math.max(e.a.y, e.b.y), e.z, 0xffd23e, e.tier === "crash" ? 7 : 5.5, 0.75);
          game.particles.shockwave(e.x, Math.max(e.a.y, e.b.y), e.z, 0xffffff, e.tier === "crash" ? 5 : 4, 0.6);
        }
        if (mine) {
          if (e.tier === "heavy" || e.tier === "crash") {
            game.hud.flash(`${e.tier.toUpperCase()}!`, 1.1);
          }
          game.audio.collision(e.tier);
          game.camera.addTrauma({ light: 0.1, medium: 0.32, heavy: 0.62, crash: 1 }[e.tier]);
          if (e.tier === "crash") flashVignette(game);
        }
        break;
      }
      case "wallHit":
        game.particles.burst(e.kart.x, e.kart.y + 0.7, e.kart.z, 8, 0xffd23e, 7, 0.45, "spark", 0.15);
        if (mine) {
          game.audio.collision(e.impact > 26 ? "heavy" : e.impact > 15 ? "medium" : "light");
          game.camera.addTrauma(clamp(e.impact / 60, 0.08, 0.55));
        }
        break;
      case "shieldBreak":
        game.particles.burst(e.kart.x, e.kart.y + 1.2, e.kart.z, 20, 0x54c8ff, 8, 0.6, "spark", 0.18);
        if (mine) { game.audio.shieldBreak(); game.hud.flash("SHIELD DOWN!", 0.9); }
        break;
      case "pickup":
        game.particles.burst(e.x, e.y, e.z, 10, 0x18c8e8, 4.5, 0.5, "spark", 0.16);
        if (mine) game.audio.pickup();
        break;
      case "boostUsed": case "padBoost": case "driftBoost":
        if (mine) game.audio.boost();
        break;
      case "missileFired":
        if (mine) game.audio.missile();
        break;
      case "missileHit":
        game.particles.burst(e.x, e.y, e.z, 26, 0xff8c1a, 10, 0.7, "spark", 0.2);
        game.particles.burst(e.x, e.y, e.z, 10, 0x555f6e, 4, 0.9, "smoke", 0.5);
        game.particles.shockwave(e.x, e.kart.y, e.z, 0xffa53e, 6);
        if (mine || e.owner?.isPlayer) {
          game.audio.explosion();
          if (mine) { game.camera.addTrauma(0.65); game.hud.flash("MISSILE HIT!", 1); }
        }
        break;
      case "oilHit":
        game.particles.burst(e.x, e.y, e.z, 12, 0x2b2f36, 5, 0.6, "dust", 0.35);
        if (mine) { game.audio.spin(); game.hud.flash("OIL SLICK!", 1); }
        break;
      case "impact":
        if (mine && e.kart.spinTimer > 0) game.audio.spin();
        break;
      case "starUsed":
        game.particles.burst(e.kart.x, e.kart.y + 1.6, e.kart.z, 30, 0xffd23e, 7, 0.8, "confetti", 0.2);
        if (mine) { game.audio.star(); game.hud.flash("STAR POWER!", 1.2); }
        break;
      case "starHit":
        game.particles.burst(e.x, e.y, e.z, 24, 0xffd23e, 9, 0.7, "spark", 0.2);
        if (mine) { game.audio.spin(); game.hud.flash("STAR RAM!", 1); }
        else if (e.owner?.isPlayer) game.audio.boost();
        break;
      case "lightningUsed":
        if (mine) { game.audio.lightning(); game.hud.flash("LIGHTNING!", 1.2); }
        else game.audio.lightning();
        flashVignette(game);
        break;
      case "shrunk":
        game.particles.burst(e.kart.x, e.kart.y + 1.4, e.kart.z, 16, 0xffe93e, 6, 0.6, "spark", 0.18);
        if (mine) game.hud.flash("SHRUNK!", 1);
        break;
      case "magnetUsed":
        if (mine) { game.audio.magnet(); game.hud.flash("COIN MAGNET!", 1.2); }
        break;
      case "coin":
        game.particles.burst(e.x, e.y, e.z, 8, 0xffd23e, 3.6, 0.45, "spark", 0.15);
        if (mine) game.audio.coin();
        break;
      case "lap":
        game.audio.lap();
        game.hud.flash(e.final ? "FINAL LAP!" : `LAP ${e.kart.lap}`, 1.4);
        break;
      case "kartFinished":
        if (mine) {
          game.audio.fanfare();
          game.hud.flash("FINISH!", 2.4);
          game.particles.burst(e.kart.x, e.kart.y + 2.5, e.kart.z, 42, 0xffd23e, 9, 1.1, "confetti", 0.2);
        }
        break;
      case "raceResults":
        game.onRaceResults();
        break;
    }
  }
}

export function flashVignette(game) {
  game.vignette.style.opacity = "1";
  setTimeout(() => { game.vignette.style.opacity = "0"; }, 180);
}

/**
 * Animated life over the static scenery: sun, drifting clouds and birds
 * everywhere; harbor wave sparkle and bobbing buoys; canyon tumbleweed;
 * sky-garden hot-air balloons. Deterministic from time, no state.
 */
export function drawAmbientLife(game, out, time) {
  if (!game.trackObj) return;
  const kind = game.trackObj.def.props;
  const pal = game.trackObj.palette;
  const eye = game.camera.eye;
  // Start lamps follow the countdown: reds count down, then green.
  {
    const s0 = game.trackObj.samples[0];
    const yaw = Math.atan2(s0.tx, s0.tz);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const race = game.race;
    const count = race?.state === "countdown"
      ? Math.max(0, Math.ceil(race.countdown - 0.6)) : 0;
    [-2.4, -1.2, 0, 1.2, 2.4].forEach((lat, i) => {
      const lit = race?.state === "countdown" ? i < count : i >= 3;
      const col = race?.state === "countdown"
        ? (lit ? 0xff2a1a : 0x3a1512) : (lit ? 0x2ee66b : 0x14301e);
      ball(out, s0.x + s0.nx * lat - fx * 0.5, s0.y + 8.05,
        s0.z + s0.nz * lat - fz * 0.5, 0.4, rgb(col), 6, 9);
    });
  }
  // Sun disc + halo far along the palette sun direction.
  const sunDir = pal.sun;
  const sunPos = [eye[0] + sunDir[0] * 620, 150 + sunDir[1] * 190, eye[2] + sunDir[2] * 620];
  ball(out, sunPos[0], sunPos[1], sunPos[2], 34, rgb(0xfff3b0), 7, 12);
  ball(out, sunPos[0], sunPos[1], sunPos[2], 47, rgb(0xffe98a), 6, 10);
  // Clouds in three parallax layers: near puffs large, low and fast
  // with blue-grey shaded bellies; far puffs small, high, pale and
  // slow — the sky itself carries a scale gradient.
  for (let i = 0; i < 18; i++) {
    const layer = i % 3; // 0 near, 1 mid, 2 far
    const speed = [3.4, 2.1, 1.15][layer];
    const cx = ((i * 137.5 + time * speed) % 640) - 320;
    const cz = ((i * 211.3) % 560) - 280;
    const cy = [100, 104, 118][layer] + (i % 4) * 4
      + Math.sin(time * 0.24 + i * 2.1) * 1.6;
    const s = [0.72, 0.74, 0.56][layer] * (1 + (i % 3) * 0.2);
    // Colours past white: the lit shader halves undersides, so a
    // plain white puff shades to grey; vapour needs the headroom.
    const tint = kind === "canyon" ? [2.15, 2.0, 1.75] : [2.05, 2.12, 2.25];
    const belly = kind === "canyon" ? [1.95, 1.75, 1.45] : [1.85, 1.95, 2.18];
    // Tiered compound puffs: a broad vapour base, a brighter middle
    // mass and two smaller crowns, so even horizon clouds have volume
    // instead of reading as one flat white strip. Segment counts are
    // trimmed on the broad parts to pay for the crowns.
    const seg = layer === 0 ? [5, 8] : [4, 7];
    ellipsoid(out, cx, cy, cz, 11.5 * s, 3.4 * s, 7.5 * s, tint, i * 0.7, seg[0], seg[1]);
    ellipsoid(out, cx + 8.5 * s, cy - 0.7, cz + 2, 9.5 * s, 3.5 * s, 6.5 * s,
      tint.map((v) => v * 0.97), i, seg[0] - 1, seg[1] - 1);
    ellipsoid(out, cx - 9 * s, cy - 1.0, cz - 1.5, 8 * s, 3.2 * s, 5.8 * s,
      tint.map((v) => v * 0.95), i * 1.3, seg[0] - 1, seg[1] - 1);
    ellipsoid(out, cx - 2.5 * s, cy + 2.6 * s, cz - 0.5, 7.2 * s, 2.9 * s, 5.2 * s,
      tint.map((v) => v * 1.04), i * 0.9, seg[0] - 1, seg[1] - 1);
    ellipsoid(out, cx + 4.8 * s, cy + 2.1 * s, cz + 1.2, 5.6 * s, 2.4 * s, 4.4 * s,
      tint.map((v) => v * 1.02), i * 1.7, seg[0] - 1, seg[1] - 1);
    ellipsoid(out, cx + 1.5 * s, cy - 1.8 * s, cz, 9.5 * s, 1.25 * s, 6 * s,
      belly, i * 0.7, seg[0] - 1, seg[1] - 1);
  }
  // Far bird flock: tiny pale silhouettes at twice the near birds'
  // radius, so the sky has a third depth plane.
  for (let i = 0; i < 7; i++) {
    const a = time * 0.05 + i * 0.9 + 1.7;
    const r = 215 + (i % 3) * 42;
    const bx = Math.sin(a) * r, bz = Math.cos(a) * r;
    const by = 66 + (i % 3) * 9;
    const heading = a + Math.PI / 2;
    const fx = Math.sin(heading), fz = Math.cos(heading);
    const flap = Math.sin(time * 7 + i * 2.3) * 1.1;
    const col = shade(rgb(0x5a708c), 1.15);
    for (const side of [-1, 1]) {
      tri(out, [bx, by, bz],
        [bx + fx * 2.2, by + 0.3, bz + fz * 2.2],
        [bx + fz * side * 3.8 - fx, by + flap, bz - fx * side * 3.8 - fz], col);
    }
  }
  // Birds: two flapping wings on wide lazy circles.
  for (let i = 0; i < 9; i++) {
    const a = time * (0.11 + (i % 3) * 0.02) + i * 2.4;
    const r = 88 + (i % 4) * 34;
    const bx = Math.sin(a) * r, bz = Math.cos(a) * r;
    const by = 33 + (i % 3) * 7 + Math.sin(time * 1.7 + i * 3) * 2.2;
    const heading = a + Math.PI / 2;
    const fx = Math.sin(heading), fz = Math.cos(heading);
    const flap = Math.sin(time * 9 + i * 1.9) * 0.75;
    const col = rgb(kind === "canyon" ? 0x5a4232 : 0x2b3a4a);
    for (const side of [-1, 1]) {
      tri(out, [bx, by, bz],
        [bx + fx * 1.5, by + 0.25, bz + fz * 1.5],
        [bx + fz * side * 2.5 - fx * 0.7, by + flap, bz - fx * side * 2.5 - fz * 0.7], col);
    }
    ellipsoid(out, bx, by, bz, 0.42, 0.36, 1.05, shade(col, 1.25), heading, 4, 7);
  }
  // Falling leaves / petals drifting across every circuit.
  for (let i = 0; i < 26; i++) {
    const fall = (time * (1.1 + (i % 4) * 0.22) + i * 7.31) % 26;
    const lx = ((i * 53.7 + time * 2.1) % 240) - 120 + Math.sin(time * 1.8 + i * 2.4) * 2.4;
    const lz = ((i * 91.3) % 240) - 120 + Math.cos(time * 1.5 + i) * 2.0;
    const leafCol = kind === "sky" ? rgb(0xff9ecb)
      : kind === "canyon" ? rgb(0xe0a266) : rgb(0x7ed491);
    box(out, lx, 24 - fall, lz, 0.42, 0.08, 0.3, leafCol,
      time * 2 + i, Math.sin(time * 3 + i) * 0.8);
  }
  if (kind === "harbor") {
    // Rotating lighthouse beam sweeping the island.
    const beamA = time * 0.55;
    const bfx = Math.sin(beamA), bfz = Math.cos(beamA);
    tri(out, [-6, 12.9, -6],
      [-6 + bfx * 95 - bfz * 7, 3.5, -6 + bfz * 95 + bfx * 7],
      [-6 + bfx * 95 + bfz * 7, 3.5, -6 + bfz * 95 - bfx * 7], rgb(0xfff6c8));
    ball(out, -6, 12.9, -6, 1.7 + Math.sin(time * 4) * 0.18, rgb(0xfff3b0), 6, 10);
    // A sailboat under way around the island, heeling and bobbing.
    const boatA = time * 0.045 + 1.2;
    const bx2 = Math.sin(boatA) * 196, bz2 = Math.cos(boatA) * 196;
    const byaw = boatA + Math.PI / 2;
    const bob = Math.sin(time * 1.6) * 0.35;
    const heel = Math.sin(time * 1.1) * 0.1;
    box(out, bx2, -0.6 + bob, bz2, 4.4, 2.2, 12.5, rgb(0xe23b30), byaw, 0, heel);
    box(out, bx2, 0.9 + bob, bz2, 3.4, 1.1, 5.2, rgb(0xf5f2ea), byaw, 0, heel);
    tube(out, [bx2, 0.8 + bob, bz2],
      [bx2 + Math.cos(byaw) * heel * 9, 11.5 + bob, bz2 - Math.sin(byaw) * heel * 9],
      0.2, rgb(0x8a5a33), 6);
    const mfx = Math.sin(byaw), mfz = Math.cos(byaw);
    tri(out, [bx2, 11.2 + bob, bz2], [bx2, 2.4 + bob, bz2],
      [bx2 - mfx * 5.6, 2.6 + bob, bz2 - mfz * 5.6], rgb(0xffffff));
    tri(out, [bx2, 11.2 + bob, bz2], [bx2 + mfx * 4.6, 2.6 + bob, bz2 + mfz * 4.6],
      [bx2, 2.4 + bob, bz2], rgb(0xffd23e));
    // Shoreline foam ring breathing in and out.
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r = 209 + Math.sin(time * 1.3 + i * 0.9) * 2.6;
      box(out, Math.sin(a) * r, -1.15, Math.cos(a) * r, 7.5, 0.3, 1.6,
        rgb(0xeaf7ff), a + Math.PI / 2);
    }
    // Wave sparkle strips on the sea + bobbing channel buoys.
    for (let i = 0; i < 46; i++) {
      const a = i * 2.39996; // golden-angle scatter on the water ring
      const r = 228 + (i % 7) * 26;
      const wx = Math.sin(a) * r + Math.sin(time * 0.7 + i) * 3;
      const wz = Math.cos(a) * r + Math.cos(time * 0.55 + i * 1.3) * 3;
      const len = 5 + (i % 4) * 2.2;
      const glow = 0.75 + Math.sin(time * 2.2 + i * 2.7) * 0.35;
      box(out, wx, -1.25, wz, len, 0.22, 0.85, shade(rgb(0xbdf3ff), glow), a + 1.2);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.35;
      const bx = Math.sin(a) * 218, bz = Math.cos(a) * 218;
      const bobY = -1.1 + Math.sin(time * 1.8 + i * 1.7) * 0.42;
      cone(out, bx, bobY, bz, 1.5, 3.1, rgb(i % 2 ? 0xe23b30 : 0x27ae60), 9);
      ball(out, bx, bobY + 3.35, bz, 0.5, rgb(0xfff3b0), 5, 7);
    }
  } else if (kind === "canyon") {
    // A big eagle riding a thermal over the gorge.
    const ea = time * 0.16 + 2.0;
    const ex = Math.sin(ea) * 72, ez = Math.cos(ea) * 72;
    const ey = 52 + Math.sin(time * 0.8) * 3.5;
    const ehead = ea + Math.PI / 2;
    const efx = Math.sin(ehead), efz = Math.cos(ehead);
    const glide = Math.sin(time * 2.2) * 0.22;
    for (const side of [-1, 1]) {
      tri(out, [ex, ey, ez],
        [ex + efx * 2.6, ey + 0.3, ez + efz * 2.6],
        [ex + efz * side * 6.4 - efx * 1.6, ey + glide * side, ez - efx * side * 6.4 - efz * 1.6],
        rgb(0x4a3421));
    }
    ellipsoid(out, ex, ey, ez, 0.8, 0.65, 2.1, rgb(0x6b4a2f), ehead, 5, 8);
    ball(out, ex + efx * 2.1, ey + 0.35, ez + efz * 2.1, 0.62, rgb(0xf5f2ea), 5, 8);
    // Tumbleweeds rolling across the infield on the wind.
    for (let i = 0; i < 4; i++) {
      const cycle = (time * (5.5 + i) + i * 97) % 300;
      const tx = -150 + cycle;
      const tz = -60 + i * 38 + Math.sin(time * 0.6 + i * 2) * 9;
      const ty = 1.15 + Math.abs(Math.sin(time * 3.1 + i * 2.4)) * 0.85;
      const roll = time * 2.6 + i;
      for (let ringI = 0; ringI < 3; ringI++) {
        const a = roll + ringI * 1.05;
        tube(out,
          [tx + Math.cos(a) * 1.15, ty + Math.sin(a) * 1.15, tz - 0.5],
          [tx - Math.cos(a) * 1.15, ty - Math.sin(a) * 1.15, tz + 0.5],
          0.09, rgb(0xb98a56), 4);
      }
      ellipsoid(out, tx, ty, tz, 1.05, 1.0, 1.05, rgb(0xc9a266), roll, 5, 7);
    }
    // Heat shimmer dust devils in the distance.
    for (let i = 0; i < 3; i++) {
      const a = time * 0.05 + i * 2.2;
      const dx = Math.sin(a) * 175, dz = Math.cos(a) * 175;
      for (let seg = 0; seg < 5; seg++) {
        const sway = Math.sin(time * 2.4 + seg * 1.2 + i) * seg * 0.55;
        cone(out, dx + sway, seg * 4.4 - 0.3, dz, 2.6 - seg * 0.34, 4.6,
          shade(rgb(0xe8c898), 0.94 + seg * 0.03), 8);
      }
    }
  } else {
    // Waterfall shimmer: bright streaks racing down the infield island fall.
    for (let i = 0; i < 9; i++) {
      const drop = (time * 9 + i * 1.83) % 15;
      const sway = Math.sin(i * 2.7) * 0.85;
      box(out, 11.5 + sway, 8 - drop, 6 + sway * 0.4, 0.34, 2.6, 0.42,
        rgb(i % 2 ? 0xeaf7ff : 0xa8d8ff), 0.5);
    }
    ellipsoid(out, 11.5, -7.4 + Math.sin(time * 3.2) * 0.25, 6,
      3.3, 1.15, 3.3, rgb(0xffffff), 0, 5, 9);
    // Sakura petals swirling around the garden trees.
    for (let i = 0; i < 22; i++) {
      const pa = time * (0.5 + (i % 3) * 0.14) + i * 2.83;
      const pr = 6 + (i % 5) * 3.4;
      box(out, -4 + Math.sin(pa) * pr, 10.5 + Math.sin(time * 1.7 + i * 1.9) * 2.6,
        2 + Math.cos(pa) * pr, 0.5, 0.09, 0.36, rgb(0xffb7d9),
        pa * 2, Math.sin(time * 4 + i));
    }
    // Hot-air balloons drifting over the garden.
    const balloonCols = [[0xff5d5d, 0xffd23e], [0x3e9bff, 0xffffff],
      [0x9b7bff, 0xff9ecb], [0x4ecb71, 0xffd23e], [0xff8c1a, 0xe23b30]];
    for (let i = 0; i < 5; i++) {
      const a = time * 0.021 * (1 + i * 0.14) + i * 1.75;
      const r = 118 + i * 27;
      const bx = Math.sin(a) * r, bz = Math.cos(a) * r;
      const by = 46 + i * 7 + Math.sin(time * 0.5 + i * 2.2) * 3.2;
      const [c1, c2] = balloonCols[i];
      ellipsoid(out, bx, by, bz, 6.4, 7.6, 6.4, rgb(c1), a, 8, 12);
      ellipsoid(out, bx, by + 0.4, bz, 6.55, 3.4, 6.55, rgb(c2), a + 0.4, 5, 12);
      cone(out, bx, by - 10.6, bz, 2.5, 3.6, rgb(c2), 9);
      box(out, bx, by - 11.9, bz, 2.7, 2.1, 2.7, rgb(0x8a5a33), a);
      for (const [ox, oz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) {
        tube(out, [bx + ox * 1.9, by - 5.6, bz + oz * 1.9],
          [bx + ox, by - 10.9, bz + oz], 0.07, rgb(0x5a4232), 4);
      }
    }
  }
}

// ------------------------------------------------------------- rendering
