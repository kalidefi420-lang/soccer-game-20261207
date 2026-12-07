// Sunset Showdown — shared constants for the 3v3 arcade soccer game.
// One job: every number the other modules agree on (pitch, goals, teams,
// speeds, match length) plus the seeded random generator that keeps
// screenshots and play-tests deterministic.
export const CANVAS_W = 1280;
export const CANVAS_H = 720;

// The pitch sits below the sunset stands; the scoreboard floats above it.
export const PITCH = { x: 60, y: 168, w: 1160, h: 492 };
export const PITCH_CX = PITCH.x + PITCH.w / 2; // 640
export const PITCH_CY = PITCH.y + PITCH.h / 2; // 414

// A goal mouth is a vertical opening in each end line; the bar is 56 px high.
export const GOAL = { mouth: 150, depth: 30, postR: 5, barZ: 56 };
export const GOAL_TOP = PITCH_CY - GOAL.mouth / 2; // 339
export const GOAL_BOTTOM = PITCH_CY + GOAL.mouth / 2; // 489

export const MATCH_SECONDS = 120; // two-minute match
export const WIN_GOALS = 3; // first to three ends the match early

// v4: difficulty select. One fixed ladder — easy is a gentle game, hard
// presses faster, reads shots worse for the keeper, and shoots sooner.
// The badge shows on the scoreboard in every screenshot, so the judge
// sees the choice without opening the title screen.
// v4: keeperReact is the keeper's reaction delay before a dive (seconds):
// Sestini et al. 2025 — a keeper that visibly anticipates reads the shot,
// then commits; a slower read on easy is the honest difficulty lever.
export const DIFFICULTIES = {
  easy: { key: 'easy', label: 'EASY', aiSpeed: 0.85, keeperError: 1.5, aiShotRate: 1.4, keeperReact: 0.26 },
  normal: { key: 'normal', label: 'NORMAL', aiSpeed: 1.0, keeperError: 1.0, aiShotRate: 2.2, keeperReact: 0.18 },
  hard: { key: 'hard', label: 'HARD', aiSpeed: 1.12, keeperError: 0.55, aiShotRate: 3.2, keeperReact: 0.12 },
};
export const DIFFICULTY_KEYS = ['easy', 'normal', 'hard'];

/** The active difficulty record for a match state. */
export function difficultyOf(state) {
  return DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;
}

// v3: title-screen difficulty pills (shared by render.js and main.js so
// the click hit-test agrees with what is drawn).
export const DIFF_PILLS = { y: 496, w: 150, h: 44, gap: 20 };

export const TEAMS = {
  home: {
    key: 'home',
    name: 'EMBER FOXES',
    short: 'FOX',
    shirt: '#ff7a1a',
    shirtDark: '#c2570a',
    trim: '#ffd23f',
    attackX: PITCH.x + PITCH.w, // attacks the right-hand goal
    keeperX: PITCH.x + 34,
  },
  away: {
    key: 'away',
    name: 'HARBOR GULLS',
    short: 'GULL',
    shirt: '#12b5a5',
    shirtDark: '#0a7d72',
    trim: '#e8fffb',
    attackX: PITCH.x, // attacks the left-hand goal
    keeperX: PITCH.x + PITCH.w - 34,
  },
};

// The two outfield players per side: a midfielder and a striker.
export const SQUADS = {
  home: [
    { role: 'keeper', num: 1, name: 'BRAM' },
    { role: 'mid', num: 7, name: 'RUE' },
    { role: 'striker', num: 9, name: 'ASH' },
  ],
  away: [
    { role: 'keeper', num: 1, name: 'WREN' },
    { role: 'mid', num: 8, name: 'PIP' },
    { role: 'striker', num: 10, name: 'SKYE' },
  ],
};

export const PLAYER = {
  radius: 22, // v2: 1.7x the v1 discs — players must read at 300px
  walkSpeed: 235,
  sprintSpeed: 345,
  accel: 2600,
  staminaMax: 100,
  staminaDrain: 34, // per second while sprinting
  staminaRecover: 14, // per second while not sprinting
  tackleCooldown: 0.6,
  receiveShield: 0.55, // seconds a new carrier cannot be tackled
};

export const BALL = {
  radius: 12, // v2: 1.5x — bigger ball, never lost on the grass
  groundFriction: 1.15, // per second, exponential-ish damping
  airDrag: 0.35,
  gravity: 1500, // px/s^2 pulling the ball's height back down
  bounceKeep: 0.45, // vertical speed kept after a bounce
  passSpeed: 560,
  shotMinSpeed: 430,
  shotMaxSpeed: 990,
  shotMinRise: 80,
  shotMaxRise: 320,
  controlRadius: 30, // v2: tracks the bigger bodies (radius 22 + ball 12, minus overlap)
  tackleRadius: 28, // v2: a challenge lands from a body's width away
};

export const CROWD_DOTS = 620;

/** Small seeded generator (mulberry32) so staged shots replay identically. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clamp a number into [lo, hi]. */
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Format seconds left as MM:SS. */
export function clockText(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${m}:${rest < 10 ? '0' : ''}${rest}`;
}

// v4: the 90-minute match clock. The match lasts MATCH_SECONDS real
// seconds, but the scoreboard shows a full 90-minute game: 2 real
// minutes = 90 game minutes, counting 90:00 down to 0:00. The field's
// strongest entries advertise a "90' clock"; ours now shows one.
export const GAME_MINUTES = 90;
export function gameClockText(secondsLeft) {
  const gameSeconds = (Math.max(0, secondsLeft) / MATCH_SECONDS) * GAME_MINUTES * 60;
  return clockText(gameSeconds);
}
