// One category card of the prompt board, inside the app's real providers: CategoryCard (an <article> card surface whose
// start edge shows the card's state as an accent bar) + CategoryHeader, one row: the reorder handle and the commands
// (CategoryActions: priority, Add sub-prompt and the "More actions" menu with the activation text, Edit all
// sub-prompts, Skip category and Delete category), both revealed on hover or focus, the collapse toggle, the name, the
// count (visually hidden while expanded) and the state icon; body: the activation text (only when there is one, or
// while it is added from the menu) and the SubPromptRow rows (state tint, accent bar and icon; Skip / Lock / Delete
// revealed over the row). The derived visual states are produced by the forbidden-rules store (tested there without
// rendering): here the views are tested against that contract.
import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category } from '../../domain/categories';
import { useBoardStore } from '../../stores/boardStore';
import { useCategoriesStore } from '../../stores/categoriesStore';
import { useCategoryCardState, useSubPromptVisualState } from '../../stores/forbiddenRulesStore';
import { useNavigationStore } from '../../stores/navigationStore';
import { useCurrentSelectionKey, useIsSubPromptInCurrentOutput } from '../../stores/outputsStore';
import { openDialog, waitForDialogClose } from '../../test/dialogs';
import { menuItemNames, openMenu, waitForMenuClose } from '../../test/menus';
import { renderWithProviders } from '../../test/render';
import { hasActionIntent, hasClasses, stateClasses, visuallyHiddenClass } from '../../test/stateClasses';
import { OWNS_KEYS_ATTRIBUTE } from '../../app/commands';
import { REVEAL_ATTRIBUTE, REVEAL_HOST_ATTRIBUTE, REVEAL_OVERLAY_ATTRIBUTE } from '../../ui/HoverActions';
import { STATE_COLORS, VISUAL_STATES } from '../../ui/stateColors';
import { categoryMenuLabel } from './boardLabels';
import { CategoryCard } from './CategoryCard';

vi.mock('../../stores/forbiddenRulesStore', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../stores/forbiddenRulesStore')>();
	return { ...actual, useSubPromptVisualState: vi.fn(), useCategoryCardState: vi.fn() };
});
vi.mock('../../stores/outputsStore', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../stores/outputsStore')>();
	return { ...actual, useIsSubPromptInCurrentOutput: vi.fn(), useCurrentSelectionKey: vi.fn() };
});

const HAIR: Category = {
	text: 'Hair',
	activation_text: 'girl',
	priority: 2,
	state: 'normal',
	subPrompts: [
		{ text: 'red hair', state: 'normal', extraLoraIds: [] },
		{ text: 'blue hair', state: 'lock', extraLoraIds: [] },
	],
};

function seed(category: Category = HAIR) {
	const actions = {
		renameCategory: vi.fn(() => true),
		setActivationText: vi.fn(),
		setPriority: vi.fn(),
		setCategoryState: vi.fn(),
		addSubPrompt: vi.fn(),
		setSubPromptText: vi.fn(() => true),
		setSubPromptState: vi.fn(),
		removeSubPrompt: vi.fn(),
		applyBulkText: vi.fn(),
		removeCategory: vi.fn(),
	};
	useCategoriesStore.setState({ categories: [category], ...actions });
	return actions;
}

function renderCard(key = 'hair') {
	return renderWithProviders(<CategoryCard categoryKey={key} />);
}

function card(): HTMLElement {
	return screen.getByRole('article', { name: 'Hair category' });
}

function header(): HTMLElement {
	const element = card().querySelector(':scope > header');
	if (!(element instanceof HTMLElement)) {
		throw new Error('no card header');
	}
	return element;
}

function itemOf(text: string): HTMLElement {
	const item = screen
		.getAllByRole('list', { name: 'Sub-prompts' })
		.flatMap((list) => within(list).getAllByRole('listitem'))
		.find((element) => within(element).queryByRole('button', { name: `Sub-prompt: ${text}` }));
	if (!item) {
		throw new Error(`no row for ${text}`);
	}
	return item;
}

