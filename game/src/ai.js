// Sunset Showdown — the brains of the other five players and of the
// home team's off-ball runners. One job: decide where each AI player
// wants to go and how fast, so pressing, runs and keeper dives happen.
import { BALL, GOAL_BOTTOM, GOAL_TOP, PITCH, PITCH_CX, PITCH_CY, PLAYER, TEAMS, clamp, difficultyOf } from './config.js';
import { ballCarrier, controlledPlayer } from './state.js';
import { shootBall, tryKeeperSave, tryTackle, passBall } from './physics.js';

/** Steer a player toward a point at up to `speed`, with smooth accel. */
function steer(player, tx, ty, speed, dt) {
  const dx = tx - player.x;
  const dy = ty - player.y;
  const d = Math.hypot(dx, dy);
  if (d < 4) {
    player.vx *= Math.max(0, 1 - 8 * dt);
    player.vy *= Math.max(0, 1 - 8 * dt);
    return;
  }
  const wantX = (dx / d) * speed;
  const wantY = (dy / d) * speed;
  player.vx += clamp(wantX - player.vx, -PLAYER.accel * dt, PLAYER.accel * dt);
  player.vy += clamp(wantY - player.vy, -PLAYER.accel * dt, PLAYER.accel * dt);
}

/**
 * Where a keeper stands: on the bisector between the ball and the centre
 * of his own goal (González-Jarrín et al. 2025 — keeper effectiveness is
 * positioning on the shot bisector), shadowing the ball's height. v4: as
 * the striker enters the box the keeper "steals ground", stepping off his
 * line toward the ball (Sestini et al. 2025, heuristic transfer).
 */
function keeperHome(player, state) {
  const team = TEAMS[player.team];
  const lineX = player.team === 'home' ? PITCH.x : PITCH.x + PITCH.w;
  const out = player.team === 'home' ? 1 : -1; // off the line, toward play
  const distToBall = Math.abs(state.ball.x - lineX);
  const steal = clamp((420 - distToBall) / 420, 0, 1); // 0 far away, 1 in the box
  const guardX = team.keeperX + out * steal * 46;
  const y = clamp(state.ball.y, GOAL_TOP - 10, GOAL_BOTTOM + 10);
  // The closer the ball, the tighter the keeper tracks its height.
  const track = 0.55 + steal * 0.2;
  return { x: guardX, y: PITCH_CY + (y - PITCH_CY) * track };
}

/**
 * A shot is flying at this keeper's goal: dive at where it will cross
 * the line. Called from the engine when a shot is released. v4: the
 * keeper first REACTS (crouch, delay scaled by difficulty), then dives
 * stretched at the intercept point. His error grows with shot power,
 * with how far the finish is from where he stands on the bisector, and
 * with a first-time strike — placement beats power, so a far-corner
 * first-timer is the highest-percentage finish in the game.
 */
export function keeperDiveForShot(state, keeper, shot) {
  const b = state.ball;
  // The keeper's own line: home guards the left line, away the right.
  const lineX = keeper.team === 'home' ? PITCH.x : PITCH.x + PITCH.w;
  if (Math.abs(b.vx) < 50) return;
  const t = (lineX - b.x) / b.vx;
  if (t < 0 || t > 1.2) return;
  const crossY = b.y + b.vy * t;
  // A harder shot is harder to read: the dive lands further off. The
  // error is wide on purpose — a keeper who guessed every corner would
  // never concede, and a 3v3 arcade match needs goals.
  // v3: difficulty scales the error — easy keepers guess worse, hard
  // keepers read the shot better.
  const diff = difficultyOf(state);
  let error = (shot.speed - 430) / 560 * 95 * diff.keeperError;
  // v4: placement beats power — a finish far from the keeper's bisector
  // spot is harder to reach; a first-time strike is harder to read.
  error *= 1 + (Math.abs(shot.aimY - keeper.y) / 300) * 0.5;
  if (shot.firstTime) error *= 1.3;
  error *= state.rng() < 0.5 ? -1 : 1;
  keeper.reactT = diff.keeperReact; // crouch first, dive second
  keeper.diveT = 0.55;
  keeper.diveX = lineX + (keeper.team === 'home' ? 6 : -6);
  keeper.diveY = clamp(crossY + error, GOAL_TOP - 24, GOAL_BOTTOM + 24);
}

