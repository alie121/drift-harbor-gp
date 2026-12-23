// geometry.js — static track geometry: ground, road ribbon, kerbs, guardrails,
// start gantry and boost pads, built once from the spline samples.
import { clamp, lerp, makeRng } from "../engine/math.js";
import {
  box, cone, cylinder, ball, ellipsoid, tube, wedge, torus, quad, tri, rgb, shade,
} from "../engine/mesh.js";
import { TRACK_SAMPLES } from "./checkpoints.js";
import { buildTrackProps } from "./scenery.js";

export function buildTrackGeometry(track) {
  const out = [];
  const pal = track.palette;
  const kind = track.def.props;
  const rng = makeRng(track.id.length * 7919 + 13);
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
      // Broad radius tonal bands: the far-scale texture layer that
      // still reads where chequer and speckle have dissolved.
      const rad = Math.hypot(cx, cz);
      c = shade(c, 1 + Math.sin(rad / 34) * 0.055 + (rad > 150 ? 0.05 : 0));
      const y = kind === "sky" ? -26 : -0.35;
      quad(out, [gx, y, gz], [gx, y, gz + step], [gx + step, y, gz + step], [gx + step, y, gz], c);
      // Large worn patch spanning neighbouring cells: broad tonal bands
      // that still read at mid distance where fine speckle has vanished.
      if (rng() < 0.17) {
        const pw = step * (1.5 + rng() * 1.3);
        const px = cx + (rng() - 0.5) * step, pz = cz + (rng() - 0.5) * step;
        quad(out, [px - pw / 2, y + 0.02, pz - pw / 2], [px - pw / 2, y + 0.02, pz + pw / 2],
          [px + pw / 2, y + 0.02, pz + pw / 2], [px + pw / 2, y + 0.02, pz - pw / 2],
          shade(c, rng() < 0.5 ? 0.87 : 1.11));
      }
      // Inner worn patch + speckle so grass/sand reads textured up close.
      const inset = 1.6 + rng() * 2.4;
      quad(out, [gx + inset, y + 0.03, gz + inset], [gx + inset, y + 0.03, gz + step - inset],
        [gx + step - inset, y + 0.03, gz + step - inset],
        [gx + step - inset, y + 0.03, gz + inset], shade(c, 0.9 + rng() * 0.22));
      if (rng() < 0.26) {
        const sx = gx + 2 + rng() * 8, sz = gz + 2 + rng() * 8;
        quad(out, [sx, y + 0.05, sz], [sx, y + 0.05, sz + 1.7],
          [sx + 1.7, y + 0.05, sz + 1.7], [sx + 1.7, y + 0.05, sz],
          shade(c, 0.82 + rng() * 0.3));
      }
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
  if (kind === "harbor") {
    // Sun-glitter path on the water: bright streaks aligned with the
    // sun azimuth so the sea reflects instead of sitting flat.
    const sunA = Math.atan2(pal.sun[0], pal.sun[2]);
    for (let i = 0; i < 60; i++) {
      const r = 232 + rng() * 330;
      const a = sunA + (rng() - 0.5) * 0.55;
      const gx = Math.sin(a) * r, gz = Math.cos(a) * r;
      box(out, gx, -1.32, gz, 4 + rng() * 9, 0.18, 0.8,
        shade(rgb(0xd8f6ff), 0.8 + rng() * 0.45), a + Math.PI / 2);
    }
    // Darker deep-water patches for value contrast against the glitter.
    for (let i = 0; i < 26; i++) {
      const a = rng() * Math.PI * 2, r = 240 + rng() * 300;
      box(out, Math.sin(a) * r, -1.45, Math.cos(a) * r,
        16 + rng() * 26, 0.16, 6 + rng() * 9, shade(rgb(pal.water), 0.72), a);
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
  const hw = track.width / 2;
  const edge = (s, lat, dy = 0) => [s.x + s.nx * lat, s.y + dy, s.z + s.nz * lat];
  const apron = kind === "canyon" ? rgb(0xc98f47) : kind === "sky" ? rgb(0x74cf96) : rgb(0x8a7a5c);
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const a = track.samples[i], b = track.samples[(i + 1) % TRACK_SAMPLES];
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
    // Polished centre sheen: a lighter worn band down the crown that
    // catches the eye along the road's vanishing line.
    quad(out, edge(a, -hw * 0.10, 0.118), edge(b, -hw * 0.10, 0.118),
      edge(b, hw * 0.10, 0.118), edge(a, hw * 0.10, 0.118),
      shade(road, 1.13 * noise));
    // Gravel / grass apron in three value bands: dark contact AO at
    // the kerb base grading out to sunlit apron at the barrier, so
    // the road edge has a shadow line instead of a hard colour cut.
    for (const sideSign of [-1, 1]) {
      const apronBands = [
        [hw + 1.35, hw + 2.1, 0.58],
        [hw + 2.1, hw + 4.2, 0.86],
        [hw + 4.2, hw + 6.5, 1.06],
      ];
      for (const [l0, l1, f] of apronBands) {
        quad(out, edge(a, sideSign * l1, -0.06), edge(b, sideSign * l1, -0.06),
          edge(b, sideSign * l0, 0.0), edge(a, sideSign * l0, 0.0),
          shade(apron, f * (0.92 + rng() * 0.14)));
      }
      // Guardrail shadow strip raking across the apron.
      if (i % 2 === 0) {
        quad(out, edge(a, sideSign * (hw + 4.6), -0.03),
          edge(b, sideSign * (hw + 4.6), -0.03),
          edge(b, sideSign * (hw + 6.1), -0.03),
          edge(a, sideSign * (hw + 6.1), -0.03), shade(apron, 0.66));
      }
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
    // Aggregate speckle and tar seams worn into the asphalt.
    if (i % 4 === 0) {
      const lat = (rng() * 2 - 1) * (hw - 1.2);
      const p = edge(a, lat, 0.125);
      box(out, p[0], p[1], p[2], 0.85, 0.045, 0.6,
        shade(road, 0.72 + rng() * 0.55), Math.atan2(a.tx, a.tz) + rng() * 0.6);
    }
    if (i % 24 === 0) {
      quad(out, edge(a, -hw, 0.12), edge(b, -hw, 0.12), edge(b, hw, 0.12),
        edge(a, hw, 0.12), shade(road, 0.68));
    }
    // Broad worn band across one half of the road, ~10 m long: a large
    // tonal patch that keeps the asphalt textured at mid distance.
    if (i % 36 === 0) {
      const b2 = track.samples[(i + 10) % TRACK_SAMPLES];
      const half = Math.floor(i / 36) % 2 === 0 ? [-hw, 0] : [0, hw];
      quad(out, edge(a, half[0], 0.112), edge(b2, half[0], 0.112),
        edge(b2, half[1], 0.112), edge(a, half[1], 0.112),
        shade(road, Math.floor(i / 36) % 4 < 2 ? 1.09 : 0.92));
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
  const s0 = track.samples[0];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 8; c++) {
      const lat0 = -hw + (c / 8) * track.width, lat1 = -hw + ((c + 1) / 8) * track.width;
      const a = track.samples[(r * 2) % TRACK_SAMPLES], b = track.samples[(r * 2 + 2) % TRACK_SAMPLES];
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
  box(out, gp[0], gp[1], gp[2], track.width + 7, 2.3, 0.7, rgb(0xffd23e), gantryYaw);
  // Chequer strip across the banner face.
  const bannerCols = 14;
  for (let c = 0; c < bannerCols; c++) {
    const lat = -hw - 2.6 + (c + 0.5) * ((track.width + 5.2) / bannerCols);
    const p = edge(s0, lat, 9.5);
    const fx = Math.sin(gantryYaw), fz = Math.cos(gantryYaw);
    box(out, p[0] - fx * 0.42, p[1], p[2] - fz * 0.42,
      (track.width + 5.2) / bannerCols * 0.92, 1.15, 0.12,
      c % 2 ? rgb(0x14181f) : rgb(0xf8f8f8), gantryYaw);
  }
  box(out, gp[0], gp[1] - 1.45, gp[2], track.width + 5, 0.5, 0.6, rgb(0x22364f), gantryYaw);
  // Start-light housings; the lamps themselves are dynamic (effects.js)
  // so they follow the countdown instead of showing red and green at once.
  [-2.4, -1.2, 0, 1.2, 2.4].forEach((lat, i) => {
    const p = edge(s0, lat, 8.05);
    const fx = Math.sin(gantryYaw), fz = Math.cos(gantryYaw);
    ball(out, p[0] - fx * 0.45, p[1], p[2] - fz * 0.45, 0.42,
      rgb(0x1a222e), 6, 9);
  });
  // Pennant flags fluttering along the gantry top (static triangles).
  const flagCols = [0xff5d5d, 0xffd23e, 0x3e9bff, 0x4ecb71, 0xff5d8f];
  for (let c = 0; c < 11; c++) {
    const lat = -hw - 2 + c * ((track.width + 4) / 10);
    const p = edge(s0, lat, 10.65);
    const fx = Math.sin(gantryYaw), fz = Math.cos(gantryYaw);
    tri(out, [p[0], p[1] + 0.85, p[2]], [p[0], p[1], p[2]],
      [p[0] - fx * 1.5 + fz * 0.35, p[1] + 0.45, p[2] - fz * 1.5 - fx * 0.35],
      rgb(flagCols[c % flagCols.length]));
  }
  // Boost pads: dark slab, cyan frame, and three bold chevrons pointing
  // down-track. The chevrons are real geometry in near-white/yellow on
  // the dark pad so the pad reads as "boost" even at thumbnail size,
  // instead of a plain teal slab.
  for (const pad of track.boostPads) {
    box(out, pad.x, pad.y + 0.12, pad.z, 5.8, 0.2, 6.8, rgb(0x123a4a), pad.heading);
    box(out, pad.x, pad.y + 0.2, pad.z, 5.2, 0.1, 6.2, rgb(0x18c8e8), pad.heading);
    box(out, pad.x, pad.y + 0.24, pad.z, 4.4, 0.08, 5.4, rgb(0x0a2230), pad.heading);
    const fx = Math.sin(pad.heading), fz = Math.cos(pad.heading);
    const chevCols = [rgb(0xeaffff), rgb(0xffd23e), rgb(0xeaffff)];
    [-2.0, 0, 2.0].forEach((along, row) => {
      for (const side of [-1, 1]) {
        // Each chevron arm: a fat bar angled back from the centre tip.
        const cx = pad.x + fx * (along - 0.55) + fz * side * 1.2;
        const cz = pad.z + fz * (along - 0.55) - fx * side * 1.2;
        box(out, cx, pad.y + 0.36, cz, 0.82, 0.12, 3.0, chevCols[row],
          pad.heading + side * 0.72);
      }
    });
  }
  // Dirt shortcut ribbon.
  if (track.shortcut) {
    const sc = track.shortcut;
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
  if (track.ramp) {
    const r = track.ramp;
    const yaw = Math.atan2(r.tx, r.tz);
    box(out, r.x, r.y + 0.55, r.z, track.width * 0.8, 0.35, 7, rgb(0xff8c1a), yaw, -0.24);
    box(out, r.x, r.y + 0.9, r.z, track.width * 0.8, 0.16, 1.4, rgb(0xffffff), yaw, -0.24);
  }
  buildTrackProps(track, out, rng);
  return out;
}

/**
 * Living scenery per track, all procedural: harbor cranes, boats, docks,
 * warehouses and crowds; canyon strata mesas, arches and a lit tunnel;
 * sky-garden floating islands, waterfalls and flower drifts. Animated
 * life (clouds, birds, boats, balloons, tumbleweed) is drawn in main.js.
 */
