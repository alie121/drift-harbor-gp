// race-flow.js — starting cup races, options and pause screens, and the
// results flow (points, standings, save records, next race).
import { CUPS, trackById } from "../track/tracks.js";
import { DIFFICULTY } from "../kart/ai.js";
import { RACERS } from "../kart/physics.js";
import { pointsFor, cupStandings } from "../race/scoring.js";
import { storeSave, resetSave } from "../save.js";
import { formatTime, ordinal } from "../engine/math.js";
import { showTitleScreen, showCupSelect } from "./menu-screens.js";

export function beginPendingRace(game, kartType) {
  const p = game.pending;
  if (p.mode === "gp") {
    game.cup = {
      def: p.cup, raceIndex: 0, kartType,
      standings: RACERS.map((r) => ({ name: r.name, points: 0, bestFinish: 99 })),
    };
    startCupRace(game);
  } else {
    game.cup = null;
    game.startRace({
      mode: p.mode, trackId: p.trackId, kartType,
      laps: p.mode === "timetrial" ? 3 : (p.laps ?? 3),
      aiCount: p.mode === "battle" ? 9 : (p.aiCount ?? 9),
      difficulty: p.difficulty || game.save.options.difficulty,
      battleSeconds: 180,
    });
  }
}

export function startCupRace(game) {
  const cup = game.cup;
  game.startRace({
    mode: "gp",
    trackId: cup.def.tracks[cup.raceIndex],
    laps: cup.def.laps,
    aiCount: 9,
    difficulty: cup.def.difficulty,
    kartType: cup.kartType,
    seed: 555000 + cup.raceIndex * 131,
  });
}

export function showOptionsScreen(game) {
  game.state = "menu";
  const o = game.save.options;
  const panel = game.menus.panel(`<h2>Options</h2>`);
  const pct = (v) => `${Math.round(v * 100)}%`;
  const cycle = (list, value) => list[(list.indexOf(value) + 1) % list.length];
  const save = () => { storeSave(game.save); applyOptions(game); };
  const items = [
    { label: `Difficulty: ${DIFFICULTY[o.difficulty].name}`,
      action: () => { o.difficulty = cycle(["easy", "normal", "hard"], o.difficulty); save(); game.showOptions(); } },
    { label: `Camera: ${o.camera}`,
      action: () => { o.camera = cycle(["chase", "close", "cockpit"], o.camera); save(); game.showOptions(); } },
    { label: `Music volume: ${pct(o.musicVolume)}`,
      action: () => { o.musicVolume = o.musicVolume >= 1 ? 0 : Math.round((o.musicVolume + 0.1) * 10) / 10; save(); game.showOptions(); } },
    { label: `Effects volume: ${pct(o.sfxVolume)}`,
      action: () => { o.sfxVolume = o.sfxVolume >= 1 ? 0 : Math.round((o.sfxVolume + 0.1) * 10) / 10; save(); game.showOptions(); } },
    { label: `Collision shake: ${o.shake ? "on" : "off"}`,
      action: () => { o.shake = !o.shake; save(); game.showOptions(); } },
  ];
  for (const action of ["accelerate", "brake", "left", "right", "drift", "item"]) {
    items.push({
      label: `Key ${action}: ${o.keys[action][0]}`,
      sub: "Select, then press the new key",
      action: () => {
        game.hud.flash("PRESS A KEY", 2);
        game.input.captureNextKey((code) => {
          if (["Escape", "Enter", "Backspace"].includes(code)) {
            game.hud.flash("KEY RESERVED FOR MENUS", 1.4);
            game.showOptions();
            return;
          }
          // A code drives one action only: steal it from any other binding.
          for (const other of Object.keys(o.keys)) {
            if (other !== action) o.keys[other] = o.keys[other].filter((c) => c !== code);
          }
          o.keys[action] = [code, ...o.keys[action].filter((c) => c !== code)];
          game.input.bindings = o.keys;
          save();
          game.showOptions();
        });
      },
    });
  }
  items.push({
    label: "Reset save data",
    sub: "Clears best laps, ghosts, cups and options",
    action: () => {
      game.save = resetSave();
      game.input.bindings = game.save.options.keys;
      applyOptions(game);
      game.showOptions();
    },
  });
  items.push({ label: "Back", action: () => showTitleScreen(game) });
  game.menus.buttonList(panel, items, () => showTitleScreen(game));
}

