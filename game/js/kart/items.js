// items.js — item boxes, seven usable items (turbo, shield, missile, oil,
// star power, lightning, coin magnet) and collectible coin lines. Pickup
// odds are weighted by race position so trailing karts get comeback tools.
import { clamp } from "../engine/math.js";
import { box, coin, disc, ellipsoid, ring, star, tube, rgb, shade } from "../engine/mesh.js";
import { applyImpact } from "./collision.js";

export const ITEMS = {
  boost:     { name: "Turbo",     icon: "»",  color: 0xff8c1a },
  shield:    { name: "Shield",    icon: "◎",  color: 0x54c8ff },
  missile:   { name: "Missile",   icon: "▲",  color: 0xff7a6b },
  oil:       { name: "Oil",       icon: "●",  color: 0xa9c2d8 },
  star:      { name: "Star",      icon: "★",  color: 0xffd23e },
  lightning: { name: "Lightning", icon: "⚡", color: 0xffe93e },
  magnet:    { name: "Magnet",    icon: "◉",  color: 0xff5d8f },
};

/** Weighted roll: leaders get defence, trailers get the big comeback tools. */
export function rollItem(position, fieldSize, rng) {
  const back = fieldSize > 1 ? (position - 1) / (fieldSize - 1) : 0; // 0 leader, 1 last
  const weights = [
    ["boost", 0.26 + back * 0.16],
    ["shield", 0.34 - back * 0.2],
    ["missile", 0.07 + back * 0.3],
    ["oil", 0.17 - back * 0.06],
    ["magnet", 0.1 + back * 0.05],
    ["star", 0.02 + back * 0.17],
    ["lightning", back < 0.3 ? 0 : 0.03 + back * 0.11],
  ];
  const total = weights.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng() * total;
  for (const [id, w] of weights) {
    roll -= w;
    if (roll <= 0) return id;
  }
  return "boost";
}

export class ItemSystem {
  constructor(track, rng) {
    this.track = track;
    this.rng = rng;
    this.missiles = [];
    this.slicks = [];
    this.bolts = []; // lightning strike markers for rendering
  }

  reset() {
    this.missiles.length = 0;
    this.slicks.length = 0;
    this.bolts.length = 0;
    for (const b of this.track.itemBoxes) {
      b.active = true;
      b.respawn = 0;
    }
    for (const c of this.track.coins) {
      c.active = true;
      c.respawn = 0;
      c.x = c.homeX; c.z = c.homeZ; c.y = c.homeY;
      c.vx = 0; c.vz = 0;
    }
  }

  /** Fire the kart's held item. Returns true when something was used. */
  useItem(kart, karts, events) {
    const item = kart.heldItem;
    if (!item || kart.stunned) return false;
    kart.heldItem = null;
    if (item === "boost") {
      kart.applyBoost(1.7, 17);
      events.push({ type: "boostUsed", kart });
    } else if (item === "shield") {
      kart.shieldTimer = 9;
      events.push({ type: "shieldUp", kart });
    } else if (item === "star") {
      kart.starTimer = 8;
      kart.invulnTimer = Math.max(kart.invulnTimer, 8);
      kart.applyBoost(1.2, 10);
      events.push({ type: "starUsed", kart });
    } else if (item === "magnet") {
      kart.magnetTimer = 10;
      events.push({ type: "magnetUsed", kart });
    } else if (item === "lightning") {
      // Every rival shrinks and slows; a shield absorbs the strike instead,
      // star power ignores it completely.
      let struck = 0;
      for (const rival of karts) {
        if (rival === kart || rival.finished) continue;
        this.bolts.push({ x: rival.x, y: rival.y, z: rival.z, life: 0.55 });
        if (rival.starTimer > 0) continue;
        if (rival.shieldTimer > 0) {
          rival.shieldTimer = 0;
          events.push({ type: "shieldBreak", kart: rival, tier: "medium", source: kart });
          continue;
        }
        rival.shrinkTimer = 6;
        rival.vx *= 0.55;
        rival.vz *= 0.55;
        rival.wobble = 1;
        struck++;
        events.push({ type: "shrunk", kart: rival, owner: kart });
      }
      events.push({ type: "lightningUsed", kart, struck });
    } else if (item === "oil") {
      const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
      this.slicks.push({
        x: kart.x - fx * 3.2, z: kart.z - fz * 3.2, y: kart.groundY,
        life: 20, owner: kart, armTime: 0.8,
      });
      events.push({ type: "oilDropped", kart });
    } else if (item === "missile") {
      // Lock the kart directly ahead in the standings, else the nearest ahead.
      let target = karts.find((k) => k.position === kart.position - 1) || null;
      if (!target) {
        let best = 90;
        for (const k of karts) {
          if (k === kart) continue;
          const d = Math.hypot(k.x - kart.x, k.z - kart.z);
          if (d < best) { best = d; target = k; }
        }
      }
      const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
      this.missiles.push({
        x: kart.x + fx * 2.6, z: kart.z + fz * 2.6, y: kart.y + 1.1,
        vx: kart.vx + fx * 30, vz: kart.vz + fz * 30,
        heading: kart.heading, target, owner: kart, life: 7, age: 0,
      });
      events.push({ type: "missileFired", kart, target });
    }
    return true;
  }

