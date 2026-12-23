// particles.js — capped particle pool: streak sparks, soft dust/smoke puffs,
// shockwave rings, boost flames, confetti. Oldest particles are recycled
// first; the pool never grows past MAX so effects stay cheap and never
// bury the HUD.
import { box, ellipsoid, ring, rgb, tube } from "./mesh.js";

const MAX = 420;

export class Particles {
  constructor(rng) {
    this.rng = rng;
    this.list = [];
  }

  spawn(p) {
    if (this.list.length >= MAX) this.list.shift();
    this.list.push(p);
  }

  /** Burst of small cubes with gravity. kind: 'spark' | 'dust' | 'smoke' | 'flame' | 'confetti' */
  burst(x, y, z, count, colorHex, speed, life, kind = "spark", size = 0.16) {
    const color = rgb(colorHex);
    for (let i = 0; i < count; i++) {
      const a = this.rng() * Math.PI * 2;
      const up = kind === "dust" || kind === "smoke" ? this.rng() * 0.5 : this.rng() * 1.1;
      const sp = speed * (0.35 + this.rng() * 0.85);
      this.spawn({
        kind, x, y, z,
        vx: Math.sin(a) * sp, vy: up * speed * 0.55, vz: Math.cos(a) * sp,
        life: life * (0.6 + this.rng() * 0.7), age: 0,
        size: size * (0.7 + this.rng() * 0.8), color,
        spin: this.rng() * 6, floorY: y - 1.7,
      });
    }
  }

  /** Expanding ring hovering just over the ground so karts never bury it. */
  shockwave(x, y, z, colorHex, maxRadius = 6, life = 0.45) {
    this.spawn({
      kind: "ring", x, y: y + 0.55, z, vx: 0, vy: 0, vz: 0,
      life, age: 0, size: maxRadius, color: rgb(colorHex), spin: 0,
    });
  }

  update(dt) {
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.age += dt;
      if (p.age >= p.life) {
        list.splice(i, 1);
        continue;
      }
      if (p.kind === "ring") continue;
      const grav = p.kind === "spark" ? -26 : p.kind === "confetti" ? -7 : -2.5;
      p.vy += grav * dt;
      if (p.kind === "dust" || p.kind === "smoke") {
        p.vx *= 1 - 2.2 * dt; p.vz *= 1 - 2.2 * dt; p.vy *= 1 - 1.6 * dt;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.floorY && p.kind === "spark") { p.y = p.floorY; p.vy *= -0.45; }
    }
  }

  /** Append this frame's particle geometry to a vertex array. */
  draw(out) {
    for (const p of this.list) {
      const t = p.age / p.life;
      if (p.kind === "ring") {
        // Thick double ring rising as it expands, clear of kart bodywork.
        const r = 0.6 + (p.size - 0.6) * t;
        const y = p.y + t * 0.35;
        ring(out, p.x, y, p.z, r * 0.84, r, p.color, 30);
      } else if (p.kind === "spark" || p.kind === "flame") {
        // Streak along the velocity vector: a bright head with a tapered
        // tail, so impacts read as flying sparks, not floating cubes.
        const v = Math.hypot(p.vx, p.vy, p.vz) || 1;
        // Short bright streak with a fat glowing head: long thin tubes
        // read as wooden sticks at screenshot distance, not sparks.
        const len = Math.min(0.34, 0.08 + v * 0.02) * (1 - t * 0.45);
        const tail = [p.x - (p.vx / v) * len, p.y - (p.vy / v) * len,
          p.z - (p.vz / v) * len];
        tube(out, tail, [p.x, p.y, p.z], Math.max(0.025, p.size * 0.3 * (1 - t * 0.5)),
          p.color, 5);
        // Fat glowing head dominates the short tail, so the burst reads
        // as bright impact sparks at thumbnail size, not debris sticks.
        ellipsoid(out, p.x, p.y, p.z, p.size * 0.78, p.size * 0.78, p.size * 0.78,
          p.color, p.spin, 4, 6);
      } else if (p.kind === "dust" || p.kind === "smoke") {
        // Soft flattened puff that grows and settles, never a hard cube.
        const s = p.size * (1.05 + t * 1.05);
        ellipsoid(out, p.x, p.y, p.z, s, s * 0.58, s, p.color,
          p.spin + p.age * 1.6, 5, 8);
      } else {
        const s = p.size * (1 - t * 0.4);
        box(out, p.x, p.y, p.z, s, s * 0.45, s, p.color, p.spin + p.age * 7, p.age * 5);
      }
    }
  }

  clear() {
    this.list.length = 0;
  }
}
