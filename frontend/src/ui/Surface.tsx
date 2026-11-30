// The surfaces of the calm design system (src/ui/design.ts) as one primitive, and the text roles as classes:
//
//   <Surface level="layer" inset="pane">...</Surface>             a pane (rounded, filled, no border)
//   <Surface as="article" level="card" interactive selected>      a card on a pane (hover fill; selected: brand ring)
//   <Surface level="stage">...</Surface>                          behind a picture
//   const text = useTextStyles();  <span className={text.meta}>  page / pane / group titles, meta text
//   const surface = useSurfaceStyles();                           the same classes for a Fluent component (Card...)
//
// Surfaces never draw borders: layers separate by their fill (and, for cards in the light theme, a soft shadow); the
// only ring is the selection (the one accent color).
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { createElement, forwardRef, type HTMLAttributes } from 'react';
import { elevation, motion, radius, space, surfaces, textColors, typeRoles } from './design';

export const useSurfaceStyles = makeStyles({
	layer: {
		backgroundColor: surfaces.layer,
		borderRadius: radius.pane,
	},
	card: {
		backgroundColor: surfaces.card,
		borderRadius: radius.card,
		boxShadow: elevation.card,
	},
	stage: {
		backgroundColor: surfaces.stage,
		borderRadius: radius.card,
	},
	interactive: {
		transitionProperty: 'background-color',
		...motion.reveal,
		':hover': { backgroundColor: surfaces.cardHover },
	},
	/** The selected item: a brand ring inside its edge (the one accent color). */
	selected: {
		outline: `${tokens.strokeWidthThick} solid ${tokens.colorBrandStroke1}`,
		outlineOffset: `calc(-1 * ${tokens.strokeWidthThick})`,
	},
	insetNone: {},
	insetCard: {
		padding: space.cardInset,
	},
	insetPane: {
		padding: `${space.paneInsetY} ${space.paneInsetX}`,
	},
});

export const useTextStyles = makeStyles({
	pageTitle: { ...typeRoles.pageTitle, margin: 0 },
	paneTitle: { ...typeRoles.paneTitle, margin: 0 },
	groupTitle: { ...typeRoles.groupTitle, margin: 0 },
	body: { ...typeRoles.body },
	secondary: { ...typeRoles.body, color: textColors.secondary },
	meta: { ...typeRoles.meta, color: textColors.meta },
	metaStrong: { ...typeRoles.metaStrong, color: textColors.secondary },
	/** One line, ellipsis. */
	truncate: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
});

export type SurfaceLevel = 'layer' | 'card' | 'stage';
export type SurfaceInset = 'none' | 'card' | 'pane';

type SurfaceElement = 'div' | 'section' | 'article' | 'aside' | 'li' | 'header' | 'nav';

export type SurfaceProps = HTMLAttributes<HTMLElement> & {
	as?: SurfaceElement;
	level: SurfaceLevel;
	inset?: SurfaceInset;
	/** Hover fill (a card that opens something). */
	interactive?: boolean;
	/** The selected item (brand ring). */
	selected?: boolean;
};

const INSET_CLASS = { none: 'insetNone', card: 'insetCard', pane: 'insetPane' } as const;

export const Surface = forwardRef<HTMLElement, SurfaceProps>(function Surface(
	{ as = 'div', level, inset = 'none', interactive = false, selected = false, className, ...rest },
	ref,
) {
	const styles = useSurfaceStyles();
	return createElement(as, {
		ref,
		...rest,
		className: mergeClasses(styles[level], styles[INSET_CLASS[inset]], interactive && styles.interactive, selected && styles.selected, className),
	});
});