/** The row element (carries the state tint and bar, and data-visual-state). */
function rowOf(text: string): HTMLElement {
	return itemOf(text).firstElementChild as HTMLElement;
}

/** The header's sub-prompt count ('2 sub-prompts': the number, then its unit, visually hidden). */
function countOf(text: string): HTMLElement {
	return within(header()).getByText(
		(_content, element) => element?.textContent === text && element.firstChild?.nodeType === Node.TEXT_NODE,
	);
}

/** The card's "More actions" menu button. */
function moreButton(): HTMLElement {
	return within(header()).getByRole('button', { name: categoryMenuLabel('Hair') });
}

type User = ReturnType<typeof renderCard>['user'];

/** Opens the card's "More actions" menu and clicks one of its items. */
async function chooseFromMenu(user: User, name: string): Promise<void> {
	const menu = await openMenu(user, moreButton());
	await user.click(within(menu).getByRole('menuitem', { name }));
}

beforeEach(() => {
	vi.mocked(useSubPromptVisualState).mockReset().mockReturnValue(null);
	vi.mocked(useCategoryCardState).mockReset().mockReturnValue(null);
	vi.mocked(useIsSubPromptInCurrentOutput).mockReset().mockReturnValue(false);
	vi.mocked(useCurrentSelectionKey).mockReset().mockReturnValue(null);
});

