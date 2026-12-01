// The versions of the edit chain ('Versions'): the chain's root (the original), then every edit made from it or from its
// edits, in creation order, as thumbnails. The source (the version being edited) has the 'current' frame; picking
// another makes it the source (edits branch from it). Arrow keys, Home and End move the focus between the versions.
// Thin view over the edit store.
import { Button, Caption1, makeStyles, mergeClasses, tokens, Tooltip } from '@fluentui/react-components';
import { useRef, type KeyboardEvent } from 'react';
import { outputThumbnailUrl } from '../../api/config';
import { EDIT_OPERATION_LABELS } from '../../domain/edits';
import { useEditStore } from '../../stores/editStore';
import { surfaces } from '../../ui/design';
import { useStateRingClasses } from '../../ui/stateStyles';
import { EDIT_LABELS, versionName } from './editLabels';
import type { PictureActionId } from '../../domain/pictureActions';
import { PictureContextMenu } from '../pictures/PictureActionsMenu';

const TILE = '64px';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		alignItems: 'center',
		gap: tokens.spacingHorizontalS,
		minWidth: 0,
		flexShrink: 0,
	},
	label: {
		color: tokens.colorNeutralForeground3,
		flexShrink: 0,
	},
	list: {
		display: 'flex',
		gap: tokens.spacingHorizontalXS,
		overflowX: 'auto',
		minWidth: 0,
		padding: tokens.spacingHorizontalXXS,
		margin: 0,
		listStyleType: 'none',
	},
	tile: {
		width: TILE,
		height: TILE,
		minWidth: TILE,
		padding: 0,
		overflow: 'hidden',
		borderRadius: tokens.borderRadiusMedium,
		backgroundColor: surfaces.stage,
		border: `${tokens.strokeWidthThick} solid transparent`,
	},
	picture: {
		display: 'block',
		width: '100%',
		height: '100%',
		objectFit: 'cover',
	},
});

/** A version's context menu: the picture's actions (Edit is a click here; the chain keeps its versions: no Move to
 *  trash). */
const VERSION_EXCEPT: readonly PictureActionId[] = ['edit', 'trash'];

export function EditVersions(): JSX.Element | null {
	const styles = useStyles();
	const ring = useStateRingClasses();
	const versions = useEditStore((state) => state.versions);
	const sourceId = useEditStore((state) => state.session?.sourceId ?? null);
	const selectVersion = useEditStore((state) => state.selectVersion);
	const list = useRef<HTMLUListElement>(null);
	if (versions.length === 0) {
		return null;
	}
	const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
		const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
		const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const target = { ArrowLeft: index - 1, ArrowUp: index - 1, ArrowRight: index + 1, ArrowDown: index + 1, Home: 0, End: buttons.length - 1 }[event.key];
		if (target !== undefined && buttons[target]) {
			event.preventDefault();
			buttons[target].focus();
		}
	};
	return (
		<div className={styles.root}>
			<Caption1 className={styles.label} id="edit-versions-label">
				{EDIT_LABELS.versions}
			</Caption1>
			<ul ref={list} className={styles.list} aria-labelledby="edit-versions-label" onKeyDown={onKeyDown}>
				{versions.map((version) => {
					const current = version.output_id === sourceId;
					const what = version.operation ? `${EDIT_OPERATION_LABELS[version.operation]} of #${version.source_output_id}` : 'The original';
					return (
						<PictureContextMenu key={version.output_id} picture={{ kind: 'output', outputId: version.output_id }} except={VERSION_EXCEPT}>
							<li>
								<Tooltip content={`#${version.output_id} · ${what}`} relationship="description">
									<Button
										className={mergeClasses(styles.tile, current && ring.current)}
										aria-label={versionName(version.output_id)}
										aria-current={current ? 'true' : undefined}
										onClick={() => void selectVersion(version.output_id)}
									>
										<img className={styles.picture} src={outputThumbnailUrl(version.output_id)} alt="" loading="lazy" draggable={false} />
									</Button>
								</Tooltip>
							</li>
						</PictureContextMenu>
					);
				})}
			</ul>
		</div>
	);
}
