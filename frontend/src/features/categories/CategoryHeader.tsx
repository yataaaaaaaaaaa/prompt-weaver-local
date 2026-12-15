// The header of a category card (<header>, tinted by the card's state: src/ui/stateStyles.tsx frame.header), one row:
// the reorder handle and, over the end of the header, the category's commands (CategoryActions), both revealed when
// the card is hovered or focused (src/ui/HoverActions.tsx: the name fades out under the commands while they show, and
// uses the whole row at rest); the expand / collapse toggle, the inline-editable name (in the state's text style), the
// sub-prompt count (shown while collapsed) and the state icon. A collapsed card shows only this header.
import { Button, makeStyles, mergeClasses, Tooltip, tokens } from '@fluentui/react-components';
import { ChevronDownRegular, ChevronRightRegular } from '@fluentui/react-icons';
import { useState, type Ref } from 'react';
import type { CategoryKey } from '../../domain/categories';
import { useBoardStore, useIsCardCollapsed } from '../../stores/boardStore';
import { findCategory, useCategoriesStore } from '../../stores/categoriesStore';
import { HoverActions, useRevealFade } from '../../ui/HoverActions';
import { STATE_COLORS, type VisualState } from '../../ui/stateColors';
import { STATE_ICONS, useStateAccentClasses, useStateFrameClasses, useStateTextClasses } from '../../ui/stateStyles';
import { useTextStyles } from '../../ui/Surface';
import { useVisuallyHiddenClass } from '../../ui/visuallyHidden';
import { CategoryActions } from './CategoryActions';
import { InlineEditableText, type InlineEditableTextHandle } from './InlineEditableText';
import { ReorderHandle } from './ReorderHandle';

/** The room the revealed commands take over the end of the header (priority, Add sub-prompt, More). */
const CATEGORY_ACTIONS_WIDTH = '128px';

const useStyles = makeStyles({
	header: {
		position: 'relative',
		display: 'flex',
		alignItems: 'flex-start',
		gap: tokens.spacingHorizontalXXS,
		flexShrink: 0,
		minWidth: 0,
		paddingTop: tokens.spacingVerticalXS,
		paddingBottom: tokens.spacingVerticalXS,
		paddingLeft: tokens.spacingHorizontalXXS,
		paddingRight: tokens.spacingHorizontalXS,
	},
	// The 24 px controls centered on the first line of the name (28 px).
	control: {
		display: 'flex',
		alignItems: 'center',
		flexShrink: 0,
		minHeight: '28px',
	},
	name: {
		flex: '1 1 auto',
		minWidth: 0,
	},
	stateIcon: {
		fontSize: tokens.fontSizeBase400,
	},
});

export type CategoryHeaderProps = {
	categoryKey: CategoryKey;
	/** The card's state (forbiddenRulesStore useCategoryCardState). */
	cardState: VisualState | null;
	/** Id of the card body (the toggle controls it while it is shown). */
	bodyId: string;
	/** The name editor (the card focuses it, or opens it, when revealed). */
	nameRef: Ref<InlineEditableTextHandle>;
	onEditAll: () => void;
	onEditActivation: () => void;
};

export function CategoryHeader({ categoryKey, cardState, bodyId, nameRef, onEditAll, onEditActivation }: CategoryHeaderProps): JSX.Element | null {
	const styles = useStyles();
	const frame = useStateFrameClasses();
	const accent = useStateAccentClasses();
	const stateText = useStateTextClasses();
	const text = useTextStyles();
	const visuallyHidden = useVisuallyHiddenClass();
	// Ephemeral: while the name is edited, the commands step aside (they would cover the end of the editor) and the
	// editor does not fade under them.
	const [editingName, setEditingName] = useState(false);
	const fade = useRevealFade('card', CATEGORY_ACTIONS_WIDTH, { hidden: editingName });
	const name = useCategoriesStore((state) => findCategory(state.categories, categoryKey)?.text);
	const count = useCategoriesStore((state) => findCategory(state.categories, categoryKey)?.subPrompts.length ?? 0);
	const renameCategory = useCategoriesStore((state) => state.renameCategory);
	const collapsed = useIsCardCollapsed(categoryKey);
	const toggleCollapsed = useBoardStore((state) => state.toggleCollapsed);
	const moveCategory = useBoardStore((state) => state.moveCategory);

	if (name === undefined) {
		return null;
	}
	const shownName = name || 'Unnamed category';
	const StateIcon = cardState ? STATE_ICONS[cardState] : null;
	const stateLabel = cardState ? STATE_COLORS[cardState].label : '';
	const toggleLabel = `${collapsed ? 'Expand' : 'Collapse'} ${shownName}`;

	return (
		<header className={mergeClasses(styles.header, cardState ? frame.header[cardState] : undefined)}>
			<HoverActions scope="card" className={styles.control}>
				<ReorderHandle itemKey={categoryKey} name={shownName} onMove={(move) => moveCategory(categoryKey, move)} />
			</HoverActions>
			<span className={styles.control}>
				<Tooltip content={toggleLabel} relationship="label">
					<Button
						appearance="subtle"
						size="small"
						icon={collapsed ? <ChevronRightRegular /> : <ChevronDownRegular />}
						aria-expanded={!collapsed}
						aria-controls={collapsed ? undefined : bodyId}
						onClick={() => toggleCollapsed(categoryKey)}
					/>
				</Tooltip>
			</span>
			<div {...fade} className={mergeClasses(styles.name, fade.className)}>
				<InlineEditableText
					ref={nameRef}
					value={name}
					label="Category name"
					placeholder="Unnamed category"
					variant="title"
					minRows={1}
					maxRows={4}
					expandable={false}
					displayClassName={cardState ? stateText[cardState] : undefined}
					onCommit={(next) => renameCategory(categoryKey, next)}
					onEditingChange={setEditingName}
				/>
			</div>
			<span className={mergeClasses(styles.control, collapsed ? text.meta : visuallyHidden)}>
				{count}
				<span className={visuallyHidden}>{count === 1 ? ' sub-prompt' : ' sub-prompts'}</span>
			</span>
			{StateIcon && cardState ? (
				<span className={styles.control}>
					<Tooltip content={stateLabel} relationship="inaccessible">
						<StateIcon role="img" aria-label={stateLabel} className={mergeClasses(styles.stateIcon, accent[cardState])} />
					</Tooltip>
				</span>
			) : null}
			<CategoryActions categoryKey={categoryKey} onEditAll={onEditAll} onEditActivation={onEditActivation} hidden={editingName} />
		</header>
	);
}
