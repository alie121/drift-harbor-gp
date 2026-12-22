// physics.js — arcade kart motion: throttle, smoothed steering, drift with
// mini-boost tiers, grip model, off-road slowdown, boost pads, jump air time.
import { clamp, wrapAngle } from "../engine/math.js";
import { box, ball, wheel, disc, rgb, shade } from "../engine/mesh.js";

export const KART_TYPES = {
  light:    { name: "Light",    weight: 0.8, accel: 34, topSpeed: 43, handling: 1.18, grip: 7.5 },
  balanced: { name: "Balanced", weight: 1.0, accel: 30, topSpeed: 46, handling: 1.0,  grip: 8.5 },
  heavy:    { name: "Heavy",    weight: 1.35, accel: 26, topSpeed: 49, handling: 0.86, grip: 9.5 },
};

export const RACERS = [
  { name: "You",     color: 0xffcf3f, suit: 0x1d6fb8 },
  { name: "Pippa",   color: 0xff5d5d, suit: 0x7a1f2b },
  { name: "Marlin",  color: 0x3e9bff, suit: 0x123a6b },
  { name: "Juno",    color: 0x4ecb71, suit: 0x14532d },
  { name: "Barnaby", color: 0xff8c1a, suit: 0x6b3410 },
  { name: "Sable",   color: 0x9b7bff, suit: 0x3b2566 },
  { name: "Tamsin",  color: 0xff5d8f, suit: 0x6e1e3f },
  { name: "Orin",    color: 0x2fd4c4, suit: 0x0d4f4a },
  { name: "Greta",   color: 0xf2f2f2, suit: 0x555f6e },
  { name: "Hob",     color: 0x8a5a33, suit: 0x3d2a16 },
];

let kartSeq = 0;

export class Kart {
  constructor(racer, type, isPlayer) {
    this.id = kartSeq++;
    this.name = racer.name;
    this.color = rgb(racer.color);
    this.suit = rgb(racer.suit);
    this.type = KART_TYPES[type] || KART_TYPES.balanced;
    this.typeId = type;
    this.isPlayer = isPlayer;
    this.reset(0, 0, 0, 0, 0);
  }

  reset(x, z, y, heading, sampleIdx) {
    this.x = x; this.z = z; this.y = y; this.groundY = y;
    this.heading = heading;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.speed = 0;
    this.steer = 0;
    this.drifting = false;
    this.driftTime = 0;
    this.driftDir = 0;
    this.boostTimer = 0;
    this.boostPower = 0;
    this.shieldTimer = 0;
    this.stunTimer = 0;
    this.spinTimer = 0;
    this.invulnTimer = 0;
    this.heldItem = null;
    this.itemDelay = 0;
    this.lap = 1;
    this.checkpoint = 0;
    this.sampleIdx = sampleIdx;
    this.progress = 0;      // total race progress in metres (lap * length + dist)
    this.position = 10;
    this.finished = false;
    this.finishTime = 0;
    this.lapStart = 0;
    this.lapTimes = [];
    this.bestLap = Infinity;
    this.collisions = 0;
    this.battlePoints = 10;
    this.wobble = 0;
    this.wheelSpin = 0;
    this.airborne = false;
    this.offroad = false;
    this.scraping = false;
    this.wrongWayTime = 0;
    this.aiOffset = 0;
    this.aiSkill = 1;
    this.ramCooldown = 0;
  }

  get stunned() { return this.stunTimer > 0 || this.spinTimer > 0; }

