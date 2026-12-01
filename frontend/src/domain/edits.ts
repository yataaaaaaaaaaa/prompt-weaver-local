// THE edit domain of the frontend (pure): the operations of the Edit section and their labels, the Danbooru tag presets
// (expressions, camera views) and how a preset rewrites a prompt, the outpaint geometry (directions and amount, or a
// target aspect ratio), the per-tool drafts with their defaults (EDIT_DEFAULTS, the backend's one definition), what
// still blocks an edit, and how an edit request is built from an output (its model, LoRAs with weights, prompt, steps,
// CFG and seed). The backend owns how an operation runs and what it needs (services/edits.py); the mask strokes, the
// skeleton and the canvas math are src/domain/editCanvas.ts.
import { EDIT_DEFAULTS } from '../api/defaults.gen';
import type {
	EditOperation,
	EditParams,
	EditRequest,
	FaceRegion,
	GenerationLoRA,
	MaskStrokeInput,
	ModelSpec,
	OutputEdit,
	OutputRecord,
	PoseFigure,
} from '../api/types';
import { promptOfSelections } from './generationRequest';
import type { LibraryData } from './library';
import { resolveLoraSelection } from './loraSelection';
import { editTags, joinPromptTags, normalizeTagId, splitPromptTags } from './text';

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

/** The operations, in tool palette order. */
export const EDIT_OPERATIONS = ['outpaint', 'inpaint', 'expression', 'pose', 'angle', 'variation', 'upscale'] as const satisfies readonly EditOperation[];

/** Every operation's name (exhaustive: the type-check fails when the backend adds one). */
export const EDIT_OPERATION_LABELS: Readonly<Record<EditOperation, string>> = {
	outpaint: 'Outpaint',
	inpaint: 'Inpaint',
	expression: 'Expression',
	pose: 'Pose',
	angle: 'Angle',
	variation: 'Variation',
	upscale: 'Upscale',
};

/** What each operation does (tool tooltips). */
export const EDIT_OPERATION_DESCRIPTIONS: Readonly<Record<EditOperation, string>> = {
	outpaint: 'Extend the canvas: paint what lies beyond its edges',
	inpaint: 'Repaint an area you brush: fix hands, change clothes, remove an object',
	expression: 'Change the facial expression: the face is found and repainted',
	pose: 'Move limbs: drag the joints of the skeleton, the picture follows the new pose',
	angle: 'Change the camera angle or framing, keeping the character',
	variation: 'A variation of the whole picture',
	upscale: 'Enlarge the picture and add details',
};

/** Which canvas input an operation uses. */
export type EditCanvasMode = 'none' | 'mask' | 'face' | 'pose' | 'outpaint';
export const EDIT_CANVAS_MODES: Readonly<Record<EditOperation, EditCanvasMode>> = {
	outpaint: 'outpaint',
	inpaint: 'mask',
	expression: 'face',
	pose: 'pose',
	angle: 'none',
	variation: 'none',
	upscale: 'none',
};

/** Display text of an output's edit (the viewer's details): 'Outpaint of #0000000004'. */
export function outputEditText(edit: Pick<OutputEdit, 'operation' | 'source_output_id'>): string {
	return `${EDIT_OPERATION_LABELS[edit.operation]} of #${edit.source_output_id}`;
}

// ---------------------------------------------------------------------------
// Tag presets (Danbooru tags)
// ---------------------------------------------------------------------------

export type TagPreset = { id: string; label: string; tags: readonly string[] };

export const EXPRESSION_PRESETS: readonly TagPreset[] = [
	{ id: 'smile', label: 'Smile', tags: ['smile'] },
	{ id: 'grin', label: 'Grin', tags: ['grin'] },
	{ id: 'laughing', label: 'Laughing', tags: ['laughing', 'open mouth'] },
	{ id: 'angry', label: 'Angry', tags: ['angry', 'frown', 'v-shaped eyebrows'] },
	{ id: 'sad', label: 'Sad', tags: ['sad', 'frown'] },
	{ id: 'surprised', label: 'Surprised', tags: ['surprised', 'open mouth', 'wide-eyed'] },
	{ id: 'blush', label: 'Blush', tags: ['blush', 'embarrassed'] },
	{ id: 'crying', label: 'Crying', tags: ['crying', 'tears'] },
	{ id: 'closed-eyes', label: 'Closed eyes', tags: ['closed eyes', 'smile'] },
	{ id: 'wink', label: 'Wink', tags: ['one eye closed', 'smile'] },
	{ id: 'smug', label: 'Smug', tags: ['smug', 'smirk'] },
	{ id: 'pout', label: 'Pout', tags: ['pout'] },
	{ id: 'scared', label: 'Scared', tags: ['scared', 'open mouth'] },
	{ id: 'expressionless', label: 'Neutral', tags: ['expressionless', 'closed mouth'] },
];

