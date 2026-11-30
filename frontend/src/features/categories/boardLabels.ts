// THE accessible names of the prompt board's menus: the views render them, their component tests and the e2e helpers
// (frontend/e2e/categories/categoryDriver.ts) find the menus by them. Pure data (no React, no Fluent), so the Node-side
// e2e suite can import it.

/** The board's "More" menu (Collapse all, Expand all, Sort by priority). */
export const BOARD_MENU_LABEL = 'More board commands';

/** A category card's "More actions" menu (activation text, Edit all sub-prompts, Skip category, Delete category). */
export function categoryMenuLabel(name: string): string {
	return `More actions for ${name || 'Unnamed category'}`;
}
