import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { runCommand } from '../app/commands';
import { useCharactersStore } from '../stores/charactersStore';
import { useCommandPaletteStore } from '../stores/commandPaletteStore';
import { useNavigationStore } from '../stores/navigationStore';
import { useOutputsStore } from '../stores/outputsStore';
import { useStoryStore } from '../stores/storyStore';
import { character } from '../test/characterData';
import { renderWithProviders } from '../test/render';
import { story } from '../test/storyData';
import { CommandPalette } from './CommandPalette';
import { COMMAND_PALETTE_LABELS } from './commandPaletteLabels';

function open() {
	act(() => runCommand('command-palette'));
	return screen.getByRole('combobox', { name: COMMAND_PALETTE_LABELS.search });
}

describe('CommandPalette', () => {
	it('opens with Ctrl+K on the sections and commands, and goes to a character typed by name', async () => {
		useCharactersStore.setState({ characters: [character({ id: 'chr-000000000001', name: 'Mira Vale' })] });
		const { user } = renderWithProviders(<CommandPalette />);
		const search = open();
		const results = () => within(screen.getByRole('listbox', { name: COMMAND_PALETTE_LABELS.results })).getAllByRole('option');
		expect(results()[0]).toHaveTextContent('Create');

		await user.type(search, 'mira');
		expect(results()).toHaveLength(1);
		expect(results()[0]).toHaveAttribute('aria-selected', 'true');
		await user.keyboard('{Enter}');

		expect(useCommandPaletteStore.getState().open).toBe(false);
		expect(useNavigationStore.getState().section).toBe('characters');
		expect(useCharactersStore.getState().selectedId).toBe('chr-000000000001');
	});

	it('moves through the results with the arrow keys; an output number shows it in Create; a scene opens it', async () => {
		useOutputsStore.setState({ ids: ['0000000004', '0000000012'] });
		useStoryStore.setState({ stories: [story()] });
		const { user } = renderWithProviders(<CommandPalette />);
		let search = open();
		await user.type(search, '#12');
		await user.keyboard('{Enter}');
		expect(useNavigationStore.getState().section).toBe('create');

		search = open();
		await user.type(search, 'the storm');
		const options = within(screen.getByRole('listbox')).getAllByRole('option');
		expect(options[0]).toHaveTextContent('The storm');
		await user.keyboard('{ArrowDown}{ArrowUp}');
		expect(search).toHaveAttribute('aria-activedescendant', options[0].id);
		await user.click(options[0]);
		expect(useNavigationStore.getState().section).toBe('story');
		expect(useStoryStore.getState().selectedSceneId).toBe(story().scenes[1].id);
	});
});
