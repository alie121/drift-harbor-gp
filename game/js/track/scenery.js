// scenery.js — track props and living scenery: harbor cranes and lighthouse,
// canyon mesas and tunnel, sky-garden islands, trees, crowds and flags.
import { clamp, lerp, makeRng } from "../engine/math.js";
import {
  box, cone, cylinder, ball, ellipsoid, tube, wedge, torus, quad, tri, ellipse, ring, disc, rgb, shade,
} from "../engine/mesh.js";
import { TRACK_SAMPLES } from "./checkpoints.js";

export function buildTrackProps(track, out, rng) {
  const kind = track.def.props;
  const hw = track.width / 2;
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  // Soft two-layer blob shadow grounding a prop, offset away from the sun
  // like the kart contact shadow; colour is the track ground darkened.
  const groundCol = rgb(track.palette.ground);
  // Shadow direction from the palette sun: shadows rake away from it,
  // long and directional instead of a centred ellipse, with a tight
  // dark contact core (fake AO) where the prop meets the ground.
  const sunXZ = Math.hypot(track.palette.sun[0], track.palette.sun[2]) || 1;
  const shX = -track.palette.sun[0] / sunXZ, shZ = -track.palette.sun[2] / sunXZ;
  const shYaw = Math.atan2(shX, shZ);
  const blob = (x, y, z, rx, rz, yaw = 0) => {
    const reach = Math.max(rx, rz);
    ellipse(out, x + shX * reach * 0.85, y + 0.04, z + shZ * reach * 0.85,
      rx * 0.78, reach * 1.55, shade(groundCol, 0.80), shYaw, 14);
    ellipse(out, x + shX * reach * 0.38, y + 0.06, z + shZ * reach * 0.38,
      rx * 0.92, rz * 1.08, shade(groundCol, 0.66), yaw, 14);
    ellipse(out, x, y + 0.09, z, rx * 0.66, rz * 0.66,
      shade(groundCol, 0.48), yaw, 14);
  };
  // --- Shared prop builders -------------------------------------------
  const tree = (x, y, z, s, leafCols) => {
    blob(x, y, z, 2.7 * s, 2.3 * s);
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
    blob(x, y, z, 2.4 * s, 2.0 * s);
    cylinder(out, x, y + 1.1 * s, z, 0.3 * s, 2.2 * s, rgb(0x6b4020), 7);
    cone(out, x, y + 1.8 * s, z, 2.1 * s, 3.2 * s, rgb(col), 9);
    cone(out, x, y + 3.6 * s, z, 1.55 * s, 2.7 * s, shade(rgb(col), 1.12), 9);
    cone(out, x, y + 5.2 * s, z, 1.0 * s, 2.1 * s, shade(rgb(col), 1.24), 8);
  };
  const lampPost = (x, y, z, yaw) => {
    blob(x, y, z, 0.95, 0.8);
    cylinder(out, x, y + 2.6, z, 0.14, 5.2, rgb(0x3a4048), 6);
    tube(out, [x, y + 5.2, z],
      [x + Math.sin(yaw) * 1.6, y + 5.7, z + Math.cos(yaw) * 1.6], 0.1, rgb(0x3a4048), 5);
    ball(out, x + Math.sin(yaw) * 1.7, y + 5.55, z + Math.cos(yaw) * 1.7, 0.42,
      rgb(0xfff3b0), 5, 8);
  };
  const crowdStand = (x, y, z, yaw) => {
    blob(x, y, z, 10.5, 5.2, yaw);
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
    const skirt = at(-2.2, 0, 0.32);
    box(out, skirt[0], skirt[1], skirt[2], 18.2, 0.65, 8.6, rgb(0x2e343c), yaw);
    const roof = at(-2.6, 0, 6.4);
    const roofCol = pick([0xe23b30, 0x2b6cb0, 0xff8c1a]);
    box(out, roof[0], roof[1], roof[2], 18.5, 0.55, 6.2, rgb(roofCol), yaw, 0.10);
    const fascia = at(0.55, 0, 6.05);
    box(out, fascia[0], fascia[1], fascia[2], 18.5, 0.8, 0.35, rgb(0xf8f8f8), yaw);
    for (const side of [-1, 1]) {
      const p = at(-4.6, side * 8.6, 2.8);
      cylinder(out, p[0], p[1], p[2], 0.22, 5.6, rgb(0x3a4048), 6);
    }
  };
  const flagPole = (x, y, z, yaw, col) => {
    blob(x, y, z, 0.85, 0.72);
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
  for (let i = 0; i < TRACK_SAMPLES; i += 7) {
    const s = track.samples[i];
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
          blob(x, y, z, 2.7, 5.0, cyaw);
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
          blob(x, y, z, 6.2, 4.9, wyaw);
          box(out, x, y + 0.4, z, 9.5, 0.85, 7.5, rgb(0x3a3f46), wyaw);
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
          blob(x, y, z, 2.7, 2.3);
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
          blob(x, y, z, w * 0.66, w * 0.55, myaw);
          for (let layer = 0; layer < 4; layer++) {
            const h = 1.6 + rng() * 1.6;
            box(out, x, yy + h / 2, z, w, h, w * (0.75 + rng() * 0.3),
              rgb(strata[layer % strata.length]), myaw + layer * 0.06);
            yy += h;
            w *= 0.82;
          }
        } else if (roll < 0.52) {
          // Rock spire cluster.
          blob(x, y, z, 3.6, 3.0);
          cone(out, x, y, z, 2.6 + rng() * 2, 6 + rng() * 7, rgb(pick([0xb4653a, 0xc47a48, 0xa85f32])), 7);
          cone(out, x + 2.6, y, z + 1.2, 1.6 + rng(), 3.5 + rng() * 3, rgb(0xc47a48), 7);
          ellipsoid(out, x - 2.2, y + 0.7, z - 0.8, 1.5, 0.9, 1.2, rgb(0x9a6a48), rng() * 3, 5, 8);
        } else if (roll < 0.74) {
          // Saguaro with tube arms and a flower.
          const green = rgb(pick([0x2e8b57, 0x35a065, 0x2a7a4a]));
          blob(x, y, z, 2.1, 1.8);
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
          blob(x, y, z, 1.8, 1.5);
          tube(out, [x, y, z], [x + 0.5, y + 3.6, z], 0.34, rgb(0x8a7a68), 6);
          tube(out, [x + 0.4, y + 2.6, z], [x + 2.0, y + 4.3, z + 0.5], 0.18, rgb(0x8a7a68), 5);
          tube(out, [x + 0.45, y + 3.1, z], [x - 1.4, y + 4.6, z - 0.4], 0.15, rgb(0x8a7a68), 5);
          ellipsoid(out, x + 1.8, y + 0.5, z + 1, 1.3, 0.7, 1.0, rgb(0xe8dcc8), rng() * 3, 5, 8);
        } else {
          // Wooden signpost + barrels.
          blob(x, y, z, 1.5, 1.25);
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
          // Cloud puff cluster: flat-bottomed and lifted, so a cluster
          // near the camera reads as vapour, not a dark rock.
          ellipsoid(out, x, y + 3.1, z, 2.7, 0.8, 2.1, [2.0, 2.08, 2.2], rng() * 3, 5, 8);
          ellipsoid(out, x + 2.1, y + 2.8, z + 0.6, 1.7, 0.6, 1.5, [1.92, 2.0, 2.14], rng() * 3, 5, 8);
          ellipsoid(out, x - 2.0, y + 2.7, z - 0.4, 1.5, 0.55, 1.3, [1.85, 1.94, 2.1], rng() * 3, 5, 8);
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
    blob(-6, -0.35, -6, 5.4, 4.6);
    blob(1.5, -0.35, -3, 4.8, 3.8, 0.4);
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
      blob(cx, -0.35, cz, 6.8, 5.8, cyaw);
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
      ellipse(out, bx - 0.8, -1.42, bz + 0.6, 3.6, 7.8, rgb(0x0e4a72), byaw, 14);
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
    const sStand = track.sampleAt(0.985);
    crowdStand(sStand.x - sStand.nx * (hw + 17), sStand.y,
      sStand.z - sStand.nz * (hw + 17), Math.atan2(sStand.nx, sStand.nz));
    const sStand2 = track.sampleAt(0.06);
    crowdStand(sStand2.x + sStand2.nx * (hw + 17), sStand2.y,
      sStand2.z + sStand2.nz * (hw + 17), Math.atan2(-sStand2.nx, -sStand2.nz));
    for (let i = 0; i < 7; i++) {
      const s = track.sampleAt(0.965 + i * 0.009);
      flagPole(s.x + s.nx * (hw + 8.6), s.y, s.z + s.nz * (hw + 8.6),
        Math.atan2(s.tx, s.tz), [0xff5d5d, 0xffd23e, 0x3e9bff, 0x4ecb71][i % 4]);
    }
  } else if (kind === "canyon") {
    // Tunnel: rock face over the road with a dark mouth and guide lights.
    const s = track.sampleAt(0.4);
    const yaw = Math.atan2(s.tx, s.tz);
    for (const sideSign of [-1, 1]) {
      const x = s.x + s.nx * sideSign * (hw + 4.2), z = s.z + s.nz * sideSign * (hw + 4.2);
      blob(x, s.y - 0.3, z, 4.4, 5.2, yaw);
      box(out, x, s.y + 5, z, 5.2, 10.5, 7, rgb(0xa85f32), yaw);
      box(out, x, s.y + 8.6, z, 5.6, 2.2, 7.4, rgb(0xc47a48), yaw);
      cone(out, x + s.nx * sideSign * 3.4, s.y, z + s.nz * sideSign * 3.4,
        3.4, 8.5, rgb(0xb4653a), 7);
    }
    box(out, s.x, s.y + 11.6, s.z, track.width + 13, 3.6, 7.4, rgb(0xb4653a), yaw);
    box(out, s.x, s.y + 14.2, s.z, track.width + 7, 1.8, 6.4, rgb(0xd98d55), yaw);
    box(out, s.x, s.y + 15.6, s.z, track.width * 0.5, 1.2, 5.2, rgb(0xe0a266), yaw);
    // Dark tunnel mouths front and back.
    for (const dir of [-1, 1]) {
      const fx = Math.sin(yaw) * dir, fz = Math.cos(yaw) * dir;
      box(out, s.x + fx * 3.75, s.y + 4.4, s.z + fz * 3.75,
        track.width + 2.5, 8.8, 0.4, rgb(0x1c1410), yaw);
      box(out, s.x + fx * 3.8, s.y + 0.8, s.z + fz * 3.8,
        track.width + 3.4, 1.7, 0.5, rgb(0x0d0906), yaw);
      for (let li = -2; li <= 2; li++) {
        ball(out, s.x + fx * 4.0 + s.nx * li * 3.4, s.y + 8.6,
          s.z + fz * 4.0 + s.nz * li * 3.4, 0.42, rgb(0xffd23e), 5, 7);
      }
    }
    // Natural rock arch over the road at 72%.
    const sa = track.sampleAt(0.72);
    const ayaw = Math.atan2(sa.tx, sa.tz);
    for (const sideSign of [-1, 1]) {
      const x = sa.x + sa.nx * sideSign * (hw + 2.6), z = sa.z + sa.nz * sideSign * (hw + 2.6);
      blob(x, sa.y - 0.5, z, 4.2, 3.6);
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
    const sStand = track.sampleAt(0.99);
    crowdStand(sStand.x - sStand.nx * (hw + 17), sStand.y,
      sStand.z - sStand.nz * (hw + 17), Math.atan2(sStand.nx, sStand.nz));
    for (let i = 0; i < 6; i++) {
      const sf = track.sampleAt(0.955 + i * 0.01);
      flagPole(sf.x + sf.nx * (hw + 8.6), sf.y, sf.z + sf.nz * (hw + 8.6),
        Math.atan2(sf.tx, sf.tz), [0xf07d18, 0xffd23e, 0xe23b30][i % 3]);
    }
    for (const [bx, bz, bs] of [[-14, 18, 5], [18, -22, 6.5], [0, 34, 4.2], [-30, -8, 5.6]]) {
      blob(bx, -0.35, bz, bs * 1.08, bs * 0.9);
      ellipsoid(out, bx, bs * 0.32, bz, bs, bs * 0.62, bs * 0.8,
        rgb(pick([0xb4653a, 0xc47a48, 0x9a6a48])), rng() * 3, 6, 9);
    }
  } else {
    // Rainbow ring gate over the start straight, with cloud bases.
    const s = track.sampleAt(0.03);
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
    const sStand = track.sampleAt(0.985);
    crowdStand(sStand.x - sStand.nx * (hw + 17), sStand.y,
      sStand.z - sStand.nz * (hw + 17), Math.atan2(sStand.nx, sStand.nz));
  }
  // Trackside furniture just outside the kerbs — tyre stacks and sponsor
  // boards alternating sides, so a near-camera foreground element frames
  // the action instead of empty apron running to the guardrail.
  const boardCols = kind === "canyon" ? [0xf07d18, 0xe23b30, 0xffd23e]
    : kind === "sky" ? [0xff5d8f, 0x9b7bff, 0x5ac8fa]
    : [0x2b6cb0, 0xe23b30, 0x16a3b8];
  for (let i = 0; i < 36; i++) {
    const s = track.sampleAt((i / 36 + 0.015) % 1);
    const sideSign = i % 2 ? 1 : -1;
    const lat = sideSign * (hw + 2.45);
    const x = s.x + s.nx * lat, z = s.z + s.nz * lat;
    const yaw = Math.atan2(s.tx, s.tz);
    blob(x, s.y - 0.1, z, 1.5, 2.9, yaw);
    if (i % 3 === 0) {
      // Sponsor board: posts, framed face, diagonal stripes and a
      // round logo disc so it reads as signage, not a blank slab.
      for (const off of [-1.9, 1.9]) {
        box(out, x + s.tx * off, s.y + 0.45, z + s.tz * off,
          0.22, 0.95, 0.22, rgb(0x3a4048), yaw);
      }
      const face = boardCols[i % 3];
      box(out, x, s.y + 1.08, z, 0.2, 1.35, 5.0, rgb(0x22364f), yaw);
      box(out, x - s.nx * sideSign * 0.12, s.y + 1.08, z - s.nz * sideSign * 0.12,
        0.12, 1.16, 4.8, rgb(face), yaw);
      for (let stripe = -2; stripe <= 2; stripe++) {
        box(out, x - s.nx * sideSign * 0.2 + s.tx * stripe * 0.92,
          s.y + 1.08, z - s.nz * sideSign * 0.2 + s.tz * stripe * 0.92,
          0.08, 1.16, 0.34, rgb(stripe % 2 ? 0xf8f8f8 : 0x22364f), yaw, 0, 0.5);
      }
      const logoYaw = Math.atan2(-s.nx * sideSign, -s.nz * sideSign);
      torus(out, x - s.nx * sideSign * 0.26, s.y + 1.08,
        z - s.nz * sideSign * 0.26, 0.34, 0.14, rgb(0xffd23e), logoYaw, 0, 12);
      ball(out, x - s.nx * sideSign * 0.28, s.y + 1.08,
        z - s.nz * sideSign * 0.28, 0.2, rgb(0xf8f8f8), 5, 8);
    } else {
      // Tyre stack: real tori with a visible centre hole and a pale
      // top highlight ring, red/white/dark — never solid barrels.
      const tyreCols = [0xe23b30, 0xf5f2ea, 0x2b2f36];
      const stack = (ox, oz, tiers, seed) => {
        for (let t = 0; t < tiers; t++) {
          const col = rgb(tyreCols[(t + seed) % 3]);
          const cy = s.y + 0.27 + t * 0.54;
          cylinder(out, x + ox, cy, z + oz, 0.8, 0.54, col, 14);
          // Tread groove band around the sidewall.
          cylinder(out, x + ox, cy, z + oz, 0.83, 0.14, shade(col, 0.62), 14);
        }
        // Top face: pale annulus ring with a dark recessed centre
        // hole, so the stack reads as tyres from the chase camera.
        const topY = s.y + 0.27 + (tiers - 1) * 0.54 + 0.28;
        const topCol = rgb(tyreCols[(tiers - 1 + seed) % 3]);
        ring(out, x + ox, topY, z + oz, 0.36, 0.8, shade(topCol, 1.18), 16);
        disc(out, x + ox, topY - 0.16, z + oz, 0.38, rgb(0x10131a), 12);
        ring(out, x + ox, topY - 0.02, z + oz, 0.36, 0.46, shade(topCol, 0.55), 14);
      };
      stack(0, 0, 3, i);
      stack(s.tx * 2.0, s.tz * 2.0, 2, i + 1);
    }
  }
  // Lamp row: repeated scale markers shrinking to the horizon.
  for (let i = 0; i < 18; i++) {
    const s = track.sampleAt((i / 18 + 0.03) % 1);
    const sideSign = i % 2 ? 1 : -1;
    lampPost(s.x + s.nx * sideSign * (hw + 7.4), s.y,
      s.z + s.nz * sideSign * (hw + 7.4), Math.atan2(-s.nx * sideSign, -s.nz * sideSign));
  }
  // Distant silhouette layers in three value tiers — near ring dark
  // and saturated, far ring pale and cool — each sunk into a flat
  // haze annulus so the horizon stacks instead of ending at one line.
  const rng2 = makeRng(4242);
  const mixCol = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  for (let layer = 0; layer < 3; layer++) {
    const hazeR = 238 + layer * 92;
    const hazeY = kind === "sky" ? -24 - layer * 6 : -1.2 + layer * 0.7;
    ring(out, 0, hazeY, 0, hazeR, hazeR + 130,
      mixCol(rgb(track.palette.ground), track.palette.fog, 0.55 + layer * 0.16), 40);
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2 + rng2() * 0.24 + layer * 0.21;
      const r = 248 + layer * 88 + rng2() * 52;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      const baseY = kind === "sky" ? -22 - layer * 7 : -2;
      const h = (19 + rng2() * 19) * (1 + layer * 0.38);
      const baseCol = kind === "canyon" ? rgb(0xb4653a)
        : shade(rgb(track.palette.ground), 0.8);
      const tier = mixCol(shade(baseCol, 0.60), track.palette.fog, layer * 0.20);
      if (kind === "canyon") {
        box(out, x, baseY + h / 2, z, 66 + rng2() * 40, h, 46 + rng2() * 26,
          tier, a);
        box(out, x, baseY + h + 2.2, z, 50 + rng2() * 30, 4.4, 36,
          shade(tier, 1.10), a);
        box(out, x, baseY + h * 0.45, z, 70 + rng2() * 38, 3.2, 50,
          shade(tier, 0.88), a + 0.03);
      } else if (kind === "sky") {
        // Distant cloud banks as compound flat puffs, lifted well
        // clear of the track and coloured past white (vertex values
        // above 1) so the lit underside stays pale blue-white vapour
        // instead of shading down to a grey rock hanging over the road.
        const bankY = baseY + h * 0.72 + 17 + layer * 9;
        const bankCol = [2.0, 2.08, 2.2];
        const bw = 40 + rng2() * 22;
        // Three vapour tiers — broad base, shoulder masses and a
        // smaller bright crown — so the horizon bank has a silhouette
        // with volume, not a single flat white band.
        ellipsoid(out, x, bankY, z, bw, h * 0.16, bw * 0.72, bankCol, a, 5, 8);
        ellipsoid(out, x + bw * 0.55, bankY + 1.8, z + bw * 0.18,
          bw * 0.62, h * 0.14, bw * 0.5, [1.96, 2.04, 2.16], a + 0.4, 4, 8);
        ellipsoid(out, x - bw * 0.58, bankY + 1.3, z - bw * 0.14,
          bw * 0.55, h * 0.13, bw * 0.46, [1.9, 1.99, 2.13], a - 0.3, 4, 8);
        ellipsoid(out, x - bw * 0.12, bankY + h * 0.27, z - bw * 0.04,
          bw * 0.48, h * 0.18, bw * 0.4, [2.12, 2.18, 2.3], a + 0.2, 4, 8);
        ellipsoid(out, x + bw * 0.34, bankY + h * 0.21, z + bw * 0.1,
          bw * 0.34, h * 0.14, bw * 0.32, [2.06, 2.13, 2.25], a - 0.5, 4, 7);
        cone(out, x, baseY - 10, z, 24 + rng2() * 12, h * 0.62,
          mixCol(tier, track.palette.fog, 0.45), 8);
      } else {
        cone(out, x, baseY, z, 58 + rng2() * 36, h, tier, 8);
        cone(out, x + 26, baseY, z + 12, 34 + rng2() * 20, h * 0.66,
          shade(tier, 1.08), 8);
      }
    }
  }
}
