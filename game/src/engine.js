// Sunset Showdown — engine.
//
// One fixed step (1/60 s) drives the whole match: phases, clock,
// human input, AI, physics, goals, half-time, golden goal, juice and
// effects. Nothing here draws; render reads the state after the step.
import {
  BASE_SPEED,
  DIFFICULTIES,
  DIFFICULTY_KEYS,
  FINAL_30,
  GOAL_HALF,
  HALF_SECONDS,
  MATCH_SECONDS,
  PITCH_CX,
  PITCH_CY,
  PITCH_LEFT,
  PITCH_RIGHT,
  SPRINT_SPEED,
  STAMINA_DRAIN,
  STAMINA_MAX,
  STAMINA_REGEN,
  clamp,
  dist,
} from './config.js';
import {
  PHASE_CELEBRATE,
  PHASE_FULLTIME,
  PHASE_HALFTIME,
  PHASE_PLAY,
  PHASE_TITLE,
  attackDir,
  createMatch,
  goalX,
  setupKickoff,
} from './state.js';
import {
  checkGoal,
  integratePlayers,
  keeperSave,
  passBall,
  resolveBounds,
  separatePlayers,
  shootBall,
  stepBall,
  tackleCheck,
  tryCollect,
} from './physics.js';
import { choosePassTarget, controlSwitch, stepAI } from './ai.js';
import { ageTicker, finalLine, goalLine, halftimeLine, kickoffLine, say, subLine } from './commentary.js';
import { cheerSound, goalSound, whistleSound } from './audio.js';

// Title-screen difficulty pills (shared with render for hit tests).
export const TITLE_PILLS = [
  { key: 'easy', x: 361, y: 415, w: 170, h: 54 },
  { key: 'normal', x: 555, y: 415, w: 170, h: 54 },
  { key: 'hard', x: 749, y: 415, w: 170, h: 54 },
];
export const SUB_PILL = { x: 510, y: 430, w: 260, h: 60 };

function inRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function spawnConfetti(state) {
  const colors = ['#ffd94a', '#ff7a3c', '#17a398', '#ffffff', '#ff5d8f', '#7dd956'];
  state.fx.confetti = [];
  for (let i = 0; i < 90; i++) {
    state.fx.confetti.push({
      x: 60 + state.rng() * 1160,
      y: 150 + state.rng() * 120,
      vy: 60 + state.rng() * 110,
      sway: state.rng() * Math.PI * 2,
      swaySpeed: 1 + state.rng() * 2,
      size: 4 + state.rng() * 5,
      color: colors[Math.floor(state.rng() * colors.length)],
      rot: state.rng() * Math.PI,
    });
  }
}

function addJuice(state, tier) {
  const j = state.juice;
  const r = state.rng;
  if (tier === 'shot') {
    j.hitStop = 0.04 + r() * 0.04;
    j.shake = Math.max(j.shake, 3);
    j.flash = 0.25;
    j.flashColor = '#ffffff';
  } else if (tier === 'save') {
    j.hitStop = 0.08 + r() * 0.02;
    j.shake = Math.max(j.shake, 5);
    j.flash = 0.3;
    j.flashColor = '#bfe8ff';
  } else if (tier === 'goal' || tier === 'thunder') {
    j.hitStop = 0.1 + r() * 0.05;
    j.slowmo = 0.35;
    j.slowmoT = 0.5;
    j.shake = Math.max(j.shake, tier === 'thunder' ? 10 : 8);
    j.flash = 0.5;
    j.flashColor = '#ffd94a';
  }
}

function updateFx(state, dt) {
  for (const c of state.fx.confetti) {
    c.y += c.vy * dt;
    c.sway += c.swaySpeed * dt;
    c.x += Math.sin(c.sway) * 24 * dt;
    c.rot += dt * 2;
  }
  state.fx.confetti = state.fx.confetti.filter((c) => c.y < 700);
  for (const d of state.fx.dust) {
    d.t += dt;
    d.r += 26 * dt;
  }
  state.fx.dust = state.fx.dust.filter((d) => d.t < 0.5);
  for (const b of state.fx.bursts) {
    b.t += dt;
    b.r += 160 * dt;
  }
  state.fx.bursts = state.fx.bursts.filter((b) => b.t < 0.4);
  const j = state.juice;
  if (j.shake > 0) j.shake = Math.max(0, j.shake - 30 * dt);
  if (j.flash > 0) j.flash = Math.max(0, j.flash - 1.6 * dt);
}

