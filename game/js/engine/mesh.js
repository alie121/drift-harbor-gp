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

/** Wheel: treaded tyre, dark sidewalls, spoked hub that visibly spins. */
export function wheel(out, cx, cy, cz, radius, width, color, hubColor, yaw, spin = 0) {
  const sides = 14;
  const P = (px, py, pz) => place([px, py, pz], cx, cy, cz, yaw, 0, 0);
  const sidewall = shade(color, 0.72);
  for (let i = 0; i < sides; i++) {
    const a0 = spin + (i / sides) * Math.PI * 2, a1 = spin + ((i + 1) / sides) * Math.PI * 2;
    const q = (a, x, r = radius) => P(x, Math.sin(a) * r, Math.cos(a) * r);
    // Tread band with alternating blocks so rotation reads at speed.
    quad(out, q(a0, -width / 2), q(a1, -width / 2), q(a1, width / 2), q(a0, width / 2),
      shade(color, i % 2 ? 0.82 : 1.18));
    // Sidewalls slope in to the rim.
    quad(out, q(a0, width / 2), q(a1, width / 2), q(a1, width / 2 + 0.03, radius * 0.62),
      q(a0, width / 2 + 0.03, radius * 0.62), sidewall);
    quad(out, q(a1, -width / 2), q(a0, -width / 2), q(a0, -width / 2 - 0.03, radius * 0.62),
      q(a1, -width / 2 - 0.03, radius * 0.62), sidewall);
    tri(out, P(width / 2 + 0.03, 0, 0), q(a0, width / 2 + 0.03, radius * 0.62),
      q(a1, width / 2 + 0.03, radius * 0.62), shade(hubColor, 0.55));
    tri(out, P(-width / 2 - 0.03, 0, 0), q(a1, -width / 2 - 0.03, radius * 0.62),
      q(a0, -width / 2 - 0.03, radius * 0.62), shade(hubColor, 0.55));
  }
  // Three bright spokes per face, turning with the wheel.
  for (const face of [1, -1]) {
    const x = face * (width / 2 + 0.055);
    for (let s = 0; s < 3; s++) {
      const a = spin + (s / 3) * Math.PI * 2;
      const dirY = Math.sin(a), dirZ = Math.cos(a);
      const perY = Math.cos(a), perZ = -Math.sin(a);
      const w = radius * 0.16;
      quad(out,
        P(x, perY * w, perZ * w),
        P(x, dirY * radius * 0.6 + perY * w, dirZ * radius * 0.6 + perZ * w),
        P(x, dirY * radius * 0.6 - perY * w, dirZ * radius * 0.6 - perZ * w),
        P(x, -perY * w, -perZ * w), hubColor);
    }
    // Centre cap.
    const cap = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      cap.push(P(x + face * 0.02, Math.sin(a) * radius * 0.2, Math.cos(a) * radius * 0.2));
    }
    for (let i = 0; i < 8; i++) {
      tri(out, P(x + face * 0.02, 0, 0), cap[i], cap[(i + 1) % 8], shade(hubColor, 1.15));
    }
  }
}

/** Tube between two points (arms, roll bars, crane booms, flag poles). */
export function tube(out, a, b, radius, color, sides = 7) {
  const axis = v3.norm(v3.sub(b, a));
  const helper = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = v3.norm(v3.cross(axis, helper));
  const v = v3.cross(axis, u);
  const ring = (c) => {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      pts.push([
        c[0] + (u[0] * Math.cos(t) + v[0] * Math.sin(t)) * radius,
        c[1] + (u[1] * Math.cos(t) + v[1] * Math.sin(t)) * radius,
        c[2] + (u[2] * Math.cos(t) + v[2] * Math.sin(t)) * radius,
      ]);
    }
    return pts;
  };
  const ra = ring(a), rb = ring(b);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    quad(out, ra[i], rb[i], rb[j], ra[j], shade(color, i % 2 ? 0.92 : 1.05));
  }
}

/** Ellipsoid (clouds, canopies, balloons, hulls) with yaw. */
export function ellipsoid(out, cx, cy, cz, rx, ry, rz, color, yaw = 0, bands = 6, sides = 10) {
  const pt = (lat, lon) => {
    const lx = Math.cos(lat) * Math.sin(lon) * rx;
    const ly = Math.sin(lat) * ry;
    const lz = Math.cos(lat) * Math.cos(lon) * rz;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return [cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c];
  };
  for (let b = 0; b < bands; b++) {
    const lat0 = -Math.PI / 2 + (b / bands) * Math.PI;
    const lat1 = -Math.PI / 2 + ((b + 1) / bands) * Math.PI;
    for (let i = 0; i < sides; i++) {
      const lon0 = (i / sides) * Math.PI * 2, lon1 = ((i + 1) / sides) * Math.PI * 2;
      // Unclamped band shading: cloud colours above 1 (emissive vapour)
      // must survive, where shade() would clamp them back to grey.
      const bf = b % 2 ? 0.95 : 1.05;
      quad(out, pt(lat0, lon0), pt(lat1, lon0), pt(lat1, lon1), pt(lat0, lon1),
        [color[0] * bf, color[1] * bf, color[2] * bf]);
    }
  }
}

