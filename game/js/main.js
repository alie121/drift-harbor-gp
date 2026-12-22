// main.js — boot, game state machine, fixed-step simulation loop, event effects
// and rendering. Modes: Grand Prix cups, Single Race, Time Trial with ghost,
// Battle, Options. Screenshot scenes live in screenshots-scene.js (?shot=...).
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
    const field = config.mode === "timetrial" ? 1 : 1 + (config.aiCount ?? 9);
    this.karts = [];
    const types = ["light", "balanced", "heavy"];
    for (let i = 0; i < field; i++) {
      const isPlayer = i === 0;
      const kart = new Kart(RACERS[i], isPlayer ? config.kartType : types[i % 3], isPlayer);
      // Player starts mid-grid so the cover shows rivals ahead and behind.
      const slotIndex = config.mode === "timetrial" ? 0 : isPlayer ? 4 : i < 4 ? i : i + 1;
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
    this.camera.update(this.player, dt);
    this.audio.setEngine(
      clamp(this.player.speed / 52, -0.3, 1.2),
      this.player.drifting, this.player.scraping,
      this.state === "racing" && this.race.state !== "results");
  }

  emitKartFx(kart, dt) {
    const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
    if (kart.drifting && Math.abs(kart.speed) > 14) {
      const tier = kart.driftTime > 1.7 ? 0xb46bff : kart.driftTime > 1.05 ? 0xff8c1a : 0x54c8ff;
      this.particles.burst(kart.x - fx * 1.2, kart.y + 0.35, kart.z - fz * 1.2,
        2, tier, 3.2, 0.4, "spark", 0.15);
    }
    if (kart.boostTimer > 0) {
      this.particles.burst(kart.x - fx * 1.9, kart.y + 0.55, kart.z - fz * 1.9,
        2, 0xffa53e, 2.2, 0.32, "flame", 0.34);
    }
    if (kart.offroad && Math.abs(kart.speed) > 10 && this.rng() < 0.75) {
      this.particles.burst(kart.x - fx * 1.2, kart.y + 0.3, kart.z - fz * 1.2,
        1, 0xcbb27a, 2.2, 0.5, "dust", 0.26);
    }
    if (kart.scraping && Math.abs(kart.speed) > 12 && this.rng() < 0.8) {
      this.particles.burst(kart.x, kart.y + 0.6, kart.z, 1, 0xffd23e, 5, 0.35, "spark", 0.13);
    }
  }

  handleEvents(events) {
    for (const e of events) {
      const mine = e.kart?.isPlayer || e.a?.isPlayer || e.b?.isPlayer;
      switch (e.type) {
        case "countdown":
          this.audio.countdown(e.count === 0);
          this.hud.flash(e.count === 0 ? "GO!" : String(e.count), 0.85);
          break;
        case "go":
          this.hud.flash("GO!", 0.9);
          break;
        case "contact": {
          const counts = { light: 5, medium: 14, heavy: 32, crash: 42 };
          const sparkSize = { light: 0.17, medium: 0.2, heavy: 0.24, crash: 0.26 }[e.tier];
          this.particles.burst(e.x, e.y, e.z, counts[e.tier], 0xffd23e, 12, 0.75, "spark", sparkSize);
          if (e.tier === "heavy" || e.tier === "crash") {
            this.particles.burst(e.x, e.y, e.z, 14, 0xff8c1a, 9, 0.7, "spark", 0.21);
          }
          if (e.tier !== "light") {
            this.particles.burst(e.x, e.y - 0.3, e.z, 12, 0xd8c9a8, 5, 0.85, "dust", 0.45);
          }
          if (e.tier === "heavy" || e.tier === "crash") {
            this.particles.shockwave(e.x, Math.max(e.a.y, e.b.y), e.z, 0xffd23e, e.tier === "crash" ? 10 : 7.5, 0.75);
            this.particles.shockwave(e.x, Math.max(e.a.y, e.b.y), e.z, 0xffffff, e.tier === "crash" ? 6.5 : 5, 0.6);
          }
          if (mine) {
            this.audio.collision(e.tier);
            this.camera.addTrauma({ light: 0.1, medium: 0.32, heavy: 0.62, crash: 1 }[e.tier]);
            if (e.tier === "crash") this.flashVignette();
          }
          break;
        }
        case "wallHit":
          this.particles.burst(e.kart.x, e.kart.y + 0.7, e.kart.z, 8, 0xffd23e, 7, 0.45, "spark", 0.15);
          if (mine) {
            this.audio.collision(e.impact > 26 ? "heavy" : e.impact > 15 ? "medium" : "light");
            this.camera.addTrauma(clamp(e.impact / 60, 0.08, 0.55));
          }
          break;
        case "shieldBreak":
          this.particles.burst(e.kart.x, e.kart.y + 1.2, e.kart.z, 20, 0x54c8ff, 8, 0.6, "spark", 0.18);
          if (mine) { this.audio.shieldBreak(); this.hud.flash("SHIELD DOWN!", 0.9); }
          break;
        case "pickup":
          this.particles.burst(e.x, e.y, e.z, 10, 0x18c8e8, 4.5, 0.5, "spark", 0.16);
          if (mine) this.audio.pickup();
          break;
        case "boostUsed": case "padBoost": case "driftBoost":
          if (mine) this.audio.boost();
          break;
        case "missileFired":
          if (mine) this.audio.missile();
          break;
        case "missileHit":
          this.particles.burst(e.x, e.y, e.z, 26, 0xff8c1a, 10, 0.7, "spark", 0.2);
          this.particles.burst(e.x, e.y, e.z, 10, 0x555f6e, 4, 0.9, "smoke", 0.5);
          this.particles.shockwave(e.x, e.kart.y, e.z, 0xffa53e, 6);
          if (mine || e.owner?.isPlayer) {
            this.audio.explosion();
            if (mine) { this.camera.addTrauma(0.65); this.hud.flash("MISSILE HIT!", 1); }
          }
          break;
        case "oilHit":
          this.particles.burst(e.x, e.y, e.z, 12, 0x2b2f36, 5, 0.6, "dust", 0.35);
          if (mine) { this.audio.spin(); this.hud.flash("OIL SLICK!", 1); }
          break;
        case "impact":
          if (mine && e.kart.spinTimer > 0) this.audio.spin();
          break;
        case "lap":
          this.audio.lap();
          this.hud.flash(e.final ? "FINAL LAP!" : `LAP ${e.kart.lap}`, 1.4);
          break;
        case "kartFinished":
          if (mine) {
            this.audio.fanfare();
            this.hud.flash("FINISH!", 2.4);
            this.particles.burst(e.kart.x, e.kart.y + 2.5, e.kart.z, 42, 0xffd23e, 9, 1.1, "confetti", 0.2);
          }
          break;
        case "raceResults":
          this.onRaceResults();
          break;
      }
    }
  }

  flashVignette() {
    this.vignette.style.opacity = "1";
    setTimeout(() => { this.vignette.style.opacity = "0"; }, 180);
  }

  // ------------------------------------------------------------- rendering
  render() {
    const palette = this.trackObj ? this.trackObj.palette : TRACKS[0].palette;
    this.renderer.beginFrame(palette);
    const vp = this.renderer.viewProjection(this.camera, this.camera.fov());
    if (this.trackObj) this.renderer.drawStatic(this.trackObj.mesh, vp);
    const dyn = [];
    if (this.karts) {
      for (const kart of this.karts) kart.draw(dyn, this.race ? this.race.time : 0);
      if (this.items) this.items.draw(dyn, this.race ? this.race.time : 0);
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
  showTitle() {
    this.state = "title";
    this.hud.hide();
    this.trackObj = this.track("harbor");
    this.karts = null;
    this.race = null;
    const panel = this.menus.panel(`
      <div class="game-title">DRIFT HARBOR GP</div>
      <div class="game-subtitle">10 karts · 3 tracks · 4 items · 3 cups</div>`);
    this.menus.buttonList(panel, [
      { label: "Grand Prix", sub: "Three cups, three tracks each, points for 10 places",
        action: () => this.showCups() },
      { label: "Single Race", sub: "Pick a track, laps, rivals and difficulty",
        action: () => this.showSingleSetup() },
      { label: "Time Trial", sub: "Solo against your own ghost",
        action: () => this.showTrackSelect("timetrial") },
      { label: "Battle", sub: "3 minutes — hits cost points, most points wins",
        action: () => this.showTrackSelect("battle") },
      { label: "Options", sub: "Difficulty, camera, volume, keys",
        action: () => this.showOptions() },
    ]);
    const note = document.createElement("div");
    note.className = "menu-note";
    note.innerHTML = "Click to start · Drive <b>WASD / arrows</b> · Drift <b>Shift</b> · " +
      "Item <b>E</b> · Camera <b>C</b> · Pause <b>Esc</b>";
    panel.appendChild(note);
    this.audio.startMusic("title");
  }

  showCups() {
    this.state = "menu";
    const panel = this.menus.panel(`<h2>Choose a Cup</h2>`);
    this.menus.buttonList(panel, [
      ...CUPS.map((cup) => ({
        label: cup.name,
        sub: `${cup.tracks.map((t) => trackById(t).name).join(" → ")} · ${cup.laps} laps · ${DIFFICULTY[cup.difficulty].name}` +
          (this.save.cups[cup.id] ? ` · best ${this.save.cups[cup.id]} pts` : ""),
        action: () => {
          this.pending = { mode: "gp", cup };
          this.showKartSelect();
        },
      })),
      { label: "Back", action: () => this.showTitle() },
    ], () => this.showTitle());
  }

  showTrackSelect(mode) {
    this.state = "menu";
    const panel = this.menus.panel(`<h2>${mode === "battle" ? "Battle Arena" : "Time Trial Track"}</h2>`);
    this.menus.buttonList(panel, [
      ...TRACKS.map((t) => ({
        label: t.name,
        sub: t.tagline + (this.save.bestLap[t.id] ? ` · best lap ${formatTime(this.save.bestLap[t.id])}` : ""),
        action: () => {
          this.pending = { mode, trackId: t.id };
          this.showKartSelect();
        },
      })),
      { label: "Back", action: () => this.showTitle() },
    ], () => this.showTitle());
  }

  showSingleSetup() {
    this.state = "menu";
    const p = this.pending.single || (this.pending.single = {
      trackId: "harbor", laps: 3, aiCount: 9,
      difficulty: this.save.options.difficulty,
    });
    const panel = this.menus.panel(`<h2>Single Race</h2>`);
    const cycle = (list, value) => list[(list.indexOf(value) + 1) % list.length];
    this.menus.buttonList(panel, [
      { label: `Track: ${trackById(p.trackId).name}`, sub: trackById(p.trackId).tagline,
        action: () => { p.trackId = cycle(TRACKS.map((t) => t.id), p.trackId); this.showSingleSetup(); } },
      { label: `Laps: ${p.laps}`, action: () => { p.laps = p.laps % 5 + 1; this.showSingleSetup(); } },
      { label: `Rivals: ${p.aiCount}`, sub: "0–9 AI karts (10 on the grid with you)",
        action: () => { p.aiCount = (p.aiCount + 1) % 10; this.showSingleSetup(); } },
      { label: `Difficulty: ${DIFFICULTY[p.difficulty].name}`,
        action: () => { p.difficulty = cycle(["easy", "normal", "hard"], p.difficulty); this.showSingleSetup(); } },
      { label: "Choose Kart →", action: () => {
          this.pending = { mode: "single", ...p };
          this.showKartSelect();
        } },
      { label: "Back", action: () => this.showTitle() },
    ], () => this.showTitle());
  }

  showKartSelect() {
    this.state = "menu";
    const panel = this.menus.panel(`<h2>Choose Your Kart</h2>`);
    const cards = document.createElement("div");
    cards.className = "kart-cards";
    panel.appendChild(cards);
    const chosen = { type: this.pending.kartType || "balanced" };
    const cardEls = {};
    for (const [id, t] of Object.entries(KART_TYPES)) {
      const card = document.createElement("button");
      card.className = "kart-card" + (id === chosen.type ? " selected" : "");
      card.innerHTML = `<div class="kc-name">${t.name}</div><div class="kc-stats">
        Top speed ${Math.round(t.topSpeed * 3.6)} km/h<br>
        Acceleration ${"●".repeat(Math.round(t.accel / 9))}${"○".repeat(4 - Math.round(t.accel / 9))}<br>
        Handling ${"●".repeat(Math.round(t.handling * 3))}${"○".repeat(4 - Math.round(t.handling * 3))}<br>
        Weight ${t.weight.toFixed(2)}×</div>`;
      card.addEventListener("click", () => {
        chosen.type = id;
        this.audio.unlock();
        this.audio.click();
        for (const el of Object.values(cardEls)) el.classList.remove("selected");
        card.classList.add("selected");
      });
      cardEls[id] = card;
      cards.appendChild(card);
    }
    this.menus.buttonList(panel, [
      { label: "Start Race!", action: () => this.beginPending(chosen.type) },
      { label: "Back", action: () => this.showTitle() },
    ], () => this.showTitle());
  }

  beginPending(kartType) {
    const p = this.pending;
    if (p.mode === "gp") {
      this.cup = {
        def: p.cup, raceIndex: 0, kartType,
        standings: RACERS.map((r) => ({ name: r.name, points: 0, bestFinish: 99 })),
      };
      this.startCupRace();
    } else {
      this.cup = null;
      this.startRace({
        mode: p.mode, trackId: p.trackId, kartType,
        laps: p.mode === "timetrial" ? 3 : (p.laps ?? 3),
        aiCount: p.mode === "battle" ? 9 : (p.aiCount ?? 9),
        difficulty: p.difficulty || this.save.options.difficulty,
        battleSeconds: 180,
      });
    }
  }

  startCupRace() {
    const cup = this.cup;
    this.startRace({
      mode: "gp",
      trackId: cup.def.tracks[cup.raceIndex],
      laps: cup.def.laps,
      aiCount: 9,
      difficulty: cup.def.difficulty,
      kartType: cup.kartType,
      seed: 555000 + cup.raceIndex * 131,
    });
  }

  showOptions() {
    this.state = "menu";
    const o = this.save.options;
    const panel = this.menus.panel(`<h2>Options</h2>`);
    const pct = (v) => `${Math.round(v * 100)}%`;
    const cycle = (list, value) => list[(list.indexOf(value) + 1) % list.length];
    const save = () => { storeSave(this.save); this.applyOptions(); };
    const items = [
      { label: `Difficulty: ${DIFFICULTY[o.difficulty].name}`,
        action: () => { o.difficulty = cycle(["easy", "normal", "hard"], o.difficulty); save(); this.showOptions(); } },
      { label: `Camera: ${o.camera}`,
        action: () => { o.camera = cycle(["chase", "close", "cockpit"], o.camera); save(); this.showOptions(); } },
      { label: `Music volume: ${pct(o.musicVolume)}`,
        action: () => { o.musicVolume = o.musicVolume >= 1 ? 0 : Math.round((o.musicVolume + 0.1) * 10) / 10; save(); this.showOptions(); } },
      { label: `Effects volume: ${pct(o.sfxVolume)}`,
        action: () => { o.sfxVolume = o.sfxVolume >= 1 ? 0 : Math.round((o.sfxVolume + 0.1) * 10) / 10; save(); this.showOptions(); } },
      { label: `Collision shake: ${o.shake ? "on" : "off"}`,
        action: () => { o.shake = !o.shake; save(); this.showOptions(); } },
    ];
    for (const action of ["accelerate", "brake", "left", "right", "drift", "item"]) {
      items.push({
        label: `Key ${action}: ${o.keys[action][0]}`,
        sub: "Select, then press the new key",
        action: () => {
          this.hud.flash("PRESS A KEY", 2);
          this.input.captureNextKey((code) => {
            o.keys[action] = [code, ...o.keys[action].slice(1)];
            this.input.bindings = o.keys;
            save();
            this.showOptions();
          });
        },
      });
    }
    items.push({
      label: "Reset save data",
      sub: "Clears best laps, ghosts, cups and options",
      action: () => {
        this.save = resetSave();
        this.input.bindings = this.save.options.keys;
        this.applyOptions();
        this.showOptions();
      },
    });
    items.push({ label: "Back", action: () => this.showTitle() });
    this.menus.buttonList(panel, items, () => this.showTitle());
  }

  applyOptions() {
    const o = this.save.options;
    this.audio.musicVolume = o.musicVolume;
    this.audio.sfxVolume = o.sfxVolume;
    this.audio.applyVolumes();
    this.camera.mode = o.camera;
    this.camera.shakeEnabled = o.shake;
  }

  showPause() {
    this.state = "paused";
    const panel = this.menus.panel(`<h2>Paused</h2>`);
    this.menus.buttonList(panel, [
      { label: "Resume", action: () => { this.menus.clear(); this.state = "racing"; } },
      { label: "Restart Race", action: () => this.startRace(this.config) },
      { label: "Quit to Title", action: () => this.showTitle() },
    ], () => { this.menus.clear(); this.state = "racing"; });
  }

  onRaceResults() {
    this.state = "results";
    this.audio.setEngine(0, false, false, false);
    this.audio.startMusic("results");
    const player = this.player;
    // Persist bests and the time-trial ghost.
    if (Number.isFinite(player.bestLap)) {
      const prev = this.save.bestLap[this.config.trackId];
      if (!prev || player.bestLap < prev) this.save.bestLap[this.config.trackId] = player.bestLap;
    }
    if (this.config.mode === "timetrial" && player.finished) {
      const prev = this.save.bestTotal[this.config.trackId];
      if (!prev || player.finishTime < prev) {
        this.save.bestTotal[this.config.trackId] = player.finishTime;
        this.save.ghosts[this.config.trackId] = this.race.ghostSamples;
      }
    }
    storeSave(this.save);
    this.showResultsPanel();
  }

  showResultsPanel() {
    const race = this.race;
    const player = this.player;
    const isCup = this.config.mode === "gp" && this.cup;
    if (isCup) {
      for (const kart of race.standings) {
        const entry = this.cup.standings.find((s) => s.name === kart.name);
        entry.points += pointsFor(kart.position);
        entry.bestFinish = Math.min(entry.bestFinish, kart.position);
      }
    }
    const headline = race.mode === "battle"
      ? (player.position === 1 ? "BATTLE CHAMPION!" : `${ordinal(player.position)} PLACE`)
      : player.position === 1 ? "YOU WIN!" : `${ordinal(player.position)} PLACE`;
    const rows = race.standings.map((kart) => `
      <tr class="${kart.isPlayer ? "me" : ""}">
        <td class="pos">${kart.position}</td><td>${kart.name}</td>
        <td>${race.mode === "battle" ? `${kart.battlePoints} pts`
          : kart.finished ? formatTime(kart.finishTime) : "—"}</td>
        <td class="pts">${isCup ? `+${pointsFor(kart.position)}` : ""}</td>
      </tr>`).join("");
    const cupRows = isCup ? cupStandings(this.cup.standings).slice(0, 5).map((s, i) => `
      <tr class="${s.name === "You" ? "me" : ""}">
        <td class="pos">${i + 1}</td><td>${s.name}</td><td class="pts">${s.points} pts</td>
      </tr>`).join("") : "";
    const panel = this.menus.panel(`
      <div class="big-finish">${headline}</div>
      <div class="game-subtitle">${this.trackObj.name} · ${race.mode === "battle" ? "Battle" : `${race.laps} laps`}</div>
      <table class="results-table">${rows}</table>
      <div class="menu-note">Your best lap <b>${formatTime(player.bestLap)}</b> ·
        total <b>${formatTime(player.finishTime || race.time)}</b> ·
        collisions <b>${player.collisions}</b></div>
      ${isCup ? `<h2 style="margin-top:14px">${this.cup.def.name} Standings</h2>
        <table class="results-table">${cupRows}</table>` : ""}`);
    panel.classList.add("results");
    const buttons = [];
    if (isCup && this.cup.raceIndex < 2) {
      buttons.push({ label: `Next Race: ${trackById(this.cup.def.tracks[this.cup.raceIndex + 1]).name}`,
        action: () => { this.cup.raceIndex++; this.startCupRace(); } });
    } else if (isCup) {
      const winner = cupStandings(this.cup.standings)[0];
      const mine = this.cup.standings.find((s) => s.name === "You");
      if (!this.save.cups[this.cup.def.id] || mine.points > this.save.cups[this.cup.def.id]) {
        this.save.cups[this.cup.def.id] = mine.points;
        storeSave(this.save);
      }
      buttons.push({ label: winner.name === "You" ? "🏆 Cup Champion! Back to Title" : "Back to Title",
        action: () => this.showTitle() });
    } else {
      buttons.push({ label: "Race Again", action: () => this.startRace(this.config) });
      buttons.push({ label: "Back to Title", action: () => this.showTitle() });
    }
    this.menus.buttonList(panel, buttons, () => this.showTitle());
  }

  // ------------------------------------------------------------- main loop
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const dtReal = Math.min(0.1, (now - (this.lastFrame || now)) / 1000);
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
      if (this.player) this.camera.update(this.player, dtReal);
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