export const VIEW_PRESETS: readonly TagPreset[] = [
	{ id: 'from-above', label: 'From above', tags: ['from above'] },
	{ id: 'from-below', label: 'From below', tags: ['from below'] },
	{ id: 'from-side', label: 'From side', tags: ['from side', 'profile'] },
	{ id: 'from-behind', label: 'From behind', tags: ['from behind'] },
	{ id: 'three-quarter', label: 'Three-quarter view', tags: ['three-quarter view'] },
	{ id: 'close-up', label: 'Close-up', tags: ['close-up', 'portrait'] },
	{ id: 'upper-body', label: 'Upper body', tags: ['upper body'] },
	{ id: 'cowboy-shot', label: 'Cowboy shot', tags: ['cowboy shot'] },
	{ id: 'full-body', label: 'Full body', tags: ['full body'] },
	{ id: 'dutch-angle', label: 'Dutch angle', tags: ['dutch angle'] },
	{ id: 'pov', label: 'POV', tags: ['pov'] },
];

/** Tags of the same kind a preset replaces: every preset's tags plus the common ones of that kind. */
export const EXPRESSION_TAGS: readonly string[] = uniqueTags([
	...EXPRESSION_PRESETS.flatMap((preset) => preset.tags),
	'smiling',
	'laughing',
	'grin',
	'happy',
	'serious',
	'tearing up',
	'nervous',
	'light smile',
	'parted lips',
	'teeth',
	':d',
	':o',
	'^_^',
	'>_<',
	'frustrated',
	'annoyed',
	'shy',
]);
export const VIEW_TAGS: readonly string[] = uniqueTags([
	...VIEW_PRESETS.flatMap((preset) => preset.tags),
	'straight-on',
	'wide shot',
	'very wide shot',
	'lower body',
	'feet out of frame',
	'head out of frame',
	'from side',
	'from above',
	'looking down',
	'looking up',
]);

function uniqueTags(tags: readonly string[]): string[] {
	return splitPromptTags(joinPromptTags(tags));
}

const SUBJECT_TAG = /^(\d\+?(girl|boy|other)s?|solo|multiple (girls|boys|others)|no humans)$/;

/** `prompt` with the tags of `group` taken out and `preset`'s tags put right after the leading subject tags (1girl,
 *  solo, ...): where tags weigh the most. Without a preset, only the group's tags are taken out. Tag identity is
 *  normalizeTagId (case, spaces and underscores insensitive). */
export function withPresetTags(prompt: string, preset: TagPreset | null, group: readonly string[]): string {
	const kept = editTags(splitPromptTags(prompt), { remove: [...group, ...(preset?.tags ?? [])] });
	if (!preset) {
		return joinPromptTags(kept);
	}
	let subjects = 0;
	while (subjects < kept.length && SUBJECT_TAG.test(normalizeTagId(kept[subjects]).replace(/_/g, ' '))) {
		subjects += 1;
	}
	return joinPromptTags([...kept.slice(0, subjects), ...preset.tags, ...kept.slice(subjects)]);
}

/** The preset of `presets` whose tags are all in the prompt (the last such one), else null. */
export function presetInPrompt(prompt: string, presets: readonly TagPreset[]): TagPreset | null {
	const ids = new Set(splitPromptTags(prompt).map(normalizeTagId));
	let found: TagPreset | null = null;
	for (const preset of presets) {
		if (preset.tags.every((tag) => ids.has(normalizeTagId(tag)))) {
			found = preset;
		}
	}
	return found;
}

// ---------------------------------------------------------------------------
// Outpaint geometry
// ---------------------------------------------------------------------------

export type ImageSize = { width: number; height: number };
export type Padding = { left: number; top: number; right: number; bottom: number };
export type OutpaintSide = keyof Padding;
export const OUTPAINT_SIDES: readonly OutpaintSide[] = ['left', 'top', 'right', 'bottom'];
export const NO_PADDING: Padding = { left: 0, top: 0, right: 0, bottom: 0 };

/** How far the canvas grows on each picked side: a share of the picture's width (left / right) or height. */
export const OUTPAINT_AMOUNTS: readonly { value: number; label: string }[] = [
	{ value: 0.125, label: 'Small' },
	{ value: 0.25, label: 'Medium' },
	{ value: 0.5, label: 'Large' },
];

export type AspectRatio = { id: string; label: string; width: number; height: number };
export const ASPECT_RATIOS: readonly AspectRatio[] = [
	{ id: '1:1', label: 'Square 1:1', width: 1, height: 1 },
	{ id: '4:3', label: 'Landscape 4:3', width: 4, height: 3 },
	{ id: '3:2', label: 'Landscape 3:2', width: 3, height: 2 },
	{ id: '16:9', label: 'Wide 16:9', width: 16, height: 9 },
	{ id: '3:4', label: 'Portrait 3:4', width: 3, height: 4 },
	{ id: '2:3', label: 'Portrait 2:3', width: 2, height: 3 },
	{ id: '9:16', label: 'Tall 9:16', width: 9, height: 16 },
];

