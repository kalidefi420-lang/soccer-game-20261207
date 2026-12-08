// Sunset Showdown — AI.
//
// Three jobs: the away team's brain, the home teammates' support
// runs, and both keepers' positioning. The human is never driven
// here — control switching only picks WHICH home player the human
// drives. Difficulty scales away speed, keeper reaction and shot
// eagerness; it never teleports a player or bends a ball.
import {
  BASE_SPEED,
  BOX_HALF,
  GOAL_HALF,
  KEEPER_SPEED,
  PITCH_CX,
  PITCH_CY,
  PITCH_LEFT,
  PITCH_RIGHT,
  SPRINT_SPEED,
  clamp,
  dist,
} from './config.js';
import { attackDir, goalX, ownGoalX } from './state.js';
import { passBall } from './physics.js';

function steer(p, tx, ty, speed, forceSprint) {
  const d = dist(p.x, p.y, tx, ty);
  if (d < 8) {
    p.vx = 0;
    p.vy = 0;
    p.sprinting = false;
    return;
  }
  // A presser sprints into the challenge when told to; everyone else
  // only sprints over open ground. Stamina gates both.
  const wantSprint = (forceSprint || d > 200) && p.stamina > 25;
  const sp = wantSprint ? speed * 1.38 : speed;
  const boosted = sp * (1 + (p.speedBoost || 0));
  p.vx = ((tx - p.x) / d) * boosted;
  p.vy = ((ty - p.y) / d) * boosted;
  p.sprinting = wantSprint;
}

function stop(p) {
  p.vx = 0;
  p.vy = 0;
  p.sprinting = false;
}

