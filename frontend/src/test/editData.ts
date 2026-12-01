// Test data of the Edit section: an output to edit, the requirements of its model, the auxiliary model status, detections.
import type {
	AuxModel,
	AuxModelFile,
	AuxModelStatus,
	EditNeed,
	EditOperationSupport,
	EditRequirements,
	FaceDetection,
	ModelSpec,
	OutputRecord,
	PoseDetection,
	PoseFigure,
} from '../api/types';
import { EDIT_OPERATIONS } from '../domain/edits';

export const EDIT_MODEL: ModelSpec = {
	id: 'model-xl',
	name: 'Studio XL',
	path: 'D:/models/checkpoints/studio_xl.safetensors',
	default_width: 1024,
	default_height: 1024,
	torch_dtype: 'float16',
	source: null,
};

export function editSource(overrides: Partial<OutputRecord> = {}): OutputRecord {
	return {
		output_id: '0000000004',
		image_path: 'D:/data/output/0000000004.png',
		metadata_path: 'D:/data/output/0000000004.json',
		generated_at: '2026-11-30T10:00:00Z',
		prompt: '1girl, smile, full body, park',
		negative_prompt: 'lowres',
		seed: 777,
		prompt_seed: 12,
		image_seed: 777,
		width: 512,
		height: 768,
		steps: 30,
		guidance_scale: 3,
		model_id: EDIT_MODEL.id,
		active_loras: [{ id: 'style', weight: 0.7 }],
		selections: [{ category_name: 'Subject', prompt_text: '1girl, smile, full body, park', locked: false, induced_lora_ids: [] }],
		character: null,
		story: null,
		edit: null,
		...overrides,
	};
}

/** An output made by editing `source` with `operation`. */
export function editedOutput(outputId: string, source: string, overrides: Partial<OutputRecord> = {}): OutputRecord {
	return editSource({
		output_id: outputId,
		image_path: `D:/data/output/${outputId}.png`,
		metadata_path: `D:/data/output/${outputId}.json`,
		edit: {
			source_output_id: source,
			root_output_id: source,
			operation: 'variation',
			params: { operation: 'variation', strength: 0.55 },
			prompt: '1girl, smile, full body, park',
			identity: null,
			control_model: null,
		},
		...overrides,
	});
}

export function editNeed(overrides: Partial<EditNeed> = {}): EditNeed {
	return {
		aux_model_id: 'face-detector-anime',
		label: 'Anime face detector',
		purpose: 'face_detector',
		required: false,
		ready: false,
		downloading: false,
		verifying: false,
		download_bytes: 44583229,
		reason: 'Install the Anime face detector to use it.',
		...overrides,
	};
}

/** The requirements of EDIT_MODEL: every operation ready, `needs` per operation as given. */
export function editRequirements(needs: Partial<Record<EditOperationSupport['operation'], EditNeed[]>> = {}): EditRequirements {
	return {
		architecture: 'sdxl',
		operations: EDIT_OPERATIONS.map((operation) => {
			const items = needs[operation] ?? [];
			return { operation, needs: items, ready: items.every((need) => !need.required || need.ready) };
		}),
	};
}

export function auxFile(overrides: Partial<AuxModelFile> = {}): AuxModelFile {
	return {
		id: 'anime-face-detector-v1.4-s',
		role: 'annotator',
		name: 'anime_face_detect_v1.4_s.onnx',
		size_bytes: 44583229,
		local_path: null,
		task_id: null,
		verifying_path: null,
		...overrides,
	};
}

export function auxModel(overrides: Partial<AuxModel> = {}): AuxModel {
	return {
		id: 'face-detector-anime',
		label: 'Anime face detector',
		purpose: 'face_detector',
		architecture: null,
		focus: null,
		files: [auxFile()],
		ready: false,
		...overrides,
	};
}

export function auxStatus(models: AuxModel[] = [auxModel()]): AuxModelStatus {
	return {
		models,
		folders: { adapter: 'D:/models/ipadapter', image_encoder: 'D:/models/clip_vision', controlnet: 'D:/models/controlnet', annotator: 'D:/models/onnx' },
	};
}

export const STANDING_FIGURE: PoseFigure = {
	keypoints: Array.from({ length: 18 }, (_unused, index) => (index === 17 ? null : [200 + (index % 3) * 20, 100 + index * 30])),
};

export function poseDetection(figures: PoseFigure[] = [STANDING_FIGURE]): PoseDetection {
	return { width: 512, height: 768, figures };
}

export function faceDetection(count = 1): FaceDetection {
	return {
		width: 512,
		height: 768,
		faces: Array.from({ length: count }, (_unused, index) => ({ x0: 200 + index * 120, y0: 80, x1: 300 + index * 120, y1: 200, score: 0.9 - index * 0.1 })),
	};
}
