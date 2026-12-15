// A list of LoRAs with their weights, as a labelled group: one row per LoRA (its library name, the File missing mark
// when its file is gone, the shared LoraWeightField, Remove with the danger intent) and the LoRA picker (the LoRA files
// of the LoRA folders and the library; LoRAs already listed show but cannot be picked again). Presentational: the owner
// passes the items and its store actions (the character editor's form LoRAs, a story scene's LoRAs).
import { Body1, Button, InfoLabel, makeStyles, tokens, Tooltip, useId } from '@fluentui/react-components';
import { DeleteRegular } from '@fluentui/react-icons';
import { useMemo } from 'react';
import type { LoraWeight } from '../../api/types';
import { useLoraName } from '../../stores/libraryStore';
import { useActionClasses } from '../../ui/stateStyles';
import { LoraFileMissingMark } from './LoraFileMissingMark';
import { LoraPicker } from './LoraPicker';
import { LoraWeightField } from './LoraWeightField';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalXS,
		minWidth: 0,
	},
	list: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalXXS,
		margin: 0,
		padding: 0,
		listStyleType: 'none',
	},
	row: {
		display: 'flex',
		alignItems: 'center',
		gap: tokens.spacingHorizontalS,
		minWidth: 0,
		paddingLeft: tokens.spacingHorizontalS,
		borderRadius: tokens.borderRadiusMedium,
		':hover': {
			backgroundColor: tokens.colorSubtleBackgroundHover,
		},
	},
	name: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		columnGap: tokens.spacingHorizontalS,
		flex: '1 1 auto',
		minWidth: 0,
		overflowWrap: 'anywhere',
	},
});

export type WeightedLorasFieldProps = {
	/** The group's label ('LoRAs'). */
	label: string;
	/** The list's accessible name ('Character LoRAs'). */
	listLabel: string;
	/** What the list does (the label's info button). */
	info: string;
	items: readonly LoraWeight[];
	onAdd: (loraId: string) => void;
	onRemove: (loraId: string) => void;
	onWeight: (loraId: string, weight: number) => void;
};

function LoraRow({ item, onRemove, onWeight }: { item: LoraWeight } & Pick<WeightedLorasFieldProps, 'onRemove' | 'onWeight'>): JSX.Element {
	const styles = useStyles();
	const intents = useActionClasses();
	// A LoRA no longer in the library shows its id.
	const name = useLoraName(item.id);
	const removeLabel = `Remove ${name}`;
	return (
		<li className={styles.row}>
			<span className={styles.name}>
				<Body1>{name}</Body1>
				<LoraFileMissingMark loraId={item.id} />
			</span>
			<LoraWeightField value={item.weight} name={name} onCommit={(weight) => onWeight(item.id, weight)} />
			<Tooltip content={removeLabel} relationship="label">
				<Button appearance="subtle" size="small" className={intents.subtle.danger} icon={<DeleteRegular />} aria-label={removeLabel} onClick={() => onRemove(item.id)} />
			</Tooltip>
		</li>
	);
}

export function WeightedLorasField({ label, listLabel, info, items, onAdd, onRemove, onWeight }: WeightedLorasFieldProps): JSX.Element {
	const styles = useStyles();
	const labelId = useId('weighted-loras-');
	const pickedIds = useMemo(() => items.map((item) => item.id), [items]);

	return (
		<div className={styles.root} role="group" aria-labelledby={labelId}>
			<InfoLabel id={labelId} info={info}>
				{label}
			</InfoLabel>
			{items.length > 0 ? (
				<ul className={styles.list} aria-label={listLabel}>
					{items.map((item) => (
						<LoraRow key={item.id} item={item} onRemove={onRemove} onWeight={onWeight} />
					))}
				</ul>
			) : null}
			<LoraPicker pickedIds={pickedIds} onPick={onAdd} />
		</div>
	);
}