  update(dt, karts, events) {
    // Item boxes: pickup + respawn.
    for (const b of this.track.itemBoxes) {
      if (!b.active) {
        b.respawn -= dt;
        if (b.respawn <= 0) b.active = true;
        continue;
      }
      b.spin += dt * 2.4;
      for (const kart of karts) {
        if (kart.heldItem || kart.finished) continue;
        if (Math.hypot(kart.x - b.x, kart.z - b.z) < 2.5 && Math.abs(kart.y - b.y) < 3) {
          kart.heldItem = rollItem(kart.position, karts.length, this.rng);
          kart.itemDelay = 0.9 + this.rng() * 1.6;
          b.active = false;
          b.respawn = 6;
          events.push({ type: "pickup", kart, item: kart.heldItem, x: b.x, y: b.y + 1.4, z: b.z });
          break;
        }
      }
    }
    // Coins: magnet pull, pickup (+1 coin, small speed kick), respawn.
    for (const c of this.track.coins) {
      if (!c.active) {
        c.respawn -= dt;
        if (c.respawn <= 0) {
          c.active = true;
          c.x = c.homeX; c.z = c.homeZ; c.y = c.homeY;
          c.vx = 0; c.vz = 0;
        }
        continue;
      }
      c.spin += dt * 3.4;
      for (const kart of karts) {
        if (kart.finished) continue;
        const dx = kart.x - c.x, dz = kart.z - c.z;
        const d = Math.hypot(dx, dz);
        if (kart.magnetTimer > 0 && d < 16 && d > 0.01) {
          const pull = 90 * dt;
          c.vx += (dx / d) * pull;
          c.vz += (dz / d) * pull;
        }
        if (d < 2.3 && Math.abs(kart.y - c.y) < 3) {
          kart.coins++;
          kart.applyBoost(0.4, 6);
          c.active = false;
          c.respawn = 12;
          events.push({ type: "coin", kart, x: c.x, y: c.y + 1.2, z: c.z });
          break;
        }
      }
      if (c.active && (c.vx || c.vz)) {
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.vx *= Math.exp(-2.2 * dt);
        c.vz *= Math.exp(-2.2 * dt);
        if (Math.hypot(c.x - c.homeX, c.z - c.homeZ) > 22) {
          c.x = c.homeX; c.z = c.homeZ; c.vx = 0; c.vz = 0;
        }
      }
    }
    // Lightning bolt markers fade.
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life -= dt;
      if (this.bolts[i].life <= 0) this.bolts.splice(i, 1);
    }
    // Boost pads.
    for (const pad of this.track.boostPads) {
      for (const kart of karts) {
        if (Math.hypot(kart.x - pad.x, kart.z - pad.z) < 3.6 && !kart.airborne
            && kart.padCooldown <= 0) {
          kart.padCooldown = 1.2; // one boost per pass, not per frame on the pad
          events.push({ type: "padBoost", kart });
          kart.applyBoost(1.25, 18);
        }
      }
    }
    // Missiles home, then explode as a heavy impact.
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
      m.age = (m.age || 0) + dt;
      const t = m.target;
      if (t && !t.finished) {
        const want = Math.atan2(t.x - m.x, t.z - m.z);
        let diff = want - m.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        m.heading += clamp(diff, -2.6 * dt, 2.6 * dt);
      }
      const speed = 58;
      m.vx = Math.sin(m.heading) * speed;
      m.vz = Math.cos(m.heading) * speed;
      m.x += m.vx * dt;
      m.z += m.vz * dt;
      m.y += (((t ? t.y : m.y) + 1.1) - m.y) * Math.min(1, 5 * dt);
      let boom = m.life <= 0;
      for (const kart of karts) {
        if (kart.finished) continue;
        if (kart === m.owner && m.age < 0.6) continue;
        if (Math.hypot(kart.x - m.x, kart.z - m.z) < 2.3 && Math.abs(kart.y + 1 - m.y) < 3) {
          const result = applyImpact(kart, "heavy", events, m.owner);
          if (result !== "shielded" && result !== "pushOnly" && result !== "starred") {
            kart.battlePoints = Math.max(0, kart.battlePoints - 1);
          }
          events.push({ type: "missileHit", kart, owner: m.owner, x: m.x, y: m.y, z: m.z });
          boom = true;
          break;
        }
      }
      if (boom) this.missiles.splice(i, 1);
    }
    // Oil slicks spin whoever crosses them (medium tier + spin-out).
    for (let i = this.slicks.length - 1; i >= 0; i--) {
      const s = this.slicks[i];
      s.life -= dt;
      s.armTime = Math.max(0, s.armTime - dt);
      if (s.life <= 0) {
        this.slicks.splice(i, 1);
        continue;
      }
      if (s.armTime > 0) continue;
      for (const kart of karts) {
        if (kart.finished) continue;
        if (Math.hypot(kart.x - s.x, kart.z - s.z) < 2.0 && !kart.airborne) {
          const result = applyImpact(kart, "medium", events, s.owner);
          if (result !== "shielded" && result !== "pushOnly" && result !== "starred") {
            kart.spinTimer = Math.max(kart.spinTimer, 0.9);
            kart.battlePoints = Math.max(0, kart.battlePoints - 1);
          }
          events.push({ type: "oilHit", kart, owner: s.owner, x: s.x, y: s.y + 0.6, z: s.z });
          this.slicks.splice(i, 1);
          break;
        }
      }
    }
  }

  /** Draw boost chevrons, item boxes, coins, missiles, slicks and bolts. */
  draw(out, time) {
    // Animated boost pads: pulsing chevrons streaming along the road.
    for (const pad of this.track.boostPads) {
      const fx = Math.sin(pad.heading), fz = Math.cos(pad.heading);
      for (let i = 0; i < 3; i++) {
        const phase = (time * 1.6 + i / 3) % 1;
        const d = -2.4 + phase * 4.8;
        const glow = 0.55 + phase * 0.7;
        const cx = pad.x + fx * d, cz = pad.z + fz * d;
        for (const side of [-1, 1]) {
          box(out, cx + fz * side * 1.05, pad.y + 0.32, cz - fx * side * 1.05,
            2.3, 0.14, 0.85, shade(rgb(0x18c8e8), glow),
            pad.heading + side * 0.62);
        }
      }
    }
    // Item boxes: cyan shell, gold core, white star cap, glow ring below.
    for (const b of this.track.itemBoxes) {
      if (!b.active) continue;
      const bob = Math.sin(time * 3 + b.spin) * 0.35;
      ring(out, b.x, b.y + 0.22, b.z, 1.15, 1.5, rgb(0x18c8e8), 18);
      box(out, b.x, b.y + 1.45 + bob, b.z, 1.5, 1.5, 1.5, rgb(0x18c8e8), b.spin, 0.4);
      box(out, b.x, b.y + 1.45 + bob, b.z, 1.02, 1.02, 1.02, rgb(0xffd23e), -b.spin, -0.3);
      star(out, b.x, b.y + 2.6 + bob, b.z, 0.54, 0.2, rgb(0xffffff), b.spin * 1.4);
    }
    // Coins: kart-scale gold discs hovering just above the tarmac, so a
    // close one reads as a pickup rather than a wall.
    for (const c of this.track.coins) {
      if (!c.active) continue;
      const bob = Math.sin(time * 2.6 + c.spin) * 0.18;
      coin(out, c.x, c.y + 0.72 + bob, c.z, 0.34, c.spin + time * 1.2,
        rgb(0xffd23e), rgb(0xd9940d));
    }
    for (const m of this.missiles) {
      // Horizontal rocket along its heading: long white body, red stepped
      // nose, big red cross fins, two-stage flame,
      // sized to read clearly at thumbnail size without dwarfing karts.
      const yaw = m.heading;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const at = (d) => [m.x + fx * d, m.z + fz * d];
      // Fat, long body first: seen from behind (the chase camera) the
      // body must dominate the fins, not the other way round.
      let [px, pz] = at(0.3);
      ellipsoid(out, px, m.y, pz, 0.52, 0.52, 2.45, rgb(0xf2f2f2), yaw, 5, 9);
      // Painted bands around the body.
      for (const [d, col] of [[1.9, 0xe23b30], [0.2, 0x22364f], [-1.5, 0xe23b30]]) {
        const [bx, bz] = at(d);
        ellipsoid(out, bx, m.y, bz, 0.54, 0.54, 0.14, rgb(col), yaw, 5, 9);
      }
      // Pointed red nose cone in two steps; no canopy and no mid
      // wings anywhere — nothing on the body may read as an aeroplane.
      [px, pz] = at(2.95);
      ellipsoid(out, px, m.y, pz, 0.3, 0.3, 0.8, rgb(0xe23b30), yaw, 5, 9);
      [px, pz] = at(3.85);
      ellipsoid(out, px, m.y, pz, 0.1, 0.1, 0.45, rgb(0xffd23e), yaw, 5, 8);
      // Small swept fins at the very tail only, barely wider than the
      // body, so the silhouette is unambiguously a kart missile.
      [px, pz] = at(-2.05);
      box(out, px, m.y, pz, 0.14, 1.0, 0.7, rgb(0x22364f), yaw, 0.38);
      box(out, px, m.y, pz, 1.05, 0.14, 0.7, rgb(0x22364f), yaw, 0, 0.38);
      // Smoke trail: one continuous, expanding vapour ribbon rather
      // than separated balls. A tapered core joins densely overlapping
      // elongated puffs; colour walks from bright exhaust vapour toward
      // sky blue, which fades it against the sky in the opaque pass.
      const trailPoint = (i) => {
        const d = -3.4 - i * 0.22;
        const [tx, tz] = at(d);
        return [tx, m.y + i * 0.035 + Math.sin(time * 7 + i * 0.85) * 0.045, tz];
      };
      for (let i = 0; i < 17; i++) {
        const t = i / 16;
        const fade = [
          1.72 - t * 0.72,
          1.82 - t * 0.58,
          1.98 - t * 0.34,
        ];
        tube(out, trailPoint(i), trailPoint(i + 1),
          0.11 + Math.sin(t * Math.PI) * 0.13, fade, 6);
        const [tx, ty, tz] = trailPoint(i);
        const puff = 0.13 + Math.sin(t * Math.PI) * 0.15;
        ellipsoid(out, tx, ty, tz, puff, puff * 0.68, puff * 1.35,
          fade, yaw, 5, 8);
      }
      // Compact two-stage flame, narrower than the body so the white
      // cylinder and red nose stay the read, not a gold balloon.
      const flick = 0.9 + Math.sin(time * 43) * 0.22;
      [px, pz] = at(-2.45);
      ellipsoid(out, px, m.y, pz, 0.3, 0.3, 0.55 * flick, rgb(0xffa53e), yaw, 5, 8);
      [px, pz] = at(-3.05);
      ellipsoid(out, px, m.y, pz, 0.18, 0.18, 0.4 * flick, rgb(0xffd23e), yaw, 5, 8);
      [px, pz] = at(-3.45);
      ellipsoid(out, px, m.y, pz, 0.09, 0.09, 0.25 * flick, rgb(0x54c8ff), yaw, 5, 8);
    }
    for (const s of this.slicks) {
      disc(out, s.x, s.y + 0.17, s.z, 1.9, rgb(0x14181f), 16);
      disc(out, s.x + 0.5, s.y + 0.19, s.z - 0.3, 0.8, rgb(0x3d4b63), 12);
      ring(out, s.x, s.y + 0.2, s.z, 1.55, 1.85, rgb(0x54c8ff), 16);
    }
    // Lightning bolts: jagged yellow zigzag columns over struck rivals.
    for (const bolt of this.bolts) {
      const fade = clamp(bolt.life / 0.55, 0, 1);
      for (let i = 0; i < 6; i++) {
        const y = bolt.y + 2.2 + i * 1.7;
        const jitter = Math.sin(i * 12.9 + bolt.x) * 0.85;
        box(out, bolt.x + jitter, y, bolt.z + jitter * 0.6, 0.55, 1.9, 0.55,
          shade(rgb(0xffe93e), 0.6 + fade * 0.7), jitter);
      }
      ring(out, bolt.x, bolt.y + 0.3, bolt.z, 1.6, 2.3,
        shade(rgb(0xffe93e), fade), 18);
    }
  }
}
