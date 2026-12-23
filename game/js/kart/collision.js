// collision.js — kart-vs-kart impacts measured by relative speed into four tiers
// (light / medium / heavy / crash), shield absorption, invulnerability window,
// spin-outs and per-kart collision counts for the results screen.

export function tierOf(relativeSpeed) {
  if (relativeSpeed < 15) return "light";
  if (relativeSpeed < 30) return "medium";
  if (relativeSpeed <= 50) return "heavy";
  return "crash";
}

const TIER_EFFECT = {
  light:  { speedLoss: 0,    stun: 0,    spin: 0,   trauma: 0.08 },
  medium: { speedLoss: 0.15, stun: 0.3,  spin: 0,   trauma: 0.3 },
  heavy:  { speedLoss: 0.3,  stun: 0.6,  spin: 0.8, trauma: 0.62 },
  crash:  { speedLoss: 0.5,  stun: 0.4,  spin: 1.0, trauma: 1.0 },
};

/**
 * Apply one impact to a kart. Returns what happened: 'shielded' | 'pushOnly' | tier.
 * A shield absorbs medium and above; the invulnerability window turns repeat hits
 * into push-only contact so stuns never chain.
 */
export function applyImpact(kart, tier, events, source = "kart") {
  const fx = TIER_EFFECT[tier];
  if (kart.starTimer > 0) return "starred"; // star power shrugs off every hit
  if (kart.shieldTimer > 0 && tier !== "light") {
    kart.shieldTimer = 0;
    kart.invulnTimer = Math.max(kart.invulnTimer, 1.0);
    events.push({ type: "shieldBreak", kart, tier, source });
    return "shielded";
  }
  if (kart.invulnTimer > 0 && tier !== "light") {
    return "pushOnly";
  }
  kart.vx *= 1 - fx.speedLoss;
  kart.vz *= 1 - fx.speedLoss;
  if (fx.stun) kart.stunTimer = Math.max(kart.stunTimer, fx.stun);
  const spin = tier === "heavy" && kart.typeId === "heavy" ? 0 : fx.spin;
  if (spin) kart.spinTimer = Math.max(kart.spinTimer, spin);
  if (tier === "crash") kart.vy = Math.max(kart.vy, 3.2), kart.airborne = true;
  if (tier !== "light") {
    kart.invulnTimer = Math.max(kart.invulnTimer, 1.0);
    kart.wobble = 1;
    kart.drifting = false;
  }
  events.push({ type: "impact", kart, tier, source, trauma: fx.trauma });
  return tier;
}

/**
 * Resolve all kart pairs. Contact applies once per pair per 0.35 s (pair cooldown),
 * heavy karts push lighter ones further and lose less speed.
 */
export class CollisionSystem {
  constructor() {
    this.pairCooldown = new Map();
  }

  update(karts, dt, events) {
    for (const [key, t] of this.pairCooldown) {
      if (t - dt <= 0) this.pairCooldown.delete(key);
      else this.pairCooldown.set(key, t - dt);
    }
    for (let i = 0; i < karts.length; i++) {
      for (let j = i + 1; j < karts.length; j++) {
        const a = karts[i], b = karts[j];
        const dx = b.x - a.x, dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        const minDist = 2.35;
        if (dist >= minDist || dist === 0) continue;
        const nx = dx / dist, nz = dz / dist;
        const overlap = minDist - dist;
        const wa = a.type.weight, wb = b.type.weight;
        const total = wa + wb;
        a.x -= nx * overlap * (wb / total);
        a.z -= nz * overlap * (wb / total);
        b.x += nx * overlap * (wa / total);
        b.z += nz * overlap * (wa / total);
        const key = `${Math.min(a.id,b.id)}:${Math.max(a.id,b.id)}`;
        if (this.pairCooldown.has(key)) continue;
        this.pairCooldown.set(key, 0.35);
        const rvx = b.vx - a.vx, rvz = b.vz - a.vz;
        const relSpeed = Math.abs(rvx * nx + rvz * nz) + Math.hypot(rvx, rvz) * 0.35;
        const tier = tierOf(relSpeed);
        // Push apart along the normal; the heavier kart keeps more of its speed.
        const push = 2.2 + relSpeed * 0.16;
        a.vx -= nx * push * (wb / total) * 1.6;
        a.vz -= nz * push * (wb / total) * 1.6;
        b.vx += nx * push * (wa / total) * 1.6;
        b.vz += nz * push * (wa / total) * 1.6;
        a.collisions++;
        b.collisions++;
        const midX = (a.x + b.x) / 2, midZ = (a.z + b.z) / 2;
        // Star ram: a star-powered kart sends the rival spinning, untouched.
        const aStar = a.starTimer > 0, bStar = b.starTimer > 0;
        if (aStar !== bStar) {
          const starKart = aStar ? a : b;
          const victim = aStar ? b : a;
          events.push({ type: "contact", a, b, tier: "heavy", x: midX,
            y: Math.max(a.y, b.y) + 0.8, z: midZ, relSpeed });
          const result = applyImpact(victim, "heavy", events, starKart);
          if (result === "heavy") victim.battlePoints = Math.max(0, victim.battlePoints - 1);
          events.push({ type: "starHit", kart: victim, owner: starKart,
            x: midX, y: Math.max(a.y, b.y) + 1, z: midZ });
          continue;
        }
        events.push({ type: "contact", a, b, tier, x: midX, y: Math.max(a.y, b.y) + 0.8, z: midZ, relSpeed });
        const ra = applyImpact(a, tier, events, b);
        const rb = applyImpact(b, tier, events, a);
        // Battle points are lost only on a hit that actually lands:
        // shield, star and invulnerability protect the point too.
        if (ra === "heavy" || ra === "crash") a.battlePoints = Math.max(0, a.battlePoints - 1);
        if (rb === "heavy" || rb === "crash") b.battlePoints = Math.max(0, b.battlePoints - 1);
      }
    }
  }
}
