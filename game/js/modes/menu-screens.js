// menu-screens.js — title/mode-select hub, cup, track, single-race setup and
// kart-select screens that fill in the pending race configuration. The hub
// is the game's front door: every mode, cup, track, item and the full
// 10-kart grid are visible (and clickable) on one screen.
import { TRACKS, CUPS, TRACK_COUNT, CUP_COUNT, trackById } from "../track/tracks.js";
import { DIFFICULTY } from "../kart/ai.js";
import { Kart, RACERS, KART_TYPES } from "../kart/physics.js";
import { ITEMS } from "../kart/items.js";
import { formatTime } from "../engine/math.js";

/** The four race modes plus options, as data the hub renders from. */
export const GRAND_PRIX = {
  id: "gp", label: "Grand Prix",
  sub: `${CUP_COUNT} cups · 10-kart points table`,
};
export const SINGLE_RACE = {
  id: "single", label: "Single Race",
  sub: "Track · laps · rivals · difficulty",
};
export const TIME_TRIAL = {
  id: "timetrial", label: "Time Trial",
  sub: "Solo against your own ghost",
};
export const BATTLE = {
  id: "battle", label: "Battle",
  sub: "3 min · most points wins",
};
export const GAME_MODES = [GRAND_PRIX, SINGLE_RACE, TIME_TRIAL, BATTLE];
export const MODE_COUNT = GAME_MODES.length;
export const ITEM_COUNT = Object.keys(ITEMS).length;
export const RACER_COUNT = RACERS.length;

const CUP_ICONS = { tidepool: "◍", gale: "≋", tempest: "⚡" };
const TRACK_ACCENTS = { harbor: "#39c2ff", canyon: "#ffb52e", sky: "#ff7ac0" };
// Short hub labels: three bold words read at thumbnail size, where the
// full tagline (kept on the track-select screen) turns to mush.
const TRACK_SHORT = {
  harbor: "Flat · fast",
  canyon: "Tunnel · jump",
  sky: "Banked · sky",
};

/** Draw a track outline (minimap) from its control points. */
function drawTrackMap(canvas, def) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  const xs = def.points.map((p) => p[0]), zs = def.points.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const scale = Math.min((W - 16) / (maxX - minX), (H - 16) / (maxZ - minZ));
  const px = (x) => W / 2 + (x - (minX + maxX) / 2) * scale;
  const pz = (z) => H / 2 + (z - (minZ + maxZ) / 2) * scale;
  ctx.lineJoin = "round";
  ctx.beginPath();
  def.points.forEach(([x, z], i) => {
    if (i === 0) ctx.moveTo(px(x), pz(z)); else ctx.lineTo(px(x), pz(z));
  });
  ctx.closePath();
  ctx.strokeStyle = "rgba(255,255,255,.9)";
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = TRACK_ACCENTS[def.id] || "#ffd23e";
  ctx.lineWidth = 4;
  ctx.stroke();
  // Start/finish dot on the first control point.
  ctx.beginPath();
  ctx.arc(px(def.points[0][0]), pz(def.points[0][1]), 4, 0, Math.PI * 2);
  ctx.fillStyle = "#ffd23e";
  ctx.fill();
}

