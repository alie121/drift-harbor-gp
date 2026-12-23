// camera.js — chase / close / cockpit cameras with spring smoothing and trauma shake.
// Shake follows the game-feel skill: trauma decays in real time, offset scales with
// trauma^2, summed sines instead of per-frame random buzz.
import { clamp, lerp, wrapAngle } from "./math.js";

export const CAMERA_MODES = ["chase", "close", "cockpit"];

export class ChaseCamera {
  constructor() {
    this.mode = "chase";
    this.eye = [0, 8, -14];
    this.target = [0, 2, 0];
    this.yaw = 0;
    this.trauma = 0;
    this.shakeEnabled = true;
    this.time = 0;
    this.fovBoost = 0;
  }

  cycleMode() {
    const i = CAMERA_MODES.indexOf(this.mode);
    this.mode = CAMERA_MODES[(i + 1) % CAMERA_MODES.length];
    return this.mode;
  }

  /** Add impact trauma (0..1); hits add, they do not reset. */
  addTrauma(amount) {
    if (this.shakeEnabled) this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  snapTo(kart) {
    this.yaw = kart.heading;
    this.update(kart, 1, true);
  }

  update(kart, dt, snap = false, track = null) {
    this.time += dt;
    // Trauma decays in real time so shake always settles back to centre.
    this.trauma = Math.max(0, this.trauma - 1.7 * dt);
    const shake = this.trauma * this.trauma;
    const sx = shake * 0.55 * Math.sin(this.time * 47);
    const sy = shake * 0.42 * Math.sin(this.time * 59 + 1.3);

    const speedT = clamp(Math.abs(kart.speed) / 46, 0, 1);
    this.fovBoost = lerp(this.fovBoost, kart.boostTimer > 0 ? 0.16 : speedT * 0.05, 1 - Math.exp(-4 * dt));

    if (this.mode === "cockpit") {
      const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
      this.eye = [kart.x - fx * 0.4 + sx * 0.4, kart.y + 1.85 + sy * 0.4, kart.z - fz * 0.4];
      this.target = [kart.x + fx * 24, kart.y + 1.4, kart.z + fz * 24];
      this.yaw = kart.heading;
      return;
    }
    const dist = this.mode === "close" ? 8.8 : 11.6 + speedT * 2.2;
    const height = this.mode === "close" ? 3.4 : 5.0;
    // Spring the camera yaw toward the kart heading, slower while drifting so the
    // slide reads against the world.
    const turn = wrapAngle(kart.heading - this.yaw);
    const rate = snap ? 1 : 1 - Math.exp(-(kart.drifting ? 3.2 : 5.2) * dt);
    this.yaw += turn * rate;
    const bx = Math.sin(this.yaw), bz = Math.cos(this.yaw);
    const desiredEye = [
      kart.x - bx * dist + sx,
      Math.max(kart.y + height + sy, kart.groundY + 1.6),
      kart.z - bz * dist,
    ];
    const k = snap ? 1 : 1 - Math.exp(-7 * dt);
    this.eye = [
      lerp(this.eye[0], desiredEye[0], k),
      lerp(this.eye[1], desiredEye[1], k),
      lerp(this.eye[2], desiredEye[2], k),
    ];
    this.target = [kart.x + bx * 7, kart.y + 1.7, kart.z + bz * 7];
    // A gantry leg or barrier must never park itself between lens and
    // kart: when the sprung eye drifts past the apron edge (or the kart
    // is scraping the rail), pull the eye in close behind the kart.
    if (track) {
      const eyeGround = track.groundAt(this.eye[0], this.eye[2], kart.sampleIdx);
      const apronEdge = track.width / 2 + 3.4;
      if (Math.abs(eyeGround.lat) > apronEdge || kart.scraping) {
        const pullIn = kart.scraping ? 6.2 : 7.4;
        this.eye = [
          kart.x - bx * pullIn,
          Math.max(kart.y + 3.6, kart.groundY + 2.4),
          kart.z - bz * pullIn,
        ];
      }
    }
  }

  fov() {
    return 1.12 + this.fovBoost;
  }
}
