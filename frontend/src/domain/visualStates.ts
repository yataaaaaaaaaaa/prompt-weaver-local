// The semantic visual states of the prompt board (rows, category cards, Used sub-prompts endpoints) and their
// precedence: which states exist and which one shows when several apply. Pure: the colors of each state are
// src/ui/stateColors.ts; which state an element is in is decided by the forbidden rules store.

/** Semantic visual states, strongest first: when several apply to one element, the first one is shown. */
export const VISUAL_STATES = [
	'forbiddenLocked',
	'forbidden',
	'associated',
	'current',
	'locked',
	'indirectlyDisabled',
	'skipped',
] as const;

/**
 * - forbiddenLocked: forbidden together with the association source, and a locked prompt is involved (purple);
 * - forbidden: forbidden together with the association source (red);
 * - associated: the association source picked in the Used sub-prompts list (green): what the next pick associates;
 * - current: used by the output being viewed (brand blue);
 * - locked: a locked sub-prompt, always selected (purple accent);
 * - indirectlyDisabled: can never be selected (activation text, locks, forbidden rules) (amber, dashed);
 * - skipped: skipped by the user (muted).
 */
export type VisualState = (typeof VISUAL_STATES)[number];

/** The strongest of `states` (VISUAL_STATES order); null when none applies. */
export function strongestVisualState(states: Iterable<VisualState | null | undefined | false>): VisualState | null {
	let best: VisualState | null = null;
	for (const state of states) {
		if (state && (best === null || VISUAL_STATES.indexOf(state) < VISUAL_STATES.indexOf(best))) {
			best = state;
		}
	}
	return best;
}
