// The LoRA folders the LoRA index scans: the app's own LoRA folder first (downloads land there; always scanned) and the
// user's own, each with what it holds (loraFolderSummary) and Remove for the user's; then a folder field to add one:
// type its path (Enter or Add folder) or Browse… inside the field (the desktop folder dialog). Through the LoRA index store (addFolder,
// removeFolder, browseFolder), which scans again; a refused folder shows the backend's reason under the field. Local
// (ephemeral) state: the typed path.
import { Body1, Button, Caption1, Field, Input, makeStyles, tokens, Tooltip } from '@fluentui/react-components';
import { DeleteRegular, FolderOpenRegular } from '@fluentui/react-icons';
import { useState } from 'react';
import type { LoraFolder } from '../../api/types';
import { loraFolderSummary } from '../../domain/loraIndex';
import { useLoraIndexStore } from '../../stores/loraIndexStore';
import { useActionClasses } from '../../ui/stateStyles';
import { PathText } from '../models/PathText';
import { LORA_PICKER_LABELS, removeFolderLabel } from './loraPickerLabels';

const NO_FOLDERS: LoraFolder[] = [];

const useStyles = makeStyles({
	root: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalM,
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
	folder: {
		display: 'flex',
		alignItems: 'flex-start',
		gap: tokens.spacingHorizontalS,
		minWidth: 0,
	},
	folderText: {
		display: 'flex',
		flexDirection: 'column',
		flex: '1 1 auto',
		minWidth: 0,
	},
	path: {
		overflowWrap: 'anywhere',
	},
	muted: {
		color: tokens.colorNeutralForeground3,
	},
});

function FolderRow({ folder }: { folder: LoraFolder }): JSX.Element {
	const styles = useStyles();
	const intents = useActionClasses();
	const removeFolder = useLoraIndexStore((state) => state.removeFolder);
	const label = removeFolderLabel(folder.path);
	return (
		<li className={styles.folder}>
			<span className={styles.folderText}>
				<Body1 className={styles.path}>
					<PathText path={folder.path} />
				</Body1>
				<Caption1 className={styles.muted}>{loraFolderSummary(folder)}</Caption1>
			</span>
			{folder.builtin ? null : (
				<Tooltip content={label} relationship="label">
					<Button appearance="subtle" size="small" className={intents.subtle.danger} icon={<DeleteRegular />} onClick={() => void removeFolder(folder.path)} />
				</Tooltip>
			)}
		</li>
	);
}

export function LoraFoldersField(): JSX.Element {
	const styles = useStyles();
	const folders = useLoraIndexStore((state) => state.index?.folders ?? NO_FOLDERS);
	const folderError = useLoraIndexStore((state) => state.folderError);
	const addFolder = useLoraIndexStore((state) => state.addFolder);
	const browseFolder = useLoraIndexStore((state) => state.browseFolder);
	const [draft, setDraft] = useState('');
	const add = async () => {
		if (await addFolder(draft)) {
			setDraft('');
		}
	};
	return (
		<div className={styles.root}>
			{folders.length > 0 ? (
				<ul className={styles.list} aria-label={LORA_PICKER_LABELS.folders}>
					{folders.map((folder) => (
						<FolderRow key={folder.path} folder={folder} />
					))}
				</ul>
			) : (
				<Caption1 className={styles.muted}>The folders show once they are scanned.</Caption1>
			)}
			<Field label={LORA_PICKER_LABELS.folderInput} validationState={folderError ? 'error' : 'none'} validationMessage={folderError ?? undefined}>
				<Input
					value={draft}
					placeholder="D:\LoRAs"
					onChange={(_event, data) => setDraft(data.value)}
					onKeyDown={(event) => {
						if (event.key === 'Enter') {
							event.preventDefault();
							void add();
						}
					}}
					contentAfter={
						<Tooltip content={LORA_PICKER_LABELS.browse} relationship="label">
							<Button appearance="transparent" size="small" icon={<FolderOpenRegular />} onClick={() => void browseFolder()} />
						</Tooltip>
					}
				/>
			</Field>
			<div>
				<Button disabled={!draft.trim()} onClick={() => void add()}>
					{LORA_PICKER_LABELS.addFolder}
				</Button>
			</div>
		</div>
	);
}
