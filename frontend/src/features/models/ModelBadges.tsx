// Descriptive badges of models and images: kind, base model, version name, local file, NSFW, not supported locally,
// the family a LoRA is made for, a missing LoRA file and selected for generation. The single owner of their look
// (appearance, color, icon), shared by the model result cards and detail panel, the local library entries, the LoRA
// picker and lists, and the image detail panel. File statuses ('In library', 'On disk', ...) are VersionStatusBadge's
// (VersionStatusBadge.tsx).
//
// Calm: they are quiet labels (Fluent 'ghost' badges: colored text and icon, no box), not chips; only NSFW keeps a
// tint (a warning to notice). Every look reads in both themes (text contrast 4.5:1, checked by the e2e suite).
import { Badge, makeStyles, tokens } from '@fluentui/react-components';
import { CheckmarkCircleRegular, DocumentRegular, EyeOffRegular, WarningRegular } from '@fluentui/react-icons';
import type { ModelArchitecture, ModelKind } from '../../api/types';
import type { LoraFit } from '../../domain/loraIndex';
import { ARCHITECTURE_LABELS, MODEL_KIND_LABELS } from '../../domain/modelCatalog';

/** The text of a quiet brand badge: Fluent's ghost brand text is just under 4.5:1 on a dark card; its second brand
 *  foreground reads on every surface of both themes. */
export const useQuietBadgeStyles = makeStyles({
	brand: {
		color: tokens.colorBrandForeground2,
		'& .fui-Badge__icon': { color: tokens.colorBrandForeground2 },
	},
});

/** Checkpoint / LoRA / Embedding (MODEL_KIND_LABELS). */
export function ModelKindBadge({ kind }: { kind: ModelKind }): JSX.Element {
	const quiet = useQuietBadgeStyles();
	return (
		<Badge appearance="ghost" color="brand" className={quiet.brand}>
			{MODEL_KIND_LABELS[kind]}
		</Badge>
	);
}

/** The provider's base model (e.g. 'SDXL 1.0'). */
export function BaseModelBadge({ baseModel }: { baseModel: string }): JSX.Element {
	return (
		<Badge appearance="ghost" color="informative">
			{baseModel}
		</Badge>
	);
}

/** The provider's version name (e.g. 'v1.2'). */
export function VersionNameBadge({ name }: { name: string }): JSX.Element {
	return (
		<Badge appearance="ghost" color="informative">
			{name}
		</Badge>
	);
}

/** A library entry added from disk (no provenance). */
export function LocalFileBadge(): JSX.Element {
	return (
		<Badge appearance="ghost" color="informative" icon={<DocumentRegular />}>
			Local file
		</Badge>
	);
}

/** NSFW model or image. */
export function NsfwBadge(): JSX.Element {
	return (
		<Badge appearance="tint" color="danger" icon={<EyeOffRegular />}>
			NSFW
		</Badge>
	);
}

/** Made with a base model the local runtime cannot load. */
export function NotSupportedLocallyBadge(): JSX.Element {
	return (
		<Badge appearance="ghost" color="warning" icon={<WarningRegular />}>
			Not supported locally
		</Badge>
	);
}

/** The family a model or a LoRA is made for (ARCHITECTURE_LABELS): brand when it fits the selected model, quiet
 *  otherwise. */
export function ArchitectureBadge({ architecture, fit }: { architecture: ModelArchitecture; fit: LoraFit }): JSX.Element {
	const quiet = useQuietBadgeStyles();
	return fit === 'fits' ? (
		<Badge appearance="ghost" color="brand" className={quiet.brand}>
			{ARCHITECTURE_LABELS[architecture]}
		</Badge>
	) : (
		<Badge appearance="ghost" color="informative">
			{ARCHITECTURE_LABELS[architecture]}
		</Badge>
	);
}

/** A library LoRA whose file the last scan of the LoRA folders did not find (moved or deleted). */
export function FileMissingBadge(): JSX.Element {
	return (
		<Badge appearance="ghost" color="warning" icon={<WarningRegular />}>
			File missing
		</Badge>
	);
}

/** The library entry is selected for generation. */
export function SelectedBadge(): JSX.Element {
	const quiet = useQuietBadgeStyles();
	return (
		<Badge appearance="ghost" color="brand" className={quiet.brand} icon={<CheckmarkCircleRegular />}>
			Selected
		</Badge>
	);
}
