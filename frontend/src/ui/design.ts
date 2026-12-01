// THE calm design system of the app: Fluent 2 as on Windows 11. One owner of the visual language every view builds
// on (the primitives of src/ui use it; views use the primitives and these roles, never their own surface colors,
// radii, shadows or type sizes):
//
// - Surfaces, a few soft layers instead of borders: the window `canvas` (the Mica backdrop in the desktop app on
//   Windows 11, a solid base elsewhere) under the rail and the section headers; `layer` panes (rounded, separated by
//   canvas gaps) holding the content; `card` surfaces on the panes (category cards, scene cards, result cards); the
//   `stage` behind pictures (darker, so images get the attention); `control` fills of text fields; `subtle` hover
//   fills of rows. Their values per theme and window material live in CALM_TOKEN_VALUES below and reach the page as
//   CSS variables of the Fluent theme (src/app/theme.ts adds them to the Fluent web theme, so portals get them too).
// - Spacing: a short scale of Fluent spacing tokens with roles (gaps between panes, pane and card insets, stacks).
// - Radii: controls 4 px, cards and panes 8 px (Windows 11).
// - Elevation: none at rest in the dark theme (fills separate the layers); a soft ambient shadow under cards in the
//   light theme, where white on near-white needs it; flyouts keep Fluent's shadows.
// - Typography roles: page title, pane title, group title, body, meta (secondary caption).
// - Motion: the reveal of secondary actions (src/ui/HoverActions.tsx) and hover fills.
// - One accent color: the Fluent brand color, for primary actions, selection and focus only; semantic state colors
//   stay in src/ui/stateColors.ts.
import { createFocusOutlineStyle, tokens, typographyStyles, webDarkTheme, webLightTheme, type GriffelStyle, type Theme } from '@fluentui/react-components';
import { cardShadow, type CalmTokens } from './calmTokens';
import windowCanvas from './windowCanvas.json';

/** The backdrop material of the window: 'mica' when the desktop app draws Windows 11 Mica behind a transparent page,
 *  'none' otherwise (the browser, older Windows, other systems). */
export type WindowMaterial = 'mica' | 'none';

export { CALM_TOKEN_NAMES, surfaces, type CalmTokenName, type CalmTokens } from './calmTokens';

type Scheme = 'dark' | 'light';

/** The solid window canvas of a scheme: the Fluent token named in windowCanvas.json (shared with the Electron window
 *  background, electron/windowTheme.cjs). */
function solidCanvas(theme: Theme, scheme: Scheme): string {
	return theme[windowCanvas[scheme].background as keyof Theme] as string;
}

/** The value of every calm token per color scheme and window material. Solid values are Fluent web theme colors;
 *  over Mica the canvas is transparent and the layers are the translucent fills of Windows 11, so the backdrop shows
 *  through. */
export const CALM_TOKEN_VALUES: Readonly<Record<Scheme, Readonly<Record<WindowMaterial, CalmTokens>>>> = {
	dark: {
		none: {
			calmCanvas: solidCanvas(webDarkTheme, 'dark'),
			calmLayer: webDarkTheme.colorNeutralBackground1,
			calmCard: webDarkTheme.colorNeutralCardBackground,
			calmCardHover: webDarkTheme.colorNeutralCardBackgroundHover,
			calmCardShadow: 'none',
			calmStage: webDarkTheme.colorNeutralBackground3,
			calmControl: 'rgba(255, 255, 255, 0.06)',
			calmControlHover: 'rgba(255, 255, 255, 0.09)',
			calmControlFocus: 'rgba(0, 0, 0, 0.25)',
			calmSubtleHover: 'rgba(255, 255, 255, 0.06)',
			calmSubtleSelected: 'rgba(255, 255, 255, 0.09)',
		},
		mica: {
			calmCanvas: 'transparent',
			calmLayer: 'rgba(58, 58, 58, 0.3)',
			calmCard: 'rgba(255, 255, 255, 0.05)',
			calmCardHover: 'rgba(255, 255, 255, 0.08)',
			calmCardShadow: 'none',
			calmStage: 'rgba(0, 0, 0, 0.3)',
			calmControl: 'rgba(255, 255, 255, 0.06)',
			calmControlHover: 'rgba(255, 255, 255, 0.09)',
			calmControlFocus: 'rgba(0, 0, 0, 0.25)',
			calmSubtleHover: 'rgba(255, 255, 255, 0.06)',
			calmSubtleSelected: 'rgba(255, 255, 255, 0.09)',
		},
	},
	light: {
		none: {
			calmCanvas: solidCanvas(webLightTheme, 'light'),
			calmLayer: webLightTheme.colorNeutralBackground2,
			calmCard: webLightTheme.colorNeutralBackground1,
			calmCardHover: webLightTheme.colorNeutralBackground1,
			calmCardShadow: webLightTheme.shadow2,
			calmStage: webLightTheme.colorNeutralBackground5,
			calmControl: 'rgba(0, 0, 0, 0.04)',
			calmControlHover: 'rgba(0, 0, 0, 0.06)',
			calmControlFocus: webLightTheme.colorNeutralBackground1,
			calmSubtleHover: 'rgba(0, 0, 0, 0.04)',
			calmSubtleSelected: 'rgba(0, 0, 0, 0.06)',
		},
		mica: {
			calmCanvas: 'transparent',
			calmLayer: 'rgba(255, 255, 255, 0.5)',
			calmCard: 'rgba(255, 255, 255, 0.7)',
			calmCardHover: 'rgba(255, 255, 255, 0.85)',
			calmCardShadow: webLightTheme.shadow2,
			calmStage: 'rgba(0, 0, 0, 0.05)',
			calmControl: 'rgba(0, 0, 0, 0.04)',
			calmControlHover: 'rgba(0, 0, 0, 0.06)',
			calmControlFocus: webLightTheme.colorNeutralBackground1,
			calmSubtleHover: 'rgba(0, 0, 0, 0.04)',
			calmSubtleSelected: 'rgba(0, 0, 0, 0.06)',
		},
	},
};

