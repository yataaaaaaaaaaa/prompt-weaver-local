// THE picture actions, run: what each action of src/domain/pictureActions.ts does with a picture, through the owning
// stores' actions (no rule twice: Edit is the edit store's open, Add to story the story store's addSceneFromOutput,
// Create character the characters store's startCreateFromOutput / startCreateFromImage, Use these LoRAs the LoRA
// selection or the image library's applyImageLoras, ...). Every action that changes another section's state says so
// with a 'Go to <section>' notification. Views call runPictureAction (through PictureActionsMenu); the co-writer and the
// command palette may too. Never rejects: failures are notified.
import { api } from '../api/client';
import { characterImageUrl, outputImageUrl } from '../api/config';
import { exportFileName, outputRemix, type PictureActionId, type PictureRef } from '../domain/pictureActions';
import { desktop } from '../services/desktop';
import { download } from '../services/download';
import { useCategoriesStore } from './categoriesStore';
import { useCharactersStore } from './charactersStore';
import { useEditStore } from './editStore';
import { useGenerationSettingsStore } from './generationSettingsStore';
import { useImageLibraryStore } from './imageLibraryStore';
import { useLibraryStore } from './libraryStore';
import { goToSectionAction, useNavigationStore } from './navigationStore';
import { reportError, useNotificationsStore } from './notificationsStore';
import { useOutputsStore } from './outputsStore';
import { useStoryStore } from './storyStore';

const notify = (...args: Parameters<ReturnType<typeof useNotificationsStore.getState>['notify']>) => useNotificationsStore.getState().notify(...args);

/** 'Go to <section>' unless that section is shown. */
function goTo(section: Parameters<typeof goToSectionAction>[0]) {
	return useNavigationStore.getState().section === section ? {} : { action: goToSectionAction(section) };
}

/** Runs `id` on `picture`. `target`: the story (null: a new story) of Add to story, the character of Use as character
 *  reference. */
export async function runPictureAction(id: PictureActionId, picture: PictureRef, target: string | null = null): Promise<void> {
	try {
		switch (picture.kind) {
			case 'output':
				return await runOutputAction(id, picture, target);
			case 'online':
				return await runOnlineAction(id, picture);
			case 'character-image':
				if (id === 'export') {
					await exportPicture(characterImageUrl(picture.characterId, picture.imageId), exportFileName(picture));
				}
				return;
		}
	} catch (error) {
		reportError(error, 'The action could not be done');
	}
}

async function runOutputAction(id: PictureActionId, picture: Extract<PictureRef, { kind: 'output' }>, target: string | null): Promise<void> {
	const { outputId } = picture;
	switch (id) {
		case 'edit':
			await useEditStore.getState().open(outputId, picture.scene ? { kind: 'scene', ...picture.scene } : { kind: 'create' });
			return;
		case 'add-to-story':
			await useStoryStore.getState().addSceneFromOutput(target, outputId);
			return;
		case 'create-character':
			await useCharactersStore.getState().startCreateFromOutput(outputId);
			return;
		case 'character-reference': {
			if (target === null) {
				return;
			}
			const character = await useCharactersStore.getState().addReferenceImage(target, { kind: 'output', output_id: outputId });
			if (character) {
				notify('success', `#${outputId} is a reference image of ${character.name}.`, goTo('characters'));
			}
			return;
		}
		case 'remix':
			await remixOutput(outputId);
			return;
		case 'use-loras':
			await useOutputLoras(outputId);
			return;
		case 'copy-prompt':
			await useOutputsStore.getState().copyPrompt(outputId);
			return;
		case 'show-in-create':
			await useOutputsStore.getState().select(outputId);
			useNavigationStore.getState().showSection('create');
			return;
		case 'export':
			await exportPicture(outputImageUrl(outputId), exportFileName(picture));
			return;
		case 'trash':
			await useOutputsStore.getState().trashOutput(outputId);
			return;
		case 'open-source':
			return;
	}
}

async function runOnlineAction(id: PictureActionId, picture: Extract<PictureRef, { kind: 'online' }>): Promise<void> {
	const images = useImageLibraryStore.getState();
	switch (id) {
		case 'create-character':
			await useCharactersStore.getState().startCreateFromImage(picture.imageKey);
			return;
		case 'remix':
			// The image's checkpoint, then its LoRAs with their weights (each installed when needed), then its tags as a
			// new category; each step says what it did.
			await images.switchToImageCheckpoint(picture.imageKey);
			await useImageLibraryStore.getState().applyImageLoras(picture.imageKey);
			useImageLibraryStore.getState().addTagsToCategory(picture.imageKey, null);
			return;
		case 'use-loras':
			await images.applyImageLoras(picture.imageKey);
			return;
		case 'copy-prompt':
			await images.copyPrompt(picture.imageKey);
			return;
		case 'open-source':
			if (picture.pageUrl) {
				desktop.openLink(picture.pageUrl);
			}
			return;
		default:
			return;
	}
}

/** Remix: the output's model, LoRAs with their weights, seed (Fixed) and sub-prompts (locked) become Create's. */
async function remixOutput(outputId: string): Promise<void> {
	const record = await useOutputsStore.getState().readRecord(outputId);
	if (!record) {
		notify('warning', `Output #${outputId} cannot be read: it may have been deleted.`);
		return;
	}
	const library = useLibraryStore.getState();
	const categories = useCategoriesStore.getState();
	const remix = outputRemix(record, categories.categories, new Set(library.models.map((model) => model.id)), new Set(library.loras.map((lora) => lora.id)));
	if (remix.modelId !== null) {
		library.selectModel(remix.modelId);
	}
	library.setLoraSelection(remix.loras);
	const settings = useGenerationSettingsStore.getState();
	settings.setSeedInput(String(remix.seed));
	settings.setImageSeedBehavior('fixed');
	for (const lock of remix.locks) {
		categories.setSubPromptState(lock.categoryKey, lock.promptKey, 'lock');
	}
	const parts = [remix.modelId !== null ? 'its model' : null, `${remix.loras.length} LoRA${remix.loras.length === 1 ? '' : 's'}`, `seed ${remix.seed}`, `${remix.locks.length} locked sub-prompt${remix.locks.length === 1 ? '' : 's'}`];
	notify('success', `Remixing #${outputId}: ${parts.filter(Boolean).join(', ')} in Create.`, goTo('create'));
	const problems = [...(remix.modelId === null ? ['its model is not in the library'] : []), ...remix.missing.map((item) => `${item} is not on the board`)];
	if (problems.length) {
		notify('warning', problems.join('; ') + '.', { title: 'Partly remixed' });
	}
}

/** Use these LoRAs of an output: the LoRA selection becomes its LoRAs with their weights (those still in the library). */
async function useOutputLoras(outputId: string): Promise<void> {
	const record = await useOutputsStore.getState().readRecord(outputId);
	if (!record) {
		return;
	}
	const library = useLibraryStore.getState();
	const known = new Set(library.loras.map((lora) => lora.id));
	const loras = record.active_loras.filter((lora) => known.has(lora.id));
	library.setLoraSelection(loras);
	notify('success', `The LoRA selection is the ${loras.length} LoRA${loras.length === 1 ? '' : 's'} of #${outputId}.`, goTo('create'));
	const missing = record.active_loras.length - loras.length;
	if (missing > 0) {
		notify('warning', `${missing} LoRA${missing === 1 ? ' is' : 's are'} no longer in the library.`);
	}
}

async function exportPicture(url: string, fileName: string): Promise<void> {
	download.blob(fileName, await api.pictureBlob(url));
}
