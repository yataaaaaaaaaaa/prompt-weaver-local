// This file is auto-generated from backend/openapi.json by `npm run gen:api` (scripts/apiTypes.mjs).
// Do not make direct changes to the file: the defaults are defined once, in backend/app/schemas.py.
import type { components } from './schema.gen';

/** Defaults of the backend schema EditDefaults. */
export const EDIT_DEFAULTS: Readonly<components['schemas']['EditDefaults']> = Object.freeze({
	"angle_strength": 1,
	"expression_strength": 0.6,
	"face_margin": 0.3,
	"identity_strength": 0.5,
	"inpaint_focus_region": false,
	"inpaint_strength": 0.8,
	"mask_feather": 12,
	"max_mask_feather": 96,
	"max_outpaint": 2048,
	"max_strokes": 400,
	"outpaint_strength": 1,
	"pose_control_scale": 0.9,
	"pose_strength": 1,
	"upscale_max_scale": 2,
	"upscale_min_scale": 1.25,
	"upscale_scale": 1.5,
	"upscale_strength": 0.3,
	"variation_strength": 0.55
});

/** Defaults of the backend schema GenerationDefaults. */
export const GENERATION_DEFAULTS: Readonly<components['schemas']['GenerationDefaults']> = Object.freeze({
	"guidance_scale": 7,
	"height": 1024,
	"image_seed_behavior": "fixed",
	"negative_prompt": "",
	"prompt_seed": null,
	"prompt_seed_behavior": "fixed",
	"seed": null,
	"steps": 30,
	"torch_dtype": "float16",
	"width": 1024
});

/** Defaults of the backend schema ImageSearchQuery. */
export const IMAGE_SEARCH_QUERY_DEFAULTS: Readonly<components['schemas']['ImageSearchQuery']> = Object.freeze({
	"cursor": null,
	"limit": 20,
	"nsfw": false,
	"period": "week",
	"provider": "civitai",
	"query": "",
	"sort": "most_reactions",
	"usable_only": true
});

/** Defaults of the backend schema LoraWeightDefaults. */
export const LORA_WEIGHT_DEFAULTS: Readonly<components['schemas']['LoraWeightDefaults']> = Object.freeze({
	"max": 10,
	"min": -10,
	"step": 0.05,
	"weight": 1
});

/** Defaults of the backend schema ModelSearchQuery. */
export const MODEL_SEARCH_QUERY_DEFAULTS: Readonly<components['schemas']['ModelSearchQuery']> = Object.freeze({
	"base_models": [],
	"cursor": null,
	"kinds": [],
	"limit": 20,
	"nsfw": false,
	"provider": "civitai",
	"query": "",
	"sort": "most_downloaded"
});

/** Defaults of the backend schema PoseSkeletonDefaults. */
export const POSE_SKELETON_DEFAULTS: Readonly<components['schemas']['PoseSkeletonDefaults']> = Object.freeze({
	"colors": [
		[
			255,
			0,
			0
		],
		[
			255,
			85,
			0
		],
		[
			255,
			170,
			0
		],
		[
			255,
			255,
			0
		],
		[
			170,
			255,
			0
		],
		[
			85,
			255,
			0
		],
		[
			0,
			255,
			0
		],
		[
			0,
			255,
			85
		],
		[
			0,
			255,
			170
		],
		[
			0,
			255,
			255
		],
		[
			0,
			170,
			255
		],
		[
			0,
			85,
			255
		],
		[
			0,
			0,
			255
		],
		[
			85,
			0,
			255
		],
		[
			170,
			0,
			255
		],
		[
			255,
			0,
			255
		],
		[
			255,
			0,
			170
		],
		[
			255,
			0,
			85
		]
	],
	"keypoints": [
		"nose",
		"neck",
		"right_shoulder",
		"right_elbow",
		"right_wrist",
		"left_shoulder",
		"left_elbow",
		"left_wrist",
		"right_hip",
		"right_knee",
		"right_ankle",
		"left_hip",
		"left_knee",
		"left_ankle",
		"right_eye",
		"left_eye",
		"right_ear",
		"left_ear"
	],
	"limbs": [
		[
			1,
			2
		],
		[
			1,
			5
		],
		[
			2,
			3
		],
		[
			3,
			4
		],
		[
			5,
			6
		],
		[
			6,
			7
		],
		[
			1,
			8
		],
		[
			8,
			9
		],
		[
			9,
			10
		],
		[
			1,
			11
		],
		[
			11,
			12
		],
		[
			12,
			13
		],
		[
			1,
			0
		],
		[
			0,
			14
		],
		[
			14,
			16
		],
		[
			0,
			15
		],
		[
			15,
			17
		]
	]
});

/** Defaults of the backend schema ReferenceDefaults. */
export const REFERENCE_DEFAULTS: Readonly<components['schemas']['ReferenceDefaults']> = Object.freeze({
	"focus": "face",
	"max": 1,
	"max_images": 4,
	"min": 0,
	"step": 0.05,
	"strength": 0.6
});
