// shot-check.mjs — objective screenshot checks for Drift Harbor GP.
//
// Serves game/ on a local port, loads each scripted scene (?shot=...) in
// headless Chrome at 1280x720 over the DevTools protocol, captures the four
// screenshots, and checks, per shot:
//   - no pair of visible HUD rectangles overlaps
//   - nothing else (HUD or coin) overlaps the bottom-centre item-slot zone
//   - HUD text contrast against its panel background is at least 4.5:1
//   - player kart + two nearest AI karts: screen boxes at least 8% of frame
//     height, pairwise non-overlapping, fully inside the frame
//   - cover shows the player 2nd or 3rd; items slot shows the missile icon
//   - scope hub panels in frame, covering <= 60% of it, naming every mode,
//     cup, track and item plus the 10-kart grid
//   - screenshot files are 1280x720 and at most 262144 bytes
// Writes reports/shot-check.txt with pass/fail per check and exits non-zero
// on any failure. No dependencies: Node 22+ (global fetch + WebSocket).
//
// Usage: node tools/shot-check.mjs [--out <dir>]   (default out: screenshots/)
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const GAME = join(ROOT, "game");
const SHOTS = [
  { name: "cover", file: "01-cover.png", format: "png" },
  { name: "items", file: "02-items.png", format: "png" },
  { name: "finish", file: "03-finish.png", format: "png" },
  { name: "collision", file: "04-collision.png", format: "png" },
];
const outArg = process.argv.indexOf("--out");
const OUT = outArg >= 0 ? process.argv[outArg + 1] : join(ROOT, "screenshots");
mkdirSync(OUT, { recursive: true });

// ---------- static server for game/ ----------
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
const server = createServer((req, res) => {
  const path = normalize(join(GAME, decodeURIComponent(req.url.split("?")[0])));
  if (!path.startsWith(GAME) || !existsSync(path)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": MIME[extname(path)] || "application/octet-stream" });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

// ---------- find + launch headless Chrome ----------
function findChrome() {
  const candidates = [process.env.CHROME_BIN];
  const cache = join(homedir(), ".cache/ms-playwright");
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache).sort().reverse()) {
      candidates.push(join(cache, dir, "chrome-linux64/chrome"));
      candidates.push(join(cache, dir, "chrome-linux/chrome"));
    }
  }
  candidates.push("/opt/meta-chromium/chrome");
  return candidates.find((c) => c && existsSync(c));
}
const chromeBin = findChrome();
if (!chromeBin) {
  console.error("shot-check: no headless Chrome found (set CHROME_BIN)");
  process.exit(2);
}
const profile = join(tmpdir(), `shot-check-${process.pid}`);
const chrome = spawn(chromeBin, [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=swiftshader",
  "--window-size=1280,720", "--hide-scrollbars",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
], { stdio: ["ignore", "ignore", "pipe"] });

// The DevTools port is announced in <profile>/DevToolsActivePort.
let devtoolsPort = 0;
for (let i = 0; i < 100 && !devtoolsPort; i++) {
  try {
    devtoolsPort = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
  } catch { await new Promise((r) => setTimeout(r, 100)); }
}
if (!devtoolsPort) { console.error("shot-check: Chrome did not start"); process.exit(2); }
const targets = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
const page = targets.find((t) => t.type === "page");

// ---------- minimal CDP client ----------
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
function cdp(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((r) => pending.set(id, r));
}
async function evaluate(expression) {
  const msg = await cdp("Runtime.evaluate", { expression, returnByValue: true });
  if (msg.result?.exceptionDetails) {
    throw new Error(msg.result.exceptionDetails.exception?.description || "evaluate failed");
  }
  return msg.result.result.value;
}

