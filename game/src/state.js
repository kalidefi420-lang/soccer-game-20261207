// Sunset Showdown — match state.
//
// One plain object holds the whole match. Nothing here draws or
// decides; it only describes: players, ball, clock, score, phases,
// combo, stats, juice and effects. The engine mutates it one fixed
// step at a time.
import {
  BOX_DEPTH,
  CENTER_R,
  DIFFICULTIES,
  FIRST_TO,
  GOAL_HALF,
  MATCH_SECONDS,
  PITCH,
  PITCH_CX,
  PITCH_CY,
  PITCH_LEFT,
  PITCH_RIGHT,
  ROSTER,
  SPOT_DIST,
  STAMINA_MAX,
  TEAMS,
  makeRng,
} from './config.js';

export const PHASE_TITLE = 'title';
export const PHASE_PLAY = 'play';
export const PHASE_CELEBRATE = 'celebrate';
export const PHASE_HALFTIME = 'halftime';
export const PHASE_FULLTIME = 'fulltime';

let matchCounter = 0;

function makePlayer(teamKey, spec, x, y) {
  return {
    team: teamKey,
    num: spec.num,
    name: spec.name,
    role: spec.role,
    x,
    y,
    vx: 0,
    vy: 0,
    facing: teamKey === 'home' ? 0 : Math.PI, // radians, 0 = right
    stamina: STAMINA_MAX,
    speedBoost: 0, // super-sub fresh legs: +0.10 while active
    speedBoostT: 0,
    tackleCd: 0,
    shieldT: 0, // brief window after a restart / challenge
    goals: 0,
    diving: false,
    diveX: 0,
    diveY: 0,
    crouch: false,
    armsUp: false,
    lean: 0, // wind-up lean while charging a shot
    onPitch: true,
  };
}

// Kickoff formation for one half. homeAttacksRight flips at half-time.
// The kicking team puts its striker on the centre spot with the ball.
function formation(state, kickingTeam) {
  const right = state.homeAttacksRight;
  const homeGoalX = right ? PITCH_LEFT : PITCH_RIGHT;
  const awayGoalX = right ? PITCH_RIGHT : PITCH_LEFT;
  const dir = right ? 1 : -1; // home's attacking direction
  const put = (p, x, y) => {
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    p.diving = false;
    p.crouch = false;
    p.armsUp = false;
    p.lean = 0;
  };
  const [hk, hm, hs] = state.players.filter((p) => p.team === 'home');
  const [ak, am, as] = state.players.filter((p) => p.team === 'away');
  put(hk, homeGoalX + (right ? 26 : -26), PITCH_CY);
  put(ak, awayGoalX + (right ? -26 : 26), PITCH_CY);
  put(hm, PITCH_CX - dir * 210, PITCH_CY - 130);
  put(am, PITCH_CX + dir * 210, PITCH_CY + 130);
  put(hs, PITCH_CX - dir * 46, PITCH_CY + 40);
  put(as, PITCH_CX + dir * 46, PITCH_CY - 40);
  hk.facing = right ? 0 : Math.PI;
  ak.facing = right ? Math.PI : 0;
  hm.facing = dir > 0 ? 0 : Math.PI;
  am.facing = dir > 0 ? Math.PI : 0;
  hs.facing = dir > 0 ? 0 : Math.PI;
  as.facing = dir > 0 ? Math.PI : 0;
  // Kicking team's striker takes the centre spot.
  const kicker = kickingTeam === 'home' ? hs : as;
  kicker.x = PITCH_CX;
  kicker.y = PITCH_CY;
  return kicker;
}

