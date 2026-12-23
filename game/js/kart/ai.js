// ai.js — waypoint-following rival drivers: racing-line offsets, difficulty scaling,
// rubber-banding (never on easy), trap avoidance and timed item use.
import { clamp, wrapAngle } from "../engine/math.js";

export const DIFFICULTY = {
  easy:   { name: "Easy",   speedMul: 0.86, itemRate: 0.4, lineError: 3.4, rubber: 0 },
  normal: { name: "Normal", speedMul: 0.94, itemRate: 0.75, lineError: 2.0, rubber: 0.05 },
  hard:   { name: "Hard",   speedMul: 1.0,  itemRate: 1.0, lineError: 1.1, rubber: 0.08 },
};

/**
 * Produce driving input for an AI kart. ctx: {track, player, difficulty, rng,
 * items (ItemSystem for trap lookahead), raceTime}.
 */
export function aiInput(kart, ctx) {
  const diff = DIFFICULTY[ctx.difficulty] || DIFFICULTY.normal;
  const track = ctx.track;
  const lookahead = 16 + Math.abs(kart.speed) * 0.55;
  const aheadIdx = (kart.sampleIdx + Math.round(lookahead / track.length * 288)) % 288;
  const s = track.samples[aheadIdx];
  // Racing line: each rival holds a personal offset that wanders slowly.
  const wander = Math.sin(ctx.raceTime * 0.14 + kart.id * 2.7) * diff.lineError;
  const lat = clamp(kart.aiOffset + wander, -track.width * 0.36, track.width * 0.36);
  let tx = s.x + s.nx * lat;
  let tz = s.z + s.nz * lat;
  // Detour for a coin line just ahead when it is nearly on the racing line.
  if (ctx.items?.coins || ctx.items?.track?.coins) {
    let bestCoin = null, bestD = 17;
    for (const coin of ctx.items.track.coins) {
      if (!coin.active) continue;
      const d = Math.hypot(coin.x - kart.x, coin.z - kart.z);
      const ahead = (coin.x - kart.x) * Math.sin(kart.heading) +
        (coin.z - kart.z) * Math.cos(kart.heading);
      if (d < bestD && ahead > 4) { bestD = d; bestCoin = coin; }
    }
    if (bestCoin) { tx = bestCoin.x; tz = bestCoin.z; }
  }
  // Avoid visible oil slicks just ahead.
  for (const slick of ctx.items?.slicks || []) {
    const d = Math.hypot(slick.x - kart.x, slick.z - kart.z);
    if (d < 13) {
      tx += (kart.x - slick.x) * 0.8;
      tz += (kart.z - slick.z) * 0.8;
    }
  }
  const want = Math.atan2(tx - kart.x, tz - kart.z);
  const diffAngle = wrapAngle(want - kart.heading);
  const steer = clamp(diffAngle * 1.9, -1, 1);
  // Brake for sharp corners, flat out on straights.
  const corner = Math.abs(diffAngle);
  let throttle = corner > 0.85 ? 0.25 : corner > 0.5 ? 0.65 : 1;
  if (kart.speed < 4) throttle = 1; // never block the start line
  // Rubber-banding keeps the field honest without deciding the race.
  let speedMul = diff.speedMul * kart.aiSkill;
  if (diff.rubber > 0 && ctx.player) {
    const gap = ctx.player.progress - kart.progress;
    speedMul *= 1 + clamp(gap / 420, -1, 1) * diff.rubber;
  }
  const drift = corner > 0.42 && kart.speed > 24 && ctx.difficulty !== "easy";
  // Stuck recovery: a kart wedged on a wall or in a pile reverses out
  // with opposite lock instead of sitting at 0 speed for the whole race.
  kart.stuckTime = kart.stuckTime || 0;
  kart.recoverTimer = kart.recoverTimer || 0;
  if (kart.recoverTimer > 0) {
    kart.recoverTimer -= 1 / 60;
    return { throttle: -1, steer: steer >= 0 ? -1 : 1, drift: false, speedMul };
  }
  if (ctx.raceTime > 3 && Math.abs(kart.speed) < 2 && !kart.stunned && !kart.finished) {
    kart.stuckTime += 1 / 60;
    if (kart.stuckTime > 1.1) {
      kart.stuckTime = 0;
      kart.recoverTimer = 0.75;
    }
  } else {
    kart.stuckTime = Math.max(0, kart.stuckTime - 1 / 30);
  }
  return { throttle, steer, drift, speedMul };
}

/** Apply the AI speed multiplier as a soft cap inside physics via throttle shaping. */
export function shapeAiThrottle(kart, input) {
  const cap = kart.type.topSpeed * input.speedMul + (kart.boostTimer > 0 ? kart.boostPower : 0);
  if (kart.speed > cap && input.throttle > 0) {
    return { ...input, throttle: 0.12 };
  }
  return input;
}

/** Decide whether an AI kart fires its held item now. */
export function aiWantsItem(kart, ctx, dt) {
  if (!kart.heldItem) return false;
  kart.itemDelay -= dt;
  if (kart.itemDelay > 0) return false;
  const diff = DIFFICULTY[ctx.difficulty] || DIFFICULTY.normal;
  if (ctx.rng() > diff.itemRate) {
    kart.itemDelay = 0.7;
    return false;
  }
  // Missiles wait for a target in range; lightning is wasted near the front;
  // star and magnet fire as soon as the delay expires.
  if (kart.heldItem === "missile" && kart.position === 1) return false;
  if (kart.heldItem === "lightning" && kart.position < 4) return false;
  return true;
}
