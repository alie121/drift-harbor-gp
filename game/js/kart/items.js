// items.js — item boxes and four usable items: turbo boost, shield bubble,
// homing missile and oil slick. Pickup odds are weighted by race position so
// trailing karts get comeback tools.
import { clamp } from "../engine/math.js";
import { box, disc, rgb } from "../engine/mesh.js";
import { applyImpact } from "./collision.js";

export const ITEMS = {
  boost:   { name: "Turbo",   icon: "»", color: 0xff8c1a },
  shield:  { name: "Shield",  icon: "◎", color: 0x54c8ff },
  missile: { name: "Missile", icon: "▲", color: 0xe23b30 },
  oil:     { name: "Oil",     icon: "●", color: 0x2b2f36 },
};

/** Weighted roll: leaders mostly get defence, trailers get the missile. */
export function rollItem(position, fieldSize, rng) {
  const back = fieldSize > 1 ? (position - 1) / (fieldSize - 1) : 0; // 0 leader, 1 last
  const weights = [
    ["boost", 0.3 + back * 0.25],
    ["shield", 0.42 - back * 0.22],
    ["missile", 0.08 + back * 0.42],
    ["oil", 0.2 - back * 0.05],
  ];
  let roll = rng();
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
  }

  reset() {
    this.missiles.length = 0;
    this.slicks.length = 0;
    for (const b of this.track.itemBoxes) {
      b.active = true;
      b.respawn = 0;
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
        heading: kart.heading, target, owner: kart, life: 7,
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
    // Boost pads.
    for (const pad of this.track.boostPads) {
      for (const kart of karts) {
        if (Math.hypot(kart.x - pad.x, kart.z - pad.z) < 3.6 && !kart.airborne) {
          if (kart.boostTimer < 0.4) events.push({ type: "padBoost", kart });
          kart.applyBoost(1.25, 18);
        }
      }
    }
    // Missiles home, then explode as a heavy impact.
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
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
        if (kart === m.owner && m.life > 6.4) continue;
        if (Math.hypot(kart.x - m.x, kart.z - m.z) < 2.3 && Math.abs(kart.y + 1 - m.y) < 3) {
          const result = applyImpact(kart, "heavy", events, m.owner);
          if (result !== "shielded" && result !== "pushOnly") {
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
        if (Math.hypot(kart.x - s.x, kart.z - s.z) < 2.0 && !kart.airborne) {
          const result = applyImpact(kart, "medium", events, s.owner);
          if (result !== "shielded" && result !== "pushOnly") {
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

  /** Draw item boxes, missiles and slicks. */
  draw(out, time) {
    for (const b of this.track.itemBoxes) {
      if (!b.active) continue;
      const bob = Math.sin(time * 3 + b.spin) * 0.35;
      box(out, b.x, b.y + 1.35 + bob, b.z, 1.35, 1.35, 1.35, rgb(0x18c8e8), b.spin, 0.4);
      box(out, b.x, b.y + 1.35 + bob, b.z, 0.92, 0.92, 0.92, rgb(0xffd23e), -b.spin, -0.3);
      // Question-mark hint: a bright cap so the box reads at thumbnail size.
      box(out, b.x, b.y + 2.2 + bob, b.z, 0.45, 0.34, 0.45, rgb(0xffffff), b.spin);
    }
    for (const m of this.missiles) {
      // Horizontal rocket along its heading: white body, red stepped nose,
      // red cross fins and a two-stage flame, sized to read at thumbnail size.
      const yaw = m.heading;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const at = (d) => [m.x + fx * d, m.z + fz * d];
      let [px, pz] = at(0.3);
      box(out, px, m.y, pz, 1.12, 1.12, 3.6, rgb(0xf2f2f2), yaw);
      [px, pz] = at(2.35);
      box(out, px, m.y, pz, 0.74, 0.74, 1.0, rgb(0xe23b30), yaw);
      [px, pz] = at(3.15);
      box(out, px, m.y, pz, 0.34, 0.34, 0.75, rgb(0xe23b30), yaw);
      [px, pz] = at(-1.55);
      box(out, px, m.y, pz, 0.18, 2.5, 1.05, rgb(0xe23b30), yaw);
      box(out, px, m.y, pz, 2.6, 0.18, 1.05, rgb(0xe23b30), yaw);
      [px, pz] = at(-2.45);
      box(out, px, m.y, pz, 0.78, 0.78, 0.95, rgb(0xffa53e), yaw + time * 9);
      [px, pz] = at(-3.45);
      box(out, px, m.y, pz, 0.52, 0.52, 0.8, rgb(0xffd23e), yaw - time * 7);
    }
    for (const s of this.slicks) {
      disc(out, s.x, s.y + 0.17, s.z, 1.9, rgb(0x14181f), 16);
      disc(out, s.x + 0.5, s.y + 0.19, s.z - 0.3, 0.8, rgb(0x3d4b63), 12);
    }
  }
}
