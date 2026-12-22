// mesh.js — procedural geometry builders. Every builder appends triangles to a plain
// number array as pos3 normal3 colour3, flat shaded, vertex colours only.
import { v3 } from "./math.js";

/** Convert a 0xRRGGBB number to an [r,g,b] triple in 0..1. */
export function rgb(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}
/** Darken/lighten a colour triple by a factor. */
export function shade(c, f) {
  return [Math.min(1, c[0] * f), Math.min(1, c[1] * f), Math.min(1, c[2] * f)];
}

/** Push one triangle with a computed flat normal. */
export function tri(out, a, b, c, color) {
  const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
  for (const p of [a, b, c]) out.push(p[0], p[1], p[2], n[0], n[1], n[2], color[0], color[1], color[2]);
}
/** Push a quad (two triangles), corners in order. */
export function quad(out, a, b, c, d, color) {
  tri(out, a, b, c, color);
  tri(out, a, c, d, color);
}

/** Rotate a local point by yaw (Y), pitch (X) and roll (Z), then translate. */
function place(p, cx, cy, cz, yaw, pitch, roll) {
  let [x, y, z] = p;
  if (roll) {
    const c = Math.cos(roll), s = Math.sin(roll);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  if (pitch) {
    const c = Math.cos(pitch), s = Math.sin(pitch);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (yaw) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  return [x + cx, y + cy, z + cz];
}

/**
 * Axis box centred at (cx,cy,cz) with full sizes (sx,sy,sz), rotated by yaw/pitch/roll.
 * Forward is +Z in local space, so a kart heading h uses yaw = h.
 */
export function box(out, cx, cy, cz, sx, sy, sz, color, yaw = 0, pitch = 0, roll = 0) {
  const x = sx / 2, y = sy / 2, z = sz / 2;
  const P = (px, py, pz) => place([px, py, pz], cx, cy, cz, yaw, pitch, roll);
  const top = shade(color, 1.12), side = color, dark = shade(color, 0.78);
  quad(out, P(-x, y, -z), P(x, y, -z), P(x, y, z), P(-x, y, z), top);          // top
  quad(out, P(-x, -y, z), P(x, -y, z), P(x, -y, -z), P(-x, -y, -z), dark);    // bottom
  quad(out, P(-x, -y, z), P(-x, y, z), P(x, y, z), P(x, -y, z), side);        // front +Z
  quad(out, P(x, -y, -z), P(x, y, -z), P(-x, y, -z), P(-x, -y, -z), dark);    // back
  quad(out, P(x, -y, z), P(x, y, z), P(x, y, -z), P(x, -y, -z), shade(color, 0.92)); // right
  quad(out, P(-x, -y, -z), P(-x, y, -z), P(-x, y, z), P(-x, -y, z), shade(color, 0.86)); // left
}

/** Vertical cylinder (wheels use a yaw-rotated one via cylinderZ). */
export function cylinder(out, cx, cy, cz, radius, height, color, sides = 10) {
  const y0 = cy - height / 2, y1 = cy + height / 2;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    const p = (a, y) => [cx + Math.sin(a) * radius, y, cz + Math.cos(a) * radius];
    quad(out, p(a0, y0), p(a0, y1), p(a1, y1), p(a1, y0), shade(color, i % 2 ? 0.94 : 1));
    tri(out, [cx, y1, cz], p(a1, y1), p(a0, y1), shade(color, 1.1));
  }
}

/** Wheel: a short cylinder whose axle points along local X, rotated by yaw. */
export function wheel(out, cx, cy, cz, radius, width, color, hubColor, yaw, spin = 0) {
  const sides = 12;
  const P = (px, py, pz) => place([px, py, pz], cx, cy, cz, yaw, 0, 0);
  for (let i = 0; i < sides; i++) {
    const a0 = spin + (i / sides) * Math.PI * 2, a1 = spin + ((i + 1) / sides) * Math.PI * 2;
    const q = (a, x) => P(x, Math.sin(a) * radius, Math.cos(a) * radius);
    quad(out, q(a0, -width / 2), q(a1, -width / 2), q(a1, width / 2), q(a0, width / 2),
      shade(color, i % 2 ? 0.9 : 1.05));
    tri(out, P(width / 2, 0, 0), q(a0, width / 2), q(a1, width / 2), hubColor);
    tri(out, P(-width / 2, 0, 0), q(a1, -width / 2), q(a0, -width / 2), hubColor);
  }
}

/** Cone (trees, buoys, missile nose). */
export function cone(out, cx, cy, cz, radius, height, color, sides = 9) {
  const apex = [cx, cy + height, cz];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    const p = (a) => [cx + Math.sin(a) * radius, cy, cz + Math.cos(a) * radius];
    tri(out, p(a0), apex, p(a1), shade(color, i % 2 ? 0.9 : 1.05));
  }
}

/** Flat disc on the ground (blob shadows, boost pads, oil slicks). */
export function disc(out, cx, cy, cz, radius, color, sides = 14) {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    tri(out, [cx, cy, cz],
      [cx + Math.sin(a1) * radius, cy, cz + Math.cos(a1) * radius],
      [cx + Math.sin(a0) * radius, cy, cz + Math.cos(a0) * radius], color);
  }
}

/** Ring flat on the ground (shockwaves, shield base). */
export function ring(out, cx, cy, cz, rInner, rOuter, color, sides = 20) {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    const p = (a, r) => [cx + Math.sin(a) * r, cy, cz + Math.cos(a) * r];
    quad(out, p(a0, rInner), p(a1, rInner), p(a1, rOuter), p(a0, rOuter), color);
  }
}

/** Sphere-ish ball (driver helmet, item orb) from latitude bands. */
export function ball(out, cx, cy, cz, radius, color, bands = 6, sides = 10) {
  const pt = (lat, lon) => [
    cx + Math.cos(lat) * Math.sin(lon) * radius,
    cy + Math.sin(lat) * radius,
    cz + Math.cos(lat) * Math.cos(lon) * radius,
  ];
  for (let b = 0; b < bands; b++) {
    const lat0 = -Math.PI / 2 + (b / bands) * Math.PI;
    const lat1 = -Math.PI / 2 + ((b + 1) / bands) * Math.PI;
    for (let i = 0; i < sides; i++) {
      const lon0 = (i / sides) * Math.PI * 2, lon1 = ((i + 1) / sides) * Math.PI * 2;
      quad(out, pt(lat0, lon0), pt(lat1, lon0), pt(lat1, lon1), pt(lat0, lon1),
        shade(color, b % 2 ? 0.95 : 1.05));
    }
  }
}
