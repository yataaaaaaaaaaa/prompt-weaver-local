import { describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import type { ModelSpec } from '../api/types';
import { makeCategory, makeSubPrompt, subPromptKeyOf } from '../domain/categories';
import type { PictureRef } from '../domain/pictureActions';
import { desktop } from '../services/desktop';
import { download } from '../services/download';
import { character } from '../test/characterData';
import { sceneOutput } from '../test/storyData';
import { useCategoriesStore } from './categoriesStore';
import { useCharactersStore } from './charactersStore';
import { useEditStore } from './editStore';
import { useGenerationSettingsStore } from './generationSettingsStore';
import { useImageLibraryStore } from './imageLibraryStore';
import { useLibraryStore } from './libraryStore';
import { useNavigationStore } from './navigationStore';
import { useNotificationsStore } from './notificationsStore';
import { useOutputsStore } from './outputsStore';
import { runPictureAction } from './pictureActions';
import { useStoryStore } from './storyStore';

const OUTPUT: PictureRef = { kind: 'output', outputId: '0000000007' };
const MODEL: ModelSpec = { id: 'model-a', name: 'model-a.safetensors', path: 'D:/m/model-a.safetensors', default_width: 1024, default_height: 1024, torch_dtype: 'float16', source: null };
const RECORD = sceneOutput('0000000007', {
	model_id: 'model-a',
	active_loras: [{ id: 'style', weight: 0.6 }],
	image_seed: 42,
	selections: [{ category_name: 'Hair', prompt_text: 'silver hair', locked: false, induced_lora_ids: [] }],
});
const notifications = () => useNotificationsStore.getState().notifications.map(({ intent, message, action }) => ({ intent, message, action: action?.label ?? null }));

function withRecord() {
	vi.spyOn(api, 'getOutput').mockResolvedValue(RECORD);
}

describe('runPictureAction on an output', () => {
	it('runs each action through its owning store', async () => {
		withRecord();
		const open = vi.fn(async () => true);
		const addSceneFromOutput = vi.fn(async () => null);
		const startCreateFromOutput = vi.fn(async () => undefined);
		const trashOutput = vi.fn(async () => undefined);
		const copyPrompt = vi.fn(async () => undefined);
		const select = vi.fn(async () => undefined);
		useEditStore.setState({ open });
		useStoryStore.setState({ addSceneFromOutput });
		useCharactersStore.setState({ startCreateFromOutput });
		useOutputsStore.setState({ trashOutput, copyPrompt, select });

		await runPictureAction('edit', OUTPUT);
		await runPictureAction('edit', { ...OUTPUT, scene: { storyId: 'sty-1', sceneId: 'scn-1', sceneTitle: 'Storm' } });
		await runPictureAction('add-to-story', OUTPUT, 'sty-1');
		await runPictureAction('add-to-story', OUTPUT, null);
		await runPictureAction('create-character', OUTPUT);
		await runPictureAction('copy-prompt', OUTPUT);
		await runPictureAction('trash', OUTPUT);
		await runPictureAction('show-in-create', OUTPUT);

		expect(open.mock.calls).toEqual([
			['0000000007', { kind: 'create' }],
			['0000000007', { kind: 'scene', storyId: 'sty-1', sceneId: 'scn-1', sceneTitle: 'Storm' }],
		]);
		expect(addSceneFromOutput.mock.calls).toEqual([
			['sty-1', '0000000007'],
			[null, '0000000007'],
		]);
		expect(startCreateFromOutput).toHaveBeenCalledWith('0000000007');
		expect(copyPrompt).toHaveBeenCalledWith('0000000007');
		expect(trashOutput).toHaveBeenCalledWith('0000000007');
		expect(select).toHaveBeenCalledWith('0000000007');
		expect(useNavigationStore.getState().section).toBe('create');
	});

	it("remixes: the output's model, LoRAs with their weights, seed (Fixed) and sub-prompts (locked) in Create", async () => {
		withRecord();
		useLibraryStore.setState({ models: [MODEL], loras: [{ id: 'style', name: 'Style', path: 'D:/l/style.safetensors', source: null }], selectedModelId: '' });
		useCategoriesStore.setState({ categories: [{ ...makeCategory('Hair'), subPrompts: [makeSubPrompt('red hair'), makeSubPrompt('silver hair')] }] });
		useNavigationStore.setState({ section: 'story' });

		await runPictureAction('remix', OUTPUT);

		expect(useLibraryStore.getState()).toMatchObject({ selectedModelId: 'model-a', selectedLoras: [{ id: 'style', weight: 0.6 }] });
		expect(useGenerationSettingsStore.getState()).toMatchObject({ seedInput: '42', imageSeedBehavior: 'fixed' });
		const hair = useCategoriesStore.getState().categories[0];
		expect(hair.subPrompts.find((item) => subPromptKeyOf(item.text) === subPromptKeyOf('silver hair'))?.state).toBe('lock');
		expect(notifications()).toEqual([{ intent: 'success', message: 'Remixing #0000000007: its model, 1 LoRA, seed 42, 1 locked sub-prompt in Create.', action: 'Go to Create' }]);
	});

	it('uses its LoRAs, adds it to a character, exports it', async () => {
		withRecord();
		useLibraryStore.setState({ loras: [{ id: 'style', name: 'Style', path: 'D:/l/style.safetensors', source: null }] });
		const addReferenceImage = vi.fn(async () => character({ name: 'Mira' }));
		useCharactersStore.setState({ addReferenceImage });
		const blob = new Blob(['png']);
		vi.spyOn(api, 'pictureBlob').mockResolvedValue(blob);
		const saved = vi.spyOn(download, 'blob').mockImplementation(() => undefined);

		await runPictureAction('use-loras', OUTPUT);
		await runPictureAction('character-reference', OUTPUT, 'chr-1');
		await runPictureAction('export', OUTPUT);

		expect(useLibraryStore.getState().selectedLoras).toEqual([{ id: 'style', weight: 0.6 }]);
		expect(addReferenceImage).toHaveBeenCalledWith('chr-1', { kind: 'output', output_id: '0000000007' });
		expect(saved).toHaveBeenCalledWith('0000000007.png', blob);
		expect(notifications().map((item) => item.message)).toEqual(['The LoRA selection is the 1 LoRA of #0000000007.', '#0000000007 is a reference image of Mira.']);
	});
});

describe('runPictureAction on an online image', () => {
	it("uses the image library's actions and opens the page outside the app", async () => {
		const applyImageLoras = vi.fn(async () => undefined);
		const copyPrompt = vi.fn(async () => undefined);
		const switchToImageCheckpoint = vi.fn(async () => undefined);
		const addTagsToCategory = vi.fn();
		useImageLibraryStore.setState({ applyImageLoras, copyPrompt, switchToImageCheckpoint, addTagsToCategory });
		const startCreateFromImage = vi.fn(async () => undefined);
		useCharactersStore.setState({ startCreateFromImage });
		const openLink = vi.spyOn(desktop, 'openLink').mockImplementation(() => undefined);
		const image: PictureRef = { kind: 'online', imageKey: 'civitai:3001', pageUrl: 'https://civitai.com/images/3001' };

		await runPictureAction('use-loras', image);
		await runPictureAction('copy-prompt', image);
		await runPictureAction('create-character', image);
		await runPictureAction('open-source', image);
		await runPictureAction('remix', image);

		expect(applyImageLoras).toHaveBeenCalledTimes(2);
		expect(copyPrompt).toHaveBeenCalledWith('civitai:3001');
		expect(startCreateFromImage).toHaveBeenCalledWith('civitai:3001');
		expect(openLink).toHaveBeenCalledWith('https://civitai.com/images/3001');
		expect(switchToImageCheckpoint).toHaveBeenCalledWith('civitai:3001');
		expect(addTagsToCategory).toHaveBeenCalledWith('civitai:3001', null);
	});
});
