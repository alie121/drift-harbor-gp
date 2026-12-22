// track.js — closed Catmull-Rom spline track: samples, checkpoints, item rows,
// boost pads, grid slots, ground queries and the static track geometry.
import { clamp, lerp, makeRng } from "../engine/math.js";
import {
  box, cone, cylinder, ball, ellipsoid, tube, wedge, torus, quad, tri, rgb, shade,
} from "../engine/mesh.js";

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
  /** Build all static geometry: ground, road ribbon, kerbs, rails, props. */
  buildGeometry() {
    const out = [];
    const pal = this.palette;
    const kind = this.def.props;
    const rng = makeRng(this.id.length * 7919 + 13);
    const ground = rgb(pal.ground), groundAlt = rgb(pal.groundAlt);
    // Ground: fine chequer with per-cell shade noise so speed reads against
    // a textured surface instead of flat colour fields.
    const R = 245, step = 12;
    for (let gx = -R; gx < R; gx += step) {
      for (let gz = -R; gz < R; gz += step) {
        const cx = gx + step / 2, cz = gz + step / 2;
        if (Math.hypot(cx, cz) > R) continue;
        const cheq = ((gx / step + gz / step) % 2 === 0);
        let c = shade(cheq ? ground : groundAlt, 0.9 + rng() * 0.2);
        // Sandy beach ring where the harbor island meets the sea.
        if (kind === "harbor" && Math.hypot(cx, cz) > 205) c = shade(rgb(0xe8d29a), 0.92 + rng() * 0.14);
        if (kind === "canyon" && rng() < 0.12) c = shade(rgb(0xb4653a), 0.9 + rng() * 0.2);
        const y = kind === "sky" ? -26 : -0.35;
        quad(out, [gx, y, gz], [gx, y, gz + step], [gx + step, y, gz + step], [gx + step, y, gz], c);
      }
    }
    if (kind === "harbor") {
      // Sea in banded strips; animated wave sparkle is drawn dynamically.
      for (let i = 0; i < 7; i++) {
        const r0 = 215 + i * 70, r1 = r0 + 70;
        const c = shade(rgb(pal.water), 0.88 + i * 0.05);
        quad(out, [-r1, -1.6 - i * 0.12, -r0], [-r1, -1.6 - i * 0.12, r0],
          [-r0, -1.6 - i * 0.12, r0], [-r0, -1.6 - i * 0.12, -r0], c);
        quad(out, [r0, -1.6 - i * 0.12, -r0], [r0, -1.6 - i * 0.12, r0],
          [r1, -1.6 - i * 0.12, r0], [r1, -1.6 - i * 0.12, -r0], c);
        quad(out, [-r0, -1.6 - i * 0.12, -r1], [-r0, -1.6 - i * 0.12, -r0],
          [r0, -1.6 - i * 0.12, -r0], [r0, -1.6 - i * 0.12, -r1], c);
        quad(out, [-r0, -1.6 - i * 0.12, r0], [-r0, -1.6 - i * 0.12, r1],
          [r0, -1.6 - i * 0.12, r1], [r0, -1.6 - i * 0.12, r0], c);
      }
    }
    if (kind === "sky") {
      // Cloud sea far below, in soft bands.
      for (let i = 0; i < 5; i++) {
        const r = 180 + i * 110;
        quad(out, [-r - 110, -34 - i * 1.5, -r - 110], [-r - 110, -34 - i * 1.5, r + 110],
          [r + 110, -34 - i * 1.5, r + 110], [r + 110, -34 - i * 1.5, -r - 110],
          shade(rgb(0xf4f9ff), 1 - i * 0.05));
      }
    }

    const road = rgb(pal.road), roadAlt = rgb(pal.roadAlt);
    const kerbA = rgb(pal.kerbA), kerbB = rgb(pal.kerbB), wall = rgb(pal.wall);
    const hw = this.width / 2;
    const edge = (s, lat, dy = 0) => [s.x + s.nx * lat, s.y + dy, s.z + s.nz * lat];
    const apron = kind === "canyon" ? rgb(0xc98f47) : kind === "sky" ? rgb(0x9fe8b4) : rgb(0x8a7a5c);
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i], b = this.samples[(i + 1) % SAMPLES];
      const seg = Math.floor(i / 6) % 2 === 0;
      const noise = 0.92 + rng() * 0.16;
      // Asphalt in four bands: dark tyre grooves either side of the crown,
      // per-segment shade noise for a worn tarmac feel.
      const bands = [
        [-hw, -hw * 0.45, seg ? road : roadAlt],
        [-hw * 0.45, 0, seg ? roadAlt : road],
        [0, hw * 0.45, seg ? road : roadAlt],
        [hw * 0.45, hw, seg ? roadAlt : road],
      ];
      for (const [l0, l1, base] of bands) {
        const crown = (lat) => 0.1 - Math.abs(lat) / hw * 0.08;
        quad(out, edge(a, l0, crown(l0)), edge(b, l0, crown(l0)),
          edge(b, l1, crown(l1)), edge(a, l1, crown(l1)), shade(base, noise));
      }
      // Polished tyre lines where the field actually drives.
      for (const grooveLat of [-hw * 0.42, hw * 0.42]) {
        quad(out, edge(a, grooveLat - 0.85, 0.115), edge(b, grooveLat - 0.85, 0.115),
          edge(b, grooveLat + 0.85, 0.115), edge(a, grooveLat + 0.85, 0.115),
          shade(road, 0.78 * noise));
      }
      // Solid white edge lines inside the kerbs.
      for (const sideSign of [-1, 1]) {
        const l0 = sideSign * (hw - 0.55), l1 = sideSign * (hw - 0.12);
        quad(out, edge(a, l0, 0.12), edge(b, l0, 0.12), edge(b, l1, 0.12),
          edge(a, l1, 0.12), rgb(0xf8f8f8));
      }
      // Kerbs, alternating blocks, slightly raised with a dark outer lip.
      const kc = Math.floor(i / 4) % 2 === 0 ? kerbA : kerbB;
      for (const sideSign of [-1, 1]) {
        quad(out, edge(a, sideSign * (hw + 1.15), 0.16), edge(b, sideSign * (hw + 1.15), 0.16),
          edge(b, sideSign * hw, 0.1), edge(a, sideSign * hw, 0.1), kc);
        quad(out, edge(a, sideSign * (hw + 1.35), -0.04), edge(b, sideSign * (hw + 1.35), -0.04),
          edge(b, sideSign * (hw + 1.15), 0.16), edge(a, sideSign * (hw + 1.15), 0.16),
          shade(kc, 0.72));
      }
      // Gravel / grass apron out to the barrier line, noise-shaded.
      for (const sideSign of [-1, 1]) {
        quad(out, edge(a, sideSign * (hw + 6.5), -0.06), edge(b, sideSign * (hw + 6.5), -0.06),
          edge(b, sideSign * (hw + 1.35), 0.0), edge(a, sideSign * (hw + 1.35), 0.0),
          shade(apron, 0.88 + rng() * 0.22));
      }
      // Cliff skirt under elevated road (sky islands, canyon shelves).
      if (kind !== "harbor") {
        const skirt = kind === "sky" ? rgb(0x9a7b5f) : rgb(0xa85f32);
        for (const sideSign of [-1, 1]) {
          quad(out, edge(a, sideSign * (hw + 6.5), -7.5), edge(b, sideSign * (hw + 6.5), -7.5),
            edge(b, sideSign * (hw + 6.5), -0.06), edge(a, sideSign * (hw + 6.5), -0.06),
            shade(skirt, 0.85 + (i % 5) * 0.05));
        }
      }
      // Continuous guardrail: two steel ribbons on posts, red/white top rail.
      for (const sideSign of [-1, 1]) {
        const lat = sideSign * (hw + 6.2);
        quad(out, edge(a, lat, 0.42), edge(b, lat, 0.42), edge(b, lat, 0.78),
          edge(a, lat, 0.78), shade(wall, 1.08));
        quad(out, edge(a, lat, 0.86), edge(b, lat, 0.86), edge(b, lat, 1.08),
          edge(a, lat, 1.08), Math.floor(i / 8) % 2 ? rgb(0xf5f2ea) : kerbA);
        if (i % 6 === 0) {
          const p = edge(a, lat, 0.5);
          box(out, p[0], p[1], p[2], 0.34, 1.15, 0.34, rgb(0x3a4048),
            Math.atan2(a.tx, a.tz));
        }
      }
      // Centre dashes.
      if (i % 8 < 4) {
        quad(out, edge(a, -0.3, 0.14), edge(b, -0.3, 0.14), edge(b, 0.3, 0.14),
          edge(a, 0.3, 0.14), rgb(0xf8f4e2));
      }
      // Cat's-eye reflectors along both edge lines.
      if (i % 12 === 0) {
        for (const sideSign of [-1, 1]) {
          const p = edge(a, sideSign * (hw - 0.34), 0.17);
          box(out, p[0], p[1], p[2], 0.22, 0.1, 0.22, rgb(0xffd23e),
            Math.atan2(a.tx, a.tz));
        }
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
    // Truss gantry: twin pillars, cross braces, chequer banner, start lights,
    // pennant flags along the top.
    for (const sideSign of [-1, 1]) {
      const p = edge(s0, sideSign * (hw + 2.4), 0);
      box(out, p[0], p[1] + 4.6, p[2], 1.2, 9.2, 1.2, rgb(0x22364f), gantryYaw);
      box(out, p[0], p[1] + 0.5, p[2], 2.2, 1.0, 2.2, rgb(0x3a4048), gantryYaw);
      const top = edge(s0, sideSign * (hw + 2.4), 9.4);
      const mid = edge(s0, sideSign * hw * 0.4, 7.6);
      tube(out, [p[0], p[1] + 2.2, p[2]], mid, 0.16, rgb(0x8a939e), 6);
      tube(out, top, mid, 0.16, rgb(0x8a939e), 6);
    }
    const gp = [s0.x, s0.y + 9.5, s0.z];
    box(out, gp[0], gp[1], gp[2], this.width + 7, 2.3, 0.7, rgb(0xffd23e), gantryYaw);
    // Chequer strip across the banner face.
    const bannerCols = 14;
    for (let c = 0; c < bannerCols; c++) {
      const lat = -hw - 2.6 + (c + 0.5) * ((this.width + 5.2) / bannerCols);
      const p = edge(s0, lat, 9.5);
      const fx = Math.sin(gantryYaw), fz = Math.cos(gantryYaw);
      box(out, p[0] - fx * 0.42, p[1], p[2] - fz * 0.42,
        (this.width + 5.2) / bannerCols * 0.92, 1.15, 0.12,
        c % 2 ? rgb(0x14181f) : rgb(0xf8f8f8), gantryYaw);
    }
    box(out, gp[0], gp[1] - 1.45, gp[2], this.width + 5, 0.5, 0.6, rgb(0x22364f), gantryYaw);
    // Start lights: three red, two green.
    [-2.4, -1.2, 0, 1.2, 2.4].forEach((lat, i) => {
      const p = edge(s0, lat, 8.05);
      const fx = Math.sin(gantryYaw), fz = Math.cos(gantryYaw);
      ball(out, p[0] - fx * 0.45, p[1], p[2] - fz * 0.45, 0.42,
        rgb(i < 3 ? 0xff2a1a : 0x2ee66b), 6, 9);
    });
    // Pennant flags fluttering along the gantry top (static triangles).
    const flagCols = [0xff5d5d, 0xffd23e, 0x3e9bff, 0x4ecb71, 0xff5d8f];
    for (let c = 0; c < 11; c++) {
      const lat = -hw - 2 + c * ((this.width + 4) / 10);
      const p = edge(s0, lat, 10.65);
      const fx = Math.sin(gantryYaw), fz = Math.cos(gantryYaw);
      tri(out, [p[0], p[1] + 0.85, p[2]], [p[0], p[1], p[2]],
        [p[0] - fx * 1.5 + fz * 0.35, p[1] + 0.45, p[2] - fz * 1.5 - fx * 0.35],
        rgb(flagCols[c % flagCols.length]));
    }
    // Boost pads: dark slab with cyan frame; chevrons animate dynamically.
    for (const pad of this.boostPads) {
      box(out, pad.x, pad.y + 0.12, pad.z, 5.8, 0.2, 6.8, rgb(0x123a4a), pad.heading);
      box(out, pad.x, pad.y + 0.2, pad.z, 5.2, 0.1, 6.2, rgb(0x18c8e8), pad.heading);
      box(out, pad.x, pad.y + 0.24, pad.z, 4.4, 0.08, 5.4, rgb(0x0e2c3a), pad.heading);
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

  /**
   * Living scenery per track, all procedural: harbor cranes, boats, docks,
   * warehouses and crowds; canyon strata mesas, arches and a lit tunnel;
   * sky-garden floating islands, waterfalls and flower drifts. Animated
   * life (clouds, birds, boats, balloons, tumbleweed) is drawn in main.js.
   */
  buildProps(out, rng) {
    const kind = this.def.props;
    const hw = this.width / 2;
    const pick = (arr) => arr[Math.floor(rng() * arr.length)];
    // --- Shared prop builders -------------------------------------------
    const tree = (x, y, z, s, leafCols) => {
      cylinder(out, x, y + 1.6 * s, z, 0.34 * s, 3.2 * s, rgb(0x7a4a28), 7);
      tube(out, [x, y + 2.6 * s, z], [x + 1.1 * s, y + 4.1 * s, z + 0.4 * s],
        0.16 * s, rgb(0x7a4a28), 5);
      tube(out, [x, y + 2.9 * s, z], [x - 1.0 * s, y + 4.4 * s, z - 0.3 * s],
        0.14 * s, rgb(0x7a4a28), 5);
      ellipsoid(out, x, y + 5.1 * s, z, 2.2 * s, 1.9 * s, 2.2 * s, rgb(pick(leafCols)), rng() * 3, 6, 9);
      ellipsoid(out, x + 1.3 * s, y + 4.2 * s, z + 0.5 * s, 1.4 * s, 1.2 * s, 1.4 * s,
        rgb(pick(leafCols)), rng() * 3, 5, 8);
      ellipsoid(out, x - 1.25 * s, y + 4.5 * s, z - 0.4 * s, 1.25 * s, 1.1 * s, 1.25 * s,
        rgb(pick(leafCols)), rng() * 3, 5, 8);
    };
    const pine = (x, y, z, s, col) => {
      cylinder(out, x, y + 1.1 * s, z, 0.3 * s, 2.2 * s, rgb(0x6b4020), 7);
      cone(out, x, y + 1.8 * s, z, 2.1 * s, 3.2 * s, rgb(col), 9);
      cone(out, x, y + 3.6 * s, z, 1.55 * s, 2.7 * s, shade(rgb(col), 1.12), 9);
      cone(out, x, y + 5.2 * s, z, 1.0 * s, 2.1 * s, shade(rgb(col), 1.24), 8);
    };
    const lampPost = (x, y, z, yaw) => {
      cylinder(out, x, y + 2.6, z, 0.14, 5.2, rgb(0x3a4048), 6);
      tube(out, [x, y + 5.2, z],
        [x + Math.sin(yaw) * 1.6, y + 5.7, z + Math.cos(yaw) * 1.6], 0.1, rgb(0x3a4048), 5);
      ball(out, x + Math.sin(yaw) * 1.7, y + 5.55, z + Math.cos(yaw) * 1.7, 0.42,
        rgb(0xfff3b0), 5, 8);
    };
    const crowdStand = (x, y, z, yaw) => {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const at = (fwd, side, up) => [x + fx * fwd + fz * side, y + up, z + fz * fwd - fx * side];
      for (let row = 0; row < 4; row++) {
        const p = at(-row * 1.5, 0, 0.8 + row * 1.05);
        box(out, p[0], p[1], p[2], 17, 0.5, 1.7, rgb(0x8a939e), yaw);
        for (let i = 0; i < 15; i++) {
          if (rng() < 0.18) continue;
          const q = at(-row * 1.5, -7.4 + i * 1.06, 1.55 + row * 1.05);
          const cols = [0xff5d5d, 0xffd23e, 0x3e9bff, 0x4ecb71, 0xff5d8f, 0xf2f2f2, 0xff8c1a];
          box(out, q[0], q[1] - 0.32, q[2], 0.52, 0.66, 0.42, rgb(pick(cols)), yaw + (rng() - 0.5) * 0.4);
          ball(out, q[0], q[1] + 0.22, q[2], 0.27, rgb(pick([0xf2c49b, 0xc98a5e, 0x8a5a3a])), 4, 7);
        }
      }
      const roof = at(-2.6, 0, 6.4);
      box(out, roof[0], roof[1], roof[2], 18.5, 0.35, 7.5, rgb(pick([0xe23b30, 0x2b6cb0, 0xff8c1a])), yaw, 0.16);
      for (const side of [-1, 1]) {
        const p = at(-4.6, side * 8.6, 2.8);
        cylinder(out, p[0], p[1], p[2], 0.22, 5.6, rgb(0x3a4048), 6);
      }
    };
    const flagPole = (x, y, z, yaw, col) => {
      cylinder(out, x, y + 3.4, z, 0.12, 6.8, rgb(0xd8dee8), 6);
      ball(out, x, y + 6.95, z, 0.24, rgb(0xffd23e), 5, 7);
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      tri(out, [x, y + 6.75, z], [x, y + 5.75, z],
        [x + fx * 2.3, y + 6.35, z + fz * 2.3], rgb(col));
      tri(out, [x, y + 6.75, z],
        [x + fx * 2.3, y + 6.35, z + fz * 2.3], [x, y + 5.75, z],
        shade(rgb(col), 0.82));
    };

    // --- Trackside scatter, denser and closer than before ----------------
    for (let i = 0; i < SAMPLES; i += 7) {
      const s = this.samples[i];
      for (const sideSign of [-1, 1]) {
        if (rng() < 0.22) continue;
        const lat = sideSign * (hw + 10 + rng() * 17);
        const x = s.x + s.nx * lat, z = s.z + s.nz * lat;
        const y = kind === "sky" ? s.y - 1 : Math.max(-0.3, s.y - 1.2);
        const yaw = Math.atan2(s.tx, s.tz);
        const roll = rng();
        if (i % 42 === 0 && sideSign > 0) {
          lampPost(s.x + s.nx * (hw + 7.6), s.y, s.z + s.nz * (hw + 7.6),
            Math.atan2(-s.nx, -s.nz));
          continue;
        }
        if (kind === "harbor") {
          if (roll < 0.34) {
            tree(x, y, z, 0.85 + rng() * 0.55, [0x1f9d55, 0x27b463, 0x2fbf71, 0x1e8a4c]);
          } else if (roll < 0.48) {
            pine(x, y, z, 0.8 + rng() * 0.5, 0x177245);
          } else if (roll < 0.68) {
            // Container stack with ribbed sides and a top box.
            const cols = [0xe23b30, 0x2b6cb0, 0xf07d18, 0x27ae60, 0x8e44ad, 0x16a3b8];
            const cyaw = rng() * 3;
            const c1 = pick(cols);
            box(out, x, y + 1.5, z, 3.1, 3, 7.6, rgb(c1), cyaw);
            for (let r = -3; r <= 3; r++) {
              const fx2 = Math.sin(cyaw), fz2 = Math.cos(cyaw);
              box(out, x + fx2 * r * 1.05 + fz2 * 1.58, y + 1.5, z + fz2 * r * 1.05 - fx2 * 1.58,
                0.16, 2.9, 0.3, shade(rgb(c1), 0.8), cyaw);
            }
            if (rng() < 0.55) box(out, x, y + 4.5, z, 3.1, 3, 7.6, rgb(pick(cols)), cyaw + 0.05);
          } else if (roll < 0.84) {
            // Warehouse with pitched roof, door and lit windows.
            const wyaw = yaw + (rng() - 0.5) * 0.5;
            const wallCol = pick([0xd8cfc0, 0xb8c8d8, 0xe0c8a8, 0xc4d8c0]);
            box(out, x, y + 2.6, z, 9, 5.2, 7, rgb(wallCol), wyaw);
            wedge(out, x, y + 5.2, z, 9.6, 2.6, 7.6, rgb(pick([0xa83a32, 0x3a5a7a, 0x6b4a2f])), wyaw);
            const fx2 = Math.sin(wyaw), fz2 = Math.cos(wyaw);
            box(out, x - fz2 * 4.56, y + 1.9, z + fx2 * 4.56, 3.4, 3.8, 0.18, rgb(0x3a4a5a), wyaw);
            for (let wI = -1; wI <= 1; wI++) {
              box(out, x + fx2 * wI * 2.6 - fz2 * 4.56, y + 4.1, z + fz2 * wI * 2.6 + fx2 * 4.56,
                1.3, 1.1, 0.16, rgb(0xffe98a), wyaw);
            }
          } else {
            // Crate stack, barrels and a life ring.
            box(out, x, y + 1, z, 2.2, 2, 2.2, rgb(0xc98f47), rng());
            box(out, x + 0.4, y + 2.9, z, 1.7, 1.7, 1.7, rgb(0xb97f3c), rng());
            cylinder(out, x + 2.1, y + 0.85, z + 0.6, 0.62, 1.7, rgb(0x2b6cb0), 9);
            cylinder(out, x + 2.1, y + 1.35, z + 0.6, 0.66, 0.24, rgb(0xf5f2ea), 9);
            cylinder(out, x - 1.9, y + 0.85, z - 0.4, 0.62, 1.7, rgb(0xe23b30), 9);
            torus(out, x + 0.4, y + 3.1, z + 1.15, 0.62, 0.2, rgb(0xf5f2ea), rng() * 3, 0.3, 10);
          }
        } else if (kind === "canyon") {
          if (roll < 0.3) {
            // Layered strata mesa.
            const myaw = rng() * 3;
            const strata = [0xa85f32, 0xc47a48, 0xd98d55, 0xb4653a, 0xe0a266];
            let w = 7 + rng() * 5, yy = y;
            for (let layer = 0; layer < 4; layer++) {
              const h = 1.6 + rng() * 1.6;
              box(out, x, yy + h / 2, z, w, h, w * (0.75 + rng() * 0.3),
                rgb(strata[layer % strata.length]), myaw + layer * 0.06);
              yy += h;
              w *= 0.82;
            }
          } else if (roll < 0.52) {
            // Rock spire cluster.
            cone(out, x, y, z, 2.6 + rng() * 2, 6 + rng() * 7, rgb(pick([0xb4653a, 0xc47a48, 0xa85f32])), 7);
            cone(out, x + 2.6, y, z + 1.2, 1.6 + rng(), 3.5 + rng() * 3, rgb(0xc47a48), 7);
            ellipsoid(out, x - 2.2, y + 0.7, z - 0.8, 1.5, 0.9, 1.2, rgb(0x9a6a48), rng() * 3, 5, 8);
          } else if (roll < 0.74) {
            // Saguaro with tube arms and a flower.
            const green = rgb(pick([0x2e8b57, 0x35a065, 0x2a7a4a]));
            cylinder(out, x, y + 2.4, z, 0.58, 4.8, green, 9);
            ball(out, x, y + 4.85, z, 0.58, green, 5, 8);
            for (const side of [-1, 1]) {
              tube(out, [x + side * 0.5, y + 2.9, z], [x + side * 1.45, y + 2.9, z], 0.34, green, 7);
              tube(out, [x + side * 1.45, y + 2.9, z], [x + side * 1.45, y + 4.1 + side * 0.3, z], 0.34, green, 7);
              ball(out, x + side * 1.45, y + 4.15 + side * 0.3, z, 0.34, green, 4, 7);
            }
            ball(out, x, y + 5.55, z, 0.3, rgb(0xff5d8f), 4, 7);
          } else if (roll < 0.88) {
            // Dead tree + bones-white rocks.
            tube(out, [x, y, z], [x + 0.5, y + 3.6, z], 0.34, rgb(0x8a7a68), 6);
            tube(out, [x + 0.4, y + 2.6, z], [x + 2.0, y + 4.3, z + 0.5], 0.18, rgb(0x8a7a68), 5);
            tube(out, [x + 0.45, y + 3.1, z], [x - 1.4, y + 4.6, z - 0.4], 0.15, rgb(0x8a7a68), 5);
            ellipsoid(out, x + 1.8, y + 0.5, z + 1, 1.3, 0.7, 1.0, rgb(0xe8dcc8), rng() * 3, 5, 8);
          } else {
            // Wooden signpost + barrels.
            cylinder(out, x, y + 1.7, z, 0.16, 3.4, rgb(0x7a4a28), 6);
            box(out, x, y + 3.1, z, 2.4, 0.62, 0.16, rgb(0xc98f47), yaw);
            box(out, x, y + 2.35, z, 1.9, 0.55, 0.16, rgb(0xb97f3c), yaw + 0.5);
            cylinder(out, x + 1.6, y + 0.8, z, 0.6, 1.6, rgb(0x8a5a33), 9);
          }
        } else { // sky garden
          if (roll < 0.36) {
            // Floating island: grass cap, rock cone, tree, waterfall.
            const r = 3 + rng() * 2.2;
            cylinder(out, x, y + 0.5, z, r, 1.0, rgb(pick([0x7ed491, 0x6cc47f, 0x8fe0a0])), 10);
            cone(out, x, y - 5.2, z, r * 0.88, 5.2, rgb(0x9a7b5f), 9);
            // flip illusion: cone point is up; add a tapered underside stack
            cylinder(out, x, y - 1.6, z, r * 0.72, 1.6, rgb(0x8a6a50), 9);
            cylinder(out, x, y - 3.2, z, r * 0.45, 1.8, rgb(0x7a5c42), 8);
            tree(x, y + 0.9, z, 0.62 + rng() * 0.3,
              [0xff9ecb, 0x7ed491, 0xb79bff, 0xffd23e]);
            if (rng() < 0.5) {
              // Waterfall sheet spilling off the edge.
              const wyaw = rng() * Math.PI * 2;
              const wx = x + Math.sin(wyaw) * r * 0.92, wz = z + Math.cos(wyaw) * r * 0.92;
              box(out, wx, y - 4.4, wz, 1.5, 9.5, 0.22, rgb(0xa8d8ff), wyaw);
              box(out, wx, y - 4.4, wz, 0.8, 9.5, 0.3, rgb(0xeaf7ff), wyaw);
              ellipsoid(out, wx, y - 9.4, wz, 1.7, 0.8, 1.7, rgb(0xffffff), 0, 5, 8);
            }
          } else if (roll < 0.58) {
            // Cloud puff cluster.
            ellipsoid(out, x, y + 1.4, z, 3.1, 1.5, 2.4, rgb(0xffffff), rng() * 3, 6, 9);
            ellipsoid(out, x + 2.4, y + 1.0, z + 0.6, 2.0, 1.15, 1.7, rgb(0xf2f8ff), rng() * 3, 5, 8);
            ellipsoid(out, x - 2.3, y + 0.9, z - 0.4, 1.8, 1.0, 1.5, rgb(0xeaf4ff), rng() * 3, 5, 8);
          } else if (roll < 0.8) {
            // Giant flower with petals.
            const petal = pick([0xff5d8f, 0xffd23e, 0x9b7bff, 0xff8c5a, 0x5ac8fa]);
            cylinder(out, x, y + 1.9, z, 0.3, 3.8, rgb(0x3d9970), 6);
            ellipsoid(out, x + 0.8, y + 1.6, z, 0.95, 0.28, 0.5, rgb(0x4ecb71), 0.6, 4, 7);
            for (let pet = 0; pet < 6; pet++) {
              const a = (pet / 6) * Math.PI * 2;
              ellipsoid(out, x + Math.sin(a) * 1.15, y + 4.05, z + Math.cos(a) * 1.15,
                0.78, 0.34, 0.78, rgb(petal), a, 4, 7);
            }
            ball(out, x, y + 4.25, z, 0.62, rgb(0xffe98a), 5, 8);
          } else {
            // Crystal cluster.
            const crystal = pick([0x9b7bff, 0x5ac8fa, 0xff9ecb, 0x7ef0d4]);
            cone(out, x, y, z, 0.95, 3.6 + rng() * 1.6, rgb(crystal), 6);
            cone(out, x + 1.1, y, z + 0.4, 0.62, 2.3, shade(rgb(crystal), 1.15), 6);
            cone(out, x - 0.95, y, z - 0.3, 0.5, 1.7, shade(rgb(crystal), 0.88), 6);
          }
        }
      }
    }

    // --- Landmarks --------------------------------------------------------
    if (kind === "harbor") {
      // Lighthouse with gallery, lamp room and keeper's cottage.
      cylinder(out, -6, 5.5, -6, 3.6, 11, rgb(0xf5f2ea), 14);
      cylinder(out, -6, 3.4, -6, 3.75, 2.8, rgb(0xe23b30), 14);
      cylinder(out, -6, 8.8, -6, 3.75, 2.8, rgb(0xe23b30), 14);
      cylinder(out, -6, 11.4, -6, 4.1, 0.7, rgb(0x22364f), 14);
      cylinder(out, -6, 12.9, -6, 2.3, 2.3, rgb(0x22364f), 10);
      ball(out, -6, 12.9, -6, 1.45, rgb(0xffe98a), 6, 10);
      cone(out, -6, 14.0, -6, 2.9, 2.7, rgb(0xe23b30), 12);
      box(out, 1.5, 1.9, -3, 6.5, 3.8, 5, rgb(0xf5f2ea), 0.4);
      wedge(out, 1.5, 3.8, -3, 7.1, 2.0, 5.6, rgb(0xa83a32), 0.4);
      // Two dock cranes with hanging containers.
      for (const [cx, cz, cyaw] of [[128, -38, -1.2], [-122, 52, 2.2]]) {
        const fx = Math.sin(cyaw), fz = Math.cos(cyaw);
        for (const [ox, oz] of [[-3.4, -3.4], [3.4, -3.4], [-3.4, 3.4], [3.4, 3.4]]) {
          tube(out, [cx + ox, -0.3, cz + oz], [cx + ox * 0.55, 17, cz + oz * 0.55],
            0.42, rgb(0xf07d18), 6);
        }
        tube(out, [cx, 17.4, cz], [cx + fx * 19, 19.5, cz + fz * 19], 0.55, rgb(0xf07d18), 6);
        tube(out, [cx, 17.4, cz], [cx - fx * 8, 18.6, cz - fz * 8], 0.5, rgb(0xd96a10), 6);
        box(out, cx - fx * 8.5, 16.6, cz - fz * 8.5, 3.4, 3.4, 3.4, rgb(0x3a4048), cyaw);
        const hx = cx + fx * 15.5, hz = cz + fz * 15.5;
        tube(out, [hx, 19.2, hz], [hx, 10.5, hz], 0.09, rgb(0x22262e), 4);
        box(out, hx, 8.8, hz, 3.1, 3, 7.2, rgb(0x2b6cb0), cyaw);
        box(out, cx, 18.3, cz, 3.6, 2.2, 3.6, rgb(0x22364f), cyaw);
        ball(out, cx, 20.2, cz, 0.5, rgb(0xff2a1a), 5, 7);
      }
      // Moored boats: hull, cabin, mast, sail, wake rings.
      for (const [bx, bz, byaw, hull] of [
        [150, 30, 0.7, 0xe23b30], [-148, -30, 2.4, 0x2b6cb0],
        [60, 152, 1.9, 0x27ae60], [-70, -150, -0.6, 0xf07d18],
        [168, -95, 1.2, 0x8e44ad],
      ]) {
        const fx = Math.sin(byaw), fz = Math.cos(byaw);
        wedge(out, bx, -1.5, bz, 4.6, 2.6, 13, rgb(hull), byaw + Math.PI);
        box(out, bx - fx * 1.5, 1.6, bz - fz * 1.5, 3.4, 2.0, 4.6, rgb(0xf5f2ea), byaw);
        box(out, bx - fx * 1.5, 2.85, bz - fz * 1.5, 3.7, 0.5, 5.0, rgb(0x22364f), byaw);
        cylinder(out, bx + fx * 2.2, 6.4, bz + fz * 2.2, 0.22, 11, rgb(0x8a5a33), 6);
        tri(out, [bx + fx * 2.2, 11.6, bz + fz * 2.2],
          [bx + fx * 2.2, 3.2, bz + fz * 2.2],
          [bx - fx * 3.4 + fz * 0.4, 3.4, bz - fz * 3.4 - fx * 0.4], rgb(0xffffff));
        tri(out, [bx + fx * 2.2, 11.6, bz + fz * 2.2],
          [bx + fx * 6.4, 3.4, bz + fz * 6.4],
          [bx + fx * 2.2, 3.2, bz + fz * 2.2], shade(rgb(hull), 1.25));
      }
      // Crowd stands + flag row along the start straight.
      const sStand = this.sampleAt(0.985);
      crowdStand(sStand.x - sStand.nx * (hw + 17), sStand.y,
        sStand.z - sStand.nz * (hw + 17), Math.atan2(sStand.nx, sStand.nz));
      const sStand2 = this.sampleAt(0.06);
      crowdStand(sStand2.x + sStand2.nx * (hw + 17), sStand2.y,
        sStand2.z + sStand2.nz * (hw + 17), Math.atan2(-sStand2.nx, -sStand2.nz));
      for (let i = 0; i < 7; i++) {
        const s = this.sampleAt(0.965 + i * 0.009);
        flagPole(s.x + s.nx * (hw + 8.6), s.y, s.z + s.nz * (hw + 8.6),
          Math.atan2(s.tx, s.tz), [0xff5d5d, 0xffd23e, 0x3e9bff, 0x4ecb71][i % 4]);
      }
    } else if (kind === "canyon") {
      // Tunnel: rock face over the road with a dark mouth and guide lights.
      const s = this.sampleAt(0.4);
      const yaw = Math.atan2(s.tx, s.tz);
      for (const sideSign of [-1, 1]) {
        const x = s.x + s.nx * sideSign * (hw + 4.2), z = s.z + s.nz * sideSign * (hw + 4.2);
        box(out, x, s.y + 5, z, 5.2, 10.5, 7, rgb(0xa85f32), yaw);
        box(out, x, s.y + 8.6, z, 5.6, 2.2, 7.4, rgb(0xc47a48), yaw);
        cone(out, x + s.nx * sideSign * 3.4, s.y, z + s.nz * sideSign * 3.4,
          3.4, 8.5, rgb(0xb4653a), 7);
      }
      box(out, s.x, s.y + 11.6, s.z, this.width + 13, 3.6, 7.4, rgb(0xb4653a), yaw);
      box(out, s.x, s.y + 14.2, s.z, this.width + 7, 1.8, 6.4, rgb(0xd98d55), yaw);
      box(out, s.x, s.y + 15.6, s.z, this.width * 0.5, 1.2, 5.2, rgb(0xe0a266), yaw);
      // Dark tunnel mouths front and back.
      for (const dir of [-1, 1]) {
        const fx = Math.sin(yaw) * dir, fz = Math.cos(yaw) * dir;
        box(out, s.x + fx * 3.75, s.y + 4.4, s.z + fz * 3.75,
          this.width + 2.5, 8.8, 0.4, rgb(0x1c1410), yaw);
        for (let li = -2; li <= 2; li++) {
          ball(out, s.x + fx * 4.0 + s.nx * li * 3.4, s.y + 8.6,
            s.z + fz * 4.0 + s.nz * li * 3.4, 0.42, rgb(0xffd23e), 5, 7);
        }
      }
      // Natural rock arch over the road at 72%.
      const sa = this.sampleAt(0.72);
      const ayaw = Math.atan2(sa.tx, sa.tz);
      for (const sideSign of [-1, 1]) {
        const x = sa.x + sa.nx * sideSign * (hw + 2.6), z = sa.z + sa.nz * sideSign * (hw + 2.6);
        cone(out, x, sa.y - 0.5, z, 3.1, 10.5, rgb(0xc47a48), 8);
      }
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI;
        const lat = Math.cos(a) * (hw + 2.6);
        ellipsoid(out, sa.x + sa.nx * lat, sa.y + 3.4 + Math.sin(a) * 7.6,
          sa.z + sa.nz * lat, 2.5, 1.7, 2.5,
          shade(rgb(0xc47a48), 0.92 + (i % 3) * 0.08), ayaw, 5, 8);
      }
      // Crowd stand + flags near the start, boulders in the infield.
      const sStand = this.sampleAt(0.99);
      crowdStand(sStand.x - sStand.nx * (hw + 17), sStand.y,
        sStand.z - sStand.nz * (hw + 17), Math.atan2(sStand.nx, sStand.nz));
      for (let i = 0; i < 6; i++) {
        const sf = this.sampleAt(0.955 + i * 0.01);
        flagPole(sf.x + sf.nx * (hw + 8.6), sf.y, sf.z + sf.nz * (hw + 8.6),
          Math.atan2(sf.tx, sf.tz), [0xf07d18, 0xffd23e, 0xe23b30][i % 3]);
      }
      for (const [bx, bz, bs] of [[-14, 18, 5], [18, -22, 6.5], [0, 34, 4.2], [-30, -8, 5.6]]) {
        ellipsoid(out, bx, bs * 0.32, bz, bs, bs * 0.62, bs * 0.8,
          rgb(pick([0xb4653a, 0xc47a48, 0x9a6a48])), rng() * 3, 6, 9);
      }
    } else {
      // Rainbow ring gate over the start straight, with cloud bases.
      const s = this.sampleAt(0.03);
      const cols = [0xff5d5d, 0xffa53e, 0xffd23e, 0x4ecb71, 0x3e9bff, 0x9b7bff];
      for (let ringI = 0; ringI < 2; ringI++) {
        for (let i = 0; i < 16; i++) {
          const a = (i / 15) * Math.PI;
          const lat = Math.cos(a) * (hw + 3.6 + ringI * 1.15);
          const x = s.x + s.nx * lat, z = s.z + s.nz * lat;
          ball(out, x, s.y + Math.sin(a) * (11 + ringI * 1.15), z, 1.3,
            rgb(cols[(i + ringI * 2) % cols.length]), 5, 8);
        }
      }
      for (const sideSign of [-1, 1]) {
        const x = s.x + s.nx * sideSign * (hw + 4), z = s.z + s.nz * sideSign * (hw + 4);
        ellipsoid(out, x, s.y + 0.6, z, 3.4, 1.6, 2.8, rgb(0xffffff), 0, 6, 9);
        ellipsoid(out, x + 2.2, s.y + 0.3, z + 0.8, 2.2, 1.2, 1.9, rgb(0xf2f8ff), 0, 5, 8);
      }
      // Big garden island in the infield: tree, flowers, waterfall.
      cylinder(out, -4, 6.5, 2, 17, 2.2, rgb(0x7ed491), 14);
      cylinder(out, -4, 2.5, 2, 12.5, 6, rgb(0x9a7b5f), 12);
      cylinder(out, -4, -2.5, 2, 7.5, 5, rgb(0x8a6a50), 10);
      cone(out, -4, -11, 2, 5.5, 7, rgb(0x7a5c42), 9);
      tree(-8, 7.6, -2, 1.7, [0xff9ecb, 0xffb7d9, 0x7ed491]);
      tree(3, 7.6, 7, 1.25, [0xb79bff, 0x7ed491, 0xffd23e]);
      tree(-1, 7.6, -8, 1.05, [0x7ed491, 0xff9ecb]);
      for (let i = 0; i < 26; i++) {
        const a = rng() * Math.PI * 2, r = 3 + rng() * 12.5;
        ball(out, -4 + Math.sin(a) * r, 8.05, 2 + Math.cos(a) * r, 0.55,
          rgb(pick([0xff5d8f, 0xffd23e, 0x9b7bff, 0xffffff, 0xff8c5a])), 4, 7);
      }
      box(out, 11.5, 0.5, 6, 2.6, 15, 0.3, rgb(0xa8d8ff), 0.5);
      box(out, 11.5, 0.5, 6, 1.4, 15, 0.4, rgb(0xeaf7ff), 0.5);
      ellipsoid(out, 11.5, -7.6, 6, 3.0, 1.3, 3.0, rgb(0xffffff), 0, 5, 8);
      const sStand = this.sampleAt(0.985);
      crowdStand(sStand.x - sStand.nx * (hw + 17), sStand.y,
        sStand.z - sStand.nz * (hw + 17), Math.atan2(sStand.nx, sStand.nz));
    }
    // Distant hills / mesas / islands silhouettes, layered for depth.
    const rng2 = makeRng(4242);
    for (let layer = 0; layer < 2; layer++) {
      for (let i = 0; i < 15; i++) {
        const a = (i / 15) * Math.PI * 2 + rng2() * 0.24 + layer * 0.21;
        const r = 262 + layer * 85 + rng2() * 55;
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        const baseY = kind === "sky" ? -20 - layer * 7 : -2;
        const h = (19 + rng2() * 19) * (layer ? 1.35 : 1);
        const baseCol = kind === "canyon" ? rgb(0xb4653a)
          : shade(rgb(this.palette.ground), 0.8);
        if (kind === "canyon") {
          box(out, x, baseY + h / 2, z, 66 + rng2() * 40, h, 46 + rng2() * 26,
            shade(baseCol, 0.9 - layer * 0.12), a);
          box(out, x, baseY + h + 2.2, z, 50 + rng2() * 30, 4.4, 36,
            shade(baseCol, 1.02 - layer * 0.12), a);
        } else if (kind === "sky") {
          ellipsoid(out, x, baseY + h * 0.55, z, 42 + rng2() * 24, h * 0.42,
            34 + rng2() * 18, shade(rgb(0xffffff), 0.97 - layer * 0.05), a, 6, 10);
          cone(out, x, baseY - 4, z, 30 + rng2() * 16, h * 0.8,
            shade(rgb(0x9a7b5f), 0.92 - layer * 0.1), 8);
        } else {
          cone(out, x, baseY, z, 58 + rng2() * 36, h,
            shade(baseCol, 0.92 - layer * 0.13), 8);
          cone(out, x + 26, baseY, z + 12, 34 + rng2() * 20, h * 0.66,
            shade(baseCol, 1.0 - layer * 0.13), 8);
        }
      }
    }
  }
}
