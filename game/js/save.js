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

export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const data = JSON.parse(raw);
    if (!data || data.version !== 1) return defaultSave();
    const base = defaultSave();
    return {
      ...base,
      ...data,
      options: { ...base.options, ...(data.options || {}),
        keys: { ...base.options.keys, ...((data.options || {}).keys || {}) } },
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