export type OutpaintDraft = {
	/** Pick sides and an amount, or reach an aspect ratio (the picture centered). */
	mode: 'sides' | 'aspect';
	sides: Readonly<Record<OutpaintSide, boolean>>;
	amount: number;
	aspect: string;
	strength: number;
};

/** Multiples of 8 (the latent grid), at most EDIT_DEFAULTS.max_outpaint. */
function padPixels(value: number): number {
	return Math.min(EDIT_DEFAULTS.max_outpaint, Math.max(0, Math.round(value / 8) * 8));
}

/** The padding an outpaint draft asks for on a picture of `size`. */
export function outpaintPadding(size: ImageSize, draft: Pick<OutpaintDraft, 'mode' | 'sides' | 'amount' | 'aspect'>): Padding {
	if (draft.mode === 'sides') {
		const horizontal = padPixels(size.width * draft.amount);
		const vertical = padPixels(size.height * draft.amount);
		return {
			left: draft.sides.left ? horizontal : 0,
			right: draft.sides.right ? horizontal : 0,
			top: draft.sides.top ? vertical : 0,
			bottom: draft.sides.bottom ? vertical : 0,
		};
	}
	const ratio = ASPECT_RATIOS.find((item) => item.id === draft.aspect) ?? ASPECT_RATIOS[0];
	const target = ratio.width / ratio.height;
	const current = size.width / size.height;
	if (Math.abs(target - current) < 0.01) {
		return NO_PADDING;
	}
	if (target > current) {
		const total = padPixels(size.height * target - size.width);
		const left = padPixels(total / 2);
		return { left, right: padPixels(total - left), top: 0, bottom: 0 };
	}
	const total = padPixels(size.width / target - size.height);
	const top = padPixels(total / 2);
	return { left: 0, right: 0, top, bottom: padPixels(total - top) };
}

export function paddedSize(size: ImageSize, padding: Padding): ImageSize {
	return { width: size.width + padding.left + padding.right, height: size.height + padding.top + padding.bottom };
}

export function isPadded(padding: Padding): boolean {
	return OUTPAINT_SIDES.some((side) => padding[side] > 0);
}

// ---------------------------------------------------------------------------
// Drafts: the settings of each tool
// ---------------------------------------------------------------------------

export type IdentityDraft = { identity: boolean; identityStrength: number };

export type EditDrafts = {
	outpaint: OutpaintDraft;
	inpaint: { strength: number; feather: number; focusRegion: boolean };
	expression: IdentityDraft & { preset: string | null; strength: number; feather: number };
	pose: IdentityDraft & { controlScale: number; strength: number };
	angle: IdentityDraft & { preset: string | null; strength: number };
	variation: { strength: number };
	upscale: { scale: number; strength: number };
};

const DEFAULT_IDENTITY: IdentityDraft = { identity: true, identityStrength: EDIT_DEFAULTS.identity_strength };

export const DEFAULT_EDIT_DRAFTS: EditDrafts = {
	outpaint: {
		mode: 'sides',
		sides: { left: true, top: false, right: true, bottom: false },
		amount: OUTPAINT_AMOUNTS[1].value,
		aspect: '1:1',
		strength: EDIT_DEFAULTS.outpaint_strength,
	},
	inpaint: { strength: EDIT_DEFAULTS.inpaint_strength, feather: EDIT_DEFAULTS.mask_feather, focusRegion: EDIT_DEFAULTS.inpaint_focus_region },
	expression: { ...DEFAULT_IDENTITY, preset: null, strength: EDIT_DEFAULTS.expression_strength, feather: EDIT_DEFAULTS.mask_feather },
	pose: { ...DEFAULT_IDENTITY, controlScale: EDIT_DEFAULTS.pose_control_scale, strength: EDIT_DEFAULTS.pose_strength },
	angle: { ...DEFAULT_IDENTITY, preset: null, strength: EDIT_DEFAULTS.angle_strength },
	variation: { strength: EDIT_DEFAULTS.variation_strength },
	upscale: { scale: EDIT_DEFAULTS.upscale_scale, strength: EDIT_DEFAULTS.upscale_strength },
};

/** Seeds: the source's (the same composition, the default) or a new random one (the default of Variation). */
export type SeedChoice = 'source' | 'random';
export function defaultSeedChoice(operation: EditOperation): SeedChoice {
	return operation === 'variation' ? 'random' : 'source';
}

// ---------------------------------------------------------------------------
// Parameters and requests
// ---------------------------------------------------------------------------

