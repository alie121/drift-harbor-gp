// main.js — boot, fixed-step simulation loop and rendering. Menu screens live
// in modes/menu-screens.js, cup/results flow in modes/race-flow.js, event
// effects and ambient life in effects.js. Screenshot scenes: screenshots-scene.js.
import { Renderer } from "./engine/gl.js";
import { ChaseCamera } from "./engine/camera.js";
import { Input } from "./engine/input.js";
import { GameAudio } from "./engine/audio.js";
import { Particles } from "./engine/particles.js";
import { clamp, formatTime, makeRng, ordinal } from "./engine/math.js";
import { Track } from "./track/track.js";
import { TRACKS, CUPS, trackById } from "./track/tracks.js";
import { Kart, RACERS, KART_TYPES } from "./kart/physics.js";
import { CollisionSystem } from "./kart/collision.js";
import { ItemSystem } from "./kart/items.js";
import { aiInput, shapeAiThrottle, aiWantsItem, DIFFICULTY } from "./kart/ai.js";
import { Race } from "./race/race.js";
import { pointsFor, cupStandings } from "./race/scoring.js";
import { Hud } from "./ui/hud.js";
import { Menus } from "./ui/menus.js";
import { loadSave, storeSave, resetSave } from "./save.js";
import { setupShot } from "./screenshots-scene.js";
import { emitKartFx, handleRaceEvents, flashVignette, drawAmbientLife } from "./effects.js";
import {
  showTitleScreen, showCupSelect, showTrackSelect, showSingleSetup, showKartSelect,
} from "./modes/menu-screens.js";
import {
  beginPendingRace, startCupRace, showOptionsScreen, applyOptions,
  showPauseScreen, onRaceResults, showResultsPanel,
} from "./modes/race-flow.js";
import {
  ball, box, cone, ellipsoid, quad, rgb, shade, tri, tube,
} from "./engine/mesh.js";

const STEP = 1 / 60;

export class Game {
  constructor() {
    this.canvas = document.getElementById("gl-canvas");
    this.renderer = new Renderer(this.canvas);
    this.save = loadSave();
    this.audio = new GameAudio();
    this.audio.musicVolume = this.save.options.musicVolume;
    this.audio.sfxVolume = this.save.options.sfxVolume;
    this.input = new Input(this.save.options.keys);
    this.camera = new ChaseCamera();
    this.camera.mode = this.save.options.camera;
    this.camera.shakeEnabled = this.save.options.shake;
    this.hud = new Hud();
    this.menus = new Menus(document.getElementById("menu-root"), this.audio);
    this.vignette = document.getElementById("vignette");
    this.rng = makeRng(20261222);
    this.particles = new Particles(this.rng);
    this.collisions = new CollisionSystem();
    this.state = "title"; // title | menu | racing | paused | results
    this.trackCache = new Map();
    this.attractTime = 0;
    this.skids = []; // drift skid-mark quads, newest last, capped
    this.ambientTime = 0;
    this.pending = {}; // mode setup being chosen in menus
    this.cup = null;
    window.addEventListener("pointerdown", () => this.audio.unlock());
    window.addEventListener("keydown", () => this.audio.unlock());
  }

  track(id) {
    if (!this.trackCache.has(id)) {
      const track = new Track(trackById(id));
      track.mesh = this.renderer.makeStatic(track.buildGeometry());
      this.trackCache.set(id, track);
    }
    return this.trackCache.get(id);
  }