function updateMomentum(state) {
  const s = state.stats;
  const scoreDiff = state.score.home - state.score.away;
  const possTotal = s.possession.home + s.possession.away;
  const possShare = possTotal > 0 ? s.possession.home / possTotal - 0.5 : 0;
  const shotDiff = s.shots.home - s.shots.away;
  state.momentum = clamp(
    0.5 + scoreDiff * 0.12 + possShare * 0.16 + shotDiff * 0.02,
    0.05,
    0.95,
  );
}

function updateCrowd(state) {
  let target = 0.35;
  const b = state.ball;
  const nearGoal =
    Math.abs(b.x - PITCH_LEFT) < 260 || Math.abs(b.x - PITCH_RIGHT) < 260;
  if (nearGoal && !b.owner) target = 0.6;
  if (state.final30) target = 0.85;
  if (state.goldenGoal) target = 0.9;
  if (state.phase === PHASE_CELEBRATE) target = 1.0;
  state.crowd += (target - state.crowd) * 0.04;
}

function goalScored(state, scoringTeam) {
  const shooter = state.lastShooter;
  const scorer =
    shooter && shooter.team === scoringTeam
      ? shooter
      : state.players
          .filter((p) => p.team === scoringTeam)
          .reduce((a, p) =>
            dist(p.x, p.y, state.ball.x, state.ball.y) <
            dist(a.x, a.y, state.ball.x, state.ball.y)
              ? p
              : a,
          );
  scorer.goals += 1;
  state.score[scoringTeam] += 1;
  const shot = state.lastShot || {};
  const assist =
    state.lastPasser &&
    state.lastPasser.team === scoringTeam &&
    state.matchTime - state.lastPassT < 8
      ? state.lastPasser
      : null;
  state.goalScorer = scorer;
  state.goalAssist = assist;
  state.goalFirstTime = !!shot.firstTime;
  state.goalThunder = !!shot.thunder;
  if (state.lastShooter) state.stats.onTarget[scoringTeam] += 1;
  // The ball rests in the net: settle it 18 px inside the mouth.
  const gx = goalX(state, scoringTeam);
  state.ball.x = gx + (gx === PITCH_LEFT ? 18 : -18);
  state.ball.y = clamp(state.ball.y, PITCH_CY - GOAL_HALF + 10, PITCH_CY + GOAL_HALF - 10);
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.ball.z = 0;
  scorer.armsUp = true;
  spawnConfetti(state);
  addJuice(state, shot.thunder ? 'thunder' : 'goal');
  goalSound();
  goalLine(state, scorer, assist, shot.firstTime, shot.thunder);
  const golden = state.goldenGoal;
  state.banner = {
    text: golden ? 'GOLDEN GOAL!' : 'GOAL!',
    sub: `${scorer.name} • ${scorer.team === 'home' ? 'EMBER FOXES' : 'HARBOR GULLS'}  ${state.score.home} — ${state.score.away}`,
    t: 0,
    dur: 2.2,
    kind: golden ? 'golden' : 'goal',
  };
  state.phase = PHASE_CELEBRATE;
  state.phaseT = 0;
}

function endMatch(state) {
  state.winner =
    state.score.home > state.score.away
      ? 'home'
      : state.score.away > state.score.home
        ? 'away'
        : 'draw';
  state.phase = PHASE_FULLTIME;
  state.phaseT = 0;
  finalLine(state);
  whistleSound(3);
}

function doSub(state, teamKey) {
  if (state.subUsed[teamKey]) return false;
  const outfielders = state.players.filter(
    (p) => p.team === teamKey && p.role !== 'keeper',
  );
  const tired = outfielders.reduce((a, p) => (p.stamina < a.stamina ? p : a));
  const spec = state.bench[teamKey];
  const fresh = {
    team: teamKey,
    num: spec.num,
    name: spec.name,
    role: tired.role,
    x: tired.x,
    y: tired.y,
    vx: 0,
    vy: 0,
    facing: tired.facing,
    stamina: STAMINA_MAX,
    speedBoost: 0.1,
    speedBoostT: 20,
    tackleCd: 0,
    shieldT: 0.4,
    goals: 0,
    diving: false,
    diveX: 0,
    diveY: 0,
    crouch: false,
    armsUp: false,
    lean: 0,
    onPitch: true,
  };
  const idx = state.players.indexOf(tired);
  state.players[idx] = fresh;
  state.bench[teamKey] = { num: tired.num, name: tired.name, role: 'sub' };
  state.subUsed[teamKey] = true;
  if (state.control === tired) state.control = fresh;
  if (state.ball.owner === tired) state.ball.owner = fresh;
  subLine(state, fresh.name, tired.name, teamKey);
  return true;
}

