// Sunset Showdown — constants, teams, difficulty table, seeded RNG.
//
// Every number the game runs on lives here, so a balance tweak is one
// edit and the engine, physics and AI all read the same truth.
export const CANVAS_W = 1280;
export const CANVAS_H = 720;

// Pitch geometry. The pitch sits between the crowd strip (top) and the
// HUD strip (bottom); the goals hang off its left and right edges.
export const PITCH = { x: 60, y: 165, w: 1160, h: 490 };
export const PITCH_LEFT = PITCH.x;
export const PITCH_RIGHT = PITCH.x + PITCH.w;
export const PITCH_TOP = PITCH.y;
export const PITCH_BOTTOM = PITCH.y + PITCH.h;
export const PITCH_CX = PITCH.x + PITCH.w / 2;
export const PITCH_CY = PITCH.y + PITCH.h / 2;

export const GOAL_HALF = 62; // goal mouth is 124 px tall
export const NET_DEPTH = 24;
export const BOX_DEPTH = 150;
export const BOX_HALF = 150;
export const SIX_DEPTH = 64;
export const SIX_HALF = 82;
export const SPOT_DIST = 105; // penalty spot from the goal line
export const CENTER_R = 78;

// Players and ball.
export const PLAYER_R = 22;
export const BALL_R = 12;
export const BASE_SPEED = 235; // px per second, outfielders
export const SPRINT_SPEED = 325;
export const KEEPER_SPEED = 250;
export const STAMINA_MAX = 100;
export const STAMINA_DRAIN = 34; // per second of sprinting
export const STAMINA_REGEN = 22; // per second while not sprinting
export const CONTROL_R = 30; // collect radius around a player
export const TACKLE_R = 30; // challenge reach
export const SEPARATION = 46; // minimum centre distance between players

// Match shape: 2 real minutes stand for a 90-minute match.
export const MATCH_SECONDS = 120;
export const HALF_SECONDS = 60;
export const FIRST_TO = 3;
export const FINAL_30 = 30; // seconds left when the endgame starts

// Difficulties. Keeper reaction is the time after a shot is struck
// during which the keeper cannot save at all — a placed finish beats
// it; dive error is the keeper's placement noise.
export const DIFFICULTIES = {
  easy: {
    label: 'EASY',
    aiSpeed: 0.85,
    keeperReact: 0.28,
    diveErr: 1.5,
    aiShotWait: 3.2,
    aiShotErr: 46,
  },
  normal: {
    label: 'NORMAL',
    aiSpeed: 1.0,
    keeperReact: 0.2,
    diveErr: 1.0,
    aiShotWait: 2.2,
    aiShotErr: 34,
  },
  hard: {
    label: 'HARD',
    aiSpeed: 1.12,
    keeperReact: 0.14,
    diveErr: 0.55,
    aiShotWait: 1.4,
    aiShotErr: 24,
  },
};
export const DIFFICULTY_KEYS = ['easy', 'normal', 'hard'];

// Teams. Ember Foxes attack right in the first half; Harbor Gulls
// attack left. Names are original.
export const TEAMS = {
  home: {
    key: 'home',
    name: 'Ember Foxes',
    short: 'FOX',
    color: '#f5821f',
    dark: '#c85a0a',
    light: '#ffb066',
    sub: { num: 12, name: 'PIP', role: 'sub' },
  },
  away: {
    key: 'away',
    name: 'Harbor Gulls',
    short: 'GULL',
    color: '#17a398',
    dark: '#0d6e68',
    light: '#5ed6cb',
    sub: { num: 11, name: 'KIP', role: 'sub' },
  },
};

export const ROSTER = {
  home: [
    { num: 1, name: 'FLINT', role: 'keeper' },
    { num: 7, name: 'RUE', role: 'mid' },
    { num: 9, name: 'ASH', role: 'striker' },
  ],
  away: [
    { num: 1, name: 'WREN', role: 'keeper' },
    { num: 8, name: 'SABLE', role: 'mid' },
    { num: 10, name: 'MARLOW', role: 'striker' },
  ],
};

// Tiny helpers shared by every module.
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
export function lerp(a, b, t) {
  return a + (b - a) * t;
}
export function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}
export function angleTo(ax, ay, bx, by) {
  return Math.atan2(by - ay, bx - ax);
}
// Deterministic RNG (mulberry32). One stream per match, seeded from
// the match index, so a staged shot replays exactly.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Game clock: real seconds left -> match minutes:seconds.
// 120 real seconds stand for 90 match minutes, so one real second
// is 45 match seconds.
export function clockText(timeLeft) {
  if (timeLeft <= 0) return '0:00';
  const total = Math.max(0, Math.round((timeLeft / MATCH_SECONDS) * 90 * 60));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
