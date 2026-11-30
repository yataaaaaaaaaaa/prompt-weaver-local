// The names of the calm design tokens and their CSS variable references (like Fluent's `tokens`). Pure data: no
// Fluent, no React, so the Node-side e2e suite can import it (through src/ui/stateColors.ts). Their values per theme
// and window material, and the rest of the design system, are in src/ui/design.ts.

export const CALM_TOKEN_NAMES = [
	'calmCanvas',
	'calmLayer',
	'calmCard',
	'calmCardHover',
	'calmCardShadow',
	'calmStage',
	'calmControl',
	'calmControlHover',
	'calmControlFocus',
	'calmSubtleHover',
	'calmSubtleSelected',
] as const;

export type CalmTokenName = (typeof CALM_TOKEN_NAMES)[number];
export type CalmTokens = Readonly<Record<CalmTokenName, string>>;

const cssVar = (name: CalmTokenName) => `var(--${name})`;

/** The surface levels (CSS variable references). */
export const surfaces = {
	/** The window backdrop: rail, title bar, section headers, gaps between panes. */
	canvas: cssVar('calmCanvas'),
	/** Panes: the content areas (board, generation panel, results, detail panels, docks). */
	layer: cssVar('calmLayer'),
	/** Cards on a pane. */
	card: cssVar('calmCard'),
	cardHover: cssVar('calmCardHover'),
	/** Behind pictures (the viewer, previews, thumbnails while they load). */
	stage: cssVar('calmStage'),
	/** The fill of text fields, dropdowns, spin buttons and secondary buttons (src/ui/calmControls.ts). */
	control: cssVar('calmControl'),
	controlHover: cssVar('calmControlHover'),
	controlFocus: cssVar('calmControlFocus'),
	/** Hover and selection fills of rows and list items. */
	subtleHover: cssVar('calmSubtleHover'),
	subtleSelected: cssVar('calmSubtleSelected'),
} as const;

/** The shadow under cards (none in the dark theme). */
export const cardShadow = cssVar('calmCardShadow');
