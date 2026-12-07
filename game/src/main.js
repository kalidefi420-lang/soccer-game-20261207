// Sunset Showdown — boot and the game loop. One job: open the canvas,
// run the match at a fixed step, draw every frame, and expose the
// window.__game handle the play-test drives. With ?shot=cover|action|
// goal|final it stages that moment through the real engine instead and
// draws it once, then raises window.__shotReady for the screenshot tool.
import { CANVAS_H, CANVAS_W, DIFFICULTIES, DIFFICULTY_KEYS, DIFF_PILLS } from './config.js';
import {
  PHASE_FULLTIME,
  PHASE_GOAL,
  PHASE_PLAY,
  PHASE_TITLE,
  createMatch,
  startMatch,
} from './state.js';
import { stepMatch } from './engine.js';
import { blankStepInput, createInput, readStepInput } from './input.js';
import { drawGame } from './render.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const STEP = 1 / 60;

const canvas = document.getElementById('game');
canvas.width = CANVAS_W;
canvas.height = CANVAS_H;

const ctx = canvas.getContext('2d');
const audio = createAudio();
const params = new URLSearchParams(window.location.search);
const seed = Number(params.get('seed') || 7) || 7;

let state = createMatch(seed);
let lastNow = performance.now() / 1000;
let accumulator = 0;

const input = createInput(canvas, {
  onKeyDown(code) {
    audio.unlock();
    if (state.phase === PHASE_TITLE) {
      // v3: difficulty select on the title screen.
      const diff = difficultyFromKey(code);
      if (diff) {
        state.difficulty = diff;
        return;
      }
      if (code === 'ArrowLeft') {
        cycleDifficulty(-1);
        return;
      }
      if (code === 'ArrowRight') {
        cycleDifficulty(1);
        return;
      }
      if (code === 'Enter') {
        startMatch(state);
        audio.whistle(false);
      }
    } else if (code === 'KeyR' && state.phase === PHASE_FULLTIME) {
      restartMatch();
    }
  },
  onKeyUp() {},
  onClick(x, y) {
    audio.unlock();
    if (state.phase === PHASE_TITLE) {
      // v3: a click on a difficulty pill picks it; anywhere else kicks off.
      const pill = difficultyPillAt(x, y);
      if (pill) {
        state.difficulty = pill;
        return;
      }
      startMatch(state);
      audio.whistle(false);
    } else if (state.phase === PHASE_FULLTIME) {
      restartMatch();
    }
  },
});

/** v3: restart for another match, keeping the chosen difficulty. */
function restartMatch() {
  const diff = state.difficulty;
  state = createMatch(seed);
  state.difficulty = diff;
  startMatch(state);
}

function difficultyFromKey(code) {
  if (code === 'Digit1' || code === 'Numpad1') return 'easy';
  if (code === 'Digit2' || code === 'Numpad2') return 'normal';
  if (code === 'Digit3' || code === 'Numpad3') return 'hard';
  return null;
}

/** v3: shift the title-screen difficulty one step left/right. */
function cycleDifficulty(dir) {
  const i = DIFFICULTY_KEYS.indexOf(state.difficulty);
  const next = (i + dir + DIFFICULTY_KEYS.length) % DIFFICULTY_KEYS.length;
  state.difficulty = DIFFICULTY_KEYS[next];
}

/** v3: which difficulty pill (if any) a canvas point hits. */
function difficultyPillAt(x, y) {
  const totalW = DIFF_PILLS.w * 3 + DIFF_PILLS.gap * 2;
  let pillX = CANVAS_W / 2 - totalW / 2;
  for (const key of DIFFICULTY_KEYS) {
    if (x >= pillX && x <= pillX + DIFF_PILLS.w && y >= DIFF_PILLS.y && y <= DIFF_PILLS.y + DIFF_PILLS.h) return key;
    pillX += DIFF_PILLS.w + DIFF_PILLS.gap;
  }
  return null;
}

/** One fixed step of the live game, from the real keyboard/mouse state. */
function liveStep(dt) {
  if (state.phase === PHASE_PLAY || state.phase === PHASE_GOAL) {
    stepMatch(state, readStepInput(input), dt, audio);
  } else {
    // Title and full-time still tick the crowd and the clock display.
    stepMatch(state, blankStepInput(), dt, null);
  }
}

function frame(nowMs) {
  const now = nowMs / 1000;
  let dt = now - lastNow;
  lastNow = now;
  if (dt > 0.25) dt = 0.25; // a stalled tab must not fast-forward the match
  accumulator += dt;
  while (accumulator >= STEP) {
    liveStep(STEP);
    accumulator -= STEP;
  }
  drawGame(ctx, state, now);
  requestAnimationFrame(frame);
}

// --- screenshot staging: run the real engine to the moment, draw once ---
const shotName = params.get('shot');
if (shotName) {
  state = stageShot(shotName, seed);
  drawGame(ctx, state, 3.2);
  window.__shotReady = true;
} else if (params.get('paused')) {
  // Play-test mode: no live loop; the test drives the engine step by step
  // through window.__game, so nothing advances behind its back.
  drawGame(ctx, state, 3.2);
  window.__shotReady = true;
} else {
  window.__shotReady = false;
  requestAnimationFrame(frame);
}

// --- the handle the play-test drives (and nothing else uses) ---
window.__game = {
  get state() {
    return state;
  },
  screen() {
    return state.phase;
  },
  start() {
    startMatch(state);
  },
  restart() {
    restartMatch();
  },
  setClock(seconds) {
    state.timeLeft = seconds;
  },
  score() {
    return { ...state.score };
  },
  /** Dispatch a real key event, so the input path is exercised for real. */
  key(code, down) {
    window.dispatchEvent(
      new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }),
    );
  },
  /** Hold a key for `ms` milliseconds, then release it. */
  async holdKey(code, ms) {
    this.key(code, true);
    await new Promise((r) => setTimeout(r, ms));
    this.key(code, false);
  },
  /** The live step input the engine is reading right now. */
  liveInput() {
    return readStepInput(input);
  },
  /** One manual engine step with a caller-built input (staging/tests). */
  step(stepInput, dt = STEP) {
    stepMatch(state, stepInput, dt, audio);
  },
  blankInput() {
    return blankStepInput();
  },
};