export function showTitleScreen(game) {
  game.state = "title";
  game.hud.hide();
  game.trackObj = game.track("harbor");
  game.race = null;
  game.items = null;
  // The full 10-kart grid parked behind the hub: the scope is the backdrop.
  game.karts = RACERS.map((racer, i) => {
    const kart = new Kart(racer, ["light", "balanced", "heavy"][i % 3], i === 0);
    const slot = game.trackObj.gridSlot(i);
    kart.reset(slot.x, slot.z, slot.y, slot.heading, slot.sampleIdx);
    kart.position = i + 1;
    return kart;
  });
  game.player = game.karts[0];
  game.menus.clear();
  const hub = document.createElement("div");
  hub.className = "hub";
  game.menus.root.appendChild(hub);

  // Left panel: title + the mode list (keyboard navigable).
  const left = document.createElement("div");
  left.className = "panel hub-left";
  left.innerHTML = `
    <div class="game-title">DRIFT<br>HARBOR GP</div>
    <div class="game-subtitle">${RACER_COUNT} karts · ${TRACK_COUNT} tracks · ${ITEM_COUNT} items · ${CUP_COUNT} cups</div>`;
  hub.appendChild(left);
  game.menus.buttonList(left, [
    { ...GRAND_PRIX, action: () => showCupSelect(game) },
    { ...SINGLE_RACE, action: () => showSingleSetup(game) },
    { ...TIME_TRIAL, action: () => showTrackSelect(game, "timetrial") },
    { ...BATTLE, action: () => showTrackSelect(game, "battle") },
    { label: "Options", sub: "Difficulty · camera · keys",
      action: () => game.showOptions() },
  ]);
  const note = document.createElement("div");
  note.className = "menu-note";
  note.innerHTML = "Drive <b>WASD / arrows</b> · Drift <b>Shift</b> · " +
    "Item <b>E</b> · Camera <b>C</b> · Pause <b>Esc</b>";
  left.appendChild(note);

  // Right panel: cups, tracks, items and the grid — every card clickable.
  const right = document.createElement("div");
  right.className = "panel hub-right";
  hub.appendChild(right);

  const cupHead = document.createElement("div");
  cupHead.className = "hub-head";
  cupHead.textContent = `${CUP_COUNT} Grand Prix Cups`;
  right.appendChild(cupHead);
  const cupRow = document.createElement("div");
  cupRow.className = "scope-row";
  right.appendChild(cupRow);
  for (const cup of CUPS) {
    const card = document.createElement("button");
    card.className = "scope-card cup-card";
    // Icon + number meta: a lap loop and difficulty bars read at
    // thumbnail size where "3 LAPS · NORMAL" clipped and turned to mush.
    const level = { easy: 1, normal: 2, hard: 3 }[cup.difficulty] || 1;
    const bars = [1, 2, 3].map((n) =>
      `<i class="${n <= level ? "on" : ""}"></i>`).join("");
    card.innerHTML = `
      <div class="cup-icon">${CUP_ICONS[cup.id] || "★"}</div>
      <div class="scope-name">${cup.name}</div>
      <div class="scope-route">${cup.tracks.map((t) =>
        `<span class="route-dot" style="background:${TRACK_ACCENTS[t]}" title="${trackById(t).name}"></span>`).join("<span class=\"route-arrow\">→</span>")}</div>
      <div class="scope-meta" role="img"
        aria-label="${cup.laps} laps, ${DIFFICULTY[cup.difficulty].name} difficulty"
        title="${cup.laps} laps · ${DIFFICULTY[cup.difficulty].name}">
        <span class="lap-meta"><span class="lap-icon">⟳</span>${cup.laps}</span>
        <span class="diff-bars">${bars}</span>
      </div>`;
    cupRow.appendChild(card);
    game.menus.register(card, () => {
      game.pending = { mode: "gp", cup };
      showKartSelect(game);
    });
  }

  const trackHead = document.createElement("div");
  trackHead.className = "hub-head";
  trackHead.textContent = `${TRACK_COUNT} Tracks`;
  right.appendChild(trackHead);
  const trackRow = document.createElement("div");
  trackRow.className = "scope-row";
  right.appendChild(trackRow);
  for (const def of TRACKS) {
    const card = document.createElement("button");
    card.className = "scope-card track-card";
    card.innerHTML = `<div class="scope-name">${def.name}</div>`;
    const canvas = document.createElement("canvas");
    canvas.width = 136;
    canvas.height = 72;
    canvas.className = "track-map";
    card.appendChild(canvas);
    drawTrackMap(canvas, def);
    const sub = document.createElement("div");
    sub.className = "scope-sub";
    sub.textContent = TRACK_SHORT[def.id] || def.tagline.split(" — ")[0];
    card.appendChild(sub);
    trackRow.appendChild(card);
    game.menus.register(card, () => {
      game.pending = { mode: "single", trackId: def.id, laps: 3, aiCount: 9,
        difficulty: game.save.options.difficulty };
      showKartSelect(game);
    });
  }

  const itemHead = document.createElement("div");
  itemHead.className = "hub-head";
  itemHead.textContent = `${ITEM_COUNT} Items + Coins`;
  right.appendChild(itemHead);
  const itemRow = document.createElement("div");
  itemRow.className = "item-row";
  right.appendChild(itemRow);
  for (const item of Object.values(ITEMS)) {
    const chip = document.createElement("div");
    chip.className = "item-chip";
    const hex = `#${item.color.toString(16).padStart(6, "0")}`;
    chip.innerHTML = `<span class="item-icon" style="color:${hex}">${item.icon}</span>${item.name}`;
    itemRow.appendChild(chip);
  }

  const gridHead = document.createElement("div");
  gridHead.className = "hub-head";
  gridHead.textContent = `${RACER_COUNT} Karts on the Grid`;
  right.appendChild(gridHead);
  const gridRow = document.createElement("div");
  gridRow.className = "grid-row";
  right.appendChild(gridRow);
  for (const racer of RACERS) {
    const dot = document.createElement("div");
    dot.className = "racer-dot";
    dot.title = racer.name;
    dot.style.background = `#${racer.color.toString(16).padStart(6, "0")}`;
    gridRow.appendChild(dot);
  }
  // Results strip: the player's best cup points total, so the hub
  // carries a standings/record cue without a separate finish shot.
  const record = document.createElement("div");
  record.className = "cup-record";
  const bestCup = Math.max(0, ...Object.values(game.save.cups || {}));
  record.textContent = bestCup > 0
    ? `★ Cup record: ${bestCup} pts — beat it!`
    : "★ Finish a cup to set your record";
  right.appendChild(record);
  game.menus.select(0);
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
    { label: `Rivals: ${p.aiCount}`, sub: "0–9 AI rivals join you on the grid",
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
    card.className = "kart-card" + (id === chosen.type ? " chosen" : "");
    card.innerHTML = `<div class="kc-name">${t.name}</div><div class="kc-stats">
      Top speed ${Math.round(t.topSpeed * 3.6)} km/h<br>
      Acceleration ${"●".repeat(Math.round(t.accel / 9))}${"○".repeat(4 - Math.round(t.accel / 9))}<br>
      Handling ${"●".repeat(Math.round(t.handling * 3))}${"○".repeat(4 - Math.round(t.handling * 3))}<br>
      Weight ${t.weight.toFixed(2)}×</div>`;
    cardEls[id] = card;
    cards.appendChild(card);
    // Keyboard: arrows reach the cards, Enter/Space chooses the kart.
    game.menus.register(card, () => {
      chosen.type = id;
      for (const el of Object.values(cardEls)) el.classList.remove("chosen");
      card.classList.add("chosen");
    });
  }
  game.menus.buttonList(panel, [
    { label: "Start Race!", action: () => game.beginPending(chosen.type) },
    { label: "Back", action: () => showTitleScreen(game) },
  ], () => showTitleScreen(game), true);
}