  /**
   * Step physics. input: {throttle -1..1, steer -1..1, drift bool}.
   * track provides ground queries; events collects {type, kart, ...} for fx/audio.
   */
  step(dt, input, track, events) {
    const type = this.type;
    this.boostTimer = Math.max(0, this.boostTimer - dt);
    this.shieldTimer = Math.max(0, this.shieldTimer - dt);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.ramCooldown = Math.max(0, this.ramCooldown - dt);
    this.wobble = Math.max(0, this.wobble - dt * 2.4);
    if (this.spinTimer > 0) {
      this.spinTimer = Math.max(0, this.spinTimer - dt);
      this.heading += dt * Math.PI * 2.4; // one full spin over the timer
    }

    const ground = track.groundAt(this.x, this.z, this.sampleIdx);
    this.sampleIdx = ground.idx;
    this.groundY = ground.y;
    this.offroad = !ground.onRoad;
    const rough = ground.rough && ground.onRoad;

    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let fSpeed = this.vx * fx + this.vz * fz;
    let lSpeed = this.vx * fz - this.vz * fx;

    // Steering: smoothed input, turn rate falls with speed.
    const steerTarget = this.stunned ? 0 : input.steer;
    this.steer += clamp(steerTarget - this.steer, -dt * 7, dt * 7);
    const speedRatio = clamp(Math.abs(fSpeed) / type.topSpeed, 0, 1);
    const wantDrift = input.drift && Math.abs(this.steer) > 0.25 && fSpeed > 17 && !this.stunned;
    if (wantDrift && !this.drifting) {
      this.drifting = true;
      this.driftTime = 0;
      this.driftDir = Math.sign(this.steer);
    }
    if (this.drifting) {
      if (!input.drift || fSpeed < 11 || this.stunned) {
        // Release: mini-boost by drift length (blue / orange / purple).
        if (this.driftTime > 0.55 && !this.stunned) {
          const tier = this.driftTime > 1.7 ? 3 : this.driftTime > 1.05 ? 2 : 1;
          this.applyBoost(0.55 + tier * 0.4, 13 + tier * 3.5);
          events.push({ type: "driftBoost", kart: this, tier });
        }
        this.drifting = false;
        this.driftTime = 0;
      } else {
        this.driftTime += dt;
      }
    }
    const turnBase = 1.85 * type.handling * (this.drifting ? 1.5 : 1);
    const turnRate = turnBase * clamp(Math.abs(fSpeed) / 14, 0, 1) * (1 - speedRatio * 0.34);
    if (!this.stunned && !this.airborne) {
      this.heading = wrapAngle(this.heading + this.steer * turnRate * dt * Math.sign(fSpeed || 1));
    }

    // Throttle / brake / reverse.
    const boosting = this.boostTimer > 0;
    let topSpeed = type.topSpeed + (boosting ? this.boostPower : 0);
    if (this.offroad) topSpeed = Math.min(topSpeed, 21);
    if (rough) topSpeed = Math.min(topSpeed, 27);
    if (this.stunned) {
      fSpeed -= fSpeed * Math.min(1, 2.6 * dt);
    } else if (input.throttle > 0) {
      const headroom = clamp(1 - fSpeed / (topSpeed * 1.12), 0, 1);
      fSpeed += type.accel * input.throttle * (0.35 + 0.65 * headroom) * dt;
      if (boosting) fSpeed += 26 * dt;
    } else if (input.throttle < 0) {
      if (fSpeed > 1.5) fSpeed -= 42 * dt;            // brake
      else fSpeed = Math.max(fSpeed - 16 * dt, -13);  // reverse
    }
    // Drag toward the surface top speed; grass and rough ground bite harder.
    const drag = this.offroad ? 0.85 : rough ? 0.55 : 0.16;
    if (fSpeed > topSpeed) fSpeed -= (fSpeed - topSpeed) * Math.min(1, (drag + 1.4) * dt);
    else if (input.throttle === 0) fSpeed -= fSpeed * Math.min(1, drag * 1.6 * dt);
    if (this.drifting) fSpeed -= fSpeed * 0.22 * dt;

    // Grip: lateral velocity decays; drifting and grass keep the slide alive.
    let grip = type.grip;
    if (this.drifting) grip = 2.1;
    else if (this.offroad) grip = 3.4;
    else if (rough) grip = 4.2;
    lSpeed *= Math.exp(-grip * dt);

    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    this.vx = nfx * fSpeed + nfz * lSpeed;
    this.vz = nfz * fSpeed - nfx * lSpeed;
    this.speed = fSpeed;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.wheelSpin += (fSpeed / 0.42) * dt;

    // Walls: beyond the apron the kart bounces back toward the road.
    const after = track.groundAt(this.x, this.z, this.sampleIdx);
    this.sampleIdx = after.idx;
    this.scraping = false;
    const wallLat = track.width / 2 + 6.0;
    if (Math.abs(after.lat) > wallLat && !track.shortcutNear?.(this.x, this.z)) {
      const s = after.sample;
      const sign = Math.sign(after.lat);
      const over = Math.abs(after.lat) - wallLat;
      this.x -= s.nx * sign * over;
      this.z -= s.nz * sign * over;
      const vn = this.vx * s.nx + this.vz * s.nz;
      if (vn * sign > 0) {
        // Reflect about 40% of the normal velocity.
        this.vx -= s.nx * vn * 1.4;
        this.vz -= s.nz * vn * 1.4;
        const impact = Math.abs(vn);
        if (impact > 6) events.push({ type: "wallHit", kart: this, impact });
      }
      this.scraping = Math.abs(fSpeed) > 12;
    }

    // Vertical: follow ground, jump ramps launch, gravity lands.
    if (track.ramp && !this.airborne && fSpeed > 20) {
      const r = track.ramp;
      if (Math.hypot(this.x - r.x, this.z - r.z) < 4.2) {
        this.vy = 8.5;
        this.airborne = true;
        events.push({ type: "jump", kart: this });
      }
    }
    if (this.airborne) {
      this.vy -= 30 * dt;
      this.y += this.vy * dt;
      if (this.y <= after.y) {
        this.y = after.y;
        this.vy = 0;
        this.airborne = false;
        events.push({ type: "land", kart: this });
      }
    } else {
      this.y += (after.y - this.y) * Math.min(1, 14 * dt);
    }
    this.groundY = after.y;
  }