function startHalftime(state) {
  state.halftimeDone = true;
  state.homeAttacksRight = !state.homeAttacksRight;
  state.phase = PHASE_HALFTIME;
  state.phaseT = 0;
  state.banner = {
    text: 'HALF TIME',
    sub: `${state.score.home} — ${state.score.away}  •  teams swap ends`,
    t: 0,
    dur: 3,
    kind: 'half',
  };
  halftimeLine(state);
  whistleSound(2);
  // The away side uses its bench too, fairly and visibly.
  doSub(state, 'away');
}

function startMatch(state) {
  state.phase = PHASE_PLAY;
  state.phaseT = 0;
  setupKickoff(state, 'home');
  kickoffLine(state, 'home');
  whistleSound(1);
}

function applyHumanMove(state, input, dt) {
  const p = state.control;
  // Charging roots the shooter in the wind-up — but only when the
  // charge is theirs; an away shot being wound up must not root us.
  if (!p || (state.charge && state.charge.shooter === p)) {
    if (p) {
      p.vx = 0;
      p.vy = 0;
      p.sprinting = false;
    }
    return;
  }
  const len = Math.hypot(input.mx, input.my);
  if (len < 0.01) {
    p.vx = 0;
    p.vy = 0;
    p.sprinting = false;
    return;
  }
  const sprinting = input.sprint && p.stamina > 0;
  // Dribbling costs pace: a carrier cannot outrun a sprinting defender.
  const dribble = state.ball.owner === p ? 0.82 : 1;
  const speed = (sprinting ? SPRINT_SPEED : BASE_SPEED) * (1 + p.speedBoost) * dribble;
  p.vx = (input.mx / len) * speed;
  p.vy = (input.my / len) * speed;
  p.sprinting = sprinting;
  p.facing = Math.atan2(input.my, input.mx);
}

function humanShoot(state, input, dt) {
  const p = state.control;
  const owner = state.ball.owner;
  if (!p) return;
  // A charge being wound up by the away side is not ours to steer.
  if (state.charge && state.charge.shooter !== p) return;
  // Charging roots the shooter: they lean back into the wind-up.
  if (state.charge) {
    const c = state.charge;
    if (c.shooter !== owner) {
      state.charge = null;
      if (owner) owner.lean = 0;
      return;
    }
    c.power = Math.min(1, c.power + dt / 0.9);
    // Curl: A/D or arrow keys while charging, plus the mouse's
    // lateral offset from the straight shot line — but only once the
    // mouse has actually moved, so keyboard play gets no phantom curl.
    let curl = input.curlKeys;
    if (input.mouse && input.mouseMoved) {
      const gx = goalX(state, c.shooter.team);
      const dx = gx - c.shooter.x;
      const dy = PITCH_CY - c.shooter.y;
      const len = Math.hypot(dx, dy) || 1;
      const px = input.mouse.x - c.shooter.x;
      const py = input.mouse.y - c.shooter.y;
      const perp = (px * -dy + py * dx) / len;
      curl += clamp(perp / 150, -1, 1);
    }
    c.curl = clamp(curl, -1, 1);
    // Aim follows the mouse when it points at the attacked goal.
    if (input.mouse && input.mouseMoved) {
      const gx = goalX(state, c.shooter.team);
      if (Math.abs(input.mouse.x - gx) < 300) {
        c.aimX = gx;
        c.aimY = input.mouse.y;
      }
    }
    c.shooter.lean = 0.35 * c.power;
    if (input.shootReleased) {
      const res = shootBall(state, c.shooter, c.power, c.aimX, c.aimY, c.curl);
      addJuice(state, res.thunder ? 'thunder' : c.power >= 0.7 ? 'shot' : 'pass');
      c.shooter.lean = 0;
      state.charge = null;
    }
    return;
  }
  if (input.shootPressed && owner === p) {
    const gx = goalX(state, p.team);
    state.charge = {
      power: 0,
      curl: 0,
      aimX: gx,
      aimY: input.mouseMoved ? input.mouse.y : null,
      shooter: p,
    };
    p.lean = 0.1;
  }
}

