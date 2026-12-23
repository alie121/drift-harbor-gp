// hud.js — race HUD: position, lap, timer, analogue speedometer gauge with
// tick marks, needle and digital readout, item slot, centre messages,
// wrong-way warning and a mini-map. Each element owns its corner; nothing overlaps.
import { formatTime, ordinal } from "../engine/math.js";
import { ITEMS } from "../kart/items.js";

export class Hud {
  constructor() {
    this.root = document.getElementById("hud");
    this.position = document.getElementById("hud-position");
    this.lap = document.getElementById("hud-lap");
    this.timer = document.getElementById("hud-timer");
    this.speed = document.getElementById("hud-speed");
    this.speedometer = document.getElementById("hud-speedometer");
    this.speedShown = -1; // last km/h painted, avoids redundant gauge redraws
    this.item = document.getElementById("hud-item");
    this.itemIcon = document.getElementById("hud-item-icon");
    this.itemName = document.getElementById("hud-item-name");
    this.message = document.getElementById("hud-message");
    this.wrongWay = document.getElementById("hud-wrongway");
    this.minimap = document.getElementById("hud-minimap");
    this.messageUntil = 0;
  }

  show() { this.root.classList.remove("hidden"); }
  hide() { this.root.classList.add("hidden"); }

  flash(text, seconds = 1.1, now = performance.now() / 1000) {
    this.message.textContent = text;
    this.messageUntil = now + seconds;
  }

  update(race, player, now = performance.now() / 1000) {
    const field = race.karts.length;
    if (race.mode === "battle") {
      this.position.innerHTML = `${player.battlePoints} <span class="hud-dim">pts</span>`;
      this.lap.textContent = formatTime(race.battleLeft());
    } else {
      this.position.innerHTML =
        `${ordinal(player.position)} <span class="hud-dim">/ ${field}</span>`;
      this.lap.textContent = `LAP ${Math.min(player.lap, race.laps)}/${race.laps}`;
    }
    const best = Number.isFinite(player.bestLap) ? ` · best ${formatTime(player.bestLap)}` : "";
    const fx = player.starTimer > 0 ? " · ★ STAR"
      : player.magnetTimer > 0 ? " · MAGNET"
      : player.shrinkTimer > 0 ? " · SHRUNK" : "";
    this.timer.textContent = `${formatTime(race.time)}${best} · coins ${player.coins}${fx}`;
    this.drawSpeedometer(player);
    if (player.heldItem) {
      const item = ITEMS[player.heldItem];
      this.item.classList.remove("empty");
      this.itemIcon.textContent = item.icon;
      this.itemIcon.style.color = `#${item.color.toString(16).padStart(6, "0")}`;
      this.itemName.textContent = item.name;
    } else {
      this.item.classList.add("empty");
      this.itemIcon.textContent = "?";
      this.itemIcon.style.color = "#ffffff";
      this.itemName.textContent = "no item";
    }
    if (now > this.messageUntil) this.message.textContent = "";
    this.wrongWay.classList.toggle("hidden", player.wrongWayTime <= 1);
    this.drawMinimap(race, player);
  }

