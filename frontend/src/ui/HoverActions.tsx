// Secondary actions kept out of sight until they are wanted: a row's or a card's actions (Skip, Lock, Delete, Edit...)
// are transparent at rest and appear while the pointer is over their host (the row, the card) or while the keyboard
// focus is inside it, so a screen shows its content, not a grid of icons. Nothing moves: the actions keep their place.
//
//   <div {...revealHostProps('row')}>               the row: hovering it, or focusing anything in it, reveals
//     <span>text</span>
//     <HoverActions scope="row">...buttons...</HoverActions>
//   </div>
//
// - Always reachable: a hidden action is only transparent (opacity 0), never removed: it stays in the tab order and
//   in the accessibility tree with its name, and focusing it reveals the whole group.
// - State stays visible: a pressed toggle (aria-pressed="true", e.g. an active Lock or Skip), a trigger whose menu is
//   open (aria-expanded="true") and a child marked with KEEP_VISIBLE_ATTRIBUTE stay shown at rest.
// - Scopes: hosts and actions name their scope ('card', 'row' or 'field': a text field's own button, src/ui/
//   ExpandableTextarea.tsx), so hovering a card reveals the card's own actions, not those of every row inside it (rows
//   reveal theirs when hovered themselves).
// - A host can show its actions permanently (revealHostProps(scope, true): e.g. the selected card).
// - Overlay: `overlay` actions take no room at rest: they sit over the host (which must be positioned), and while they
//   show, the content they cover fades out under them (the element with useRevealFade(scope, width)), so names and
//   texts use the whole width at rest. Overlay actions hide every child at rest, pressed toggles included: the host
//   shows such states itself (e.g. a row's state icon).
// - Hidden: `hidden` actions are not there at all (whatever their own classes), and the content they would cover does
//   not fade (useRevealFade's `hidden`): e.g. while that content is being edited, all of it shows.
// - Without hover (touch screens) the actions are always shown.
//
// Atomic Griffel rules (makeStyles, so component tests compute them too): each scope's class hides the container's
// children and reveals them under `:global(<host of the scope>:hover / :focus-within)` (Griffel: '<host> .class'), then
// `& > *`.
import { makeStyles, mergeClasses, tokens, type GriffelStyle } from '@fluentui/react-components';
import { forwardRef, type CSSProperties, type HTMLAttributes } from 'react';

export type RevealScope = 'card' | 'row' | 'field';
export const REVEAL_SCOPES: readonly RevealScope[] = ['card', 'row', 'field'];

/** On a host: its scope. */
export const REVEAL_HOST_ATTRIBUTE = 'data-reveal-host';
/** On a host: its actions stay shown. */
const REVEAL_ALWAYS_ATTRIBUTE = 'data-reveal-always';
/** On the actions container: its scope. */
export const REVEAL_ATTRIBUTE = 'data-reveal';
/** On a child of HoverActions: shown at rest too (a state the user must see). */
export const KEEP_VISIBLE_ATTRIBUTE = 'data-reveal-keep';
/** On overlay actions. */
export const REVEAL_OVERLAY_ATTRIBUTE = 'data-reveal-overlay';
/** On the content overlay actions cover: it fades out under them while they show. */
export const REVEAL_FADE_ATTRIBUTE = 'data-reveal-fade';
/** The width the fade leaves to the overlay actions (CSS variable on the fading element). */
const FADE_WIDTH_VARIABLE = '--calm-reveal-width';

/** The selectors of a host of `scope` that reveal: hovered, holding the focus, or always. */
function hostStates(scope: RevealScope): string[] {
	const host = `[${REVEAL_HOST_ATTRIBUTE}="${scope}"]`;
	return [`${host}:hover`, `${host}:focus-within`, `${host}[${REVEAL_ALWAYS_ATTRIBUTE}]`];
}

const SHOWN: GriffelStyle = { opacity: 1 };

/** The rules of the actions container of a scope. */
function revealRules(scope: RevealScope): GriffelStyle {
	const rules: Record<string, GriffelStyle> = {
		'& > *': {
			opacity: 0,
			transitionProperty: 'opacity',
			transitionDuration: tokens.durationFaster,
			transitionTimingFunction: tokens.curveEasyEase,
		},
		'& > [aria-expanded="true"]': SHOWN,
		[`& > [${KEEP_VISIBLE_ATTRIBUTE}]`]: SHOWN,
		':hover > *': SHOWN,
		':focus-within > *': SHOWN,
		'@media (hover: none)': { '& > *': SHOWN },
	};
	for (const state of hostStates(scope)) {
		rules[`:global(${state})`] = { '& > *': SHOWN };
	}
	return rules as GriffelStyle;
}

