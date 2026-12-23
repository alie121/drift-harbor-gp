// save.js — localStorage persistence under one versioned key. Corrupt or missing data
// falls back to defaults; saving happens on finish and on options change, never per frame.
import { DEFAULT_KEYS } from "./engine/input.js";

const SAVE_KEY = "kartracer-save-v1";

export function defaultSave() {
  return {
    version: 1,
    bestLap: {},      // trackId -> seconds
    bestTotal: {},    // trackId -> seconds
    ghosts: {},       // trackId -> [[x, z, heading], ...] sampled every 0.1 s
    cups: {},         // cupId -> best points total
    options: {
      difficulty: "normal",
      camera: "chase",
      musicVolume: 0.7,
      sfxVolume: 0.9,
      shake: true,
      keys: structuredClone(DEFAULT_KEYS),
    },
  };
}

const finiteRecord = (v) => {
  const out = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, n] of Object.entries(v)) {
      if (Number.isFinite(n) && n >= 0) out[k] = n;
    }
  }
  return out;
};
const ghostRecord = (v) => {
  const out = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, samples] of Object.entries(v)) {
      if (Array.isArray(samples) && samples.length &&
          samples.every((row) => Array.isArray(row) && row.length >= 3 &&
            row.slice(0, 4).every(Number.isFinite))) out[k] = samples;
    }
  }
  return out;
};
const clamp01 = (v, fallback) => Number.isFinite(v)
  ? Math.min(1, Math.max(0, v)) : fallback;

export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const data = JSON.parse(raw);
    if (!data || data.version !== 1) return defaultSave();
    const base = defaultSave();
    const o = data.options && typeof data.options === "object" ? data.options : {};
    const keys = { ...base.options.keys };
    if (o.keys && typeof o.keys === "object") {
      for (const action of Object.keys(keys)) {
        const codes = o.keys[action];
        if (Array.isArray(codes) && codes.length &&
            codes.every((c) => typeof c === "string" && c)) keys[action] = codes;
      }
    }
    return {
      version: 1,
      bestLap: finiteRecord(data.bestLap),
      bestTotal: finiteRecord(data.bestTotal),
      ghosts: ghostRecord(data.ghosts),
      cups: finiteRecord(data.cups),
      options: {
        difficulty: ["easy", "normal", "hard"].includes(o.difficulty)
          ? o.difficulty : base.options.difficulty,
        camera: ["chase", "close", "cockpit"].includes(o.camera)
          ? o.camera : base.options.camera,
        musicVolume: clamp01(o.musicVolume, base.options.musicVolume),
        sfxVolume: clamp01(o.sfxVolume, base.options.sfxVolume),
        shake: typeof o.shake === "boolean" ? o.shake : base.options.shake,
        keys,
      },
    };
  } catch {
    return defaultSave();
  }
}

export function storeSave(save) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // Storage full or blocked: the game keeps running with in-memory state.
  }
}

export function resetSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch { /* ignore */ }
  return defaultSave();
}
