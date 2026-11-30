// The look of the navigation rail (src/shell/NavRail.tsx): a narrow Fluent 2 Nav rail on the window canvas (no
// border: the panes beside it are the layers), whose items stack their icon above a caption, and whose bottom buttons
// (downloads, about) are quiet icon buttons. One owner of the rail's metrics.
import { makeStyles, tokens, typographyStyles } from '@fluentui/react-components';
import { regionFocusRing, surfaces } from '../ui/design';

/** Width of the rail: room for the longest caption ('Characters') under a 24 px icon. */
export const RAIL_WIDTH = '80px';

export const useRailStyles = makeStyles({
	rail: {
		width: RAIL_WIDTH,
		minWidth: RAIL_WIDTH,
		flexShrink: 0,
		height: '100%',
		backgroundColor: surfaces.canvas,
		...regionFocusRing,
	},
	body: {
		paddingTop: tokens.spacingVerticalS,
		paddingBottom: tokens.spacingVerticalS,
		paddingLeft: tokens.spacingHorizontalXS,
		paddingRight: tokens.spacingHorizontalXS,
		rowGap: tokens.spacingVerticalXS,
	},
	footer: {
		paddingTop: tokens.spacingVerticalS,
		paddingBottom: tokens.spacingVerticalS,
		paddingLeft: tokens.spacingHorizontalXS,
		paddingRight: tokens.spacingHorizontalXS,
		rowGap: tokens.spacingVerticalXS,
		alignItems: 'center',
	},
	/** A rail item: the icon above its caption, centered; the selection indicator on the start edge. */
	item: {
		flexDirection: 'column',
		alignItems: 'center',
		justifyContent: 'center',
		textAlign: 'center',
		rowGap: tokens.spacingVerticalXXS,
		paddingTop: tokens.spacingVerticalS,
		paddingBottom: tokens.spacingVerticalS,
		paddingLeft: tokens.spacingHorizontalXXS,
		paddingRight: tokens.spacingHorizontalXXS,
		...typographyStyles.caption1,
		// On the canvas: no fill at rest, a soft one under the pointer.
		backgroundColor: 'transparent',
		':hover': { backgroundColor: surfaces.subtleHover },
		':hover:active': { backgroundColor: surfaces.subtleSelected },
		'::after': {
			top: '50%',
			insetInlineStart: 0,
			marginInlineStart: 0,
			transform: 'translateY(-50%)',
		},
	},
	itemSelected: {
		...typographyStyles.caption1Strong,
		color: tokens.colorNeutralForeground1,
	},
	icon: {
		fontSize: tokens.fontSizeBase600,
		minHeight: tokens.lineHeightBase600,
		minWidth: tokens.lineHeightBase600,
		alignItems: 'center',
		// Fluent's NavItem only selects when the click target is an HTML element: a click on the icon's <svg> must land
		// on its <span> (the icon fills the top half of the item, where people click).
		'& svg': {
			pointerEvents: 'none',
		},
	},
	/** The running downloads count on the Models item, at the top-end corner of its icon. */
	badge: {
		position: 'absolute',
		top: tokens.spacingVerticalXS,
		insetInlineStart: `calc(50% + ${tokens.spacingHorizontalS})`,
		pointerEvents: 'none',
	},
	/** A bottom button (downloads, about): a quiet icon button (its name in a tooltip). */
	button: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		justifyContent: 'center',
		rowGap: tokens.spacingVerticalXS,
		width: '48px',
		minWidth: 0,
		height: 'auto',
		minHeight: '40px',
		paddingTop: tokens.spacingVerticalS,
		paddingBottom: tokens.spacingVerticalS,
		paddingLeft: tokens.spacingHorizontalXXS,
		paddingRight: tokens.spacingHorizontalXXS,
		color: tokens.colorNeutralForeground3,
	},
	buttonIcon: {
		fontSize: tokens.fontSizeBase500,
		width: tokens.lineHeightBase500,
		height: tokens.lineHeightBase500,
		marginLeft: 0,
		marginRight: 0,
	},
	/** The overall progress of the running downloads, under the Downloads icon. */
	buttonProgress: {
		width: '100%',
	},
});
