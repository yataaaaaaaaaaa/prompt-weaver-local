// Edit store: single truth holder of the Edit section's session (not persisted): the output being edited (the source:
// a version of an edit chain) and where it was opened from (Create, a story scene), the chain's versions (GET
// /api/edits/history), the tool, the settings of each tool (EditDrafts), the prompt / negative prompt / steps / CFG /
// seed of the next edit (prefilled from the source), the canvas inputs (the mask strokes with their undo history and the
// brush, the skeleton figures with theirs, the faces found), the before / after comparison, and what the operations need
// with the source's model (EditRequirements, the backend's rule). Every rule lives elsewhere: the domain
// (src/domain/edits.ts, editCanvas.ts) builds the parameters and the request, the backend runs the edit; this store calls
// them. Cross-store coordination in the actions:
// - the edit runs on the one generate path (useGenerationStore.runEdit: busy flag, Cancel, progress); the output is
//   listed in Create's filmstrip there;
// - the source's model and LoRAs come from the library store (editInputsOf), the record from the outputs store;
// - auxiliary models install through the aux models store (the download manager), after the user asked for it;
// - "Use as current output" shows the version in Create (outputs store), "Use as scene picture" adds it to the scene
//   (story store); opening an output shows the Edit section (navigation store).
// Rule: never read another store at module top level or in the initial state.
import { create } from 'zustand';
import { ApiError, api } from '../api/client';
import type {
	EditNeed,
	EditOperation,
	EditOperationSupport,
	EditRequirements,
	EditVersion,
	FaceRegion,
	MaskStrokeInput,
	OutputRecord,
	PoseFigure,
} from '../api/types';
import { SECTION_LABELS } from '../app/sections';
import {
	EMPTY_HISTORY,
	BRUSH_RADIUS,
	clampBrushRadius,
	defaultFigure,
	moveKeypoint,
	pushHistory,
	redoHistory,
	replaceFigure,
	undoHistory,
	type History,
	type JointRef,
	type Point,
} from '../domain/editCanvas';
import {
	buildEditRequest,
	defaultSeedChoice,
	DEFAULT_EDIT_DRAFTS,
	editBlocker,
	editInputsOf,
	editParams,
	editPromptOf,
	EDIT_CANVAS_MODES,
	EDIT_OPERATION_LABELS,
	EXPRESSION_PRESETS,
	EXPRESSION_TAGS,
	VIEW_PRESETS,
	VIEW_TAGS,
	withPresetTags,
	type EditCanvasInputs,
	type EditDrafts,
	type ImageSize,
	type SeedChoice,
} from '../domain/edits';
import { followVerifications } from './auxInstalls';
import { selectAuxModel, useAuxModelsStore } from './auxModelsStore';
import { isAbortError, useGenerationStore } from './generationStore';
import { selectSelectedModel, useLibraryStore } from './libraryStore';
import { goToSectionAction, useNavigationStore, registerSectionLocation } from './navigationStore';
import { describeError, reportError, useNotificationsStore } from './notificationsStore';
import { useOutputsStore } from './outputsStore';
import type { LoadStatus } from './pagedSearch';
import { useStoryStore } from './storyStore';


/** How soon the requirements are read again when a check of a model found on disk ended before it could be followed. */
const VERIFIED_REREAD_MS = 300;
export type EditOrigin = { kind: 'create' } | { kind: 'scene'; storyId: string; sceneId: string; sceneTitle: string };

export type EditSession = {
	/** The output being edited: the base of the next edit. */
	sourceId: string;
	record: OutputRecord;
	origin: EditOrigin;
	/** The output this version was made from, compared with it (before / after); null for a chain's root. */
	beforeId: string | null;
	/** The picture's size in pixels (the record's, corrected by setPictureSize when the picture is loaded): the
	 *  coordinates of the mask, the skeleton, the face and the outpaint geometry. */
	size: ImageSize;
};

export type DetectionState<T> = { status: 'idle' | 'detecting' | 'ready' | 'failed'; items: T[]; error: string | null };

const IDLE_DETECTION: DetectionState<never> = { status: 'idle', items: [], error: null };