function humanPass(state, input) {
  if (!input.passPressed) return;
  const p = state.control;
  if (!p || state.ball.owner !== p) return;
  const target = choosePassTarget(state, p);
  if (target) passBall(state, p, target);
}

function updateStamina(state, dt) {
  for (const p of state.players) {
    if (p.sprinting && p.stamina > 0) {
      p.stamina = Math.max(0, p.stamina - STAMINA_DRAIN * dt);
      if (p.stamina <= 0) p.sprinting = false;
    } else {
      p.stamina = Math.min(STAMINA_MAX, p.stamina + STAMINA_REGEN * dt);
    }
  }
}

function stepPlay(state, input, dt) {
  // Hit-stop freezes the world for a beat; only the juice clock runs.
  if (state.juice.hitStop > 0) {
    state.juice.hitStop -= dt;
    return;
  }
  let sdt = dt;
  if (state.juice.slowmoT > 0) {
    state.juice.slowmoT -= dt;
    sdt = dt * state.juice.slowmo;
  }

  // Clock.
  if (!state.goldenGoal) {
    state.timeLeft -= sdt;
    state.matchTime += sdt;
    if (!state.halftimeDone && state.matchTime >= HALF_SECONDS) {
      startHalftime(state);
      return;
    }
    if (!state.final30 && state.timeLeft <= FINAL_30 && state.timeLeft > 0) {
      state.final30 = true;
      state.banner = {
        text: 'FINAL 30!',
        sub: 'thirty seconds left — next goal could win it',
        t: 0,
        dur: 2,
        kind: 'final30',
      };
      say(state, 'FINAL 30! The crowd is on its feet!');
      state.crowd = Math.max(state.crowd, 0.85);
    }
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      if (state.score.home === state.score.away) {
        state.goldenGoal = true;
        state.banner = {
          text: 'GOLDEN GOAL',
          sub: 'next goal wins — sudden death',
          t: 0,
          dur: 2.5,
          kind: 'golden',
        };
        say(state, 'GOLDEN GOAL! Next goal wins it!');
        whistleSound(2);
      } else {
        endMatch(state);
        return;
      }
    }
  }

  // A set-piece restart freezes play until the taker is released.
  if (state.restart) {
    state.restart.t += sdt;
    if (state.restart.t >= state.restart.dur) {
      const r = state.restart;
      state.restart = null;
      if (r.taker) {
        state.ball.owner = r.taker;
        r.taker.shieldT = Math.max(r.taker.shieldT, 0.55);
        if (r.kind === 'goalkick') r.taker.holdT = 0.3;
        state.lastTouch = r.team;
        state.lastReceiveT = state.matchTime;
        state.lastReceiver = r.taker;
        controlSwitch(state);
      }
    }
    ageTicker(state, sdt);
    updateFx(state, sdt);
    return;
  }

  // Human input, then AI, then physics.
  controlSwitch(state);
  applyHumanMove(state, input, sdt);
  humanShoot(state, input, sdt);
  humanPass(state, input);

  // The away side's wound-up shot releases on its own clock.
  if (state.charge && state.charge.shooter.team === 'away') {
    const c = state.charge;
    if (state.ball.owner !== c.shooter) {
      state.charge = null;
    } else {
      c.power = Math.min(1, c.power + sdt / 0.9);
      c.shooter.lean = 0.35 * c.power;
      if (c.power >= c.target) {
        const res = shootBall(state, c.shooter, c.power, c.aimX, c.aimY, c.curl);
        addJuice(state, res.thunder ? 'thunder' : c.power >= 0.7 ? 'shot' : 'pass');
        c.shooter.lean = 0;
        state.charge = null;
        state.aiShotT = state.diff.aiShotWait;
      }
    }
  }
  if (state.aiShotT > 0) state.aiShotT -= sdt;

  stepAI(state, sdt);
  integratePlayers(state, sdt);
  stepBall(state, sdt);
  tryCollect(state);
  tackleCheck(state);
  for (const p of state.players) {
    if (p.role === 'keeper') {
      const res = keeperSave(state, p, sdt);
      if (res) addJuice(state, 'save');
    }
  }
  separatePlayers(state);

  // Possession clock: whoever holds the ball owns the second.
  if (state.ball.owner) {
    state.stats.possession[state.ball.owner.team] += sdt;
  }

  // Thunder Shot arming callout, once per chain.
  if (
    state.ball.owner &&
    state.ball.owner.team === 'home' &&
    state.combo.home >= 2 &&
    !state.thunderAnnounced
  ) {
    state.thunderAnnounced = true;
    say(state, `THUNDER SHOT READY — ${state.ball.owner.name} is loaded!`);
  }
  if (state.combo.home < 2) state.thunderAnnounced = false;

  // Goals and outs.
  const scorer = checkGoal(state);
  if (scorer) {
    goalScored(state, scorer);
    return;
  }
  resolveBounds(state);

  updateMomentum(state);
  updateCrowd(state);
  updateStamina(state, sdt);
  ageTicker(state, sdt);
  updateFx(state, sdt);
  if (state.banner) {
    state.banner.t += sdt;
    if (state.banner.t > state.banner.dur) state.banner = null;
  }
}

