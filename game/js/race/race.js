// race.js — race state machine: countdown, laps through ordered checkpoints,
// live positions, wrong-way detection, finish and results; battle timer and
// time-trial ghost recording share the same clock.
import { wrapAngle } from "../engine/math.js";

export class Race {
  /**
   * config: {mode: 'gp'|'single'|'timetrial'|'battle', laps, battleSeconds}
   */
  constructor(track, karts, config) {
    this.track = track;
    this.karts = karts;
    this.mode = config.mode;
    this.laps = config.laps || 3;
    this.battleSeconds = config.battleSeconds || 180;
    this.state = "countdown"; // countdown -> running -> finishing -> results
    this.countdown = 3.6;
    this.lastCount = 4;
    this.time = 0;
    this.finishWindow = 0;
    this.ghostSamples = [];
    this.ghostClock = 0;
    for (const kart of karts) {
      kart.lap = 1;
      kart.checkpoint = 0;
      kart.progress = -10 - kart.position; // grid order until the lights
      kart.lapStart = 0;
    }
  }

  get player() {
    return this.karts.find((k) => k.isPlayer);
  }

  /** Advance timers; returns countdown beep events via the events list. */
  update(dt, events) {
    if (this.state === "countdown") {
      this.countdown -= dt;
      const count = Math.ceil(this.countdown - 0.6);
      if (count !== this.lastCount && count >= 0 && count <= 3) {
        this.lastCount = count;
        events.push({ type: "countdown", count });
      }
      if (this.countdown <= 0.6) {
        this.state = "running";
        this.time = 0;
        for (const kart of this.karts) kart.lapStart = 0;
        events.push({ type: "go" });
      }
      return;
    }
    if (this.state === "results") return;
    this.time += dt;

    for (const kart of this.karts) {
      this.updateKartProgress(kart, events);
    }
    this.updatePositions();

    const player = this.player;
    if (this.mode === "battle") {
      if (this.time >= this.battleSeconds) this.finishRace(events);
      return;
    }
    if (player && player.finished && this.state === "running") {
      this.state = "finishing";
      this.finishWindow = 10;
    }
    if (this.state === "finishing") {
      this.finishWindow -= dt;
      const allDone = this.karts.every((k) => k.finished);
      if (this.finishWindow <= 0 || allDone) this.finishRace(events);
    }
    // Time-trial ghost: sample the player every 0.1 s.
    if (this.mode === "timetrial" && player && !player.finished) {
      this.ghostClock += dt;
      if (this.ghostClock >= 0.1) {
        this.ghostClock = 0;
        this.ghostSamples.push([
          Math.round(player.x * 10) / 10,
          Math.round(player.z * 10) / 10,
          Math.round(player.heading * 100) / 100,
          Math.round(player.y * 10) / 10,
        ]);
      }
    }
  }

  updateKartProgress(kart, events) {
    const track = this.track;
    const frac = kart.sampleIdx / 288;
    const cp = track.checkpointOf(kart.sampleIdx);
    // Checkpoints must be passed in order; the lap counts at the start line.
    if (cp === (kart.checkpoint + 1) % track.checkpointCount) {
      kart.checkpoint = cp;
      if (cp === 0 && this.time > 4) {
        const lapTime = this.time - kart.lapStart;
        kart.lapTimes.push(lapTime);
        kart.bestLap = Math.min(kart.bestLap, lapTime);
        kart.lapStart = this.time;
        if (kart.lap >= this.laps && this.mode !== "battle") {
          if (!kart.finished) {
            kart.finished = true;
            kart.finishTime = this.time;
            events.push({ type: "kartFinished", kart });
          }
        } else {
          kart.lap++;
          if (kart.isPlayer) {
            events.push({ type: "lap", kart, final: kart.lap === this.laps });
          }
        }
      }
    }
    kart.progress = (kart.lap - 1) * track.length + frac * track.length +
      (kart.finished ? track.length * 2 - kart.finishTime : 0);
    // Wrong way: heading against the track direction for over a second.
    const s = track.samples[kart.sampleIdx];
    const trackHeading = Math.atan2(s.tx, s.tz);
    const against = Math.abs(wrapAngle(kart.heading - trackHeading)) > (120 * Math.PI) / 180;
    if (against && Math.abs(kart.speed) > 6 && !kart.finished) {
      kart.wrongWayTime += 1 / 60;
    } else {
      kart.wrongWayTime = 0;
    }
  }

  updatePositions() {
    const sorted = [...this.karts].sort((a, b) => {
      if (this.mode === "battle") return b.battlePoints - a.battlePoints || b.progress - a.progress;
      return b.progress - a.progress;
    });
    sorted.forEach((kart, i) => { kart.position = i + 1; });
    this.standings = sorted;
  }

  finishRace(events) {
    if (this.state === "results") return;
    this.state = "results";
    this.updatePositions();
    events.push({ type: "raceResults", standings: this.standings });
  }

  /** Seconds left in battle mode. */
  battleLeft() {
    return Math.max(0, this.battleSeconds - this.time);
  }
}
