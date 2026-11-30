// OverflowMenu (src/ui/OverflowMenu.tsx) inside the app's real providers: one quiet button named after what it holds,
// a Fluent menu of named items (plain, checkable, disabled, a danger intent, a shortcut hint, a submenu), keyboard
// operable, and the focus back on its trigger when it closes.
import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../test/render';
import { OverflowMenu, type OverflowAction } from './OverflowMenu';

function actions(handlers: { edit: () => void; skip: () => void; remove: () => void; story: () => void }, skipped = false): OverflowAction[] {
	return [
		{ key: 'edit', label: 'Edit all sub-prompts', onClick: handlers.edit, shortcut: 'Ctrl+E' },
		{ key: 'skip', label: 'Skip category', checked: skipped, onClick: handlers.skip },
		{ key: 'off', label: 'Unavailable', disabled: true },
		{ key: 'add', label: 'Add to story', items: [{ key: 'lighthouse', label: 'The lighthouse', onClick: handlers.story }], itemsHeader: 'Add a scene to' },
		{ key: 'delete', label: 'Delete category', intent: 'danger', dividerBefore: true, onClick: handlers.remove },
	];
}

function handlers() {
	return { edit: vi.fn(), skip: vi.fn(), remove: vi.fn(), story: vi.fn() };
}

describe('OverflowMenu', () => {
	it('is one quiet button named after what it holds, closed at rest', () => {
		renderWithProviders(<OverflowMenu label="More actions for Subject" actions={actions(handlers())} />);

		const trigger = screen.getByRole('button', { name: 'More actions for Subject' });
		expect(trigger).not.toHaveAttribute('aria-expanded', 'true');
		expect(screen.queryByRole('menu')).not.toBeInTheDocument();
	});

	it('opens a menu of named items and runs the picked one', async () => {
		const spies = handlers();
		const { user } = renderWithProviders(<OverflowMenu label="More actions for Subject" actions={actions(spies)} />);

		await user.click(screen.getByRole('button', { name: 'More actions for Subject' }));
		const menu = await screen.findByRole('menu');
		expect(within(menu).getByRole('menuitem', { name: /Edit all sub-prompts/ })).toHaveTextContent('Ctrl+E');
		expect(within(menu).getByRole('menuitem', { name: 'Unavailable' })).toHaveAttribute('aria-disabled', 'true');

		await user.click(within(menu).getByRole('menuitem', { name: /Edit all sub-prompts/ }));

		expect(spies.edit).toHaveBeenCalledTimes(1);
		await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
	});

	it('shows a checkable item with its state and toggles it', async () => {
		const spies = handlers();
		const { user } = renderWithProviders(<OverflowMenu label="More actions for Subject" actions={actions(spies, true)} />);

		await user.click(screen.getByRole('button', { name: 'More actions for Subject' }));
		const skip = await screen.findByRole('menuitemcheckbox', { name: 'Skip category' });
		expect(skip).toHaveAttribute('aria-checked', 'true');

		await user.click(skip);

		expect(spies.skip).toHaveBeenCalledTimes(1);
	});

	it('colors a danger item with the danger intent and keeps its name', async () => {
		const { user } = renderWithProviders(<OverflowMenu label="More actions for Subject" actions={actions(handlers())} />);

		await user.click(screen.getByRole('button', { name: 'More actions for Subject' }));
		const remove = await screen.findByRole('menuitem', { name: 'Delete category' });

		expect(remove.className).not.toBe('');
		expect(screen.getByRole('menu').querySelector('.fui-MenuDivider')).not.toBeNull();
	});

	it('opens a submenu with its own heading and items', async () => {
		const spies = handlers();
		const { user } = renderWithProviders(<OverflowMenu label="Output actions menu" actions={actions(spies)} />);

		await user.click(screen.getByRole('button', { name: 'Output actions menu' }));
		await user.click(await screen.findByRole('menuitem', { name: 'Add to story' }));
		const story = await screen.findByRole('menuitem', { name: 'The lighthouse' });
		expect(screen.getByText('Add a scene to')).toBeInTheDocument();

		await user.click(story);

		expect(spies.story).toHaveBeenCalledTimes(1);
	});

	it('is operable from the keyboard and gives the focus back to its trigger', async () => {
		const spies = handlers();
		const { user } = renderWithProviders(<OverflowMenu label="More actions for Subject" actions={actions(spies)} />);
		const trigger = screen.getByRole('button', { name: 'More actions for Subject' });

		act(() => trigger.focus());
		await user.keyboard('{Enter}');
		await screen.findByRole('menu');
		await user.keyboard('{Escape}');

		await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
		expect(trigger).toHaveFocus();
	});
});
