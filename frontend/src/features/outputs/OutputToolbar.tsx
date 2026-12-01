// The output actions of the viewer (a Fluent Toolbar named 'Output actions'; arrow keys move between its buttons): the
// output number and position (always shown), then, revealed while the viewer is hovered or focused
// (src/ui/HoverActions.tsx), First / Previous / Next / Last, then the everyday picture actions as buttons (Copy prompt,
// Edit, Create character, Add to story: the names, hints and icons of THE picture actions, src/domain/pictureActions.ts),
// Undo, Move to trash (the red danger action, Undo restores it), the picture's whole action menu (⋯, the same menu as
// everywhere a picture appears: Remix, Use these LoRAs, Use as character reference, Export picture...) and the 'Output
// details' toggle of the details panel (layout store). Icon-only buttons named by their action; the tooltips add what
// they do and the keyboard shortcut (aria-keyshortcuts too). The toolbar wraps onto a second row in a narrow viewer.
// Thin view over the outputs, undo and layout stores and the picture actions.
import { Body1Strong, Caption1, makeStyles, Toolbar, ToolbarButton, ToolbarDivider, ToolbarToggleButton, tokens, Tooltip } from '@fluentui/react-components';
import { ArrowNext20Regular, ArrowPrevious20Regular, ArrowUndo20Regular, ChevronLeft20Regular, ChevronRight20Regular, PanelBottom20Regular } from '@fluentui/react-icons';
import { useMemo, type ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { AppCommand } from '../../app/commands';
import { PICTURE_ACTIONS, type PictureActionId, type PictureRef } from '../../domain/pictureActions';
import { runPictureAction } from '../../stores/pictureActions';
import { PictureActionsMenu } from '../pictures/PictureActionsMenu';
import { PICTURE_ACTION_ICONS } from '../pictures/pictureActionIcons';
import { AddToStoryButton } from '../story/AddToStoryButton';
import { useLayoutStore } from '../../stores/layoutStore';
import { selectNavigation, useOutputsStore } from '../../stores/outputsStore';
import { selectCanUndo, useUndoStore } from '../../stores/undoStore';
import { HoverActions } from '../../ui/HoverActions';
import { ariaKeyShortcuts, withShortcut } from '../../ui/keyboard';
import { useActionClasses } from '../../ui/stateStyles';
import { positionText } from './OutputDetailsList';
import { VIEWER_LABELS } from './viewerLabels';

const DETAILS_TOGGLE = { name: 'panels', value: 'details' } as const;

const useStyles = makeStyles({
	toolbar: {
		flexWrap: 'wrap',
		flexShrink: 0,
		rowGap: tokens.spacingVerticalXXS,
		minWidth: 0,
		paddingLeft: tokens.spacingHorizontalS,
		paddingRight: tokens.spacingHorizontalS,
	},
	position: {
		display: 'flex',
		alignItems: 'baseline',
		gap: tokens.spacingHorizontalS,
		paddingLeft: tokens.spacingHorizontalXS,
		paddingRight: tokens.spacingHorizontalS,
		whiteSpace: 'nowrap',
		fontVariantNumeric: 'tabular-nums',
	},
	id: {
		color: tokens.colorNeutralForeground2,
	},
	count: {
		color: tokens.colorNeutralForeground3,
	},
	group: {
		display: 'flex',
		alignItems: 'center',
	},
	end: {
		marginLeft: 'auto',
	},
});

type ActionButtonProps = {
	label: string;
	/** Tooltip text (defaults to the label); the shortcut of `command` is appended. */
	hint?: string;
	icon: ReactElement;
	disabled: boolean;
	onClick: () => void;
	command?: AppCommand;
	className?: string;
};

/** The toolbar button of a picture action (its name, hint and icon). */
function PictureActionButton({ id, picture, disabled, className }: { id: PictureActionId; picture: PictureRef | null; disabled: boolean; className?: string }): JSX.Element {
	const Icon = PICTURE_ACTION_ICONS[id];
	const spec = PICTURE_ACTIONS[id];
	return (
		<ActionButton
			label={spec.label}
			hint={spec.hint}
			icon={<Icon />}
			disabled={disabled || picture === null}
			className={className}
			onClick={() => picture && void runPictureAction(id, picture)}
		/>
	);
}

/** Outside Create's viewer the output would show there: no Show in Create. */
const VIEWER_EXCEPT: readonly PictureActionId[] = ['show-in-create'];

/** An icon-only toolbar button: named `label`; the tooltip shows the hint and the shortcut. */
function ActionButton({ label, hint, icon, disabled, onClick, command, className }: ActionButtonProps): JSX.Element {
	const text = hint ?? label;
	return (
		<Tooltip content={command ? withShortcut(text, command) : text} relationship={hint ? 'description' : 'inaccessible'}>
			<ToolbarButton
				aria-label={label}
				className={className}
				appearance="subtle"
				icon={icon}
				disabled={disabled}
				aria-keyshortcuts={command ? ariaKeyShortcuts(command) : undefined}
				onClick={onClick}
			/>
		</Tooltip>
	);
}

export function OutputToolbar(): JSX.Element {
	const styles = useStyles();
	const actions = useActionClasses();
	const navigation = useOutputsStore(useShallow(selectNavigation));
	const currentId = useOutputsStore((state) => state.currentId);
	const hasPrompt = useOutputsStore((state) => Boolean(state.record?.prompt));
	const hasRecord = useOutputsStore((state) => state.record !== null);
	const first = useOutputsStore((state) => state.first);
	const previous = useOutputsStore((state) => state.previous);
	const next = useOutputsStore((state) => state.next);
	const last = useOutputsStore((state) => state.last);
	const picture = useMemo<PictureRef | null>(() => (currentId !== null ? { kind: 'output', outputId: currentId } : null), [currentId]);
	const canUndo = useUndoStore(selectCanUndo);
	const undo = useUndoStore((state) => state.undo);
	const detailsOpen = useLayoutStore((state) => state.details.open);
	const setDetailsOpen = useLayoutStore((state) => state.setDetailsOpen);
	const hasCurrent = navigation.index >= 0;

	return (
		<Toolbar
			aria-label={VIEWER_LABELS.outputActions}
			size="small"
			className={styles.toolbar}
			checkedValues={{ [DETAILS_TOGGLE.name]: detailsOpen ? [DETAILS_TOGGLE.value] : [] }}
			onCheckedValueChange={(_event, data) => {
				if (data.name === DETAILS_TOGGLE.name) {
					setDetailsOpen(data.checkedItems.includes(DETAILS_TOGGLE.value));
				}
			}}
		>
			<div className={styles.position}>
				{currentId !== null && hasCurrent ? <Body1Strong className={styles.id}>#{currentId}</Body1Strong> : null}
				<Caption1 className={styles.count}>{positionText(navigation.index, navigation.count)}</Caption1>
			</div>
			<HoverActions scope="card" className={styles.group}>
				<ActionButton label="First output" icon={<ArrowPrevious20Regular />} disabled={!navigation.canFirst} onClick={() => void first()} />
				<ActionButton
					label="Previous output"
					icon={<ChevronLeft20Regular />}
					disabled={!navigation.canPrevious}
					command="output-previous"
					onClick={() => void previous()}
				/>
				<ActionButton label="Next output" icon={<ChevronRight20Regular />} disabled={!navigation.canNext} command="output-next" onClick={() => void next()} />
				<ActionButton label="Last output" icon={<ArrowNext20Regular />} disabled={!navigation.canLast} onClick={() => void last()} />
			</HoverActions>
			<HoverActions scope="card" className={styles.group}>
				<ToolbarDivider />
				<PictureActionButton id="copy-prompt" picture={picture} disabled={!hasPrompt} />
				<PictureActionButton id="edit" picture={picture} disabled={!hasRecord} />
				<PictureActionButton id="create-character" picture={picture} disabled={!hasRecord} />
				<AddToStoryButton />
				<ActionButton label="Undo" icon={<ArrowUndo20Regular />} disabled={!canUndo} command="undo" onClick={() => void undo()} />
				<PictureActionButton id="trash" picture={picture} disabled={!hasCurrent} className={actions.subtle.danger} />
				{picture !== null && hasRecord ? <PictureActionsMenu picture={picture} except={VIEWER_EXCEPT} size="small" /> : null}
			</HoverActions>
			<HoverActions scope="card" className={styles.end}>
				<Tooltip content="Show or hide the output details and used sub-prompts" relationship="description">
					<ToolbarToggleButton
						aria-label={VIEWER_LABELS.detailsToggle}
						appearance="subtle"
						icon={<PanelBottom20Regular />}
						name={DETAILS_TOGGLE.name}
						value={DETAILS_TOGGLE.value}
					/>
				</Tooltip>
			</HoverActions>
		</Toolbar>
	);
}
