// The command palette (Ctrl+K, "Go to anything or run a command"): a dialog with a search box over one list of every
// section, command, category and sub-prompt, character, story and scene, checkpoint, LoRA and output number (typed:
// '12' or '#0000000012'). The arrow keys move through the results (the search box keeps the focus:
// aria-activedescendant), Enter or a click runs one, Escape closes. Thin view over the command palette store and
// src/app/commandPalette.ts (the entries come from the owning stores; running one uses their actions).
import { Caption1, Dialog, DialogSurface, makeStyles, mergeClasses, SearchBox, tokens, useId } from '@fluentui/react-components';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { runPaletteTarget, usePaletteResults } from '../app/commandPalette';
import { useCommandPaletteStore } from '../stores/commandPaletteStore';
import { space, typeRoles } from '../ui/design';
import { COMMAND_PALETTE_LABELS } from './commandPaletteLabels';

const useStyles = makeStyles({
	surface: {
		width: '640px',
		maxWidth: 'calc(100vw - 96px)',
		padding: space.cardInset,
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalS,
		alignSelf: 'flex-start',
		marginTop: '12vh',
	},
	search: {
		width: '100%',
		maxWidth: 'none',
	},
	list: {
		margin: 0,
		padding: 0,
		listStyleType: 'none',
		maxHeight: '50vh',
		overflowY: 'auto',
	},
	option: {
		display: 'flex',
		alignItems: 'baseline',
		gap: tokens.spacingHorizontalS,
		padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
		borderRadius: tokens.borderRadiusMedium,
		cursor: 'pointer',
		minWidth: 0,
	},
	active: {
		backgroundColor: tokens.colorSubtleBackgroundHover,
	},
	label: {
		...typeRoles.body,
		flex: '0 1 auto',
		minWidth: 0,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	detail: {
		color: tokens.colorNeutralForeground3,
		flex: '1 1 auto',
		minWidth: 0,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	group: {
		color: tokens.colorNeutralForeground3,
		flexShrink: 0,
	},
	empty: {
		color: tokens.colorNeutralForeground3,
		padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
	},
});

export function CommandPalette(): JSX.Element {
	const styles = useStyles();
	const open = useCommandPaletteStore((state) => state.open);
	const query = useCommandPaletteStore((state) => state.query);
	const setQuery = useCommandPaletteStore((state) => state.setQuery);
	const close = useCommandPaletteStore((state) => state.close);
	const results = usePaletteResults();
	const [active, setActive] = useState(0);
	const listId = useId('palette-results-');
	useEffect(() => setActive(0), [query, open]);
	const current = results[Math.min(active, results.length - 1)];

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			setActive((index) => (results.length ? (index + step + results.length) % results.length : 0));
		} else if (event.key === 'Enter' && current) {
			event.preventDefault();
			runPaletteTarget(current.target);
		}
	};

	return (
		<Dialog open={open} onOpenChange={(_event, data) => (data.open ? undefined : close())}>
			<DialogSurface className={styles.surface} aria-label={COMMAND_PALETTE_LABELS.dialog}>
				<SearchBox
					className={styles.search}
					autoFocus
					value={query}
					onChange={(_event, data) => setQuery(data.value)}
					onKeyDown={onKeyDown}
					placeholder="Go to a section, category, prompt, character, story, model, LoRA or output number"
					aria-label={COMMAND_PALETTE_LABELS.search}
					role="combobox"
					aria-expanded
					aria-controls={listId}
					aria-activedescendant={current ? `${listId}-${current.id}` : undefined}
				/>
				{results.length === 0 ? (
					<Caption1 className={styles.empty}>Nothing matches.</Caption1>
				) : (
					<ul id={listId} role="listbox" aria-label={COMMAND_PALETTE_LABELS.results} className={styles.list}>
						{results.map((item, index) => (
							<li
								key={item.id}
								id={`${listId}-${item.id}`}
								role="option"
								aria-selected={item === current}
								className={mergeClasses(styles.option, item === current && styles.active)}
								onMouseMove={() => setActive(index)}
								onClick={() => runPaletteTarget(item.target)}
							>
								<span className={styles.label}>{item.label}</span>
								<Caption1 className={styles.detail}>{item.detail}</Caption1>
								<Caption1 className={styles.group}>{item.group}</Caption1>
							</li>
						))}
					</ul>
				)}
			</DialogSurface>
		</Dialog>
	);
}
