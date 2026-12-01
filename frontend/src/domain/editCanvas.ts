// The canvas math of the Edit section (pure): mask strokes (brush, eraser, the undo history of strokes), the OpenPose
// skeleton (from the runtime's one definition, POSE_SKELETON_DEFAULTS: keypoints, limbs, colors) and its editing
// (drag a joint, find the joint under the pointer, a default figure), the face box, and the view (fit, zoom around a
// point, pan, picture <-> screen coordinates). Every point is in source picture pixels.
import { POSE_SKELETON_DEFAULTS } from '../api/defaults.gen';
import type { FaceRegion, MaskStrokeInput, OutputRecord, PoseFigure, PoseKeypoint } from '../api/types';
import type { ImageSize } from './edits';

export type Point = { x: number; y: number };

// ---------------------------------------------------------------------------
// Mask strokes
// ---------------------------------------------------------------------------

/** Brush radius range and step (picture pixels; `[` / `]` change it by the step). */
export const BRUSH_RADIUS = { min: 4, max: 256, step: 8, default: 40 } as const;

/** Points closer than this share of the radius to the previous one are dropped (strokes stay small). */
const MIN_POINT_SPACING = 0.25;

export function clampBrushRadius(radius: number): number {
	return Math.min(BRUSH_RADIUS.max, Math.max(BRUSH_RADIUS.min, Math.round(radius)));
}

export function clampToPicture(point: Point, size: ImageSize): Point {
	return { x: Math.min(size.width, Math.max(0, point.x)), y: Math.min(size.height, Math.max(0, point.y)) };
}

/** A new stroke starting at `point`. */
export function startStroke(point: Point, radius: number, erase: boolean): MaskStrokeInput {
	return { points: [[round1(point.x), round1(point.y)]], radius: clampBrushRadius(radius), erase };
}

/** `stroke` extended to `point` (the same stroke when the point is too close to the last one). */
export function extendStroke(stroke: MaskStrokeInput, point: Point): MaskStrokeInput {
	const last = stroke.points[stroke.points.length - 1];
	if (last && Math.hypot(point.x - last[0], point.y - last[1]) < stroke.radius * MIN_POINT_SPACING) {
		return stroke;
	}
	return { ...stroke, points: [...stroke.points, [round1(point.x), round1(point.y)]] };
}

function round1(value: number): number {
	return Math.round(value * 10) / 10;
}

/** The SVG path of a stroke's centre line ('M x y L x y ...'; a lone point is a zero-length segment, drawn as a dot
 *  with round caps). */
export function strokePath(stroke: Pick<MaskStrokeInput, 'points'>): string {
	const [first, ...rest] = stroke.points;
	if (!first) {
		return '';
	}
	const segments = rest.length ? rest : [first];
	return `M ${first[0]} ${first[1]} ${segments.map(([x, y]) => `L ${x} ${y}`).join(' ')}`;
}

/** Whether the strokes paint anything (an eraser alone paints nothing). */
export function hasPaint(strokes: readonly MaskStrokeInput[]): boolean {
	return strokes.some((stroke) => !stroke.erase);
}

/** An undo history: `done` in order, `undone` the strokes undone (redo brings them back; a new stroke clears them). */
export type History<T> = { done: readonly T[]; undone: readonly T[] };
export const EMPTY_HISTORY: History<never> = { done: [], undone: [] };

export function pushHistory<T>(history: History<T>, item: T): History<T> {
	return { done: [...history.done, item], undone: [] };
}

export function undoHistory<T>(history: History<T>): History<T> {
	if (history.done.length === 0) {
		return history;
	}
	return { done: history.done.slice(0, -1), undone: [history.done[history.done.length - 1], ...history.undone] };
}

export function redoHistory<T>(history: History<T>): History<T> {
	if (history.undone.length === 0) {
		return history;
	}
	const [next, ...rest] = history.undone;
	return { done: [...history.done, next], undone: rest };
}

// ---------------------------------------------------------------------------
// Skeleton (OpenPose body, 18 keypoints)
// ---------------------------------------------------------------------------

export const KEYPOINT_NAMES: readonly string[] = POSE_SKELETON_DEFAULTS.keypoints;
export const LIMBS: readonly (readonly [number, number])[] = POSE_SKELETON_DEFAULTS.limbs.map(([a, b]) => [a, b] as const);
export const SKELETON_COLORS: readonly string[] = POSE_SKELETON_DEFAULTS.colors.map(([r, g, b]) => `rgb(${r}, ${g}, ${b})`);

/** 'right_elbow' -> 'Right elbow'. */
export function keypointLabel(index: number): string {
	const name = KEYPOINT_NAMES[index] ?? `point ${index + 1}`;
	const words = name.replace(/_/g, ' ');
	return words.charAt(0).toUpperCase() + words.slice(1);
}

export type LimbSegment = { limb: number; from: Point; to: Point; color: string };

/** The limbs of a figure whose two keypoints are visible, in the renderer's order, each with its color. */
export function limbSegments(figure: PoseFigure): LimbSegment[] {
	const segments: LimbSegment[] = [];
	LIMBS.forEach(([a, b], limb) => {
		const from = figure.keypoints[a];
		const to = figure.keypoints[b];
		if (from && to) {
			segments.push({ limb, from: { x: from[0], y: from[1] }, to: { x: to[0], y: to[1] }, color: SKELETON_COLORS[limb] });
		}
	});
	return segments;
}

/** The figure with keypoint `index` at `point` (clamped to the picture). */
export function moveKeypoint(figure: PoseFigure, index: number, point: Point, size: ImageSize): PoseFigure {
	const clamped = clampToPicture(point, size);
	return { keypoints: figure.keypoints.map((keypoint, position) => (position === index ? [round1(clamped.x), round1(clamped.y)] : keypoint)) };
}

