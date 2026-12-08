// Sunset Showdown — input.
//
// Keyboard and mouse, turned into one fresh snapshot per fixed step.
// Held keys are levels; presses, releases and clicks are edges that
// are consumed by exactly one step, so a tap never fires twice and a
// held key never re-fires.
import { unlockAudio } from './audio.js';

const held = new Set();
let edges = {
  shootPressed: false,
  shootReleased: false,
  passPressed: false,
  subPressed: false,
  enterPressed: false,
  restartPressed: false,
  diffKey: null,
  arrowLeft: false,
  arrowRight: false,
};
let mouse = { x: 640, y: 410 };
let mouseMoved = false;
let mouseClicked = false;
let canvasEl = null;

function canvasPos(clientX, clientY) {
  const rect = canvasEl.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * 1280,
    y: ((clientY - rect.top) / rect.height) * 720,
  };
}

function keyName(e) {
  return e.code;
}

export function attachInput(canvas) {
  canvasEl = canvas;
  window.addEventListener('keydown', (e) => {
    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }
    unlockAudio();
    if (e.repeat) return;
    held.add(e.code);
    const c = keyName(e);
    if (c === 'Space') edges.shootPressed = true;
    if (c === 'KeyX') edges.passPressed = true;
    if (c === 'KeyB') edges.subPressed = true;
    if (c === 'Enter') edges.enterPressed = true;
    if (c === 'KeyR') edges.restartPressed = true;
    if (c === 'Digit1') edges.diffKey = 'easy';
    if (c === 'Digit2') edges.diffKey = 'normal';
    if (c === 'Digit3') edges.diffKey = 'hard';
    if (c === 'ArrowLeft') edges.arrowLeft = true;
    if (c === 'ArrowRight') edges.arrowRight = true;
  });
  window.addEventListener('keyup', (e) => {
    held.delete(e.code);
    if (e.code === 'Space') edges.shootReleased = true;
  });
  window.addEventListener('blur', () => {
    held.clear();
  });
  canvas.addEventListener('mousemove', (e) => {
    mouse = canvasPos(e.clientX, e.clientY);
    mouseMoved = true;
  });
  canvas.addEventListener('mousedown', (e) => {
    unlockAudio();
    mouse = canvasPos(e.clientX, e.clientY);
    mouseMoved = true;
    mouseClicked = true;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}

// One snapshot for one fixed step. Edge flags are consumed here.
export function readStepInput() {
  let mx = 0;
  let my = 0;
  if (held.has('KeyA') || held.has('ArrowLeft')) mx -= 1;
  if (held.has('KeyD') || held.has('ArrowRight')) mx += 1;
  if (held.has('KeyW') || held.has('ArrowUp')) my -= 1;
  if (held.has('KeyS') || held.has('ArrowDown')) my += 1;
  let curlKeys = 0;
  if (held.has('KeyA') || held.has('ArrowLeft')) curlKeys -= 1;
  if (held.has('KeyD') || held.has('ArrowRight')) curlKeys += 1;
  const snap = {
    mx,
    my,
    sprint: held.has('ShiftLeft') || held.has('ShiftRight'),
    shootHeld: held.has('Space'),
    shootPressed: edges.shootPressed,
    shootReleased: edges.shootReleased,
    passPressed: edges.passPressed,
    subPressed: edges.subPressed,
    enterPressed: edges.enterPressed,
    restartPressed: edges.restartPressed,
    diffKey: edges.diffKey,
    arrowLeft: edges.arrowLeft,
    arrowRight: edges.arrowRight,
    curlKeys,
    mouse: { x: mouse.x, y: mouse.y },
    mouseMoved,
    mouseClicked,
  };
  edges = {
    shootPressed: false,
    shootReleased: false,
    passPressed: false,
    subPressed: false,
    enterPressed: false,
    restartPressed: false,
    diffKey: null,
    arrowLeft: false,
    arrowRight: false,
  };
  mouseClicked = false;
  return snap;
}

// A blank snapshot: no keys, no clicks. Tests drive the engine with
// these and set only the fields they need.
export function blankInput() {
  return {
    mx: 0,
    my: 0,
    sprint: false,
    shootHeld: false,
    shootPressed: false,
    shootReleased: false,
    passPressed: false,
    subPressed: false,
    enterPressed: false,
    restartPressed: false,
    diffKey: null,
    arrowLeft: false,
    arrowRight: false,
    curlKeys: 0,
    mouse: { x: 640, y: 410 },
    mouseMoved: false,
    mouseClicked: false,
  };
}
