// Sunset Showdown — the commentary ticker. One job: keep the last few
// match events as short lines the render draws under the scoreboard, so
// the game visibly narrates itself in every screenshot.
// Lines live 4 seconds, newest first, at most three kept.
const LINE_LIFE = 4;
const MAX_LINES = 3;

/** Push a commentary line onto the match state. */
export function pushCommentary(state, text) {
  state.commentary.unshift({ text, t: LINE_LIFE });
  if (state.commentary.length > MAX_LINES) state.commentary.length = MAX_LINES;
}

/** Age the lines one step; dead lines drop off the old end. */
export function stepCommentary(state, dt) {
  for (const line of state.commentary) line.t -= dt;
  while (state.commentary.length && state.commentary[state.commentary.length - 1].t <= 0) {
    state.commentary.pop();
  }
}

/** The line to show right now, or null when the feed is quiet. */
export function currentCommentary(state) {
  return state.commentary.length ? state.commentary[0].text : null;
}
