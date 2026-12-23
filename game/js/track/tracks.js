// tracks.js — the three Grand Prix circuits as data. Control points are
// [x, z, height]; the spline, checkpoints, item rows and grid derive from them.
export const TRACKS = [
  {
    id: "harbor",
    name: "Harbor Circuit",
    tagline: "Flat, wide and fast — boost pad before the final corner",
    width: 17,
    points: [
      [0, -95, 0], [55, -88, 0], [95, -55, 0], [88, -5, 0], [105, 38, 0],
      [70, 72, 0], [22, 58, 0], [-8, 88, 0], [-55, 92, 0], [-92, 58, 0],
      [-78, 8, 0], [-98, -38, 0], [-62, -78, 0],
    ],
    itemRows: [0.08, 0.3, 0.52, 0.74, 0.92],
    boostPads: [{ at: 0.965, lat: 0 }, { at: 0.45, lat: -3 }],
    shortcut: { from: 0.545, to: 0.665 },
    palette: {
      skyTop: [0.16, 0.45, 0.85], skyHorizon: [0.75, 0.9, 1.0],
      fog: [0.80, 0.90, 0.99], fogDensity: 0.0040, sun: [0.62, 0.60, 0.38],
      ground: 0x3fae5a, groundAlt: 0x35964e, road: 0x3c4450, roadAlt: 0x454f5c,
      kerbA: 0xe23b30, kerbB: 0xf5f2ea, wall: 0x2b6cb0, water: 0x1b7fc4,
      offroadName: "grass",
    },
    props: "harbor",
  },
  {
    id: "canyon",
    name: "Canyon Run",
    tagline: "Climbs, a tunnel arch and a jump ramp over the gorge",
    width: 15,
    points: [
      [0, -105, 0], [60, -95, 2], [102, -58, 7], [80, -12, 13], [108, 30, 10],
      [74, 66, 4], [30, 48, 0], [2, 86, -2], [-48, 98, 3], [-95, 62, 9],
      [-76, 12, 15], [-102, -34, 9], [-64, -82, 3],
    ],
    itemRows: [0.1, 0.32, 0.55, 0.76, 0.93],
    boostPads: [{ at: 0.6, lat: 0 }, { at: 0.16, lat: 2 }],
    shortcut: { from: 0.2, to: 0.31 },
    rampAt: 0.615,
    palette: {
      skyTop: [0.25, 0.5, 0.9], skyHorizon: [1.0, 0.85, 0.62],
      fog: [0.98, 0.87, 0.70], fogDensity: 0.0042, sun: [0.72, 0.56, 0.34],
      ground: 0xd9a05b, groundAlt: 0xc98f47, road: 0x5a4a42, roadAlt: 0x66544a,
      kerbA: 0xf07d18, kerbB: 0xfdf6ec, wall: 0xa85f32, water: 0x2e9db8,
      offroadName: "sand",
    },
    props: "canyon",
  },
  {
    id: "sky",
    name: "Sky Garden",
    tagline: "Narrow banked corners above the clouds — mind the rough patch",
    width: 13.5,
    points: [
      [0, -92, 6], [52, -84, 10], [90, -48, 14], [70, -2, 10], [96, 40, 6],
      [58, 74, 10], [16, 54, 15], [-14, 86, 11], [-58, 84, 7], [-90, 48, 12],
      [-70, 2, 16], [-94, -40, 11], [-56, -76, 8],
    ],
    itemRows: [0.07, 0.29, 0.5, 0.72, 0.9],
    boostPads: [{ at: 0.97, lat: 0 }, { at: 0.38, lat: -2 }],
    shortcut: null,
    roughZone: { from: 0.78, to: 0.86 },
    palette: {
      skyTop: [0.35, 0.55, 0.95], skyHorizon: [0.92, 0.95, 1.0],
      fog: [0.92, 0.95, 1.0], fogDensity: 0.0044, sun: [0.56, 0.64, 0.42],
      ground: 0x7ed491, groundAlt: 0x6cc47f, road: 0x6b5b95, roadAlt: 0x7768a6,
      kerbA: 0xff5d8f, kerbB: 0xffffff, wall: 0x8e6cc8, water: 0xa8d8ff,
      offroadName: "cloud-grass",
    },
    props: "sky",
  },
];

/** Three cups of three tracks each; later cups run longer and harder. */
export const CUPS = [
  { id: "tidepool", name: "Tidepool Cup", tracks: ["harbor", "canyon", "sky"], laps: 3, difficulty: "easy" },
  { id: "gale", name: "Gale Cup", tracks: ["canyon", "sky", "harbor"], laps: 3, difficulty: "normal" },
  { id: "tempest", name: "Tempest Cup", tracks: ["sky", "harbor", "canyon"], laps: 4, difficulty: "hard" },
];

export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];

/** Scope counts derived from the data above, never hand-typed twice. */
export const TRACK_COUNT = TRACKS.length;
export const CUP_COUNT = CUPS.length;
export const CUP_RACE_COUNT = CUPS.reduce((n, cup) => n + cup.tracks.length, 0);