/** The fade of the content under overlay actions of a scope. */
function fadeRules(scope: RevealScope): GriffelStyle {
	const width = `var(${FADE_WIDTH_VARIABLE}, 96px)`;
	const fade: GriffelStyle = { maskImage: `linear-gradient(to left, transparent ${width}, #000 calc(${width} + 20px))` };
	const rules: Record<string, GriffelStyle> = {};
	for (const state of hostStates(scope)) {
		rules[`:global(${state})`] = fade;
	}
	return rules as GriffelStyle;
}

const useRevealStyles = makeStyles({
	root: {
		display: 'inline-flex',
		alignItems: 'center',
		gap: tokens.spacingHorizontalXXS,
		flexShrink: 0,
	},
	card: revealRules('card'),
	row: revealRules('row'),
	field: revealRules('field'),
	// Inline actions keep a pressed toggle shown at rest (it is the state); overlay ones do not.
	inline: { '& > [aria-pressed="true"]': SHOWN },
	// `hidden` (the attribute alone loses to the display above).
	hidden: { display: 'none' },
	overlay: {
		position: 'absolute',
		top: 'var(--calm-reveal-top, auto)',
		right: 'var(--calm-reveal-end, auto)',
		bottom: 'var(--calm-reveal-bottom, auto)',
		left: 'var(--calm-reveal-start, auto)',
	},
});

const useFadeStyles = makeStyles({
	card: fadeRules('card'),
	row: fadeRules('row'),
	field: fadeRules('field'),
});

/** Props of a host: hovering it or focusing inside it reveals the HoverActions of the same scope it contains. */
export function revealHostProps(scope: RevealScope, always = false): Record<string, string | undefined> {
	return { [REVEAL_HOST_ATTRIBUTE]: scope, [REVEAL_ALWAYS_ATTRIBUTE]: always ? '' : undefined };
}

export type RevealFadeProps = { className: string; style: CSSProperties; [REVEAL_FADE_ATTRIBUTE]: RevealScope };

/** Props of the content that overlay actions of `scope` cover: it fades out under the last `width` (CSS length) of
 *  its box while they show, never while they are `hidden`. Merge `className` with the element's own classes. */
export function useRevealFade(scope: RevealScope, width: string, { hidden = false }: { hidden?: boolean } = {}): RevealFadeProps {
	const styles = useFadeStyles();
	return { className: hidden ? '' : styles[scope], style: { [FADE_WIDTH_VARIABLE]: width } as CSSProperties, [REVEAL_FADE_ATTRIBUTE]: scope };
}

export type HoverActionsProps = HTMLAttributes<HTMLDivElement> & {
	/** The scope of the host that reveals these actions. */
	scope: RevealScope;
	/** Over the host instead of taking room (see above), at the given offsets from its edges (CSS lengths; default: its
	 *  top end corner). */
	overlay?: OverlayPlacement;
};

export type OverlayPlacement = { top?: string; end?: string; bottom?: string; start?: string };

/** The CSS variables placing overlay actions (unset sides stay auto; nothing given: the top end corner). */
function overlayVariables(placement: OverlayPlacement): CSSProperties {
	const { top, end, bottom, start } = placement;
	const anchored = top ?? end ?? bottom ?? start;
	const sides = anchored === undefined ? { top: '0px', end: '0px' } : { top, end, bottom, start };
	return Object.fromEntries(
		Object.entries(sides)
			.filter((entry): entry is [string, string] => entry[1] !== undefined)
			.map(([side, value]) => [`--calm-reveal-${side}`, value]),
	) as CSSProperties;
}

/** A group of secondary actions revealed by hover or focus (see above). Its direct children are the actions. */
export const HoverActions = forwardRef<HTMLDivElement, HoverActionsProps>(function HoverActions({ scope, overlay, hidden = false, className, style, children, ...rest }, ref) {
	const styles = useRevealStyles();
	const overlayStyle = overlay ? overlayVariables(overlay) : undefined;
	return (
		<div
			ref={ref}
			{...rest}
			{...{ [REVEAL_ATTRIBUTE]: scope, [REVEAL_OVERLAY_ATTRIBUTE]: overlay ? '' : undefined }}
			style={overlayStyle ? { ...overlayStyle, ...style } : style}
			hidden={hidden}
			className={mergeClasses(styles.root, styles[scope], overlay ? styles.overlay : styles.inline, className, hidden && styles.hidden)}
		>
			{children}
		</div>
	);
});