/** The calm tokens of a color scheme and window material (added to the Fluent theme by src/app/theme.ts). */
export function calmTokenValues(dark: boolean, material: WindowMaterial): CalmTokens {
	return CALM_TOKEN_VALUES[dark ? 'dark' : 'light'][material];
}

/** Elevation: cards rest flat in the dark theme and on a soft ambient shadow in the light theme. */
export const elevation = {
	card: cardShadow,
	raised: tokens.shadow4,
	floating: tokens.shadow16,
} as const;

/** Spacing roles (Fluent spacing tokens). */
export const space = {
	/** Between two panes, and between the panes and the window edges. */
	paneGap: tokens.spacingHorizontalS,
	/** Inside a pane, horizontally. */
	paneInsetX: tokens.spacingHorizontalL,
	/** Inside a pane, vertically. */
	paneInsetY: tokens.spacingVerticalL,
	/** Inside a card. */
	cardInset: tokens.spacingHorizontalM,
	/** Between the groups of a pane (Model, LoRAs, Seeds...). */
	groupGap: tokens.spacingVerticalXXL,
	/** Between the items of a stack (fields of a group, cards of a grid). */
	stack: tokens.spacingVerticalM,
	/** Between inline items (buttons of a toolbar, a label and its value). */
	inline: tokens.spacingHorizontalS,
	/** Horizontal inset of the section headers (title and toolbar on the canvas). */
	pageX: tokens.spacingHorizontalXXL,
} as const;

export const radius = {
	control: tokens.borderRadiusMedium,
	card: tokens.borderRadiusXLarge,
	pane: tokens.borderRadiusXLarge,
	pill: tokens.borderRadiusCircular,
} as const;

/** Typography roles (Fluent type ramp). */
export const typeRoles = {
	/** The heading of a section page (h1). */
	pageTitle: typographyStyles.subtitle1,
	/** The heading of a pane or of a detail panel. */
	paneTitle: typographyStyles.subtitle2,
	/** The heading of a group inside a pane. */
	groupTitle: typographyStyles.body1Strong,
	body: typographyStyles.body1,
	/** Secondary information: counts, creators, dates, statuses. */
	meta: typographyStyles.caption1,
	metaStrong: typographyStyles.caption1Strong,
} as const satisfies Record<string, GriffelStyle>;

/** Text colors: primary content, secondary content, meta information. */
export const textColors = {
	primary: tokens.colorNeutralForeground1,
	secondary: tokens.colorNeutralForeground2,
	meta: tokens.colorNeutralForeground3,
} as const;

/** Motion of reveals and hover fills. */
export const motion = {
	reveal: {
		transitionDuration: tokens.durationFaster,
		transitionTimingFunction: tokens.curveEasyEase,
	},
} as const satisfies Record<string, GriffelStyle>;

/** The focus ring of a focusable region or pane (F6 regions): inside its edge, following its radius. */
export const regionFocusRing: GriffelStyle = {
	':focus-visible': {
		outline: `${tokens.strokeWidthThick} solid ${tokens.colorStrokeFocus2}`,
		outlineOffset: `calc(-1 * ${tokens.strokeWidthThick})`,
	},
};

/** The focus ring of a focusable item (a heading, a tile, a card): Fluent's ring drawn around the item itself. The item
 *  is positioned so the ring (an absolutely positioned pseudo element) never lands around a far ancestor (a heading's
 *  ring once sat 2 px outside the window, around the whole section, and made the page scroll). */
export function itemFocusRing(options?: Parameters<typeof createFocusOutlineStyle>[0]): GriffelStyle {
	return { position: 'relative', ...createFocusOutlineStyle(options) };
}

/** A collapsed pane as a narrow strip (Create's regions, the section dock): its column of commands and its vertical
 *  name. */
export const collapsedStrip = {
	strip: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		gap: tokens.spacingVerticalS,
		flex: 1,
		minHeight: 0,
		paddingTop: tokens.spacingVerticalS,
		paddingBottom: tokens.spacingVerticalS,
		overflow: 'hidden',
	},
	label: {
		writingMode: 'vertical-rl',
		whiteSpace: 'nowrap',
		color: tokens.colorNeutralForeground3,
		...typographyStyles.caption1Strong,
	},
} as const satisfies Record<string, GriffelStyle>;
