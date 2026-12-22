// track.js — closed Catmull-Rom spline track: samples, checkpoints, item rows,
// boost pads, grid slots, ground queries and the static track geometry.
import { clamp, lerp, makeRng } from "../engine/math.js";
import { box, cone, cylinder, ball, quad, tri, rgb, shade } from "../engine/mesh.js";

const SAMPLES = 288;

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [0, 1, 2].map((i) =>
    0.5 * ((2 * p1[i]) + (-p0[i] + p2[i]) * t +
      (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 +
      (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3));
}

export class Track {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.width = def.width;
    this.palette = def.palette;
    const pts = def.points;
    const n = pts.length;
    this.samples = [];
    for (let i = 0; i < SAMPLES; i++) {
      const u = (i / SAMPLES) * n;
      const k = Math.floor(u) % n;
      const t = u - Math.floor(u);
      const p = catmull(
        pts[(k - 1 + n) % n], pts[k], pts[(k + 1) % n], pts[(k + 2) % n], t);
      this.samples.push({ x: p[0], z: p[1], y: p[2], tx: 0, tz: 1, nx: 1, nz: 0, dist: 0 });
    }
    let total = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      const prev = this.samples[(i - 1 + SAMPLES) % SAMPLES];
      const dx = b.x - prev.x, dz = b.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      a.tx = dx / len; a.tz = dz / len;
      a.nx = a.tz; a.nz = -a.tx;
      a.dist = total;
      total += Math.hypot(b.x - a.x, b.z - a.z);
    }
    this.length = total;
    this.checkpointCount = 10;
    // Item box rows: five boxes across the road at each row fraction.
    this.itemBoxes = [];
    for (const frac of def.itemRows) {
      const s = this.sampleAt(frac);
      for (const lat of [-0.34, -0.17, 0, 0.17, 0.34]) {
        this.itemBoxes.push({
          x: s.x + s.nx * lat * this.width,
          z: s.z + s.nz * lat * this.width,
          y: s.y, active: true, respawn: 0, spin: lat * 9,
        });
      }
    }
    this.boostPads = def.boostPads.map((pad) => {
      const s = this.sampleAt(pad.at);
      return {
        x: s.x + s.nx * pad.lat, z: s.z + s.nz * pad.lat, y: s.y,
        heading: Math.atan2(s.tx, s.tz),
      };
    });
    if (def.shortcut) {
      const a = this.sampleAt(def.shortcut.from);
      const b = this.sampleAt(def.shortcut.to);
      this.shortcut = { ax: a.x, az: a.z, ay: a.y, bx: b.x, bz: b.z, by: b.y, width: 11 };
    } else {
      this.shortcut = null;
    }
    this.ramp = def.rampAt ? this.sampleAt(def.rampAt) : null;
  }

  sampleAt(frac) {
    const i = ((Math.floor(frac * SAMPLES) % SAMPLES) + SAMPLES) % SAMPLES;
    return this.samples[i];
  }

  /** Nearest sample index, searching a window around the kart's last index. */
  nearestIndex(x, z, hint = 0, wide = false) {
    let best = hint, bestD = Infinity;
    const range = wide ? SAMPLES : 44;
    for (let k = -range; k <= range; k++) {
      const i = ((hint + k) % SAMPLES + SAMPLES) % SAMPLES;
      const s = this.samples[i];
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < bestD) { bestD = d; best = i; }
      if (wide && k >= 0) break;
    }
    if (wide) {
      for (let i = 0; i < SAMPLES; i++) {
        const s = this.samples[i];
        const d = (s.x - x) ** 2 + (s.z - z) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return best;
  }

  /**
   * Ground query at (x,z) near sample hint: height, lateral offset from the centre
   * line, whether the kart is on the road (or the dirt shortcut), in the rough zone.
   */
  groundAt(x, z, hint) {
    const idx = this.nearestIndex(x, z, hint);
    const s = this.samples[idx];
    const lat = (x - s.x) * s.nx + (z - s.z) * s.nz;
    let y = s.y;
    let onRoad = Math.abs(lat) <= this.width / 2;
    if (!onRoad && this.shortcut) {
      const sc = this.shortcut;
      const abx = sc.bx - sc.ax, abz = sc.bz - sc.az;
      const t = clamp(((x - sc.ax) * abx + (z - sc.az) * abz) / (abx * abx + abz * abz), 0, 1);
      const px = sc.ax + abx * t, pz = sc.az + abz * t;
      if (Math.hypot(x - px, z - pz) <= sc.width / 2) {
        onRoad = true;
        y = lerp(sc.ay, sc.by, t);
      }
    }
    const frac = idx / SAMPLES;
    const rough = !!(this.def.roughZone && frac >= this.def.roughZone.from && frac <= this.def.roughZone.to);
    return { idx, lat, y, onRoad, rough, sample: s };
  }

  /** Ten staggered grid slots behind the start line. */
  gridSlot(i) {
    const back = 7 + Math.floor(i / 3) * 6.5;
    const idx = ((SAMPLES - Math.round(back / this.length * SAMPLES)) % SAMPLES + SAMPLES) % SAMPLES;
    const s = this.samples[idx];
    const lat = [-0.3, 0, 0.3][i % 3] * this.width;
    return {
      x: s.x + s.nx * lat, z: s.z + s.nz * lat, y: s.y,
      heading: Math.atan2(s.tx, s.tz), sampleIdx: idx,
    };
  }

  checkpointOf(idx) {
    return Math.floor((idx / SAMPLES) * this.checkpointCount) % this.checkpointCount;
  }

  /** Build all static geometry: ground, road ribbon, kerbs, walls, props. */
  buildGeometry() {
    const out = [];
    const pal = this.palette;
    const rng = makeRng(this.id.length * 7919 + 13);
    const ground = rgb(pal.ground), groundAlt = rgb(pal.groundAlt);
    // Ground: a big chequered disc of quads so speed reads against it.
    const R = 240, step = 24;
    for (let gx = -R; gx < R; gx += step) {
      for (let gz = -R; gz < R; gz += step) {
        if (Math.hypot(gx + step / 2, gz + step / 2) > R) continue;
        const c = ((gx / step + gz / step) % 2 === 0) ? ground : groundAlt;
        const y = this.def.props === "sky" ? -26 : -0.35;
        quad(out, [gx, y, gz], [gx, y, gz + step], [gx + step, y, gz + step], [gx + step, y, gz], c);
      }
    }
    if (this.def.props === "harbor") {
      // Water ring beyond the island.
      const water = rgb(pal.water);
      quad(out, [-700, -1.6, -700], [-700, -1.6, 700], [700, -1.6, 700], [700, -1.6, -700], water);
    }
    if (this.def.props === "sky") {
      // Cloud sea far below.
      const cloud = rgb(0xf4f9ff);
      quad(out, [-700, -34, -700], [-700, -34, 700], [700, -34, 700], [700, -34, -700], cloud);
    }

    const road = rgb(pal.road), roadAlt = rgb(pal.roadAlt);
    const kerbA = rgb(pal.kerbA), kerbB = rgb(pal.kerbB), wall = rgb(pal.wall);
    const hw = this.width / 2;
    const edge = (s, lat, dy = 0) => [s.x + s.nx * lat, s.y + dy, s.z + s.nz * lat];
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i], b = this.samples[(i + 1) % SAMPLES];
      const seg = Math.floor(i / 6) % 2 === 0;
      // Road ribbon, slightly crowned, with a pale centre dashes feel via shading.
      quad(out, edge(a, -hw, 0.02), edge(b, -hw, 0.02), edge(b, 0, 0.1), edge(a, 0, 0.1), seg ? road : roadAlt);
      quad(out, edge(a, 0, 0.1), edge(b, 0, 0.1), edge(b, hw, 0.02), edge(a, hw, 0.02), seg ? roadAlt : road);
      // Kerbs.
      const kc = Math.floor(i / 4) % 2 === 0 ? kerbA : kerbB;
      quad(out, edge(a, -hw - 1.1, 0.06), edge(b, -hw - 1.1, 0.06), edge(b, -hw, 0.08), edge(a, -hw, 0.08), kc);
      quad(out, edge(a, hw, 0.08), edge(b, hw, 0.08), edge(b, hw + 1.1, 0.06), edge(a, hw + 1.1, 0.06), kc);
      // Shoulder apron out to the wall line.
      quad(out, edge(a, -hw - 6.5, -0.05), edge(b, -hw - 6.5, -0.05), edge(b, -hw - 1.1, 0.02), edge(a, -hw - 1.1, 0.02), shade(ground, 0.92));
      quad(out, edge(a, hw + 1.1, 0.02), edge(b, hw + 1.1, 0.02), edge(b, hw + 6.5, -0.05), edge(a, hw + 6.5, -0.05), shade(groundAlt, 0.95));
      // Low walls every other segment: bounce line, clearly visible.
      if (i % 2 === 0) {
        for (const sideSign of [-1, 1]) {
          const lat = sideSign * (hw + 6.2);
          const p = edge(a, lat, 0.55);
          box(out, p[0], p[1], p[2], 0.7, 1.1, this.length / SAMPLES * 2.05,
            Math.floor(i / 8) % 2 ? wall : shade(wall, 1.25), Math.atan2(a.tx, a.tz));
        }
      }
      // Centre dashes.
      if (i % 8 < 4) {
        quad(out, edge(a, -0.28, 0.13), edge(b, -0.28, 0.13), edge(b, 0.28, 0.13), edge(a, 0.28, 0.13), rgb(0xf8f4e2));
      }
    }
    // Start line chequers + gantry.
    const s0 = this.samples[0];
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 8; c++) {
        const lat0 = -hw + (c / 8) * this.width, lat1 = -hw + ((c + 1) / 8) * this.width;
        const a = this.samples[(r * 2) % SAMPLES], b = this.samples[(r * 2 + 2) % SAMPLES];
        quad(out, edge(a, lat0, 0.14), edge(b, lat0, 0.14), edge(b, lat1, 0.14), edge(a, lat1, 0.14),
          (r + c) % 2 ? rgb(0x14181f) : rgb(0xf8f8f8));
      }
    }
    const gantryYaw = Math.atan2(s0.tx, s0.tz);
    for (const sideSign of [-1, 1]) {
      const p = edge(s0, sideSign * (hw + 2.2), 0);
      box(out, p[0], p[1] + 4.4, p[2], 1.1, 8.8, 1.1, rgb(0x22364f), gantryYaw);
    }
    const gp = [s0.x, s0.y + 9.2, s0.z];
    box(out, gp[0], gp[1], gp[2], this.width + 6, 2.0, 0.8, rgb(0xffd23e), gantryYaw);
    box(out, gp[0], gp[1] - 0.2, gp[2], this.width + 6.2, 0.55, 0.9, rgb(0x22364f), gantryYaw);
    // Boost pads: glowing chevron slabs.
    for (const pad of this.boostPads) {
      box(out, pad.x, pad.y + 0.1, pad.z, 5.4, 0.18, 6.4, rgb(0x18c8e8), pad.heading);
      box(out, pad.x, pad.y + 0.22, pad.z, 3.4, 0.1, 4.2, rgb(0xbdf3ff), pad.heading);
    }
    // Dirt shortcut ribbon.
    if (this.shortcut) {
      const sc = this.shortcut;
      const dx = sc.bx - sc.ax, dz = sc.bz - sc.az;
      const len = Math.hypot(dx, dz), nx = dz / len, nz = -dx / len;
      const dirt = rgb(0xb98a56), dirtAlt = rgb(0xa87c4c);
      const segs = 14;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs, t1 = (i + 1) / segs;
        const P = (t, lat) => [
          lerp(sc.ax, sc.bx, t) + nx * lat,
          lerp(sc.ay, sc.by, t) + 0.05,
          lerp(sc.az, sc.bz, t) + nz * lat,
        ];
        quad(out, P(t0, -sc.width / 2), P(t1, -sc.width / 2), P(t1, sc.width / 2), P(t0, sc.width / 2),
          i % 2 ? dirt : dirtAlt);
      }
    }
    // Jump ramp wedge.
    if (this.ramp) {
      const r = this.ramp;
      const yaw = Math.atan2(r.tx, r.tz);
      box(out, r.x, r.y + 0.55, r.z, this.width * 0.8, 0.35, 7, rgb(0xff8c1a), yaw, -0.24);
      box(out, r.x, r.y + 0.9, r.z, this.width * 0.8, 0.16, 1.4, rgb(0xffffff), yaw, -0.24);
    }
    this.buildProps(out, rng);
    return out;
  }

  buildProps(out, rng) {
    const kind = this.def.props;
    const hw = this.width / 2;
    for (let i = 0; i < SAMPLES; i += 9) {
      const s = this.samples[i];
      for (const sideSign of [-1, 1]) {
        if (rng() < 0.42) continue;
        const lat = sideSign * (hw + 11 + rng() * 16);
        const x = s.x + s.nx * lat, z = s.z + s.nz * lat;
        const y = kind === "sky" ? s.y - 1 : Math.max(-0.3, s.y - 1.2);
        const roll = rng();
        if (kind === "harbor") {
          if (roll < 0.45) { // palm-ish tree
            cylinder(out, x, y + 2.2, z, 0.42, 4.4, rgb(0x8a5a33), 7);
            cone(out, x, y + 4.2, z, 2.7, 3.4, rgb(0x1f9d55), 8);
            cone(out, x, y + 6.0, z, 1.8, 2.4, rgb(0x27b463), 8);
          } else if (roll < 0.75) { // shipping container
            const cols = [0xe23b30, 0x2b6cb0, 0xf07d18, 0x27ae60, 0x8e44ad];
            box(out, x, y + 1.5, z, 3.2, 3, 7.5, rgb(cols[Math.floor(rng() * cols.length)]), rng() * 3);
          } else { // crate stack + buoy
            box(out, x, y + 1, z, 2.2, 2, 2.2, rgb(0xc98f47), rng());
            box(out, x + 0.4, y + 2.9, z, 1.7, 1.7, 1.7, rgb(0xb97f3c), rng());
          }
        } else if (kind === "canyon") {
          if (roll < 0.5) { // rock spire
            cone(out, x, y, z, 2.6 + rng() * 2, 6 + rng() * 7, rgb(rng() < 0.5 ? 0xb4653a : 0xc47a48), 7);
          } else if (roll < 0.8) { // cactus
            cylinder(out, x, y + 2.0, z, 0.55, 4.0, rgb(0x2e8b57), 8);
            cylinder(out, x + 1.0, y + 2.7, z, 0.34, 1.8, rgb(0x35a065), 7);
            cylinder(out, x - 1.0, y + 2.3, z, 0.34, 1.4, rgb(0x35a065), 7);
          } else { // mesa block
            box(out, x, y + 2.4, z, 6 + rng() * 4, 4.8, 6 + rng() * 4, rgb(0xc47a48), rng() * 3);
            box(out, x, y + 5.1, z, 4.6, 0.8, 4.6, rgb(0xd98d55), rng() * 3);
          }
        } else { // sky garden: floating islands, clouds, flowers
          if (roll < 0.45) {
            cylinder(out, x, y + 0.4, z, 3.4, 0.9, rgb(0x7ed491), 9);
            cone(out, x, y - 4.6, z, 3.0, 4.6, rgb(0x9a7b5f), 9);
            // flip illusion: a second cone point-down is drawn by negative height band
            cylinder(out, x, y + 2.4, z, 0.35, 3.0, rgb(0x8a5a33), 7);
            ball(out, x, y + 5.0, z, 1.9, rgb(0xff9ecb), 5, 9);
          } else if (roll < 0.75) {
            ball(out, x, y + 1.5, z, 2.6, rgb(0xffffff), 5, 9);
            ball(out, x + 2.2, y + 1.1, z + 0.6, 1.9, rgb(0xf2f8ff), 5, 9);
            ball(out, x - 2.1, y + 1.0, z - 0.4, 1.7, rgb(0xeaf4ff), 5, 9);
          } else {
            cylinder(out, x, y + 1.8, z, 0.3, 3.6, rgb(0x3d9970), 6);
            ball(out, x, y + 4.1, z, 1.25, rgb([0xff5d8f, 0xffd23e, 0x9b7bff][Math.floor(rng() * 3)]), 5, 8);
          }
        }
      }
    }
    // Landmark per track.
    if (kind === "harbor") {
      // Lighthouse on the infield.
      cylinder(out, -6, 6, -6, 3.4, 12, rgb(0xf5f2ea), 12);
      cylinder(out, -6, 8.6, -6, 3.55, 2.6, rgb(0xe23b30), 12);
      cylinder(out, -6, 13.2, -6, 2.2, 2.4, rgb(0x22364f), 10);
      cone(out, -6, 14.4, -6, 2.7, 2.6, rgb(0xe23b30), 10);
      ball(out, -6, 13.2, -6, 1.3, rgb(0xffe98a), 5, 9);
    } else if (kind === "canyon") {
      // Tunnel arch over the road at 40% lap.
      const s = this.sampleAt(0.4);
      const yaw = Math.atan2(s.tx, s.tz);
      for (const sideSign of [-1, 1]) {
        const x = s.x + s.nx * sideSign * (hw + 3), z = s.z + s.nz * sideSign * (hw + 3);
        box(out, x, s.y + 4.5, z, 3.4, 9, 5, rgb(0xa85f32), yaw);
      }
      box(out, s.x, s.y + 10.2, s.z, this.width + 10, 3.2, 5.4, rgb(0xb4653a), yaw);
      box(out, s.x, s.y + 12.4, s.z, this.width + 4, 1.4, 4.6, rgb(0xc47a48), yaw);
    } else {
      // Rainbow ring gate over the start straight.
      const s = this.sampleAt(0.03);
      const cols = [0xff5d5d, 0xffa53e, 0xffd23e, 0x4ecb71, 0x3e9bff, 0x9b7bff];
      for (let i = 0; i < 14; i++) {
        const a = (i / 13) * Math.PI;
        const lat = Math.cos(a) * (hw + 3.4);
        const x = s.x + s.nx * lat, z = s.z + s.nz * lat;
        ball(out, x, s.y + Math.sin(a) * 11, z, 1.35, rgb(cols[i % cols.length]), 5, 8);
      }
    }
    // Distant hills / islands silhouettes.
    const rng2 = makeRng(4242);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rng2() * 0.2;
      const r = 265 + rng2() * 90;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      const baseY = kind === "sky" ? -18 : -2;
      cone(out, x, baseY, z, 58 + rng2() * 36, 20 + rng2() * 18,
        shade(rgb(this.palette.ground), 0.82), 8);
    }
  }
}