export function createMatch(difficultyKey = 'normal') {
  matchCounter += 1;
  const rng = makeRng(20261207 + matchCounter * 7919);
  const state = {
    difficulty: difficultyKey,
    diff: DIFFICULTIES[difficultyKey],
    phase: PHASE_TITLE,
    phaseT: 0,
    timeLeft: MATCH_SECONDS,
    matchTime: 0,
    score: { home: 0, away: 0 },
    firstTo: FIRST_TO,
    goldenGoal: false,
    halftimeDone: false,
    homeAttacksRight: true,
    players: [],
    bench: {
      home: { ...TEAMS.home.sub },
      away: { ...TEAMS.away.sub },
    },
    subUsed: { home: false, away: false },
    ball: {
      x: PITCH_CX,
      y: PITCH_CY,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      owner: null,
      lastTouch: 'home',
      noCollectT: 0,
      passTarget: null,
      curl: 0,
      thunder: false,
      trail: [],
    },
    control: null, // the home player the human drives
    charge: null, // { power, curl, aimX, aimY } while Space is held
    combo: { home: 0, away: 0, best: { home: 0, away: 0 } },
    stats: {
      shots: { home: 0, away: 0 },
      onTarget: { home: 0, away: 0 },
      passes: { home: 0, away: 0 },
      fouls: { home: 0, away: 0 },
      possession: { home: 0, away: 0 },
    },
    momentum: 0.5, // 0 = all Gulls, 1 = all Foxes; display only
    crowd: 0.35, // excitement 0..1; drives arms and bounce
    juice: { hitStop: 0, slowmo: 0, slowmoT: 0, shake: 0, flash: 0, flashColor: '#ffd94a' },
    fx: { confetti: [], dust: [], bursts: [] },
    banner: null, // { text, sub, t, dur, kind }
    ticker: [], // last 3 lines, each { text, t }
    restart: null, // { kind, team, taker, x, y, t }
    keeper: {
      home: { reactT: 0, diving: false, diveX: 0, diveY: 0 },
      away: { reactT: 0, diving: false, diveX: 0, diveY: 0 },
    },
    lastReceiveT: -10,
    lastReceiver: null,
    lastPasser: null,
    lastPassT: -10,
    lastShooter: null,
    aiShotT: 0,
    goalScorer: null,
    goalAssist: null,
    goalFirstTime: false,
    goalThunder: false,
    final30: false,
    winner: null,
    rng,
    matchIndex: matchCounter,
  };
  for (const spec of ROSTER.home) {
    state.players.push(makePlayer('home', spec, PITCH_CX, PITCH_CY));
  }
  for (const spec of ROSTER.away) {
    state.players.push(makePlayer('away', spec, PITCH_CX, PITCH_CY));
  }
  formation(state, 'home');
  state.ball.owner = state.players.find(
    (p) => p.team === 'home' && p.role === 'striker',
  );
  state.control = state.ball.owner;
  return state;
}

// Place the teams for a kickoff and hand the ball to the kicking
// team's striker. Used after goals and at match start.
export function setupKickoff(state, kickingTeam) {
  const kicker = formation(state, kickingTeam);
  state.ball.x = PITCH_CX;
  state.ball.y = PITCH_CY;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.ball.owner = kicker;
  state.ball.passTarget = null;
  state.ball.noCollectT = 0;
  state.ball.curl = 0;
  state.ball.thunder = false;
  state.ball.trail = [];
  state.charge = null;
  state.restart = null;
  for (const p of state.players) {
    p.shieldT = 1.0; // a full second at kickoff: the human gets a touch first
    p.tackleCd = 0;
  }
  state.control = state.players.find(
    (p) => p.team === 'home' && p.role === 'striker',
  );
}

// Goal-line helpers shared by physics and AI.
export function attackDir(state, teamKey) {
  if (teamKey === 'home') return state.homeAttacksRight ? 1 : -1;
  return state.homeAttacksRight ? -1 : 1;
}
export function goalX(state, teamKey) {
  // The x of the goal the team attacks.
  return attackDir(state, teamKey) > 0 ? PITCH_RIGHT : PITCH_LEFT;
}
export function ownGoalX(state, teamKey) {
  return attackDir(state, teamKey) > 0 ? PITCH_LEFT : PITCH_RIGHT;
}
export function goalCenterY() {
  return PITCH_CY;
}
export function inMouth(y) {
  return Math.abs(y - PITCH_CY) < GOAL_HALF;
}
export function distToGoal(state, teamKey, x, y) {
  const gx = goalX(state, teamKey);
  return Math.hypot(gx - x, PITCH_CY - y);
}

export { BOX_DEPTH, CENTER_R, SPOT_DIST };