/** Update every AI player for one step. `human` is the controlled player. */
export function updateAI(state, dt) {
  const human = controlledPlayer(state);
  const carrier = ballCarrier(state);
  const ball = state.ball;
  const diff = difficultyOf(state); // v3: AI pace, keeper reads and shot rate

  for (const p of state.players) {
    if (p === human) continue;

    if (p.role === 'keeper') {
      // A caught ball is distributed upfield after a short gather.
      if (ball.owner === p) {
        if (p.keeperHoldT > 0) {
          p.keeperHoldT -= dt;
          const home = keeperHome(p, state);
          steer(p, home.x, home.y, PLAYER.walkSpeed * 0.5 * diff.aiSpeed, dt);
        } else {
          const dirX = p.team === 'home' ? 1 : -1;
          passBall(state, p, dirX, 0.25);
        }
        continue;
      }
      // Diving: react first (crouch), then fly at the intercept point.
      // The keeper cannot save while he is still reading the shot —
      // that reaction window is exactly what a well-placed finish beats.
      if (p.diveT > 0) {
        p.diveT -= dt;
        if (p.reactT > 0) {
          p.reactT -= dt;
          // Crouch: hold the line, braced, while the read lands.
          p.vx *= Math.max(0, 1 - 8 * dt);
          p.vy *= Math.max(0, 1 - 8 * dt);
        } else {
          steer(p, p.diveX, p.diveY, PLAYER.walkSpeed * 2.3 * diff.aiSpeed, dt);
          tryKeeperSave(state, p);
        }
        continue;
      }
      const home = keeperHome(p, state);
      steer(p, home.x, home.y, PLAYER.walkSpeed * 0.85 * diff.aiSpeed, dt);
      tryKeeperSave(state, p);
      continue;
    }

    const myBall = carrier && carrier.team === p.team;
    const loose = !carrier;

    if (myBall && carrier === p) {
      // Away carrier: drive at goal and shoot when in range.
      if (p.team === 'away') {
        const goalX = TEAMS.away.attackX;
        const dGoal = Math.hypot(goalX - p.x, PITCH_CY - p.y);
        if (dGoal < 300 && state.rng() < dt * diff.aiShotRate) {
          const shot = shootBall(state, p, 0.55 + state.rng() * 0.35);
          const keeper = state.players.find((k) => k.team === 'home' && k.role === 'keeper');
          keeperDiveForShot(state, keeper, shot);
        } else {
          // Drive at goal — but sidestep a presser closing in, so the
          // carrier cannot be shoved into a corner and pinned there.
          let tx = goalX + 40;
          let ty = PITCH_CY + (p.y > PITCH_CY ? -30 : 30);
          let nearest = null;
          let nearestD = Infinity;
          for (const opp of state.players) {
            if (opp.team === p.team) continue;
            const d = Math.hypot(opp.x - p.x, opp.y - p.y);
            if (d < nearestD) {
              nearestD = d;
              nearest = opp;
            }
          }
          if (nearest && nearestD < 55) {
            const dx = p.x - nearest.x;
            const dy = p.y - nearest.y;
            const len = Math.hypot(dx, dy) || 1;
            tx = p.x + (dx / len) * 140;
            ty = p.y + (dy / len) * 140;
          }
          steer(p, tx, ty, PLAYER.walkSpeed * 0.92 * diff.aiSpeed, dt);
        }
      } else {
        // Home teammate with the ball (rare: control switches to them fast).
        steer(p, TEAMS.home.attackX - 120, PITCH_CY, PLAYER.walkSpeed * 0.8 * diff.aiSpeed, dt);
      }
      continue;
    }

    if (myBall) {
      // Support run: push up the far side so a pass has somewhere to go.
      const ahead = carrier.x + (p.team === 'home' ? 190 : -190);
      const laneY = p.y < PITCH_CY ? PITCH_CY - 130 : PITCH_CY + 130;
      steer(p, clamp(ahead, PITCH.x + 80, PITCH.x + PITCH.w - 80), laneY, PLAYER.walkSpeed * 0.95 * diff.aiSpeed, dt);
      continue;
    }

    if (loose) {
      // Chase the loose ball — nearest of the two outfielders goes.
      const mate = state.players.find(
        (q) => q.team === p.team && q.role !== 'keeper' && q !== p,
      );
      const myD = Math.hypot(p.x - ball.x, p.y - ball.y);
      const mateD = mate ? Math.hypot(mate.x - ball.x, mate.y - ball.y) : Infinity;
      if (myD <= mateD) steer(p, ball.x, ball.y, PLAYER.walkSpeed * 1.05 * diff.aiSpeed, dt);
      else steer(p, p.homeX, p.homeY, PLAYER.walkSpeed * 0.8 * diff.aiSpeed, dt);
      continue;
    }

    // Opponent has the ball: nearest presses the carrier, the other drops.
    const mate = state.players.find(
      (q) => q.team === p.team && q.role !== 'keeper' && q !== p,
    );
    const myD = Math.hypot(p.x - carrier.x, p.y - carrier.y);
    const mateD = mate ? Math.hypot(mate.x - carrier.x, mate.y - carrier.y) : Infinity;
    if (myD <= mateD) {
      steer(p, carrier.x, carrier.y, PLAYER.walkSpeed * 1.08 * diff.aiSpeed, dt);
      tryTackle(state, p);
    } else {
      // Drop between the ball and our own goal.
      const gx = TEAMS[p.team].attackX === PITCH.x ? PITCH.x + PITCH.w : PITCH.x;
      const midX = (carrier.x + gx) / 2;
      steer(p, midX, carrier.y > PITCH_CY ? PITCH_CY + 110 : PITCH_CY - 110, PLAYER.walkSpeed * 0.9 * diff.aiSpeed, dt);
    }
  }
}
