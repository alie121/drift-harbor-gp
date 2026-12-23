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
  // Sun disc + halo far along the palette sun direction.
  const sunDir = pal.sun;
  const sunPos = [eye[0] + sunDir[0] * 620, 150 + sunDir[1] * 190, eye[2] + sunDir[2] * 620];
  ball(out, sunPos[0], sunPos[1], sunPos[2], 34, rgb(0xfff3b0), 7, 12);
  ball(out, sunPos[0], sunPos[1], sunPos[2], 47, rgb(0xffe98a), 6, 10);
  // Clouds drifting on a slow wind, layered heights.
  for (let i = 0; i < 14; i++) {
    const speed = 1.6 + (i % 4) * 0.5;
    const cx = ((i * 137.5 + time * speed) % 640) - 320;
    const cz = ((i * 211.3) % 560) - 280;
    const cy = 74 + (i % 5) * 13 + Math.sin(time * 0.24 + i * 2.1) * 1.6;
    const s = 1 + (i % 3) * 0.55;
    const tint = kind === "canyon" ? rgb(0xfff1dd) : rgb(0xffffff);
    ellipsoid(out, cx, cy, cz, 15 * s, 3.6 * s, 8.5 * s, tint, i * 0.7, 6, 10);
    ellipsoid(out, cx + 9 * s, cy - 1.2, cz + 2, 10 * s, 2.8 * s, 6.5 * s,
      shade(tint, 0.94), i, 5, 9);
    ellipsoid(out, cx - 9.5 * s, cy - 1.6, cz - 1.5, 8.5 * s, 2.4 * s, 5.8 * s,
      shade(tint, 0.9), i * 1.3, 5, 9);
  }
  // Birds: two flapping wings on wide lazy circles.
  for (let i = 0; i < 9; i++) {
    const a = time * (0.11 + (i % 3) * 0.02) + i * 2.4;
    const r = 88 + (i % 4) * 34;
    const bx = Math.sin(a) * r, bz = Math.cos(a) * r;
    const by = 42 + (i % 3) * 9 + Math.sin(time * 1.7 + i * 3) * 2.2;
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
  if (kind === "harbor") {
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
