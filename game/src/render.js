// Sunset Showdown — rendering.
//
// One canvas, painted in code: sunset sky, stands, marked pitch,
// players, ball, scoreboard, banners and overlays. Nothing is loaded
// from anywhere — every pixel is drawn from the state. The focal
// triangle of every frame is the ball, the shooter and the keeper.
import {
  BOX_DEPTH,
  BOX_HALF,
  CANVAS_H,
  CANVAS_W,
  CENTER_R,
  DIFFICULTIES,
  GOAL_HALF,
  NET_DEPTH,
  PITCH,
  PITCH_BOTTOM,
  PITCH_CX,
  PITCH_CY,
  PITCH_LEFT,
  PITCH_RIGHT,
  PITCH_TOP,
  SIX_DEPTH,
  SIX_HALF,
  SPOT_DIST,
  clockText,
  dist,
  makeRng,
} from './config.js';
import {
  PHASE_CELEBRATE,
  PHASE_FULLTIME,
  PHASE_HALFTIME,
  PHASE_PLAY,
  PHASE_TITLE,
  goalX,
} from './state.js';
import { SUB_PILL, TITLE_PILLS } from './engine.js';

// The crowd is one fixed, seeded scatter so it never flickers.
const crowdRng = makeRng(99);
const CROWD_COLORS = ['#8f6f96', '#6f819e', '#9c7a68', '#6d9484', '#a08c5f', '#7d6f9e'];
const CROWD_DOTS = [];
for (let row = 0; row < 3; row++) {
  for (let i = 0; i < 96; i++) {
    CROWD_DOTS.push({
      x: 30 + i * 12.6 + crowdRng() * 6,
      y: 144 + row * 7 + crowdRng() * 3,
      r: 2 + crowdRng() * 2.2,
      color: CROWD_COLORS[Math.floor(crowdRng() * CROWD_COLORS.length)],
      arm: crowdRng() < 0.34,
      phase: crowdRng() * Math.PI * 2,
    });
  }
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, size, color, align, weight) {
  ctx.fillStyle = color;
  ctx.font = `${weight || 'bold'} ${size}px Arial, sans-serif`;
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function drawSky(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, 0, 165);
  g.addColorStop(0, '#2a1650');
  g.addColorStop(0.55, '#7a2d6d');
  g.addColorStop(1, '#ff8c42');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CANVAS_W, 165);
  // Low sun, top right, with a soft glow.
  const glow = ctx.createRadialGradient(1080, 58, 6, 1080, 58, 90);
  glow.addColorStop(0, 'rgba(255, 236, 170, 0.9)');
  glow.addColorStop(1, 'rgba(255, 236, 170, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(980, -40, 200, 200);
  ctx.fillStyle = '#ffedb0';
  ctx.beginPath();
  ctx.arc(1080, 58, 32, 0, Math.PI * 2);
  ctx.fill();
  // Clouds drift slowly.
  ctx.fillStyle = 'rgba(255, 190, 160, 0.35)';
  for (let i = 0; i < 3; i++) {
    const cx = 180 + i * 340 + Math.sin(t * 0.05 + i) * 12;
    ctx.beginPath();
    ctx.ellipse(cx, 34 + i * 12, 90, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Floodlight pylons.
  for (const fx of [110, 1170]) {
    ctx.fillStyle = '#1c1440';
    ctx.fillRect(fx - 4, 0, 8, 92);
    ctx.fillStyle = '#ffe9a8';
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.arc(fx + k * 14, 8, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    const beam = ctx.createLinearGradient(0, 12, 0, 165);
    beam.addColorStop(0, 'rgba(255, 233, 168, 0.20)');
    beam.addColorStop(1, 'rgba(255, 233, 168, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(fx - 20, 12);
    ctx.lineTo(fx + 20, 12);
    ctx.lineTo(fx + 90, 165);
    ctx.lineTo(fx - 90, 165);
    ctx.closePath();
    ctx.fill();
  }
}

function drawCrowd(ctx, state, t) {
  ctx.fillStyle = '#171233';
  ctx.fillRect(0, 138, CANVAS_W, 27);
  const bounce = state.crowd * 2.5;
  for (const d of CROWD_DOTS) {
    const bob = Math.sin(t * 3 + d.phase) * bounce;
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(d.x, d.y + bob, d.r, 0, Math.PI * 2);
    ctx.fill();
    if (d.arm && state.crowd > 0.62) {
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y + bob - d.r);
      ctx.lineTo(d.x + 2, d.y + bob - d.r - 6);
      ctx.stroke();
    }
  }
  // Header labels sit on solid dark pills so the crowd never touches them.
  ctx.fillStyle = 'rgba(12, 10, 32, 0.85)';
  rr(ctx, 14, 66, 218, 26, 13);
  ctx.fill();
  rr(ctx, CANVAS_W - 232, 66, 218, 26, 13);
  ctx.fill();
  text(ctx, 'SUNSET PARK  •  3 v 3', 123, 80, 15, '#ffffff', 'center');
  text(ctx, 'FOXES  vs  GULLS', CANVAS_W - 123, 80, 15, '#ffffff', 'center');
}

function drawScoreboard(ctx, state) {
  const x = 440;
  const y = 8;
  const w = 400;
  const h = 98;
  ctx.fillStyle = '#141233';
  rr(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = '#e8b64a';
  ctx.lineWidth = 2;
  rr(ctx, x, y, w, h, 12);
  ctx.stroke();
  text(ctx, 'FOX', x + 52, y + 24, 20, '#f5821f', 'center');
  text(ctx, 'GULL', x + w - 52, y + 24, 20, '#17a398', 'center');
  text(ctx, `${state.score.home} : ${state.score.away}`, x + w / 2, y + 28, 34, '#ffffff', 'center');
  const clock = state.goldenGoal ? 'GG' : clockText(state.timeLeft);
  const clockColor = state.final30 && !state.goldenGoal ? '#ff5d5d' : '#ffd94a';
  text(ctx, clock, x + w / 2, y + 62, 22, clockColor, 'center');
  text(ctx, `FIRST TO ${state.firstTo}`, x + 52, y + 62, 12, '#b9b4d8', 'center');
  text(
    ctx,
    state.goldenGoal ? 'NEXT GOAL WINS' : "90' MATCH",
    x + w - 52,
    y + 62,
    12,
    '#b9b4d8',
    'center',
  );
  // Momentum bar: orange vs teal split, display only.
  const barX = x + 14;
  const barY = y + 82;
  const barW = w - 28;
  ctx.fillStyle = '#17a398';
  rr(ctx, barX, barY, barW, 8, 4);
  ctx.fill();
  ctx.fillStyle = '#f5821f';
  rr(ctx, barX, barY, barW * state.momentum, 8, 4);
  ctx.fill();
  text(ctx, 'MOMENTUM', barX + 2, barY - 8, 9, '#b9b4d8', 'left');
  const foxPct = Math.round(state.momentum * 100);
  text(ctx, `${foxPct}% FOX`, barX + barW - 2, barY - 8, 9, '#b9b4d8', 'right');
  // Combo pips: gold diamonds along the bottom edge when a chain is live.
  const drawPips = (count, fromX, dir) => {
    for (let i = 0; i < Math.min(count, 4); i++) {
      const px = fromX + dir * i * 14;
      ctx.fillStyle = '#ffd94a';
      ctx.beginPath();
      ctx.moveTo(px, barY + 14);
      ctx.lineTo(px + 5, barY + 19);
      ctx.lineTo(px, barY + 24);
      ctx.lineTo(px - 5, barY + 19);
      ctx.closePath();
      ctx.fill();
    }
  };
  if (state.combo.home >= 2) drawPips(state.combo.home, barX + 6, 1);
  if (state.combo.away >= 2) drawPips(state.combo.away, barX + barW - 6, -1);
  // Difficulty badge.
  const badge = `DIFFICULTY: ${DIFFICULTIES[state.difficulty].label}`;
  ctx.fillStyle = '#141233';
  rr(ctx, x + 110, 112, 180, 24, 12);
  ctx.fill();
  ctx.strokeStyle = '#e8b64a';
  ctx.lineWidth = 1.5;
  rr(ctx, x + 110, 112, 180, 24, 12);
  ctx.stroke();
  text(ctx, badge, x + 200, 125, 13, '#ffd94a', 'center');
}

function drawPitch(ctx) {
  // Mowing stripes.
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#3da35d' : '#359653';
    ctx.fillRect(PITCH.x + (i * PITCH.w) / 10, PITCH.y, PITCH.w / 10, PITCH.h);
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 3;
  ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
  // Halfway line, centre circle and spot.
  ctx.beginPath();
  ctx.moveTo(PITCH_CX, PITCH.y);
  ctx.lineTo(PITCH_CX, PITCH.y + PITCH.h);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(PITCH_CX, PITCH_CY, CENTER_R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(PITCH_CX, PITCH_CY, 4, 0, Math.PI * 2);
  ctx.fill();
  // Boxes, six-yard boxes, spots, corner arcs — both ends.
  for (const side of [-1, 1]) {
    const gx = side < 0 ? PITCH_LEFT : PITCH_RIGHT;
    const bx = side < 0 ? PITCH_LEFT : PITCH_RIGHT - BOX_DEPTH;
    ctx.strokeRect(bx, PITCH_CY - BOX_HALF, BOX_DEPTH, BOX_HALF * 2);
    const sx = side < 0 ? PITCH_LEFT : PITCH_RIGHT - SIX_DEPTH;
    ctx.strokeRect(sx, PITCH_CY - SIX_HALF, SIX_DEPTH, SIX_HALF * 2);
    const px = side < 0 ? PITCH_LEFT + SPOT_DIST : PITCH_RIGHT - SPOT_DIST;
    ctx.beginPath();
    ctx.arc(px, PITCH_CY, 4, 0, Math.PI * 2);
    ctx.fill();
    for (const cy of [PITCH_TOP, PITCH_BOTTOM]) {
      ctx.beginPath();
      ctx.arc(gx, cy, 18, side < 0 ? 0 : Math.PI / 2, side < 0 ? Math.PI / 2 : Math.PI);
      ctx.stroke();
    }
  }
}

function drawGoals(ctx) {
  for (const side of [-1, 1]) {
    const mouthX = side < 0 ? PITCH_LEFT : PITCH_RIGHT;
    const netX0 = side < 0 ? PITCH_LEFT - NET_DEPTH : PITCH_RIGHT;
    const netX1 = side < 0 ? PITCH_LEFT : PITCH_RIGHT + NET_DEPTH;
    // Net: pale cords on a dark backing.
    ctx.fillStyle = 'rgba(20, 18, 51, 0.55)';
    ctx.fillRect(Math.min(netX0, netX1), PITCH_CY - GOAL_HALF, NET_DEPTH, GOAL_HALF * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const nx = netX0 + ((netX1 - netX0) * i) / 4;
      ctx.beginPath();
      ctx.moveTo(nx, PITCH_CY - GOAL_HALF);
      ctx.lineTo(nx, PITCH_CY + GOAL_HALF);
      ctx.stroke();
    }
    for (let i = 0; i <= 6; i++) {
      const ny = PITCH_CY - GOAL_HALF + ((GOAL_HALF * 2 * i) / 6);
      ctx.beginPath();
      ctx.moveTo(Math.min(netX0, netX1), ny);
      ctx.lineTo(Math.max(netX0, netX1), ny);
      ctx.stroke();
    }
    // Diagonal cords.
    ctx.beginPath();
    ctx.moveTo(Math.min(netX0, netX1), PITCH_CY - GOAL_HALF);
    ctx.lineTo(Math.max(netX0, netX1), PITCH_CY + GOAL_HALF);
    ctx.moveTo(Math.min(netX0, netX1), PITCH_CY + GOAL_HALF);
    ctx.lineTo(Math.max(netX0, netX1), PITCH_CY - GOAL_HALF);
    ctx.stroke();
    // Back frame, heavier.
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(Math.min(netX0, netX1), PITCH_CY - GOAL_HALF, NET_DEPTH, GOAL_HALF * 2);
    // Posts.
    ctx.fillStyle = '#ffffff';
    for (const py of [PITCH_CY - GOAL_HALF, PITCH_CY + GOAL_HALF]) {
      ctx.beginPath();
      ctx.arc(mouthX, py, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawPlayer(ctx, state, p) {
  const team = p.team === 'home'
    ? { color: '#f5821f', dark: '#c85a0a', light: '#ffb066' }
    : { color: '#17a398', dark: '#0d6e68', light: '#5ed6cb' };
  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 16, 20, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  const controlled = state.control === p;
  // Gold ring + name tag on the controlled player.
  if (controlled && state.phase !== PHASE_TITLE) {
    ctx.strokeStyle = '#ffd94a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(12, 10, 32, 0.85)';
    const tw = ctx.measureText(p.name).width + 14;
    rr(ctx, p.x - tw / 2, p.y - 52, tw, 18, 9);
    ctx.fill();
    text(ctx, p.name, p.x, p.y - 42, 12, '#ffd94a', 'center');
  }
  if (p.diving) {
    // Horizontal dive, gloves leading toward the dive target.
    const a = Math.atan2(p.diveY - p.y, p.diveX - p.x);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(a);
    ctx.fillStyle = team.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, 32, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = team.dark;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 32, 13, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(28, -6, 5, 0, Math.PI * 2);
    ctx.arc(28, 6, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(p.num), -4, 0);
    ctx.restore();
    return;
  }
  // Wind-up lean: the body tips back as the power meter fills.
  const leanX = Math.cos(p.facing) * -p.lean * 14;
  const leanY = Math.sin(p.facing) * -p.lean * 14;
  const bx = p.x + leanX;
  const by = p.y + leanY;
  // Boots.
  ctx.fillStyle = '#22202e';
  ctx.beginPath();
  ctx.ellipse(p.x - 8, p.y + 20, 7, 4, 0, 0, Math.PI * 2);
  ctx.ellipse(p.x + 8, p.y + 20, 7, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  // Body: kit disc with trim ring and chest stripe.
  ctx.fillStyle = team.color;
  ctx.beginPath();
  ctx.arc(bx, by, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = team.dark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(bx, by, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = team.light;
  ctx.fillRect(bx - 22, by - 3, 44, 6);
  // Number.
  text(ctx, String(p.num), bx, by + 1, 20, '#ffffff', 'center');
  // Facing tick.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(bx + Math.cos(p.facing) * 22, by + Math.sin(p.facing) * 22);
  ctx.lineTo(bx + Math.cos(p.facing) * 29, by + Math.sin(p.facing) * 29);
  ctx.stroke();
  // Head with hair; keepers wear a white headband.
  const hx = bx;
  const hy = by - 17;
  ctx.fillStyle = '#f2c89b';
  ctx.beginPath();
  ctx.arc(hx, hy, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2e2118';
  ctx.beginPath();
  ctx.arc(hx, hy - 2, 8, Math.PI, 0);
  ctx.fill();
  if (p.role === 'keeper') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(hx - 8, hy - 4, 16, 3);
  }
  if (p.armsUp) {
    ctx.strokeStyle = '#f2c89b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(bx - 14, by - 12);
    ctx.lineTo(bx - 22, by - 34);
    ctx.moveTo(bx + 14, by - 12);
    ctx.lineTo(bx + 22, by - 34);
    ctx.stroke();
  }
}

function drawBall(ctx, state) {
  const b = state.ball;
  // Trail: fading dots, gold for a Thunder Shot.
  for (let i = 0; i < b.trail.length; i++) {
    const tp = b.trail[i];
    const a = (i / b.trail.length) * 0.45;
    ctx.fillStyle = b.thunder
      ? `rgba(255, 217, 74, ${a})`
      : `rgba(255, 255, 255, ${a})`;
    ctx.beginPath();
    ctx.arc(tp.x, tp.y - (tp.z || 0) * 0.55, 3 + (i / b.trail.length) * 5, 0, Math.PI * 2);
    ctx.fill();
  }
  const speed = Math.hypot(b.vx, b.vy);
  const stretch = speed > 500 ? 1 + Math.min(0.25, speed / 4000) : 1;
  const ang = speed > 40 ? Math.atan2(b.vy, b.vx) : 0;
  // Shadow grows smaller as the ball rises.
  const shScale = 1 - Math.min(0.5, (b.z || 0) / 90);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.beginPath();
  ctx.ellipse(b.x, b.y + 10, 11 * shScale, 4 * shScale, 0, 0, Math.PI * 2);
  ctx.fill();
  const by = b.y - (b.z || 0) * 0.55;
  ctx.save();
  ctx.translate(b.x, by);
  ctx.rotate(ang);
  ctx.scale(stretch, 1 / Math.sqrt(stretch));
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#22202e';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#22202e';
  ctx.beginPath();
  ctx.arc(0, 0, 3.4, 0, Math.PI * 2);
  ctx.arc(-7, -4, 2.4, 0, Math.PI * 2);
  ctx.arc(7, 5, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.beginPath();
  ctx.arc(-4, -5, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawAim(ctx, state, mouse) {
  const c = state.charge;
  if (!c) return;
  const shooter = c.shooter;
  const gx = goalX(state, shooter.team);
  const ax = c.aimX !== null && c.aimX !== undefined ? c.aimX : gx;
  const ay = c.aimY !== null && c.aimY !== undefined ? c.aimY : PITCH_CY;
  // A wound-up shot always shows its line: the shooter is committed
  // and the line is the aim. (It used to hide until the mouse neared
  // the goal, which left a Thunder Shot wind-up with no visible aim,
  // power, or curl at all.)
  // Dashed shot line; it curves when curl is applied.
  ctx.strokeStyle = 'rgba(255, 217, 74, 0.85)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 7]);
  ctx.beginPath();
  ctx.moveTo(shooter.x, shooter.y);
  if (Math.abs(c.curl) > 0.05) {
    const mx = (shooter.x + ax) / 2;
    const my = (shooter.y + ay) / 2;
    const dx = ax - shooter.x;
    const dy = ay - shooter.y;
    const len = Math.hypot(dx, dy) || 1;
    const cx = mx + (-dy / len) * c.curl * 70;
    const cy = my + (dx / len) * c.curl * 70;
    ctx.quadraticCurveTo(cx, cy, ax, ay);
  } else {
    ctx.lineTo(ax, ay);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // Reticle at the aim point.
  ctx.strokeStyle = '#ffd94a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(ax, ay, 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ax - 20, ay);
  ctx.lineTo(ax - 8, ay);
  ctx.moveTo(ax + 8, ay);
  ctx.lineTo(ax + 20, ay);
  ctx.moveTo(ax, ay - 20);
  ctx.lineTo(ax, ay - 8);
  ctx.moveTo(ax, ay + 8);
  ctx.lineTo(ax, ay + 20);
  ctx.stroke();
  // Power meter above the shooter, with a curl indicator.
  const pw = 76;
  const px = shooter.x - pw / 2;
  const py = shooter.y - 68;
  text(ctx, 'POWER', shooter.x, py - 10, 11, '#ffffff', 'center');
  ctx.fillStyle = 'rgba(12, 10, 32, 0.85)';
  rr(ctx, px - 2, py - 2, pw + 4, 12, 6);
  ctx.fill();
  const fill = c.power >= 0.7 ? '#ff5d5d' : c.power >= 0.4 ? '#ffd94a' : '#7dd956';
  ctx.fillStyle = fill;
  rr(ctx, px, py, pw * c.power, 8, 4);
  ctx.fill();
  if (Math.abs(c.curl) > 0.05) {
    // Left of the power bar, clear of the name tag that sits above
    // the shooter — the bar's own row would collide with it.
    text(ctx, c.curl < 0 ? '◀ CURL' : 'CURL ▶', shooter.x - pw / 2 - 8, py + 4, 11, '#ffd94a', 'right');
  }
  if (state.combo[shooter.team] >= 2) {
    text(ctx, 'THUNDER SHOT!', shooter.x, py - 26, 13, '#ffd94a', 'center');
  }
}

function drawHUD(ctx, state) {
  // Sprint bar, bottom left.
  const p = state.control;
  const stamina = p ? p.stamina / 100 : 1;
  ctx.fillStyle = 'rgba(12, 10, 32, 0.85)';
  rr(ctx, 24, 682, 200, 22, 11);
  ctx.fill();
  text(ctx, 'SPRINT', 44, 694, 12, '#ffffff', 'left');
  ctx.fillStyle = '#2a2450';
  rr(ctx, 92, 689, 116, 8, 4);
  ctx.fill();
  ctx.fillStyle = stamina > 0.25 ? '#ffd94a' : '#ff5d5d';
  rr(ctx, 92, 689, 116 * stamina, 8, 4);
  ctx.fill();
  // Commentary ticker, bottom centre.
  const line = state.ticker[state.ticker.length - 1];
  if (line) {
    ctx.font = 'bold 14px Arial, sans-serif';
    const w = ctx.measureText(line.text).width + 28;
    ctx.fillStyle = 'rgba(12, 10, 32, 0.85)';
    rr(ctx, 640 - w / 2, 682, w, 22, 11);
    ctx.fill();
    ctx.strokeStyle = '#e8b64a';
    ctx.lineWidth = 1.5;
    rr(ctx, 640 - w / 2, 682, w, 22, 11);
    ctx.stroke();
    text(ctx, line.text, 640, 694, 14, '#ffe9a8', 'center');
  }
  // Controls hint, bottom right — hidden while a ticker line is up,
  // because the ticker pill is centred and the two overlap.
  if (!line) {
    text(
      ctx,
      'WASD move  •  SPACE hold to shoot  •  X / click pass  •  SHIFT sprint  •  B sub',
      1256,
      694,
      13,
      '#cfc9ea',
      'right',
    );
  }
}

function drawBanner(ctx, state) {
  const b = state.banner;
  if (!b) return;
  const colors = {
    goal: '#ffd94a',
    golden: '#ffd94a',
    foul: '#ff6b5e',
    final30: '#ff9a3c',
    half: '#ffffff',
  };
  const color = colors[b.kind] || '#ffd94a';
  // Solid dark pills, above centre so they never cover a player.
  ctx.font = 'bold 64px Arial, sans-serif';
  const w = ctx.measureText(b.text).width + 72;
  ctx.fillStyle = 'rgba(12, 10, 32, 0.92)';
  rr(ctx, 640 - w / 2, 252, w, 84, 16);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  rr(ctx, 640 - w / 2, 252, w, 84, 16);
  ctx.stroke();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 4;
  text(ctx, b.text, 640, 296, 64, color, 'center');
  ctx.shadowOffsetY = 0;
  if (b.sub) {
    ctx.font = 'bold 22px Arial, sans-serif';
    const sw = ctx.measureText(b.sub).width + 44;
    ctx.fillStyle = 'rgba(12, 10, 32, 0.92)';
    rr(ctx, 640 - sw / 2, 348, sw, 40, 12);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    rr(ctx, 640 - sw / 2, 348, sw, 40, 12);
    ctx.stroke();
    text(ctx, b.sub, 640, 369, 22, '#ffffff', 'center');
  }
}

function drawTitle(ctx, state, t) {
  ctx.fillStyle = 'rgba(10, 8, 30, 0.62)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 5;
  text(ctx, 'SUNSET SHOWDOWN', 640, 190, 64, '#ffd94a', 'center');
  ctx.shadowOffsetY = 0;
  text(ctx, '3 v 3  •  EMBER FOXES vs HARBOR GULLS', 640, 248, 22, '#ffffff', 'center');
  text(ctx, 'Pick your difficulty — the keeper reads slower on Easy, faster on Hard.', 640, 282, 15, '#cfc9ea', 'center');
  for (const pill of TITLE_PILLS) {
    const selected = state.difficulty === pill.key;
    ctx.fillStyle = selected ? '#ffd94a' : '#141233';
    rr(ctx, pill.x, pill.y, pill.w, pill.h, 12);
    ctx.fill();
    ctx.strokeStyle = '#e8b64a';
    ctx.lineWidth = 2;
    rr(ctx, pill.x, pill.y, pill.w, pill.h, 12);
    ctx.stroke();
    text(
      ctx,
      DIFFICULTIES[pill.key].label,
      pill.x + pill.w / 2,
      pill.y + pill.h / 2,
      20,
      selected ? '#141233' : '#ffffff',
      'center',
    );
  }
  text(ctx, 'SUB: PIP — press B at half-time for fresh legs', 640, 512, 16, '#ffe9a8', 'center');
  text(ctx, 'WASD / ARROWS move    SPACE hold to shoot — aim with the mouse, A / D to curl', 640, 556, 15, '#ffffff', 'center');
  text(ctx, 'X or CLICK passes    SHIFT sprints    First to 3, or most goals at 90:00', 640, 584, 15, '#ffffff', 'center');
  if (Math.floor(t * 1.6) % 2 === 0) {
    text(ctx, 'PRESS ENTER OR CLICK TO KICK OFF', 640, 648, 20, '#ffd94a', 'center');
  }
}

function drawHalftime(ctx, state, t) {
  ctx.fillStyle = 'rgba(10, 8, 30, 0.62)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  text(ctx, 'HALF TIME', 640, 250, 56, '#ffd94a', 'center');
  text(
    ctx,
    `EMBER FOXES ${state.score.home} — ${state.score.away} HARBOR GULLS`,
    640,
    312,
    28,
    '#ffffff',
    'center',
  );
  text(ctx, 'Teams swap ends for the second half.', 640, 356, 17, '#cfc9ea', 'center');
  if (!state.subUsed.home) {
    ctx.fillStyle = '#ffd94a';
    rr(ctx, SUB_PILL.x, SUB_PILL.y, SUB_PILL.w, SUB_PILL.h, 12);
    ctx.fill();
    ctx.strokeStyle = '#141233';
    ctx.lineWidth = 2;
    rr(ctx, SUB_PILL.x, SUB_PILL.y, SUB_PILL.w, SUB_PILL.h, 12);
    ctx.stroke();
    text(ctx, 'SUB: PIP — FRESH LEGS (B)', 640, SUB_PILL.y + 30, 17, '#141233', 'center');
  } else {
    text(ctx, 'PIP is on — fresh legs for the second half!', 640, SUB_PILL.y + 30, 18, '#ffe9a8', 'center');
  }
  if (Math.floor(t * 1.6) % 2 === 0) {
    text(ctx, 'SECOND HALF STARTS SOON…', 640, 540, 18, '#ffffff', 'center');
  }
}

function drawFulltime(ctx, state, t) {
  ctx.fillStyle = 'rgba(10, 8, 30, 0.66)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  text(ctx, 'FULL TIME', 640, 168, 56, '#ffd94a', 'center');
  const result =
    state.winner === 'draw'
      ? 'A DRAW UNDER THE SUNSET'
      : state.goldenGoal
        ? `${state.winner === 'home' ? 'EMBER FOXES' : 'HARBOR GULLS'} WIN IT IN GOLDEN GOAL!`
        : `${state.winner === 'home' ? 'EMBER FOXES' : 'HARBOR GULLS'} WIN!`;
  text(ctx, result, 640, 224, 26, '#ffffff', 'center');
  text(ctx, `${state.score.home} — ${state.score.away}`, 640, 276, 44, '#ffd94a', 'center');
  const s = state.stats;
  const possTotal = s.possession.home + s.possession.away;
  const possHome = possTotal > 0 ? Math.round((s.possession.home / possTotal) * 100) : 50;
  const rows = [
    ['Shots', `${s.shots.home} — ${s.shots.away}`],
    ['Shots on target', `${s.onTarget.home} — ${s.onTarget.away}`],
    ['Passes', `${s.passes.home} — ${s.passes.away}`],
    ['Possession', `${possHome}% — ${100 - possHome}%`],
    ['Best combo', `×${state.combo.best.home} — ×${state.combo.best.away}`],
    ['Fouls', `${s.fouls.home} — ${s.fouls.away}`],
  ];
  let y = 336;
  for (const [label, value] of rows) {
    text(ctx, label, 480, y, 17, '#cfc9ea', 'left');
    text(ctx, value, 800, y, 17, '#ffffff', 'right');
    y += 30;
  }
  text(ctx, 'FOX — GULL', 640, 320, 12, '#b9b4d8', 'center');
  if (Math.floor(t * 1.6) % 2 === 0) {
    text(ctx, 'PRESS R OR CLICK — PLAY AGAIN', 640, 640, 20, '#ffd94a', 'center');
  }
}

// The main draw. t is seconds since boot, for crowd bounce and blinks.
export function draw(ctx, state, t, mouse) {
  ctx.save();
  // Screen shake: a small time-based offset, never random.
  const shake = state.juice.shake;
  if (shake > 0) {
    ctx.translate(
      Math.sin(t * 91) * shake * 0.6,
      Math.cos(t * 83) * shake * 0.6,
    );
  }
  drawSky(ctx, t);
  drawCrowd(ctx, state, t);
  drawPitch(ctx);
  drawGoals(ctx);
  for (const p of state.players) drawPlayer(ctx, state, p);
  drawBall(ctx, state);
  drawAim(ctx, state, mouse);
  drawScoreboard(ctx, state);
  drawHUD(ctx, state);
  drawBanner(ctx, state);
  if (state.phase === PHASE_TITLE) drawTitle(ctx, state, t);
  if (state.phase === PHASE_HALFTIME) drawHalftime(ctx, state, t);
  if (state.phase === PHASE_FULLTIME) drawFulltime(ctx, state, t);
  // Goal flash washes the frame gold for a beat.
  if (state.juice.flash > 0) {
    ctx.fillStyle = state.juice.flashColor;
    ctx.globalAlpha = state.juice.flash * 0.35;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
