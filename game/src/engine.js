// Sunset Showdown — the match engine: one fixed step of the game.
// One job: read the human's input, move everyone, run the ball, and
// apply the match rules (goals, the clock, the whistle).
import {
  BALL,
  MATCH_SECONDS,
  PITCH,
  PITCH_CX,
  PITCH_CY,
  PLAYER,
  TEAMS,
  WIN_GOALS,
  clamp,
} from './config.js';
import {
  PHASE_FULLTIME,
  PHASE_GOAL,
  PHASE_PLAY,
  addJuice,
  ballCarrier,
  controlledPlayer,
  goalCelebrationSeconds,
  placeForKickoff,
  setPhase,
  showMessage,
} from './state.js';
import {
  integratePlayer,
  passBall,
  separatePlayers,
  shootBall,
  stepBall,
  tryCollectBall,
  tryTackle,
} from './physics.js';
import { keeperDiveForShot, updateAI } from './ai.js';
import { pushCommentary, stepCommentary } from './commentary.js';

const SHOT_CHARGE_SECONDS = 0.8; // hold Space this long for a full-power shot

/**
 * One step of the match. `input` is { mx, my, sprint, shootHeld,
 * passPressed, clickX, clickY, clickPressed, mouseX, mouseY }. `sound`
 * is the audio module (or null when silent, e.g. while staging screenshots).
 *
 * v4: tiered juice runs on the fixed step. A hit-stop freezes the world
 * for 40–150 ms (the step is consumed, nothing moves); slow-mo scales
 * the step to ~0.35x while it lasts. Both are state counters, never wall
 * clock, so a replayed match is byte-identical.
 */
export function stepMatch(state, input, dt, sound) {
  stepCommentary(state, dt); // the ticker ages in every phase
  const juice = state.juice;
  if (juice.hitStopT > 0) {
    juice.hitStopT = Math.max(0, juice.hitStopT - dt);
    return; // frozen frame — the goal/save lands before play resumes
  }
  let effDt = dt;
  if (juice.slowmoT > 0) {
    juice.slowmoT = Math.max(0, juice.slowmoT - dt);
    effDt = dt * 0.35;
  }
  if (juice.shakeT > 0) juice.shakeT = Math.max(0, juice.shakeT - dt);
  if (juice.flashT > 0) juice.flashT = Math.max(0, juice.flashT - dt);
  // v4: generic particles drift and fade in every phase.
  for (const f of state.fx) {
    f.x += f.vx * effDt;
    f.y += f.vy * effDt;
    f.vy += 260 * effDt; // dust and sparks settle
    f.t -= effDt;
  }
  state.fx = state.fx.filter((f) => f.t > 0);
  if (state.phase === PHASE_PLAY) {
    stepPlay(state, input, effDt, sound);
  } else if (state.phase === PHASE_GOAL) {
    state.phaseT += effDt;
    state.crowd = Math.max(state.crowd - effDt * 0.25, 0.6);
    // v3: confetti falls and fades through the celebration.
    for (const c of state.confetti) {
      c.x += c.vx * effDt;
      c.y += c.vy * effDt;
      c.t -= effDt;
    }
    state.confetti = state.confetti.filter((c) => c.t > 0);
    // The ball rests in the net while the crowd celebrates: stepping it
    // on would roll it out the back of the goal and raise a goal kick.
    // v4: damp everyone's velocity through the celebration, or a keeper
    // still mid-dive at full speed slides clean across the pitch (his
    // steering only runs in open play, so nothing would slow him down).
    for (const p of state.players) {
      integratePlayer(p, effDt);
      p.vx *= Math.max(0, 1 - 6 * effDt);
      p.vy *= Math.max(0, 1 - 6 * effDt);
    }
    if (state.phaseT >= goalCelebrationSeconds()) {
      resumeAfterGoal(state);
    }
  }
  // The clock and the crowd drift in every phase.
  if (state.message.t > 0) state.message.t -= dt;
  state.crowd = Math.max(0.2, state.crowd - dt * 0.05);
}

