// One sub-prompt of a category card: state icon (and a lock mark when a locked sub-prompt shows a stronger state) +
// inline-editable text + Skip / Lock toggles + Delete, the three revealed over the end of the row while it is hovered
// or focused (src/ui/HoverActions.tsx; the text fades out under them, and uses the whole row at rest). Its visual
// state (forbidden, forbidden by a lock, associated, used by the current output, locked, indirectly disabled, skipped)
// is derived by the forbidden-rules store (useSubPromptVisualState); its tint, accent bar, text decoration and icon
// come from src/ui/stateStyles.tsx only. Color is never the only cue: the icon, the dashed
// bar, the italic / line-through text and the button's accessible description carry it too.
import { Button, makeStyles, mergeClasses, ToggleButton, tokens, Tooltip } from '@fluentui/react-components';
import { DeleteRegular, LockClosedRegular, LockOpenRegular, ProhibitedRegular } from '@fluentui/react-icons';
import { useState } from 'react';
import type { CategoryKey, SubPromptKey } from '../../domain/categories';
import { useCategoriesStore, useSubPrompt } from '../../stores/categoriesStore';
import { useSubPromptVisualState } from '../../stores/forbiddenRulesStore';
import { useIsSubPromptInCurrentOutput } from '../../stores/outputsStore';
import { STATE_COLORS } from '../../ui/stateColors';
import { surfaces } from '../../ui/design';
import { HoverActions, useRevealFade, revealHostProps } from '../../ui/HoverActions';
import {
	STATE_ICONS,
	useActionClasses,
	useStateAccentClasses,
	useStateRowClasses,
	useStateTextClasses,
} from '../../ui/stateStyles';
import { InlineEditableText } from './InlineEditableText';


/** The room the revealed Skip, Lock and Delete take over the end of the row. */
const ROW_ACTIONS_WIDTH = '84px';

const useStyles = makeStyles({
	row: {
		position: 'relative',
		display: 'flex',
		alignItems: 'flex-start',
		gap: tokens.spacingHorizontalXXS,
		paddingTop: tokens.spacingVerticalXXS,
		paddingBottom: tokens.spacingVerticalXXS,
		paddingLeft: tokens.spacingHorizontalXXS,
		paddingRight: tokens.spacingHorizontalXXS,
		borderRadius: tokens.borderRadiusMedium,
	},
	plain: {
		':hover': { backgroundColor: surfaces.subtleHover },
	},
	// Same height as the text button's first line box, so the icon lines up with the first line of text.
	icon: {
		display: 'flex',
		alignItems: 'center',
		flexShrink: 0,
		height: '28px',
		paddingLeft: tokens.spacingHorizontalXS,
		fontSize: tokens.fontSizeBase400,
	},
	text: {
		flex: '1 1 auto',
		minWidth: 0,
	},
	// The 24 px toggles centered on the 28 px first line of the text button.
	actions: {
		display: 'flex',
		alignItems: 'center',
		flexShrink: 0,
		gap: tokens.spacingHorizontalXXS,
		minHeight: '28px',
	},
});

export type SubPromptRowProps = {
	categoryKey: CategoryKey;
	promptKey: SubPromptKey;
};

export function SubPromptRow({ categoryKey, promptKey }: SubPromptRowProps): JSX.Element | null {
	const styles = useStyles();
	const rowState = useStateRowClasses();
	const textClasses = useStateTextClasses();
	const accent = useStateAccentClasses();
	const actions = useActionClasses();
	// Ephemeral: while the text is edited, the actions step aside (they would cover the end of the editor) and the
	// editor does not fade under them.
	const [editing, setEditing] = useState(false);
	const fade = useRevealFade('row', ROW_ACTIONS_WIDTH, { hidden: editing });
	const subPrompt = useSubPrompt(categoryKey, promptKey);
	const visualState = useSubPromptVisualState(categoryKey, promptKey);
	const inCurrentOutput = useIsSubPromptInCurrentOutput(categoryKey, promptKey);
	const setSubPromptText = useCategoriesStore((state) => state.setSubPromptText);
	const setSubPromptState = useCategoriesStore((state) => state.setSubPromptState);
	const removeSubPrompt = useCategoriesStore((state) => state.removeSubPrompt);

	if (!subPrompt) {
		return null;
	}
	const skipped = subPrompt.state === 'skip';
	const locked = subPrompt.state === 'lock';
	const StateIcon = visualState ? STATE_ICONS[visualState] : null;
	// A locked sub-prompt whose stronger state is shown (e.g. used by the current output) keeps a lock mark too: the
	// pressed Lock toggle is only revealed on hover.
	const LockIcon = locked && visualState !== 'locked' ? STATE_ICONS.locked : null;

	return (
		<div
			className={mergeClasses(styles.row, visualState ? rowState[visualState] : styles.plain)}
			data-visual-state={visualState ?? undefined}
			aria-current={inCurrentOutput ? 'true' : undefined}
			{...revealHostProps('row')}
		>
			{StateIcon && visualState ? (
				<span className={mergeClasses(styles.icon, accent[visualState])} aria-hidden data-state-icon={visualState}>
					<StateIcon />
				</span>
			) : null}
			{LockIcon ? (
				<span className={mergeClasses(styles.icon, accent.locked)} aria-hidden data-lock-icon="">
					<LockIcon />
				</span>
			) : null}
			<div {...fade} className={mergeClasses(styles.text, fade.className)}>
				<InlineEditableText
					value={subPrompt.text}
					label="Sub-prompt"
					placeholder="Click to edit"
					minRows={3}
					maxRows={10}
					displayClassName={visualState ? textClasses[visualState] : undefined}
					description={visualState ? STATE_COLORS[visualState].label : undefined}
					onCommit={(text) => setSubPromptText(categoryKey, promptKey, text)}
					onEditingChange={setEditing}
				/>
			</div>
			<HoverActions scope="row" overlay={{ top: tokens.spacingVerticalXXS, end: tokens.spacingHorizontalXXS }} className={styles.actions} hidden={editing}>
				<Tooltip content={skipped ? 'Unskip sub-prompt' : 'Skip sub-prompt'} relationship="description">
					<ToggleButton
						appearance="subtle"
						size="small"
						className={skipped ? actions.subtle.warning : undefined}
						icon={<ProhibitedRegular />}
						aria-label="Skip sub-prompt"
						checked={skipped}
						onClick={() => setSubPromptState(categoryKey, promptKey, skipped ? 'normal' : 'skip')}
					/>
				</Tooltip>
				<Tooltip content={locked ? 'Unlock sub-prompt' : 'Lock sub-prompt (always selected)'} relationship="description">
					<ToggleButton
						appearance="subtle"
						size="small"
						className={locked ? accent.locked : undefined}
						icon={locked ? <LockClosedRegular /> : <LockOpenRegular />}
						aria-label="Lock sub-prompt"
						checked={locked}
						onClick={() => setSubPromptState(categoryKey, promptKey, locked ? 'normal' : 'lock')}
					/>
				</Tooltip>
				<Tooltip content="Delete sub-prompt" relationship="label">
					<Button
						appearance="subtle"
						size="small"
						className={actions.subtle.danger}
						icon={<DeleteRegular />}
						aria-label="Delete sub-prompt"
						onClick={() => removeSubPrompt(categoryKey, promptKey)}
					/>
				</Tooltip>
			</HoverActions>
		</div>
	);
}
