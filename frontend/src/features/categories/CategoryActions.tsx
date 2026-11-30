// Commands of a category card, over the end of its header, revealed when the card is hovered or focused
// (src/ui/HoverActions.tsx, overlay): its priority, Add sub-prompt, and the "More actions" menu
// (src/ui/OverflowMenu.tsx) with the activation text, Edit all sub-prompts, Skip category (checkable) and Delete
// category (red, with its confirmation dialog). Colors of the action intents come from src/ui/stateStyles.tsx only.
import { Button, tokens, Tooltip } from '@fluentui/react-components';
import { AddRegular, DeleteRegular, FlashRegular, ProhibitedRegular, TextBulletListSquareEditRegular } from '@fluentui/react-icons';
import { useState } from 'react';
import type { CategoryKey } from '../../domain/categories';
import { findCategory, useCategoriesStore } from '../../stores/categoriesStore';
import { HoverActions } from '../../ui/HoverActions';
import { OverflowMenu } from '../../ui/OverflowMenu';
import { categoryMenuLabel } from './boardLabels';
import { DeleteCategoryDialog } from './DeleteCategoryDialog';
import { PriorityField } from './PriorityField';

export type CategoryActionsProps = {
	categoryKey: CategoryKey;
	/** Opens the bulk editor (ephemeral card mode owned by CategoryCard). */
	onEditAll: () => void;
	/** Opens the activation text editor (owned by CategoryCard). */
	onEditActivation: () => void;
	/** Out of the way while the name is edited (the commands would cover the end of its editor). */
	hidden?: boolean;
};

export function CategoryActions({ categoryKey, onEditAll, onEditActivation, hidden = false }: CategoryActionsProps): JSX.Element | null {
	const exists = useCategoriesStore((state) => findCategory(state.categories, categoryKey) !== undefined);
	const name = useCategoriesStore((state) => findCategory(state.categories, categoryKey)?.text ?? '');
	const hasActivation = useCategoriesStore((state) => (findCategory(state.categories, categoryKey)?.activation_text ?? '') !== '');
	const skipped = useCategoriesStore((state) => findCategory(state.categories, categoryKey)?.state === 'skip');
	const setCategoryState = useCategoriesStore((state) => state.setCategoryState);
	const addSubPrompt = useCategoriesStore((state) => state.addSubPrompt);
	const removeCategory = useCategoriesStore((state) => state.removeCategory);
	const [confirmDelete, setConfirmDelete] = useState(false);

	if (!exists) {
		return null;
	}

	return (
		<HoverActions
			scope="card"
			overlay={{ top: tokens.spacingVerticalXS, end: tokens.spacingHorizontalXS }}
			role="group"
			aria-label="Category actions"
			hidden={hidden}
		>
			<PriorityField categoryKey={categoryKey} />
			<Tooltip content="Add sub-prompt" relationship="label">
				<Button appearance="subtle" size="small" icon={<AddRegular />} onClick={() => addSubPrompt(categoryKey)} />
			</Tooltip>
			<OverflowMenu
				label={categoryMenuLabel(name)}
				size="small"
				actions={[
					{
						key: 'activation',
						label: hasActivation ? 'Edit activation text' : 'Add activation text',
						icon: <FlashRegular />,
						onClick: onEditActivation,
					},
					{ key: 'edit-all', label: 'Edit all sub-prompts', icon: <TextBulletListSquareEditRegular />, onClick: onEditAll },
					{
						key: 'skip',
						label: 'Skip category',
						icon: <ProhibitedRegular />,
						checked: skipped,
						onClick: () => setCategoryState(categoryKey, skipped ? 'normal' : 'skip'),
					},
					{
						key: 'delete',
						label: 'Delete category',
						icon: <DeleteRegular />,
						intent: 'danger',
						dividerBefore: true,
						onClick: () => setConfirmDelete(true),
					},
				]}
			/>
			<DeleteCategoryDialog
				open={confirmDelete}
				categoryName={name}
				onDismiss={() => setConfirmDelete(false)}
				onConfirm={() => {
					setConfirmDelete(false);
					removeCategory(categoryKey);
				}}
			/>
		</HoverActions>
	);
}
