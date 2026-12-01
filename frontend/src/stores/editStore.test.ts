import { describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import type { EditRequest, LoRASpec, OutputRecord } from '../api/types';
import { auxFile, auxModel, auxStatus, EDIT_MODEL, editedOutput, editNeed, editRequirements, editSource, faceDetection, poseDetection, STANDING_FIGURE } from '../test/editData';
import { downloadEvent } from '../test/modelLibraryData';
import { useAuxModelsStore } from './auxModelsStore';
import { selectCanRedo, selectCanUndo, selectEditBlocker, selectFace, useEditStore } from './editStore';
import { useGenerationStore } from './generationStore';
import { useLibraryStore } from './libraryStore';
import { useNavigationStore } from './navigationStore';
import { useNotificationsStore } from './notificationsStore';
import { useOutputsStore } from './outputsStore';
import { useStoryStore } from './storyStore';
import { useTasksStore } from './tasksStore';

const STYLE: LoRASpec = { id: 'style', name: 'Style', path: 'D:/models/loras/style.safetensors', source: null };
const store = () => useEditStore.getState();
const notifications = () => useNotificationsStore.getState().notifications.map(({ intent, title, message }) => ({ intent, title, message }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The library holds the source's model and LoRA; the outputs store reads `records`. */
function setup(records: OutputRecord[] = [editSource()], requirements = editRequirements()) {
	useLibraryStore.setState({ models: [EDIT_MODEL], loras: [STYLE], selectedModelId: EDIT_MODEL.id, selectedLoras: [] });
	const byId = new Map(records.map((record) => [record.output_id, record]));
	useOutputsStore.setState({ readRecord: vi.fn(async (id: string) => byId.get(id) ?? null) });
	const history = vi.spyOn(api, 'editHistory').mockImplementation(async (id) => ({
		root_output_id: '0000000004',
		versions: records.map((record) => ({ output_id: record.output_id, source_output_id: record.edit?.source_output_id ?? null, operation: record.edit?.operation ?? null })),
	}));
	const editRequirementsCall = vi.spyOn(api, 'editRequirements').mockResolvedValue(requirements);
	return { history, editRequirementsCall };
}

async function openSource(records?: OutputRecord[], requirements?: ReturnType<typeof editRequirements>) {
	const spies = setup(records, requirements);
	expect(await store().open('0000000004', { kind: 'create' })).toBe(true);
	await settle();
	return spies;
}

describe('open', () => {
	it('opens an output: prefilled from it, its chain, what its model needs, and the Edit section shown', async () => {
		const { history, editRequirementsCall } = await openSource();

		expect(store().session).toMatchObject({ sourceId: '0000000004', origin: { kind: 'create' }, beforeId: null, size: { width: 512, height: 768 } });
		expect(store()).toMatchObject({ prompt: '1girl, smile, full body, park', negativePrompt: 'lowres', steps: 30, guidanceScale: 3, compare: false });
		expect(history).toHaveBeenCalledWith('0000000004');
		expect(store().versions.map((version) => version.output_id)).toEqual(['0000000004']);
		expect(editRequirementsCall).toHaveBeenCalledWith(EDIT_MODEL.path);
		expect(store().requirements?.architecture).toBe('sdxl');
		expect(useNavigationStore.getState().section).toBe('edit');
	});

	it('says so when the output cannot be read, and keeps the session', async () => {
		await openSource();
		expect(await store().open('0000000099')).toBe(false);
		expect(store().session?.sourceId).toBe('0000000004');
		expect(notifications()).toEqual([{ intent: 'error', title: 'Cannot edit', message: 'Output #0000000099 cannot be read: it may have been deleted.' }]);
	});

	it("an edited version compares with its source, and keeps the chain's origin", async () => {
		const records = [editSource(), editedOutput('0000000005', '0000000004')];
		setup(records);
		await store().open('0000000004', { kind: 'scene', storyId: 'sty-000000000001', sceneId: 'scn-000000000001', sceneTitle: 'The storm' });
		await store().selectVersion('0000000005');
		expect(store().session).toMatchObject({ sourceId: '0000000005', beforeId: '0000000004', origin: { kind: 'scene', sceneTitle: 'The storm' } });
	});

	it('takes the size of the loaded picture', async () => {
		await openSource();
		store().setPictureSize('0000000004', { width: 350, height: 512 });
		expect(store().session?.size).toEqual({ width: 350, height: 512 });
		store().setPictureSize('0000000099', { width: 1, height: 1 });
		expect(store().session?.size).toEqual({ width: 350, height: 512 });
	});
});

describe('presets and the prompt', () => {
	it('puts an expression in the prompt and takes the framing tags out', async () => {
		await openSource();
		store().setExpressionPreset('laughing');
		expect(store().prompt).toBe('1girl, laughing, open mouth, park');
		expect(store().drafts.expression.preset).toBe('laughing');
		store().setExpressionPreset('angry');
		expect(store().prompt).toBe('1girl, angry, frown, v-shaped eyebrows, park');
		store().setExpressionPreset(null);
		expect(store().prompt).toBe('1girl, park');
	});

	it('puts a camera view in the prompt', async () => {
		await openSource();
		store().setViewPreset('from-above');
		expect(store().prompt).toBe('1girl, from above, smile, park');
		store().resetPrompt();
		expect(store().prompt).toBe('1girl, smile, full body, park');
	});
});

describe('mask', () => {
	it('adds strokes with undo and redo, and clears them', async () => {
		await openSource();
		store().setTool('inpaint');
		const stroke = { points: [[1, 2]], radius: 10, erase: false };
		store().addStroke(stroke);
		store().addStroke({ ...stroke, erase: true });
		expect(selectCanUndo(store())).toBe(true);
		store().undo();
		expect(store().mask.done).toEqual([stroke]);
		expect(selectCanRedo(store())).toBe(true);
		store().redo();
		expect(store().mask.done).toHaveLength(2);
		store().clearMask();
		expect(store().mask.done).toEqual([]);
	});

	it('changes the brush', async () => {
		await openSource();
		store().setBrushRadius(1000);
		expect(store().brush.radius).toBe(256);
		store().stepBrush(-1);
		expect(store().brush.radius).toBe(248);
		store().setEraser(true);
		expect(store().brush.erase).toBe(true);
	});
});

describe('pose', () => {
	const poseNeeds = (ready: boolean) => ({
		pose: [
			editNeed({ aux_model_id: 'pose-estimator-dwpose', label: 'DWPose pose estimator', purpose: 'pose_estimator', ready, reason: ready ? null : 'x' }),
			editNeed({ aux_model_id: 'controlnet-openpose-sdxl', label: 'ControlNet OpenPose (SDXL)', purpose: 'pose_control', required: true, ready: true, reason: null }),
		],
	});

	it('detects the pose when the tool opens and its estimator is ready, then moves joints with undo', async () => {
		await openSource(undefined, editRequirements(poseNeeds(true)));
		const detect = vi.spyOn(api, 'detectPose').mockResolvedValue(poseDetection());
		store().setTool('pose');
		await settle();
		expect(detect).toHaveBeenCalledWith('0000000004');
		expect(store().figures).toEqual([STANDING_FIGURE]);

		store().beginJointMove();
		store().moveJoint({ figure: 0, keypoint: 4 }, { x: 600, y: -10 });
		expect(store().figures?.[0].keypoints[4]).toEqual([512, 0]); // kept inside the picture
		store().nudgeJoint({ figure: 0, keypoint: 4 }, -12, 5);
		expect(store().figures?.[0].keypoints[4]).toEqual([500, 5]);
		store().undo();
		expect(store().figures?.[0].keypoints[4]).toEqual([512, 0]);
		store().undo();
		expect(store().figures).toEqual([STANDING_FIGURE]);
		store().redo();
		expect(store().figures?.[0].keypoints[4]).toEqual([512, 0]);
		store().resetPose();
		expect(store().figures).toEqual([STANDING_FIGURE]);
	});

	it('does not detect without the estimator; a figure is added by hand', async () => {
		await openSource(undefined, editRequirements(poseNeeds(false)));
		const detect = vi.spyOn(api, 'detectPose');
		store().setTool('pose');
		await settle();
		expect(detect).not.toHaveBeenCalled();
		expect(selectEditBlocker(store())).toBe('Detect the pose, or add a figure.');
		store().addFigure();
		expect(store().figures).toHaveLength(1);
		expect(selectEditBlocker(store())).toBeNull();
	});

	it('reports a failed detection', async () => {
		await openSource(undefined, editRequirements(poseNeeds(true)));
		vi.spyOn(api, 'detectPose').mockRejectedValue(new Error('model broken'));
		store().setTool('pose');
		await settle();
		expect(store().poseDetection).toMatchObject({ status: 'failed', error: 'model broken' });
	});
});

describe('faces', () => {
	it('finds the faces when the Expression tool opens and picks the first', async () => {
		await openSource(undefined, editRequirements({ expression: [editNeed({ ready: true, reason: null })] }));
		vi.spyOn(api, 'detectFaces').mockResolvedValue(faceDetection(2));
		store().setTool('expression');
		await settle();
		expect(store().faces.items).toHaveLength(2);
		expect(selectFace(store())).toEqual(faceDetection(2).faces[0]);
		store().selectFace(1);
		expect(selectFace(store())?.x0).toBe(320);
		expect(selectEditBlocker(store())).toBeNull();
	});
});

describe('generate', () => {
	it('runs the edit on the generation path and makes the result the source, compared with it', async () => {
		const result = editedOutput('0000000005', '0000000004', { width: 768, height: 768 });
		await openSource([editSource(), result]);
		store().setTool('outpaint');
		const runEdit = vi.fn(async (_request: EditRequest) => result);
		useGenerationStore.setState({ runEdit });

		await store().generate();

		const request = runEdit.mock.calls[0][0];
		expect(request).toMatchObject({
			source_output_id: '0000000004',
			params: { operation: 'outpaint', left: 128, right: 128, top: 0, bottom: 0 },
			model: EDIT_MODEL,
			loras: [{ ...STYLE, weight: 0.7 }],
			prompt: '1girl, smile, full body, park',
			negative_prompt: 'lowres',
			steps: 30,
			guidance_scale: 3,
			seed: 777,
		});
		expect(store().session).toMatchObject({ sourceId: '0000000005', beforeId: '0000000004' });
		expect(store()).toMatchObject({ compare: true, running: false });
		expect(notifications()).toContainEqual(expect.objectContaining({ intent: 'success', message: 'Outpaint saved as #0000000005.' }));
	});

	it('draws a new seed for variations, and reports failures', async () => {
		await openSource();
		store().setTool('variation');
		const runEdit = vi.fn(async (_request: EditRequest): Promise<OutputRecord> => {
			throw new Error('CUDA out of memory');
		});
		useGenerationStore.setState({ runEdit });
		await store().generate();
		expect(runEdit.mock.calls[0][0]).toMatchObject({ seed: null, params: { operation: 'variation' } });
		expect(notifications()).toContainEqual({ intent: 'error', title: 'Edit failed', message: 'CUDA out of memory' });
		expect(store().running).toBe(false);
	});

	it('is blocked until the tool has what it needs (and says why)', async () => {
		await openSource(undefined, editRequirements({ pose: [editNeed({ purpose: 'pose_control', required: true, label: 'ControlNet OpenPose (SDXL)', reason: 'Install it.' })] }));
		const runEdit = vi.fn();
		useGenerationStore.setState({ runEdit });
		store().setTool('inpaint');
		expect(selectEditBlocker(store())).toBe('Paint the area to repaint.');
		await store().generate();
		expect(runEdit).not.toHaveBeenCalled();
		expect(notifications()).toEqual([{ intent: 'warning', title: 'Cannot edit yet', message: 'Paint the area to repaint.' }]);
		store().setTool('pose');
		expect(selectEditBlocker(store())).toBe('Install it.');
		useLibraryStore.setState({ models: [], selectedModelId: '' });
		expect(selectEditBlocker(store())).toBe('Pick a checkpoint: the model of this output is not in the library.');
	});
});

describe('hand-offs', () => {
	it('shows the version in Create', async () => {
		await openSource();
		const select = vi.fn(async () => undefined);
		useOutputsStore.setState({ select, refreshIds: vi.fn(async () => []) });
		await store().useAsCurrentOutput();
		expect(select).toHaveBeenCalledWith('0000000004');
		expect(notifications()).toContainEqual(expect.objectContaining({ intent: 'success', message: '#0000000004 is the current output in Create.' }));
	});

	it('makes the version the picture of the scene it came from', async () => {
		setup();
		await store().open('0000000004', { kind: 'scene', storyId: 'sty-000000000001', sceneId: 'scn-000000000001', sceneTitle: 'The storm' });
		const addVariant = vi.fn(async () => ({ id: 'sty-000000000001' }) as never);
		useStoryStore.setState({ addVariant });
		await store().useAsScenePicture();
		expect(addVariant).toHaveBeenCalledWith('sty-000000000001', 'scn-000000000001', '0000000004');
		expect(notifications()).toContainEqual(expect.objectContaining({ intent: 'success', message: '#0000000004 is the picture of The storm.' }));
	});

	it('installs what an operation needs, reads the requirements again, then says it is ready', async () => {
		const { editRequirementsCall } = await openSource();
		const install = vi.fn(async () => true);
		useAuxModelsStore.setState({ status: auxStatus(), install });
		// The "ready" notification comes after the requirements: the edit's controls never show it missing after it.
		const requirementsWhenNotified: number[] = [];
		const unsubscribe = useNotificationsStore.subscribe(() => requirementsWhenNotified.push(editRequirementsCall.mock.calls.length));
		await store().installNeed('face-detector-anime');
		unsubscribe();
		expect(install).toHaveBeenCalledWith('face-detector-anime', { announce: false });
		expect(editRequirementsCall).toHaveBeenCalledTimes(2);
		expect(notifications()).toEqual([{ intent: 'success', title: null, message: 'Anime face detector is ready.' }]);
		expect(requirementsWhenNotified).toEqual([2]);
	});

	it('follows a model found on disk while it is checked, then reads the requirements again', async () => {
		const auxModelStatusCall = vi
			.spyOn(api, 'auxModelStatus')
			.mockResolvedValue(auxStatus([auxModel({ files: [auxFile({ task_id: 'verify-1', verifying_path: 'D:/models/onnx/face.onnx' })] })]));
		const verifying = editNeed({ verifying: true, download_bytes: 0, reason: 'The Anime face detector found on disk is being checked.' });
		const { editRequirementsCall } = await openSource(undefined, editRequirements({ expression: [verifying] }));
		await vi.waitFor(() => expect(auxModelStatusCall).toHaveBeenCalled());
		expect(editRequirementsCall).toHaveBeenCalledTimes(1);
		useTasksStore.getState().applyEvent(downloadEvent('verify-1', { stage: 'complete', message: 'Found on disk' }));
		await vi.waitFor(() => expect(editRequirementsCall).toHaveBeenCalledTimes(2));
	});
});
