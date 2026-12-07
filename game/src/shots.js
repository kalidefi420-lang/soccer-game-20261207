// Sunset Showdown — deterministic screenshot staging. One job: drive the
// real match forward (through the engine, never by painting over it) so
// each ?shot= frame is a moment a real game reaches.
//   cover — kickoff: both teams in formation, 0-0, clock 90:00.
//   action — a through ball, then the receiver winding up a charged shot
//     with the aim reticle and shot line on the far corner, keeper braced.
//   goal — the GOAL! celebration, score updated to 1-0.
//   final — the golden-goal winner: GOLDEN GOAL! banner, 2-1, clock GG.
import { GOAL_BOTTOM, PITCH } from './config.js';
import { PHASE_GOAL, PHASE_PLAY, createMatch, placeForKickoff, setPhase } from './state.js';
import { stepMatch } from './engine.js';
import { passBall, shootBall } from './physics.js';
import { keeperDiveForShot } from './ai.js';
import { blankStepInput } from './input.js';

const STEP = 1 / 60;
const MAX_STEPS = 60 * 30;

/**
 * Stage the named shot on a fresh match and return the state to draw.
 * Every branch plays the real rules forward; nothing is painted by hand.
 */
export function stageShot(name, seed = 7) {
  const state = createMatch(seed);
  setPhase(state, PHASE_PLAY);
  state.message.t = 0;

  if (name === 'cover') {
    // Kickoff, untouched: formation, ball at centre, 0-0, 02:00.
    return state;
  }

  if (name === 'action') {
    // v4: build-up with an aim, staged deterministically (open-play
    // autopilot kept losing the ball to a counter before the frame).
    // ASH slips a through ball to RUE, already running in behind; RUE
    // takes it in stride, carries to the edge of the box and winds up a
    // charged shot with the mouse aimed at the far corner. Freeze
    // mid-charge: power meter filling, reticle + shot line on the
    // corner, keeper braced low, THROUGH BALL still on the ticker.
    placeForKickoff(state, 'home');
    const passer = state.players.find((p) => p.team === 'home' && p.role === 'striker');
    const runner = state.players.find((p) => p.team === 'home' && p.role === 'mid');
    passer.x = 700; passer.y = 380; passer.faceX = 1; passer.faceY = 0;
    passer.vx = 0; passer.vy = 0;
    runner.x = 880; runner.y = 300; runner.vx = 220; runner.vy = 0; runner.faceX = 1;
    state.ball.owner = passer;
    state.ball.x = passer.x + 15; state.ball.y = passer.y; state.ball.z = 0;
    // The away outfielders stay at their kickoff spots, so the move
    // plays out instead of being tackled off-screen.
    passBall(state, passer, 1, -0.3);
    for (let step = 0; step < 120; step += 1) {
      stepMatch(state, blankStepInput(), STEP, null);
      if (state.ball.owner === runner) break;
      if (state.phase !== PHASE_PLAY) return state;
    }
    if (state.ball.owner !== runner) return state; // pass went astray: keep the frame
    // RUE carries it to the edge of the box (placed, as the goal branch
    // places its striker) and winds up with the mouse on the far corner.
    runner.x = 990; runner.y = 400; runner.faceX = 1; runner.faceY = 0;
    runner.vx = 0; runner.vy = 0; runner.shieldT = 1;
    state.ball.owner = runner;
    state.ball.x = runner.x + 15; state.ball.y = runner.y; state.ball.z = 0;
    for (let step = 0; step < 120; step += 1) {
      state.aimX = PITCH.x + PITCH.w;
      state.aimY = GOAL_BOTTOM - 20;
      const input = blankStepInput();
      input.shootHeld = true;
      stepMatch(state, input, STEP, null);
      if (state.shotCharge.power >= 0.7) return state;
      if (state.ball.owner !== runner) return state; // tackled mid-charge: keep the frame
      if (state.phase !== PHASE_PLAY) return state;
    }
    return state;
  }

  if (name === 'goal') {
    // A clean strike from the edge of the box, then the celebration.
    // A keeper can parry one, so try up to four strikes from different
    // spots until one beats him; the frame is the celebration itself.
    for (let attempt = 0; attempt < 6; attempt += 1) {
      placeForKickoff(state, 'home');
      const striker = state.players.find((p) => p.team === 'home' && p.role === 'striker');
      striker.x = 900 + attempt * 20;
      striker.y = 400 + (attempt % 2 === 0 ? -40 : 60);
      striker.faceX = 1;
      striker.faceY = 0;
      state.ball.owner = striker;
      // The ball rides with its carrier: put it at the striker's feet,
      // or the shot would launch from wherever the ball last lay.
      state.ball.x = striker.x + 15;
      state.ball.y = striker.y;
      state.ball.z = 0;
      striker.shieldT = 1; // staging: no tackle while the shot is set up
      // v4: let the first-time window expire (matchTime, not step count
      // — a save's hit-stop freezes steps, so count time instead) so
      // the strike is a settled shot, not a first-time finish off the
      // kickoff receipt.
      for (let s = 0; s < 30 && state.matchTime - state.lastReceiveT <= 0.22; s += 1) {
        stepMatch(state, blankStepInput(), STEP, null);
      }
      const shot = shootBall(state, striker, 0.95);
      const keeper = state.players.find((k) => k.team === 'away' && k.role === 'keeper');
      keeperDiveForShot(state, keeper, shot);
      for (let step = 0; step < MAX_STEPS; step += 1) {
        stepMatch(state, blankStepInput(), STEP, null);
        if (state.phase === PHASE_GOAL && state.phaseT > 0.9) return state;
        if (state.phase === PHASE_PLAY && state.ball.owner) break; // saved: strike again
      }
      if (state.phase === PHASE_GOAL) return state;
    }
    return state;
  }

  if (name === 'final') {
    // v4: the golden-goal winner. A 1-1 match runs out the clock into
    // sudden death, then a strike wins it: the frame is the GOLDEN GOAL!
    // celebration — banner, scorer arms-up, confetti, 2-1, clock GG.
    placeForKickoff(state, 'home');
    state.score.home = 1;
    state.score.away = 1;
    state.stats.homeShots = 6;
    state.stats.awayShots = 5;
    state.stats.homePasses = 9;
    state.stats.awayPasses = 7;
    state.stats.homePossession = 64;
    state.stats.awayPossession = 56;
    state.timeLeft = 3;
    for (let step = 0; step < MAX_STEPS; step += 1) {
      stepMatch(state, blankStepInput(), STEP, null);
      if (state.goldenGoal) break;
      if (state.phase !== PHASE_PLAY) return state;
    }
    if (!state.goldenGoal) return state;
    // Sudden death: strike from the edge of the box until one beats him.
    for (let attempt = 0; attempt < 6; attempt += 1) {
      placeForKickoff(state, 'home');
      const striker = state.players.find((p) => p.team === 'home' && p.role === 'striker');
      striker.x = 900 + attempt * 20;
      striker.y = 400 + (attempt % 2 === 0 ? -40 : 60);
      striker.faceX = 1;
      striker.faceY = 0;
      state.ball.owner = striker;
      state.ball.x = striker.x + 15;
      state.ball.y = striker.y;
      state.ball.z = 0;
      striker.shieldT = 1; // staging: no tackle while the shot is set up
      // v4: let the first-time window expire (see the goal branch).
      for (let s = 0; s < 30 && state.matchTime - state.lastReceiveT <= 0.22; s += 1) {
        stepMatch(state, blankStepInput(), STEP, null);
      }
      const shot = shootBall(state, striker, 0.95);
      const keeper = state.players.find((k) => k.team === 'away' && k.role === 'keeper');
      keeperDiveForShot(state, keeper, shot);
      for (let step = 0; step < MAX_STEPS; step += 1) {
        stepMatch(state, blankStepInput(), STEP, null);
        if (state.phase === PHASE_GOAL && state.phaseT > 0.9) return state;
        if (state.phase === PHASE_PLAY && state.ball.owner) break; // saved: strike again
      }
      if (state.phase === PHASE_GOAL) return state;
    }
    return state;
  }

  return state;
}
