// Sunset Showdown — match state: who is where, what the score is, and
// which phase the match is in. One job: create, reset and describe state;
// the rules that change it live in engine.js, physics.js and ai.js.
import {
  BALL,
  GOAL_BOTTOM,
  GOAL_TOP,
  MATCH_SECONDS,
  PITCH,
  PITCH_CX,
  PITCH_CY,
  SQUADS,
  TEAMS,
  clamp,
  mulberry32,
} from './config.js';
import { pushCommentary } from './commentary.js';

export const PHASE_TITLE = 'title';
export const PHASE_PLAY = 'play';
export const PHASE_GOAL = 'goal';
export const PHASE_FULLTIME = 'fulltime';

const GOAL_CELEBRATION_SECONDS = 2.6;

/** Kickoff formation for one team, facing its attack direction. */
function formationPositions(teamKey) {
  const team = TEAMS[teamKey];
  const home = teamKey === 'home';
  const dir = home ? 1 : -1; // home attacks right, away attacks left
  return {
    keeper: { x: team.keeperX, y: PITCH_CY },
    mid: { x: PITCH_CX - dir * 210, y: home ? PITCH_CY - 96 : PITCH_CY + 96 },
    striker: { x: PITCH_CX - dir * 82, y: home ? PITCH_CY + 88 : PITCH_CY - 88 },
  };
}

/** A fresh player record. */
function makePlayer(teamKey, spec) {
  const pos = formationPositions(teamKey)[spec.role];
  return {
    id: `${teamKey}-${spec.role}`,
    team: teamKey,
    role: spec.role,
    num: spec.num,
    name: spec.name,
    x: pos.x,
    y: pos.y,
    vx: 0,
    vy: 0,
    faceX: teamKey === 'home' ? 1 : -1,
    faceY: 0,
    stamina: 100,
    tackleCd: 0,
    shieldT: 0,
    diveT: 0,
    diveX: 0,
    diveY: 0,
    reactT: 0, // v4: keeper's reaction delay before committing to a dive
    keeperHoldT: 0, // v4: seconds a keeper holds a caught ball before distributing
    goals: 0, // v3: goals this player has scored (for the GOAL! banner)
    homeX: pos.x,
    homeY: pos.y,
  };
}

/** A brand-new match, seeded so replays are deterministic. */
export function createMatch(seed = 7) {
  const rng = mulberry32(seed);
  const state = {
    seed,
    rng,
    phase: PHASE_TITLE,
    phaseT: 0,
    timeLeft: MATCH_SECONDS,
    score: { home: 0, away: 0 },
    players: [
      ...SQUADS.home.map((spec) => makePlayer('home', spec)),
      ...SQUADS.away.map((spec) => makePlayer('away', spec)),
    ],
    ball: {
      x: PITCH_CX,
      y: PITCH_CY,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      owner: null, // the player carrying the ball, or null while it travels
      lastTouch: 'home',
      noCollectT: 0, // seconds nobody may trap the ball (after a shot/pass)
    },
    shotCharge: { active: false, power: 0, firstTime: false }, // v4: first-time intent is set when the charge starts
    passTarget: null,
    message: { text: '', t: 0, tone: 'info' },
    crowd: 0.25, // 0 calm .. 1 roaring; drives the stands animation
    winner: null, // 'home' | 'away' | 'draw' once the whistle blows
    goalScorer: null,
    goalScorerPlayer: null, // v3: the player who scored (for the banner)
    lastShooter: null, // v3: who struck the ball last (set in shootBall)
    difficulty: 'normal', // v3: 'easy' | 'normal' | 'hard' (chosen on title)
    commentary: [], // v3: commentary ticker lines, newest first
    confetti: [], // v3: goal-celebration particles {x,y,vx,vy,color,t}
    kickoffTeam: 'home',
    matchTime: 0, // v4: seconds since kickoff (fixed-step clock, deterministic)
    momentum: 0.5, // v4: win expectancy, home share 0..1 (bar under score)
    goldenGoal: false, // v4: sudden death — next goal wins
    final30: false, // v4: last 30 real seconds — clock red, crowd up
    lastReceiveT: 0, // v4: matchTime the current carrier took the ball
    lastReceiver: null, // v4: who took it (first-time finish window)
    lastKickT: -10, // v4: matchTime of the last strike (ball squash)
    lastPass: null, // v4: { passer, receiver, t } — assist credit on goals
    lastShotFirstTime: false, // v4: the last shot was struck first-time
    goalAssist: null, // v4: the passer credited on the goal just scored
    aimX: null, // v4: mouse aim point (null until the mouse aims at goal)
    aimY: null,
    ballTrail: [], // v4: last ball positions while it flies (trail render)
    fx: [], // v4: generic particles {x,y,vx,vy,t,dur,color,r} — dust, parry burst
    // v4: tiered juice (Kao 2020 — maximal feedback only for goals/saves).
    // All counters tick on the fixed step, so replays stay byte-identical.
    juice: { hitStopT: 0, slowmoT: 0, shakeT: 0, shakeDur: 0.01, shakeMag: 0, flashT: 0, flashDur: 0.01, flashColor: '#ffffff' },
    stats: {
      homeShots: 0,
      awayShots: 0,
      homePasses: 0,
      awayPasses: 0,
      homePossession: 0, // v3: seconds each side held the ball
      awayPossession: 0,
    },
  };
  placeForKickoff(state, 'home');
  return state;
}