function stepPlay(state, input, dt, sound) {
  // v4: in golden goal there is no clock — the match ends on a goal, so
  // timeLeft stays at zero instead of running negative.
  if (!state.goldenGoal) state.timeLeft -= dt;
  state.matchTime += dt;
  // v4: mouse aim — the reticle follows the cursor; the engine only
  // trusts it when it points at the goal being attacked.
  if (input.mouseX !== undefined && input.mouseX !== null) {
    state.aimX = input.mouseX;
    state.aimY = input.mouseY;
  }
  // v4: final-30s tension (Vecer et al. 2007 — excitement is the
  // variability of win expectancy, and nothing varies it like a tied
  // game with 30 seconds left). Once, at the 30-second mark: the clock
  // turns red, the crowd rises, the ticker escalates.
  if (!state.goldenGoal && !state.final30 && state.timeLeft <= 30 && state.timeLeft > 0) {
    state.final30 = true;
    state.crowd = Math.max(state.crowd, 0.85);
    showMessage(state, 'FINAL 30!', 1.6, 'info');
    pushCommentary(state, 'FINAL 30 SECONDS — someone has to win it now!');
  }
  // v4: momentum bar — win expectancy from the score, possession share
  // and shot difference. Display only; it never touches ball speed or
  // player positions (no hidden rubber-banding).
  const possTotal = state.stats.homePossession + state.stats.awayPossession;
  const possShare = possTotal > 0 ? state.stats.homePossession / possTotal : 0.5;
  state.momentum = clamp(
    0.5
      + 0.14 * (state.score.home - state.score.away)
      + 0.1 * (possShare - 0.5) * 2
      + 0.02 * (state.stats.homeShots - state.stats.awayShots),
    0.05,
    0.95,
  );
  // Cooldowns tick for every player, the controlled one included: the
  // AI loop skips the human, so this is the one place they all decay.
  for (const p of state.players) {
    p.tackleCd = Math.max(0, p.tackleCd - dt);
    p.shieldT = Math.max(0, p.shieldT - dt);
  }
  const human = controlledPlayer(state);
  const carrier = ballCarrier(state);
  // v3: possession clock — only while a team actually holds the ball.
  if (carrier) {
    if (carrier.team === 'home') state.stats.homePossession += dt;
    else state.stats.awayPossession += dt;
  }

  // --- human movement: WASD / arrows, Shift to sprint on stamina ---
  let mx = input.mx || 0;
  let my = input.my || 0;
  const mLen = Math.hypot(mx, my);
  if (mLen > 1) {
    mx /= mLen;
    my /= mLen;
  }
  const wantSprint = input.sprint && human.stamina > 1 && mLen > 0.1;
  if (wantSprint) human.stamina = Math.max(0, human.stamina - PLAYER.staminaDrain * dt);
  else human.stamina = Math.min(PLAYER.staminaMax, human.stamina + PLAYER.staminaRecover * dt);
  const speed = wantSprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
  human.vx += clamp(mx * speed - human.vx, -PLAYER.accel * dt, PLAYER.accel * dt);
  human.vy += clamp(my * speed - human.vy, -PLAYER.accel * dt, PLAYER.accel * dt);

  // --- shooting: hold Space to charge, release to strike ---
  const charge = state.shotCharge;
  if (input.shootHeld && carrier === human) {
    if (!charge.active) {
      charge.active = true;
      charge.power = 0;
      // v4: first-time intent is judged when the wind-up starts — the
      // charge itself is part of the shot, not a delay after receiving.
      charge.firstTime = state.lastReceiver === human && state.matchTime - state.lastReceiveT <= 0.2;
    }
    charge.power = Math.min(1, charge.power + dt / SHOT_CHARGE_SECONDS);
  } else if (charge.active) {
    // Released — but only a shot if the human still has the ball; if a
    // tackle took it mid-charge, the charge just fizzles out.
    charge.active = false;
    const wasFirstTime = charge.firstTime;
    charge.firstTime = false;
    if (carrier === human) {
      // v4: mouse aim — when the cursor points at the goal being
      // attacked, the shot goes where it points (clamped to the mouth
      // in shootBall); otherwise the far-corner finish, as before.
      const aimAtGoal = state.aimX !== null && state.aimX > PITCH.x + PITCH.w * 0.66;
      const shot = shootBall(
        state,
        human,
        Math.max(0.25, charge.power),
        aimAtGoal ? state.aimY : null,
        wasFirstTime,
      );
      const keeper = state.players.find((k) => k.team === 'away' && k.role === 'keeper');
      keeperDiveForShot(state, keeper, shot);
      if (sound) sound.kick();
      state.crowd = Math.max(state.crowd, 0.6);
    }
  }

  // --- passing: X, or a mouse click toward a teammate ---
  if (input.passPressed && carrier === human) {
    let dx = 1;
    let dy = 0;
    if (input.clickPressed) {
      dx = (input.clickX ?? human.x + 100) - human.x;
      dy = (input.clickY ?? human.y) - human.y;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
    } else {
      // Keyboard pass: toward the most advanced teammate.
      dx = 1;
      dy = human.y > PITCH_CY ? -0.35 : 0.35;
    }
    const target = passBall(state, human, dx, dy);
    if (target && sound) sound.pass();
  }

  // --- the other five players ---
  updateAI(state, dt);

  // --- integrate, separate, and let the ball meet players ---
  for (const p of state.players) integratePlayer(p, dt);
  separatePlayers(state.players);
  for (const p of state.players) {
    const holder = ballCarrier(state);
    if (holder && holder.team !== p.team) tryTackle(state, p);
    tryCollectBall(state, p);
  }

  // --- the ball itself ---
  const result = stepBall(state, dt);
  if (result === 'goal-home' || result === 'goal-away') {
    onGoal(state, result === 'goal-home' ? 'home' : 'away', sound);
  } else if (result === 'saved') {
    if (sound) sound.save();
  }
  // 'throw-in' / 'corner' / 'goal-kick' need no engine work: stepBall
  // already placed the ball with its taker and raised the banner.

  // --- the whistle ---
  // v4: in golden goal the clock is already at zero — the whistle only
  // blows on a goal, never on time.
  if (state.timeLeft <= 0 && !state.goldenGoal) {
    state.timeLeft = 0;
    endMatch(state, sound);
  }
}

