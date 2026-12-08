// Sunset Showdown — physics.
//
// The ball, the tackle, the keeper's save and the lines the ball may
// not cross. Everything here is deterministic: one seeded RNG stream,
// no Date.now(), no Math.random().
import {
  BALL_R,
  BOX_HALF,
  CONTROL_R,
  GOAL_HALF,
  NET_DEPTH,
  PITCH_BOTTOM,
  PITCH_CX,
  PITCH_CY,
  PITCH_LEFT,
  PITCH_RIGHT,
  PITCH_TOP,
  PLAYER_R,
  SEPARATION,
  SIX_DEPTH,
  SIX_HALF,
  SPOT_DIST,
  TACKLE_R,
  clamp,
  dist,
} from './config.js';
import {
  attackDir,
  goalX,
  inMouth,
  ownGoalX,
} from './state.js';
import {
  comboLine,
  foulLine,
  parryLine,
  saveLine,
  setPieceLine,
  tackleLine,
  throughLine,
} from './commentary.js';
import { foulSound, kickSound, passSound, saveSound } from './audio.js';

const CROSSBAR_Z = 70; // a ball above this over the line is not a goal

function nearestOutfielder(state, teamKey, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const p of state.players) {
    if (p.team !== teamKey || p.role === 'keeper') continue;
    const d = dist(p.x, p.y, x, y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function teamKeeper(state, teamKey) {
  return state.players.find((p) => p.team === teamKey && p.role === 'keeper');
}

// ---- ball ----------------------------------------------------------

export function stepBall(state, dt) {
  const b = state.ball;
  if (b.noCollectT > 0) b.noCollectT -= dt;
  if (b.owner) {
    const o = b.owner;
    const fx = Math.cos(o.facing);
    const fy = Math.sin(o.facing);
    b.x = o.x + fx * (PLAYER_R + 9);
    b.y = o.y + fy * (PLAYER_R + 9);
    b.z = 0;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    b.trail.length = 0;
    return;
  }
  // Curl bends the flight: rotate the velocity a little per metre
  // travelled, so a curled ball arrives away from the straight line
  // the keeper read.
  const speed = Math.hypot(b.vx, b.vy);
  if (b.curl !== 0 && speed > 200) {
    const turn = b.curl * 0.0009 * speed * dt;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const vx = b.vx * c - b.vy * s;
    const vy = b.vx * s + b.vy * c;
    b.vx = vx;
    b.vy = vy;
    b.curl *= 1 - 0.6 * dt;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.vz -= 900 * dt;
  b.z += b.vz * dt;
  if (b.z < 0) {
    b.z = 0;
    b.vz = Math.abs(b.vz) > 60 ? -b.vz * 0.45 : 0;
  }
  // Rolling resistance on the ground, light drag in the air.
  const drag = b.z === 0 ? 1.1 : 0.15;
  const f = Math.max(0, 1 - drag * dt);
  b.vx *= f;
  b.vy *= f;
  const sp = Math.hypot(b.vx, b.vy);
  if (sp < 8 && b.z === 0) {
    b.vx = 0;
    b.vy = 0;
  }
  b.trail.push({ x: b.x, y: b.y, z: b.z });
  if (b.trail.length > 14) b.trail.shift();
}

export function tryCollect(state) {
  const b = state.ball;
  if (b.owner || b.noCollectT > 0) return;
  const speed = Math.hypot(b.vx, b.vy);
  // A fast ball can only be taken by its intended receiver. A keeper
  // does not vacuum up a 700 px/s shot by standing in its path — he
  // has to save it through the dive, with the reaction delay and the
  // placement error that come with it. A slow ball is anyone's.
  for (const p of state.players) {
    const reach = b.passTarget === p ? CONTROL_R + 8 : CONTROL_R;
    if (speed > 520 && b.passTarget !== p) continue;
    if (dist(p.x, p.y, b.x, b.y) < reach + BALL_R) {
      const prevOwner = b.owner;
      b.owner = p;
      b.passTarget = null;
      b.vx = 0;
      b.vy = 0;
      b.vz = 0;
      b.z = 0;
      b.curl = 0;
      b.thunder = false;
      b.trail.length = 0;
      if (state.lastTouch !== p.team) {
        // Possession changed: the other team's chain is dead.
        state.combo[p.team === 'home' ? 'away' : 'home'] = 0;
      }
      state.lastTouch = p.team;
      state.lastReceiveT = state.matchTime;
      state.lastReceiver = p;
      if (prevOwner !== p && state.lastPasser && state.lastPasser.team === p.team) {
        state.stats.passes[p.team] += 1;
      }
      state.lastPasser = null;
      return;
    }
  }
}

// ---- passing -------------------------------------------------------

export function passBall(state, passer, target) {
  const b = state.ball;
  // Lead the receiver: aim where they will be, not where they are.
  const tx = target.x + target.vx * 0.28;
  const ty = target.y + target.vy * 0.28;
  const d = dist(passer.x, passer.y, tx, ty) || 1;
  const speed = 540;
  b.owner = null;
  b.x = passer.x + ((tx - passer.x) / d) * (PLAYER_R + 10);
  b.y = passer.y + ((ty - passer.y) / d) * (PLAYER_R + 10);
  b.z = 0;
  b.vx = ((tx - passer.x) / d) * speed;
  b.vy = ((ty - passer.y) / d) * speed;
  b.vz = 0;
  b.passTarget = target;
  b.noCollectT = 0.12;
  b.curl = 0;
  b.thunder = false;
  state.lastPasser = passer;
  state.lastPassT = state.matchTime;
  state.lastTouch = passer.team;
  passSound();
  // One-touch chains: the pass counts only if the passer released it
  // within 0.6 s of receiving, and the ball travels forward.
  const dir = attackDir(state, passer.team);
  const forward = (tx - passer.x) * dir > 0;
  const oneTouch =
    state.lastReceiver === passer && state.matchTime - state.lastReceiveT < 0.6;
  if (oneTouch && forward) {
    state.combo[passer.team] += 1;
    if (state.combo[passer.team] > state.combo.best[passer.team]) {
      state.combo.best[passer.team] = state.combo[passer.team];
    }
    if (state.combo[passer.team] >= 2) comboLine(state, passer.team, state.combo[passer.team]);
  } else {
    state.combo[passer.team] = 0;
  }
  // Through ball: the receiver is beyond every outfield defender.
  const foes = state.players.filter(
    (p) => p.team !== passer.team && p.role !== 'keeper',
  );
  const goalAhead = dir > 0
    ? foes.every((f) => tx > f.x)
    : foes.every((f) => tx < f.x);
  if (forward && goalAhead) throughLine(state, target);
}

// ---- shooting ------------------------------------------------------

export function shootBall(state, shooter, power, aimX, aimY, curl) {
  const b = state.ball;
  const dir = attackDir(state, shooter.team);
  const gx = goalX(state, shooter.team);
  const keeper = teamKeeper(state, shooter.team === 'home' ? 'away' : 'home');
  // Keyboard play with no mouse aim finishes at the far corner: the
  // corner away from where the keeper stands.
  let ay = aimY;
  if (aimY === null || aimY === undefined) {
    ay = PITCH_CY + (keeper.y > PITCH_CY ? -1 : 1) * (GOAL_HALF - 14);
  }
  ay = clamp(ay, PITCH_CY - GOAL_HALF + 6, PITCH_CY + GOAL_HALF - 6);
  const ax = gx;
  const d = dist(shooter.x, shooter.y, ax, ay) || 1;
  const thunder = state.combo[shooter.team] >= 2;
  let speed = 360 + power * 440;
  if (thunder) speed *= 1.08;
  b.owner = null;
  b.x = shooter.x + ((ax - shooter.x) / d) * (PLAYER_R + 10);
  b.y = shooter.y + ((ay - shooter.y) / d) * (PLAYER_R + 10);
  b.z = 0;
  b.vx = ((ax - shooter.x) / d) * speed;
  b.vy = ((ay - shooter.y) / d) * speed;
  b.vz = power * 260;
  b.passTarget = null;
  b.noCollectT = 0.3;
  b.curl = clamp(curl || 0, -1, 1);
  b.thunder = thunder;
  b.trail.length = 0;
  state.lastShooter = shooter;
  state.lastTouch = shooter.team;
  state.stats.shots[shooter.team] += 1;
  state.combo[shooter.team] = 0;
  // First-time strike: wound up within 0.2 s of receiving.
  const firstTime =
    state.lastReceiver === shooter && state.matchTime - state.lastReceiveT < 0.2;
  state.lastShot = {
    shooter,
    power,
    curl: b.curl,
    thunder,
    firstTime,
    aimY: ay,
    t: state.matchTime,
  };
  // The keeper's reaction window starts now: until it elapses he
  // cannot save, which is exactly what a placed finish beats.
  const keeperState = state.keeper[keeper.team];
  keeperState.reactT = state.diff.keeperReact;
  keeperState.diving = false;
  kickSound(power);
  return { thunder, firstTime };
}

// ---- tackling and fouls --------------------------------------------

function isBehind(carrier, tackler) {
  const fx = Math.cos(carrier.facing);
  const fy = Math.sin(carrier.facing);
  const dx = tackler.x - carrier.x;
  const dy = tackler.y - carrier.y;
  const len = Math.hypot(dx, dy) || 1;
  // Dot < -0.35: the tackler is in the carrier's rear 110-degree arc.
  return (dx / len) * fx + (dy / len) * fy < -0.35;
}

export function tackleCheck(state) {
  const b = state.ball;
  if (!b.owner) return;
  const carrier = b.owner;
  for (const p of state.players) {
    if (p.team === carrier.team || p === carrier) continue;
    if (p.tackleCd > 0 || carrier.shieldT > 0) continue;
    if (dist(p.x, p.y, carrier.x, carrier.y) > TACKLE_R + PLAYER_R) continue;
    // A sprinting tackle from behind is a foul call about a third of
    // the time — the referee's judgment — and a fair challenge the
    // rest. Either way the ball is dead or loose, never a free steal.
    if (p.sprinting && isBehind(carrier, p) && state.rng() < 0.25) {
      applyFoul(state, p, carrier);
      return;
    }
    // A fair challenge is a 50/50: steal, loose ball, or the
    // attacker rides it and the defender bounces off.
    const r = state.rng();
    p.tackleCd = 1.2;
    carrier.shieldT = 0.8;
    if (r < 0.5) {
      b.owner = p;
      b.passTarget = null;
      state.lastTouch = p.team;
      state.lastReceiveT = state.matchTime;
      state.lastReceiver = p;
      state.combo[carrier.team] = 0;
      tackleLine(state, p, carrier);
    } else if (r < 0.85) {
      const a = Math.atan2(carrier.y - p.y, carrier.x - p.x) + (state.rng() - 0.5) * 1.2;
      b.owner = null;
      b.x = carrier.x + Math.cos(a) * (PLAYER_R + 10);
      b.y = carrier.y + Math.sin(a) * (PLAYER_R + 10);
      b.vx = Math.cos(a) * 280;
      b.vy = Math.sin(a) * 280;
      b.vz = 0;
      b.noCollectT = 0.25;
      b.passTarget = null;
      state.combo[carrier.team] = 0;
    } else {
      p.x -= Math.cos(p.facing) * 26;
      p.y -= Math.sin(p.facing) * 26;
    }
    return;
  }
}

export function applyFoul(state, tackler, carrier) {
  state.stats.fouls[tackler.team] += 1;
  state.ball.owner = null;
  state.ball.x = carrier.x;
  state.ball.y = carrier.y;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.ball.passTarget = null;
  state.ball.noCollectT = 0;
  foulSound();
  foulLine(state, tackler, carrier);
  const taker = nearestOutfielder(state, carrier.team, carrier.x, carrier.y);
  state.restart = {
    kind: 'freekick',
    team: carrier.team,
    taker,
    x: clamp(carrier.x, PITCH_LEFT + 40, PITCH_RIGHT - 40),
    y: clamp(carrier.y, PITCH_TOP + 40, PITCH_BOTTOM - 40),
    t: 0,
    dur: 0.9,
  };
  state.banner = {
    text: 'FOUL!',
    sub: `${tackler.name} brings down ${carrier.name}`,
    t: 0,
    dur: 1.6,
    kind: 'foul',
  };
  // The fouled team's taker is shielded; the wall is pushed back.
  if (taker) {
    taker.x = state.restart.x;
    taker.y = state.restart.y;
    taker.shieldT = 1.0;
  }
  for (const p of state.players) {
    if (p.team === carrier.team || p === taker) continue;
    const d = dist(p.x, p.y, state.restart.x, state.restart.y);
    if (d < 90) {
      const a = Math.atan2(p.y - state.restart.y, p.x - state.restart.x);
      p.x = state.restart.x + Math.cos(a) * 90;
      p.y = state.restart.y + Math.sin(a) * 90;
    }
  }
}

// ---- keeper ----------------------------------------------------------

export function keeperSave(state, keeper, dt) {
  const b = state.ball;
  const ks = state.keeper[keeper.team];
  if (b.owner) {
    ks.diving = false;
    keeper.diving = false;
    return false;
  }
  const gx = ownGoalX(state, keeper.team);
  const dirToGoal = gx > b.x ? 1 : -1;
  const closing = b.vx * dirToGoal > 0;
  const nearLine = Math.abs(b.x - gx) < 300;
  const inLane = Math.abs(b.y - PITCH_CY) < 150;
  if (!closing || !nearLine || !inLane) {
    // A goal just beat him: the ball is past his line, inside the
    // mouth, under the bar. Hold the dive pose through the
    // celebration — he is beaten and sprawled, not recovered. Any
    // other dead ball clears the dive so he can get up for the
    // restart. (The ball crossing the line flips `closing` to false,
    // so without this the pose vanished on the goal step itself.)
    const pastLine = gx > PITCH_CX ? b.x > gx : b.x < gx;
    const isGoal = pastLine && inMouth(b.y) && b.z < CROSSBAR_Z;
    if (!isGoal) {
      ks.diving = false;
      keeper.diving = false;
    }
    return false;
  }
  if (ks.reactT > 0) {
    ks.reactT -= dt;
    return false; // still reading the shot: cannot save yet
  }
  // Commit to ONE dive: the target (with its placement error) is
  // picked once when the dive starts and then held — a keeper who
  // re-rolls his read every step would wobble, not dive.
  if (!ks.diving) {
    // Predict where the ball crosses the line on its straight path —
    // the keeper commits to that read, so curl beats him.
    const t = b.vx !== 0 ? (gx - b.x) / b.vx : 0;
    const yAtLine = b.y + b.vy * Math.max(0, t);
    const shot = state.lastShot || { power: 0.6, curl: 0, thunder: false, firstTime: false };
    // He reads the shooter's shape well enough to see SOME of the
    // bend coming (about 60% of it) — the rest is what curl is for.
    const speed = Math.hypot(b.vx, b.vy);
    const bendY =
      0.5 * shot.curl * 0.0009 * speed * speed * Math.max(0, t) * Math.max(0, t) * (b.vx / Math.max(1, speed));
    const yRead = yAtLine + 0.6 * bendY;
    let err = 56 * state.diff.diveErr * (1 + shot.power * 0.8);
    err *= 1 + Math.abs(shot.curl) * 0.9;
    if (shot.thunder) err *= 1.6;
    if (shot.firstTime) err *= 1.25;
    const diveY = clamp(
      yRead + (state.rng() * 2 - 1) * err,
      PITCH_CY - GOAL_HALF - 20,
      PITCH_CY + GOAL_HALF + 20,
    );
    ks.diving = true;
    ks.diveX = gx + (keeper.team === 'home' ? 14 : -14);
    ks.diveY = diveY;
    keeper.diving = true;
    keeper.diveX = ks.diveX;
    keeper.diveY = diveY;
  }
  const d = dist(keeper.x, keeper.y, ks.diveX, ks.diveY);
  if (d > 1) {
    const sp = 500;
    keeper.x += ((ks.diveX - keeper.x) / d) * Math.min(sp * dt, d);
    keeper.y += ((ks.diveY - keeper.y) / d) * Math.min(sp * dt, d);
  }
  // Contact: the ball is AT the line and the keeper is on it. The
  // window is tight on purpose — meeting the ball 46 px out would
  // let the keeper cut every shot off before it arrives.
  if (Math.abs(b.x - gx) < 24 && dist(keeper.x, keeper.y, b.x, b.y) < 26 + BALL_R) {
    keeper.diving = false;
    ks.diving = false;
    if (state.lastShooter) state.stats.onTarget[state.lastShooter.team] += 1;
    if (state.rng() < 0.4) {
      // Parry: the ball stays live, pushed back out.
      b.vx = -b.vx * 0.55;
      b.vy = b.vy * 0.5 + (state.rng() * 2 - 1) * 160;
      b.vz = 120;
      b.noCollectT = 0.2;
      b.passTarget = null;
      parryLine(state, keeper);
      saveSound();
      return 'parry';
    }
    // Catch: hold it, then distribute upfield.
    b.owner = keeper;
    b.passTarget = null;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    b.z = 0;
    keeper.holdT = 0.45;
    saveLine(state, keeper);
    saveSound();
    return 'catch';
  }
  return false;
}

// ---- out of play and goals -------------------------------------------

export function checkGoal(state) {
  const b = state.ball;
  if (b.owner) return null;
  if (b.z >= CROSSBAR_Z) return null;
  // The team attacking a goal is whoever's attack direction points at it.
  const leftAttacker = state.homeAttacksRight ? 'away' : 'home';
  const rightAttacker = state.homeAttacksRight ? 'home' : 'away';
  if (b.x <= PITCH_LEFT && inMouth(b.y)) return leftAttacker;
  if (b.x >= PITCH_RIGHT && inMouth(b.y)) return rightAttacker;
  return null;
}

export function resolveBounds(state) {
  const b = state.ball;
  if (b.owner) return;
  // Touchlines: throw-in for the team that did not touch it last.
  if (b.y < PITCH_TOP || b.y > PITCH_BOTTOM) {
    if (b.x < PITCH_LEFT || b.x > PITCH_RIGHT) return; // behind the goal: handled below
    const team = b.lastTouch === 'home' ? 'away' : 'home';
    const x = clamp(b.x, PITCH_LEFT + 30, PITCH_RIGHT - 30);
    const y = b.y < PITCH_TOP ? PITCH_TOP : PITCH_BOTTOM;
    const taker = nearestOutfielder(state, team, x, y);
    state.combo.home = 0;
    state.combo.away = 0;
    setPieceLine(state, 'throwin', team);
    startRestart(state, 'throwin', team, taker, x, y, 0.7);
    return;
  }
  // Goal lines, outside the mouth: goal kick or corner.
  if (b.x < PITCH_LEFT - 2 || b.x > PITCH_RIGHT + 2) {
    if (inMouth(b.y) && b.z < CROSSBAR_Z) return; // a goal: checkGoal owns it
    const rightSide = b.x > PITCH_RIGHT;
    const attackedGoal = rightSide
      ? state.homeAttacksRight ? 'home' : 'away'
      : state.homeAttacksRight ? 'away' : 'home';
    const lastWasAttacker = b.lastTouch === attackedGoal;
    if (lastWasAttacker) {
      // Attacker touched it last: goal kick for the defending team.
      const defTeam = attackedGoal === 'home' ? 'away' : 'home';
      const keeper = teamKeeper(state, defTeam);
      const gx = ownGoalX(state, defTeam);
      const kx = gx + (gx === PITCH_LEFT ? 56 : -56);
      state.combo.home = 0;
      state.combo.away = 0;
      setPieceLine(state, 'goalkick', defTeam);
      startRestart(state, 'goalkick', defTeam, keeper, kx, PITCH_CY, 0.7);
    } else {
      // Defender touched it last: corner for the attacking team.
      const cornerY = b.y < PITCH_CY ? PITCH_TOP : PITCH_BOTTOM;
      const cx = rightSide ? PITCH_RIGHT : PITCH_LEFT;
      const taker = nearestOutfielder(state, attackedGoal, cx, cornerY);
      state.combo.home = 0;
      state.combo.away = 0;
      setPieceLine(state, 'corner', attackedGoal);
      startRestart(state, 'corner', attackedGoal, taker, cx, cornerY, 0.7);
    }
  }
}

function startRestart(state, kind, team, taker, x, y, dur) {
  const b = state.ball;
  b.x = x;
  b.y = y;
  b.z = 0;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.passTarget = null;
  b.noCollectT = 0;
  state.restart = { kind, team, taker, x, y, t: 0, dur };
  if (taker) {
    taker.x = kind === 'goalkick' ? x : x;
    taker.y = y;
    taker.shieldT = 0.55;
  }
}

// ---- player movement -------------------------------------------------

export function integratePlayers(state, dt) {
  for (const p of state.players) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    // Players stay on the pitch, keepers may step into their net.
    const padX = p.role === 'keeper' ? NET_DEPTH + 6 : 6;
    p.x = clamp(p.x, PITCH_LEFT - padX, PITCH_RIGHT + padX);
    p.y = clamp(p.y, PITCH_TOP - 6, PITCH_BOTTOM + 6);
    if (p.tackleCd > 0) p.tackleCd -= dt;
    if (p.shieldT > 0) p.shieldT -= dt;
    if (p.speedBoostT > 0) {
      p.speedBoostT -= dt;
      if (p.speedBoostT <= 0) p.speedBoost = 0;
    }
    if (Math.hypot(p.vx, p.vy) > 20) {
      p.facing = Math.atan2(p.vy, p.vx);
    }
  }
}

export function separatePlayers(state) {
  const ps = state.players;
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i];
      const b = ps[j];
      const d = dist(a.x, a.y, b.x, b.y);
      if (d > 0.01 && d < SEPARATION) {
        const push = (SEPARATION - d) / 2;
        const nx = (b.x - a.x) / d;
        const ny = (b.y - a.y) / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
  }
}