export type EditState = {
	session: EditSession | null;
	opening: boolean;
	tool: EditOperation;
	drafts: EditDrafts;
	prompt: string;
	negativePrompt: string;
	steps: number;
	guidanceScale: number;
	/** null: the tool's default (defaultSeedChoice). */
	seedChoice: SeedChoice | null;
	mask: History<MaskStrokeInput>;
	brush: { radius: number; erase: boolean };
	/** The figures being edited (null until detected or added) and their undo history (previous figure lists). */
	figures: PoseFigure[] | null;
	poseHistory: History<PoseFigure[] | null>;
	poseDetection: DetectionState<PoseFigure>;
	faces: DetectionState<FaceRegion>;
	/** The face used by an expression change (an index of faces.items), null: none. */
	faceIndex: number | null;
	/** The chain of the source (its root and every version), in creation order. */
	versions: EditVersion[];
	historyStatus: LoadStatus;
	/** Before / after comparison of the source with the version it was made from. */
	compare: boolean;
	/** An edit of this store runs (the generation store's flag says whether any generation runs). */
	running: boolean;
	requirements: EditRequirements | null;
	requirementsFor: string | null;
	requirementsStatus: LoadStatus;
};

export type EditActions = {
	/** Opens an output in the Edit section (shows it): reads its record, prefills the prompt, negative prompt, steps
	 *  and CFG from it, resets the canvas inputs, loads its chain and what the operations need with its model, and
	 *  detects what the tool needs. Failures are notified (the previous session stays). Resolves true when opened. */
	/** `show: false` opens it without showing the Edit section (the co-writer edits a scene's picture from Story). */
	open: (outputId: string, origin?: EditOrigin, options?: { show?: boolean }) => Promise<boolean>;
	/** Makes a version of the chain the source (same origin; the tool and its settings are kept). */
	selectVersion: (outputId: string) => Promise<void>;
	setTool: (tool: EditOperation) => void;
	setDraft: <K extends keyof EditDrafts>(tool: K, patch: Partial<EditDrafts[K]>) => void;
	/** Picks an expression preset (null: none): the prompt takes its tags in place of the other expression tags, and
	 *  loses its framing tags (the face is repainted as a close-up). */
	setExpressionPreset: (presetId: string | null) => void;
	/** Picks a camera view preset (null: none): the prompt takes its tags in place of the other view tags. */
	setViewPreset: (presetId: string | null) => void;
	setPrompt: (prompt: string) => void;
	setNegativePrompt: (prompt: string) => void;
	setSteps: (steps: number) => void;
	setGuidanceScale: (guidanceScale: number) => void;
	setSeedChoice: (choice: SeedChoice) => void;
	/** Puts the prompt, negative prompt, steps and CFG back to the source's. */
	resetPrompt: () => void;
	setBrushRadius: (radius: number) => void;
	/** `[` / `]`: the brush one step smaller / larger. */
	stepBrush: (direction: 1 | -1) => void;
	setEraser: (erase: boolean) => void;
	addStroke: (stroke: MaskStrokeInput) => void;
	clearMask: () => void;
	/** Undo / redo of the canvas: the mask strokes (mask tools) or the skeleton moves (Pose). */
	undo: () => void;
	redo: () => void;
	detectPose: () => Promise<void>;
	/** A standing figure to pose by hand (when no pose was found or the estimator is not installed). */
	addFigure: () => void;
	/** Starts a joint drag: the figures before it go to the undo history. */
	beginJointMove: () => void;
	/** Moves a joint (live while dragging: no history entry). */
	moveJoint: (joint: JointRef, point: Point) => void;
	/** Moves a joint by keyboard (one history entry per press). */
	nudgeJoint: (joint: JointRef, dx: number, dy: number) => void;
	/** The figures back to what was detected (or none). */
	resetPose: () => void;
	detectFaces: () => Promise<void>;
	selectFace: (index: number | null) => void;
	setCompare: (compare: boolean) => void;
	/** The size of the source's picture as loaded (the record may say otherwise, e.g. a picture resized outside the
	 *  app): ignored for another output. */
	setPictureSize: (outputId: string, size: ImageSize) => void;
	/** Runs the edit (useGenerationStore.runEdit); its result becomes the source, compared with what it was made from.
	 *  Refused (notified) while blocked (selectEditBlocker). */
	/** Runs the edit; resolves the new output's id (null when it could not run, was cancelled or failed: notified).
	 *  `show: false` keeps the shown section (the result is opened for the next edit without showing Edit). */
	generate: (options?: { show?: boolean }) => Promise<string | null>;
	cancel: () => Promise<void>;
	/** Shows the source in Create's viewer, with "Go to Create". */
	useAsCurrentOutput: () => Promise<void>;
	/** Adds the source to the story scene it was opened from as a variant (and its picture), with "Go to Story". */
	useAsScenePicture: () => Promise<void>;
	refreshRequirements: () => Promise<void>;
	/** Installs an auxiliary model an operation needs (aux models store), then reads the requirements again and
	 *  detects what the tool needs. */
	installNeed: (auxModelId: string) => Promise<void>;
	cancelNeed: (auxModelId: string) => Promise<void>;
};

