// particles.js — capped particle pool: sparks, dust, smoke, shockwave rings, boost flames.
// Oldest particles are recycled first; the pool never grows past MAX so effects stay cheap
// and never bury the HUD.
import { box, ring, rgb } from "./mesh.js";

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
        spin: this.rng() * 6,
      });
    }
  }

  /** Expanding flat ring on the ground (heavy impacts, missile explosions). */
  shockwave(x, y, z, colorHex, maxRadius = 6, life = 0.45) {
    this.spawn({
      kind: "ring", x, y: y + 0.12, z, vx: 0, vy: 0, vz: 0,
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
      if (p.y < 0.08 && p.kind === "spark") { p.y = 0.08; p.vy *= -0.45; }
    }
  }

  /** Append this frame's particle geometry to a vertex array. */
  draw(out) {
    for (const p of this.list) {
      const t = p.age / p.life;
      if (p.kind === "ring") {
        const r = 0.6 + (p.size - 0.6) * t;
        ring(out, p.x, p.y, p.z, r * 0.86, r, p.color, 26);
      } else {
        const s = p.kind === "dust" || p.kind === "smoke"
          ? p.size * (1 + t * 0.55)
          : p.size * (1 - t * 0.55);
        box(out, p.x, p.y, p.z, s, s, s, p.color, p.spin + p.age * 7, p.age * 5);
      }
    }
  }

  clear() {
    this.list.length = 0;
  }
}
