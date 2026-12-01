// The command palette's sources and actions (Ctrl+K, src/shell/CommandPalette.tsx): the entries are read from the owning
// stores when the palette is shown (the sections and commands of this app layer, the categories and their sub-prompts,
// the characters, the stories and scenes, the library's checkpoints and LoRAs, the output ids; nothing copied), searched
// by src/domain/commandPalette.ts; running one goes through the stores' own actions (and the app's commands).
import { useMemo } from 'react';
import { categoryKeyOf, type CategoryKey } from '../domain/categories';
import { paletteEntries, searchPalette, type PaletteEntry, type PaletteSources, type PaletteTarget } from '../domain/commandPalette';
import { useBoardStore } from '../stores/boardStore';
import { useCategoriesStore } from '../stores/categoriesStore';
import { useCharactersStore } from '../stores/charactersStore';
import { useCommandPaletteStore } from '../stores/commandPaletteStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useModelCatalogStore } from '../stores/modelCatalogStore';
import { goToSectionAction, useNavigationStore } from '../stores/navigationStore';
import { useNotificationsStore } from '../stores/notificationsStore';
import { useOutputsStore } from '../stores/outputsStore';
import { useStoryStore } from '../stores/storyStore';
import { isAppCommand, KEY_BINDINGS, runCommand, type AppCommand } from './commands';
import { SECTION_DESCRIPTIONS, SECTION_IDS, SECTION_LABELS, type SectionId } from './sections';
import { shortcutLabel } from '../ui/keyboard';

/** The commands the palette offers: every keymap command once (its label and shortcut), except the palette itself and
 *  the keys that only make sense pressed (the output arrows, F6). */
const PALETTE_COMMANDS: readonly AppCommand[] = [
	...new Set(KEY_BINDINGS.map((binding) => binding.command).filter((command) => !['command-palette', 'output-previous', 'output-next', 'next-region', 'previous-region'].includes(command))),
];

const STATIC_SOURCES: Pick<PaletteSources, 'sections' | 'commands'> = {
	sections: SECTION_IDS.map((id) => ({ id, label: SECTION_LABELS[id], description: SECTION_DESCRIPTIONS[id] })),
	commands: PALETTE_COMMANDS.map((command) => ({
		id: command,
		label: KEY_BINDINGS.find((binding) => binding.command === command)?.label ?? command,
		shortcut: shortcutLabel(command) ?? '',
	})),
};

/** The entries matching the palette's query, best first (read from the stores while the palette is open). */
export function usePaletteResults(): PaletteEntry[] {
	const query = useCommandPaletteStore((state) => state.query);
	const categories = useCategoriesStore((state) => state.categories);
	const characters = useCharactersStore((state) => state.characters);
	const stories = useStoryStore((state) => state.stories);
	const models = useLibraryStore((state) => state.models);
	const loras = useLibraryStore((state) => state.loras);
	const outputIds = useOutputsStore((state) => state.ids);
	const entries = useMemo(
		() =>
			paletteEntries({
				...STATIC_SOURCES,
				categories: categories.map((category) => ({ key: categoryKeyOf(category.text), name: category.text, prompts: category.subPrompts.map((item) => item.text).filter(Boolean) })),
				characters: characters.map(({ id, name }) => ({ id, name })),
				stories: stories.map((story) => ({ id: story.id, title: story.title, scenes: story.scenes.map(({ id, title }) => ({ id, title })) })),
				models: models.map(({ id, name }) => ({ id, name })),
				loras: loras.map(({ id, name }) => ({ id, name })),
				outputIds,
			}),
		[categories, characters, stories, models, loras, outputIds],
	);
	return useMemo(() => searchPalette(entries, { outputIds }, query), [entries, outputIds, query]);
}

/** Runs an entry (the palette closes first, so the focus can move to what it shows). */
export function runPaletteTarget(target: PaletteTarget): void {
	useCommandPaletteStore.getState().close();
	const navigation = useNavigationStore.getState();
	switch (target.kind) {
		case 'section':
			navigation.showSection(target.section as SectionId, { focus: true });
			return;
		case 'command':
			if (isAppCommand(target.command)) {
				runCommand(target.command);
			}
			return;
		case 'category':
			navigation.showSection('create');
			useBoardStore.getState().revealCategory(target.categoryKey as CategoryKey);
			return;
		case 'character':
			useCharactersStore.getState().select(target.characterId);
			navigation.showSection('characters');
			return;
		case 'story': {
			const story = useStoryStore.getState();
			story.selectStory(target.storyId);
			if (target.sceneId !== null) {
				useStoryStore.getState().selectScene(target.sceneId);
			}
			navigation.showSection('story');
			return;
		}
		case 'model': {
			const library = useLibraryStore.getState();
			library.selectModel(target.modelId);
			const name = library.models.find((model) => model.id === target.modelId)?.name ?? target.modelId;
			useNotificationsStore.getState().notify('success', `${name} is the current model.`, navigation.section === 'create' ? {} : { action: goToSectionAction('create') });
			return;
		}
		case 'lora':
			useModelCatalogStore.getState().setView('local');
			navigation.showSection('models');
			return;
		case 'output':
			void useOutputsStore.getState().select(target.outputId);
			navigation.showSection('create');
			return;
	}
}
