// THE accessible names of the Edit section's landmarks and controls: the views render them, their component tests and
// the e2e helpers (frontend/e2e/edit) find the elements by them. Pure data (no React, no Fluent), so the Node-side e2e
// suite can import it.
import type { EditOperation } from '../../api/types';
import { EDIT_OPERATION_LABELS } from '../../domain/edits';
import { keypointLabel } from '../../domain/editCanvas';

export const EDIT_LABELS = {
	/** The results region: the canvas with its controls and the versions. */
	canvasRegion: 'Edit canvas',
	/** The detail panel: the tool's settings, the prompt and Generate edit. */
	settings: 'Edit settings',
	/** The tool palette (a toolbar of radio buttons). */
	tools: 'Edit tools',
	/** The canvas itself (an application element: brush, joints, zoom and pan). */
	canvas: 'Picture to edit',
	/** The toolbar of the canvas: zoom, brush, compare. */
	canvasControls: 'Canvas tools',
	/** The versions of the edit chain. */
	versions: 'Versions',
	generate: 'Generate edit',
	cancel: 'Cancel edit',
	useAsCurrent: 'Use as current output',
	useAsScenePicture: 'Use as scene picture',
	compare: 'Compare with the version before',
	compareSlider: 'Before and after',
	zoomIn: 'Zoom in',
	zoomOut: 'Zoom out',
	fit: 'Fit to view',
	brush: 'Brush',
	eraser: 'Eraser',
	brushSize: 'Brush size',
	undo: 'Undo',
	redo: 'Redo',
	clearMask: 'Clear mask',
	prompt: 'Prompt',
	negativePrompt: 'Negative prompt',
	advanced: 'Advanced',
	strength: 'Strength',
	needs: 'What this edit uses',
	detectPose: 'Detect pose',
	addFigure: 'Add figure',
	resetPose: 'Reset pose',
	findFace: 'Find the face',
	expressions: 'Expression',
	views: 'Camera view',
	editFromCreate: 'Edit',
	editScenePicture: 'Edit picture',
} as const;

/** The name of a tool's radio button. */
export function toolLabel(operation: EditOperation): string {
	return EDIT_OPERATION_LABELS[operation];
}

/** The picture of a version: 'Edit picture <id>' (the canvas shows one at a time). */
export function editPictureName(outputId: string): string {
	return `Picture ${outputId}`;
}

/** A version of the chain in the Versions list: 'Version <id>'. */
export function versionName(outputId: string): string {
	return `Version ${outputId}`;
}

/** A joint of the skeleton editor: 'Right elbow of figure 1'. */
export function jointName(figure: number, keypoint: number): string {
	return `${keypointLabel(keypoint)} of figure ${figure + 1}`;
}

/** A face found by the face detector: 'Face 1'. */
export function faceName(index: number): string {
	return `Face ${index + 1}`;
}
