// checkpoints.js — spline sampling, nearest-sample and ground queries, grid
// slots and checkpoint lookup for a Track.
import { clamp, lerp } from "../engine/math.js";

export const TRACK_SAMPLES = 288;

export function catmullRomPoint(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [0, 1, 2].map((i) =>
    0.5 * ((2 * p1[i]) + (-p0[i] + p2[i]) * t +
      (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 +
      (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3));
}

export function sampleAtTrack(track, frac) {
  const i = ((Math.floor(frac * TRACK_SAMPLES) % TRACK_SAMPLES) + TRACK_SAMPLES) % TRACK_SAMPLES;
  return track.samples[i];
}

/** Nearest sample index, searching a window around the kart's last index. */
export function nearestTrackIndex(track, x, z, hint = 0, wide = false) {
  let best = hint, bestD = Infinity;
  const range = wide ? TRACK_SAMPLES : 44;
  for (let k = -range; k <= range; k++) {
    const i = ((hint + k) % TRACK_SAMPLES + TRACK_SAMPLES) % TRACK_SAMPLES;
    const s = track.samples[i];
    const d = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d < bestD) { bestD = d; best = i; }
    if (wide && k >= 0) break;
  }
  if (wide) {
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const s = track.samples[i];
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
export function groundAtTrack(track, x, z, hint) {
  const idx = nearestTrackIndex(track, x, z, hint);
  const s = track.samples[idx];
  const lat = (x - s.x) * s.nx + (z - s.z) * s.nz;
  let y = s.y;
  let onRoad = Math.abs(lat) <= track.width / 2;
  if (!onRoad && track.shortcut) {
    const sc = track.shortcut;
    const abx = sc.bx - sc.ax, abz = sc.bz - sc.az;
    const t = clamp(((x - sc.ax) * abx + (z - sc.az) * abz) / (abx * abx + abz * abz), 0, 1);
    const px = sc.ax + abx * t, pz = sc.az + abz * t;
    if (Math.hypot(x - px, z - pz) <= sc.width / 2) {
      onRoad = true;
      y = lerp(sc.ay, sc.by, t);
    }
  }
  const frac = idx / TRACK_SAMPLES;
  const rough = !!(track.def.roughZone && frac >= track.def.roughZone.from && frac <= track.def.roughZone.to);
  return { idx, lat, y, onRoad, rough, sample: s };
}

/** Ten staggered grid slots behind the start line. */
export function gridSlotAt(track, i) {
  const back = 7 + Math.floor(i / 3) * 6.5;
  const idx = ((TRACK_SAMPLES - Math.round(back / track.length * TRACK_SAMPLES)) % TRACK_SAMPLES + TRACK_SAMPLES) % TRACK_SAMPLES;
  const s = track.samples[idx];
  const lat = [-0.3, 0, 0.3][i % 3] * track.width;
  return {
    x: s.x + s.nx * lat, z: s.z + s.nz * lat, y: s.y,
    heading: Math.atan2(s.tx, s.tz), sampleIdx: idx,
  };
}

export function checkpointOfIndex(track, idx) {
  return Math.floor((idx / TRACK_SAMPLES) * track.checkpointCount) % track.checkpointCount;
}

/** Build all static geometry: ground, road ribbon, kerbs, walls, props. */
/** Build all static geometry: ground, road ribbon, kerbs, rails, props. */
