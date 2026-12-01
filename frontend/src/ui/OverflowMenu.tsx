// The "More actions" menu: one quiet icon button (⋯) holding an item's or a pane's secondary commands (rare, or
// destructive, or both), so the screen shows only what is used all the time. A Fluent Menu: the trigger has an
// accessible name and a tooltip (`label`), the items are menu items with their own names, keyboard shortcuts as
// secondary text, a red Delete (the danger intent of src/ui/stateColors.ts), checkable items (menuitemcheckbox, e.g.
// Skip category) and submenus (e.g. Add to story > the stories).
//
//   <OverflowMenu label="More actions for Subject" actions={[
//     { key: 'edit', label: 'Edit all sub-prompts', icon: <TextEditStyleRegular />, onClick: openBulkEditor },
//     { key: 'skip', label: 'Skip category', checked: skipped, onClick: toggleSkip },
//     { key: 'delete', label: 'Delete category', icon: <DeleteRegular />, intent: 'danger', onClick: askDelete, dividerBefore: true },
//   ]} />
//
// Focus: the menu returns the focus to its trigger when it closes (Fluent), and the trigger is the restore target of a
// dialog opened by an item (a Delete confirmation returns the focus there when it closes).
import {
	Button,
	Menu,
	MenuDivider,
	MenuGroupHeader,
	MenuItem,
	MenuItemCheckbox,
	MenuList,
	MenuPopover,
	MenuTrigger,
	Tooltip,
	useRestoreFocusTarget,
	type ButtonProps,
	type MenuProps,
} from '@fluentui/react-components';
import { MoreHorizontalRegular } from '@fluentui/react-icons';
import { Fragment, forwardRef, useState, type ReactElement } from 'react';
import type { ActionIntent } from './stateColors';
import { useActionClasses } from './stateStyles';

export type OverflowAction = {
	/** Unique among the menu's actions. */
	key: string;
	/** The item's accessible name and text. */
	label: string;
	icon?: ReactElement;
	onClick?: () => void;
	/** Danger: red (Delete, Remove); warning: amber. */
	intent?: Exclude<ActionIntent, 'primary'>;
	disabled?: boolean;
	/** A checkable item (role menuitemcheckbox) and whether it is checked. */
	checked?: boolean;
	/** Shortcut hint shown at the item's end ('Ctrl+O'). */
	shortcut?: string;
	/** aria-keyshortcuts of the item ('Control+O'). */
	ariaKeyShortcuts?: string;
	/** A submenu of these actions instead of onClick. */
	items?: readonly OverflowAction[];
	/** A heading above the submenu's items. */
	itemsHeader?: string;
	/** A divider before this item. */
	dividerBefore?: boolean;
};

const CHECKED_GROUP = 'checked';

/** The items of an overflow menu (also the list of a context menu built on the same actions). `onChecked`: called after
 *  a checkable item was toggled (the menu closes: one choice, like any item). */
export function OverflowItems({ actions, onChecked }: { actions: readonly OverflowAction[]; onChecked?: () => void }): JSX.Element {
	const intents = useActionClasses();
	const checkedValues = { [CHECKED_GROUP]: actions.filter((action) => action.checked).map((action) => action.key) };
	return (
		<MenuList
			checkedValues={checkedValues}
			onCheckedValueChange={(_event, data) => {
				const changed = actions.find(
					(action) => action.checked !== undefined && data.checkedItems.includes(action.key) !== action.checked,
				);
				changed?.onClick?.();
				onChecked?.();
			}}
		>
			{actions.map((action) => {
				const intentClass = action.intent ? intents.menuItem[action.intent] : undefined;
				let item: JSX.Element;
				if (action.items) {
					item = (
						<Menu>
							<MenuTrigger disableButtonEnhancement>
								<MenuItem icon={action.icon} disabled={action.disabled} className={intentClass}>
									{action.label}
								</MenuItem>
							</MenuTrigger>
							<MenuPopover>
								{action.itemsHeader ? <MenuGroupHeader>{action.itemsHeader}</MenuGroupHeader> : null}
								<OverflowItems actions={action.items} onChecked={onChecked} />
							</MenuPopover>
						</Menu>
					);
				} else if (action.checked !== undefined) {
					item = (
						<MenuItemCheckbox name={CHECKED_GROUP} value={action.key} icon={action.icon} disabled={action.disabled} secondaryContent={action.shortcut} className={intentClass}>
							{action.label}
						</MenuItemCheckbox>
					);
				} else {
					item = (
						<MenuItem
							icon={action.icon}
							disabled={action.disabled}
							secondaryContent={action.shortcut}
							aria-keyshortcuts={action.ariaKeyShortcuts}
							onClick={action.onClick}
							className={intentClass}
						>
							{action.label}
						</MenuItem>
					);
				}
				return (
					<Fragment key={action.key}>
						{action.dividerBefore ? <MenuDivider /> : null}
						{item}
					</Fragment>
				);
			})}
		</MenuList>
	);
}

export type OverflowMenuProps = {
	/** The trigger's accessible name and tooltip ('More actions for Subject'). */
	label: string;
	actions: readonly OverflowAction[];
	/** Size of the trigger button (default medium). */
	size?: ButtonProps['size'];
	/** Class of the trigger button. */
	className?: string;
	positioning?: MenuProps['positioning'];
};

/** A quiet ⋯ button opening a menu of secondary actions (see above). */
export const OverflowMenu = forwardRef<HTMLButtonElement, OverflowMenuProps>(function OverflowMenu({ label, actions, size, className, positioning = 'below-end' }, ref) {
	const restoreFocusTarget = useRestoreFocusTarget();
	// Controlled, so that toggling a checkable item closes the menu too (Fluent keeps it open for those).
	const [open, setOpen] = useState(false);
	return (
		<Menu
			open={open}
			onOpenChange={(_event, data) => setOpen(data.open)}
			positioning={positioning}
			hasCheckmarks={actions.some((action) => action.checked !== undefined)}
			hasIcons={actions.some((action) => action.icon !== undefined)}
		>
			<MenuTrigger disableButtonEnhancement>
				<Tooltip content={label} relationship="inaccessible">
					<Button
						ref={ref}
						appearance="subtle"
						size={size}
						className={className}
						icon={<MoreHorizontalRegular />}
						aria-label={label}
						{...restoreFocusTarget}
					/>
				</Tooltip>
			</MenuTrigger>
			<MenuPopover>
				<OverflowItems actions={actions} onChecked={() => setOpen(false)} />
			</MenuPopover>
		</Menu>
	);
});
