// The Models section's local library: the checkpoints and LoRAs of the library store as card grids, with their
// provenance (preview, base model, version, trigger words) or a 'Local file' badge, their file path (wrapping between
// folder names), 'Use' of a checkpoint over its preview, revealed on hover or focus (catalog store
// applyLibraryCheckpoint: the current model, with 'Go to Create'), 'Use by default' and Remove (danger action, revealed
// on hover or focus) of a LoRA, with the File missing mark when its file is gone; and the model folders reported by the
// backend (catalog store info) and the LoRA folders the LoRA index scans (LoraFoldersField), shown in the detail panel
// next to the grids (ModelFolders).
import { Body1, Button, Checkbox, makeStyles, tokens, Tooltip } from '@fluentui/react-components';
import { CheckmarkRegular, DeleteRegular } from '@fluentui/react-icons';
import type { ModelDirs, ModelKind, ModelSource, ModelSpec } from '../../api/types';
import { MODEL_KIND_LABELS } from '../../domain/modelCatalog';
import { selectIsEntrySelected, useLibraryStore } from '../../stores/libraryStore';
import { removeLora, useLoraRows, type LoraRow } from '../../stores/loraLinks';
import { useModelCatalogStore } from '../../stores/modelCatalogStore';
import { FactList } from '../../ui/FactList';
import { GroupHeader } from '../../ui/GroupHeader';
import { HoverActions } from '../../ui/HoverActions';
import { PaneSection } from '../../ui/PaneLayout';
import { useActionClasses } from '../../ui/stateStyles';
import { LoraFileMissingMark } from '../library/LoraFileMissingMark';
import { LoraFoldersField } from '../library/LoraFoldersField';
import { LORA_PICKER_LABELS } from '../library/loraPickerLabels';
import { BaseModelBadge, LocalFileBadge, SelectedBadge, VersionNameBadge } from './ModelBadges';
import { ModelEntryCard } from './ModelEntryCard';
import { RESULT_CARD_MIN_WIDTH } from './ModelResultsGrid';
import { PathText } from './PathText';
import { TriggerWords } from './TriggerWords';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalM,
		minWidth: 0,
	},
	list: {
		display: 'grid',
		gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${RESULT_CARD_MIN_WIDTH}), 1fr))`,
		gap: tokens.spacingHorizontalM,
		margin: 0,
		padding: 0,
		listStyleType: 'none',
	},
	item: {
		minWidth: 0,
	},
	folderPanel: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalM,
		padding: `${tokens.spacingVerticalL} ${tokens.spacingHorizontalL}`,
		minWidth: 0,
	},
	actions: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: tokens.spacingHorizontalS,
		marginTop: 'auto',
	},
	muted: {
		color: tokens.colorNeutralForeground3,
	},
});

/** Provenance badges (base model, version) or 'Local file' for entries added from disk. */
function SourceBadges({ source }: { source: ModelSource | null }): JSX.Element {
	if (!source) {
		return <LocalFileBadge />;
	}
	return (
		<>
			{source.base_model ? <BaseModelBadge baseModel={source.base_model} /> : null}
			{source.version_name ? <VersionNameBadge name={source.version_name} /> : null}
		</>
	);
}

type LibraryEntryProps = {
	entry: { name: string; path: string; source: ModelSource | null };
	/** More badges after the provenance ones. */
	badges?: JSX.Element;
	/** The entry's state and actions, in its body. */
	actions: JSX.Element | null;
	/** Its everyday action, over the preview (revealed on hover or focus). */
	previewActions?: JSX.Element;
};

function LibraryEntry({ entry, badges, actions, previewActions }: LibraryEntryProps): JSX.Element {
	const styles = useStyles();
	return (
		<li className={styles.item}>
			<ModelEntryCard
				name={entry.name}
				description={<PathText path={entry.path} />}
				previewUrl={entry.source?.preview_url ?? null}
				badges={
					<>
						<SourceBadges source={entry.source} />
						{badges}
					</>
				}
				previewActions={previewActions}
			>
				{entry.source ? <TriggerWords words={entry.source.trigger_words} /> : null}
				{actions ? <div className={styles.actions}>{actions}</div> : null}
			</ModelEntryCard>
		</li>
	);
}

function CheckpointEntry({ model }: { model: ModelSpec }): JSX.Element {
	const selected = useLibraryStore(selectIsEntrySelected('checkpoint', model.id));
	const applyLibraryCheckpoint = useModelCatalogStore((state) => state.applyLibraryCheckpoint);
	return (
		<LibraryEntry
			entry={model}
			actions={selected ? <SelectedBadge /> : null}
			previewActions={
				selected ? undefined : (
					<Button appearance="primary" icon={<CheckmarkRegular />} onClick={() => applyLibraryCheckpoint(model.id)}>
						Use
					</Button>
				)
			}
		/>
	);
}

function LoraEntry({ row }: { row: LoraRow }): JSX.Element {
	const actionClasses = useActionClasses();
	const setLoraSelected = useLibraryStore((state) => state.setLoraSelected);
	const { lora, selected } = row;
	const removeLabel = `Remove ${lora.name} from the library`;
	return (
		<LibraryEntry
			entry={lora}
			badges={<LoraFileMissingMark loraId={lora.id} />}
			actions={
				<>
					<Checkbox label="Use by default" checked={selected} onChange={(_event, data) => setLoraSelected(lora.id, data.checked === true)} />
					<HoverActions scope="card">
						<Tooltip content={removeLabel} relationship="label">
							<Button
								appearance="subtle"
								className={actionClasses.subtle.danger}
								icon={<DeleteRegular />}
								aria-label={removeLabel}
								onClick={() => removeLora(lora.id)}
							/>
						</Tooltip>
					</HoverActions>
				</>
			}
		/>
	);
}

/** What the model folders are (behind the info button of their heading). */
export const MODEL_FOLDERS_INFO = 'Downloads are saved in these folders, and files already there are found and used instead of being downloaded again.';
/** What the LoRA folders are (behind the info button of their heading). */
const LORA_FOLDERS_INFO =
	'The LoRA picker proposes every LoRA file of these folders and their sub-folders, scanned again whenever it opens. Add the folder where you keep your LoRAs.';

/** The model folders of the backend (detail panel of the local library): where the files are looked for and where
 *  downloads go. */
export function ModelFolders(): JSX.Element {
	const styles = useStyles();
	const modelDirs = useModelCatalogStore((state) => state.info?.model_dirs ?? null);
	return (
		<div className={styles.folderPanel}>
			<GroupHeader title="Model folders" level={2} info={MODEL_FOLDERS_INFO} />
			<FolderList modelDirs={modelDirs} />
			<GroupHeader title={LORA_PICKER_LABELS.folders} level={2} info={LORA_FOLDERS_INFO} />
			<LoraFoldersField />
		</div>
	);
}

function FolderList({ modelDirs }: { modelDirs: ModelDirs | null }): JSX.Element {
	const styles = useStyles();
	if (!modelDirs) {
		return <Body1 className={styles.muted}>The model folders are shown once the model providers are loaded.</Body1>;
	}
	const kinds = Object.entries(MODEL_KIND_LABELS) as Array<[ModelKind, string]>;
	return <FactList label="Model folders" facts={kinds.map(([kind, label]) => ({ term: label, value: <PathText path={modelDirs[kind]} /> }))} />;
}

export function LocalLibraryView(): JSX.Element {
	const styles = useStyles();
	const models = useLibraryStore((state) => state.models);
	const loraRows = useLoraRows();
	return (
		<div className={styles.root}>
			<PaneSection title="Checkpoints">
				{models.length > 0 ? (
					<ul className={styles.list} aria-label="Checkpoints">
						{models.map((model) => (
							<CheckpointEntry key={model.id} model={model} />
						))}
					</ul>
				) : (
					<Body1 className={styles.muted}>No checkpoint in the library.</Body1>
				)}
			</PaneSection>
			<PaneSection title="LoRAs">
				{loraRows.length > 0 ? (
					<ul className={styles.list} aria-label="LoRAs">
						{loraRows.map((row) => (
							<LoraEntry key={row.lora.id} row={row} />
						))}
					</ul>
				) : (
					<Body1 className={styles.muted}>No LoRA in the library.</Body1>
				)}
			</PaneSection>
		</div>
	);
}