export type EditStore = EditState & EditActions;

export const EDIT_FAILED_TITLE = 'Edit failed';

/** The model path the source's edits run with (its own model, else the selected one), or null. */
function sourceModelPath(record: OutputRecord | null): string | null {
	if (!record) {
		return null;
	}
	const library = useLibraryStore.getState();
	return editInputsOf(record, library, selectSelectedModel(library)).model?.path ?? null;
}


/** Whether `need` of the operation is ready (null when the requirements do not list it). */
function needReady(state: EditState, operation: EditOperation, purpose: EditNeed['purpose']): boolean {
	return selectOperationSupport(operation)(state)?.needs.find((need) => need.purpose === purpose)?.ready ?? false;
}

const RESET_CANVAS = {
	mask: EMPTY_HISTORY,
	figures: null,
	poseHistory: EMPTY_HISTORY,
	poseDetection: IDLE_DETECTION,
	faces: IDLE_DETECTION,
	faceIndex: null,
} satisfies Partial<EditState>;

export const useEditStore = create<EditStore>()((set, get) => {
	let openToken = 0;
	let requirementsToken = 0;
	const verifications = new Set<string>();

	/** Detects what the tool needs on the source when its annotator is ready and nothing was detected yet. */
	const autoDetect = () => {
		const state = get();
		if (!state.session) {
			return;
		}
		if (state.tool === 'pose' && state.figures === null && state.poseDetection.status === 'idle' && needReady(state, 'pose', 'pose_estimator')) {
			void get().detectPose();
		}
		if (state.tool === 'expression' && state.faces.status === 'idle' && needReady(state, 'expression', 'face_detector')) {
			void get().detectFaces();
		}
	};

	const loadHistory = async (outputId: string) => {
		set({ historyStatus: 'loading' });
		try {
			const history = await api.editHistory(outputId);
			if (get().session?.sourceId === outputId || get().versions.some((version) => version.output_id === outputId)) {
				set({ versions: history.versions, historyStatus: 'ready' });
			}
		} catch {
			set({ historyStatus: 'failed' });
		}
	};

	const changeFigures = (figures: PoseFigure[] | null) =>
		set((state) => ({ poseHistory: pushHistory(state.poseHistory, state.figures), figures }));

	return {
		session: null,
		opening: false,
		tool: 'outpaint',
		drafts: DEFAULT_EDIT_DRAFTS,
		prompt: '',
		negativePrompt: '',
		steps: 0,
		guidanceScale: 0,
		seedChoice: null,
		...RESET_CANVAS,
		brush: { radius: BRUSH_RADIUS.default, erase: false },
		versions: [],
		historyStatus: 'idle',
		compare: false,
		running: false,
		requirements: null,
		requirementsFor: null,
		requirementsStatus: 'idle',

		open: async (outputId, origin, { show = true } = {}) => {
			const token = ++openToken;
			set({ opening: true });
			const record = await useOutputsStore.getState().readRecord(outputId);
			if (token !== openToken) {
				return false;
			}
			set({ opening: false });
			if (!record) {
				useNotificationsStore.getState().notify('error', `Output #${outputId} cannot be read: it may have been deleted.`, { title: 'Cannot edit' });
				return false;
			}
			const previous = get().session;
			const sameChain = previous !== null && get().versions.some((version) => version.output_id === outputId);
			set({
				session: {
					sourceId: outputId,
					record,
					origin: origin ?? previous?.origin ?? { kind: 'create' },
					beforeId: record.edit?.source_output_id ?? null,
					size: { width: record.width, height: record.height },
				},
				prompt: editPromptOf(record),
				negativePrompt: record.negative_prompt,
				steps: record.steps,
				guidanceScale: record.guidance_scale,
				seedChoice: null,
				...RESET_CANVAS,
				compare: false,
				versions: sameChain ? get().versions : [],
			});
			if (show) {
				useNavigationStore.getState().showSection('edit');
			}
			void loadHistory(outputId);
			await get().refreshRequirements();
			autoDetect();
			return true;
		},

		selectVersion: async (outputId) => {
			if (get().session?.sourceId === outputId) {
				return;
			}
			await get().open(outputId);
		},

		setTool: (tool) => {
			set({ tool });
			autoDetect();
		},
		setDraft: (tool, patch) => set((state) => ({ drafts: { ...state.drafts, [tool]: { ...state.drafts[tool], ...patch } } })),
		setExpressionPreset: (presetId) => {
			const preset = EXPRESSION_PRESETS.find((item) => item.id === presetId) ?? null;
			set((state) => ({
				drafts: { ...state.drafts, expression: { ...state.drafts.expression, preset: preset?.id ?? null } },
				prompt: withPresetTags(preset ? withPresetTags(state.prompt, null, VIEW_TAGS) : state.prompt, preset, EXPRESSION_TAGS),
			}));
		},
		setViewPreset: (presetId) => {
			const preset = VIEW_PRESETS.find((item) => item.id === presetId) ?? null;
			set((state) => ({
				drafts: { ...state.drafts, angle: { ...state.drafts.angle, preset: preset?.id ?? null } },
				prompt: withPresetTags(state.prompt, preset, VIEW_TAGS),
			}));
		},
		setPrompt: (prompt) => set({ prompt }),
		setNegativePrompt: (negativePrompt) => set({ negativePrompt }),
		setSteps: (steps) => set({ steps }),
		setGuidanceScale: (guidanceScale) => set({ guidanceScale }),
		setSeedChoice: (seedChoice) => set({ seedChoice }),
		resetPrompt: () => {
			const record = get().session?.record;
			if (record) {
				set({ prompt: editPromptOf(record), negativePrompt: record.negative_prompt, steps: record.steps, guidanceScale: record.guidance_scale });
			}
		},

		setBrushRadius: (radius) => set((state) => ({ brush: { ...state.brush, radius: clampBrushRadius(radius) } })),
		stepBrush: (direction) => set((state) => ({ brush: { ...state.brush, radius: clampBrushRadius(state.brush.radius + direction * BRUSH_RADIUS.step) } })),
		setEraser: (erase) => set((state) => ({ brush: { ...state.brush, erase } })),
		addStroke: (stroke) => set((state) => ({ mask: pushHistory(state.mask, stroke) })),
		clearMask: () => set((state) => (state.mask.done.length ? { mask: EMPTY_HISTORY } : state)),
		undo: () => {
			const state = get();
			if (EDIT_CANVAS_MODES[state.tool] === 'pose') {
				const history = state.poseHistory;
				if (history.done.length) {
					const previous = history.done[history.done.length - 1];
					set({ figures: previous, poseHistory: { done: history.done.slice(0, -1), undone: [state.figures, ...history.undone] } });
				}
				return;
			}
			set({ mask: undoHistory(state.mask) });
		},
		redo: () => {
			const state = get();
			if (EDIT_CANVAS_MODES[state.tool] === 'pose') {
				const history = state.poseHistory;
				if (history.undone.length) {
					const [next, ...rest] = history.undone;
					set({ figures: next, poseHistory: { done: [...history.done, state.figures], undone: rest } });
				}
				return;
			}
			set({ mask: redoHistory(state.mask) });
		},

		detectPose: async () => {
			const session = get().session;
			if (!session || get().poseDetection.status === 'detecting') {
				return;
			}
			set({ poseDetection: { status: 'detecting', items: [], error: null } });
			try {
				const detection = await api.detectPose(session.sourceId);
				if (get().session?.sourceId !== session.sourceId) {
					return;
				}
				set({ poseDetection: { status: 'ready', items: detection.figures, error: null } });
				changeFigures(detection.figures.length ? detection.figures : get().figures);
			} catch (error) {
				set({ poseDetection: { status: 'failed', items: [], error: describeError(error) } });
			}
		},
		addFigure: () => {
			const session = get().session;
			if (session) {
				changeFigures([...(get().figures ?? []), defaultFigure(session.size)]);
			}
		},
		beginJointMove: () => set((state) => ({ poseHistory: pushHistory(state.poseHistory, state.figures) })),
		moveJoint: ({ figure, keypoint }, point) => {
			const { figures, session } = get();
			if (!figures || !session || !figures[figure]) {
				return;
			}
			set({ figures: replaceFigure(figures, figure, moveKeypoint(figures[figure], keypoint, point, session.size)) });
		},
		nudgeJoint: ({ figure, keypoint }, dx, dy) => {
			const { figures, session } = get();
			const point = figures?.[figure]?.keypoints[keypoint];
			if (!figures || !session || !point) {
				return;
			}
			changeFigures(replaceFigure(figures, figure, moveKeypoint(figures[figure], keypoint, { x: point[0] + dx, y: point[1] + dy }, session.size)));
		},
		resetPose: () => {
			const detected = get().poseDetection.items;
			changeFigures(detected.length ? detected : null);
		},

		detectFaces: async () => {
			const session = get().session;
			if (!session || get().faces.status === 'detecting') {
				return;
			}
			set({ faces: { status: 'detecting', items: [], error: null } });
			try {
				const detection = await api.detectFaces(session.sourceId);
				if (get().session?.sourceId !== session.sourceId) {
					return;
				}
				set({ faces: { status: 'ready', items: detection.faces, error: null }, faceIndex: detection.faces.length ? 0 : null });
			} catch (error) {
				set({ faces: { status: 'failed', items: [], error: describeError(error) } });
			}
		},
		selectFace: (faceIndex) => set({ faceIndex }),
		setCompare: (compare) => set({ compare }),
		setPictureSize: (outputId, size) =>
			set((state) =>
				state.session && state.session.sourceId === outputId && (state.session.size.width !== size.width || state.session.size.height !== size.height)
					? { session: { ...state.session, size } }
					: state,
			),

		generate: async ({ show = true } = {}) => {
			const state = get();
			const session = state.session;
			const blocker = selectEditBlocker(state);
			if (!session || blocker !== null) {
				if (blocker) {
					useNotificationsStore.getState().notify('warning', blocker, { title: 'Cannot edit yet' });
				}
				return null;
			}
			const library = useLibraryStore.getState();
			const inputs = editInputsOf(session.record, library, selectSelectedModel(library));
			if (!inputs.model) {
				return null;
			}
			if (inputs.missingLoraIds.length) {
				useNotificationsStore
					.getState()
					.notify('warning', `LoRAs missing from the library were ignored: ${inputs.missingLoraIds.join(', ')}.`, { title: 'Missing LoRAs' });
			}
			const seedChoice = state.seedChoice ?? defaultSeedChoice(state.tool);
			const request = buildEditRequest({
				sourceId: session.sourceId,
				params: editParams(state.tool, state.drafts, selectCanvasInputs(state)),
				model: inputs.model,
				loras: inputs.loras,
				prompt: state.prompt,
				negativePrompt: state.negativePrompt,
				steps: state.steps,
				guidanceScale: state.guidanceScale,
				seed: seedChoice === 'source' ? session.record.seed : null,
			});
			set({ running: true });
			try {
				const record = await useGenerationStore.getState().runEdit(request);
				const opened = await get().open(record.output_id, undefined, { show });
				if (opened) {
					set({ compare: true });
				}
				useNotificationsStore.getState().notify('success', `${EDIT_OPERATION_LABELS[request.params.operation]} saved as #${record.output_id}.`);
				return record.output_id;
			} catch (error) {
				if (!isAbortError(error)) {
					reportError(error, EDIT_FAILED_TITLE);
				}
				return null;
			} finally {
				set({ running: false });
			}
		},
		cancel: async () => {
			if (get().running) {
				await useGenerationStore.getState().cancel();
			}
		},

		useAsCurrentOutput: async () => {
			const session = get().session;
			if (!session) {
				return;
			}
			await useOutputsStore.getState().refreshIds();
			await useOutputsStore.getState().select(session.sourceId);
			useNotificationsStore.getState().notify('success', `#${session.sourceId} is the current output in ${SECTION_LABELS.create}.`, {
				action: goToSectionAction('create'),
			});
		},
		useAsScenePicture: async () => {
			const session = get().session;
			if (!session || session.origin.kind !== 'scene') {
				return;
			}
			const { storyId, sceneId, sceneTitle } = session.origin;
			const story = await useStoryStore.getState().addVariant(storyId, sceneId, session.sourceId);
			if (story) {
				useNotificationsStore.getState().notify('success', `#${session.sourceId} is the picture of ${sceneTitle}.`, { action: goToSectionAction('story') });
			}
		},

		refreshRequirements: async () => {
			const modelPath = sourceModelPath(get().session?.record ?? null);
			if (modelPath === null) {
				set({ requirements: null, requirementsFor: null, requirementsStatus: 'idle' });
				return;
			}
			const token = ++requirementsToken;
			set({ requirementsStatus: 'loading', requirementsFor: modelPath });
			try {
				const requirements = await api.editRequirements(modelPath);
				if (token === requirementsToken) {
					set({ requirements, requirementsStatus: 'ready' });
					const verifying = new Set(requirements.operations.flatMap((support) => support.needs.flatMap((need) => (need.verifying && need.aux_model_id ? [need.aux_model_id] : []))));
					if (verifying.size > 0) {
						// A model found on disk is being checked: follow its check (the aux models store shows its
						// progress) and read the requirements again when it ends.
						await useAuxModelsStore.getState().refresh();
						const files = (useAuxModelsStore.getState().status?.models ?? []).filter((model) => verifying.has(model.id)).flatMap((model) => model.files);
						if (files.some((file) => file.verifying_path !== null && file.task_id !== null)) {
							followVerifications(files, verifications, () => void get().refreshRequirements());
						} else {
							// The check ended between the two answers: read the requirements again (soon, never in a loop).
							setTimeout(() => void get().refreshRequirements(), VERIFIED_REREAD_MS);
						}
					}
				}
			} catch (error) {
				if (token === requirementsToken) {
					set({ requirementsStatus: 'failed' });
					if (!(error instanceof ApiError && error.status === 404)) {
						reportError(error, 'Could not read what the edits need');
					}
				}
			}
		},
		installNeed: async (auxModelId) => {
			const aux = useAuxModelsStore.getState();
			if (!aux.status) {
				await aux.refresh();
			}
			// The requirements are read again before the user hears the model is ready, so the edit's controls never
			// show it as missing after the "ready" notification (the face detection then starts at once).
			const installed = await useAuxModelsStore.getState().install(auxModelId, { announce: false });
			await get().refreshRequirements();
			autoDetect();
			if (installed) {
				const label = selectAuxModel(auxModelId)(useAuxModelsStore.getState())?.label ?? auxModelId;
				useNotificationsStore.getState().notify('success', `${label} is ready.`);
			}
		},
		cancelNeed: async (auxModelId) => {
			await useAuxModelsStore.getState().cancelInstall(auxModelId);
		},
	};
});

