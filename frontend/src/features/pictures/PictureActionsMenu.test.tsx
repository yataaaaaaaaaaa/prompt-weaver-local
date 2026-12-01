import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useStoryStore } from '../../stores/storyStore';
import { menuItemNames, openMenu } from '../../test/menus';
import { renderWithProviders } from '../../test/render';
import { story } from '../../test/storyData';
import { PictureActionsMenu, PictureContextMenu } from './PictureActionsMenu';

describe('PictureActionsMenu', () => {
	it("lists the picture's actions in THE order, wording and icons, without those of the place", async () => {
		const { user } = renderWithProviders(<PictureActionsMenu picture={{ kind: 'output', outputId: '0000000004' }} except={['show-in-create']} />);
		const menu = await openMenu(user, screen.getByRole('button', { name: 'Actions for #0000000004' }));
		expect(menuItemNames(menu)).toEqual(['Edit', 'Add to story', 'Create character', 'Use as character reference', 'Remix', 'Use these LoRAs', 'Copy prompt', 'Export picture', 'Move to trash']);
		// Without characters there is no one to add the reference to.
		expect(within(menu).getByRole('menuitem', { name: 'Use as character reference' })).toHaveAttribute('aria-disabled', 'true');
		expect(menu.querySelectorAll('[role="menuitem"] svg').length).toBeGreaterThanOrEqual(9);
	});

	it('adds the picture to a story picked in the submenu', async () => {
		const addSceneFromOutput = vi.fn(async () => null);
		useStoryStore.setState({ stories: [story()], addSceneFromOutput });
		const { user } = renderWithProviders(<PictureActionsMenu picture={{ kind: 'output', outputId: '0000000004' }} />);
		const menu = await openMenu(user, screen.getByRole('button', { name: 'Actions for #0000000004' }));
		await user.click(within(menu).getByRole('menuitem', { name: 'Add to story' }));
		const submenu = (await screen.findAllByRole('menu')).at(-1)!;
		expect(menuItemNames(submenu)).toEqual(['New story', 'The lighthouse']);
		await user.click(within(submenu).getByRole('menuitem', { name: 'The lighthouse' }));
		expect(addSceneFromOutput).toHaveBeenCalledWith(story().id, '0000000004');
	});

	it('is the context menu of a picture element', async () => {
		renderWithProviders(
			<PictureContextMenu picture={{ kind: 'online', imageKey: 'civitai:3001', pageUrl: null }}>
				<div role="img" aria-label="Thumbnail" />
			</PictureContextMenu>,
		);
		fireEvent.contextMenu(screen.getByRole('img', { name: 'Thumbnail' }));
		const menu = await screen.findByRole('menu');
		expect(menuItemNames(menu)).toEqual(['Create character', 'Remix', 'Use these LoRAs', 'Copy prompt']);
	});
});
