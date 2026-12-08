// Sunset Showdown — boot and fixed-step loop.
//
// The game runs on a fixed 1/60 s step so a match replays exactly.
// ?shot=cover|action|goal|final stages one frozen frame for the
// screenshots; ?paused=1 hands the engine to the test driver instead
// of running it. window.__game is the debug handle tests use.
import { CANVAS_H, CANVAS_W } from './config.js';
import { PHASE_TITLE, createMatch } from './state.js';
import { step } from './engine.js';
import { attachInput, blankInput, readStepInput } from './input.js';
import { draw } from './render.js';
import { applyShot } from './shots.js';

const DT = 1 / 60;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

let state = createMatch('normal');
attachInput(canvas);

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const paused = params.get('paused') === '1';

let lastInput = blankInput();
let lastMouse = { x: 640, y: 410 };

function renderFrame(nowSec) {
  draw(ctx, state, nowSec, lastMouse);
}

function stepOnce(input) {
  step(state, input, DT);
  lastMouse = input.mouse || lastMouse;
}

window.__game = {
  get state() {
    return state;
  },
  step(n, inputFn) {
    const count = n || 1;
    for (let i = 0; i < count; i++) {
      stepOnce(inputFn ? inputFn(i) : blankInput());
    }
    return state;
  },
  draw() {
    renderFrame(performance.now() / 1000);
    return true;
  },
  blankInput,
  newMatch(difficulty) {
    state = createMatch(difficulty || 'normal');
    return state;
  },
};

if (shotName) {
  applyShot(state, shotName);
  renderFrame(1.5);
  window.__shotReady = true;
} else if (paused) {
  renderFrame(0);
  window.__shotReady = true;
} else {
  let last = performance.now();
  let acc = 0;
  renderFrame(0);
  const frame = (now) => {
    acc += Math.min(0.25, (now - last) / 1000);
    last = now;
    let n = 0;
    while (acc >= DT && n < 5) {
      const input = readStepInput();
      stepOnce(input);
      lastInput = input;
      acc -= DT;
      n++;
    }
    if (n === 5) acc = 0;
    renderFrame(now / 1000);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