// Back (navigationStore): Edit's item is the picture edited.
registerSectionLocation('edit', {
	capture: () => useEditStore.getState().session?.sourceId ?? null,
	restore: (outputId) => {
		if (outputId !== null) {
			void useEditStore.getState().selectVersion(outputId);
		}
	},
});

// ---------------------------------------------------------------------------
// Selectors / hooks (nothing derived is stored)
// ---------------------------------------------------------------------------

export const selectOperationSupport =
	(operation: EditOperation) =>
	(state: Pick<EditState, 'requirements'>): EditOperationSupport | null =>
		state.requirements?.operations.find((support) => support.operation === operation) ?? null;

/** The face of an expression change: the picked detected face. */
export const selectFace = (state: Pick<EditState, 'faces' | 'faceIndex'>): FaceRegion | null =>
	state.faceIndex === null ? null : (state.faces.items[state.faceIndex] ?? null);

export function selectCanvasInputs(state: EditState): EditCanvasInputs {
	return {
		size: state.session?.size ?? { width: 1, height: 1 },
		strokes: state.mask.done,
		figures: state.figures,
		face: selectFace(state),
	};
}

/** Why Generate edit cannot run now, or null: no source, an edit already running, no model, a required model not on
 *  disk, or what the tool still needs on the canvas (editBlocker). */
export function selectEditBlocker(state: EditState): string | null {
	if (!state.session) {
		return 'Open an output to edit.';
	}
	if (state.running) {
		return 'The edit is running.';
	}
	if (sourceModelPath(state.session.record) === null) {
		return 'Pick a checkpoint: the model of this output is not in the library.';
	}
	const missing = selectOperationSupport(state.tool)(state)?.needs.find((need) => need.required && !need.ready);
	if (missing) {
		return missing.reason ?? `${missing.label} is needed.`;
	}
	return editBlocker(state.tool, state.drafts, selectCanvasInputs(state));
}

/** Whether the canvas has something to undo / redo (mask strokes, or skeleton moves with the Pose tool). */
export const selectCanUndo = (state: EditState): boolean =>
	EDIT_CANVAS_MODES[state.tool] === 'pose' ? state.poseHistory.done.length > 0 : state.mask.done.length > 0;

export const selectCanRedo = (state: EditState): boolean =>
	EDIT_CANVAS_MODES[state.tool] === 'pose' ? state.poseHistory.undone.length > 0 : state.mask.undone.length > 0;