/** Put everyone in formation and hand the ball to a team's striker. */
export function placeForKickoff(state, teamKey) {
  for (const p of state.players) {
    const pos = formationPositions(p.team)[p.role];
    p.x = pos.x;
    p.y = pos.y;
    p.vx = 0;
    p.vy = 0;
    p.diveT = 0;
    p.reactT = 0;
    p.keeperHoldT = 0;
    p.tackleCd = 0;
    p.shieldT = 0;
    p.faceX = p.team === 'home' ? 1 : -1;
    p.faceY = 0;
  }
  const striker = state.players.find((p) => p.team === teamKey && p.role === 'striker');
  state.ball.x = PITCH_CX;
  state.ball.y = PITCH_CY;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.ball.owner = striker;
  state.ball.lastTouch = teamKey;
  state.ball.noCollectT = 0;
  state.ballTrail = [];
  // v4: a kickoff receipt counts — a one-timer off the kickoff is a
  // first-time finish, same as one off a pass.
  state.lastReceiveT = state.matchTime;
  state.lastReceiver = striker;
  state.shotCharge.active = false;
  state.shotCharge.power = 0;
  state.shotCharge.firstTime = false;
  state.passTarget = null;
  state.kickoffTeam = teamKey;
}

/** Start a fresh match from the title screen. */
export function startMatch(state) {
  state.score.home = 0;
  state.score.away = 0;
  state.timeLeft = MATCH_SECONDS;
  state.winner = null;
  state.goalScorer = null;
  state.goalScorerPlayer = null;
  state.goalAssist = null;
  state.lastShotFirstTime = false;
  state.lastPass = null;
  state.goldenGoal = false;
  state.final30 = false;
  state.momentum = 0.5;
  state.matchTime = 0;
  state.ballTrail = [];
  state.fx = [];
  state.juice = { hitStopT: 0, slowmoT: 0, shakeT: 0, shakeDur: 0.01, shakeMag: 0, flashT: 0, flashDur: 0.01, flashColor: '#ffffff' };
  state.lastShooter = null;
  state.confetti = [];
  state.commentary = [];
  state.crowd = 0.25;
  state.stats.homeShots = 0;
  state.stats.awayShots = 0;
  state.stats.homePasses = 0;
  state.stats.awayPasses = 0;
  state.stats.homePossession = 0;
  state.stats.awayPossession = 0;
  placeForKickoff(state, 'home');
  setPhase(state, PHASE_PLAY);
  showMessage(state, 'KICK OFF!', 1.4, 'info');
  pushCommentary(state, 'KICK OFF! Ember Foxes vs Harbor Gulls');
}

