// Sunset Showdown — ball and body physics plus the direct ball actions
// (shoot, pass, tackle, save). One job: move things and decide what the
// ball does when it meets a player, a post, a line or a keeper's gloves.
import {
  BALL,
  GOAL,
  GOAL_BOTTOM,
  GOAL_TOP,
  PITCH,
  PITCH_CX,
  PITCH_CY,
  PLAYER,
  TEAMS,
  clamp,
} from './config.js';
import { ballInMouth, clampToPitch, showMessage, addJuice, spawnFx } from './state.js';
import { pushCommentary } from './commentary.js';

/** Move a player by its velocity and keep it on the pitch. */
export function integratePlayer(player, dt) {
  player.x += player.vx * dt;
  player.y += player.vy * dt;
  const pos = clampToPitch(player.x, player.y);
  player.x = pos.x;
  player.y = pos.y;
  if (Math.hypot(player.vx, player.vy) > 20) {
    const len = Math.hypot(player.vx, player.vy);
    player.faceX = player.vx / len;
    player.faceY = player.vy / len;
  }
}

/** Push two overlapping players apart so they cannot stand inside each other. */
export function separatePlayers(players) {
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) {
      const a = players[i];
      const b = players[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = PLAYER.radius * 2 + 2; // bodies may touch, never overlap
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
  }
}

/**
 * Advance the ball one step. Returns 'goal-home' | 'goal-away' |
 * 'goal-kick' | 'throw-in' | 'corner' | 'saved' | null. The ball rides
 * with its carrier; once loose it flies, bounces, and can cross a line.
 */
