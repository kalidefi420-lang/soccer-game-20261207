// Sunset Showdown — everything the eye sees, painted in code. One job:
// draw the sunset, the stands and crowd, the marked pitch, the players,
// the ball, the scoreboard and the overlays, from the match state.
import {
  CANVAS_H,
  CANVAS_W,
  CROWD_DOTS,
  DIFFICULTIES,
  DIFFICULTY_KEYS,
  DIFF_PILLS,
  GOAL,
  GOAL_BOTTOM,
  GOAL_TOP,
  MATCH_SECONDS,
  PITCH,
  PITCH_CX,
  PITCH_CY,
  TEAMS,
  gameClockText,
  mulberry32,
} from './config.js';
import {
  PHASE_FULLTIME,
  PHASE_GOAL,
  PHASE_PLAY,
  PHASE_TITLE,
  ballCarrier,
  controlledPlayer,
} from './state.js';
import { currentCommentary } from './commentary.js';
import { shotPower } from './engine.js';

const STAND_TOP = 58;
const STAND_BOTTOM = PITCH.y - 6;
const SCOREBOARD = { x: 400, y: 6, w: 480, h: 86 }; // v4: taller — the momentum bar lives inside it

// The crowd: fixed dots from a fixed seed, so every frame agrees.
const crowdDots = (() => {
  const rng = mulberry32(99);
  const palette = ['#ffd9a0', '#ff9d76', '#fff3d6', '#9fd8ff', '#ffb3c8', '#ffe9a8', '#c8f7d4'];
  const dots = [];
  for (let i = 0; i < CROWD_DOTS; i += 1) {
    dots.push({
      x: 30 + rng() * (CANVAS_W - 60),
      // v2: the crowd starts below the header-label row so dots never
      // sit on the "SUNSET PARK" / "FOXES vs GULLS" text.
      y: STAND_TOP + 44 + rng() * (STAND_BOTTOM - STAND_TOP - 52),
      r: 2.2 + rng() * 2.4,
      color: palette[Math.floor(rng() * palette.length)],
      phase: rng() * Math.PI * 2,
    });
  }
  return dots;
})();

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawSky(ctx, now) {
  const sky = ctx.createLinearGradient(0, 0, 0, STAND_BOTTOM);
  sky.addColorStop(0, '#2b1b4d');
  sky.addColorStop(0.45, '#7a2d5e');
  sky.addColorStop(0.8, '#e2603a');
  sky.addColorStop(1, '#ffb347');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, CANVAS_W, STAND_BOTTOM + 2);
  // The low sun, sinking behind the stands.
  const sunX = 1064;
  const sunY = 52;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 90);
  glow.addColorStop(0, 'rgba(255, 236, 170, 0.95)');
  glow.addColorStop(0.35, 'rgba(255, 190, 90, 0.55)');
  glow.addColorStop(1, 'rgba(255, 150, 60, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 95, sunY - 95, 190, 190);
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 26, 0, Math.PI * 2);
  ctx.fill();
  // Slow cloud streaks.
  ctx.fillStyle = 'rgba(255, 205, 160, 0.35)';
  for (let i = 0; i < 4; i += 1) {
    const cx = ((now * 6 + i * 340) % (CANVAS_W + 240)) - 120;
    const cy = 18 + i * 12;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 90, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFloodlights(ctx) {
  for (const x of [118, CANVAS_W - 118]) {
    ctx.strokeStyle = '#3a3348';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 92);
    ctx.stroke();
    ctx.fillStyle = '#241f31';
    ctx.fillRect(x - 34, 0, 68, 16);
    for (let i = -1; i <= 1; i += 1) {
      ctx.fillStyle = '#fff6cf';
      ctx.beginPath();
      ctx.arc(x + i * 22, 9, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    const beam = ctx.createLinearGradient(x, 16, x, STAND_BOTTOM + 90);
    beam.addColorStop(0, 'rgba(255, 246, 207, 0.20)');
    beam.addColorStop(1, 'rgba(255, 246, 207, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(x - 30, 16);
    ctx.lineTo(x + 30, 16);
    ctx.lineTo(x + 130, STAND_BOTTOM + 90);
    ctx.lineTo(x - 130, STAND_BOTTOM + 90);
    ctx.closePath();
    ctx.fill();
  }
}

function drawStands(ctx, state, now) {
  ctx.fillStyle = '#1d1830';
  ctx.fillRect(0, STAND_TOP, CANVAS_W, STAND_BOTTOM - STAND_TOP);
  ctx.fillStyle = '#2c2350';
  ctx.fillRect(0, STAND_TOP, CANVAS_W, 10);
  ctx.fillStyle = '#241d42';
  ctx.fillRect(0, STAND_TOP + 52, CANVAS_W, 8);
  // The crowd, bouncing harder the louder the match gets.
  const excitement = state.crowd;
  for (const dot of crowdDots) {
    const bounce = Math.abs(Math.sin(now * 5 + dot.phase)) * excitement * 4;
    ctx.fillStyle = dot.color;
    ctx.beginPath();
    ctx.arc(dot.x, dot.y - bounce, dot.r, 0, Math.PI * 2);
    ctx.fill();
    // v4: when the crowd is roaring (goal, final 30), a third of the
    // stands throws its arms up — the reaction is visible, not just dots.
    if (excitement > 0.75 && dot.phase % 3 < 1) {
      ctx.strokeStyle = dot.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(dot.x - 3, dot.y - bounce - dot.r);
      ctx.lineTo(dot.x - 5, dot.y - bounce - dot.r - 7);
      ctx.moveTo(dot.x + 3, dot.y - bounce - dot.r);
      ctx.lineTo(dot.x + 5, dot.y - bounce - dot.r - 7);
      ctx.stroke();
    }
  }
  // v2: header labels sit on solid pills, so no crowd dot can touch them.
  ctx.font = 'bold 13px Arial, sans-serif';
  const leftLabel = 'SUNSET PARK  •  3 v 3';
  const rightLabel = 'FOXES  vs  GULLS';
  const leftW = ctx.measureText(leftLabel).width;
  const rightW = ctx.measureText(rightLabel).width;
  ctx.fillStyle = '#1d1830';
  roundRect(ctx, 12, STAND_TOP + 8, leftW + 24, 26, 13);
  ctx.fill();
  roundRect(ctx, CANVAS_W - 12 - (rightW + 24), STAND_TOP + 8, rightW + 24, 26, 13);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.textAlign = 'left';
  ctx.fillText(leftLabel, 24, STAND_TOP + 26);
  ctx.textAlign = 'right';
  ctx.fillText(rightLabel, CANVAS_W - 24, STAND_TOP + 26);
}

function drawPitch(ctx) {
  // Mown stripes.
  for (let i = 0; i < 10; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#3f9e4d' : '#379144';
    ctx.fillRect(PITCH.x + (i * PITCH.w) / 10, PITCH.y, PITCH.w / 10, PITCH.h);
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 3;
  ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
  // Halfway line and centre circle.
  ctx.beginPath();
  ctx.moveTo(PITCH_CX, PITCH.y);
  ctx.lineTo(PITCH_CX, PITCH.y + PITCH.h);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(PITCH_CX, PITCH_CY, 78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(PITCH_CX, PITCH_CY, 5, 0, Math.PI * 2);
  ctx.fill();
  // Boxes, goal areas and penalty spots at both ends.
  for (const side of [0, 1]) {
    const x0 = side === 0 ? PITCH.x : PITCH.x + PITCH.w;
    const dir = side === 0 ? 1 : -1;
    ctx.strokeRect(x0, PITCH_CY - 132, dir * 158, 264);
    ctx.strokeRect(x0, PITCH_CY - 82, dir * 72, 164);
    ctx.beginPath();
    ctx.arc(x0 + dir * 112, PITCH_CY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x0, PITCH.y, 22, 0, Math.PI / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x0, PITCH.y + PITCH.h, 22, -Math.PI / 2, 0);
    ctx.stroke();
  }
}

function drawGoals(ctx) {
  for (const side of [0, 1]) {
    const x0 = side === 0 ? PITCH.x : PITCH.x + PITCH.w;
    const dir = side === 0 ? -1 : 1;
    // Net, with a visible mesh — v2: deeper fill, diagonal cords and a
    // back frame so the net reads as a net, not a pale rectangle.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(Math.min(x0, x0 + dir * GOAL.depth), GOAL_TOP, GOAL.depth, GOAL.mouth);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i += 1) {
      const gx = x0 + dir * (GOAL.depth * i) / 5;
      ctx.beginPath();
      ctx.moveTo(gx, GOAL_TOP);
      ctx.lineTo(gx, GOAL_BOTTOM);
      ctx.stroke();
    }
    for (let i = 1; i < 8; i += 1) {
      const gy = GOAL_TOP + (GOAL.mouth * i) / 8;
      ctx.beginPath();
      ctx.moveTo(Math.min(x0, x0 + dir * GOAL.depth), gy);
      ctx.lineTo(Math.max(x0, x0 + dir * GOAL.depth), gy);
      ctx.stroke();
    }
    // Diagonal cords, top and bottom, across the whole net.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.moveTo(Math.min(x0, x0 + dir * GOAL.depth), GOAL_TOP);
    ctx.lineTo(Math.max(x0, x0 + dir * GOAL.depth), GOAL_BOTTOM);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(Math.min(x0, x0 + dir * GOAL.depth), GOAL_BOTTOM);
    ctx.lineTo(Math.max(x0, x0 + dir * GOAL.depth), GOAL_TOP);
    ctx.stroke();
    // Back frame: the far edge of the net, drawn heavier.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x0 + dir * GOAL.depth, GOAL_TOP);
    ctx.lineTo(x0 + dir * GOAL.depth, GOAL_BOTTOM);
    ctx.stroke();
    // Posts and crossbar.
    ctx.fillStyle = '#ffffff';
    for (const py of [GOAL_TOP, GOAL_BOTTOM]) {
      ctx.beginPath();
      ctx.arc(x0, py, GOAL.postR + 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillRect(Math.min(x0 - 3, x0 + 3) - 3, GOAL_TOP - 3, 6, 6);
  }
}

function drawPlayer(ctx, player, isControlled, now, state) {
  const team = TEAMS[player.team];
  const R = 22; // body radius — matches PLAYER.radius in config.js (v2: 1.7x v1)
  // v4: keeper mid-dive — a stretched horizontal pose, gloves leading,
  // so a save reads as a dive in a still frame (Thomas & Johnston 1981:
  // staging and squash & stretch carry the action).
  if (player.role === 'keeper' && player.diveT > 0 && player.reactT <= 0) {
    const dx = player.diveX - player.x;
    const dy = player.diveY - player.y;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
    ctx.beginPath();
    ctx.ellipse(0, 6, 30, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = team.shirt;
    ctx.beginPath();
    ctx.ellipse(0, 0, 30, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = team.shirtDark;
    ctx.lineWidth = 3;
    ctx.stroke();
    // Gloves at the leading edge, head at the trailing end.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(28, -6, 6, 0, Math.PI * 2);
    ctx.arc(28, 6, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2c89b';
    ctx.beginPath();
    ctx.arc(-26, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-26, 0, 8.5, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(player.num), 0, 1);
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
    return;
  }
  // v4: anticipation crouch — a keeper braced for a shot (reacting, or
  // with an opponent carrier in the box) squashes low before he dives.
  const carrier = ballCarrier(state);
  const inBox = carrier && carrier.team !== player.team
    && Math.abs(carrier.x - (player.team === 'home' ? PITCH.x : PITCH.x + PITCH.w)) < 340;
  const crouch = player.role === 'keeper' && (player.reactT > 0 || inBox);
  // v4: wind-up anticipation — a shooter charging a power shot leans
  // back into the strike for 120–180 ms before the kick lands.
  const windingUp = state.shotCharge.active && carrier === player && isControlled;
  const lean = windingUp ? state.shotCharge.power * 8 : 0;
  const px = player.x - player.faceX * lean;
  const py = player.y - player.faceY * lean;
  const squashY = crouch ? 0.78 : windingUp ? 0.92 : 1;
  // Ground shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
  ctx.beginPath();
  ctx.ellipse(px, py + R + 3, R, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Boots: two dark feet poking out below the shirt, toward the run.
  ctx.fillStyle = '#241f31';
  const perpX = -player.faceY;
  const perpY = player.faceX;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(
      px + perpX * 8 * s + player.faceX * 8,
      py + perpY * 8 * s + player.faceY * 8 + R + 1,
      6.5, 4.5, 0, 0, Math.PI * 2,
    );
    ctx.fill();
  }
  // Controlled-player ring and name tag (raised clear of the head).
  if (isControlled) {
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(px, py, R + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.moveTo(px - 7, py - 44);
    ctx.lineTo(px + 7, py - 44);
    ctx.lineTo(px, py - 35);
    ctx.closePath();
    ctx.fill();
    ctx.font = 'bold 12px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(player.name, px, py - 48);
  }
  // Body: shirt circle, trim ring, chest stripe, number — squashed when
  // the keeper crouches or the shooter winds up.
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(1, squashY);
  ctx.fillStyle = team.shirt;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = team.shirtDark;
  ctx.lineWidth = 3;
  ctx.stroke();
  // Chest stripe in the trim colour, so the kit reads at a glance.
  ctx.strokeStyle = team.trim;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-R + 4, -6);
  ctx.lineTo(R - 4, -6);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 17px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(player.num), 0, 4);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
  // Head: skin-tone circle above the shirt, hair on top — a person,
  // not a disc. Keepers wear a white headband across it.
  const headY = py - R - 2 - (crouch ? 4 : 0);
  ctx.fillStyle = '#f2c89b';
  ctx.beginPath();
  ctx.arc(px, headY, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3a2a1c';
  ctx.beginPath();
  ctx.arc(px, headY - 2, 8.5, Math.PI, Math.PI * 2);
  ctx.fill();
  if (player.role === 'keeper') {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(px, headY, 8.5, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }
  // v4: the scorer celebrates arms-up through the goal phase.
  if (state.phase === PHASE_GOAL && state.goalScorerPlayer === player) {
    const bob = Math.abs(Math.sin(now * 6)) * 4;
    ctx.strokeStyle = '#f2c89b';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - 12, py - 12 - bob);
    ctx.lineTo(px - 20, py - 34 - bob);
    ctx.moveTo(px + 12, py - 12 - bob);
    ctx.lineTo(px + 20, py - 34 - bob);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }
  // Facing tick so a run reads as a run.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(px + player.faceX * R, py + player.faceY * R);
  ctx.lineTo(px + player.faceX * (R + 8), py + player.faceY * (R + 8));
  ctx.stroke();
}

function drawBall(ctx, state) {
  const b = state.ball;
  const speed = Math.hypot(b.vx, b.vy);
  // v4: ball trail — a fading streak behind a flying ball, so a hard
  // shot reads as speed in a still frame (and the focal triangle
  // ball–shooter–keeper stays bright against the mid-value pitch).
  if (state.ballTrail.length > 1) {
    for (let i = 1; i < state.ballTrail.length; i += 1) {
      const a = 0.5 * (1 - i / state.ballTrail.length);
      ctx.strokeStyle = `rgba(255, 255, 255, ${a.toFixed(2)})`;
      ctx.lineWidth = 5 - i * 0.4;
      ctx.beginPath();
      ctx.moveTo(state.ballTrail[i - 1].x, state.ballTrail[i - 1].y);
      ctx.lineTo(state.ballTrail[i].x, state.ballTrail[i].y);
      ctx.stroke();
    }
  }
  // Ground shadow, shrinking as the ball rises.
  const shadowScale = Math.max(0.35, 1 - b.z / 220);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(b.x, b.y + 5, 14 * shadowScale, 5 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  // Speed lines when it flies.
  if (speed > 420) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 2;
    const nx = -b.vx / speed;
    const ny = -b.vy / speed;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(b.x + nx * 14 + -ny * i * 7, b.y - b.z + ny * 14 + nx * i * 7);
      ctx.lineTo(b.x + nx * 30 + -ny * i * 7, b.y - b.z + ny * 30 + nx * i * 7);
      ctx.stroke();
    }
  }
  // The ball itself, lifted by its height. v2: radius 12 with a strong
  // dark outline and a white highlight, so it never gets lost on the grass.
  // v4: squash & stretch for ~150 ms after a strike — the ball leaves
  // the boot stretched along its flight, then round again.
  const by = b.y - b.z;
  const stretched = state.matchTime - state.lastKickT < 0.15 && speed > 200;
  ctx.save();
  ctx.translate(b.x, by);
  if (stretched) ctx.rotate(Math.atan2(b.vy, b.vx));
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  if (stretched) ctx.ellipse(0, 0, 15, 9, 0, 0, Math.PI * 2);
  else ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = '#222222';
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-6.5, -4.5, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(6.5, 5, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.beginPath();
  ctx.arc(-4, -6, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawScoreboard(ctx, state) {
  const { x, y, w, h } = SCOREBOARD;
  ctx.fillStyle = 'rgba(16, 14, 34, 0.92)';
  roundRect(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Team names and the score.
  ctx.fillStyle = TEAMS.home.shirt;
  ctx.font = 'bold 17px Arial, sans-serif';
  ctx.fillText('FOX', x + 62, y + 22);
  ctx.fillStyle = TEAMS.away.shirt;
  ctx.fillText('GULL', x + w - 62, y + 22);
  // v4: score pop — the score swells for the first ~0.4 s of a goal
  // celebration (maximal tier only: goals get the pop, passes don't).
  const pop = state.phase === PHASE_GOAL && state.phaseT < 0.4
    ? 1 + 0.25 * (1 - state.phaseT / 0.4)
    : 1;
  ctx.save();
  ctx.translate(x + w / 2, y + 24);
  ctx.scale(pop, pop);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText(`${state.score.home}  :  ${state.score.away}`, 0, 0);
  ctx.restore();
  // Clock and the match format. v4: a 90-minute match clock (2 real
  // minutes = 90 game minutes); amber/red in the final 30, "GG" in
  // golden goal — the clock itself tells the story of the match.
  const clockColor = state.goldenGoal ? '#ffd23f' : state.final30 ? '#ff5a3c' : '#ffd23f';
  ctx.fillStyle = clockColor;
  ctx.font = 'bold 19px Arial, sans-serif';
  ctx.fillText(state.goldenGoal ? 'GG' : gameClockText(state.timeLeft), x + w / 2, y + 52);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.font = '11px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('FIRST TO 3', x + 14, y + 52);
  ctx.textAlign = 'right';
  ctx.fillText(state.goldenGoal ? 'NEXT GOAL WINS' : "90' MATCH", x + w - 14, y + 52);
  // v4: momentum bar — visible win expectancy under the score. Orange
  // is the Foxes' share, teal the Gulls'; the centre tick is 50/50.
  // Display only: it never changes a speed, a dive or a bounce.
  const barX = x + 14;
  const barW = w - 28;
  const barY = y + 64;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  roundRect(ctx, barX, barY, barW, 9, 4);
  ctx.fill();
  ctx.fillStyle = TEAMS.home.shirt;
  roundRect(ctx, barX, barY, Math.max(9, barW * state.momentum), 9, 4);
  ctx.fill();
  ctx.fillStyle = TEAMS.away.shirt;
  roundRect(ctx, barX + barW * state.momentum, barY, Math.max(0, barW * (1 - state.momentum)), 9, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + w / 2, barY - 2);
  ctx.lineTo(x + w / 2, barY + 11);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.font = '9px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('MOMENTUM', barX, barY + 15);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(state.momentum * 100)}% FOX`, x + w - 14, barY + 15);
  ctx.textBaseline = 'alphabetic';
  // v3: difficulty badge just below the scoreboard — visible in every shot.
  const diffLabel = (DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal).label;
  const badgeText = `DIFFICULTY: ${diffLabel}`;
  ctx.font = 'bold 12px Arial, sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 26;
  ctx.fillStyle = 'rgba(16, 14, 34, 0.9)';
  roundRect(ctx, PITCH_CX - badgeW / 2, y + h + 6, badgeW, 20, 10);
  ctx.fill();
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#ffd23f';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, PITCH_CX, y + h + 17);
  ctx.textBaseline = 'alphabetic';
}

function drawHud(ctx, state, now) {
  const human = controlledPlayer(state);
  // v4: mouse aim — when the human has the ball and the cursor points
  // at the goal, a reticle sits on the aim point and a faint dashed line
  // runs from the ball to it, so placement is visible before the kick.
  const carrier = ballCarrier(state);
  if (state.phase === PHASE_PLAY && carrier === human && state.aimX !== null
    && state.aimX > PITCH.x + PITCH.w * 0.66) {
    const aimY = Math.max(GOAL_TOP + 12, Math.min(GOAL_BOTTOM - 12, state.aimY));
    const aimX = PITCH.x + PITCH.w;
    ctx.save();
    ctx.setLineDash([7, 6]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(state.ball.x, state.ball.y);
    ctx.lineTo(aimX, aimY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(aimX, aimY, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(aimX - 19, aimY);
    ctx.lineTo(aimX - 7, aimY);
    ctx.moveTo(aimX + 7, aimY);
    ctx.lineTo(aimX + 19, aimY);
    ctx.moveTo(aimX, aimY - 19);
    ctx.lineTo(aimX, aimY - 7);
    ctx.moveTo(aimX, aimY + 7);
    ctx.lineTo(aimX, aimY + 19);
    ctx.stroke();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.arc(aimX, aimY, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // Stamina bar, bottom left.
  ctx.fillStyle = 'rgba(16, 14, 34, 0.85)';
  roundRect(ctx, 24, CANVAS_H - 44, 220, 28, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SPRINT', 34, CANVAS_H - 25);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.fillRect(96, CANVAS_H - 34, 132, 10);
  ctx.fillStyle = human.stamina > 30 ? '#ffd23f' : '#ff5a3c';
  ctx.fillRect(96, CANVAS_H - 34, 132 * (human.stamina / 100), 10);
  // Controls reminder, bottom right.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.font = '12px Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('WASD move  •  SPACE hold to shoot  •  X / click pass  •  SHIFT sprint', CANVAS_W - 24, CANVAS_H - 25);
  // v3: commentary ticker, bottom centre — the game narrates itself.
  const line = currentCommentary(state);
  if (line) {
    ctx.font = 'bold 13px Arial, sans-serif';
    const tw = Math.min(ctx.measureText(line).width + 30, 620);
    ctx.fillStyle = 'rgba(16, 14, 34, 0.88)';
    roundRect(ctx, CANVAS_W / 2 - tw / 2, CANVAS_H - 42, tw, 24, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 210, 63, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    ctx.textAlign = 'center';
    ctx.fillText(line, CANVAS_W / 2, CANVAS_H - 25);
  }
  // Shot power bar over the carrier while charging.
  const power = shotPower(state);
  if (power > 0 && ballCarrier(state) === human) {
    const bw = 64;
    const bx = human.x - bw / 2;
    const by = human.y - 66; // v2: clears the taller player's head + name tag
    ctx.fillStyle = 'rgba(16, 14, 34, 0.85)';
    roundRect(ctx, bx - 4, by - 4, bw + 8, 14, 5);
    ctx.fill();
    ctx.fillStyle = power > 0.7 ? '#ff5a3c' : '#ffd23f';
    ctx.fillRect(bx, by, bw * power, 6);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('POWER', human.x, by - 8);
  }
  // Banner messages (GOAL!, SAVED!, KICK OFF! ...).
  if (state.message.t > 0 && state.message.text) {
    const isGoal = state.message.tone === 'goal';
    ctx.textAlign = 'center';
    if (isGoal) {
      // v2: a soft gold flash behind the GOAL! banner.
      const flash = ctx.createRadialGradient(PITCH_CX, 300, 10, PITCH_CX, 300, 280);
      flash.addColorStop(0, 'rgba(255, 210, 63, 0.38)');
      flash.addColorStop(1, 'rgba(255, 210, 63, 0)');
      ctx.fillStyle = flash;
      ctx.fillRect(PITCH_CX - 290, 10, 580, 580);
      const pulse = 1 + Math.sin(now * 10) * 0.04;
      // v4: a golden goal gets its own banner — the ending is the story.
      const bigText = state.goldenGoal ? 'GOLDEN GOAL!' : 'GOAL!';
      const bigSize = state.goldenGoal ? 64 : 84;
      ctx.save();
      ctx.translate(PITCH_CX, 300);
      ctx.scale(pulse, pulse);
      ctx.font = `bold ${bigSize}px Arial, sans-serif`;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillText(bigText, 4, 6);
      ctx.fillStyle = '#ffd23f';
      ctx.fillText(bigText, 0, 0);
      ctx.restore();
      // v3: name the scorer under the banner — only during a real goal
      // celebration; the golden-goal announcement has no scorer yet.
      if (state.phase === PHASE_GOAL) {
        const scorer = state.goalScorerPlayer;
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 26px Arial, sans-serif';
        ctx.fillText(
          scorer ? `${scorer.name}  •  ${TEAMS[state.goalScorer].name}` : TEAMS[state.goalScorer].name,
          PITCH_CX,
          352,
        );
        ctx.font = 'bold 22px Arial, sans-serif';
        ctx.fillText(`${state.score.home}  —  ${state.score.away}`, PITCH_CX, 386);
        // v4: assist credit under the score, when the goal was set up.
        if (state.goalAssist) {
          ctx.fillStyle = '#ffe9a8';
          ctx.font = 'bold 18px Arial, sans-serif';
          ctx.fillText(`ASSIST — ${state.goalAssist.name}`, PITCH_CX, 416);
        }
      }
    } else {
      ctx.font = 'bold 40px Arial, sans-serif';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillText(state.message.text, PITCH_CX + 3, 303);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(state.message.text, PITCH_CX, 300);
    }
  }
}

function drawTitle(ctx, state, now) {
  ctx.fillStyle = 'rgba(20, 10, 40, 0.62)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23f';
  ctx.font = 'bold 78px Arial, sans-serif';
  ctx.fillText('SUNSET SHOWDOWN', CANVAS_W / 2, 250);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px Arial, sans-serif';
  ctx.fillText('3 v 3  •  Ember Foxes  vs  Harbor Gulls', CANVAS_W / 2, 300);
  ctx.font = '18px Arial, sans-serif';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillText('First to 3 goals — or the most goals at 90:00. Tied? Golden goal decides it.', CANVAS_W / 2, 336);
  ctx.fillStyle = 'rgba(16, 14, 34, 0.9)';
  roundRect(ctx, CANVAS_W / 2 - 330, 372, 660, 108, 12);
  ctx.fill();
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '17px Arial, sans-serif';
  ctx.fillText('WASD / arrows — move      SPACE (hold) — charge & shoot', CANVAS_W / 2, 404);
  ctx.fillText('X or mouse click — pass to a teammate      SHIFT — sprint (drains stamina)', CANVAS_W / 2, 432);
  ctx.fillText('Tackle by running into the carrier  •  Keepers dive at hard shots', CANVAS_W / 2, 460);
  // v3: difficulty select — three pills, 1 / 2 / 3 or arrow keys.
  const totalW = DIFF_PILLS.w * 3 + DIFF_PILLS.gap * 2;
  let pillX = CANVAS_W / 2 - totalW / 2;
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.textAlign = 'center';
  DIFFICULTY_KEYS.forEach((key, i) => {
    const selected = state.difficulty === key;
    ctx.fillStyle = selected ? '#ffd23f' : 'rgba(16, 14, 34, 0.9)';
    roundRect(ctx, pillX, DIFF_PILLS.y, DIFF_PILLS.w, DIFF_PILLS.h, 10);
    ctx.fill();
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = selected ? '#1d1830' : '#ffffff';
    ctx.fillText(`${i + 1}  ${DIFFICULTIES[key].label}`, pillX + DIFF_PILLS.w / 2, DIFF_PILLS.y + 28);
    pillX += DIFF_PILLS.w + DIFF_PILLS.gap;
  });
  if (Math.sin(now * 4) > -0.2) {
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 24px Arial, sans-serif';
    ctx.fillText('PRESS ENTER OR CLICK TO KICK OFF', CANVAS_W / 2, 584);
  }
}

function drawFulltime(ctx, state) {
  ctx.fillStyle = 'rgba(20, 10, 40, 0.66)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23f';
  ctx.font = 'bold 64px Arial, sans-serif';
  ctx.fillText('FULL TIME', CANVAS_W / 2, 240);
  let result = 'DRAW';
  let color = '#ffffff';
  if (state.winner === 'home') {
    result = 'EMBER FOXES WIN!';
    color = TEAMS.home.shirt;
  } else if (state.winner === 'away') {
    result = 'HARBOR GULLS WIN';
    color = TEAMS.away.shirt;
  }
  ctx.fillStyle = color;
  ctx.font = 'bold 40px Arial, sans-serif';
  ctx.fillText(result, CANVAS_W / 2, 306);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px Arial, sans-serif';
  ctx.fillText(`${state.score.home}  —  ${state.score.away}`, CANVAS_W / 2, 376);
  ctx.font = '18px Arial, sans-serif';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillText(`Shots  FOX ${state.stats.homeShots} — ${state.stats.awayShots} GULL     Passes  FOX ${state.stats.homePasses} — ${state.stats.awayPasses} GULL`, CANVAS_W / 2, 424);
  // v4: a golden-goal win is named as one on the result screen.
  if (state.goldenGoal) {
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillText('— GOLDEN GOAL —', CANVAS_W / 2, 340);
  }
  // v3: possession on the stats screen, like the "full match stats"
  // entries advertise.
  const possTotal = state.stats.homePossession + state.stats.awayPossession;
  const homePoss = possTotal > 0 ? Math.round((state.stats.homePossession / possTotal) * 100) : 50;
  ctx.fillText(`Possession  FOX ${homePoss}% — ${100 - homePoss}% GULL`, CANVAS_W / 2, 456);
  ctx.fillStyle = '#ffd23f';
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillText('PRESS R OR CLICK — PLAY AGAIN', CANVAS_W / 2, 500);
}

/** Draw the whole game for the current state. `now` is seconds. */
export function drawGame(ctx, state, now) {
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.save();
  // v4: screen shake — a small deterministic offset while the shake
  // counter runs (goals/saves only, never on ordinary play). The offset
  // is a function of `now`, so staged screenshots replay identically.
  const juice = state.juice;
  if (juice.shakeT > 0) {
    const k = Math.min(1, juice.shakeT * 5);
    ctx.translate(
      Math.sin(now * 127.3) * juice.shakeMag * k,
      Math.cos(now * 113.7) * juice.shakeMag * k,
    );
  }
  drawSky(ctx, now);
  drawFloodlights(ctx);
  drawStands(ctx, state, now);
  drawPitch(ctx);
  drawGoals(ctx);
  const human = controlledPlayer(state);
  const ordered = [...state.players].sort((a, b) => a.y - b.y);
  for (const p of ordered) drawPlayer(ctx, p, p === human && state.phase === PHASE_PLAY, now, state);
  drawBall(ctx, state);
  // v4: generic particles (dust at a kick, sparks off a parry).
  for (const f of state.fx) {
    ctx.globalAlpha = Math.max(0, f.t / f.dur);
    ctx.fillStyle = f.color;
    ctx.fillRect(f.x - f.r / 2, f.y - f.r / 2, f.r, f.r);
  }
  ctx.globalAlpha = 1;
  // v3: goal confetti rains over the pitch during the celebration.
  if (state.phase === PHASE_GOAL) {
    for (const c of state.confetti) {
      ctx.fillStyle = c.color;
      ctx.fillRect(c.x - c.r / 2, c.y - c.r / 2, c.r, c.r * 1.4);
    }
  }
  drawScoreboard(ctx, state);
  drawHud(ctx, state, now);
  ctx.restore();
  // v4: goal/save flash — a full-frame wash that fades with the counter.
  if (juice.flashT > 0) {
    ctx.fillStyle = juice.flashColor;
    ctx.globalAlpha = 0.22 * (juice.flashT / juice.flashDur);
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.globalAlpha = 1;
  }
  if (state.phase === PHASE_TITLE) drawTitle(ctx, state, now);
  if (state.phase === PHASE_FULLTIME) drawFulltime(ctx, state);
}
