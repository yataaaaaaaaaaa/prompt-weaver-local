import { describe, expect, it } from 'vitest';
import { sceneOutput } from '../test/storyData';
import { makeCategory, makeSubPrompt, subPromptKeyOf, type Category } from './categories';
import { exportFileName, outputRemix, PICTURE_ACTION_IDS, PICTURE_ACTIONS, pictureActionIds, type PictureRef } from './pictureActions';

const OUTPUT: PictureRef = { kind: 'output', outputId: '0000000004' };
const ONLINE: PictureRef = { kind: 'online', imageKey: 'civitai:3001', pageUrl: 'https://civitai.com/images/3001' };
const REFERENCE: PictureRef = { kind: 'character-image', characterId: 'chr-000000000001', imageId: 'img-000000000001', name: 'Mira Vale' };

describe('the picture actions', () => {
	it('lists every action once, each with its wording and the pictures that offer it', () => {
		expect(new Set(PICTURE_ACTION_IDS).size).toBe(PICTURE_ACTION_IDS.length);
		const labels = PICTURE_ACTION_IDS.map((id) => PICTURE_ACTIONS[id].label);
		expect(new Set(labels).size).toBe(labels.length);
		expect(labels).toEqual([
			'Edit',
			'Add to story',
			'Create character',
			'Use as character reference',
			'Remix',
			'Use these LoRAs',
			'Copy prompt',
			'Show in Create',
			'Open source page',
			'Export picture',
			'Move to trash',
		]);
	});

	it('offers each picture its actions in THE order, without those of the place', () => {
		expect(pictureActionIds(OUTPUT)).toEqual(['edit', 'add-to-story', 'create-character', 'character-reference', 'remix', 'use-loras', 'copy-prompt', 'show-in-create', 'export', 'trash']);
		expect(pictureActionIds(OUTPUT, ['show-in-create', 'trash'])).not.toContain('show-in-create');
		expect(pictureActionIds(ONLINE)).toEqual(['create-character', 'remix', 'use-loras', 'copy-prompt', 'open-source']);
		expect(pictureActionIds({ ...ONLINE, pageUrl: null })).not.toContain('open-source');
		expect(pictureActionIds(REFERENCE)).toEqual(['export']);
	});

	it('names exported files', () => {
		expect(exportFileName(OUTPUT)).toBe('0000000004.png');
		expect(exportFileName(REFERENCE)).toBe('Mira-Vale-img-000000000001.png');
	});
});

describe('outputRemix', () => {
	const categories: Category[] = [
		{ ...makeCategory('Hair'), subPrompts: [makeSubPrompt('silver hair, long hair'), makeSubPrompt('red hair')] },
		{ ...makeCategory('Place'), subPrompts: [makeSubPrompt('park')] },
	];

	it("takes the output's model, LoRAs with weights, seed and sub-prompts (matched like forbidden rules)", () => {
		const record = sceneOutput('0000000004', {
			model_id: 'model-a',
			active_loras: [
				{ id: 'style', weight: 0.6 },
				{ id: 'gone', weight: 1 },
			],
			seed: 11,
			image_seed: 42,
			selections: [
				{ category_name: 'hair', prompt_text: 'Long hair,  silver hair', locked: false, induced_lora_ids: [] },
				{ category_name: 'Place', prompt_text: 'beach', locked: false, induced_lora_ids: [] },
				{ category_name: 'Mood', prompt_text: 'smile', locked: false, induced_lora_ids: [] },
			],
		});
		expect(outputRemix(record, categories, new Set(['model-a']), new Set(['style']))).toEqual({
			modelId: 'model-a',
			loras: [{ id: 'style', weight: 0.6 }],
			seed: 42,
			locks: [{ categoryKey: 'hair', promptKey: subPromptKeyOf('silver hair, long hair') }],
			missing: ['Place: beach', 'Mood: smile'],
		});
		expect(outputRemix({ ...record, image_seed: null }, categories, new Set(), new Set()).modelId).toBeNull();
		expect(outputRemix({ ...record, image_seed: null }, categories, new Set(), new Set()).seed).toBe(11);
	});
});
