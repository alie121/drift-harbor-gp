// track.js — closed Catmull-Rom spline track: construction from circuit data
// (samples, item rows, coin lines, boost pads, shortcut, ramp). Geometry,
// scenery and checkpoint queries live in geometry.js, scenery.js and
// checkpoints.js beside this file.
import { buildTrackGeometry } from "./geometry.js";
import {
  TRACK_SAMPLES, catmullRomPoint, sampleAtTrack, nearestTrackIndex,
  groundAtTrack, gridSlotAt, checkpointOfIndex,
} from "./checkpoints.js";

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
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const u = (i / TRACK_SAMPLES) * n;
      const k = Math.floor(u) % n;
      const t = u - Math.floor(u);
      const p = catmullRomPoint(
        pts[(k - 1 + n) % n], pts[k], pts[(k + 1) % n], pts[(k + 2) % n], t);
      this.samples.push({ x: p[0], z: p[1], y: p[2], tx: 0, tz: 1, nx: 1, nz: 0, dist: 0 });
    }
    let total = 0;
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % TRACK_SAMPLES];
      const prev = this.samples[(i - 1 + TRACK_SAMPLES) % TRACK_SAMPLES];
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
    // Coin lines and arcs between the item rows: gold trails that pull the
    // racing line off centre and keep the road busy.
    this.coins = [];
    const coinFracs = [0.035, 0.17, 0.4, 0.62, 0.83, 0.965];
    coinFracs.forEach((frac, row) => {
      const arc = row % 2 === 1;
      for (let i = 0; i < 7; i++) {
        const f = frac + i * 0.0062;
        const s = this.sampleAt(f);
        const lat = arc
          ? Math.sin((i / 6) * Math.PI) * this.width * 0.3 - this.width * 0.15
          : (row % 3 - 1) * this.width * 0.22;
        const x = s.x + s.nx * lat, z = s.z + s.nz * lat;
        this.coins.push({
          x, z, y: s.y, homeX: x, homeZ: z, homeY: s.y,
          vx: 0, vz: 0, active: true, respawn: 0, spin: i * 0.7 + row,
        });
      }
    });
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


  /**
   * Whether a point lies on the dirt shortcut ribbon (lip included), so
   * the wall clamp lets karts actually drive the cut instead of fencing
   * them back onto the main road.
   */
  shortcutNear(x, z) {
    if (!this.shortcut) return false;
    const sc = this.shortcut;
    const dx = sc.bx - sc.ax;
    const dz = sc.bz - sc.az;
    const spanSq = dx * dx + dz * dz || 1;
    const along = Math.max(0, Math.min(1,
      ((x - sc.ax) * dx + (z - sc.az) * dz) / spanSq));
    const nearX = sc.ax + dx * along;
    const nearZ = sc.az + dz * along;
    return Math.hypot(x - nearX, z - nearZ) <= sc.width / 2 + 1.6;
  }

  sampleAt(frac) { return sampleAtTrack(this, frac); }
  nearestIndex(x, z, hint = 0, wide = false) { return nearestTrackIndex(this, x, z, hint, wide); }
  groundAt(x, z, hint) { return groundAtTrack(this, x, z, hint); }
  gridSlot(i) { return gridSlotAt(this, i); }
  checkpointOf(idx) { return checkpointOfIndex(this, idx); }
  buildGeometry() { return buildTrackGeometry(this); }
}
