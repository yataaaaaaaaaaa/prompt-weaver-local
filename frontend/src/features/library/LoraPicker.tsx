// The LoRA picker: a Combobox proposing the LoRA files of the LoRA folders (the LoRA index) and the library LoRAs outside
// them, ranked for the typed words and the selected model (useLoraPickerOptions: src/domain/loraIndex.ts), each with its
// sub-folder and the family it was made for. Picking one puts it into the library when needed (loraIndexStore.pickLora)
// and hands its library id to the owner (`onPick`: the LoRA selection, a character's or a scene's LoRAs): no file
// dialog. Opening it scans the folders again (cheap: only new or changed files are read), so a file dropped in a folder
// shows up. Rescan and the LoRA folders (a popover with the folder field) are revealed while the picker is hovered or
// focused. LoRAs already in the owner's list show but cannot be picked again. At most LORA_PICKER_LIMIT options show:
// typing narrows the rest. Local (ephemeral) state: the typed text.
import {
	Body1,
	Button,
	Caption1,
	Combobox,
	makeStyles,
	Option,
	Popover,
	PopoverSurface,
	PopoverTrigger,
	Spinner,
	Subtitle2,
	tokens,
	Tooltip,
} from '@fluentui/react-components';
import { ArrowSyncRegular, FolderRegular } from '@fluentui/react-icons';
import { useMemo, useState } from 'react';
import { loraFit, loraOptionDetail, type LoraPickerOption } from '../../domain/loraIndex';
import { useLoraIndexStore, useLoraPickerOptions } from '../../stores/loraIndexStore';
import { HoverActions, revealHostProps } from '../../ui/HoverActions';
import { ArchitectureBadge } from '../models/ModelBadges';
import { LoraFoldersField } from './LoraFoldersField';
import { LORA_PICKER_LABELS } from './loraPickerLabels';

/** The value of the status lines of the list (never an option to pick). */
const STATUS_VALUE = 'lora-picker-status';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		alignItems: 'center',
		gap: tokens.spacingHorizontalXXS,
		minWidth: 0,
	},
	combobox: {
		flex: '1 1 auto',
		minWidth: 0,
	},
	option: {
		display: 'flex',
		flexDirection: 'column',
		minWidth: 0,
	},
	optionName: {
		overflowWrap: 'anywhere',
	},
	optionDetail: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		columnGap: tokens.spacingHorizontalS,
		minWidth: 0,
	},
	muted: {
		color: tokens.colorNeutralForeground3,
		overflowWrap: 'anywhere',
	},
	surface: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalM,
		width: '380px',
		maxWidth: '90vw',
		boxSizing: 'border-box',
	},
	title: {
		margin: 0,
	},
});

function LoraOptionView({ option, picked }: { option: LoraPickerOption; picked: boolean }): JSX.Element {
	const styles = useStyles();
	const modelArchitecture = useLoraIndexStore((state) => state.index?.model_architecture ?? null);
	const detail = loraOptionDetail(option);
	return (
		<Option value={option.value} text={option.name} disabled={picked}>
			<div className={styles.option}>
				<div className={styles.optionName}>
					<Body1>{option.name}</Body1>
				</div>
				{detail || option.architecture ? (
					<div className={styles.optionDetail}>
						{detail ? <Caption1 className={styles.muted}>{detail}</Caption1> : null}
						{option.architecture ? <ArchitectureBadge architecture={option.architecture} fit={loraFit(option.architecture, modelArchitecture)} /> : null}
					</div>
				) : null}
			</div>
		</Option>
	);
}

/** What the list says besides its options: why nothing shows, or how many more match. */
function useStatusText(query: string, shown: number, total: number): string | null {
	const error = useLoraIndexStore((state) => state.error);
	const firstScan = useLoraIndexStore((state) => state.scanning && state.index === null);
	if (shown > 0) {
		return total > shown ? `${total - shown} more: type to narrow the list` : null;
	}
	if (error) {
		return `The LoRA folders could not be scanned: ${error}`;
	}
	if (firstScan) {
		return 'Scanning your LoRA folders…';
	}
	return query.trim() ? 'No LoRA matches.' : 'No LoRA in your LoRA folders yet: add a folder with LoRA folders.';
}

function LoraFoldersButton(): JSX.Element {
	const styles = useStyles();
	return (
		<Popover positioning="below-end" withArrow trapFocus>
			<PopoverTrigger disableButtonEnhancement>
				<Tooltip content={LORA_PICKER_LABELS.folders} relationship="label">
					<Button appearance="subtle" icon={<FolderRegular />} />
				</Tooltip>
			</PopoverTrigger>
			<PopoverSurface className={styles.surface} aria-label={LORA_PICKER_LABELS.folders}>
				<Subtitle2 as="h2" className={styles.title}>
					{LORA_PICKER_LABELS.folders}
				</Subtitle2>
				<LoraFoldersField />
			</PopoverSurface>
		</Popover>
	);
}

export type LoraPickerProps = {
	/** Library ids already in the owner's list (shown, not pickable again). */
	pickedIds: readonly string[];
	/** Called with the library id of the picked LoRA (put into the library first when needed). */
	onPick: (loraId: string) => void;
};

export function LoraPicker({ pickedIds, onPick }: LoraPickerProps): JSX.Element {
	const styles = useStyles();
	const [query, setQuery] = useState('');
	const { shown, total } = useLoraPickerOptions(query);
	const scanning = useLoraIndexStore((state) => state.scanning);
	const refresh = useLoraIndexStore((state) => state.refresh);
	const pickLora = useLoraIndexStore((state) => state.pickLora);
	const picked = useMemo(() => new Set(pickedIds), [pickedIds]);
	const byValue = useMemo(() => new Map(shown.map((option) => [option.value, option])), [shown]);
	const status = useStatusText(query, shown.length, total);
	return (
		<div className={styles.root} {...revealHostProps('field')}>
			<Combobox
				aria-label={LORA_PICKER_LABELS.add}
				className={styles.combobox}
				placeholder={LORA_PICKER_LABELS.placeholder}
				value={query}
				selectedOptions={[]}
				onChange={(event) => setQuery(event.target.value)}
				onOpenChange={(_event, data) => {
					if (data.open) {
						void refresh();
					}
				}}
				onOptionSelect={(_event, data) => {
					const option = data.optionValue ? byValue.get(data.optionValue) : undefined;
					if (option) {
						onPick(pickLora(option));
					}
					setQuery('');
				}}
			>
				{shown.map((option) => (
					<LoraOptionView key={option.value} option={option} picked={option.loraId !== null && picked.has(option.loraId)} />
				))}
				{status ? (
					<Option value={STATUS_VALUE} text="" disabled>
						{status}
					</Option>
				) : null}
			</Combobox>
			<HoverActions scope="field">
				<Tooltip content={LORA_PICKER_LABELS.rescan} relationship="label">
					<Button appearance="subtle" icon={scanning ? <Spinner size="extra-tiny" /> : <ArrowSyncRegular />} onClick={() => void refresh()} />
				</Tooltip>
				<LoraFoldersButton />
			</HoverActions>
		</div>
	);
}
