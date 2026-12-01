import { describe, expect, it } from 'vitest';
import { outputIdQuery, paletteEntries, searchPalette, type PaletteSources } from './commandPalette';

const SOURCES: PaletteSources = {
	sections: [
		{ id: 'create', label: 'Create', description: 'Compose prompts and generate' },
		{ id: 'story', label: 'Story', description: 'Illustrate a story' },
	],
	commands: [{ id: 'generate', label: 'Generate', shortcut: 'Ctrl+G' }],
	categories: [{ key: 'hair', name: 'Hair', prompts: ['silver hair', 'red hair, braid'] }],
	characters: [{ id: 'chr-1', name: 'Mira Vale' }],
	stories: [{ id: 'sty-1', title: 'The lighthouse', scenes: [{ id: 'scn-1', title: 'The storm' }] }],
	models: [{ id: 'model-a', name: 'studio_xl.safetensors' }],
	loras: [{ id: 'style', name: 'Watercolor Wash' }],
	outputIds: ['0000000004', '0000000012'],
};
const entries = paletteEntries(SOURCES);
const search = (query: string) => searchPalette(entries, SOURCES, query).map((item) => `${item.group}: ${item.label}`);

describe('the command palette', () => {
	it('lists every place and command once', () => {
		expect(new Set(entries.map((item) => item.id)).size).toBe(entries.length);
		expect(entries.map((item) => item.group)).toEqual(['Section', 'Section', 'Command', 'Category', 'Prompt', 'Prompt', 'Character', 'Story', 'Scene', 'Checkpoint', 'LoRA']);
	});

	it('shows the sections and commands without a query', () => {
		expect(search('')).toEqual(['Section: Create', 'Section: Story', 'Command: Generate']);
	});

	it('ranks label starts, then word starts, then anywhere, then the context', () => {
		expect(search('st')).toEqual(['Section: Story', 'Checkpoint: studio_xl.safetensors', 'Scene: The storm', 'Story: The lighthouse']);
		expect(search('hair')).toEqual(['Category: Hair', 'Prompt: silver hair', 'Prompt: red hair, braid']);
		expect(search('lighthouse')).toEqual(['Story: The lighthouse', 'Scene: The storm']);
		expect(search('MIRA')).toEqual(['Character: Mira Vale']);
		expect(search('zzz')).toEqual([]);
	});

	it('finds an output by its number', () => {
		expect(outputIdQuery('12')).toBe('0000000012');
		expect(outputIdQuery('#0000000004')).toBe('0000000004');
		expect(outputIdQuery('x12')).toBeNull();
		expect(search('12')[0]).toBe('Output: Output #0000000012');
		expect(search('99')).toEqual([]);
	});
});