describe('category card', () => {
	it('is an article named after the category: header with handle, toggle, name, count and commands; body with the texts', async () => {
		seed();
		const { user } = renderCard();

		// The card reveals its handle and its commands (an overlay over the end of the header) on hover or focus.
		expect(card()).toHaveAttribute(REVEAL_HOST_ATTRIBUTE, 'card');
		const commands = within(header()).getByRole('group', { name: 'Category actions' });
		expect(commands).toHaveAttribute(REVEAL_ATTRIBUTE, 'card');
		expect(commands).toHaveAttribute(REVEAL_OVERLAY_ATTRIBUTE);
		expect(within(commands).getByRole('textbox', { name: 'Priority' })).toHaveValue('2');
		expect(within(commands).getByRole('button', { name: 'Add sub-prompt' })).toBeInTheDocument();
		expect(within(commands).getByRole('button', { name: 'More actions for Hair' })).toBe(moreButton());
		const handle = within(header()).getByRole('button', { name: 'Reorder Hair' });
		expect(handle).toHaveAttribute(OWNS_KEYS_ATTRIBUTE);
		expect(handle.closest(`[${REVEAL_ATTRIBUTE}]`)).toHaveAttribute(REVEAL_ATTRIBUTE, 'card');
		expect(within(header()).getByRole('button', { name: 'Collapse Hair' })).toHaveAttribute('aria-expanded', 'true');
		expect(within(header()).getByRole('button', { name: 'Category name: Hair' })).toBeInTheDocument();
		// The count stays in the accessibility tree; it is shown only while the card is collapsed.
		expect(hasClasses(countOf('2 sub-prompts'), visuallyHiddenClass())).toBe(true);
		expect(within(card()).getByRole('button', { name: 'Activation text: girl' })).toBeInTheDocument();
		const rows = within(within(card()).getByRole('list', { name: 'Sub-prompts' })).getAllByRole('listitem');
		expect(rows.map((row) => row.textContent)).toEqual(['red hair', 'blue hair']);

		const menu = await openMenu(user, moreButton());
		expect(menuItemNames(menu)).toEqual(['Edit activation text', 'Edit all sub-prompts', 'Skip category', 'Delete category']);
	});

	it('shows no activation text row without an activation text, a placeholder for an empty sub-prompt; counts one sub-prompt', async () => {
		seed({ ...HAIR, activation_text: '', subPrompts: [{ text: '', state: 'normal', extraLoraIds: [] }] });
		const { user } = renderCard();

		expect(within(card()).queryByRole('button', { name: /^Activation text/ })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Sub-prompt: Click to edit' })).toBeInTheDocument();
		expect(countOf('1 sub-prompt')).toBeInTheDocument();

		const menu = await openMenu(user, moreButton());
		expect(within(menu).getByRole('menuitem', { name: 'Add activation text' })).toBeInTheDocument();
		expect(within(menu).queryByRole('menuitem', { name: 'Edit activation text' })).not.toBeInTheDocument();
	});

	it('adds an activation text from the menu: its editor opens focused, Enter commits', async () => {
		const actions = seed({ ...HAIR, activation_text: '' });
		const { user } = renderCard();

		await chooseFromMenu(user, 'Add activation text');
		const editor = await screen.findByRole('textbox', { name: 'Activation text' });
		await waitFor(() => expect(editor).toHaveFocus());
		expect(editor).toHaveValue('');
		expect(editor).toHaveAttribute('placeholder', 'Activation text: comma-separated terms');
		await user.type(editor, 'girl{Enter}');

		expect(actions.setActivationText).toHaveBeenCalledWith('hair', 'girl');
	});

	it('removes the activation text row again when adding it is cancelled', async () => {
		const actions = seed({ ...HAIR, activation_text: '' });
		const { user } = renderCard();

		await chooseFromMenu(user, 'Add activation text');
		const editor = await screen.findByRole('textbox', { name: 'Activation text' });
		await waitFor(() => expect(editor).toHaveFocus());
		await user.keyboard('{Escape}');

		expect(actions.setActivationText).not.toHaveBeenCalled();
		expect(screen.queryByRole('textbox', { name: 'Activation text' })).not.toBeInTheDocument();
		expect(within(card()).queryByRole('button', { name: /^Activation text/ })).not.toBeInTheDocument();
	});

	it('edits an existing activation text from the menu', async () => {
		seed();
		const { user } = renderCard();

		await chooseFromMenu(user, 'Edit activation text');
		const editor = await screen.findByRole('textbox', { name: 'Activation text' });
		await waitFor(() => expect(editor).toHaveFocus());
		expect(editor).toHaveValue('girl');
	});

	it('expands a collapsed card to add its activation text', async () => {
		seed({ ...HAIR, activation_text: '' });
		useBoardStore.setState({ collapsed: ['hair'] });
		const { user } = renderCard();
		expect(within(card()).queryByRole('list', { name: 'Sub-prompts' })).not.toBeInTheDocument();

		await chooseFromMenu(user, 'Add activation text');

		expect(useBoardStore.getState().collapsed).toEqual([]);
		const editor = await screen.findByRole('textbox', { name: 'Activation text' });
		await waitFor(() => expect(editor).toHaveFocus());
		expect(within(card()).getByRole('list', { name: 'Sub-prompts' })).toBeInTheDocument();
	});

	it.each(VISUAL_STATES.filter((state) => state !== 'current' && state !== 'locked'))('shows the card state %s on its frame', (state) => {
		seed();
		vi.mocked(useCategoryCardState).mockReturnValue(state);
		renderCard();
		const classes = stateClasses();

		expect(card()).toHaveAttribute('data-visual-state', state);
		expect(card()).toHaveAccessibleDescription(STATE_COLORS[state].label);
		expect(hasClasses(card(), classes.frame.card[state])).toBe(true);
		expect(hasClasses(header(), classes.frame.header[state])).toBe(true);
		const icon = within(header()).getByRole('img', { name: STATE_COLORS[state].label });
		expect(hasClasses(icon, classes.accent[state])).toBe(true);
		expect(vi.mocked(useCategoryCardState)).toHaveBeenCalledWith('hair');
	});

	it('a plain card has no state', () => {
		seed();
		renderCard();

		expect(card()).not.toHaveAttribute('data-visual-state');
		expect(card()).not.toHaveAttribute('aria-description');
		expect(within(header()).queryByRole('img')).not.toBeInTheDocument();
	});

	it('collapses to its header and expands again (board store)', async () => {
		seed();
		const { user } = renderCard();

		await user.click(screen.getByRole('button', { name: 'Collapse Hair' }));

		expect(useBoardStore.getState().collapsed).toEqual(['hair']);
		const expand = screen.getByRole('button', { name: 'Expand Hair' });
		expect(expand).toHaveAttribute('aria-expanded', 'false');
		expect(within(card()).queryByRole('list', { name: 'Sub-prompts' })).not.toBeInTheDocument();
		expect(within(card()).queryByRole('button', { name: /Activation text/ })).not.toBeInTheDocument();
		// The header keeps the name, the count (now shown), the priority and the commands.
		expect(within(header()).getByRole('button', { name: 'Category name: Hair' })).toBeInTheDocument();
		expect(hasClasses(countOf('2 sub-prompts'), visuallyHiddenClass())).toBe(false);
		expect(within(header()).getByRole('textbox', { name: 'Priority' })).toBeInTheDocument();
		expect(moreButton()).toBeInTheDocument();

		await user.click(expand);
		expect(useBoardStore.getState().collapsed).toEqual([]);
		const collapse = screen.getByRole('button', { name: 'Collapse Hair' });
		const body = document.getElementById(collapse.getAttribute('aria-controls') ?? '');
		expect(body).not.toBeNull();
		expect(within(body!).getByRole('list', { name: 'Sub-prompts' })).toBeInTheDocument();
	});

	it('renames on Enter; the commands step aside while the name is edited', async () => {
		const actions = seed();
		const { user } = renderCard();
		const commands = () => within(header()).queryByRole('group', { name: 'Category actions' });
		expect(commands()).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Category name: Hair' }));
		const editor = screen.getByRole('textbox', { name: 'Category name' });
		expect(editor).toHaveFocus();
		expect(editor).toHaveValue('Hair');
		// They would cover the end of the editor.
		expect(commands()).not.toBeInTheDocument();
		await user.type(editor, ' color{Enter}');

		expect(actions.renameCategory).toHaveBeenCalledWith('hair', 'Hair color');
		expect(screen.queryByRole('textbox', { name: 'Category name' })).not.toBeInTheDocument();
		expect(commands()).toBeInTheDocument();
	});

	it('cancels a rename on Escape and returns focus to the name', async () => {
		const actions = seed();
		const { user } = renderCard();

		await user.click(screen.getByRole('button', { name: 'Category name: Hair' }));
		await user.type(screen.getByRole('textbox', { name: 'Category name' }), 'XYZ{Escape}');

		expect(actions.renameCategory).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'Category name: Hair' })).toHaveFocus();
	});

	it('does not commit an unchanged name', async () => {
		const actions = seed();
		const { user } = renderCard();

		await user.click(screen.getByRole('button', { name: 'Category name: Hair' }));
		await user.keyboard('{Enter}');

		expect(actions.renameCategory).not.toHaveBeenCalled();
	});

	it('edits the activation text: Shift+Enter inserts a newline, blur commits', async () => {
		const actions = seed();
		const { user } = renderCard();

		await user.click(screen.getByRole('button', { name: 'Activation text: girl' }));
		await user.type(screen.getByRole('textbox', { name: 'Activation text' }), '{Shift>}{Enter}{/Shift}boy');
		expect(actions.setActivationText).not.toHaveBeenCalled();
		await user.click(document.body);

		expect(actions.setActivationText).toHaveBeenCalledTimes(1);
		expect(actions.setActivationText).toHaveBeenCalledWith('hair', 'girl\nboy');
	});

	it('starts editing from the keyboard', async () => {
		seed();
		const { user } = renderCard();

		screen.getByRole('button', { name: 'Category name: Hair' }).focus();
		await user.keyboard('{Enter}');

		expect(screen.getByRole('textbox', { name: 'Category name' })).toHaveFocus();
	});

	it('commits parseable priorities (decimals allowed) and ignores the rest', async () => {
		const actions = seed();
		const { user } = renderCard();
		const priority = screen.getByRole('textbox', { name: 'Priority' });

		await user.clear(priority);
		await user.type(priority, '1.5');
		expect(actions.setPriority).toHaveBeenLastCalledWith('hair', 1.5);
		expect(priority).toHaveValue('1.5');

		actions.setPriority.mockClear();
		await user.clear(priority);
		await user.type(priority, 'abc');
		expect(actions.setPriority).not.toHaveBeenCalled();
	});

	it('resyncs the priority draft when the store value changes', () => {
		seed();
		renderCard();

		act(() => {
			useCategoriesStore.setState({ categories: [{ ...HAIR, priority: 7 }] });
		});

		expect(screen.getByRole('textbox', { name: 'Priority' })).toHaveValue('7');
	});

	it('bulk edits all sub-prompts with Ctrl+Enter', async () => {
		const actions = seed();
		const { user } = renderCard();

		await chooseFromMenu(user, 'Edit all sub-prompts');
		const editor = await screen.findByRole('textbox', { name: 'All sub-prompts' });
		await waitFor(() => expect(editor).toHaveFocus());
		expect(editor).toHaveValue('red hair\n|\nblue hair');
		expect(within(card()).getByText("Separate sub-prompts with a line containing only '|'. Ctrl+Enter applies, Escape cancels.")).toBeInTheDocument();
		await user.type(editor, '{Enter}|{Enter}green hair{Control>}{Enter}{/Control}');

		expect(actions.applyBulkText).toHaveBeenCalledTimes(1);
		expect(actions.applyBulkText).toHaveBeenCalledWith('hair', 'red hair\n|\nblue hair\n|\ngreen hair');
		expect(screen.queryByRole('textbox', { name: 'All sub-prompts' })).not.toBeInTheDocument();
		expect(screen.getByRole('list', { name: 'Sub-prompts' })).toBeInTheDocument();
	});

	it('cancels the bulk editor on Escape', async () => {
		const actions = seed();
		const { user } = renderCard();

		await chooseFromMenu(user, 'Edit all sub-prompts');
		await user.type(await screen.findByRole('textbox', { name: 'All sub-prompts' }), 'garbage{Escape}');

		expect(actions.applyBulkText).not.toHaveBeenCalled();
		expect(screen.getByRole('list', { name: 'Sub-prompts' })).toBeInTheDocument();
	});

	it('applies the bulk editor on blur', async () => {
		const actions = seed();
		const { user } = renderCard();

		await chooseFromMenu(user, 'Edit all sub-prompts');
		await user.type(await screen.findByRole('textbox', { name: 'All sub-prompts' }), '!');
		await user.click(document.body);

		expect(actions.applyBulkText).toHaveBeenCalledWith('hair', 'red hair\n|\nblue hair!');
	});

	it('adds a sub-prompt', async () => {
		const actions = seed();
		const { user } = renderCard();

		await user.click(screen.getByRole('button', { name: 'Add sub-prompt' }));

		expect(actions.addSubPrompt).toHaveBeenCalledWith('hair');
	});

	it('toggles skip on the category from its menu: a checkable item checked while skipped; the menu closes', async () => {
		const actions = seed();
		const { user } = renderCard();
		const skipItem = (menu: HTMLElement) => within(menu).getByRole('menuitemcheckbox', { name: 'Skip category' });
		let menu = await openMenu(user, moreButton());
		expect(skipItem(menu)).toHaveAttribute('aria-checked', 'false');

		await user.click(skipItem(menu));
		expect(actions.setCategoryState).toHaveBeenCalledWith('hair', 'skip');
		// One choice, like any item: the menu closes.
		await waitForMenuClose();

		act(() => {
			useCategoriesStore.setState({ categories: [{ ...HAIR, state: 'skip' }] });
		});
		menu = await openMenu(user, moreButton());
		expect(skipItem(menu)).toHaveAttribute('aria-checked', 'true');
		await user.click(skipItem(menu));
		expect(actions.setCategoryState).toHaveBeenLastCalledWith('hair', 'normal');
		await waitForMenuClose();
	});

	it('shows a skipped category as checked when its menu opens', async () => {
		seed({ ...HAIR, state: 'skip' });
		const { user } = renderCard();

		const menu = await openMenu(user, moreButton());

		expect(within(menu).getByRole('menuitemcheckbox', { name: 'Skip category' })).toHaveAttribute('aria-checked', 'true');
	});

	it('deletes the category only after confirmation; Delete is the danger menu item', async () => {
		const actions = seed();
		const { user } = renderCard();
		const menu = await openMenu(user, moreButton());
		const remove = within(menu).getByRole('menuitem', { name: 'Delete category' });
		expect(hasActionIntent(remove, 'menuItem', 'danger')).toBe(true);
		expect(hasActionIntent(within(menu).getByRole('menuitem', { name: 'Edit all sub-prompts' }), 'menuItem', 'danger')).toBe(false);

		let dialog = await openDialog(user, remove, 'alertdialog');
		expect(dialog).toHaveTextContent("Delete category 'Hair'?");
		expect(dialog).toHaveTextContent('Its sub-prompts and the forbidden rules naming it are deleted too.');
		await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
		await waitForDialogClose('alertdialog');
		expect(actions.removeCategory).not.toHaveBeenCalled();

		// The modal restores the page's aria-hidden asynchronously after the close: find the trigger again.
		await waitForMenuClose();
		const reopened = await openMenu(user, await screen.findByRole('button', { name: categoryMenuLabel('Hair') }));
		dialog = await openDialog(user, within(reopened).getByRole('menuitem', { name: 'Delete category' }), 'alertdialog');
		await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
		expect(actions.removeCategory).toHaveBeenCalledWith('hair');
	});

	it('an unknown category renders nothing', () => {
		seed();
		renderCard('missing');

		expect(screen.queryByRole('article')).not.toBeInTheDocument();
	});

	it('gives every icon-only button an accessible name', () => {
		seed();
		renderCard();

		for (const button of screen.getAllByRole('button')) {
			expect(button).toHaveAccessibleName();
		}
	});
});

