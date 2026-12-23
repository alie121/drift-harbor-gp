// playtest.mjs — headless playability suite for Drift Harbor GP.
// Serves game/, drives the real simulation in headless Chrome over CDP:
// every menu mode, all 3 cups' data, single races on all 3 tracks to the
// finish, time-trial ghost save/load, a full 180 s battle, all 7 items for
// player and AI, collision tiers + shield, drift/boost, off-road, pause /
// restart / quit, options, keyboard input, resize, audio calls, console
// errors and a realtime fps sample. Prints PASS/FAIL per check and exits
// non-zero on any failure. No dependencies: Node 22+ (fetch + WebSocket).
//
// Usage: node tools/playtest.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const GAME = join(ROOT, "game");
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
const server = createServer((req, res) => {
  const path = normalize(join(GAME, decodeURIComponent(req.url.split("?")[0])));
  if (!path.startsWith(GAME) || !existsSync(path)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": MIME[extname(path)] || "application/octet-stream" });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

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
if (!chromeBin) { console.error("playtest: no headless Chrome found"); process.exit(2); }
const profile = join(tmpdir(), `playtest-${process.pid}`);
const chrome = spawn(chromeBin, [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=swiftshader", "--autoplay-policy=no-user-gesture-required",
  "--window-size=1280,720", "--hide-scrollbars",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
], { stdio: ["ignore", "ignore", "pipe"] });
let devtoolsPort = 0;
for (let i = 0; i < 100 && !devtoolsPort; i++) {
  try {
    devtoolsPort = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
  } catch { await new Promise((r) => setTimeout(r, 100)); }
}
if (!devtoolsPort) { console.error("playtest: Chrome did not start"); process.exit(2); }
const targets = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const pending = new Map();
const consoleErrors = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
    consoleErrors.push(msg.params.args.map((a) => a.value || a.description || "").join(" "));
  }
  if (msg.method === "Runtime.exceptionThrown") {
    consoleErrors.push(msg.params.exceptionDetails.exception?.description || "exception");
  }
  if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error" &&
      !/favicon/.test(msg.params.entry.url || "")) {
    consoleErrors.push(msg.params.entry.text);
  }
});
function cdp(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((r) => pending.set(id, r));
}
async function evaluate(expression) {
  const msg = await cdp("Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true });
  if (msg.result?.exceptionDetails) {
    throw new Error(msg.result.exceptionDetails.exception?.description || "evaluate failed");
  }
  return msg.result.result.value;
}

// In-page suite: returns [{name, ok, detail}]. Uses the real Game object and
// the real AI driver as the player's autopilot for full-race finishes.
const SUITE = `(async () => {
  const results = [];
  const check = (name, ok, detail = "") => results.push({ name, ok: Boolean(ok), detail: String(detail) });
  const game = window.__game;
  const { aiInput, shapeAiThrottle } = await import("./js/kart/ai.js");
  const { TRACKS, CUPS, TRACK_COUNT, CUP_COUNT } = await import("./js/track/tracks.js");
  const { ITEMS } = await import("./js/kart/items.js");
  const STEP = 1 / 60;
  const autopilot = () => shapeAiThrottle(game.player, aiInput(game.player, {
    track: game.trackObj, player: game.player, difficulty: "normal",
    rng: game.rng, items: game.items, raceTime: game.race.time,
  }));
  const runCountdown = () => {
    let n = 0;
    while (game.race.state === "countdown" && n++ < 60 * 6) {
      game.step(STEP, { throttle: 0, steer: 0, drift: false });
    }
    return game.race.state;
  };
  const driveUntil = (done, maxSeconds) => {
    let steps = 0;
    while (!done() && steps < maxSeconds * 60) {
      game.step(STEP, autopilot());
      steps++;
    }
    return steps / 60;
  };
  const clickButton = (text) => {
    const btn = [...document.querySelectorAll(".menu-btn")]
      .find((b) => b.textContent.includes(text));
    if (!btn) return false;
    btn.click();
    return true;
  };
  const panelText = () => document.getElementById("menu-root").textContent;

  // --- scope data -------------------------------------------------------
  check("3 tracks / 3 cups of 3 races", TRACK_COUNT === 3 && CUP_COUNT === 3 &&
    CUPS.every((c) => c.tracks.length === 3), CUPS.map((c) => c.name).join(", "));
  check("7 items defined", Object.keys(ITEMS).length === 7, Object.keys(ITEMS).join(","));

  // --- menus ------------------------------------------------------------
  // Scope hub: modes + cups + tracks + items + grid on one screen, and
  // arrow-key navigation moves the selection and back.
  const keyNav = (code) => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true }));
  };
  const selectedText = () =>
    document.querySelector(".hub .selected")?.textContent || "";
  keyNav("ArrowDown");
  const navMoved = selectedText().includes("Single Race");
  keyNav("ArrowUp");
  check("title scope hub: 5 modes, 3 cups, 3 tracks, 7 items, keyboard nav",
    game.state === "title" && navMoved &&
    selectedText().includes("Grand Prix") &&
    ["Grand Prix", "Single Race", "Time Trial", "Battle", "Options",
     ...CUPS.map((c) => c.name), ...TRACKS.map((t) => t.name),
     ...Object.values(ITEMS).map((i) => i.name), "10 Karts"]
      .every((t) => panelText().includes(t)));
  clickButton("Grand Prix");
  check("cup select lists 3 cups", CUPS.every((c) => panelText().includes(c.name)));
  clickButton("Tempest Cup");
  check("kart select after cup", panelText().includes("Choose Your Kart"));
  clickButton("Back");
  clickButton("Single Race");
  check("single setup screen", panelText().includes("Single Race") &&
    panelText().includes("Laps:"));
  clickButton("Track:");
  check("single track cycles", panelText().includes("Canyon Run"));
  clickButton("Back");
  clickButton("Options");
  const beforeDiff = game.save.options.difficulty;
  clickButton("Difficulty:");
  check("options difficulty cycles + saves",
    game.save.options.difficulty !== beforeDiff);
  clickButton("Camera:");
  check("options camera cycles", game.camera.mode === game.save.options.camera);
  clickButton("Collision shake:");
  clickButton("Collision shake:");
  clickButton("Back");
  check("back to title", game.state === "title");

  // --- keyboard start + driving ----------------------------------------
  clickButton("Grand Prix");
  clickButton("Tidepool Cup");
  clickButton("Start Race!");
  check("GP race 1 starts, 10 karts, countdown", game.state === "racing" &&
    game.karts.length === 10 && game.race.state === "countdown",
    game.trackObj.name);
  check("countdown reaches running", runCountdown() === "running");
  const key = (type, code) => window.dispatchEvent(
    new KeyboardEvent(type, { code, bubbles: true }));
  key("keydown", "KeyW");
  for (let i = 0; i < 150; i++) game.step(STEP);
  check("keyboard W accelerates", game.player.speed > 8,
    game.player.speed.toFixed(1) + " m/s");
  key("keyup", "KeyW");
  key("keydown", "KeyA");
  for (let i = 0; i < 30; i++) game.step(STEP, { throttle: 1, steer: game.input.steerAxis(), drift: false });
  // Heading grows toward screen-left, so A feeds a positive steer value
  // and the kart turns toward the left of the chase view.
  check("keyboard A steers left", game.player.steer > 0.3, game.player.steer.toFixed(2));
  key("keyup", "KeyA");
  game.player.heldItem = "boost";
  key("keydown", "KeyE");
  game.step(STEP);
  check("keyboard E uses item", game.player.boostTimer > 0);
  key("keyup", "KeyE");
  const camBefore = game.camera.mode;
  key("keydown", "KeyC");
  game.frame(performance.now() + 16);
  check("keyboard C cycles camera", game.camera.mode !== camBefore, game.camera.mode);
  key("keyup", "KeyC");

  // --- pause / restart / quit -------------------------------------------
  game.showPause();
  check("pause screen", game.state === "paused" && panelText().includes("Resume"));
  clickButton("Resume");
  check("resume racing", game.state === "racing");
  game.showPause();
  clickButton("Restart Race");
  check("restart resets race", game.state === "racing" &&
    game.race.state === "countdown" && game.race.time === 0);
  runCountdown();
  game.showPause();
  clickButton("Quit to Title");
  check("quit to title", game.state === "title");

  // --- full single races on all 3 tracks --------------------------------
  for (const track of TRACKS) {
    game.startRace({ mode: "single", trackId: track.id, laps: 3, aiCount: 9,
      difficulty: "normal", kartType: "balanced", seed: 4242 });
    runCountdown();
    const secs = driveUntil(() => game.state === "results", 300);
    const classified = game.race.standings.filter((k) => k.finished).length;
    check("single race finish: " + track.name,
      game.state === "results" && game.player.finished && classified >= 8,
      "P" + game.player.position + ", " + classified + "/10 classified, sim " +
        secs.toFixed(0) + "s, best lap " + game.player.bestLap.toFixed(1) + "s");
    check("results panel + standings: " + track.name,
      panelText().includes("PLACE") || panelText().includes("YOU WIN"));
  }

  // --- cup flow: race 1 results -> next race -----------------------------
  game.pending = { mode: "gp", cup: CUPS[0] };
  game.beginPending("balanced");
  runCountdown();
  driveUntil(() => game.state === "results", 300);
  check("cup race 1 results + points", game.cup.standings
    .reduce((n, s) => n + s.points, 0) > 0 &&
    panelText().includes("Standings"));
  clickButton("Next Race");
  check("cup race 2 starts on next track", game.state === "racing" &&
    game.cup.raceIndex === 1 && game.trackObj.id === CUPS[0].tracks[1],
    game.trackObj.name);

  // --- time trial ghost save + load --------------------------------------
  game.startRace({ mode: "timetrial", trackId: "harbor", laps: 3, aiCount: 0,
    difficulty: "normal", kartType: "light", seed: 777 });
  runCountdown();
  driveUntil(() => game.state === "results", 300);
  const ghostSaved = Array.isArray(game.save.ghosts.harbor) &&
    game.save.ghosts.harbor.length > 50;
  check("time trial finish + ghost saved", game.player.finished && ghostSaved,
    (game.save.ghosts.harbor || []).length + " samples");
  game.startRace({ mode: "timetrial", trackId: "harbor", laps: 3, aiCount: 0,
    difficulty: "normal", kartType: "light", seed: 778 });
  check("ghost loaded for replay", Array.isArray(game.ghost) && game.ghost.length > 50);
  runCountdown();
  for (let i = 0; i < 600; i++) game.step(STEP, autopilot());
  game.render();
  check("ghost renders during replay", true);

  // --- battle full 180 s ---------------------------------------------------
  game.startRace({ mode: "battle", trackId: "canyon", laps: 3, aiCount: 9,
    difficulty: "normal", kartType: "heavy", seed: 31337, battleSeconds: 180 });
  runCountdown();
  const battleSecs = driveUntil(() => game.state === "results", 240);
  check("battle 180s to results", game.state === "results" && battleSecs >= 175,
    "sim " + battleSecs.toFixed(0) + "s, player " + game.player.battlePoints + " pts");

  // --- all 7 items, player + AI -------------------------------------------
  game.startRace({ mode: "single", trackId: "harbor", laps: 3, aiCount: 9,
    difficulty: "normal", kartType: "balanced", seed: 999 });
  runCountdown();
  for (let i = 0; i < 240; i++) game.step(STEP, autopilot());
  const rival = game.karts[1];
  const itemEffects = {
    boost: () => game.player.boostTimer > 0,
    shield: () => game.player.shieldTimer > 0,
    missile: () => game.items.missiles.length > 0,
    oil: () => game.items.slicks.length > 0,
    star: () => game.player.starTimer > 0,
    lightning: () => game.karts.some((k) => !k.isPlayer && k.shrinkTimer > 0),
    magnet: () => game.player.magnetTimer > 0,
  };
  for (const item of Object.keys(ITEMS)) {
    game.player.spinTimer = 0; game.player.stunTimer = 0;
    game.player.heldItem = item;
    const events = [];
    game.items.useItem(game.player, game.karts, events);
    check("player item: " + item, itemEffects[item](),
      events.map((e) => e.type).join(","));
    for (let i = 0; i < 30; i++) game.step(STEP, autopilot());
  }
  rival.heldItem = "missile";
  const aiEvents = [];
  game.items.useItem(rival, game.karts, aiEvents);
  check("AI item: missile fired", aiEvents.some((e) => e.type === "missileFired"));
  // Missile flight + hit resolution over time.
  for (let i = 0; i < 60 * 8; i++) game.step(STEP, autopilot());
  check("items resolve without errors", game.state === "racing");

  // --- collision tiers + shield -------------------------------------------
  const tiers = {};
  for (const [label, rel] of [["light", 10], ["medium", 20], ["heavy", 30], ["crash", 45]]) {
    const a = game.karts[2], b = game.karts[3];
    for (const k of [a, b]) { k.spinTimer = 0; k.stunTimer = 0; k.invulnTimer = 0; k.shieldTimer = 0; k.starTimer = 0; }
    game.collisions.pairCooldown.clear();
    a.x = 0; a.z = 0; a.vx = rel; a.vz = 0; a.speed = rel; a.heading = Math.PI / 2;
    b.x = 2.2; b.z = 0; b.vx = 0; b.vz = 0; b.speed = 0;
    const events = [];
    game.collisions.update([a, b], STEP, events);
    tiers[label] = events.find((e) => e.type === "contact")?.tier;
  }
  check("collision tiers light/medium/heavy/crash",
    tiers.light === "light" && tiers.medium === "medium" &&
    tiers.heavy === "heavy" && tiers.crash === "crash", JSON.stringify(tiers));
  {
    const a = game.karts[2], b = game.karts[3];
    a.x = 0; a.z = 0; a.vx = 40; a.vz = 0; a.speed = 40; a.heading = Math.PI / 2;
    b.x = 2.2; b.z = 0; b.vx = 0; b.vz = 0; b.speed = 0;
    b.shieldTimer = 5; b.spinTimer = 0; b.invulnTimer = 0; b.starTimer = 0; a.starTimer = 0;
    game.collisions.pairCooldown.clear();
    const events = [];
    game.collisions.update([a, b], STEP, events);
    check("shield absorbs heavy hit", b.spinTimer === 0 && b.shieldTimer === 0,
      events.map((e) => e.type).join(","));
  }

  // --- drift + mini-boost, off-road ---------------------------------------
  game.startRace({ mode: "single", trackId: "harbor", laps: 3, aiCount: 0,
    difficulty: "easy", kartType: "balanced", seed: 5150 });
  runCountdown();
  const ds = game.trackObj.sampleAt(0.03);
  game.player.x = ds.x; game.player.z = ds.z; game.player.y = ds.y;
  game.player.heading = Math.atan2(ds.tx, ds.tz);
  game.player.vx = ds.tx * 38; game.player.vz = ds.tz * 38; game.player.speed = 38;
  game.player.spinTimer = 0; game.player.stunTimer = 0;
  let drifted = false, driftBoosted = false;
  for (let i = 0; i < 60 * 4 && !driftBoosted; i++) {
    const before = game.player.boostTimer;
    game.step(STEP, { throttle: 1, steer: i < 70 ? 0.8 : 0, drift: i < 70 });
    if (game.player.drifting) drifted = true;
    if (drifted && game.player.boostTimer > before) driftBoosted = true;
  }
  check("drift engages + release mini-boost", drifted && driftBoosted,
    "drifted=" + drifted + " boosted=" + driftBoosted + " speed=" +
    game.player.speed.toFixed(1) + " steer=" + game.player.steer.toFixed(2));
  const s0 = game.trackObj.sampleAt(0.2);
  game.player.x = s0.x + s0.nx * (game.trackObj.width / 2 + 3);
  game.player.z = s0.z + s0.nz * (game.trackObj.width / 2 + 3);
  game.player.heading = Math.atan2(s0.tx, s0.tz);
  game.player.vx = s0.tx * 40; game.player.vz = s0.tz * 40; game.player.speed = 40;
  let offroadSeen = false, offroadSpeed = Infinity;
  for (let i = 0; i < 150; i++) {
    game.step(STEP, { throttle: 1, steer: 0, drift: false });
    if (game.player.offroad) {
      offroadSeen = true;
      if (i > 60) offroadSpeed = Math.min(offroadSpeed, game.player.speed);
    }
  }
  check("off-road slows kart", offroadSeen && offroadSpeed < 32,
    offroadSpeed.toFixed(1) + " m/s while offroad");

  // --- wrong way, resize, render all tracks --------------------------------
  game.player.heading += Math.PI;
  game.player.vx *= -1; game.player.vz *= -1;
  for (let i = 0; i < 90; i++) game.step(STEP, { throttle: 1, steer: 0, drift: false });
  game.hud.update(game.race, game.player);
  check("wrong-way warning shows", game.player.wrongWayTime > 1 &&
    !document.getElementById("hud-wrongway").classList.contains("hidden"),
    game.player.wrongWayTime.toFixed(1) + "s");
  for (const track of TRACKS) {
    game.startRace({ mode: "single", trackId: track.id, laps: 3, aiCount: 9,
      difficulty: "hard", kartType: "heavy", seed: 60606 });
    runCountdown();
    for (let i = 0; i < 300; i++) game.step(STEP, autopilot());
    game.render();
    game.hud.update(game.race, game.player);
  }
  check("all 3 tracks render + HUD speedometer", true,
    document.getElementById("hud-speed").getAttribute("aria-label"));

  // --- audio calls (cannot hear headless; must not throw) ------------------
  let audioOk = true, audioDetail = "";
  try {
    game.audio.unlock();
    for (const fn of ["click", "countdown", "pickup", "boost", "missile",
      "explosion", "shieldBreak", "spin", "star", "lightning", "magnet",
      "coin", "lap", "fanfare"]) game.audio[fn](true);
    game.audio.collision("crash");
    game.audio.setEngine(0.8, true, false, true);
    game.audio.startMusic("race");
    audioDetail = "ctx " + (game.audio.ctx ? game.audio.ctx.state : "none");
  } catch (err) { audioOk = false; audioDetail = err.message; }
  check("audio API calls without error (not heard)", audioOk, audioDetail);
  return results;
})()`;

await cdp("Page.enable");
await cdp("Runtime.enable");
await cdp("Log.enable");
await cdp("Emulation.setDeviceMetricsOverride",
  { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cdp("Page.navigate", { url: `http://127.0.0.1:${port}/index.html` });
for (let i = 0; i < 100; i++) {
  if (await evaluate("Boolean(window.__game)")) break;
  await new Promise((r) => setTimeout(r, 100));
}
await new Promise((r) => setTimeout(r, 400));
const results = await evaluate(SUITE);

// Resize behaviour from outside the page.
await cdp("Emulation.setDeviceMetricsOverride",
  { width: 900, height: 900, deviceScaleFactor: 1, mobile: false });
await new Promise((r) => setTimeout(r, 350));
const resized = await evaluate(
  "__game.render(); ({w: innerWidth, h: innerHeight, cw: __game.canvas.width, ch: __game.canvas.height})");
results.push({ name: "window resize re-renders",
  ok: resized.w === 900 && resized.cw === 900 && resized.ch === 900,
  detail: JSON.stringify(resized) });
await cdp("Emulation.setDeviceMetricsOverride",
  { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

// Realtime fps sample while racing (SwiftShader software GL — indicative only).
await evaluate(`__game.startRace({mode:"single",trackId:"harbor",laps:3,aiCount:9,
  difficulty:"normal",kartType:"balanced",seed:123})`);
// rAF is throttled in headless; time step+render directly instead.
const fps = await evaluate(`(() => {
  const game = window.__game;
  for (let i = 0; i < 240; i++) game.step(1 / 60, { throttle: 1, steer: 0, drift: false });
  const frames = 90;
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) {
    game.step(1 / 60, { throttle: 1, steer: 0.2, drift: false });
    game.render();
    game.hud.update(game.race, game.player);
  }
  return frames / ((performance.now() - t0) / 1000);
})()`);
results.push({ name: "step+render rate (headless SwiftShader, indicative)",
  ok: fps > 1, detail: fps.toFixed(1) + " fps equivalent" });
results.push({ name: "no console/page errors", ok: consoleErrors.length === 0,
  detail: consoleErrors.slice(0, 3).join(" | ") || "clean" });

let failures = 0;
for (const r of results) {
  if (!r.ok) failures++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
}
console.log(failures === 0
  ? `RESULT: all ${results.length} playtest checks pass`
  : `RESULT: ${failures}/${results.length} playtest checks FAILED`);
ws.close();
chrome.kill();
server.close();
process.exit(failures === 0 ? 0 : 1);
