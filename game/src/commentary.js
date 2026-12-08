// Sunset Showdown — commentary ticker.
//
// One live event line under the scoreboard. The ticker keeps the
// newest three lines; each lives four seconds. Every line names the
// player or the event so the match reads like a broadcast, not a
// silent drill.
import { TEAMS } from './config.js';

const TICKER_LIFE = 4;

export function say(state, text) {
  state.ticker.push({ text, t: 0 });
  while (state.ticker.length > 3) state.ticker.shift();
}

export function teamName(teamKey) {
  return TEAMS[teamKey].name.toUpperCase();
}

export function ageTicker(state, dt) {
  for (const line of state.ticker) line.t += dt;
  state.ticker = state.ticker.filter((line) => line.t < TICKER_LIFE);
}

export function kickoffLine(state, teamKey) {
  say(state, `KICK OFF — ${teamName(teamKey)} get us under way!`);
}

export function goalLine(state, scorer, assist, firstTime, thunder) {
  let line = `GOAL! ${scorer.name} scores for the ${teamName(scorer.team)} — ${state.score.home}–${state.score.away}!`;
  if (assist) line = `GOAL! ${scorer.name} scores — ASSIST ${assist.name}! ${state.score.home}–${state.score.away}`;
  if (thunder) line = `THUNDER SHOT! ${scorer.name} rifles it in! ${state.score.home}–${state.score.away}`;
  if (firstTime) line = `FIRST-TIME FINISH! ${scorer.name} meets it first time! ${state.score.home}–${state.score.away}`;
  say(state, line);
}

export function saveLine(state, keeper) {
  say(state, `SAVED! ${keeper.name} keeps it out!`);
}

export function parryLine(state, keeper) {
  say(state, `PARRIED! ${keeper.name} pushes it away — still live!`);
}

export function tackleLine(state, winner, loser) {
  say(state, `${winner.name} wins it off ${loser.name}!`);
}

export function foulLine(state, tackler, carrier) {
  say(state, `FOUL! ${tackler.name} brings down ${carrier.name} — free kick ${teamName(carrier.team)}!`);
}

export function comboLine(state, teamKey, count) {
  say(state, `ONE-TOUCH x${count} — the ${teamName(teamKey)} are purring!`);
}

export function thunderReadyLine(state, shooter) {
  say(state, `THUNDER SHOT READY — ${shooter.name} is loaded!`);
}

export function throughLine(state, receiver) {
  say(state, `THROUGH BALL — ${receiver.name} is in behind!`);
}

export function setPieceLine(state, kind, teamKey) {
  const words = {
    throwin: 'THROW-IN',
    corner: 'CORNER!',
    goalkick: 'GOAL KICK',
    freekick: 'FREE KICK',
  };
  say(state, `${words[kind] || kind} — ${teamName(teamKey)}.`);
}

export function halftimeLine(state) {
  say(state, `HALF TIME — ${state.score.home}–${state.score.away}. Second half coming up!`);
}

export function subLine(state, subName, offName, teamKey) {
  say(state, `SUPER-SUB! ${subName} is on for ${offName} — fresh legs for the ${teamName(teamKey)}!`);
}

export function finalLine(state) {
  if (state.winner === 'draw') {
    say(state, `FULL TIME — a ${state.score.home}–${state.score.away} draw.`);
  } else {
    say(state, `FULL TIME — ${teamName(state.winner)} win ${state.score.home}–${state.score.away}!`);
  }
}