describe('revealed card', () => {
	it('a new category opens its name editor with the name selected, then completes the request', async () => {
		seed({ ...HAIR, text: 'new-category' });
		useBoardStore.setState({ revealRequest: { key: 'new-category', serial: 4, editName: true }, lastRevealSerial: 4 });
		renderWithProviders(<CategoryCard categoryKey="new-category" />);

		const editor = await screen.findByRole('textbox', { name: 'Category name' });
		expect(editor).toHaveFocus();
		expect([(editor as HTMLTextAreaElement).selectionStart, (editor as HTMLTextAreaElement).selectionEnd]).toEqual([0, 'new-category'.length]);
		expect(useBoardStore.getState().revealRequest).toBeNull();
	});

	it('another reveal focuses the name, scrolled into view inside the board only', async () => {
		seed();
		renderWithProviders(
			<div data-board-scroll="" style={{ position: 'relative' }}>
				<CategoryCard categoryKey="hair" />
			</div>,
		);
		const scroller = card().parentElement as HTMLElement;
		Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 300 });
		Object.defineProperty(card(), 'offsetTop', { configurable: true, value: 900 });
		Object.defineProperty(card(), 'offsetHeight', { configurable: true, value: 200 });

		act(() => useBoardStore.getState().revealCategory('hair'));

		await waitFor(() => expect(screen.getByRole('button', { name: 'Category name: Hair' })).toHaveFocus());
		expect(scroller.scrollTop).toBe(800);
		expect(useBoardStore.getState().revealRequest).toBeNull();
	});

	it('waits until the Create section is shown', async () => {
		seed();
		useNavigationStore.setState({ section: 'images' });
		renderCard();

		act(() => useBoardStore.getState().revealCategory('hair'));
		expect(useBoardStore.getState().revealRequest).not.toBeNull();
		expect(screen.getByRole('button', { name: 'Category name: Hair' })).not.toHaveFocus();

		act(() => useNavigationStore.getState().showSection('create'));
		await waitFor(() => expect(screen.getByRole('button', { name: 'Category name: Hair' })).toHaveFocus());
		expect(useBoardStore.getState().revealRequest).toBeNull();
	});
});