export function applyOptions(game) {
  const o = game.save.options;
  game.audio.musicVolume = o.musicVolume;
  game.audio.sfxVolume = o.sfxVolume;
  game.audio.applyVolumes();
  game.camera.mode = o.camera;
  game.camera.shakeEnabled = o.shake;
}

export function showPauseScreen(game) {
  game.state = "paused";
  const panel = game.menus.panel(`<h2>Paused</h2>`);
  game.menus.buttonList(panel, [
    { label: "Resume", action: () => { game.menus.clear(); game.state = "racing"; } },
    { label: "Restart Race", action: () => game.startRace(game.config) },
    { label: "Quit to Title", action: () => showTitleScreen(game) },
  ], () => { game.menus.clear(); game.state = "racing"; });
}

export function onRaceResults(game) {
  game.state = "results";
  game.audio.setEngine(0, false, false, false);
  game.audio.startMusic("results");
  const player = game.player;
  // Persist bests and the time-trial ghost.
  if (Number.isFinite(player.bestLap)) {
    const prev = game.save.bestLap[game.config.trackId];
    if (!prev || player.bestLap < prev) game.save.bestLap[game.config.trackId] = player.bestLap;
  }
  if (game.config.mode === "timetrial" && player.finished) {
    const prev = game.save.bestTotal[game.config.trackId];
    if (!prev || player.finishTime < prev) {
      game.save.bestTotal[game.config.trackId] = player.finishTime;
      game.save.ghosts[game.config.trackId] = game.race.ghostSamples;
    }
  }
  storeSave(game.save);
  showResultsPanel(game);
}

export function showResultsPanel(game) {
  const race = game.race;
  const player = game.player;
  const isCup = game.config.mode === "gp" && game.cup;
  if (isCup && !race.cupPointsAwarded) {
    race.cupPointsAwarded = true; // re-rendering results never double-counts
    for (const kart of race.standings) {
      const entry = game.cup.standings.find((s) => s.name === kart.name);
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
  const cupRows = isCup ? cupStandings(game.cup.standings).slice(0, 5).map((s, i) => `
    <tr class="${s.name === "You" ? "me" : ""}">
      <td class="pos">${i + 1}</td><td>${s.name}</td><td class="pts">${s.points} pts</td>
    </tr>`).join("") : "";
  const panel = game.menus.panel(`
    <div class="big-finish">${headline}</div>
    <div class="game-subtitle">${game.trackObj.name} · ${race.mode === "battle" ? "Battle" : `${race.laps} laps`}</div>
    <table class="results-table">${rows}</table>
    <div class="menu-note">${race.mode === "battle"
      ? `Battle points <b>${player.battlePoints}</b>`
      : `Your best lap <b>${formatTime(player.bestLap)}</b> · total <b>${formatTime(player.finishTime || race.time)}</b>`} ·
      collisions <b>${player.collisions}</b> · coins <b>${player.coins}</b></div>
    ${isCup ? `<h2 style="margin-top:14px">${game.cup.def.name} Standings (top 5)</h2>
      <table class="results-table">${cupRows}</table>` : ""}`);
  panel.classList.add("results");
  const buttons = [];
  if (isCup && game.cup.raceIndex < 2) {
    buttons.push({ label: `Next Race: ${trackById(game.cup.def.tracks[game.cup.raceIndex + 1]).name}`,
      action: () => { game.cup.raceIndex++; startCupRace(game); } });
  } else if (isCup) {
    const winner = cupStandings(game.cup.standings)[0];
    const mine = game.cup.standings.find((s) => s.name === "You");
    if (!game.save.cups[game.cup.def.id] || mine.points > game.save.cups[game.cup.def.id]) {
      game.save.cups[game.cup.def.id] = mine.points;
      storeSave(game.save);
    }
    buttons.push({ label: winner.name === "You" ? "🏆 Cup Champion! Back to Title" : "Back to Title",
      action: () => showTitleScreen(game) });
  } else {
    buttons.push({ label: "Race Again", action: () => game.startRace(game.config) });
    buttons.push({ label: "Back to Title", action: () => showTitleScreen(game) });
  }
  game.menus.buttonList(panel, buttons, () => showTitleScreen(game));
}

