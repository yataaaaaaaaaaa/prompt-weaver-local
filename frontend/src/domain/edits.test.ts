import { describe, expect, it } from 'vitest';
import { EDIT_DEFAULTS } from '../api/defaults.gen';
import type { MaskStrokeInput, OutputRecord, PoseFigure } from '../api/types';
import {
	ASPECT_RATIOS,
	buildEditRequest,
	DEFAULT_EDIT_DRAFTS,
	defaultSeedChoice,
	editBlocker,
	editInputsOf,
	editParams,
	editPromptOf,
	EDIT_OPERATION_LABELS,
	EDIT_OPERATIONS,
	EXPRESSION_PRESETS,
	EXPRESSION_TAGS,
	isPadded,
	outpaintPadding,
	outputEditText,
	paddedSize,
	presetInPrompt,
	VIEW_PRESETS,
	VIEW_TAGS,
	withPresetTags,
	type EditCanvasInputs,
	type EditDrafts,
} from './edits';

const SIZE = { width: 768, height: 1344 };
const STROKE: MaskStrokeInput = { points: [[10, 10], [40, 10]], radius: 12, erase: false };
const FIGURE: PoseFigure = { keypoints: Array.from({ length: 18 }, (_unused, index) => (index === 17 ? null : [index * 10, index * 20])) };
const NO_INPUTS: EditCanvasInputs = { size: SIZE, strokes: [], figures: null, face: null };

function record(overrides: Partial<OutputRecord> = {}): OutputRecord {
	return {
		output_id: '0000000042',
		image_path: 'D:/data/output/0000000042.png',
		metadata_path: 'D:/data/output/0000000042.json',
		generated_at: '2026-11-30T10:00:00Z',
		prompt: '1girl, smile, park',
		negative_prompt: 'lowres',
		seed: 777,
		prompt_seed: 3,
		image_seed: 777,
		width: 768,
		height: 1344,
		steps: 30,
		guidance_scale: 3,
		model_id: 'model-a',
		active_loras: [
			{ id: 'lora-a', weight: 0.7 },
			{ id: 'lora-gone', weight: 1 },
		],
		selections: [
			{ category_name: 'Subject', prompt_text: '1girl, <lora:style:0.5>', locked: false, induced_lora_ids: [] },
			{ category_name: 'Mood', prompt_text: 'smile', locked: false, induced_lora_ids: [] },
		],
		character: null,
		story: null,
		edit: null,
		...overrides,
	};
}

describe('operations', () => {
	it('names every operation, in palette order', () => {
		expect(EDIT_OPERATIONS).toEqual(['outpaint', 'inpaint', 'expression', 'pose', 'angle', 'variation', 'upscale']);
		expect(EDIT_OPERATIONS.map((operation) => EDIT_OPERATION_LABELS[operation])).toEqual([
			'Outpaint',
			'Inpaint',
			'Expression',
			'Pose',
			'Angle',
			'Variation',
			'Upscale',
		]);
		expect(outputEditText({ operation: 'outpaint', source_output_id: '0000000004' })).toBe('Outpaint of #0000000004');
	});

	it('uses the source seed except for variations', () => {
		expect(EDIT_OPERATIONS.filter((operation) => defaultSeedChoice(operation) === 'random')).toEqual(['variation']);
	});

	it('takes its defaults from the backend definition', () => {
		expect(DEFAULT_EDIT_DRAFTS.inpaint.strength).toBe(EDIT_DEFAULTS.inpaint_strength);
		expect(DEFAULT_EDIT_DRAFTS.expression.identityStrength).toBe(EDIT_DEFAULTS.identity_strength);
		expect(DEFAULT_EDIT_DRAFTS.pose.controlScale).toBe(EDIT_DEFAULTS.pose_control_scale);
		expect(DEFAULT_EDIT_DRAFTS.upscale.scale).toBe(EDIT_DEFAULTS.upscale_scale);
		expect(DEFAULT_EDIT_DRAFTS.inpaint.focusRegion).toBe(false);
	});
});