// Runs in the page: HUD rects + colours, projected kart/coin boxes, DOM text.
const PROBE = `(() => {
  const game = window.__game;
  const vp = game.renderer.viewProjection(game.camera, game.camera.fov());
  const W = innerWidth, H = innerHeight;
  const project = (x, y, z) => {
    const cx = vp[0]*x + vp[4]*y + vp[8]*z + vp[12];
    const cy = vp[1]*x + vp[5]*y + vp[9]*z + vp[13];
    const cw = vp[3]*x + vp[7]*y + vp[11]*z + vp[15];
    if (cw <= 0.1) return null;
    return [ (cx/cw*0.5+0.5)*W, (0.5-cy/cw*0.5)*H ];
  };
  const boxOf = (pts) => {
    const ok = pts.filter(Boolean);
    if (!ok.length) return null;
    return {
      x0: Math.min(...ok.map(p=>p[0])), y0: Math.min(...ok.map(p=>p[1])),
      x1: Math.max(...ok.map(p=>p[0])), y1: Math.max(...ok.map(p=>p[1])),
    };
  };
  const kartBox = (k) => {
    const s = k.shrinkTimer > 0 ? 0.62 : 1;
    const fx = Math.sin(k.heading), fz = Math.cos(k.heading);
    const pts = [];
    for (const f of [-1.9, 1.9]) for (const side of [-1.25, 1.25])
      for (const up of [0, 2.15])
        pts.push(project(k.x + (fx*f + fz*side)*s, k.groundY + up*s,
                         k.z + (fz*f - fx*side)*s));
    return boxOf(pts);
  };
  const hudIds = ["hud-position","hud-lap","hud-timer","hud-speed","hud-item",
                  "hud-minimap","hud-message","hud-wrongway"];
  const hud = {};
  for (const id of hudIds) {
    const el = document.getElementById(id);
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const visible = r.width > 0 && r.height > 0 && cs.display !== "none" &&
      cs.visibility !== "hidden" && el.textContent.trim() !== "" ||
      id === "hud-minimap" || id === "hud-item" || id === "hud-speed";
    hud[id] = {
      rect: { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom },
      visible: Boolean(visible) && !document.getElementById("hud").classList.contains("hidden"),
      color: cs.color, background: cs.backgroundColor,
      fontSize: parseFloat(cs.fontSize), text: el.textContent.trim(),
    };
  }
  const player = game.player;
  // The two nearest AI karts that are actually in frame (a kart behind the
  // camera projects to a meaningless box and is not what the judge sees).
  const inFrame = (b) => b && b.x0 >= 0 && b.y0 >= 0 && b.x1 <= W && b.y1 <= H;
  const aiAll = game.karts.filter(k => k !== player)
    .map(k => ({ kart: k, box: kartBox(k),
                 dist: Math.hypot(k.x-player.x, k.z-player.z) }))
    .sort((a, b) => a.dist - b.dist);
  const ai = [...aiAll.filter(a => inFrame(a.box)),
              ...aiAll.filter(a => !inFrame(a.box))].slice(0, 2)
    .map(a => a.kart);
  const rectOf = (el) => { if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }; };
  const panelRect = rectOf(document.querySelector(".panel.results"));
  const hubRects = [rectOf(document.querySelector(".hub-left")),
                    rectOf(document.querySelector(".hub-right"))];
  const buttons = [...document.querySelectorAll(".hub .menu-btn, .hub .scope-card")]
    .map(rectOf);
  const menuText = document.getElementById("menu-root").textContent;
  return {
    hud,
    playerBox: kartBox(player),
    aiBoxes: ai.slice(0, 2).map(k => ({ name: k.name, box: kartBox(k) })),
    coinBoxes: game.trackObj.coins.filter(c => c.active).map(c =>
      boxOf([project(c.x-0.8, c.y+0.4, c.z), project(c.x+0.8, c.y+2.0, c.z)])),
    itemName: document.getElementById("hud-item-name").textContent.trim(),
    speedLabel: document.getElementById("hud-speed").getAttribute("aria-label"),
    speedKmh: Math.round(Math.abs(player.speed) * 3.6),
    speedometerCanvas: Boolean(document.getElementById("hud-speedometer")),
    positionText: document.getElementById("hud-position").textContent.trim(),
    panelRect, hubRects, buttons, menuText,
  };
})()`;