/** The canvas inputs of an edit (in source picture pixels). */
export type EditCanvasInputs = {
	size: ImageSize;
	strokes: readonly MaskStrokeInput[];
	figures: readonly PoseFigure[] | null;
	face: FaceRegion | null;
};

/** Why the edit cannot run yet (what to do first), or null when it can. */
export function editBlocker(operation: EditOperation, drafts: EditDrafts, inputs: EditCanvasInputs): string | null {
	switch (operation) {
		case 'outpaint':
			return isPadded(outpaintPadding(inputs.size, drafts.outpaint))
				? null
				: drafts.outpaint.mode === 'sides'
					? 'Pick at least one side to extend.'
					: 'The picture already has this aspect ratio.';
		case 'inpaint':
			return inputs.strokes.some((stroke) => !stroke.erase) ? null : 'Paint the area to repaint.';
		case 'expression':
			return inputs.face || inputs.strokes.some((stroke) => !stroke.erase) ? null : 'Find the face, or paint it.';
		case 'pose':
			return inputs.figures && inputs.figures.length > 0 ? null : 'Detect the pose, or add a figure.';
		default:
			return null;
	}
}

/** The parameters of an edit (EditRequest.params) from the tool's draft and the canvas inputs. Call it when
 *  editBlocker answers null. */
export function editParams(operation: EditOperation, drafts: EditDrafts, inputs: EditCanvasInputs): EditParams {
	switch (operation) {
		case 'outpaint': {
			const padding = outpaintPadding(inputs.size, drafts.outpaint);
			return { operation, ...padding, strength: drafts.outpaint.strength, feather: EDIT_DEFAULTS.mask_feather };
		}
		case 'inpaint': {
			const { strength, feather, focusRegion } = drafts.inpaint;
			return { operation, strokes: [...inputs.strokes], strength, feather, focus_region: focusRegion };
		}
		case 'expression': {
			const draft = drafts.expression;
			return {
				operation,
				expression: draft.preset ?? '',
				face: inputs.face,
				strokes: [...inputs.strokes],
				strength: draft.strength,
				feather: draft.feather,
				identity: draft.identity,
				identity_strength: draft.identityStrength,
			};
		}
		case 'pose': {
			const draft = drafts.pose;
			return {
				operation,
				figures: (inputs.figures ?? []).map((figure) => ({ keypoints: figure.keypoints.map((point) => (point ? [point[0], point[1]] : null)) })),
				control_scale: draft.controlScale,
				strength: draft.strength,
				identity: draft.identity,
				identity_strength: draft.identityStrength,
			};
		}
		case 'angle': {
			const draft = drafts.angle;
			return { operation, view: draft.preset ?? '', strength: draft.strength, identity: draft.identity, identity_strength: draft.identityStrength };
		}
		case 'variation':
			return { operation, strength: drafts.variation.strength };
		case 'upscale':
			return { operation, scale: drafts.upscale.scale, strength: drafts.upscale.strength };
	}
}

/** The prompt an edit of `record` starts from: an edit's own request prompt, else the prompt the output was requested
 *  with (its selections; inline LoRA tags kept), else the prompt it recorded. */
export function editPromptOf(record: OutputRecord): string {
	if (record.edit?.prompt) {
		return record.edit.prompt;
	}
	return promptOfSelections(record.selections) || record.prompt;
}

/** The model and LoRAs (with their weights) an edit of `record` runs with: the output's model when the library still
 *  has it (else the selected model, `modelFallback`), its LoRAs found in the library; the ids of those that are not. */
export function editInputsOf(
	record: OutputRecord,
	library: Pick<LibraryData, 'models' | 'loras'>,
	selectedModel: ModelSpec | null,
): { model: ModelSpec | null; modelFallback: boolean; loras: GenerationLoRA[]; missingLoraIds: string[] } {
	const own = library.models.find((model) => model.id === record.model_id) ?? null;
	const resolution = resolveLoraSelection(library, record.active_loras, [], [], []);
	return {
		model: own ?? selectedModel,
		modelFallback: own === null && selectedModel !== null,
		loras: resolution.activeLoras,
		missingLoraIds: resolution.missingIds,
	};
}

export type EditRequestInputs = {
	sourceId: string;
	params: EditParams;
	model: ModelSpec;
	loras: readonly GenerationLoRA[];
	prompt: string;
	negativePrompt: string;
	steps: number;
	guidanceScale: number;
	seed: number | null;
};

export function buildEditRequest(inputs: EditRequestInputs): EditRequest {
	return {
		source_output_id: inputs.sourceId,
		params: inputs.params,
		model: inputs.model,
		loras: [...inputs.loras],
		prompt: inputs.prompt,
		negative_prompt: inputs.negativePrompt,
		steps: inputs.steps,
		guidance_scale: inputs.guidanceScale,
		seed: inputs.seed,
	};
}