/** The player the human drives: the home outfielder nearest the ball. */
export function controlledPlayer(state) {
  let best = null;
  let bestD = Infinity;
  for (const p of state.players) {
    if (p.team !== 'home' || p.role === 'keeper') continue;
    const d = (p.x - state.ball.x) ** 2 + (p.y - state.ball.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** The ball carrier, or null while the ball is travelling. */
export function ballCarrier(state) {
  return state.ball.owner;
}

/** Show a short banner message over the pitch. */
export function showMessage(state, text, seconds, tone = 'info') {
  state.message.text = text;
  state.message.t = seconds;
  state.message.tone = tone;
}

/** Move the match into a new phase and restart its phase timer. */
export function setPhase(state, phase) {
  state.phase = phase;
  state.phaseT = 0;
}

/** Seconds a goal celebration lasts before play resumes. */
export function goalCelebrationSeconds() {
  return GOAL_CELEBRATION_SECONDS;
}

/**
 * v4: tiered juice (Kao 2020 — dose, not virtue). Merge a feedback event
 * into the juice counters, keeping the strongest active effect of each
 * kind. All counters tick on the fixed step, so replays stay identical.
 * `j` may carry hitStop, slowmo, shake { mag, dur }, flash { color, dur }.
 */
export function addJuice(state, j) {
  const juice = state.juice;
  if (j.hitStop) juice.hitStopT = Math.max(juice.hitStopT, j.hitStop);
  if (j.slowmo) juice.slowmoT = Math.max(juice.slowmoT, j.slowmo);
  if (j.shake) {
    juice.shakeMag = Math.max(juice.shakeMag, j.shake.mag);
    juice.shakeT = Math.max(juice.shakeT, j.shake.dur);
    juice.shakeDur = Math.max(juice.shakeDur, j.shake.dur);
  }
  if (j.flash) {
    juice.flashColor = j.flash.color;
    juice.flashT = Math.max(juice.flashT, j.flash.dur);
    juice.flashDur = Math.max(juice.flashDur, j.flash.dur);
  }
}

/** v4: spawn generic particles (dust, parry bursts) from the seeded RNG. */
export function spawnFx(state, x, y, count, colors, speed, dur, rMin = 2, rMax = 4) {
  for (let i = 0; i < count; i += 1) {
    const a = state.rng() * Math.PI * 2;
    const s = speed * (0.4 + state.rng() * 0.8);
    state.fx.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - speed * 0.3,
      t: dur * (0.6 + state.rng() * 0.4),
      dur,
      color: colors[Math.floor(state.rng() * colors.length)],
      r: rMin + state.rng() * (rMax - rMin),
    });
  }
}

/** True when the ball is inside a goal mouth's vertical span. */
export function ballInMouth(ball) {
  return ball.y > GOAL_TOP + 4 && ball.y < GOAL_BOTTOM - 4;
}

/** The goal line the given team attacks (its scoring end). */
export function attackLineX(teamKey) {
  return TEAMS[teamKey].attackX;
}

/** Keep a point inside the pitch, with a small margin for keepers. */
export function clampToPitch(x, y, margin = 6) {
  return {
    x: clamp(x, PITCH.x + margin, PITCH.x + PITCH.w - margin),
    y: clamp(y, PITCH.y + margin, PITCH.y + PITCH.h - margin),
  };
}

/** Is the ball slow enough and close enough for a player to take it? */
export function ballIsCatchable(state, player) {
  const b = state.ball;
  if (b.owner !== null) return false;
  const speed = Math.hypot(b.vx, b.vy);
  const d = Math.hypot(player.x - b.x, player.y - b.y);
  return d < BALL.controlRadius + 6 && speed < 700;
}
