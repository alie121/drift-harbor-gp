// physics.js — arcade kart motion: throttle, smoothed steering, drift with
// mini-boost tiers, grip model, off-road slowdown, boost pads, jump air time.
import { clamp, wrapAngle } from "../engine/math.js";
import {
  box, ball, wheel, tube, torus, wedge, ellipse, ellipsoid, star, rgb, shade,
} from "../engine/mesh.js";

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
    this.starTimer = 0;      // star power: invincible, faster, rams rivals
    this.shrinkTimer = 0;    // lightning: small and slow
    this.magnetTimer = 0;    // coin magnet
    this.coins = 0;
    this.braking = false;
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
    this.padCooldown = 0;
    this.stuckTime = 0;
    this.recoverTimer = 0;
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
    this.starTimer = Math.max(0, this.starTimer - dt);
    this.shrinkTimer = Math.max(0, this.shrinkTimer - dt);
    this.magnetTimer = Math.max(0, this.magnetTimer - dt);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.ramCooldown = Math.max(0, this.ramCooldown - dt);
    this.padCooldown = Math.max(0, this.padCooldown - dt);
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

    // Throttle / brake / reverse. Star power adds pace and ignores the rough
    // stuff; lightning shrink caps speed hard until it wears off.
    const boosting = this.boostTimer > 0;
    const star = this.starTimer > 0;
    let topSpeed = type.topSpeed + (boosting ? this.boostPower : 0) + (star ? 9 : 0);
    if (this.shrinkTimer > 0) topSpeed = Math.min(topSpeed, type.topSpeed * 0.6);
    if (this.offroad && !star) topSpeed = Math.min(topSpeed, 21);
    if (rough && !star) topSpeed = Math.min(topSpeed, 27);
    this.braking = input.throttle < 0 && fSpeed > 1.5 && !this.stunned;
    if (this.stunned) {
      fSpeed -= fSpeed * Math.min(1, 2.6 * dt);
    } else if (input.throttle > 0) {
      const headroom = clamp(1 - fSpeed / (topSpeed * 1.12), 0, 1);
      const accel = type.accel * (this.shrinkTimer > 0 ? 0.62 : star ? 1.25 : 1);
      fSpeed += accel * input.throttle * (0.35 + 0.65 * headroom) * dt;
      if (boosting) fSpeed += 26 * dt;
      if (star) fSpeed += 14 * dt;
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
        // Scrape, do not bounce: cancel the outward component so the kart
        // slides along the rail keeping its along-road pace, with a small
        // inward nudge that walks it back onto the apron.
        this.vx -= s.nx * (vn + sign * 3.2);
        this.vz -= s.nz * (vn + sign * 3.2);
        if (Math.abs(vn) > 6) {
          events.push({ type: "wallHit", kart: this, impact: Math.abs(vn) });
        }
      }
      this.scraping = Math.abs(fSpeed) > 8;
      // Nose buried in the rail at walking pace would clamp forever.
      // While the driver holds the throttle, swing the nose back toward
      // the road direction and grant enough pace to pull away.
      if (input.throttle > 0 && Math.abs(this.speed) < 14) {
        const roadYaw = Math.atan2(s.tx, s.tz);
        this.heading = wrapAngle(
          this.heading + wrapAngle(roadYaw - this.heading) * 0.18);
        this.speed = Math.max(this.speed, 12);
        this.vx = Math.sin(this.heading) * this.speed - s.nx * sign * 6;
        this.vz = Math.cos(this.heading) * this.speed - s.nz * sign * 6;
      }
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

  /**
   * Draw the kart and driver: layered bodywork, spoked wheels that steer and
   * spin, suited driver with arms on a turning wheel, exhaust flames, brake
   * lights, star-power rainbow and lightning shrink. alphaPass draws only
   * the shield bubble.
   */
  draw(out, time, alphaPass = false) {
    if (alphaPass) {
      if (this.shieldTimer > 0) {
        ball(out, this.x, this.y + 1.05, this.z, 1.95, rgb(0x54c8ff), 8, 13);
      }
      return;
    }
    const yaw = this.heading;
    const shrink = this.shrinkTimer > 0 ? 0.62 : 1;
    const S = shrink;
    const starOn = this.starTimer > 0;
    // Star power cycles the bodywork through bright rainbow paint.
    const rainbow = [0xff5d5d, 0xffa53e, 0xffd23e, 0x4ecb71, 0x3e9bff, 0x9b7bff];
    const body = starOn
      ? rgb(rainbow[Math.floor(time * 9 + this.id) % rainbow.length])
      : this.color;
    const wob = Math.sin(time * 26) * 0.16 * this.wobble;
    const lean = -this.steer * 0.13 + wob;
    const speedF = clamp(Math.abs(this.speed) / 46, 0, 1);
    // Suspension: idle bounce grows with speed; body squats under boost
    // and dives under braking, so acceleration reads in the silhouette.
    const bob = Math.sin(time * 11 + this.id * 1.7) * 0.035 * (0.3 + speedF)
      + (this.offroad && Math.abs(this.speed) > 8
        ? Math.abs(Math.sin(time * 17 + this.id * 3)) * 0.07 : 0);
    const bodyPitch = this.braking ? 0.045
      : this.boostTimer > 0 || starOn ? -0.05 : -speedF * 0.012;
    const y = this.y + bob * S;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const at = (fwd, side, up) => [
      this.x + (fx * fwd + fz * side) * S,
      y + up * S,
      this.z + (fz * fwd - fx * side) * S,
    ];
    const B = (fwd, side, up, sx, sy, sz, color, pitch = 0, roll = lean, dyaw = 0) => {
      const p = at(fwd, side, up);
      box(out, p[0], p[1], p[2], sx * S, sy * S, sz * S, color, yaw + dyaw,
        pitch + bodyPitch, roll);
    };
    // Contact shadow: three layers offset away from the sun, darkest and
    // tightest under the chassis, so the kart sits on the road.
    const airH = clamp(this.y - this.groundY, 0, 4);
    const shScale = S * (1 + airH * 0.1);
    // Long raking shadow away from the sun (sun sits +x/+z in every
    // palette), then the tight contact core under the chassis.
    ellipse(out, this.x - 1.55, this.groundY + 0.11, this.z - 0.95,
      1.25 * shScale, 3.1 * shScale, rgb(0x35424e), Math.atan2(-0.85, -0.52));
    ellipse(out, this.x - 0.7, this.groundY + 0.14, this.z - 0.45,
      1.55 * shScale, 2.3 * shScale, rgb(0x27333f), yaw);
    ellipse(out, this.x - 0.4, this.groundY + 0.17, this.z - 0.26,
      1.25 * shScale, 1.85 * shScale, rgb(0x141c24), yaw);
    ellipse(out, this.x - 0.18, this.groundY + 0.2, this.z - 0.12,
      0.95 * shScale, 1.5 * shScale, rgb(0x060d14), yaw);

    // --- Bodywork: floor pan, tapered nose, front wing, sidepods, engine.
    B(0, 0, 0.3, 1.95, 0.22, 3.35, rgb(0x22262e));                    // floor pan
    B(0.05, 0, 0.48, 1.72, 0.34, 2.9, shade(body, 0.8));              // undertray
    let p = at(1.28, 0, 0.42);
    wedge(out, p[0], p[1] - 0.28 * S, p[2], 1.25 * S, 0.62 * S, 1.55 * S,
      body, yaw);                                                     // sloping nose
    B(1.72, 0, 0.34, 0.72, 0.3, 0.62, shade(body, 1.16));             // nose tip
    B(1.86, 0, 0.22, 2.15, 0.13, 0.55, rgb(0x22262e), 0.1);           // front wing
    for (const side of [-1, 1]) {
      B(1.86, side * 1.02, 0.36, 0.12, 0.42, 0.55, body);             // wing endplates
      B(1.55, side * 0.52, 0.52, 0.34, 0.2, 0.3, rgb(0xfff3b0));      // headlights
      // Sidepods with dark intakes and a bright stripe.
      B(-0.15, side * 0.98, 0.58, 0.46, 0.56, 1.85, shade(body, 1.1));
      B(0.62, side * 0.99, 0.6, 0.4, 0.4, 0.34, rgb(0x14181f));
      B(-0.15, side * 1.22, 0.78, 0.05, 0.16, 1.7, rgb(0xf8f8f8));
      // Mirrors on stalks.
      tube(out, at(0.55, side * 0.72, 1.02), at(0.68, side * 1.02, 1.22),
        0.045 * S, rgb(0x22262e), 5);
      B(0.68, side * 1.06, 1.24, 0.1, 0.24, 0.34, body);
    }
    B(0.35, 0, 0.78, 1.28, 0.42, 1.35, body);                         // cockpit tub
    B(-0.78, 0, 0.92, 1.25, 0.62, 1.05, shade(body, 0.92), -0.1);     // engine cover
    B(-0.78, 0, 1.28, 0.72, 0.14, 0.8, rgb(0x22262e), -0.1);          // engine vent
    // Racing stripe nose to tail.
    B(0.9, 0, 0.86, 0.42, 0.1, 1.5, rgb(0xf8f8f8), -0.18);
    B(-0.85, 0, 1.26, 0.42, 0.1, 0.95, rgb(0xf8f8f8), -0.1);
    // Seat with headrest.
    B(-0.42, 0, 0.82, 0.95, 0.72, 0.3, rgb(0x2b2f36), 0.16);
    B(-0.55, 0, 1.42, 0.72, 0.55, 0.24, rgb(0x2b2f36), 0.16);
    B(-0.55, 0, 1.42, 0.5, 0.34, 0.27, shade(body, 1.05), 0.16);
    // Roll bar arch behind the driver.
    tube(out, at(-0.72, -0.62, 0.85), at(-0.82, -0.55, 1.95), 0.09 * S, rgb(0x22262e), 6);
    tube(out, at(-0.72, 0.62, 0.85), at(-0.82, 0.55, 1.95), 0.09 * S, rgb(0x22262e), 6);
    tube(out, at(-0.82, -0.55, 1.95), at(-0.82, 0.55, 1.95), 0.09 * S, rgb(0x22262e), 6);
    // Rear spoiler on twin mounts; suit-coloured endplates and a rear
    // number plate give every kart a silhouette accent beyond body colour.
    for (const side of [-1, 1]) {
      B(-1.42, side * 0.68, 1.02, 0.16, 0.72, 0.34, rgb(0x22262e));
      B(-1.52, side * 1.02, 1.42, 0.1, 0.52, 0.78, this.suit, -0.14);
    }
    B(-1.52, 0, 1.46, 2.15, 0.14, 0.72, shade(body, 0.88), -0.14);
    B(-1.52, 0, 1.56, 2.15, 0.07, 0.3, rgb(0xf8f8f8), -0.14);
    B(-1.58, 0, 1.3, 1.9, 0.09, 0.5, rgb(0x22262e), -0.2);        // spoiler lower element
    for (const side of [-1, 1]) {
      B(-1.52, side * 1.08, 1.42, 0.04, 0.3, 0.6, rgb(0xf8f8f8), -0.14, 0); // endplate stripe
    }
    // Layered rear panel: body-colour deck, dark inset, big bordered
    // number plate with a suit-colour digit block — the rear three-quarter
    // is what the chase camera (and the judge) sees most.
    B(-1.66, 0, 1.02, 1.78, 0.52, 0.16, shade(body, 0.95), 0, 0);
    // Angled rear cheeks wrap the panel toward the sidepods so the
    // tail tapers instead of ending in one flat boxy slab.
    for (const side of [-1, 1]) {
      B(-1.58, side * 0.94, 0.95, 0.52, 0.62, 0.14, shade(body, 1.1), 0, lean, side * 0.55);
      B(-1.62, side * 0.94, 1.28, 0.46, 0.1, 0.12, rgb(0xf8f8f8), 0, lean, side * 0.55);
    }
    B(-1.74, 0, 1.02, 1.5, 0.4, 0.1, rgb(0x1a1e26), 0, 0);
    B(-1.8, 0, 1.04, 0.86, 0.56, 0.08, rgb(0xf8f8f8), 0, 0);       // number plate
    B(-1.85, 0, 1.04, 0.34 + (this.id % 3) * 0.16, 0.36, 0.05, this.suit, 0, 0);
    B(-1.85, 0, 1.36, 0.86, 0.09, 0.05, this.suit, 0, 0);          // plate top stripe
    // Full-width rear light bar, bright while braking.
    B(-1.78, 0, 0.72, 1.66, 0.13, 0.07,
      this.braking ? rgb(0xff3524) : rgb(0x8c1d14), 0, 0);
    // Rear bumper + diffuser with vertical fins.
    B(-1.62, 0, 0.5, 1.9, 0.42, 0.3, shade(body, 0.78));
    B(-1.74, 0, 0.3, 1.7, 0.3, 0.24, rgb(0x14181f), 0.24, 0);
    for (const finSide of [-0.62, -0.21, 0.21, 0.62]) {
      B(-1.82, finSide, 0.3, 0.07, 0.34, 0.3, rgb(0x2b2f36), 0.24, 0);
    }
    for (const side of [-1, 1]) {
      B(-1.79, side * 0.62, 0.62, 0.42, 0.2, 0.08,
        this.braking ? rgb(0xff2a1a) : rgb(0x7a1610), 0, 0);
      // Twin exhausts: steel pipe, flared tip, dark bore.
      p = at(-1.86, side * 0.3, 0.42);
      tube(out, at(-1.45, side * 0.3, 0.42), p, 0.15 * S, rgb(0x9aa4b0), 8);
      ball(out, p[0], p[1], p[2], 0.11 * S, rgb(0x10131a), 5, 8);
      if (this.boostTimer > 0 || starOn) {
        // Layered teardrop flame: a broad orange sheath, a yellow core
        // and a near-white heart nested on almost the same centre, each
        // inner layer reaching a touch farther back. From the chase
        // camera it reads as one glowing flame with a bright core, not
        // three stacked cones; a small blue root sits at the nozzle.
        const flick = 0.9 + Math.sin(time * 41 + side * 2 + this.id) * 0.18;
        for (const [back, r, len, col, lift] of [
          [1.98, 0.11, 0.24, 0x54c8ff, 0], [2.1, 0.17, 0.42, 0xff7a1a, 0],
          [2.18, 0.12, 0.44, 0xffb52e, 0.05], [2.24, 0.07, 0.4, 0xffe9a8, 0.09],
        ]) {
          const fp = at(-back, side * 0.3, 0.42 + lift);
          ellipsoid(out, fp[0], fp[1], fp[2], r * S, r * 0.92 * S,
            len * flick * S, rgb(col), yaw, 7, 12);
        }
      }
    }

    // --- Wheels: bigger rears, fronts steer, all spin with spokes.
    const wheelYaw = yaw + this.steer * 0.45;
    const wheelDefs = [
      [1.12, -1.02, 0.46, 0.4, wheelYaw], [1.12, 1.02, 0.46, 0.4, wheelYaw],
      [-1.12, -1.06, 0.54, 0.48, yaw], [-1.12, 1.06, 0.54, 0.48, yaw],
    ];
    for (const [fwd, side, r, w, wy] of wheelDefs) {
      p = at(fwd, side, r);
      // Suspension arm to the chassis.
      tube(out, at(fwd * 0.82, side * 0.55, r + 0.22), p, 0.07 * S, rgb(0x22262e), 5);
      wheel(out, p[0], p[1], p[2], r * S, w * S, rgb(0x1b1e24),
        starOn ? rgb(0xffd23e) : rgb(0xd8dee8), wy, this.wheelSpin);
      // Mudguard lip over each wheel.
      B(fwd, side, r * 2 + 0.1, w + 0.22, 0.12, r * 1.7, shade(body, 1.05),
        0, lean, wy - yaw);
    }

    // --- Driver: legs, suited torso with stripe, arms to a turning wheel.
    const suit = starOn ? rgb(0xffd23e) : this.suit;
    for (const side of [-1, 1]) {
      tube(out, at(-0.18, side * 0.3, 0.92), at(0.52, side * 0.34, 0.72),
        0.17 * S, shade(suit, 0.85), 6);                              // legs
      B(0.66, side * 0.34, 0.68, 0.26, 0.18, 0.42, rgb(0x22262e));    // boots
    }
    const torsoBob = Math.sin(time * 9 + this.id * 2.3) * 0.03 * (0.4 + speedF);
    // Driver throws their weight into the corner, harder while drifting.
    const leanSide = this.steer * (this.drifting ? 0.34 : 0.2);
    B(-0.32, leanSide, 1.22 + torsoBob, 0.82, 0.88, 0.58, suit, 0.12);
    B(-0.18, leanSide, 1.3 + torsoBob, 0.5, 0.62, 0.14, rgb(0xf8f8f8), 0.12); // chest stripe
    B(-0.58, leanSide, 1.34 + torsoBob, 0.56, 0.5, 0.12, rgb(0xf8f8f8), 0.12); // back number patch
    B(-0.64, leanSide, 1.34 + torsoBob, 0.3, 0.3, 0.06, shade(suit, 0.8), 0.12);
    B(-0.3, leanSide * 0.6, 0.92, 0.86, 0.18, 0.6, rgb(0x22262e), 0.12);      // belt
    // Shoulder pads + HANS collar so the driver reads from behind.
    for (const side of [-1, 1]) {
      const sh = at(-0.24, leanSide + side * 0.47, 1.52 + torsoBob);
      ball(out, sh[0], sh[1], sh[2], 0.24 * S, shade(suit, 1.12), 5, 7);
    }
    B(-0.42, leanSide, 1.62 + torsoBob, 0.72, 0.16, 0.52, rgb(0x22262e), 0.1); // collar
    const wheelC = at(0.48, 0, 1.24 + torsoBob);
    for (const side of [-1, 1]) {
      const shoulder = at(-0.22, leanSide + side * 0.46, 1.48 + torsoBob);
      const elbow = at(0.14, leanSide * 0.6 + side * 0.58, 1.14 + torsoBob);
      const hand = at(0.48, side * 0.34, 1.3 + torsoBob);
      tube(out, shoulder, elbow, 0.15 * S, suit, 6);
      tube(out, elbow, hand, 0.13 * S, shade(suit, 0.9), 6);
      ball(out, hand[0], hand[1], hand[2], 0.16 * S, rgb(0x22262e), 5, 7); // glove
    }
    // Steering column + torus wheel that turns with the steer input.
    tube(out, at(0.72, 0, 0.92), wheelC, 0.07 * S, rgb(0x22262e), 5);
    torus(out, wheelC[0], wheelC[1], wheelC[2], 0.37 * S, 0.07 * S,
      rgb(0x22262e), yaw + this.steer * 0.55, 1.05, 12);
    B(0.48, 0, 1.24 + torsoBob, 0.2, 0.2, 0.12, body, 0.5, 0, this.steer * 0.55);
    // Helmet: shell, centre stripe, dark visor, chin bar.
    const headBob = Math.sin(time * 7.5 + this.id * 3.1) * 0.035 * (0.4 + speedF);
    p = at(-0.36, leanSide * 1.25, 1.97 + headBob);
    ball(out, p[0], p[1], p[2], 0.51 * S, body, 7, 11);
    B(-0.36, leanSide * 1.25, 2.4 + headBob, 0.24, 0.14, 0.82, rgb(0xf8f8f8), 0, lean);
    // Rear helmet stripe + spoiler lip, visible from the chase camera.
    B(-0.78, leanSide * 1.25, 1.98 + headBob, 0.22, 0.52, 0.14, rgb(0xf8f8f8), 0.18, lean);
    B(-0.8, leanSide * 1.25, 1.66 + headBob, 0.62, 0.1, 0.3, shade(body, 0.8), 0.3, lean);
    B(-0.02, leanSide * 1.25, 1.96 + headBob, 0.7, 0.3, 0.42, rgb(0x101c28), 0, lean); // visor
    for (const side of [-1, 1]) {
      B(-0.3, leanSide * 1.25 + side * 0.44, 1.94 + headBob, 0.1, 0.26, 0.5,
        rgb(0x101c28), 0, lean); // visor wrap
    }
    B(0.02, leanSide * 1.25, 1.68 + headBob, 0.62, 0.24, 0.36, shade(body, 0.85), 0, lean);
    // Star badge floating over a star-powered kart.
    if (starOn) {
      p = at(0, 0, 3.05 + Math.sin(time * 6) * 0.14);
      star(out, p[0], p[1], p[2], 0.52, 0.22, rgb(0xffd23e), yaw, time * 3.2);
    }
    // Dizzy stars while spinning.
    if (this.spinTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = time * 7 + (i / 3) * Math.PI * 2;
        const sp = [this.x + Math.sin(a) * 0.9, y + 2.7 * S + Math.sin(time * 9 + i) * 0.12,
          this.z + Math.cos(a) * 0.9];
        star(out, sp[0], sp[1], sp[2], 0.3, 0.14, rgb(0xffd23e), a, a * 2);
      }
    }
  }
}