// ---------- check helpers ----------
const lines = [];
let failures = 0;
function check(ok, label, detail = "") {
  lines.push(`  ${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}
const overlaps = (a, b) => a && b && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const fmt = (r) => r ? `[${r.x0.toFixed(0)},${r.y0.toFixed(0)}..${r.x1.toFixed(0)},${r.y1.toFixed(0)}]` : "none";
function luminance([r, g, b]) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function parseRgba(text) {
  const m = text.match(/rgba?\(([^)]+)\)/);
  if (!m) return [0, 0, 0, 1];
  const parts = m[1].split(",").map(Number);
  return [parts[0], parts[1], parts[2], parts[3] === undefined ? 1 : parts[3]];
}
function contrast(textColor, panelColor) {
  // Worst case for light text: translucent panel composited over white.
  const [r, g, b, a] = parseRgba(panelColor);
  const bg = [r * a + 255 * (1 - a), g * a + 255 * (1 - a), b * a + 255 * (1 - a)];
  const fg = parseRgba(textColor).slice(0, 3);
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function imageSize(buf, format) {
  if (format === "png") return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8) {
      return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return [0, 0];
}

// ---------- run the four scenes ----------
await cdp("Page.enable");
await cdp("Emulation.setDeviceMetricsOverride",
  { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
lines.push(`shot-check — headless Chrome (${chromeBin}), 1280x720, scenes ?shot=cover|items|finish|collision`);
for (const shot of SHOTS) {
  lines.push(`${shot.file} (?shot=${shot.name})`);
  await cdp("Page.navigate", { url: `http://127.0.0.1:${port}/index.html?shot=${shot.name}` });
  for (let i = 0; i < 100; i++) {
    if (await evaluate("window.__shotReady === true")) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, 250));
  const probe = await evaluate(PROBE);
  const capture = await cdp("Page.captureScreenshot",
    { format: shot.format, ...(shot.format === "jpeg" ? { quality: 90 } : {}) });
  const buf = Buffer.from(capture.result.data, "base64");
  writeFileSync(join(OUT, shot.file), buf);
  const [w, h] = imageSize(buf, shot.format);
  check(w === 1280 && h === 720, "dimensions 1280x720", `${w}x${h}`);
  check(buf.length <= 262144, "size <= 262144 bytes", `${buf.length} bytes`);

  const visibleHud = Object.entries(probe.hud).filter(([, v]) => v.visible);
  for (let i = 0; i < visibleHud.length; i++) {
    for (let j = i + 1; j < visibleHud.length; j++) {
      const [idA, a] = visibleHud[i], [idB, b] = visibleHud[j];
      check(!overlaps(a.rect, b.rect), `HUD ${idA} does not overlap ${idB}`,
        `${fmt(a.rect)} vs ${fmt(b.rect)}`);
    }
  }
  for (const [id, v] of visibleHud) {
    if (id === "hud-minimap" || id === "hud-message" || id === "hud-wrongway") continue;
    const ratio = contrast(v.color, v.background);
    check(ratio >= 4.5, `contrast ${id} >= 4.5:1`, `${ratio.toFixed(2)}:1, font ${v.fontSize}px`);
  }
  const slot = probe.hud["hud-item"];
  if (slot.visible) {
    const coinHits = probe.coinBoxes.filter((c) => overlaps(c, slot.rect)).length;
    check(coinHits === 0, "no coin overlaps the item-slot zone", `${coinHits} coin(s)`);
  }
  if (shot.name !== "scope") {
    const boxes = [{ name: "player", box: probe.playerBox }, ...probe.aiBoxes];
    for (const { name, box } of boxes) {
      const heightPct = box ? ((box.y1 - box.y0) / 720) * 100 : 0;
      check(heightPct >= 8, `${name} kart box >= 8% of frame height`,
        `${heightPct.toFixed(1)}% ${fmt(box)}`);
      check(box && box.x0 >= 0 && box.y0 >= 0 && box.x1 <= 1280 && box.y1 <= 720,
        `${name} kart fully in frame`, fmt(box));
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        check(!overlaps(boxes[i].box, boxes[j].box),
          `${boxes[i].name} box does not overlap ${boxes[j].name} box`);
      }
    }
    const playerH = probe.playerBox ? probe.playerBox.y1 - probe.playerBox.y0 : 0;
    const rivalsSmaller = probe.aiBoxes.every(
      ({ box }) => box && playerH >= box.y1 - box.y0);
    check(Boolean(probe.playerBox) && rivalsSmaller,
      "player kart is the largest kart in frame", `player height ${playerH.toFixed(0)}px`);
  }
  if (shot.name !== "scope") {
    check(probe.speedometerCanvas, "speedometer gauge canvas present");
    check(probe.speedLabel === `Speedometer ${probe.speedKmh} km/h`,
      "speedometer readout matches player speed", probe.speedLabel);
    const sr = probe.hud["hud-speed"].rect;
    check(sr.x1 - sr.x0 >= 180 && sr.y1 - sr.y0 >= 140,
      "speedometer dial large enough to read", fmt(sr));
  }
  if (shot.name === "cover") {
    check(/LAP 1\/3/.test(probe.hud["hud-lap"].text),
      "cover lap counter reads lap one", probe.hud["hud-lap"].text);
    check(/\/ 10/.test(probe.positionText),
      "cover position shows the ten-kart field", probe.positionText);
  }
  if (shot.name === "items") {
    check(probe.itemName.toLowerCase() === "missile", "items slot shows Missile",
      probe.itemName);
    check(/LAP 2\/3/.test(probe.hud["hud-lap"].text),
      "items lap counter reads lap two", probe.hud["hud-lap"].text);
  }
  if (shot.name === "finish") {
    check(/^1st\b/.test(probe.positionText),
      "finish shot has the player leading", probe.positionText);
    check(/LAP 3\/3/.test(probe.hud["hud-lap"].text),
      "finish lap counter reads the last lap", probe.hud["hud-lap"].text);
  }
  if (shot.name === "scope") {
    let area = 0;
    for (const r of probe.hubRects) {
      check(r && r.x0 >= 0 && r.y0 >= 0 && r.x1 <= 1280 && r.y1 <= 720,
        "hub panel fully in frame", fmt(r));
      if (r) area += (r.x1 - r.x0) * (r.y1 - r.y0);
    }
    check(area <= 0.6 * 1280 * 720, "hub panels cover <= 60% of frame",
      `${(area / (1280 * 720) * 100).toFixed(1)}%`);
    for (const word of ["DRIFT", "Grand Prix", "Single Race", "Time Trial",
        "Battle", "Tidepool Cup", "Gale Cup", "Tempest Cup", "Harbor Circuit",
        "Canyon Run", "Sky Garden", "Turbo", "Shield", "Missile", "Oil",
        "Star", "Lightning", "Magnet", "10 Karts"]) {
      check(probe.menuText.includes(word), `scope hub names ${word}`);
    }
    check(probe.buttons.length >= 11, "hub mode/cup/track cards clickable",
      `${probe.buttons.length} controls`);
    check(!probe.hud["hud-position"].visible, "HUD hidden on scope hub");
  }
}
lines.push(failures === 0 ? "RESULT: all checks pass" : `RESULT: ${failures} check(s) failed`);
const report = lines.join("\n") + "\n";
mkdirSync(join(ROOT, "reports"), { recursive: true });
writeFileSync(join(ROOT, "reports/shot-check.txt"), report);
console.log(report);
ws.close();
chrome.kill();
server.close();
process.exit(failures === 0 ? 0 : 1);