  applyBoost(duration, power) {
    // Cap stacking: a fresh boost refreshes, never sums past the cap.
    this.boostTimer = Math.max(this.boostTimer, Math.min(duration, 2.6));
    this.boostPower = Math.max(this.boostPower, Math.min(power, 24));
  }

  /** Draw the kart and driver; pass alphaPass=true to draw only the shield bubble. */
  draw(out, time, alphaPass = false) {
    if (alphaPass) {
      if (this.shieldTimer > 0) {
        ball(out, this.x, this.y + 1.05, this.z, 2.05, rgb(0x54c8ff), 7, 12);
      }
      return;
    }
    const yaw = this.heading;
    const wob = Math.sin(time * 26) * 0.16 * this.wobble;
    const lean = -this.steer * 0.09 + wob;
    const y = this.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const at = (fwd, side, up) => [
      this.x + fx * fwd + fz * side, y + up, this.z + fz * fwd - fx * side,
    ];
    // Blob shadow.
    disc(out, this.x, this.groundY + 0.16, this.z, 1.75, rgb(0x0a1420), 14);
    // Chassis: nose, body, seat back, spoiler, side pods.
    let p = at(0.95, 0, 0.52);
    box(out, p[0], p[1], p[2], 1.35, 0.5, 1.5, this.color, yaw, 0, lean);
    p = at(-0.25, 0, 0.62);
    box(out, p[0], p[1], p[2], 1.7, 0.62, 1.9, this.color, yaw, 0, lean);
    p = at(0, 0, 0.34);
    box(out, p[0], p[1], p[2], 1.85, 0.3, 3.1, shade(this.color, 0.72), yaw, 0, lean);
    for (const side of [-1, 1]) {
      p = at(-0.1, side * 0.95, 0.55);
      box(out, p[0], p[1], p[2], 0.42, 0.5, 1.7, shade(this.color, 1.14), yaw, 0, lean);
    }
    p = at(-1.35, 0, 1.18);
    box(out, p[0], p[1], p[2], 1.9, 0.16, 0.62, shade(this.color, 0.85), yaw, -0.16, lean);
    for (const side of [-1, 1]) {
      p = at(-1.3, side * 0.7, 0.85);
      box(out, p[0], p[1], p[2], 0.16, 0.62, 0.3, rgb(0x22262e), yaw);
    }
    // Exhausts glow while boosting.
    for (const side of [-1, 1]) {
      p = at(-1.55, side * 0.42, 0.55);
      box(out, p[0], p[1], p[2], 0.3, 0.3, 0.5,
        this.boostTimer > 0 ? rgb(0xffa53e) : rgb(0x3a4048), yaw);
    }
    // Wheels: front pair steers.
    const wheelYaw = yaw + this.steer * 0.42;
    for (const [fwd, side, wy] of [[1.05, -0.98, wheelYaw], [1.05, 0.98, wheelYaw],
                                   [-1.05, -1.02, yaw], [-1.05, 1.02, yaw]]) {
      p = at(fwd, side, 0.44);
      wheel(out, p[0], p[1], p[2], 0.44, 0.38, rgb(0x1b1e24), rgb(0xd8dee8), wy, this.wheelSpin);
    }
    // Driver: suit torso, arms to the wheel, helmet with visor.
    p = at(-0.35, 0, 1.12);
    box(out, p[0], p[1], p[2], 0.78, 0.85, 0.55, this.suit, yaw, 0.1, lean);
    for (const side of [-1, 1]) {
      p = at(0.12, side * 0.42, 1.18);
      box(out, p[0], p[1], p[2], 0.24, 0.24, 0.85, this.suit, yaw + side * 0.22, 0.25);
    }
    p = at(0.42, 0, 1.16);
    box(out, p[0], p[1], p[2], 0.72, 0.1, 0.14, rgb(0x22262e), yaw + this.steer * 0.5, 0.5);
    p = at(-0.38, 0, 1.78);
    ball(out, p[0], p[1], p[2], 0.46, this.color, 6, 10);
    p = at(-0.05, 0, 1.8);
    box(out, p[0], p[1], p[2], 0.66, 0.3, 0.4, rgb(0x16222e), yaw, 0, lean);
    // Dizzy stars while spinning.
    if (this.spinTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = time * 7 + (i / 3) * Math.PI * 2;
        box(out, this.x + Math.sin(a) * 0.85, y + 2.55 + Math.sin(time * 9 + i) * 0.12,
          this.z + Math.cos(a) * 0.85, 0.3, 0.3, 0.3, rgb(0xffd23e), a, a);
      }
    }
  }
}
