// One online search result as a tile of the results grid: preview of the picked version, name (opens the model in the
// detail panel), creator and a compact download count (ModelTileMeta), quiet kind / base model / NSFW / status badges
// (a version that cannot be installed says why in its status badge's tooltip), and the status-dependent
// action (InstallAction), which works without opening the detail panel: the everyday one (Download and use, Use) over
// the preview, revealed on hover or focus; a download in progress, a failure or the reason it cannot be installed in the
// tile's body, always in view. The version picker,
// files and trigger words are in the detail panel (ModelDetail). Thin view over the catalog store (usePickedVersion,
// useVersionStatus, selectedModelKey, selectModel) and the library store (selection state of the matching library
// entry).
import { Caption1, makeStyles, tokens, Tooltip } from '@fluentui/react-components';
import { ArrowDownloadRegular } from '@fluentui/react-icons';
import type { RemoteModel, RemoteModelVersion } from '../../api/types';
import { modelKey } from '../../domain/modelCatalog';
import { selectIsEntrySelected, useLibraryStore } from '../../stores/libraryStore';
import { useModelCatalogStore, usePickedVersion, useVersionStatus, type VersionStatus } from '../../stores/modelCatalogStore';
import { formatCompactCount, formatDownloads } from './format';
import { useVisuallyHiddenClass } from '../../ui/visuallyHidden';
import { InstallAction, isEverydayStatus } from './InstallAction';
import { BaseModelBadge, ModelKindBadge, NsfwBadge, SelectedBadge } from './ModelBadges';
import { ModelEntryCard } from './ModelEntryCard';
import { VersionStatusBadge } from './VersionStatusBadge';
import { itemFocusRing } from '../../ui/design';

const useStyles = makeStyles({
	muted: {
		color: tokens.colorNeutralForeground3,
	},
	action: {
		marginTop: 'auto',
	},
	meta: {
		display: 'inline-flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		columnGap: tokens.spacingHorizontalS,
	},
	downloads: {
		display: 'inline-flex',
		alignItems: 'center',
		gap: tokens.spacingHorizontalXXS,
		whiteSpace: 'nowrap',
	},
	focusableBadge: {
		...itemFocusRing(),
	},
});

/** The meta line of a tile: 'by <creator>' and the download count, compact ('120.4K'; read in full by assistive
 *  technology and in the tooltip). */
export function ModelTileMeta({ model }: { model: RemoteModel }): JSX.Element {
	const styles = useStyles();
	const visuallyHidden = useVisuallyHiddenClass();
	const full = formatDownloads(model.download_count);
	return (
		<span className={styles.meta}>
			{model.creator ? <span>by {model.creator}</span> : null}
			<span className={styles.downloads} title={full}>
				<ArrowDownloadRegular aria-hidden />
				<span aria-hidden>{formatCompactCount(model.download_count)}</span>
				<span className={visuallyHidden}>{full}</span>
			</span>
		</span>
	);
}

/** 'by <creator> · <n> downloads' (the creator part only when known). */
export function modelDescriptionText(model: RemoteModel): string {
	const downloads = formatDownloads(model.download_count);
	return model.creator ? `by ${model.creator} · ${downloads}` : downloads;
}

/** The shared VersionStatusBadge, except: no badge for 'remote' (the card offers 'Download and use'), and 'Selected'
 *  for a library entry selected for generation. Shared by the result cards and the detail panel. */
export function ResultStatusBadge({ model, status, reasonInTooltip = false }: { model: RemoteModel; status: VersionStatus; reasonInTooltip?: boolean }): JSX.Element | null {
	const styles = useStyles();
	const selected = useLibraryStore(selectIsEntrySelected(model.kind, status.libraryEntryId));
	if (status.kind === 'remote') {
		return null;
	}
	if (status.kind === 'in_library' && selected) {
		return <SelectedBadge />;
	}
	if (reasonInTooltip && status.kind === 'unavailable' && status.reason) {
		// Why it cannot be installed: the badge's description and tooltip (focusable, so the keyboard reaches it).
		return (
			<Tooltip content={status.reason} relationship="description">
				<VersionStatusBadge kind={status.kind} tabIndex={0} className={styles.focusableBadge} />
			</Tooltip>
		);
	}
	return <VersionStatusBadge kind={status.kind} />;
}

/** Kind, base model, NSFW and status badges of the version shown for a model (`reasonInTooltip`: a tile, where the
 *  status badge also says why a version cannot be installed). */
export function ResultBadges({
	model,
	version,
	status,
	reasonInTooltip = false,
}: {
	model: RemoteModel;
	version: RemoteModelVersion;
	status: VersionStatus;
	reasonInTooltip?: boolean;
}): JSX.Element {
	return (
		<>
			<ModelKindBadge kind={model.kind} />
			{version.base_model ? <BaseModelBadge baseModel={version.base_model} /> : null}
			{model.nsfw ? <NsfwBadge /> : null}
			<ResultStatusBadge model={model} status={status} reasonInTooltip={reasonInTooltip} />
		</>
	);
}

type CardOpening = { onOpen: () => void; openerKey: string; selected: boolean };

function VersionCard({ model, version, opening }: { model: RemoteModel; version: RemoteModelVersion; opening: CardOpening }): JSX.Element {
	const styles = useStyles();
	const status = useVersionStatus(model, version);
	const everyday = isEverydayStatus(status);
	return (
		<ModelEntryCard
			name={model.name}
			description={<ModelTileMeta model={model} />}
			previewUrl={version.images[0]?.url ?? null}
			badges={<ResultBadges model={model} version={version} status={status} reasonInTooltip />}
			previewActions={everyday ? <InstallAction model={model} version={version} status={status} onPicture /> : undefined}
			{...opening}
		>
			{everyday || status.kind === 'unavailable' ? null : (
				<div className={styles.action}>
					<InstallAction model={model} version={version} status={status} tile />
				</div>
			)}
		</ModelEntryCard>
	);
}

export function ModelResultCard({ model }: { model: RemoteModel }): JSX.Element {
	const styles = useStyles();
	const version = usePickedVersion(model);
	const key = modelKey(model);
	const selected = useModelCatalogStore((state) => state.selectedModelKey === key);
	const selectModel = useModelCatalogStore((state) => state.selectModel);
	const opening: CardOpening = { onOpen: () => selectModel(key), openerKey: key, selected };
	if (!version) {
		return (
			<ModelEntryCard
				name={model.name}
				description={<ModelTileMeta model={model} />}
				previewUrl={null}
				badges={
					<>
						<ModelKindBadge kind={model.kind} />
						{model.nsfw ? <NsfwBadge /> : null}
					</>
				}
				{...opening}
			>
				<Caption1 className={styles.muted}>No version available.</Caption1>
			</ModelEntryCard>
		);
	}
	return <VersionCard model={model} version={version} opening={opening} />;
}