  // ------------------------------------------------------------- race setup
  startRace(config) {
    // config: {mode, trackId, laps, aiCount, difficulty, kartType, seed, battleSeconds}
    this.config = config;
    this.rng = makeRng(config.seed ?? 987654321);
    this.particles = new Particles(this.rng);
    this.collisions = new CollisionSystem();
    this.trackObj = this.track(config.trackId);
    this.items = new ItemSystem(this.trackObj, this.rng);
    this.items.reset();
    this.skids = [];
    this.skidPrev = {};
    const field = config.mode === "timetrial" ? 1 : 1 + (config.aiCount ?? 9);
    this.karts = [];
    const types = ["light", "balanced", "heavy"];
    for (let i = 0; i < field; i++) {
      const isPlayer = i === 0;
      const kart = new Kart(RACERS[i], isPlayer ? config.kartType : types[i % 3], isPlayer);
      // Grid order is field order: the player takes the front-row slot and
      // the nine rivals queue behind in racer order.
      const slotIndex = config.mode === "timetrial" ? 0 : i;
      const slot = this.trackObj.gridSlot(slotIndex % 10);
      kart.reset(slot.x, slot.z, slot.y, slot.heading, slot.sampleIdx);
      kart.position = slotIndex + 1;
      kart.aiOffset = (this.rng() - 0.5) * this.trackObj.width * 0.55;
      kart.aiSkill = 0.94 + this.rng() * 0.1;
      this.karts.push(kart);
    }
    this.player = this.karts[0];
    this.race = new Race(this.trackObj, this.karts, config);
    this.ghost = config.mode === "timetrial"
      ? (this.save.ghosts[config.trackId] || null) : null;
    this.camera.snapTo(this.player);
    this.menus.clear();
    this.hud.show();
    this.state = "racing";
    this.audio.startMusic("race");
    this.hud.flash(this.trackObj.name.toUpperCase(), 2.2);
  }

  playerInput() {
    return {
      throttle: (this.input.held("accelerate") ? 1 : 0) - (this.input.held("brake") ? 1 : 0),
      steer: this.input.steerAxis(),
      drift: this.input.held("drift"),
    };
  }

  /** One fixed simulation step. playerDrive overrides human input (shots/tests). */
  step(dt, playerDrive = null) {
    if (!this.race) return;
    const events = [];
    const racing = this.race.state !== "countdown" && this.race.state !== "results";
    for (const kart of this.karts) {
      let drive = { throttle: 0, steer: 0, drift: false };
      if (racing && !kart.finished) {
        if (kart.isPlayer) {
          drive = playerDrive || this.playerInput();
          if (!playerDrive && this.input.tapped("item")) {
            this.items.useItem(kart, this.karts, events);
          }
        } else {
          const ctx = {
            track: this.trackObj, player: this.player,
            difficulty: this.config.difficulty, rng: this.rng,
            items: this.items, raceTime: this.race.time,
          };
          drive = shapeAiThrottle(kart, aiInput(kart, ctx));
          if (aiWantsItem(kart, ctx, dt)) this.items.useItem(kart, this.karts, events);
        }
      } else if (kart.finished && !kart.isPlayer) {
        const ctx = {
          track: this.trackObj, player: this.player, difficulty: "easy",
          rng: this.rng, items: this.items, raceTime: this.race.time,
        };
        drive = shapeAiThrottle(kart, aiInput(kart, ctx));
      }
      kart.step(dt, drive, this.trackObj, events);
      this.emitKartFx(kart, dt);
    }
    if (racing) {
      this.collisions.update(this.karts, dt, events);
      this.items.update(dt, this.karts, events);
    }
    this.race.update(dt, events);
    this.particles.update(dt);
    this.handleEvents(events);
    this.camera.update(this.player, dt, false, this.trackObj);
    this.audio.setEngine(
      clamp(this.player.speed / 52, -0.3, 1.2),
      this.player.drifting, this.player.scraping,
      this.state === "racing" && this.race.state !== "results");
  }


  // Delegates to effects.js / modes/*.js (split for the source outline).
  emitKartFx(kart, dt) { return emitKartFx(this, kart, dt); }
  handleEvents(events) { return handleRaceEvents(this, events); }
  flashVignette() { return flashVignette(this); }
  drawAmbient(out, time) { return drawAmbientLife(this, out, time); }
  showTitle() { return showTitleScreen(this); }
  showCups() { return showCupSelect(this); }
  showTrackSelect(mode) { return showTrackSelect(this, mode); }
  showSingleSetup() { return showSingleSetup(this); }
  showKartSelect() { return showKartSelect(this); }
  beginPending(kartType) { return beginPendingRace(this, kartType); }
  startCupRace() { return startCupRace(this); }
  showOptions() { return showOptionsScreen(this); }
  applyOptions() { return applyOptions(this); }
  showPause() { return showPauseScreen(this); }
  onRaceResults() { return onRaceResults(this); }
  showResultsPanel() { return showResultsPanel(this); }