function stepCelebrate(state, dt) {
  // The ball rests in the net; the scorer holds the pose.
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  updateFx(state, dt);
  ageTicker(state, dt);
  if (state.banner) {
    state.banner.t += dt;
    if (state.banner.t > state.banner.dur) state.banner = null;
  }
  if (state.phaseT < 2.2) return;
  for (const p of state.players) p.armsUp = false;
  const reached = state.score.home >= state.firstTo || state.score.away >= state.firstTo;
  if (reached || state.goldenGoal) {
    endMatch(state);
    return;
  }
  const conceding = state.goalScorer.team === 'home' ? 'away' : 'home';
  state.phase = PHASE_PLAY;
  state.phaseT = 0;
  setupKickoff(state, conceding);
  kickoffLine(state, conceding);
}

function stepHalftime(state, input, dt) {
  if (input.subPressed || (input.mouseClicked && inRect(input.mouse.x, input.mouse.y, SUB_PILL))) {
    if (doSub(state, 'home')) {
      // The pill disappears once the sub is used.
    }
  }
  updateFx(state, dt);
  ageTicker(state, dt);
  if (state.banner) {
    state.banner.t += dt;
    if (state.banner.t > state.banner.dur) state.banner = null;
  }
  if (state.phaseT < 3.0) return;
  state.phase = PHASE_PLAY;
  state.phaseT = 0;
  setupKickoff(state, 'away');
  say(state, 'SECOND HALF — teams have swapped ends!');
}

function stepTitle(state, input) {
  if (input.diffKey && DIFFICULTY_KEYS.includes(input.diffKey)) {
    state.difficulty = input.diffKey;
    state.diff = DIFFICULTIES[input.diffKey];
  }
  if (input.arrowLeft || input.arrowRight) {
    const i = DIFFICULTY_KEYS.indexOf(state.difficulty);
    const next = input.arrowRight
      ? (i + 1) % DIFFICULTY_KEYS.length
      : (i - 1 + DIFFICULTY_KEYS.length) % DIFFICULTY_KEYS.length;
    state.difficulty = DIFFICULTY_KEYS[next];
    state.diff = DIFFICULTIES[state.difficulty];
  }
  if (input.mouseClicked) {
    for (const pill of TITLE_PILLS) {
      if (inRect(input.mouse.x, input.mouse.y, pill)) {
        state.difficulty = pill.key;
        state.diff = DIFFICULTIES[pill.key];
        return;
      }
    }
    startMatch(state);
    return;
  }
  if (input.enterPressed) startMatch(state);
}

// One fixed step. Input is the per-step snapshot from input.js;
// dt is 1/60.
export function step(state, input, dt) {
  state.phaseT += dt;
  switch (state.phase) {
    case PHASE_TITLE:
      stepTitle(state, input);
      break;
    case PHASE_PLAY:
      stepPlay(state, input, dt);
      break;
    case PHASE_CELEBRATE:
      stepCelebrate(state, dt);
      break;
    case PHASE_HALFTIME:
      stepHalftime(state, input, dt);
      break;
    case PHASE_FULLTIME:
      if (input.restartPressed || input.mouseClicked) {
        const fresh = createMatch(state.difficulty);
        Object.keys(state).forEach((k) => delete state[k]);
        Object.assign(state, fresh);
      }
      break;
    default:
      break;
  }
}

export { doSub, startMatch };
