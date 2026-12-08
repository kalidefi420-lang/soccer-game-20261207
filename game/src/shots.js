// Sunset Showdown — screenshot staging.
//
// The four ?shot= states are built by driving the real engine, never
// by painting a fake frame: cover is a fresh kickoff, action is a
// Thunder Shot wind-up with the chain lit, goal is a settled strike
// run through the engine until the celebration, final is a
// golden-goal winner run through to its celebration. The RNG is
// seeded per match, so a staged shot replays exactly.
import { GOAL_HALF, PITCH_CX, PITCH_CY } from './config.js';
import { PHASE_CELEBRATE, PHASE_PLAY, createMatch } from './state.js';
import { step } from './engine.js';
import { blankInput } from './input.js';

const DT = 1 / 60;

function runSteps(state, n, inputFn) {
  for (let i = 0; i < n; i++) {
    step(state, inputFn ? inputFn(i) : blankInput(), DT);
  }
}

function placeStriker(state, x, y) {
  const striker = state.players.find(
    (p) => p.team === 'home' && p.role === 'striker',
  );
  striker.x = x;
  striker.y = y;
  striker.vx = 0;
  striker.vy = 0;
  striker.facing = 0;
  state.ball.owner = striker;
  state.ball.x = x + 31;
  state.ball.y = y;
  state.ball.z = 0;
  state.control = striker;
  return striker;
}

function placeKeeper(state, x, y) {
  const keeper = state.players.find(
    (p) => p.team === 'away' && p.role === 'keeper',
  );
  keeper.x = x;
  keeper.y = y;
  keeper.vx = 0;
  keeper.vy = 0;
  return keeper;
}

// One wound-up strike: full power, curled at the far corner. Fires on
// the first step (Space released), then the engine runs free.
function strikeSetup(state, power, curl, aimY) {
  const striker = placeStriker(state, 980, 390);
  // The keeper holds his bisector line, as he would after the
  // striker dribbled into the box — not his kickoff spot.
  placeKeeper(state, 1193, 408);
  state.charge = {
    power,
    curl,
    aimX: 1220,
    aimY,
    shooter: striker,
  };
  striker.lean = 0.35 * power;
  return striker;
}

function runStrikeUntil(state, wantScore, maxSteps) {
  // Step 0 releases the shot; the rest is live play. The curl comes
  // from the key, not the preset charge — humanShoot re-reads it.
  runSteps(state, 1, (i) => {
    const input = blankInput();
    input.shootReleased = true;
    input.curlKeys = -1;
    return input;
  });
  for (let i = 0; i < maxSteps; i++) {
    step(state, blankInput(), DT);
    if (
      state.phase === PHASE_CELEBRATE &&
      state.score.home === wantScore.home &&
      state.score.away === wantScore.away
    ) {
      return true;
    }
    if (state.phase !== PHASE_PLAY && state.phase !== PHASE_CELEBRATE) {
      return false;
    }
  }
  return false;
}

export function applyShot(state, name) {
  if (name === 'cover') {
    // Fresh kickoff: 0:0, 90:00, both teams in formation, ball centre.
    state.phase = PHASE_PLAY;
    state.phaseT = 0;
    return state;
  }
  if (name === 'action') {
    // Thunder Shot wind-up: the chain is lit (combo x3), RUE is
    // winding up with the ball, the aim line curls to the far corner.
    state.phase = PHASE_PLAY;
    state.phaseT = 0;
    state.timeLeft = 119.1;
    state.matchTime = 0.9;
    const rue = state.players.find((p) => p.name === 'RUE');
    const ash = state.players.find((p) => p.name === 'ASH');
    const sable = state.players.find((p) => p.name === 'SABLE');
    const marlow = state.players.find((p) => p.name === 'MARLOW');
    const wren = state.players.find((p) => p.name === 'WREN');
    const flint = state.players.find((p) => p.name === 'FLINT');
    rue.x = 1000;
    rue.y = 380;
    rue.facing = 0;
    rue.lean = 0.28;
    ash.x = 880;
    ash.y = 470;
    sable.x = 1012;
    sable.y = 432;
    marlow.x = 760;
    marlow.y = 300;
    wren.x = 1196;
    wren.y = 428;
    flint.x = 86;
    flint.y = 410;
    state.ball.owner = rue;
    state.ball.x = 1031;
    state.ball.y = 380;
    state.control = rue;
    state.combo.home = 3;
    state.combo.best.home = 3;
    state.thunderAnnounced = true;
    state.charge = {
      power: 0.8,
      curl: -1,
      aimX: 1220,
      aimY: PITCH_CY - 30,
      shooter: rue,
    };
    state.ticker = [{ text: 'THROUGH BALL — RUE is in behind!', t: 0 }];
    return state;
  }
  if (name === 'goal' || name === 'final') {
    // A real goal, retried until one lands: each attempt is a fresh
    // seeded match, so the retries differ and one scores.
    const wantScore = name === 'goal' ? { home: 1, away: 0 } : { home: 2, away: 1 };
    for (let attempt = 0; attempt < 40; attempt++) {
      const fresh = createMatch('normal');
      fresh.phase = PHASE_PLAY;
      fresh.phaseT = 0;
      if (name === 'final') {
        fresh.score.home = 1;
        fresh.score.away = 1;
        fresh.goldenGoal = true;
        fresh.timeLeft = 0;
        fresh.matchTime = 120;
      }
      strikeSetup(fresh, 0.95, -1, PITCH_CY - 30);
      const scored = runStrikeUntil(fresh, wantScore, 600);
      if (scored) {
        // 25 frames into the celebration: banner up, confetti spread.
        runSteps(fresh, 25);
        Object.keys(state).forEach((k) => delete state[k]);
        Object.assign(state, fresh);
        return state;
      }
    }
    // Fallback: a plain kickoff rather than a broken frame.
    state.phase = PHASE_PLAY;
    return state;
  }
  return state;
}