describe('tag presets', () => {
	it('replaces the expression tags of the prompt, after the subject tags', () => {
		const laughing = EXPRESSION_PRESETS.find((preset) => preset.id === 'laughing')!;
		expect(withPresetTags('1girl, solo, smile, long hair, park', laughing, EXPRESSION_TAGS)).toBe('1girl, solo, laughing, open mouth, long hair, park');
		// Underscores, case and spacing do not matter; a tag of the preset already there is moved, not doubled.
		expect(withPresetTags('2girls, Open_Mouth, Smiling, crying', laughing, EXPRESSION_TAGS)).toBe('2girls, laughing, open mouth');
		// No preset: only the group's tags go.
		expect(withPresetTags('1girl, smile, angry, park', null, EXPRESSION_TAGS)).toBe('1girl, park');
		// No subject tag: at the start.
		expect(withPresetTags('park, rain', laughing, EXPRESSION_TAGS)).toBe('laughing, open mouth, park, rain');
	});

	it('replaces the view tags', () => {
		const above = VIEW_PRESETS.find((preset) => preset.id === 'from-above')!;
		expect(withPresetTags('1girl, full body, from below, park', above, VIEW_TAGS)).toBe('1girl, from above, park');
		expect(VIEW_PRESETS.map((preset) => preset.id)).toEqual(
			expect.arrayContaining(['from-above', 'from-below', 'from-side', 'from-behind', 'close-up', 'cowboy-shot', 'full-body', 'dutch-angle']),
		);
		expect(EXPRESSION_PRESETS.map((preset) => preset.id)).toEqual(
			expect.arrayContaining(['smile', 'laughing', 'angry', 'sad', 'surprised', 'blush', 'crying', 'closed-eyes']),
		);
	});

	it('finds the preset a prompt holds', () => {
		expect(presetInPrompt('1girl, laughing, open mouth', EXPRESSION_PRESETS)?.id).toBe('laughing');
		expect(presetInPrompt('1girl, park', EXPRESSION_PRESETS)).toBeNull();
	});
});

describe('outpaint geometry', () => {
	const sides = (left: boolean, top: boolean, right: boolean, bottom: boolean) => ({ left, top, right, bottom });

	it('extends the picked sides by a share of the picture, in multiples of 8', () => {
		const padding = outpaintPadding(SIZE, { mode: 'sides', sides: sides(true, false, true, false), amount: 0.25, aspect: '1:1' });
		expect(padding).toEqual({ left: 192, top: 0, right: 192, bottom: 0 });
		expect(paddedSize(SIZE, padding)).toEqual({ width: 1152, height: 1344 });
		expect(outpaintPadding({ width: 350, height: 512 }, { mode: 'sides', sides: sides(false, true, false, true), amount: 0.125, aspect: '1:1' })).toEqual({
			left: 0,
			top: 64,
			right: 0,
			bottom: 64,
		});
		expect(isPadded(outpaintPadding(SIZE, { mode: 'sides', sides: sides(false, false, false, false), amount: 0.5, aspect: '1:1' }))).toBe(false);
	});

	it('reaches an aspect ratio with the picture centered', () => {
		const square = outpaintPadding(SIZE, { mode: 'aspect', sides: sides(false, false, false, false), amount: 0.25, aspect: '1:1' });
		expect(square).toEqual({ left: 288, top: 0, right: 288, bottom: 0 });
		const wide = paddedSize(SIZE, outpaintPadding(SIZE, { mode: 'aspect', sides: sides(false, false, false, false), amount: 0.25, aspect: '16:9' }));
		expect(Math.abs(wide.width / wide.height - 16 / 9)).toBeLessThan(0.02);
		const tall = outpaintPadding({ width: 1024, height: 1024 }, { mode: 'aspect', sides: sides(false, false, false, false), amount: 0.25, aspect: '9:16' });
		expect(tall.left + tall.right).toBe(0);
		expect(tall.top + tall.bottom).toBeGreaterThan(0);
		expect(outpaintPadding({ width: 1024, height: 1024 }, { mode: 'aspect', sides: sides(false, false, false, false), amount: 0.25, aspect: '1:1' })).toEqual({
			left: 0,
			top: 0,
			right: 0,
			bottom: 0,
		});
		expect(ASPECT_RATIOS.every((ratio) => ratio.width > 0 && ratio.height > 0)).toBe(true);
	});

	it('never pads more than the backend accepts', () => {
		const huge = outpaintPadding({ width: 8000, height: 100 }, { mode: 'sides', sides: sides(true, false, false, false), amount: 0.5, aspect: '1:1' });
		expect(huge.left).toBe(EDIT_DEFAULTS.max_outpaint);
	});
});

describe('what blocks an edit', () => {
	it('says what to do first', () => {
		const drafts: EditDrafts = DEFAULT_EDIT_DRAFTS;
		expect(editBlocker('outpaint', drafts, NO_INPUTS)).toBeNull();
		expect(editBlocker('outpaint', { ...drafts, outpaint: { ...drafts.outpaint, sides: { left: false, top: false, right: false, bottom: false } } }, NO_INPUTS)).toBe(
			'Pick at least one side to extend.',
		);
		expect(editBlocker('inpaint', drafts, NO_INPUTS)).toBe('Paint the area to repaint.');
		expect(editBlocker('inpaint', drafts, { ...NO_INPUTS, strokes: [{ ...STROKE, erase: true }] })).toBe('Paint the area to repaint.');
		expect(editBlocker('inpaint', drafts, { ...NO_INPUTS, strokes: [STROKE] })).toBeNull();
		expect(editBlocker('expression', drafts, NO_INPUTS)).toBe('Find the face, or paint it.');
		expect(editBlocker('expression', drafts, { ...NO_INPUTS, face: { x0: 1, y0: 1, x1: 9, y1: 9, score: 0.9 } })).toBeNull();
		expect(editBlocker('pose', drafts, NO_INPUTS)).toBe('Detect the pose, or add a figure.');
		expect(editBlocker('pose', drafts, { ...NO_INPUTS, figures: [FIGURE] })).toBeNull();
		for (const operation of ['angle', 'variation', 'upscale'] as const) {
			expect(editBlocker(operation, drafts, NO_INPUTS)).toBeNull();
		}
	});
});