/** The figures with figure `figureIndex` replaced. */
export function replaceFigure(figures: readonly PoseFigure[], figureIndex: number, figure: PoseFigure): PoseFigure[] {
	return figures.map((item, index) => (index === figureIndex ? figure : item));
}

export type JointRef = { figure: number; keypoint: number };

/** The visible joint nearest to `point` within `maxDistance` (picture pixels), or null. */
export function nearestJoint(figures: readonly PoseFigure[], point: Point, maxDistance: number): JointRef | null {
	let best: JointRef | null = null;
	let bestDistance = maxDistance;
	figures.forEach((figure, figureIndex) =>
		figure.keypoints.forEach((keypoint, keypointIndex) => {
			if (!keypoint) {
				return;
			}
			const distance = Math.hypot(keypoint[0] - point.x, keypoint[1] - point.y);
			if (distance <= bestDistance) {
				bestDistance = distance;
				best = { figure: figureIndex, keypoint: keypointIndex };
			}
		}),
	);
	return best;
}

// A standing figure in a unit box (x 0..1 across the shoulders' span, y 0..1 from the head to the feet), OpenPose order.
const STANDING: readonly (readonly [number, number])[] = [
	[0.5, 0.08],
	[0.5, 0.2],
	[0.35, 0.21],
	[0.3, 0.38],
	[0.28, 0.54],
	[0.65, 0.21],
	[0.7, 0.38],
	[0.72, 0.54],
	[0.42, 0.55],
	[0.41, 0.76],
	[0.4, 0.97],
	[0.58, 0.55],
	[0.59, 0.76],
	[0.6, 0.97],
	[0.47, 0.06],
	[0.53, 0.06],
	[0.44, 0.07],
	[0.56, 0.07],
];

/** A standing figure centered on the picture (about 80 % of its height), to pose by hand. */
export function defaultFigure(size: ImageSize): PoseFigure {
	const height = size.height * 0.8;
	const width = Math.min(size.width * 0.8, height * 0.45);
	const left = (size.width - width) / 2;
	const top = size.height * 0.1;
	return { keypoints: STANDING.map(([x, y]) => [round1(left + x * width), round1(top + y * height)] as PoseKeypoint) };
}

// ---------------------------------------------------------------------------
// Face box
// ---------------------------------------------------------------------------

/** The face box as an ellipse (center and radii), what is repainted (before the backend's margin). */
export function faceEllipse(face: FaceRegion): { cx: number; cy: number; rx: number; ry: number } {
	return { cx: (face.x0 + face.x1) / 2, cy: (face.y0 + face.y1) / 2, rx: (face.x1 - face.x0) / 2, ry: (face.y1 - face.y0) / 2 };
}

// ---------------------------------------------------------------------------
// Before / after
// ---------------------------------------------------------------------------

export type Box = { x: number; y: number; width: number; height: number };

/** Where the version an output was edited from lies in the output's picture (the before / after comparison): an
 *  outpainted output holds its source at the padding offset; an upscaled one and the others cover it whole. */
export function beforeBox(after: Pick<OutputRecord, 'width' | 'height' | 'edit'>): Box {
	const params = after.edit?.params;
	if (params?.operation === 'outpaint') {
		return {
			x: params.left,
			y: params.top,
			width: Math.max(1, after.width - params.left - params.right),
			height: Math.max(1, after.height - params.top - params.bottom),
		};
	}
	return { x: 0, y: 0, width: after.width, height: after.height };
}

// ---------------------------------------------------------------------------
// View: zoom and pan
// ---------------------------------------------------------------------------

/** The picture on screen: `scale` screen pixels per picture pixel, the picture's top-left corner at (x, y) of the
 *  viewport. */
export type CanvasView = { scale: number; x: number; y: number };

export const ZOOM = { min: 0.05, max: 8, step: 1.25 } as const;

export function clampScale(scale: number): number {
	return Math.min(ZOOM.max, Math.max(ZOOM.min, scale));
}

/** The view fitting `content` (the picture, or the outpainted canvas) inside `viewport` with `margin`, centered. */
export function fitView(content: ImageSize, viewport: ImageSize, margin = 16, offset: Point = { x: 0, y: 0 }): CanvasView {
	const availableWidth = Math.max(1, viewport.width - 2 * margin);
	const availableHeight = Math.max(1, viewport.height - 2 * margin);
	const scale = clampScale(Math.min(availableWidth / content.width, availableHeight / content.height));
	return {
		scale,
		x: (viewport.width - content.width * scale) / 2 + offset.x * scale,
		y: (viewport.height - content.height * scale) / 2 + offset.y * scale,
	};
}

/** The view zoomed by `factor` around `anchor` (a viewport point: it stays under the pointer). */
export function zoomView(view: CanvasView, factor: number, anchor: Point): CanvasView {
	const scale = clampScale(view.scale * factor);
	const ratio = scale / view.scale;
	return { scale, x: anchor.x - (anchor.x - view.x) * ratio, y: anchor.y - (anchor.y - view.y) * ratio };
}

export function panView(view: CanvasView, dx: number, dy: number): CanvasView {
	return { ...view, x: view.x + dx, y: view.y + dy };
}

/** A viewport point in picture pixels. */
export function toPicture(view: CanvasView, point: Point): Point {
	return { x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale };
}

/** A picture point in viewport pixels. */
export function toViewport(view: CanvasView, point: Point): Point {
	return { x: view.x + point.x * view.scale, y: view.y + point.y * view.scale };
}
