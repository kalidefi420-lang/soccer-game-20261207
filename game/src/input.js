// Sunset Showdown — keyboard and mouse input. One job: turn key presses
// and clicks into the small input object the engine reads each step.
// Listens on the window so real key events drive the game; the play-test
// drives it the same way, with synthetic KeyboardEvents.
const MOVE_KEYS = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export function createInput(canvas, hooks) {
  const keys = new Set();
  const input = {
    keys,
    mouseX: 640,
    mouseY: 414,
    clickX: null,
    clickY: null,
    clickPressed: false, // consumed by the engine each step
    passPressed: false, // consumed by the engine each step
  };

  function onKeyDown(event) {
    if (event.repeat) return;
    if (MOVE_KEYS[event.code] || event.code === 'Space') event.preventDefault();
    keys.add(event.code);
    if (event.code === 'KeyX') input.passPressed = true;
    if (hooks) hooks.onKeyDown(event.code);
  }

  function onKeyUp(event) {
    keys.delete(event.code);
    if (hooks) hooks.onKeyUp(event.code);
  }

  function onMouseMove(event) {
    const rect = canvas.getBoundingClientRect();
    input.mouseX = ((event.clientX - rect.left) / rect.width) * canvas.width;
    input.mouseY = ((event.clientY - rect.top) / rect.height) * canvas.height;
  }

  function onMouseDown(event) {
    onMouseMove(event);
    input.clickX = input.mouseX;
    input.clickY = input.mouseY;
    input.clickPressed = true;
    if (hooks) hooks.onClick(input.mouseX, input.mouseY);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);

  return input;
}

/** Build the per-step input object the engine reads from live input. */
export function readStepInput(input) {
  let mx = 0;
  let my = 0;
  for (const code of input.keys) {
    const dir = MOVE_KEYS[code];
    if (dir) {
      mx += dir[0];
      my += dir[1];
    }
  }
  const step = {
    mx,
    my,
    sprint: input.keys.has('ShiftLeft') || input.keys.has('ShiftRight'),
    shootHeld: input.keys.has('Space'),
    passPressed: input.passPressed,
    clickPressed: input.clickPressed,
    clickX: input.clickX,
    clickY: input.clickY,
  };
  // A click also counts as a pass toward the clicked point.
  if (input.clickPressed) step.passPressed = true;
  input.passPressed = false;
  input.clickPressed = false;
  input.clickX = null;
  input.clickY = null;
  step.mouseX = input.mouseX;
  step.mouseY = input.mouseY;
  return step;
}

/** A blank step input (no keys, no clicks) for staging and autopilot. */
export function blankStepInput() {
  return {
    mx: 0,
    my: 0,
    sprint: false,
    shootHeld: false,
    passPressed: false,
    clickPressed: false,
    clickX: null,
    clickY: null,
    mouseX: null, // v4: no mouse aim unless a test/stage sets one
    mouseY: null,
  };
}
