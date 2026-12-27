import type { Pack } from "./pack";
import type { Params } from "./types";

/**
 * Ranked and unranked games (docs/AMENDMENTS.md, P4). Ranked games are the ones that will later be evaluated against a bot version to
 * rank players, so their rules are fixed: the owner chose the allowed rounds and turn times; everything else about scoring is the pack's
 * defaults so that results are comparable. Unranked games may use any settings the server allows.
 */
export interface TimerSettings { move_seconds: number; poll_seconds: number }

export const RANKED_ROUNDS = [7, 10] as const;
export const RANKED_MOVE_SECONDS = [30, 60, 120, 180] as const;
export const RANKED_POLL_SECONDS = 30;
export const DEFAULT_TIMER: TimerSettings = { move_seconds: 90, poll_seconds: 30 };
export const DEFAULT_RANKED_TIMER: TimerSettings = { move_seconds: 60, poll_seconds: RANKED_POLL_SECONDS };
/** Limits for unranked games: 0 switches a timer off. */
export const UNRANKED_LIMITS = { move_seconds: [10, 600], poll_seconds: [5, 120] } as const;

export function validateTimer(t: TimerSettings, ranked: boolean): string | null {
  if (!Number.isInteger(t.move_seconds) || !Number.isInteger(t.poll_seconds)) return "Timer settings must be whole numbers of seconds.";
  if (ranked) {
    if (!(RANKED_MOVE_SECONDS as readonly number[]).includes(t.move_seconds)) return `Ranked games allow ${RANKED_MOVE_SECONDS.map(describeSeconds).join(", ")} per turn.`;
    if (t.poll_seconds !== RANKED_POLL_SECONDS) return `Ranked games give ${RANKED_POLL_SECONDS} seconds to study each opinion poll.`;
    return null;
  }
  const [mlo, mhi] = UNRANKED_LIMITS.move_seconds, [plo, phi] = UNRANKED_LIMITS.poll_seconds;
  if (t.move_seconds !== 0 && (t.move_seconds < mlo || t.move_seconds > mhi)) return `Seconds per turn must be 0 (no timer) or ${mlo} to ${mhi}.`;
  if (t.poll_seconds !== 0 && (t.poll_seconds < plo || t.poll_seconds > phi)) return `Poll viewing time must be 0 (none) or ${plo} to ${phi} seconds.`;
  return null;
}

/** Problems with a game's settings for its kind; null when fine. */
export function validateSettings(pack: Pack, params: Params, timer: TimerSettings, ranked: boolean): string | null {
  const t = validateTimer(timer, ranked);
  if (t) return t;
  if (!ranked) return null;
  if (!(RANKED_ROUNDS as readonly number[]).includes(params.rounds)) return `Ranked games are ${RANKED_ROUNDS.join(" or ")} rounds.`;
  for (const k of ["policy_mult", "happy_value", "frs_enabled", "frs_mult_surplus", "frs_mult_deficit"] as const)
    if (params[k] !== pack.defaults[k]) return "Ranked games use the standard scoring settings.";
  return null;
}

export const describeSeconds = (s: number): string => (s === 0 ? "no limit" : s < 60 ? `${s} seconds` : s % 60 === 0 ? `${s / 60} minute${s === 60 ? "" : "s"}` : `${Math.floor(s / 60)} min ${s % 60} s`);

/** One-line statement of what a game is, shown to everyone who might join. */
export function describeGame(ranked: boolean, rounds: number, timer: TimerSettings): string {
  return `${ranked ? "Ranked" : "Unranked"} \u00b7 ${rounds} rounds \u00b7 ${timer.move_seconds ? describeSeconds(timer.move_seconds) + " a turn" : "no turn timer"}`;
}