/** A goal: update the score, celebrate, and check the first-to-three. */
function onGoal(state, team, sound) {
  state.score[team] += 1;
  state.goalScorer = team;
  // v3: name the scorer on the banner and in the commentary.
  const scorer = state.lastShooter && state.lastShooter.team === team ? state.lastShooter : null;
  state.goalScorerPlayer = scorer;
  if (scorer) scorer.goals += 1;
  // v4: assist credit — the passer whose ball the scorer finished
  // within 8 seconds is named; a first-time finish gets its own tag.
  state.goalAssist = null;
  const lp = state.lastPass;
  if (scorer && lp && lp.receiver === scorer && lp.passer !== scorer && state.matchTime - lp.t < 8) {
    state.goalAssist = lp.passer;
  }
  const firstTime = state.lastShotFirstTime && scorer === state.lastShooter;
  state.crowd = 1;
  // v4: the goal is the maximal juice tier — 100–150 ms hit-stop, a
  // brief slow-mo through the celebration, a gold flash, confetti.
  addJuice(state, {
    hitStop: 0.12,
    slowmo: 0.5,
    shake: { mag: 5, dur: 0.3 },
    flash: { color: '#ffd23f', dur: 0.25 },
  });
  spawnConfetti(state, team);
  setPhase(state, PHASE_GOAL);
  const name = TEAMS[team].name;
  showMessage(
    state,
    state.goldenGoal ? 'GOLDEN GOAL!' : state.final30 ? 'LATE DRAMA — GOAL!' : `GOAL!  ${name}`,
    goalCelebrationSeconds(),
    'goal',
  );
  const tags = [
    firstTime ? 'FIRST-TIME FINISH' : null,
    state.goalAssist ? `ASSIST ${state.goalAssist.name}` : null,
  ].filter(Boolean).join(' — ');
  pushCommentary(
    state,
    scorer
      ? `GOAL! ${scorer.name} scores for the ${name} — ${state.score.home}–${state.score.away}!${tags ? ` ${tags}` : ''}`
      : `GOAL for the ${name} — ${state.score.home}–${state.score.away}!`,
  );
  if (sound) {
    sound.cheer();
    sound.goalJingle();
  }
}