export function stepBall(state, dt) {
  const b = state.ball;
  if (b.noCollectT > 0) b.noCollectT -= dt;
  if (b.owner) {
    // Dribbling: the ball stays a stride ahead of its carrier.
    const o = b.owner;
    const stride = PLAYER.radius + BALL.radius + 2;
    b.x = o.x + o.faceX * stride;
    b.y = o.y + o.faceY * stride;
    b.z = 0;
    b.vx = o.vx;
    b.vy = o.vy;
    b.vz = 0;
    state.ballTrail.length = 0; // no trail while carried
    return null;
  }

  b.vx *= Math.max(0, 1 - BALL.groundFriction * dt);
  b.vy *= Math.max(0, 1 - BALL.groundFriction * dt);
  if (b.z > 0 || b.vz > 0) {
    b.vz -= BALL.gravity * dt;
    b.vx *= Math.max(0, 1 - BALL.airDrag * dt);
    b.vy *= Math.max(0, 1 - BALL.airDrag * dt);
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  // v4: ball trail — only while it flies fast, so ordinary play stays
  // clean and hard shots leave a visible streak (tiered juice).
  if (Math.hypot(b.vx, b.vy) > 320) {
    state.ballTrail.unshift({ x: b.x, y: b.y - b.z });
    if (state.ballTrail.length > 8) state.ballTrail.length = 8;
  } else if (state.ballTrail.length) {
    state.ballTrail.pop();
  }
  if (b.z < 0) {
    b.z = 0;
    if (Math.abs(b.vz) > 90) b.vz = -b.vz * BALL.bounceKeep;
    else b.vz = 0;
    b.vx *= 0.72;
    b.vy *= 0.72;
  }

  // v3: touchlines are real — out of play is a throw-in for the team
  // that did not touch it last. (v1/v2 bounced the ball off the sides.)
  if (b.y < PITCH.y || b.y > PITCH.y + PITCH.h) {
    const throwingTeam = b.lastTouch === 'home' ? 'away' : 'home';
    return throwIn(state, throwingTeam);
  }

  // The end lines: through the mouth and under the bar is a goal.
  // Anything else over the line is out of play at once — the old code
  // waited until the ball was 6px past the net, then clamped it back,
  // so slow missed shots bounced off an invisible wall instead of
  // going out for a goal kick or a corner.
  if (b.x < PITCH.x - GOAL.depth) {
    if (ballInMouth(b) && b.z < GOAL.barZ) return 'goal-away';
    // v3: over the home line — a goal kick if the attackers (away)
    // touched it last, a corner for them if the defenders did.
    return b.lastTouch === 'away' ? goalKick(state, 'away') : cornerKick(state, 'away');
  }
  if (b.x > PITCH.x + PITCH.w + GOAL.depth) {
    if (ballInMouth(b) && b.z < GOAL.barZ) return 'goal-home';
    // v3: over the away line — goal kick if the attackers (home)
    // touched it last, a corner for them if the defenders did.
    return b.lastTouch === 'home' ? goalKick(state, 'home') : cornerKick(state, 'home');
  }
  // Posts: the ball pings off the two uprights of each goal.
  for (const postY of [GOAL_TOP, GOAL_BOTTOM]) {
    for (const postX of [PITCH.x, PITCH.x + PITCH.w]) {
      const dx = b.x - postX;
      const dy = b.y - postY;
      const d = Math.hypot(dx, dy);
      if (d < BALL.radius + GOAL.postR && d > 0.01 && b.z < GOAL.barZ) {
        const nx = dx / d;
        const ny = dy / d;
        const dot = b.vx * nx + b.vy * ny;
        if (dot < 0) {
          b.vx -= 2 * dot * nx;
          b.vy -= 2 * dot * ny;
          b.vx *= 0.8;
          b.vy *= 0.8;
        }
        b.x = postX + nx * (BALL.radius + GOAL.postR + 1);
        b.y = postY + ny * (BALL.radius + GOAL.postR + 1);
      }
    }
  }
  return null;
}

/** The nearest outfielder of a team to a point (keepers never take restarts). */
function nearestOutfielder(state, team, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const p of state.players) {
    if (p.team !== team || p.role === 'keeper') continue;
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** Put the ball at a restart spot and hand it to the taker, shielded. */
function restartWith(state, taker, x, y, team) {
  const b = state.ball;
  taker.x = x;
  taker.y = y;
  taker.vx = 0;
  taker.vy = 0;
  b.x = x;
  b.y = y;
  b.z = 0;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.owner = taker;
  b.lastTouch = team;
  b.noCollectT = 0;
  taker.shieldT = 0.55;
}

/** v3: a throw-in — the taker stands at the touchline where it went out. */
function throwIn(state, throwingTeam) {
  const b = state.ball;
  const taker = nearestOutfielder(state, throwingTeam, b.x, b.y);
  const x = clamp(b.x, PITCH.x + 70, PITCH.x + PITCH.w - 70);
  const y = b.y < PITCH_CY ? PITCH.y + 26 : PITCH.y + PITCH.h - 26;
  restartWith(state, taker, x, y, throwingTeam);
  showMessage(state, 'THROW-IN', 1.2, 'info');
  pushCommentary(state, `Throw-in for the ${TEAMS[throwingTeam].name}.`);
  return 'throw-in';
}

/** v3: a corner — taken from the near corner arc by the attacking side. */
function cornerKick(state, attackingTeam) {
  const b = state.ball;
  const taker = nearestOutfielder(state, attackingTeam, b.x, b.y);
  const endX = attackingTeam === 'home' ? PITCH.x + PITCH.w : PITCH.x;
  const inward = attackingTeam === 'home' ? -1 : 1;
  const cornerY = b.y < PITCH_CY ? PITCH.y + 18 : PITCH.y + PITCH.h - 18;
  restartWith(state, taker, endX + inward * 26, cornerY, attackingTeam);
  showMessage(state, 'CORNER!', 1.2, 'info');
  pushCommentary(state, `CORNER for the ${TEAMS[attackingTeam].name}!`);
  return 'corner';
}

/** A shot that missed everything: the defending keeper takes a goal kick. */
function goalKick(state, attackingTeam) {
  const defending = attackingTeam === 'home' ? 'away' : 'home';
  const keeper = state.players.find((p) => p.team === defending && p.role === 'keeper');
  state.ball.x = keeper.x + (defending === 'home' ? PLAYER.radius + BALL.radius + 4 : -(PLAYER.radius + BALL.radius + 4));
  state.ball.y = keeper.y;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.ball.owner = keeper;
  state.ball.lastTouch = defending;
  showMessage(state, 'GOAL KICK', 1.2, 'info');
  pushCommentary(state, `Goal kick for the ${TEAMS[defending].name}.`);
  return 'goal-kick';
}

/**
 * Launch the ball toward the goal the shooter's team attacks.
 * `aimYOverride` is the mouse-aimed height in the mouth (v4); without it
 * the shot finishes at the far corner, as before. `firstTimeOverride`
 * carries the human charge's intent (v4). Returns speed, aim and whether
 * it was a first-time strike (González-Jarrín et al. 2025: 72.7% of goals
 * are first-touch — reward the quick finish, don't just reward power).
 */
export function shootBall(state, shooter, power, aimYOverride = null, firstTimeOverride = false) {
  const b = state.ball;
  const goalX = TEAMS[shooter.team].attackX;
  // Finish across the goal: a striker high up the pitch picks the low
  // far corner, and one low down picks the high far corner, so the
  // keeper has to dive across his line to reach it.
  const aimY = aimYOverride !== null
    ? clamp(aimYOverride, GOAL_TOP + 12, GOAL_BOTTOM - 12)
    : shooter.y < PITCH_CY ? GOAL_BOTTOM - 20 : GOAL_TOP + 20;
  const dx = goalX - shooter.x;
  const dy = aimY - shooter.y;
  const len = Math.hypot(dx, dy) || 1;
  const speed = BALL.shotMinSpeed + power * (BALL.shotMaxSpeed - BALL.shotMinSpeed);
  // v4: first-time finish — struck within ~200 ms of receiving the ball,
  // or wound up within ~200 ms of receiving (the wind-up is part of the
  // shot; a charge that starts late is a settled shot, not a first-timer).
  const firstTime = firstTimeOverride === true
    || (state.lastReceiver === shooter && state.matchTime - state.lastReceiveT <= 0.2);
  state.lastShotFirstTime = firstTime;
  b.owner = null;
  b.noCollectT = 0.3; // the shot must leave the shooter's feet, not bounce back
  b.vx = (dx / len) * speed;
  b.vy = (dy / len) * speed;
  b.vz = BALL.shotMinRise + power * (BALL.shotMaxRise - BALL.shotMinRise);
  b.lastTouch = shooter.team;
  state.lastShooter = shooter; // v3: the GOAL! banner names the scorer
  state.passTarget = null;
  state.stats[shooter.team === 'home' ? 'homeShots' : 'awayShots'] += 1;
  // v4: tiered juice — a hard shot gets a short hit-stop, a small shake
  // and a kick flash; an ordinary shot gets a dust puff and the trail.
  state.lastKickT = state.matchTime; // squash & stretch on the strike
  if (power >= 0.7) {
    addJuice(state, {
      hitStop: 0.04 + power * 0.04, // 40–80 ms
      shake: { mag: 3, dur: 0.15 },
      flash: { color: '#ffffff', dur: 0.12 },
    });
    spawnFx(state, shooter.x, shooter.y + 10, 6, ['#ffffff', '#ffe9a8'], 120, 0.3, 2, 3);
  } else {
    spawnFx(state, shooter.x, shooter.y + 10, 3, ['#d8e8c8', '#ffffff'], 60, 0.25, 2, 3);
  }
  return { speed, aimY, firstTime };
}

/** Pass to a teammate: pick the best one in the given direction, if any. */
export function passBall(state, passer, dirX, dirY) {
  const b = state.ball;
  let best = null;
  let bestScore = -Infinity;
  for (const mate of state.players) {
    if (mate.team !== passer.team || mate === passer) continue;
    const dx = mate.x - passer.x;
    const dy = mate.y - passer.y;
    const d = Math.hypot(dx, dy) || 1;
    const along = (dx * dirX + dy * dirY) / d; // 1 = straight at the click
    const forward = passer.team === 'home' ? dx / d : -dx / d;
    const score = along * 2 + forward * 0.6 - d / 900;
    if (score > bestScore) {
      bestScore = score;
      best = mate;
    }
  }
  if (!best) return null;
  // Lead the receiver: aim where they will be, not where they stand.
  const lead = 0.25;
  const tx = best.x + best.vx * lead;
  const ty = best.y + best.vy * lead;
  const dx = tx - b.x;
  const dy = ty - b.y;
  const len = Math.hypot(dx, dy) || 1;
  b.owner = null;
  b.noCollectT = 0.3; // the pass must travel, not bounce straight back
  b.vx = (dx / len) * BALL.passSpeed;
  b.vy = (dy / len) * BALL.passSpeed;
  b.vz = 0;
  b.lastTouch = passer.team;
  state.passTarget = best;
  state.stats[passer.team === 'home' ? 'homePasses' : 'awayPasses'] += 1;
  // v4: assist credit — if this receiver scores soon after, the passer
  // is named in the ticker. And the through-ball reward: a forward pass
  // into space for a team-mate already running gets its own tag.
  state.lastPass = { passer, receiver: best, t: state.matchTime };
  const forward = passer.team === 'home' ? best.x - passer.x : passer.x - best.x;
  const runForward = best.vx * (passer.team === 'home' ? 1 : -1);
  if (forward > 120 && runForward > 60 && len > 140) {
    pushCommentary(state, `THROUGH BALL — ${best.name} is in behind!`);
  }
  spawnFx(state, passer.x, passer.y + 10, 4, ['#d8e8c8', '#ffffff'], 50, 0.25, 2, 3);
  return best;
}

/**
 * A defender close to the carrier with a live tackle challenges for the
 * ball. The challenge is a coin flip: a clean win takes the ball, a
 * mistimed one knocks it loose and lets the carrier escape. Returns the
 * new carrier, or null when no tackle lands.
 */
export function tryTackle(state, defender) {
  const b = state.ball;
  const carrier = b.owner;
  if (!carrier || carrier.team === defender.team) return null;
  if (defender.tackleCd > 0 || carrier.shieldT > 0) return null;
  const d = Math.hypot(defender.x - carrier.x, defender.y - carrier.y);
  if (d > BALL.tackleRadius + 8) return null;
  defender.tackleCd = 0.6;
  if (state.rng() < 0.5) {
    // Mistimed: the ball squirts loose and the carrier gets away.
    const dx = carrier.x - defender.x;
    const dy = carrier.y - defender.y;
    const len = Math.hypot(dx, dy) || 1;
    b.owner = null;
    b.vx = (dx / len) * 280;
    b.vy = (dy / len) * 280;
    b.vz = 0;
    b.noCollectT = 0.22;
    carrier.shieldT = 0.4;
    state.passTarget = null;
    return null;
  }
  b.owner = defender;
  b.lastTouch = defender.team;
  defender.shieldT = 0.55;
  state.passTarget = null;
  pushCommentary(state, `${defender.name} wins it back for the ${TEAMS[defender.team].name}!`);
  return defender;
}

/**
 * The keeper's gloves: a ball flying at the goal within reach is stopped.
 * v4: ~40% of hard saves parry to a rebound instead of catching (Sestini
 * et al. 2025 — a parried ball stays live, so a save can become a second
 * chance). A save is a maximal-tier event: hit-stop, shake, parry burst.
 * Returns 'parry' | 'catch' | false.
 */
export function tryKeeperSave(state, keeper) {
  const b = state.ball;
  if (b.owner) return false;
  if (b.z > 48) return false; // over the keeper's reach
  const speed = Math.hypot(b.vx, b.vy);
  if (speed < 180) return false;
  const d = Math.hypot(keeper.x - b.x, keeper.y - b.y);
  if (d > PLAYER.radius + BALL.radius + 12) return false; // gloves reach a body's width
  state.passTarget = null;
  state.crowd = Math.max(state.crowd, 0.55);
  addJuice(state, {
    hitStop: 0.08 + state.rng() * 0.02, // 80–100 ms
    shake: { mag: 4, dur: 0.2 },
    flash: { color: '#ffffff', dur: 0.1 },
  });
  if (state.rng() < 0.4) {
    // Parry it wide, away from the goal mouth — the rebound stays live.
    const awayX = keeper.team === 'home' ? 1 : -1;
    const side = b.y < PITCH_CY ? -1 : 1;
    b.vx = awayX * (320 + state.rng() * 160);
    b.vy = side * (260 + state.rng() * 140);
    b.vz = 90 + state.rng() * 80;
    b.lastTouch = keeper.team;
    b.noCollectT = 0.15;
    spawnFx(state, keeper.x, keeper.y, 10, ['#ffffff', '#ffd23f'], 200, 0.35, 2, 4);
    showMessage(state, 'SAVED!', 1.1, 'info');
    pushCommentary(state, `SAVED! ${keeper.name} parries it away!`);
    return 'parry';
  }
  // Caught clean: the keeper gathers it and play restarts from his hands.
  b.owner = keeper;
  b.lastTouch = keeper.team;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.noCollectT = 0;
  keeper.shieldT = 0.55;
  keeper.keeperHoldT = 0.45; // gathers himself, then distributes upfield
  spawnFx(state, keeper.x, keeper.y, 6, ['#ffffff', '#ffd23f'], 120, 0.3, 2, 3);
  showMessage(state, 'SAVED!', 1.1, 'info');
  pushCommentary(state, `SAVED! ${keeper.name} keeps it out!`);
  return 'catch';
}

/** A loose ball near a player is trapped and carried. */
export function tryCollectBall(state, player) {
  const b = state.ball;
  if (b.owner) return false;
  if (b.noCollectT > 0) return false; // a fresh shot or pass is still travelling
  const speed = Math.hypot(b.vx, b.vy);
  const d = Math.hypot(player.x - b.x, player.y - b.y);
  const catchR = state.passTarget === player ? BALL.controlRadius + 10 : BALL.controlRadius;
  if (d < catchR && (speed < 700 || state.passTarget === player)) {
    b.owner = player;
    b.lastTouch = player.team;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    player.shieldT = Math.max(player.shieldT, 0.4);
    state.passTarget = null;
    // v4: receiving starts the first-time finish window (~200 ms).
    state.lastReceiveT = state.matchTime;
    state.lastReceiver = player;
    return true;
  }
  return false;
}
