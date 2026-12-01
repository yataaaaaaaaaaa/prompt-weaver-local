// THE picture actions: one ordered registry of what can be done with a picture, wherever it appears (Create's viewer and
// filmstrip, the output details, a story scene's picture and its variants, the Images section, a character's reference
// images, the Edit versions). Pure: the ids, their order, wording and hints, which pictures offer which action, and the
// pure parts of Remix. The actions run in src/stores/pictureActions.ts (through the owning stores' actions); the one
// menu is src/features/pictures/PictureActionsMenu.tsx (its icons: pictureActionIcons.tsx).
import type { LoraWeight, OutputRecord } from '../api/types';
import { categoryKeyOf, subPromptKeyOf, type Category, type CategoryKey, type SubPromptKey } from './categories';
import { areNameEquivalent } from './text';

/** A picture an action applies to: a generated output (with the story scene it is shown for, when it is), an online
 *  image of the Images section, or one of a character's reference images. */
export type PictureRef =
	| { kind: 'output'; outputId: string; scene?: { storyId: string; sceneId: string; sceneTitle: string } }
	| { kind: 'online'; imageKey: string; pageUrl: string | null }
	| { kind: 'character-image'; characterId: string; imageId: string; name: string };

/** Every action, in THE order every menu shows them. */
export const PICTURE_ACTION_IDS = [
	'edit',
	'add-to-story',
	'create-character',
	'character-reference',
	'remix',
	'use-loras',
	'copy-prompt',
	'show-in-create',
	'open-source',
	'export',
	'trash',
] as const;

export type PictureActionId = (typeof PICTURE_ACTION_IDS)[number];

export type PictureActionSpec = {
	/** The item's name, the same everywhere. */
	label: string;
	/** What it does (tooltips). */
	hint: string;
	/** The pictures that offer it. */
	kinds: readonly PictureRef['kind'][];
	/** It needs a target picked in a submenu: a story (or a new one), a character. */
	target?: 'story' | 'character';
	/** The red danger action. */
	danger?: true;
};

export const PICTURE_ACTIONS: Readonly<Record<PictureActionId, PictureActionSpec>> = {
	edit: {
		label: 'Edit',
		hint: 'Edit this picture: extend it, repaint an area, change the expression, the pose or the angle',
		kinds: ['output'],
	},
	'add-to-story': {
		label: 'Add to story',
		hint: 'Add this picture to a story as a new scene (its picture, sub-prompts and seed)',
		kinds: ['output'],
		target: 'story',
	},
	'create-character': {
		label: 'Create character',
		hint: "New character prefilled with this picture's tags, LoRAs and seed; the picture becomes its reference",
		kinds: ['output', 'online'],
	},
	'character-reference': {
		label: 'Use as character reference',
		hint: "Add this picture to a character's reference images",
		kinds: ['output'],
		target: 'character',
	},
	remix: {
		label: 'Remix',
		hint: "Use this picture's model, LoRAs with their weights, tags and seed in Create",
		kinds: ['output', 'online'],
	},
	'use-loras': {
		label: 'Use these LoRAs',
		hint: "Make the LoRA selection this picture's LoRAs, with their weights",
		kinds: ['output', 'online'],
	},
	'copy-prompt': { label: 'Copy prompt', hint: 'Copy the full prompt of this picture', kinds: ['output', 'online'] },
	'show-in-create': { label: 'Show in Create', hint: "Show this picture in Create's viewer", kinds: ['output'] },
	'open-source': { label: 'Open source page', hint: 'Open the page of this image on its website', kinds: ['online'] },
	export: { label: 'Export picture', hint: 'Save the picture as a PNG file', kinds: ['output', 'character-image'] },
	trash: { label: 'Move to trash', hint: 'Move to the app trash (Undo restores it)', kinds: ['output'], danger: true },
};

/** The actions `picture` offers, in THE order, without those of `except` (what the place already is: Show in Create
 *  inside Create, Edit of the version being edited...). An online image without a page has no Open source page. */
export function pictureActionIds(picture: PictureRef, except: readonly PictureActionId[] = []): PictureActionId[] {
	return PICTURE_ACTION_IDS.filter(
		(id) =>
			PICTURE_ACTIONS[id].kinds.includes(picture.kind) &&
			!except.includes(id) &&
			!(id === 'open-source' && picture.kind === 'online' && !picture.pageUrl),
	);
}

/** File name of an exported picture. */
export function exportFileName(picture: PictureRef): string {
	switch (picture.kind) {
		case 'output':
			return `${picture.outputId}.png`;
		case 'character-image':
			return `${picture.name.replace(/[<>:"/\\|?*\s]+/g, '-')}-${picture.imageId}.png`;
		case 'online':
			return `${picture.imageKey.replace(/[^a-z0-9-]+/gi, '-')}.png`;
	}
}

// ---------------------------------------------------------------------------
// Remix of an output (the pure parts; the stores apply them)
// ---------------------------------------------------------------------------

export type OutputRemix = {
	/** The library model to select (the output's model_id), or null when the library no longer has it. */
	modelId: string | null;
	/** The LoRA selection, with the output's weights (those still in the library). */
	loras: LoraWeight[];
	/** The image seed it was made with (the seed field gets it, behavior Fixed). */
	seed: number;
	/** The sub-prompts it used that the board still has, to lock (one per category). */
	locks: { categoryKey: CategoryKey; promptKey: SubPromptKey }[];
	/** Its sub-prompts the board no longer has (category or text), named for the notification. */
	missing: string[];
};

/** What Remix sets in Create from an output: its model, LoRAs with weights, seed, and its sub-prompts locked in the
 *  user's categories (matched like forbidden rules: case, whitespace and tag order ignored). `modelIds` and `loraIds`
 *  are the library's. */
export function outputRemix(
	record: Pick<OutputRecord, 'model_id' | 'active_loras' | 'seed' | 'image_seed' | 'selections'>,
	categories: readonly Category[],
	modelIds: ReadonlySet<string>,
	loraIds: ReadonlySet<string>,
): OutputRemix {
	const locks: OutputRemix['locks'] = [];
	const missing: string[] = [];
	for (const selection of record.selections) {
		if (!selection.prompt_text.trim()) {
			continue;
		}
		const category = categories.find((item) => categoryKeyOf(item.text) === categoryKeyOf(selection.category_name));
		const subPrompt = category?.subPrompts.find((item) => areNameEquivalent(item.text, selection.prompt_text));
		if (!category || !subPrompt) {
			missing.push(`${selection.category_name}: ${selection.prompt_text}`);
			continue;
		}
		const categoryKey = categoryKeyOf(category.text);
		if (!locks.some((lock) => lock.categoryKey === categoryKey)) {
			locks.push({ categoryKey, promptKey: subPromptKeyOf(subPrompt.text) });
		}
	}
	return {
		modelId: modelIds.has(record.model_id) ? record.model_id : null,
		loras: record.active_loras.filter((lora) => loraIds.has(lora.id)).map(({ id, weight }) => ({ id, weight })),
		seed: record.image_seed ?? record.seed,
		locks,
		missing,
	};
}