/** v3: a burst of confetti over the pitch for the celebration. */
function spawnConfetti(state, team) {
  const colors = ['#ffd23f', '#ffffff', TEAMS[team].shirt, '#ff9d76', '#9fd8ff'];
  for (let i = 0; i < 90; i += 1) {
    state.confetti.push({
      x: PITCH_CX + (state.rng() - 0.5) * 700,
      y: 150 + state.rng() * 120,
      vx: (state.rng() - 0.5) * 60,
      vy: 40 + state.rng() * 90,
      color: colors[Math.floor(state.rng() * colors.length)],
      t: goalCelebrationSeconds(),
      r: 2 + state.rng() * 3,
    });
  }
}

/** After the celebration: kick off again, or blow the whistle. */
function resumeAfterGoal(state) {
  state.confetti = [];
  const scored = state.goalScorer;
  // v4: a golden goal ends the match at once — there is no kickoff.
  if (state.goldenGoal) {
    endMatch(state, null);
    return;
  }
  if (state.score[scored] >= WIN_GOALS) {
    endMatch(state, null);
    return;
  }
  if (state.timeLeft <= 0) {
    endMatch(state, null);
    return;
  }
  // The team that conceded kicks off.
  placeForKickoff(state, scored === 'home' ? 'away' : 'home');
  setPhase(state, PHASE_PLAY);
  showMessage(state, 'KICK OFF!', 1.2, 'info');
}

/** Blow the whistle: decide the winner and stop the clock. */
function endMatch(state, sound) {
  // v4: a tie at the whistle is not a result — it is golden goal.
  // Sudden death, next goal wins, no clock. The conceding team kicks
  // off into it; the winner is decided by the next goal, not the whistle.
  if (state.score.home === state.score.away && !state.goldenGoal) {
    state.goldenGoal = true;
    state.timeLeft = 0;
    state.final30 = false;
    state.crowd = 1;
    const conceded = state.goalScorer === 'home' ? 'away' : 'home';
    placeForKickoff(state, conceded);
    setPhase(state, PHASE_PLAY);
    showMessage(state, 'GOLDEN GOAL — NEXT GOAL WINS!', 2.5, 'goal');
    pushCommentary(state, 'GOLDEN GOAL! Dead level at full time — next goal wins it!');
    if (sound) sound.whistle(true);
    return;
  }
  state.timeLeft = Math.max(0, state.timeLeft);
  state.message.t = 0; // a leftover SAVED! / GOAL KICK banner must not sit over the result
  state.message.text = '';
  if (state.score.home > state.score.away) state.winner = 'home';
  else if (state.score.away > state.score.home) state.winner = 'away';
  else state.winner = 'draw';
  pushCommentary(
    state,
    state.winner === 'draw'
      ? `FULL TIME — a ${state.score.home}–${state.score.away} draw.`
      : state.goldenGoal
        ? `GOLDEN GOAL! The ${TEAMS[state.winner].name} win ${state.score.home}–${state.score.away}!`
        : `FULL TIME — the ${TEAMS[state.winner].name} win ${state.score.home}–${state.score.away}!`,
  );
  setPhase(state, PHASE_FULLTIME);
  if (sound) sound.whistle(true);
}

/** Seconds left in the match (never negative). */
export function secondsLeft(state) {
  return Math.max(0, state.timeLeft);
}

/** True while the human is winding up a shot. */
export function shotPower(state) {
  return state.shotCharge.active ? state.shotCharge.power : 0;
}

export { MATCH_SECONDS };
