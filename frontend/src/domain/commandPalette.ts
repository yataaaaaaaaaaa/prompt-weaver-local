// The command palette's entries and search (Ctrl+K): every place and command of the app as one list, read from the
// stores' own data when the palette is shown (nothing is copied): the sections, the app's commands, the categories and
// their sub-prompts, the characters, the stories and their scenes, the checkpoints and LoRAs of the library, an output by
// its number. Pure: building the entries from those sources and ranking them for a query. What an entry does is
// src/stores/commandPaletteStore.ts.
import { normalizeTextForMatch } from './text';

export type PaletteTarget =
	| { kind: 'section'; section: string }
	| { kind: 'command'; command: string }
	| { kind: 'category'; categoryKey: string }
	| { kind: 'character'; characterId: string }
	| { kind: 'story'; storyId: string; sceneId: string | null }
	| { kind: 'model'; modelId: string }
	| { kind: 'lora'; loraId: string }
	| { kind: 'output'; outputId: string };

export type PaletteEntry = {
	/** Unique in the list. */
	id: string;
	/** What it is ('Section', 'Command', 'Category', 'Prompt', 'Character', 'Story', 'Scene', 'Checkpoint', 'LoRA', 'Output'). */
	group: string;
	label: string;
	/** Context shown after the label (a prompt's category, a scene's story, a shortcut). */
	detail: string;
	target: PaletteTarget;
};

export type PaletteSources = {
	sections: readonly { id: string; label: string; description: string }[];
	commands: readonly { id: string; label: string; shortcut: string }[];
	categories: readonly { key: string; name: string; prompts: readonly string[] }[];
	characters: readonly { id: string; name: string }[];
	stories: readonly { id: string; title: string; scenes: readonly { id: string; title: string }[] }[];
	models: readonly { id: string; name: string }[];
	loras: readonly { id: string; name: string }[];
	outputIds: readonly string[];
};

/** Every entry, in display order when there is no query: sections, commands, then the data. */
export function paletteEntries(sources: PaletteSources): PaletteEntry[] {
	return [
		...sources.sections.map((section) => entry('Section', `section:${section.id}`, section.label, section.description, { kind: 'section', section: section.id })),
		...sources.commands.map((command) => entry('Command', `command:${command.id}`, command.label, command.shortcut, { kind: 'command', command: command.id })),
		...sources.categories.flatMap((category) => [
			entry('Category', `category:${category.key}`, category.name, '', { kind: 'category', categoryKey: category.key }),
			...category.prompts.map((prompt, index) =>
				entry('Prompt', `prompt:${category.key}:${index}`, prompt, category.name, { kind: 'category', categoryKey: category.key }),
			),
		]),
		...sources.characters.map((character) => entry('Character', `character:${character.id}`, character.name, '', { kind: 'character', characterId: character.id })),
		...sources.stories.flatMap((story) => [
			entry('Story', `story:${story.id}`, story.title, `${story.scenes.length} scenes`, { kind: 'story', storyId: story.id, sceneId: null }),
			...story.scenes.map((scene) => entry('Scene', `scene:${scene.id}`, scene.title, story.title, { kind: 'story', storyId: story.id, sceneId: scene.id })),
		]),
		...sources.models.map((model) => entry('Checkpoint', `model:${model.id}`, model.name, '', { kind: 'model', modelId: model.id })),
		...sources.loras.map((lora) => entry('LoRA', `lora:${lora.id}`, lora.name, '', { kind: 'lora', loraId: lora.id })),
	];
}

function entry(group: string, id: string, label: string, detail: string, target: PaletteTarget): PaletteEntry {
	return { id, group, label, detail, target };
}

/** An output number typed in the palette ('12', '#0000000012'): its 10-digit id, or null. */
export function outputIdQuery(query: string): string | null {
	const match = /^#?(\d{1,10})$/.exec(query.trim());
	return match ? match[1].padStart(10, '0') : null;
}

/** The entries matching `query` (case and spaces ignored), best first (the label starts with it, then a word of the
 *  label does, then it is anywhere in the label or the detail; ties keep the display order), at most `limit`. An output
 *  number that exists comes first. With an empty query: the sections and commands. */
export function searchPalette(entries: readonly PaletteEntry[], sources: Pick<PaletteSources, 'outputIds'>, query: string, limit = 50): PaletteEntry[] {
	const needle = normalizeTextForMatch(query);
	if (!needle) {
		return entries.filter((item) => item.group === 'Section' || item.group === 'Command').slice(0, limit);
	}
	const outputId = outputIdQuery(query);
	const outputs: PaletteEntry[] =
		outputId !== null && sources.outputIds.includes(outputId) ? [entry('Output', `output:${outputId}`, `Output #${outputId}`, 'Show it in Create', { kind: 'output', outputId })] : [];
	const ranked = entries
		.map((item, index) => ({ item, index, rank: rankOf(item, needle) }))
		.filter((candidate) => candidate.rank !== null)
		.sort((left, right) => left.rank! - right.rank! || left.index - right.index)
		.map((candidate) => candidate.item);
	return [...outputs, ...ranked].slice(0, limit);
}

function rankOf(item: PaletteEntry, needle: string): number | null {
	const label = normalizeTextForMatch(item.label);
	if (label.startsWith(needle)) {
		return 0;
	}
	if (label.split(/[\s,·:()-]+/).some((word) => word.startsWith(needle))) {
		return 1;
	}
	if (label.includes(needle)) {
		return 2;
	}
	return normalizeTextForMatch(`${item.group} ${item.detail}`).includes(needle) ? 3 : null;
}