/** Wedge ramp: full height at back (-Z), sloping to the ground at front (+Z). */
export function wedge(out, cx, cy, cz, sx, sy, sz, color, yaw = 0) {
  const x = sx / 2, z = sz / 2;
  const P = (px, py, pz) => place([px, py, pz], cx, cy, cz, yaw, 0, 0);
  quad(out, P(-x, sy, -z), P(x, sy, -z), P(x, 0, z), P(-x, 0, z), shade(color, 1.1)); // slope
  quad(out, P(x, 0, -z), P(-x, 0, -z), P(-x, sy, -z), P(x, sy, -z), shade(color, 0.8)); // back
  tri(out, P(-x, 0, -z), P(-x, 0, z), P(-x, sy, -z), shade(color, 0.9));
  tri(out, P(x, 0, z), P(x, 0, -z), P(x, sy, -z), shade(color, 0.95));
  quad(out, P(-x, 0, z), P(x, 0, z), P(x, 0, -z), P(-x, 0, -z), shade(color, 0.7));
}

/** Flat ellipse on the ground (soft blob shadows). */
export function ellipse(out, cx, cy, cz, rx, rz, color, yaw = 0, sides = 16) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const pt = (a) => {
    const lx = Math.sin(a) * rx, lz = Math.cos(a) * rz;
    return [cx + lx * c + lz * s, cy, cz - lx * s + lz * c];
  };
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    tri(out, [cx, cy, cz], pt(a1), pt(a0), color);
  }
}

/** Upright spinning coin: gold disc with a bright rim and star centre. */
export function coin(out, cx, cy, cz, radius, spin, color, rimColor) {
  const sides = 14, thick = radius * 0.22;
  const fx = Math.sin(spin), fz = Math.cos(spin);       // face normal
  const rx = fz, rz = -fx;                              // in-plane right
  const pt = (a, d, r = radius) => [
    cx + rx * Math.sin(a) * r + fx * d,
    cy + Math.cos(a) * r,
    cz + rz * Math.sin(a) * r + fz * d,
  ];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    quad(out, pt(a0, -thick), pt(a1, -thick), pt(a1, thick), pt(a0, thick),
      shade(rimColor, i % 2 ? 0.9 : 1.1));
    tri(out, [cx + fx * thick, cy, cz + fz * thick], pt(a0, thick), pt(a1, thick), color);
    tri(out, [cx - fx * thick, cy, cz - fz * thick], pt(a1, -thick), pt(a0, -thick),
      shade(color, 0.92));
  }
  // Raised inner ring on both faces.
  for (const d of [thick + 0.012, -thick - 0.012]) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      quad(out, pt(a0, d, radius * 0.62), pt(a1, d, radius * 0.62),
        pt(a1, d, radius * 0.8), pt(a0, d, radius * 0.8), rimColor);
    }
  }
}

/** Five-point star prism facing local +Z (star power, decorations). */
export function star(out, cx, cy, cz, radius, depth, color, yaw = 0, roll = 0) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = roll + (i / 10) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? radius * 0.48 : radius;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const P = (p, d) => place([p[0], p[1], d], cx, cy, cz, yaw, 0, 0);
  for (let i = 0; i < 10; i++) {
    const j = (i + 1) % 10;
    tri(out, P([0, 0], depth / 2), P(pts[i], depth / 2), P(pts[j], depth / 2),
      shade(color, 1.12));
    tri(out, P([0, 0], -depth / 2), P(pts[j], -depth / 2), P(pts[i], -depth / 2),
      shade(color, 0.9));
    quad(out, P(pts[i], -depth / 2), P(pts[j], -depth / 2), P(pts[j], depth / 2),
      P(pts[i], depth / 2), color);
  }
}

/** Torus ring of tube segments (steering wheel, life rings). */
export function torus(out, cx, cy, cz, radius, tubeR, color, yaw = 0, pitch = 0, segs = 12) {
  const ringPt = (a) => place(
    [Math.cos(a) * radius, Math.sin(a) * radius, 0], cx, cy, cz, yaw, pitch, 0);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    tube(out, ringPt(a0), ringPt(a1), tubeR, shade(color, i % 2 ? 0.94 : 1.05), 6);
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
    quad(out, p(a0, rInner), p(a0, rOuter), p(a1, rOuter), p(a1, rInner), color);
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
