// hud.js — race HUD: position, lap, timer, speed, item slot, centre messages,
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
    this.speed.textContent = `${Math.round(Math.abs(player.speed) * 3.6)} km/h`;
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

  drawMinimap(race, player) {
    const ctx = this.minimap.getContext("2d");
    const W = this.minimap.width, H = this.minimap.height;
    ctx.clearRect(0, 0, W, H);
    const samples = race.track.samples;
    ctx.beginPath();
    for (let i = 0; i <= samples.length; i += 4) {
      const s = samples[i % samples.length];
      const x = W / 2 + s.x * 0.58, y = H / 2 + s.z * 0.44;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 5;
    ctx.lineJoin = "round";
    ctx.stroke();
    for (const kart of race.karts) {
      const x = W / 2 + kart.x * 0.58, y = H / 2 + kart.z * 0.44;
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