describe('sub-prompt rows', () => {
	it('toggles skip', async () => {
		const actions = seed();
		const { user } = renderCard();

		await user.click(within(rowOf('red hair')).getByRole('button', { name: 'Skip sub-prompt' }));

		expect(actions.setSubPromptState).toHaveBeenCalledWith('hair', 'red-hair', 'skip');
	});

	it('toggles the lock (aria-pressed reflects the stored state; the checked lock is purple)', async () => {
		const actions = seed();
		const { user } = renderCard();
		const classes = stateClasses();
		const lockRed = within(rowOf('red hair')).getByRole('button', { name: 'Lock sub-prompt' });
		const lockBlue = within(rowOf('blue hair')).getByRole('button', { name: 'Lock sub-prompt' });
		expect(lockRed).toHaveAttribute('aria-pressed', 'false');
		expect(lockBlue).toHaveAttribute('aria-pressed', 'true');
		expect(hasClasses(lockBlue, classes.accent.locked)).toBe(true);
		expect(hasClasses(lockRed, classes.accent.locked)).toBe(false);

		await user.click(lockRed);
		expect(actions.setSubPromptState).toHaveBeenLastCalledWith('hair', 'red-hair', 'lock');
		await user.click(lockBlue);
		expect(actions.setSubPromptState).toHaveBeenLastCalledWith('hair', 'blue-hair', 'normal');
	});

	it('unskips a skipped sub-prompt; the active Skip is the subtle warning action', async () => {
		const actions = seed({ ...HAIR, subPrompts: [{ text: 'red hair', state: 'skip', extraLoraIds: [] }] });
		const { user } = renderCard();
		const classes = stateClasses();
		const skip = within(rowOf('red hair')).getByRole('button', { name: 'Skip sub-prompt' });
		expect(skip).toHaveAttribute('aria-pressed', 'true');
		expect(hasClasses(skip, classes.actions.subtle.warning)).toBe(true);
		expect(hasClasses(skip, classes.actions.filled.warning)).toBe(false);

		await user.click(skip);

		expect(actions.setSubPromptState).toHaveBeenCalledWith('hair', 'red-hair', 'normal');
	});

	it('edits the text (Enter commits, Escape cancels)', async () => {
		const actions = seed();
		const { user } = renderCard();

		await user.click(screen.getByRole('button', { name: 'Sub-prompt: red hair' }));
		await user.type(screen.getByRole('textbox', { name: 'Sub-prompt' }), ', long{Enter}');
		expect(actions.setSubPromptText).toHaveBeenCalledWith('hair', 'red-hair', 'red hair, long');

		await user.click(screen.getByRole('button', { name: 'Sub-prompt: blue hair' }));
		await user.type(screen.getByRole('textbox', { name: 'Sub-prompt' }), ' nope{Escape}');
		expect(actions.setSubPromptText).toHaveBeenCalledTimes(1);
	});

	it('deletes; Delete is the subtle danger action', async () => {
		const actions = seed();
		const { user } = renderCard();
		const classes = stateClasses();
		const remove = within(rowOf('blue hair')).getByRole('button', { name: 'Delete sub-prompt' });
		expect(hasClasses(remove, classes.actions.subtle.danger)).toBe(true);

		await user.click(remove);

		expect(actions.removeSubPrompt).toHaveBeenCalledWith('hair', 'blue-hair');
	});

	it('reveals Skip, Lock and Delete over the end of the row on hover or focus', () => {
		seed();
		renderCard();

		const row = rowOf('red hair');
		expect(row).toHaveAttribute(REVEAL_HOST_ATTRIBUTE, 'row');
		const buttons = ['Skip sub-prompt', 'Lock sub-prompt', 'Delete sub-prompt'].map((name) => within(row).getByRole('button', { name }));
		const group = buttons[0].closest(`[${REVEAL_ATTRIBUTE}]`);
		expect(group).toHaveAttribute(REVEAL_ATTRIBUTE, 'row');
		expect(group).toHaveAttribute(REVEAL_OVERLAY_ATTRIBUTE);
		for (const button of buttons) {
			expect(group).toContainElement(button);
		}
	});

	it.each(VISUAL_STATES)('shows the row state %s: attribute, tint and bar, text style, description and icon', (state) => {
		seed();
		vi.mocked(useSubPromptVisualState).mockImplementation((_key, promptKey) => (promptKey === 'red-hair' ? state : null));
		renderCard();
		const classes = stateClasses();

		const row = rowOf('red hair');
		expect(row).toHaveAttribute('data-visual-state', state);
		expect(hasClasses(row, classes.row[state])).toBe(true);
		const text = within(row).getByRole('button', { name: 'Sub-prompt: red hair' });
		expect(hasClasses(text, classes.text[state])).toBe(true);
		expect(text).toHaveAccessibleDescription(STATE_COLORS[state].label);
		// Every state shows its icon before the text (color is never the only cue).
		const icon = row.querySelector(`[data-state-icon="${state}"]`);
		expect(icon).not.toBeNull();
		expect(icon).toHaveAttribute('aria-hidden', 'true');
		expect(hasClasses(icon!, classes.accent[state])).toBe(true);
		expect(icon!.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		// Not locked: no lock mark.
		expect(row.querySelector('[data-lock-icon]')).toBeNull();

		const plain = rowOf('blue hair');
		expect(plain).not.toHaveAttribute('data-visual-state');
		expect(within(plain).getByRole('button', { name: 'Sub-prompt: blue hair' })).not.toHaveAccessibleDescription();
		expect(vi.mocked(useSubPromptVisualState)).toHaveBeenCalledWith('hair', 'red-hair');
	});

	it('keeps a lock mark on a locked sub-prompt showing a stronger state', () => {
		seed();
		vi.mocked(useSubPromptVisualState).mockReturnValue('current');
		renderCard();
		const classes = stateClasses();

		const locked = rowOf('blue hair');
		expect(locked.querySelector('[data-state-icon="current"]')).not.toBeNull();
		const lock = locked.querySelector('[data-lock-icon]');
		expect(lock).not.toBeNull();
		expect(lock).toHaveAttribute('aria-hidden', 'true');
		expect(hasClasses(lock!, classes.accent.locked)).toBe(true);
		// The same state on a sub-prompt that is not locked: no lock mark.
		expect(rowOf('red hair').querySelector('[data-state-icon="current"]')).not.toBeNull();
		expect(rowOf('red hair').querySelector('[data-lock-icon]')).toBeNull();
	});

	it('shows a locked sub-prompt whose strongest state is locked with the lock state icon only', () => {
		seed();
		vi.mocked(useSubPromptVisualState).mockImplementation((_key, promptKey) => (promptKey === 'blue-hair' ? 'locked' : null));
		renderCard();

		const locked = rowOf('blue hair');
		expect(locked.querySelector('[data-state-icon="locked"]')).not.toBeNull();
		expect(locked.querySelector('[data-lock-icon]')).toBeNull();
	});

	it('marks the rows used by the current output (aria-current), whatever their visual state', () => {
		seed();
		vi.mocked(useIsSubPromptInCurrentOutput).mockImplementation((_key, promptKey) => promptKey === 'blue-hair');
		vi.mocked(useSubPromptVisualState).mockImplementation((_key, promptKey) => (promptKey === 'blue-hair' ? 'associated' : null));
		renderCard();

		expect(rowOf('blue hair')).toHaveAttribute('aria-current', 'true');
		expect(rowOf('red hair')).not.toHaveAttribute('aria-current');
	});
});