// Best teammate to pass to: forward progress first, then openness,
// then closeness. Keepers only get it when nobody else is open.
export function choosePassTarget(state, passer) {
  const dir = attackDir(state, passer.team);
  let best = null;
  let bestScore = -Infinity;
  for (const t of state.players) {
    if (t.team !== passer.team || t === passer) continue;
    const forward = (t.x - passer.x) * dir;
    let nearestFoe = Infinity;
    for (const f of state.players) {
      if (f.team === passer.team) continue;
      nearestFoe = Math.min(nearestFoe, dist(t.x, t.y, f.x, f.y));
    }
    const d = dist(passer.x, passer.y, t.x, t.y);
    let score = forward * 1.6 + Math.min(nearestFoe, 220) - d * 0.35;
    if (t.role === 'keeper') score -= 260;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

// The keeper stands on the ball-to-goal-centre bisector and steals
// ground as the striker enters the box, up to 46 px off his line.
// He crouches while a shot is being charged at him. While diving,
// physics steers him — this function stays out of the way.
export function keeperHome(state, keeper, dt) {
  if (keeper.diving) return;
  const b = state.ball;
  if (b.owner === keeper) {
    stop(keeper);
    if (keeper.holdT !== undefined && keeper.holdT > 0) {
      keeper.holdT -= dt;
      return;
    }
    const target = choosePassTarget(state, keeper);
    if (target) passBall(state, keeper, target);
    return;
  }
  // A fast ball heading for this goal: plant the feet. The keeper
  // holds the position he had when the shot was struck — tracking
  // the ball to its crossing point would let him stand where it
  // arrives without ever diving. The dive decides the save.
  const ballSpeed = Math.hypot(b.vx, b.vy);
  const gx0 = ownGoalX(state, keeper.team);
  if (!b.owner && ballSpeed > 400 && (gx0 - b.x) * b.vx > 0) {
    stop(keeper);
    return;
  }
  const gx = ownGoalX(state, keeper.team);
  const gcy = PITCH_CY;
  const ballDist = dist(b.x, b.y, gx, gcy);
  const stepUp = 46 * clamp(1 - ballDist / 520, 0, 1);
  const dx = b.x - gx;
  const dy = b.y - gcy;
  const len = Math.hypot(dx, dy) || 1;
  // Stand on the bisector, stepUp px toward the ball from the line.
  let tx = gx + (dx / len) * stepUp;
  let ty = gcy + (dy / len) * stepUp;
  ty = clamp(ty, gcy - BOX_HALF, gcy + BOX_HALF);
  tx = gx + (gx === PITCH_LEFT ? 12 : -12) + (tx - gx) * 0.6;
  // Crouch when a shot is being wound up at this goal.
  keeper.crouch =
    !!state.charge &&
    state.ball.owner &&
    state.ball.owner.team !== keeper.team;
  steer(keeper, tx, ty, KEEPER_SPEED);
}

// Where a home outfielder goes when a teammate has the ball: spread
// out, offer a lane, and push toward goal. When the other team has
// it, the nearest presses and the other drops goal-side.
function homeSupport(state, p) {
  const b = state.ball;
  const dir = attackDir(state, 'home');
  if (b.owner && b.owner.team === 'home') {
    const spread = p.role === 'mid' ? -150 : 150;
    const tx = clamp(b.x + dir * 190, PITCH_LEFT + 60, PITCH_RIGHT - 60);
    const ty = clamp(b.y + spread, PITCH_CY - 190, PITCH_CY + 190);
    steer(p, tx, ty, BASE_SPEED);
    return;
  }
  if (b.owner && b.owner.team === 'away') {
    const carrier = b.owner;
    const mates = state.players.filter(
      (q) => q.team === 'home' && q.role !== 'keeper',
    );
    const nearest = mates.reduce((a, q) =>
      dist(q.x, q.y, carrier.x, carrier.y) < dist(a.x, a.y, carrier.x, carrier.y) ? q : a,
    );
    if (p === nearest) {
      steer(p, carrier.x, carrier.y, BASE_SPEED, true);
    } else {
      const gx = ownGoalX(state, 'home');
      steer(p, (carrier.x + gx) / 2, (carrier.y + PITCH_CY) / 2, BASE_SPEED);
    }
    return;
  }
  // Loose ball: chase it if closest, else hold shape.
  const mates = state.players.filter(
    (q) => q.team === 'home' && q.role !== 'keeper',
  );
  const nearest = mates.reduce((a, q) =>
    dist(q.x, q.y, b.x, b.y) < dist(a.x, a.y, b.x, b.y) ? q : a,
  );
  if (p === nearest) steer(p, b.x, b.y, BASE_SPEED);
  else steer(p, PITCH_CX - dir * 120, p.y, BASE_SPEED);
}

// The away team's brain. The carrier dribbles at goal, sidesteps a
// close presser, passes when pressed, and shoots when in range; the
// other outfielder supports or presses like the home side mirrored.
function awayBrain(state, p, dt) {
  const b = state.ball;
  const dir = attackDir(state, 'away');
  const gx = goalX(state, 'away');
  if (b.owner === p) {
    // Sidestep a close presser instead of running straight into him.
    // Dribbling costs pace (0.82x): a carrier cannot outrun a
    // sprinting defender, so beating a presser takes a sidestep.
    let tx = gx;
    let ty = PITCH_CY;
    for (const f of state.players) {
      if (f.team !== 'home') continue;
      if (dist(f.x, f.y, p.x, p.y) < 70) {
        ty = p.y + (f.y > p.y ? -90 : 90);
        break;
      }
    }
    const goalDist = dist(p.x, p.y, gx, PITCH_CY);
    // Shoot when in range and the shot clock has run down.
    if (goalDist < 330 && state.aiShotT <= 0 && !state.charge) {
      const keeper = state.players.find(
        (q) => q.team === 'home' && q.role === 'keeper',
      );
      const farCorner = PITCH_CY + (keeper.y > PITCH_CY ? -1 : 1) * (GOAL_HALF - 14);
      const aimY = clamp(
        farCorner + (state.rng() * 2 - 1) * state.diff.aiShotErr,
        PITCH_CY - GOAL_HALF + 6,
        PITCH_CY + GOAL_HALF - 6,
      );
      state.charge = {
        power: 0,
        target: 0.55 + state.rng() * 0.4,
        aimX: gx,
        aimY,
        curl: (state.rng() * 2 - 1) * 0.5,
        shooter: p,
      };
      stop(p);
      return;
    }
    // Pressed very hard: pass out of trouble. The 36 px line leaves
    // a 36–52 px window where a tackle can land first.
    let nearestFoe = Infinity;
    for (const f of state.players) {
      if (f.team !== 'away') nearestFoe = Math.min(nearestFoe, dist(f.x, f.y, p.x, p.y));
    }
    if (nearestFoe < 36) {
      const target = choosePassTarget(state, p);
      if (target) {
        passBall(state, p, target);
        return;
      }
    }
    steer(p, tx, ty, BASE_SPEED * state.diff.aiSpeed * 0.82);
    return;
  }
  if (b.owner && b.owner.team === 'away') {
    const spread = p.role === 'mid' ? 150 : -150;
    const tx = clamp(b.x + dir * 190, PITCH_LEFT + 60, PITCH_RIGHT - 60);
    const ty = clamp(b.y + spread, PITCH_CY - 190, PITCH_CY + 190);
    steer(p, tx, ty, BASE_SPEED * state.diff.aiSpeed);
    return;
  }
  if (b.owner && b.owner.team === 'home') {
    const carrier = b.owner;
    const mates = state.players.filter(
      (q) => q.team === 'away' && q.role !== 'keeper',
    );
    const nearest = mates.reduce((a, q) =>
      dist(q.x, q.y, carrier.x, carrier.y) < dist(a.x, a.y, carrier.x, carrier.y) ? q : a,
    );
    if (p === nearest) {
      steer(p, carrier.x, carrier.y, BASE_SPEED * state.diff.aiSpeed, true);
    } else {
      const gxOwn = ownGoalX(state, 'away');
      steer(p, (carrier.x + gxOwn) / 2, (carrier.y + PITCH_CY) / 2, BASE_SPEED * state.diff.aiSpeed);
    }
    return;
  }
  const mates = state.players.filter(
    (q) => q.team === 'away' && q.role !== 'keeper',
  );
  const nearest = mates.reduce((a, q) =>
    dist(q.x, q.y, b.x, b.y) < dist(a.x, a.y, b.x, b.y) ? q : a,
  );
  if (p === nearest) steer(p, b.x, b.y, BASE_SPEED * state.diff.aiSpeed);
  else steer(p, PITCH_CX - dir * 120, p.y, BASE_SPEED * state.diff.aiSpeed);
}

// The human drives the home ball carrier, or the nearest home
// outfielder to the ball when defending. During a home restart the
// taker is the controlled player.
export function controlSwitch(state) {
  if (state.restart && state.restart.team === 'home' && state.restart.taker) {
    state.control = state.restart.taker;
    return;
  }
  if (state.ball.owner && state.ball.owner.team === 'home') {
    state.control = state.ball.owner;
    return;
  }
  let best = null;
  let bestD = Infinity;
  for (const p of state.players) {
    if (p.team !== 'home' || p.role === 'keeper') continue;
    const d = dist(p.x, p.y, state.ball.x, state.ball.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  state.control = best;
}

export function stepAI(state, dt) {
  for (const p of state.players) {
    if (p.role === 'keeper') {
      keeperHome(state, p, dt);
      continue;
    }
    if (p.team === 'home' && p === state.control) continue; // human drives this one
    if (p.team === 'home') homeSupport(state, p);
    else awayBrain(state, p, dt);
  }
}
