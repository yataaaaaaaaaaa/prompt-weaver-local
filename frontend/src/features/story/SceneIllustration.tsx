// The picture part of the scene details: the chosen variant (the output's picture, fitted, named 'Illustration of
// <title>'), its status, Generate / Regenerate (the primary action), Cancel while the scene is generated (with the
// generation progress), 'Use the current output' (the output shown in Create becomes a variant and the picture), 'Edit
// picture' (opens the picture in the Edit section, which can make an edit the scene's picture), and
// the variants (every output generated for or added to the scene; picking one makes it the picture; Remove takes one
// off the scene, the output is kept, and when it was the picture the latest remaining variant becomes the picture).
// Thin view over the story, outputs and tasks stores.
import { Button, Caption1, makeStyles, mergeClasses, ProgressBar, tokens, Tooltip } from '@fluentui/react-components';
import { DismissRegular, ImageAddRegular, ImageArrowBackRegular, ImageEditRegular } from '@fluentui/react-icons';
import { useRef } from 'react';
import { outputImageUrl, outputThumbnailUrl } from '../../api/config';
import type { Scene } from '../../api/types';
import { availableVariantIds, sceneIllustrationId } from '../../domain/stories';
import { useEditStore } from '../../stores/editStore';
import { useOutputsStore } from '../../stores/outputsStore';
import { useOutputIdSet, useSceneStatus, useStoryStore } from '../../stores/storyStore';
import { useGenerationProgress } from '../../stores/tasksStore';
import { useActionClasses, useStateRingClasses } from '../../ui/stateStyles';
import { GenerateSceneButton } from './SceneActions';
import { SceneStatusBadge } from './SceneStatusBadge';
import { removeVariantName, sceneIllustrationName, sceneVariantName, STORY_LABELS } from './storyLabels';
import { radius, surfaces } from '../../ui/design';
import type { PictureActionId } from '../../domain/pictureActions';
import { HoverActions, revealHostProps } from '../../ui/HoverActions';
import { PictureActionsMenu, PictureContextMenu } from '../pictures/PictureActionsMenu';

const VARIANT_SIZE = '56px';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalS,
		minWidth: 0,
	},
	canvas: {
		position: 'relative',
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		height: '280px',
		borderRadius: radius.card,
		overflow: 'hidden',
		backgroundColor: surfaces.stage,
		color: tokens.colorNeutralForeground3,
	},
	picture: {
		display: 'block',
		maxWidth: '100%',
		maxHeight: '100%',
		objectFit: 'contain',
	},
	placeholder: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		gap: tokens.spacingVerticalXS,
		fontSize: tokens.fontSizeHero800,
	},
	status: {
		position: 'absolute',
		top: tokens.spacingVerticalS,
		right: tokens.spacingHorizontalS,
	},
	actions: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: tokens.spacingHorizontalS,
	},
	variantsLabel: {
		color: tokens.colorNeutralForeground2,
	},
	variants: {
		display: 'flex',
		flexWrap: 'wrap',
		gap: tokens.spacingHorizontalXS,
		':focus-visible': {
			outline: `${tokens.strokeWidthThick} solid ${tokens.colorStrokeFocus2}`,
		},
	},
	variantTile: {
		position: 'relative',
	},
	removeVariant: {
		minWidth: '24px',
		width: '24px',
		height: '24px',
		padding: 0,
		borderRadius: tokens.borderRadiusCircular,
		backgroundColor: tokens.colorNeutralBackground1,
		boxShadow: tokens.shadow4,
	},
	variant: {
		width: VARIANT_SIZE,
		height: VARIANT_SIZE,
		minWidth: VARIANT_SIZE,
		padding: 0,
		overflow: 'hidden',
		border: `${tokens.strokeWidthThick} solid transparent`,
		borderRadius: tokens.borderRadiusMedium,
		backgroundColor: surfaces.stage,
	},
	variantPicture: {
		display: 'block',
		width: '100%',
		height: '100%',
		objectFit: 'cover',
	},
});

function SceneProgress(): JSX.Element {
	const progress = useGenerationProgress();
	return (
		<ProgressBar
			thickness="large"
			value={progress.value}
			aria-label="Generation progress"
			aria-valuetext={progress.total > 0 ? `Step ${progress.current} of ${progress.total}` : progress.message}
		/>
	);
}

/** A scene's pictures stay outputs of the scene: no Move to trash from here (a trashed picture would leave the scene
 *  without one); the picture's Edit is its own button. */
const SCENE_EXCEPT: readonly PictureActionId[] = ['trash'];
const SCENE_PICTURE_EXCEPT: readonly PictureActionId[] = ['edit', 'trash'];