  render() {
    const palette = this.trackObj ? this.trackObj.palette : TRACKS[0].palette;
    const vp = this.renderer.viewProjection(this.camera, this.camera.fov());
    this.renderer.beginFrame(palette, this.camera, this.camera.fov());
    if (this.trackObj) this.renderer.drawStatic(this.trackObj.mesh, vp);
    const dyn = [];
    const time = this.race ? this.race.time : this.attractTime;
    this.drawAmbient(dyn, time);
    // Drift skid marks lying on the asphalt.
    for (const [x0, z0, x1, z1, y, nx, nz] of this.skids) {
      const w = 0.21;
      quad(dyn, [x0 - nx * w, y, z0 + nz * w], [x1 - nx * w, y, z1 + nz * w],
        [x1 + nx * w, y, z1 - nz * w], [x0 + nx * w, y, z0 - nz * w], rgb(0x232830));
    }
    if (this.karts) {
      for (const kart of this.karts) kart.draw(dyn, time);
      if (this.items) this.items.draw(dyn, time);
    }
    this.particles.draw(dyn);
    this.renderer.pushDynamic(dyn);
    this.renderer.drawDynamic(vp);
    // Alpha pass: shield bubbles and the time-trial ghost.
    const alpha = [];
    if (this.karts) {
      for (const kart of this.karts) kart.draw(alpha, 0, true);
      if (this.ghost && this.race && this.race.state === "running") {
        const idx = Math.min(this.ghost.length - 1, Math.floor(this.race.time / 0.1));
        if (idx >= 0) {
          const [gx, gz, gh, gy] = this.ghost[idx];
          const ghostKart = this.ghostKart || (this.ghostKart = new Kart(
            { name: "Ghost", color: 0xbfe6ff, suit: 0x5b7a99 }, "balanced", false));
          ghostKart.x = gx; ghostKart.z = gz; ghostKart.heading = gh;
          ghostKart.y = gy ?? 0; ghostKart.groundY = ghostKart.y;
          ghostKart.draw(alpha, this.race.time);
        }
      }
    }
    this.renderer.pushDynamic(alpha);
    this.renderer.drawDynamic(vp, 0.38);
  }

  // ------------------------------------------------------------- menus
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const dtReal = Math.min(0.1, (now - (this.lastFrame || now)) / 1000);
    this.ambientTime += dtReal;
    this.lastFrame = now;
    if (this.state === "racing") {
      if (this.input.tapped("pause") && this.race.state !== "results") {
        this.showPause();
      } else {
        if (this.input.tapped("camera")) {
          const mode = this.camera.cycleMode();
          this.save.options.camera = mode;
          storeSave(this.save);
          this.hud.flash(`CAMERA: ${mode.toUpperCase()}`, 0.9);
        }
        this.accumulator = (this.accumulator || 0) + dtReal;
        let steps = 0;
        while (this.accumulator >= STEP && steps < 5) {
          this.step(STEP);
          this.accumulator -= STEP;
          steps++;
        }
        if (steps === 5) this.accumulator = 0;
      }
    } else if (this.state === "title" || this.state === "menu") {
      // Attract camera: slow orbit over the harbor grid.
      this.attractTime += dtReal;
      const a = this.attractTime * 0.07;
      this.camera.eye = [Math.sin(a) * 95, 34, Math.cos(a) * 95];
      this.camera.target = [0, 2, 0];
      this.particles.update(dtReal);
    } else if (this.state === "results") {
      this.particles.update(dtReal);
      if (this.player) this.camera.update(this.player, dtReal, false, this.trackObj);
    }
    this.render();
    if (this.hud.root && !this.hud.root.classList.contains("hidden") && this.race && this.player) {
      this.hud.update(this.race, this.player);
    }
    this.input.endFrame();
  }
}

const game = new Game();
window.__game = game; // playtest hook (not shown in the UI)
const shot = new URLSearchParams(location.search).get("shot");
if (shot) {
  setupShot(game, shot);
  game.render();
  if (game.race && game.player) game.hud.update(game.race, game.player);
  window.__shotReady = true;
} else {
  game.showTitle();
  requestAnimationFrame((t) => game.frame(t));
}

