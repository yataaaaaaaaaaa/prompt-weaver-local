// The Edit section (rail item Edit, Ctrl+6): easy edits of a generated picture. A full page on the section layout:
// the header holds the tool palette (Outpaint, Inpaint, Expression, Pose, Angle, Variation, Upscale) and, at its end,
// "Use as current output" (and "Use as scene picture" when the picture came from a story scene); the results region
// holds the canvas tools, the canvas (zoom and pan, the mask, the face, the skeleton, the outpainted area, before /
// after) and the versions of the edit chain; the detail panel the edit's settings and Generate edit. Without a picture
// there are no tools and no panel: an empty state says how to open one (Edit in Create's output actions or on a story
// scene's picture) and offers to edit Create's current output. Thin view over the edit and outputs stores.
import { Button, Caption1, makeStyles, tokens, Tooltip } from '@fluentui/react-components';
import { BookOpenRegular, ImageArrowBackRegular, ImageEditRegular } from '@fluentui/react-icons';
import { useRef } from 'react';
import { SECTION_LABELS } from '../../app/sections';
import { useEditStore } from '../../stores/editStore';
import { useNavigationStore } from '../../stores/navigationStore';
import { useOutputsStore } from '../../stores/outputsStore';
import { space } from '../../ui/design';
import { EmptyState } from '../../ui/EmptyState';
import { SectionLayout } from '../../ui/SectionLayout';
import { CanvasControls } from './CanvasControls';
import { EditCanvas, useCanvasView, useViewportSize } from './EditCanvas';
import { EDIT_LABELS } from './editLabels';
import { EditPanel } from './EditPanel';
import { EditToolPalette } from './EditToolPalette';
import { EditVersions } from './EditVersions';

const useStyles = makeStyles({
	workspace: {
		display: 'flex',
		flexDirection: 'column',
		gap: space.inline,
		height: '100%',
		minHeight: 0,
		minWidth: 0,
	},
	frame: {
		position: 'relative',
		flex: '1 1 0',
		minHeight: 0,
		minWidth: 0,
	},
	toolbarEnd: {
		display: 'flex',
		alignItems: 'center',
		gap: tokens.spacingHorizontalS,
		marginLeft: 'auto',
	},
	source: {
		color: tokens.colorNeutralForeground3,
		fontVariantNumeric: 'tabular-nums',
	},
	empty: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		height: '100%',
	},
});

function Workspace(): JSX.Element {
	const styles = useStyles();
	const frame = useRef<HTMLDivElement>(null);
	const viewport = useViewportSize(frame);
	const controls = useCanvasView(viewport);
	return (
		<div className={styles.workspace}>
			<CanvasControls controls={controls} viewport={viewport} />
			<div ref={frame} className={styles.frame}>
				<EditCanvas controls={controls} />
			</div>
			<EditVersions />
		</div>
	);
}

function Toolbar(): JSX.Element | null {
	const styles = useStyles();
	const session = useEditStore((state) => state.session);
	const useAsCurrentOutput = useEditStore((state) => state.useAsCurrentOutput);
	const useAsScenePicture = useEditStore((state) => state.useAsScenePicture);
	if (!session) {
		return null;
	}
	return (
		<>
			<EditToolPalette />
			<div className={styles.toolbarEnd}>
				<Caption1 className={styles.source}>#{session.sourceId}</Caption1>
				{session.origin.kind === 'scene' ? (
					<Tooltip content={`Make it the picture of ${session.origin.sceneTitle}`} relationship="description">
						<Button icon={<BookOpenRegular />} onClick={() => void useAsScenePicture()}>
							{EDIT_LABELS.useAsScenePicture}
						</Button>
					</Tooltip>
				) : null}
				<Tooltip content={`Show this version in ${SECTION_LABELS.create}'s viewer`} relationship="description">
					<Button icon={<ImageArrowBackRegular />} onClick={() => void useAsCurrentOutput()}>
						{EDIT_LABELS.useAsCurrent}
					</Button>
				</Tooltip>
			</div>
		</>
	);
}

function NoPicture(): JSX.Element {
	const styles = useStyles();
	const currentId = useOutputsStore((state) => state.currentId);
	const opening = useEditStore((state) => state.opening);
	const open = useEditStore((state) => state.open);
	const showSection = useNavigationStore((state) => state.showSection);
	return (
		<div className={styles.empty}>
			<EmptyState
				icon={ImageEditRegular}
				title="Edit a picture"
				emphasis
				actions={
					<>
						{currentId ? (
							<Button appearance="primary" disabled={opening} onClick={() => void open(currentId, { kind: 'create' })}>
								Edit the current output (#{currentId})
							</Button>
						) : null}
						<Button onClick={() => showSection('create')}>Go to {SECTION_LABELS.create}</Button>
					</>
				}
			>
				Open a picture with Edit in {SECTION_LABELS.create}'s output actions or on a story scene's picture: extend it, repaint an area, change the
				expression, the pose or the camera angle, make a variation or upscale it.
			</EmptyState>
		</div>
	);
}

export function EditSection(): JSX.Element {
	const hasSession = useEditStore((state) => state.session !== null);
	return (
		<SectionLayout
			title={SECTION_LABELS.edit}
			toolbar={<Toolbar />}
			results={hasSession ? <Workspace /> : <NoPicture />}
			resultsLabel={EDIT_LABELS.canvasRegion}
			detail={hasSession ? <EditPanel /> : null}
			detailLabel={hasSession ? EDIT_LABELS.settings : undefined}
		/>
	);
}