describe('edit parameters and requests', () => {
	it('builds the parameters of every operation from its draft and the canvas', () => {
		const drafts = DEFAULT_EDIT_DRAFTS;
		const inputs: EditCanvasInputs = { size: SIZE, strokes: [STROKE], figures: [FIGURE], face: { x0: 1, y0: 2, x1: 30, y1: 40, score: 0.9 } };
		expect(editParams('outpaint', drafts, inputs)).toEqual({
			operation: 'outpaint',
			left: 192,
			top: 0,
			right: 192,
			bottom: 0,
			strength: EDIT_DEFAULTS.outpaint_strength,
			feather: EDIT_DEFAULTS.mask_feather,
		});
		expect(editParams('inpaint', drafts, inputs)).toEqual({
			operation: 'inpaint',
			strokes: [STROKE],
			strength: EDIT_DEFAULTS.inpaint_strength,
			feather: EDIT_DEFAULTS.mask_feather,
			focus_region: false,
		});
		expect(editParams('expression', { ...drafts, expression: { ...drafts.expression, preset: 'angry' } }, inputs)).toMatchObject({
			operation: 'expression',
			expression: 'angry',
			face: inputs.face,
			strokes: [STROKE],
			identity: true,
		});
		const pose = editParams('pose', drafts, inputs);
		expect(pose).toMatchObject({ operation: 'pose', control_scale: EDIT_DEFAULTS.pose_control_scale, strength: 1 });
		expect(pose.operation === 'pose' && pose.figures[0].keypoints[17]).toBeNull();
		expect(editParams('angle', { ...drafts, angle: { ...drafts.angle, preset: 'from-above' } }, inputs)).toMatchObject({ operation: 'angle', view: 'from-above' });
		expect(editParams('variation', drafts, inputs)).toEqual({ operation: 'variation', strength: EDIT_DEFAULTS.variation_strength });
		expect(editParams('upscale', drafts, inputs)).toEqual({ operation: 'upscale', scale: EDIT_DEFAULTS.upscale_scale, strength: EDIT_DEFAULTS.upscale_strength });
	});

	it('starts from the prompt the output was requested with', () => {
		expect(editPromptOf(record())).toBe('1girl, <lora:style:0.5>, smile');
		expect(editPromptOf(record({ selections: [] }))).toBe('1girl, smile, park');
		const edited = record({
			edit: {
				source_output_id: '0000000041',
				root_output_id: '0000000041',
				operation: 'expression',
				params: { operation: 'variation', strength: 0.5 },
				prompt: '1girl, laughing',
				identity: null,
				control_model: null,
			},
		});
		expect(editPromptOf(edited)).toBe('1girl, laughing');
	});

	it("finds the output's model and LoRAs in the library", () => {
		const library = {
			models: [{ id: 'model-a', name: 'A', path: 'D:/a.safetensors', default_width: 1024, default_height: 1024, torch_dtype: 'float16' as const, source: null }],
			loras: [{ id: 'lora-a', name: 'Style', path: 'D:/style.safetensors', source: null }],
		};
		const fallback = { ...library.models[0], id: 'model-b', path: 'D:/b.safetensors' };
		const own = editInputsOf(record(), library, fallback);
		expect(own.model?.id).toBe('model-a');
		expect(own.modelFallback).toBe(false);
		expect(own.loras).toEqual([{ ...library.loras[0], weight: 0.7 }]);
		expect(own.missingLoraIds).toEqual(['lora-gone']);
		const other = editInputsOf(record({ model_id: 'gone' }), library, fallback);
		expect([other.model?.id, other.modelFallback]).toEqual(['model-b', true]);
		expect(editInputsOf(record({ model_id: 'gone' }), library, null).model).toBeNull();
	});

	it('builds the request', () => {
		const params = editParams('variation', DEFAULT_EDIT_DRAFTS, NO_INPUTS);
		const model = { id: 'm', name: 'M', path: 'D:/m.safetensors', default_width: 1024, default_height: 1024, torch_dtype: 'float16' as const, source: null };
		expect(
			buildEditRequest({ sourceId: '0000000042', params, model, loras: [], prompt: 'p', negativePrompt: 'n', steps: 20, guidanceScale: 3, seed: null }),
		).toEqual({ source_output_id: '0000000042', params, model, loras: [], prompt: 'p', negative_prompt: 'n', steps: 20, guidance_scale: 3, seed: null });
	});
});
