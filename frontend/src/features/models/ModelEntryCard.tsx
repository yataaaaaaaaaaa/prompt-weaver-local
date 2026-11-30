// The tile shared by the online result cards and the local library entries: the preview on top, as wide as the tile
// (the picture gets the room; a placeholder icon without one), then the name heading, a description line, quiet badges
// and the entry's own content. A calm card surface (src/ui/Surface.tsx: no frame); the entry shown in the detail panel
// has the brand ring. Pure layout view.
// - With `onOpen` the name is a link button that opens the entry in the detail panel (marked as its opener, see
//   DetailPanel.tsx; a click on the preview opens it too), and `selected` marks the entry shown there.
// - `previewActions` sit over the bottom of the preview, revealed while the tile is hovered or focused
//   (src/ui/HoverActions.tsx): the everyday action of a tile ('Download and use', 'Use') stays out of sight at rest.
import { Body1Strong, Caption1, Card, CardPreview, Image, Link, makeStyles, mergeClasses, tokens, useId } from '@fluentui/react-components';
import { ImageOffRegular } from '@fluentui/react-icons';
import type { ReactNode } from 'react';
import { detailOpenerProps } from '../../ui/DetailPanel';
import { radius, space, surfaces } from '../../ui/design';
import { HoverActions, revealHostProps } from '../../ui/HoverActions';
import { useSurfaceStyles, useTextStyles } from '../../ui/Surface';

const useStyles = makeStyles({
	// No Card padding: the preview spans the tile (Fluent's Card bleeds a first preview by its size, here 0).
	card: {
		'--fui-Card--size': '0px',
		minWidth: 0,
		height: '100%',
		padding: 0,
		gap: 0,
		overflow: 'hidden',
	},
	// The preview spans the tile's width, portrait like most previews; its picture covers it.
	preview: {
		position: 'relative',
		display: 'flex',
		flexShrink: 0,
		width: '100%',
		aspectRatio: '4 / 5',
		overflow: 'hidden',
		backgroundColor: surfaces.stage,
	},
	// Without a picture: a short band with the placeholder icon (no empty poster).
	previewEmpty: {
		aspectRatio: '3 / 1',
	},
	clickable: {
		cursor: 'pointer',
	},
	picture: {
		position: 'absolute',
		top: 0,
		left: 0,
		width: '100%',
		height: '100%',
	},
	// CardPreview makes its direct children blocks: the placeholder covers the preview and its inner box centers the
	// icon.
	placeholder: {
		position: 'absolute',
		top: 0,
		left: 0,
		width: '100%',
		height: '100%',
	},
	placeholderIcon: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		height: '100%',
		color: tokens.colorNeutralForeground4,
		fontSize: tokens.fontSizeHero700,
	},
	// CardPreview stretches its direct children over it: this layer does, and lets the pointer through to the picture;
	// the actions sit at its bottom.
	previewLayer: {
		position: 'absolute',
		top: 0,
		left: 0,
		width: '100%',
		height: '100%',
		pointerEvents: 'none',
	},
	previewActions: {
		gap: tokens.spacingHorizontalS,
		pointerEvents: 'auto',
	},
	body: {
		display: 'flex',
		flexDirection: 'column',
		flex: '1 1 auto',
		gap: tokens.spacingVerticalXS,
		minWidth: 0,
		padding: `${tokens.spacingVerticalM} ${space.cardInset} ${space.cardInset}`,
	},
	name: {
		overflowWrap: 'anywhere',
	},
	nameLink: {
		textAlign: 'start',
		borderRadius: radius.control,
	},
	description: {
		overflowWrap: 'anywhere',
	},
	badges: {
		display: 'flex',
		flexWrap: 'wrap',
		columnGap: tokens.spacingHorizontalS,
		rowGap: tokens.spacingVerticalXXS,
		marginLeft: `calc(-1 * ${tokens.spacingHorizontalXS})`,
	},
	content: {
		display: 'flex',
		flexDirection: 'column',
		flex: '1 1 auto',
		gap: tokens.spacingVerticalS,
		minWidth: 0,
		paddingTop: tokens.spacingVerticalXS,
	},
});

export type ModelEntryCardProps = {
	name: string;
	/** Secondary line under the name (creator and downloads, file path...); inline content. */
	description?: ReactNode;
	previewUrl: string | null;
	badges?: ReactNode;
	/** Actions over the bottom of the preview, revealed on hover or focus. */
	previewActions?: ReactNode;
	children?: ReactNode;
	/** Opens the entry in the detail panel (the name becomes a link button). */
	onOpen?: () => void;
	/** Key of the entry in the detail panel (the name is its opener); required with onOpen. */
	openerKey?: string;
	/** The entry is the one shown in the detail panel. */
	selected?: boolean;
};

export function ModelEntryCard({
	name,
	description,
	previewUrl,
	badges,
	previewActions,
	children,
	onOpen,
	openerKey,
	selected = false,
}: ModelEntryCardProps): JSX.Element {
	const styles = useStyles();
	const surface = useSurfaceStyles();
	const text = useTextStyles();
	const nameId = useId('model-entry-name-');
	const nameText = (
		<Body1Strong id={nameId} className={styles.name}>
			{name}
		</Body1Strong>
	);
	return (
		<Card
			className={mergeClasses(surface.card, styles.card, selected && surface.selected)}
			aria-labelledby={nameId}
			{...revealHostProps('card', selected)}
		>
			{/* The preview repeats the name link for the pointer only (the link is the keyboard way). */}
			<CardPreview className={mergeClasses(styles.preview, !previewUrl && styles.previewEmpty, onOpen && styles.clickable)} onClick={onOpen}>
				{previewUrl ? (
					<Image className={styles.picture} src={previewUrl} alt={name} fit="cover" loading="lazy" />
				) : (
					<div className={styles.placeholder}>
						<span className={styles.placeholderIcon}>
							<ImageOffRegular aria-hidden />
						</span>
					</div>
				)}
				{previewActions ? (
					<div className={styles.previewLayer}>
						<HoverActions
							scope="card"
							overlay={{ bottom: space.cardInset, start: space.cardInset }}
							className={styles.previewActions}
							onClick={(event) => event.stopPropagation()}
						>
							{previewActions}
						</HoverActions>
					</div>
				) : null}
			</CardPreview>
			<div className={styles.body}>
				{onOpen ? (
					<Link
						as="button"
						appearance="subtle"
						className={styles.nameLink}
						aria-current={selected ? 'true' : undefined}
						onClick={onOpen}
						{...(openerKey !== undefined ? detailOpenerProps(openerKey) : {})}
					>
						{nameText}
					</Link>
				) : (
					nameText
				)}
				{description ? <Caption1 className={mergeClasses(text.meta, styles.description)}>{description}</Caption1> : null}
				{badges ? <div className={styles.badges}>{badges}</div> : null}
				{children ? <div className={styles.content}>{children}</div> : null}
			</div>
		</Card>
	);
}