  /**
   * Analogue speedometer: 240-degree dial, 0-200 km/h, minor ticks every
   * 10, numbered majors every 40, yellow zone from 140 and red zone from
   * 170 (boost territory), a fat yellow needle with a counter-tail, and a
   * big digital readout under the hub so the exact speed reads even at
   * thumbnail size. A cyan arc lights while boosting.
   */
  drawSpeedometer(player) {
    const kmh = Math.round(Math.abs(player.speed) * 3.6);
    const boosting = player.boostTimer > 0 || player.starTimer > 0;
    const key = kmh * 2 + (boosting ? 1 : 0);
    if (key === this.speedShown) return;
    this.speedShown = key;
    const ctx = this.speedometer.getContext("2d");
    const W = this.speedometer.width, H = this.speedometer.height;
    const cx = W / 2, cy = H / 2 + 6, R = 70;
    const MAX = 200;
    const angleFor = (v) => Math.PI * 0.75 + (Math.min(v, MAX) / MAX) * Math.PI * 1.5;
    ctx.clearRect(0, 0, W, H);
    // Dial face.
    ctx.beginPath();
    ctx.arc(cx, cy, R + 12, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(6,18,36,0.92)";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = boosting ? "#54c8ff" : "rgba(255,255,255,0.65)";
    ctx.stroke();
    // Coloured speed zones on the rim.
    const zone = (from, to, color, width) => {
      ctx.beginPath();
      ctx.arc(cx, cy, R + 4, angleFor(from), angleFor(to));
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    zone(0, 140, "rgba(255,255,255,0.28)", 7);
    zone(140, 170, "#ffd23e", 9);
    zone(170, MAX, "#ff4030", 9);
    if (boosting) zone(0, kmh, "#54c8ff", 4);
    // Ticks and numbers.
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let v = 0; v <= MAX; v += 10) {
      const a = angleFor(v);
      const major = v % 40 === 0;
      const r0 = R - (major ? 13 : 8), r1 = R - 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineWidth = major ? 4 : 2;
      ctx.strokeStyle = v >= 170 ? "#ff8a7a" : "#ffffff";
      ctx.stroke();
      if (major) {
        ctx.font = "900 15px system-ui, sans-serif";
        ctx.fillStyle = v >= 160 ? "#ff8a7a" : "#ffffff";
        ctx.fillText(String(v), cx + Math.cos(a) * (R - 25), cy + Math.sin(a) * (R - 25));
      }
    }
    // Needle with counter-tail and hub.
    const na = angleFor(kmh);
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(na) * 18, cy - Math.sin(na) * 18);
    ctx.lineTo(cx + Math.cos(na) * (R - 6), cy + Math.sin(na) * (R - 6));
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#ffd23e";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.fillStyle = "#ffd23e";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#2a1503";
    ctx.stroke();
    // Digital readout under the hub.
    ctx.font = "900 25px system-ui, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(String(kmh), cx - 8, cy + 42);
    ctx.font = "800 12px system-ui, sans-serif";
    ctx.fillStyle = "#bfe6ff";
    ctx.fillText("km/h", cx - 8, cy + 61);
    this.speed.setAttribute("aria-label", `Speedometer ${kmh} km/h`);
  }

  drawMinimap(race, player) {
    const ctx = this.minimap.getContext("2d");
    const W = this.minimap.width, H = this.minimap.height;
    ctx.clearRect(0, 0, W, H);
    const samples = race.track.samples;
    // Normalise to the track bounds so no circuit clips the panel.
    if (!this.mapBounds || this.mapTrack !== race.track) {
      this.mapTrack = race.track;
      const xs = samples.map((s) => s.x), zs = samples.map((s) => s.z);
      this.mapBounds = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    }
    const [minX, maxX, minZ, maxZ] = this.mapBounds;
    const scale = Math.min((W - 18) / (maxX - minX), (H - 18) / (maxZ - minZ));
    const px = (x) => W / 2 + (x - (minX + maxX) / 2) * scale;
    const pz = (z) => H / 2 + (z - (minZ + maxZ) / 2) * scale;
    ctx.beginPath();
    for (let i = 0; i <= samples.length; i += 4) {
      const s = samples[i % samples.length];
      const x = px(s.x), y = pz(s.z);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 5;
    ctx.lineJoin = "round";
    ctx.stroke();
    for (const kart of race.karts) {
      const x = px(kart.x), y = pz(kart.z);
      ctx.beginPath();
      ctx.arc(x, y, kart === player ? 5 : 3.4, 0, Math.PI * 2);
      ctx.fillStyle = kart === player ? "#ffd23e" : "#ff5d5d";
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
}
