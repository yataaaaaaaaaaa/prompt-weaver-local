// What the current edit uses with the source's model ('What this edit uses'), from the backend's rule
// (EditRequirements): each auxiliary model (ControlNet OpenPose, the pose estimator, the face detector, the IP-Adapter
// that keeps the identity), whether it is required or only improves the result, and its state: a quiet status line
// when it is on disk; otherwise 'Not installed' with Install (its download size: the user decides; the download manager
// fetches it, progress and Cancel while it runs), or why none fits the model (nothing to install). Thin view over the edit, aux
// models and tasks stores.
import { Button, Caption1, makeStyles, ProgressBar, tokens } from '@fluentui/react-components';
import { useEffect } from 'react';
import type { EditNeed } from '../../api/types';
import { selectAuxModelFailure, selectAuxModelTaskIds, selectIsAuxModelInstalling, useAuxModelsStore } from '../../stores/auxModelsStore';
import { selectOperationSupport, useEditStore } from '../../stores/editStore';
import { useDownloadProgress } from '../../stores/tasksStore';
import { formatBytes, formatTransfer } from '../models/format';
import { GroupHeader } from '../../ui/GroupHeader';
import { StatusLine } from '../../ui/StatusLine';
import { useActionClasses } from '../../ui/stateStyles';
import { EDIT_LABELS } from './editLabels';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalS,
		minWidth: 0,
	},
	list: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalS,
		margin: 0,
		padding: 0,
		listStyleType: 'none',
	},
	progress: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalXXS,
	},
	meta: {
		color: tokens.colorNeutralForeground3,
	},
	error: {
		color: tokens.colorPaletteRedForeground1,
	},
});

/** 'Face detector (optional)': what a need is, and whether the edit runs without it. */
export function needTitle(need: Pick<EditNeed, 'label' | 'required'>): string {
	return need.required ? need.label : `${need.label} (optional)`;
}

function NeedDownload({ taskId }: { taskId: string }): JSX.Element | null {
	const styles = useStyles();
	const progress = useDownloadProgress(taskId);
	if (!progress) {
		return null;
	}
	return (
		<div className={styles.progress}>
			<ProgressBar value={progress.ratio ?? undefined} thickness="medium" aria-label="Download progress" />
			<Caption1 className={styles.meta}>{formatTransfer(progress.current, progress.total)}</Caption1>
		</div>
	);
}

function Need({ need }: { need: EditNeed }): JSX.Element {
	const styles = useStyles();
	const actions = useActionClasses();
	const installNeed = useEditStore((state) => state.installNeed);
	const cancelNeed = useEditStore((state) => state.cancelNeed);
	const installing = useAuxModelsStore(selectIsAuxModelInstalling(need.aux_model_id));
	const taskIds = useAuxModelsStore(selectAuxModelTaskIds(need.aux_model_id));
	const failure = useAuxModelsStore(selectAuxModelFailure(need.aux_model_id));
	const title = needTitle(need);
	if (need.ready) {
		return (
			<li>
				<StatusLine intent="success">{`${title}: ready`}</StatusLine>
			</li>
		);
	}
	const downloading = installing || need.downloading;
	const canInstall = need.aux_model_id !== null;
	return (
		<li className={styles.progress}>
			<StatusLine
				intent={need.required ? 'warning' : 'info'}
				actions={
					canInstall ? (
						downloading ? (
							<Button size="small" appearance="subtle" className={actions.subtle.warning} onClick={() => void cancelNeed(need.aux_model_id!)}>
								Cancel
							</Button>
						) : (
							<Button size="small" onClick={() => void installNeed(need.aux_model_id!)}>
								{need.download_bytes > 0 ? `Install (${formatBytes(need.download_bytes)})` : 'Install'}
							</Button>
						)
					) : null
				}
			>
				{downloading ? `${title}: downloading` : canInstall ? `${title}: not installed` : `${title}: ${need.reason ?? 'not available'}`}
			</StatusLine>
			{taskIds
				.split(' ')
				.filter(Boolean)
				.map((taskId) => (
					<NeedDownload key={taskId} taskId={taskId} />
				))}
			{failure ? <Caption1 className={styles.error}>{failure}</Caption1> : null}
		</li>
	);
}

export function EditNeeds(): JSX.Element | null {
	const styles = useStyles();
	const tool = useEditStore((state) => state.tool);
	const support = useEditStore(selectOperationSupport(tool));
	const auxStatus = useAuxModelsStore((state) => state.loadStatus);
	const refreshAux = useAuxModelsStore((state) => state.refresh);
	useEffect(() => {
		if (auxStatus === 'idle') {
			void refreshAux();
		}
	}, [auxStatus, refreshAux]);
	if (!support || support.needs.length === 0) {
		return null;
	}
	return (
		<section className={styles.root} aria-labelledby="edit-needs-title">
			<GroupHeader
				id="edit-needs-title"
				title={EDIT_LABELS.needs}
				info="Some edits use extra models next to the checkpoint: a ControlNet to follow a pose, annotators to find the pose or the face, an IP-Adapter to keep the character's look. They are downloaded once into the ComfyUI model folders; files already there are reused."
			/>
			<ul className={styles.list}>
				{support.needs.map((need) => (
					<Need key={`${need.purpose}:${need.aux_model_id ?? ''}`} need={need} />
				))}
			</ul>
		</section>
	);
}
