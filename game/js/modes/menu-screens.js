// menu-screens.js — title, cup, track, single-race setup and kart-select
// screens that fill in the pending race configuration.
import { TRACKS, CUPS, trackById } from "../track/tracks.js";
import { DIFFICULTY } from "../kart/ai.js";
import { KART_TYPES } from "../kart/physics.js";
import { formatTime } from "../engine/math.js";

export function showTitleScreen(game) {
  game.state = "title";
  game.hud.hide();
  game.trackObj = game.track("harbor");
  game.karts = null;
  game.race = null;
  const panel = game.menus.panel(`
    <div class="game-title">DRIFT HARBOR GP</div>
    <div class="game-subtitle">10 karts · 3 tracks · 7 items · coins · 3 cups</div>`);
  game.menus.buttonList(panel, [
    { label: "Grand Prix", sub: "Three cups, three tracks each, points for 10 places",
      action: () => showCupSelect(game) },
    { label: "Single Race", sub: "Pick a track, laps, rivals and difficulty",
      action: () => showSingleSetup(game) },
    { label: "Time Trial", sub: "Solo against your own ghost",
      action: () => showTrackSelect(game, "timetrial") },
    { label: "Battle", sub: "3 minutes — hits cost points, most points wins",
      action: () => showTrackSelect(game, "battle") },
    { label: "Options", sub: "Difficulty, camera, volume, keys",
      action: () => game.showOptions() },
  ]);
  const note = document.createElement("div");
  note.className = "menu-note";
  note.innerHTML = "Click to start · Drive <b>WASD / arrows</b> · Drift <b>Shift</b> · " +
    "Item <b>E</b> · Camera <b>C</b> · Pause <b>Esc</b>";
  panel.appendChild(note);
  game.audio.startMusic("title");
}

export function showCupSelect(game) {
  game.state = "menu";
  const panel = game.menus.panel(`<h2>Choose a Cup</h2>`);
  game.menus.buttonList(panel, [
    ...CUPS.map((cup) => ({
      label: cup.name,
      sub: `${cup.tracks.map((t) => trackById(t).name).join(" → ")} · ${cup.laps} laps · ${DIFFICULTY[cup.difficulty].name}` +
        (game.save.cups[cup.id] ? ` · best ${game.save.cups[cup.id]} pts` : ""),
      action: () => {
        game.pending = { mode: "gp", cup };
        showKartSelect(game);
      },
    })),
    { label: "Back", action: () => showTitleScreen(game) },
  ], () => showTitleScreen(game));
}

export function showTrackSelect(game, mode) {
  game.state = "menu";
  const panel = game.menus.panel(`<h2>${mode === "battle" ? "Battle Arena" : "Time Trial Track"}</h2>`);
  game.menus.buttonList(panel, [
    ...TRACKS.map((t) => ({
      label: t.name,
      sub: t.tagline + (game.save.bestLap[t.id] ? ` · best lap ${formatTime(game.save.bestLap[t.id])}` : ""),
      action: () => {
        game.pending = { mode, trackId: t.id };
        showKartSelect(game);
      },
    })),
    { label: "Back", action: () => showTitleScreen(game) },
  ], () => showTitleScreen(game));
}

export function showSingleSetup(game) {
  game.state = "menu";
  const p = game.pending.single || (game.pending.single = {
    trackId: "harbor", laps: 3, aiCount: 9,
    difficulty: game.save.options.difficulty,
  });
  const panel = game.menus.panel(`<h2>Single Race</h2>`);
  const cycle = (list, value) => list[(list.indexOf(value) + 1) % list.length];
  game.menus.buttonList(panel, [
    { label: `Track: ${trackById(p.trackId).name}`, sub: trackById(p.trackId).tagline,
      action: () => { p.trackId = cycle(TRACKS.map((t) => t.id), p.trackId); showSingleSetup(game); } },
    { label: `Laps: ${p.laps}`, action: () => { p.laps = p.laps % 5 + 1; showSingleSetup(game); } },
    { label: `Rivals: ${p.aiCount}`, sub: "0–9 AI karts (10 on the grid with you)",
      action: () => { p.aiCount = (p.aiCount + 1) % 10; showSingleSetup(game); } },
    { label: `Difficulty: ${DIFFICULTY[p.difficulty].name}`,
      action: () => { p.difficulty = cycle(["easy", "normal", "hard"], p.difficulty); showSingleSetup(game); } },
    { label: "Choose Kart →", action: () => {
        game.pending = { mode: "single", ...p };
        showKartSelect(game);
      } },
    { label: "Back", action: () => showTitleScreen(game) },
  ], () => showTitleScreen(game));
}

export function showKartSelect(game) {
  game.state = "menu";
  const panel = game.menus.panel(`<h2>Choose Your Kart</h2>`);
  const cards = document.createElement("div");
  cards.className = "kart-cards";
  panel.appendChild(cards);
  const chosen = { type: game.pending.kartType || "balanced" };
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
      game.audio.unlock();
      game.audio.click();
      for (const el of Object.values(cardEls)) el.classList.remove("selected");
      card.classList.add("selected");
    });
    cardEls[id] = card;
    cards.appendChild(card);
  }
  game.menus.buttonList(panel, [
    { label: "Start Race!", action: () => game.beginPending(chosen.type) },
    { label: "Back", action: () => showTitleScreen(game) },
  ], () => showTitleScreen(game));
}
