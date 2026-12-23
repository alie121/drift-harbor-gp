// gl.js — raw WebGL 2 renderer: one flat-shaded lit shader, one sky gradient shader,
// vertex colours only, distance fog. No libraries, no textures.
import { mat4 } from "./math.js";

const LIT_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
uniform mat4 uMvp;
out vec3 vColor; out vec3 vNormal; out float vDepth; out vec3 vWorld;
void main(){
  vec4 clip = uMvp * vec4(aPos, 1.0);
  gl_Position = clip;
  vColor = aColor; vNormal = aNormal; vDepth = clip.w; vWorld = aPos;
}`;
const LIT_FS = `#version 300 es
precision mediump float;
in vec3 vColor; in vec3 vNormal; in float vDepth; in vec3 vWorld;
uniform vec3 uSun; uniform vec3 uFog; uniform float uFogDensity; uniform float uAlpha;
uniform vec3 uEye;
out vec4 frag;
void main(){
  vec3 n = normalize(vNormal);
  vec3 sun = normalize(uSun);
  float diff = max(dot(n, sun), 0.0);
  // Hemisphere ambient: sky light from above, warm ground bounce below,
  // so shaded sides keep colour instead of going flat grey.
  float hemi = n.y * 0.5 + 0.5;
  vec3 ambient = mix(vec3(0.48, 0.42, 0.36), vec3(0.52, 0.60, 0.72), hemi);
  vec3 col = vColor * (ambient + vec3(1.02, 0.96, 0.86) * diff * 0.72);
  // Fake cavity occlusion: downward and sun-averted faces sink a little,
  // so undersides, arch mouths and wall bases read as contact shadow.
  col *= 0.86 + 0.14 * hemi;
  // Sun specular sheen on up-facing and glossy surfaces (paint, water).
  vec3 view = normalize(uEye - vWorld);
  vec3 halfVec = normalize(sun + view);
  float spec = pow(max(dot(n, halfVec), 0.0), 42.0) * 0.34;
  col += vec3(1.0, 0.97, 0.88) * spec;
  // Silhouette separation: a thin dark grazing edge plus a cool rim
  // light, so karts stay cut out from road and scenery at any range.
  float grazing = pow(1.0 - max(dot(n, view), 0.0), 4.0);
  col = mix(col, col * 0.52, grazing * 0.38);
  col += vec3(0.75, 0.86, 1.0) * grazing * 0.20;
  // Colour temperature by distance: near surfaces keep warm saturation,
  // far surfaces desaturate and cool before the fog even starts, which
  // is the strongest cheap aerial-perspective cue there is.
  float dist01 = clamp(vDepth / 260.0, 0.0, 1.0);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, mix(1.13, 0.86, dist01));
  col *= mix(vec3(1.05, 1.0, 0.94), vec3(0.90, 0.97, 1.10), dist01);
  // Height fog: haze pools near the ground plane and thins with
  // altitude, so valley floors and shorelines soften while peaks,
  // crane tops and balloons stay crisp above the layer.
  float heightBoost = 1.0 + 0.70 * exp(-max(vWorld.y + 2.0, 0.0) / 13.0);
  float f = 1.0 - exp(-uFogDensity * heightBoost * vDepth);
  // Fog colour itself grades with view elevation: warm pale haze at
  // the horizon cooling toward the zenith, plus a warm forward-scatter
  // glow when looking toward the sun.
  vec3 fogCol = mix(uFog, uFog * vec3(0.70, 0.83, 1.08),
    smoothstep(0.0, 0.55, -view.y));
  float sunScatter = pow(max(dot(-view, sun), 0.0), 6.0);
  fogCol += vec3(0.20, 0.13, 0.04) * sunScatter;
  // Cap fog below 1 so distant silhouettes and the sun keep a
  // readable tint instead of dissolving into the horizon colour.
  col = mix(col, fogCol, clamp(f, 0.0, 0.86));
  frag = vec4(col, uAlpha);
}`;
const SKY_VS = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vNdc;
void main(){ gl_Position = vec4(aPos, 0.9999, 1.0); vNdc = aPos; }`;
const SKY_FS = `#version 300 es
precision mediump float;
in vec2 vNdc;
uniform vec3 uTop; uniform vec3 uHorizon;
uniform vec3 uSunDir; uniform vec3 uCamFwd; uniform vec3 uCamRight;
uniform vec3 uCamUp; uniform vec2 uTanHalf;
out vec4 frag;
void main(){
  float y = clamp(vNdc.y * 0.5 + 0.5, 0.0, 1.0);
  // Three-stop gradient: warm haze at the horizon, a bright mid band,
  // then the deep zenith — reads as real sky depth, not a flat wash.
  vec3 mid = mix(uHorizon, uTop, 0.45) * 1.06;
  vec3 col = y < 0.42
    ? mix(uHorizon * 1.05, mid, smoothstep(0.0, 0.42, y))
    : mix(mid, uTop, smoothstep(0.42, 1.0, y));
  // Reconstruct the view ray so the sun glow and haze strata sit in
  // world space and parallax correctly as the camera turns.
  vec3 dir = normalize(uCamFwd
    + uCamRight * vNdc.x * uTanHalf.x
    + uCamUp * vNdc.y * uTanHalf.y);
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  col += vec3(1.0, 0.82, 0.52) * pow(sunAmt, 90.0) * 0.85;   // inner glow
  col += vec3(1.0, 0.90, 0.70) * pow(sunAmt, 9.0) * 0.28;    // wide halo
  col += vec3(1.0, 0.97, 0.88) * smoothstep(0.9993, 0.9998, sunAmt); // disc
  // Layered haze strata hugging the horizon: two soft pale bands that
  // distant hills sink into, thinning with elevation.
  float elev = dir.y;
  float strata = exp(-abs(elev - 0.015) * 26.0) * 0.30
    + exp(-abs(elev - 0.075) * 34.0) * 0.16;
  col = mix(col, uHorizon * 1.08, clamp(strata, 0.0, 0.42));
  // Gentle posterise: flat-shaded sky bands compress cleanly in the
  // screenshot PNGs and match the low-poly art direction.
  col = floor(col * 44.0 + 0.5) / 44.0;
  frag = vec4(col, 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error("shader: " + gl.getShaderInfoLog(sh));
  }
  return sh;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error("link: " + gl.getProgramInfoLog(p));
  }
  return p;
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: true });
    if (!gl) throw new Error("WebGL 2 is not available in this browser");
    this.gl = gl;
    this.canvas = canvas;
    this.lit = program(gl, LIT_VS, LIT_FS);
    this.sky = program(gl, SKY_VS, SKY_FS);
    this.u = {};
    for (const name of ["uMvp", "uSun", "uFog", "uFogDensity", "uAlpha", "uEye"]) {
      this.u[name] = gl.getUniformLocation(this.lit, name);
    }
    this.uSkyTop = gl.getUniformLocation(this.sky, "uTop");
    this.uSkyHorizon = gl.getUniformLocation(this.sky, "uHorizon");
    this.uSky = {};
    for (const name of ["uSunDir", "uCamFwd", "uCamRight", "uCamUp", "uTanHalf"]) {
      this.uSky[name] = gl.getUniformLocation(this.sky, name);
    }
    // Full-screen sky triangle.
    this.skyVao = gl.createVertexArray();
    gl.bindVertexArray(this.skyVao);
    const sb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, sb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // Dynamic buffer, rebuilt every frame for karts, items and particles.
    this.dynCapacity = 260000; // vertices
    this.dynData = new Float32Array(this.dynCapacity * 9);
    this.dynCount = 0;
    this.dynVao = gl.createVertexArray();
    gl.bindVertexArray(this.dynVao);
    this.dynBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.dynData.byteLength, gl.DYNAMIC_DRAW);
    this.bindAttribs();
    gl.enable(gl.DEPTH_TEST);
    this.resize();
  }

  bindAttribs() {
    const gl = this.gl;
    const stride = 9 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.aspect = w / h;
    this.gl.viewport(0, 0, w, h);
  }

  /** Upload a static vertex array (pos3 normal3 colour3 per vertex). */
  makeStatic(verts) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    this.bindAttribs();
    return { vao, count: verts.length / 9 };
  }

  /** Begin a frame: sky gradient, then lit geometry with fog. */
  beginFrame(palette, camera, fovY = 1.15) {
    const gl = this.gl;
    this.resize();
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.sky);
    gl.uniform3fv(this.uSkyTop, palette.skyTop);
    gl.uniform3fv(this.uSkyHorizon, palette.skyHorizon);
    // Camera basis for the sky sun glow / haze strata.
    const eye = camera?.eye || [0, 8, -14];
    const tgt = camera?.target || [0, 2, 0];
    let fwd = [tgt[0] - eye[0], tgt[1] - eye[1], tgt[2] - eye[2]];
    const fl = Math.hypot(...fwd) || 1;
    fwd = fwd.map((v) => v / fl);
    let right = [-fwd[2], 0, fwd[0]];
    const rl = Math.hypot(...right) || 1;
    right = right.map((v) => v / rl);
    const up = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0],
    ];
    const tanY = Math.tan(fovY / 2);
    gl.uniform3fv(this.uSky.uSunDir, palette.sun);
    gl.uniform3fv(this.uSky.uCamFwd, fwd);
    gl.uniform3fv(this.uSky.uCamRight, right);
    gl.uniform3fv(this.uSky.uCamUp, up);
    gl.uniform2f(this.uSky.uTanHalf, tanY * this.aspect, tanY);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.lit);
    gl.uniform3fv(this.u.uSun, palette.sun);
    gl.uniform3fv(this.u.uFog, palette.fog);
    gl.uniform1f(this.u.uFogDensity, palette.fogDensity);
    gl.uniform1f(this.u.uAlpha, 1);
    this.dynCount = 0;
  }

  drawStatic(mesh, viewProj) {
    const gl = this.gl;
    gl.uniformMatrix4fv(this.u.uMvp, false, viewProj);
    gl.uniform3fv(this.u.uEye, this.eye || [0, 8, -14]);
    gl.bindVertexArray(mesh.vao);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  /** Append dynamic vertices (plain array of numbers) for this frame. */
  pushDynamic(verts) {
    const room = this.dynCapacity - this.dynCount;
    if (room <= 0) return;
    // Truncate at a triangle boundary instead of dropping the whole pass.
    const take = Math.min(verts.length / 9, room - (room % 3));
    this.dynData.set(verts.slice(0, take * 9), this.dynCount * 9);
    this.dynCount += take;
  }

  drawDynamic(viewProj, alpha = 1) {
    const gl = this.gl;
    if (this.dynCount === 0) return;
    gl.uniformMatrix4fv(this.u.uMvp, false, viewProj);
    gl.uniform3fv(this.u.uEye, this.eye || [0, 8, -14]);
    gl.uniform1f(this.u.uAlpha, alpha);
    gl.bindVertexArray(this.dynVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dynData.subarray(0, this.dynCount * 9));
    if (alpha < 1) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
    }
    gl.drawArrays(gl.TRIANGLES, 0, this.dynCount);
    if (alpha < 1) {
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
    gl.uniform1f(this.u.uAlpha, 1);
    this.dynCount = 0;
  }

  viewProjection(camera, fovY = 1.15) {
    this.eye = camera.eye;
    const proj = mat4.perspective(fovY, this.aspect, 0.3, 900);
    const view = mat4.lookAt(camera.eye, camera.target, [0, 1, 0]);
    return mat4.multiply(proj, view);
  }
}