/** `onLastRemoved`: where the focus goes when the scene's last variant is removed (the group goes away). */
function Variants({ storyId, scene, onLastRemoved }: { storyId: string; scene: Scene; onLastRemoved: () => void }): JSX.Element | null {
	const sceneRef = { storyId, sceneId: scene.id, sceneTitle: scene.title };
	const styles = useStyles();
	const ring = useStateRingClasses();
	const outputIds = useOutputIdSet();
	const actions = useActionClasses();
	const chooseVariant = useStoryStore((state) => state.chooseVariant);
	const removeVariant = useStoryStore((state) => state.removeVariant);
	const group = useRef<HTMLDivElement>(null);
	const ids = availableVariantIds(scene, outputIds);
	if (ids.length === 0) {
		return null;
	}
	const remove = (outputId: string) => {
		// The focused button goes away: the focus stays on the variants, or moves to Generate with the last one.
		if (ids.length > 1) {
			group.current?.focus();
		} else {
			onLastRemoved();
		}
		void removeVariant(storyId, scene.id, outputId);
	};
	return (
		<>
			<Caption1 className={styles.variantsLabel} id={`variants-${scene.id}`}>
				{STORY_LABELS.variants} ({ids.length})
			</Caption1>
			<div ref={group} className={styles.variants} role="group" aria-labelledby={`variants-${scene.id}`} tabIndex={-1}>
				{ids.map((outputId) => {
					const chosen = outputId === scene.chosen_output_id;
					const removeLabel = removeVariantName(outputId);
					return (
						<PictureContextMenu key={outputId} picture={{ kind: 'output', outputId, scene: sceneRef }} except={SCENE_EXCEPT}>
							<span className={styles.variantTile} {...revealHostProps('row')}>
								<Tooltip content={chosen ? `#${outputId}, the scene's picture` : `Use #${outputId} as the scene's picture`} relationship="description">
									<Button
										className={mergeClasses(styles.variant, chosen && ring.current)}
										aria-label={sceneVariantName(outputId)}
										aria-pressed={chosen}
										onClick={() => (chosen ? undefined : void chooseVariant(storyId, scene.id, outputId))}
									>
										<img className={styles.variantPicture} src={outputThumbnailUrl(outputId)} alt="" loading="lazy" draggable={false} />
									</Button>
								</Tooltip>
								<HoverActions scope="row" overlay={{ top: '2px', end: '2px' }}>
									<Tooltip content={`${removeLabel}: take it off the scene (the output is kept)`} relationship="description">
										<Button
											appearance="subtle"
											size="small"
											className={mergeClasses(styles.removeVariant, actions.subtle.danger)}
											icon={<DismissRegular fontSize={12} />}
											aria-label={removeLabel}
											onClick={() => remove(outputId)}
										/>
									</Tooltip>
								</HoverActions>
							</span>
						</PictureContextMenu>
					);
				})}
			</div>
		</>
	);
}

export function SceneIllustration({ storyId, scene }: { storyId: string; scene: Scene }): JSX.Element {
	const styles = useStyles();
	const actions = useActionClasses();
	const outputIds = useOutputIdSet();
	const status = useSceneStatus(storyId, scene);
	const currentOutputId = useOutputsStore((state) => state.currentId);
	const addVariant = useStoryStore((state) => state.addVariant);
	const cancelGeneration = useStoryStore((state) => state.cancelGeneration);
	const openEdit = useEditStore((state) => state.open);
	const illustration = sceneIllustrationId(scene, outputIds);
	const busy = status === 'generating' || status === 'queued';
	const actionsRef = useRef<HTMLDivElement>(null);

	return (
		<div className={styles.root} {...revealHostProps('card')}>
			<div className={styles.canvas}>
				{illustration ? (
					<img className={styles.picture} src={outputImageUrl(illustration)} alt={sceneIllustrationName(scene.title)} />
				) : (
					<span className={styles.placeholder}>
						<ImageAddRegular aria-hidden />
						<Caption1>No picture yet: generate it, or use an output.</Caption1>
					</span>
				)}
				<SceneStatusBadge status={status} className={styles.status} />
			</div>
			{status === 'generating' ? <SceneProgress /> : null}
			<div ref={actionsRef} className={styles.actions}>
				<GenerateSceneButton storyId={storyId} scene={scene} size="medium" appearance="primary" />
				{busy ? (
					<Button className={actions.filled.warning} icon={<DismissRegular />} onClick={() => void cancelGeneration()}>
						{STORY_LABELS.cancelGeneration}
					</Button>
				) : null}
				<Tooltip
					content={currentOutputId ? `Use output #${currentOutputId} of Create as this scene's picture` : 'No output is shown in Create'}
					relationship="description"
				>
					<Button
						icon={<ImageArrowBackRegular />}
						disabled={currentOutputId === null || currentOutputId === scene.chosen_output_id}
						onClick={() => (currentOutputId ? void addVariant(storyId, scene.id, currentOutputId) : undefined)}
					>
						{STORY_LABELS.useCurrentOutput}
					</Button>
				</Tooltip>
				{illustration ? (
					<Tooltip content="Edit this picture: extend it, change the expression, the pose or the angle" relationship="description">
						<Button
							icon={<ImageEditRegular />}
							onClick={() => void openEdit(illustration, { kind: 'scene', storyId, sceneId: scene.id, sceneTitle: scene.title })}
						>
							{STORY_LABELS.editPicture}
						</Button>
					</Tooltip>
				) : null}
				{illustration ? (
					<HoverActions scope="card">
						<PictureActionsMenu
							picture={{ kind: 'output', outputId: illustration, scene: { storyId, sceneId: scene.id, sceneTitle: scene.title } }}
							except={SCENE_PICTURE_EXCEPT}
						/>
					</HoverActions>
				) : null}
			</div>
			<Variants storyId={storyId} scene={scene} onLastRemoved={() => actionsRef.current?.querySelector('button')?.focus()} />
		</div>
	);
}
