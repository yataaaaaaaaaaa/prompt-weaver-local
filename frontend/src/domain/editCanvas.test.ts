import { describe, expect, it } from 'vitest';
import { POSE_SKELETON_DEFAULTS } from '../api/defaults.gen';
import type { OutputRecord, PoseFigure } from '../api/types';
import {
	beforeBox,
	BRUSH_RADIUS,
	clampBrushRadius,
	defaultFigure,
	EMPTY_HISTORY,
	extendStroke,
	faceEllipse,
	fitView,
	hasPaint,
	keypointLabel,
	KEYPOINT_NAMES,
	LIMBS,
	limbSegments,
	moveKeypoint,
	nearestJoint,
	panView,
	pushHistory,
	redoHistory,
	replaceFigure,
	SKELETON_COLORS,
	startStroke,
	strokePath,
	toPicture,
	toViewport,
	undoHistory,
	zoomView,
	ZOOM,
} from './editCanvas';

const SIZE = { width: 400, height: 800 };

function figure(): PoseFigure {
	return defaultFigure(SIZE);
}

describe('mask strokes', () => {
	it('starts and extends strokes, dropping points closer than a quarter of the radius', () => {
		const stroke = startStroke({ x: 10.04, y: 20 }, 40, false);
		expect(stroke).toEqual({ points: [[10, 20]], radius: 40, erase: false });
		expect(extendStroke(stroke, { x: 15, y: 20 })).toBe(stroke); // 5 px < 10 px
		const longer = extendStroke(stroke, { x: 30, y: 20 });
		expect(longer.points).toEqual([
			[10, 20],
			[30, 20],
		]);
		expect(startStroke({ x: 0, y: 0 }, 1000, true).radius).toBe(BRUSH_RADIUS.max);
		expect(clampBrushRadius(1)).toBe(BRUSH_RADIUS.min);
	});

	it('draws a stroke as one path, a dot as a zero-length segment', () => {
		expect(strokePath({ points: [[1, 2], [3, 4], [5, 6]] })).toBe('M 1 2 L 3 4 L 5 6');
		expect(strokePath({ points: [[7, 8]] })).toBe('M 7 8 L 7 8');
		expect(strokePath({ points: [] })).toBe('');
		expect(hasPaint([{ points: [[1, 1]], radius: 4, erase: true }])).toBe(false);
		expect(hasPaint([{ points: [[1, 1]], radius: 4, erase: false }])).toBe(true);
	});

	it('undoes and redoes, and a new stroke clears what was undone', () => {
		let history = pushHistory(pushHistory(EMPTY_HISTORY as { done: readonly string[]; undone: readonly string[] }, 'a'), 'b');
		history = undoHistory(history);
		expect(history).toEqual({ done: ['a'], undone: ['b'] });
		expect(redoHistory(history)).toEqual({ done: ['a', 'b'], undone: [] });
		expect(pushHistory(history, 'c')).toEqual({ done: ['a', 'c'], undone: [] });
		expect(undoHistory(EMPTY_HISTORY)).toBe(EMPTY_HISTORY);
		expect(redoHistory(EMPTY_HISTORY)).toBe(EMPTY_HISTORY);
	});
});

describe('skeleton', () => {
	it('is the runtime OpenPose body skeleton', () => {
		expect(KEYPOINT_NAMES).toHaveLength(18);
		expect(LIMBS).toHaveLength(17);
		expect(SKELETON_COLORS[0]).toBe('rgb(255, 0, 0)');
		expect(LIMBS[0]).toEqual(POSE_SKELETON_DEFAULTS.limbs[0]);
		expect(keypointLabel(3)).toBe('Right elbow');
		expect(keypointLabel(0)).toBe('Nose');
	});

	it('draws the limbs whose two joints are visible', () => {
		const full = figure();
		expect(limbSegments(full)).toHaveLength(17);
		const hidden = { keypoints: full.keypoints.map((point, index) => (index === 3 ? null : point)) };
		// The right elbow is in two limbs: shoulder -> elbow and elbow -> wrist.
		expect(limbSegments(hidden)).toHaveLength(15);
		expect(limbSegments(full)[0]).toMatchObject({ limb: 0, color: SKELETON_COLORS[0] });
	});

	it('moves a joint inside the picture, and finds the joint under the pointer', () => {
		const moved = moveKeypoint(figure(), 4, { x: -50, y: 900 }, SIZE);
		expect(moved.keypoints[4]).toEqual([0, 800]);
		expect(moved.keypoints[3]).toEqual(figure().keypoints[3]);
		const figures = replaceFigure([figure(), figure()], 1, moved);
		expect(figures[1].keypoints[4]).toEqual([0, 800]);
		expect(nearestJoint(figures, { x: 2, y: 797 }, 10)).toEqual({ figure: 1, keypoint: 4 });
		expect(nearestJoint(figures, { x: 200, y: 400 }, 1)).toBeNull();
	});

	it('places a default figure inside the picture', () => {
		const standing = defaultFigure(SIZE);
		expect(standing.keypoints).toHaveLength(18);
		for (const point of standing.keypoints) {
			expect(point![0]).toBeGreaterThan(0);
			expect(point![0]).toBeLessThan(SIZE.width);
			expect(point![1]).toBeGreaterThan(0);
			expect(point![1]).toBeLessThan(SIZE.height);
		}
		// The head is above the feet.
		expect(standing.keypoints[0]![1]).toBeLessThan(standing.keypoints[10]![1]);
	});

	it('shows a face box as an ellipse', () => {
		expect(faceEllipse({ x0: 10, y0: 20, x1: 30, y1: 60, score: null })).toEqual({ cx: 20, cy: 40, rx: 10, ry: 20 });
	});
});

describe('before / after', () => {
	const after = (edit: OutputRecord['edit']) => ({ width: 1152, height: 1344, edit });
	const base = { source_output_id: '1', root_output_id: '1', prompt: '', identity: null, control_model: null };

	it('places an outpainted source at its padding offset', () => {
		const edit = { ...base, operation: 'outpaint' as const, params: { operation: 'outpaint' as const, left: 192, top: 0, right: 192, bottom: 0, strength: 1, feather: 12 } };
		expect(beforeBox(after(edit))).toEqual({ x: 192, y: 0, width: 768, height: 1344 });
	});

	it('covers the picture otherwise', () => {
		expect(beforeBox(after(null))).toEqual({ x: 0, y: 0, width: 1152, height: 1344 });
		const upscale = { ...base, operation: 'upscale' as const, params: { operation: 'upscale' as const, scale: 1.5, strength: 0.3 } };
		expect(beforeBox(after(upscale))).toEqual({ x: 0, y: 0, width: 1152, height: 1344 });
	});
});

describe('view', () => {
	it('fits the content centered, with the picture at its offset', () => {
		const view = fitView({ width: 400, height: 800 }, { width: 1000, height: 432 }, 16);
		expect(view.scale).toBeCloseTo(0.5);
		expect(view.x).toBeCloseTo(400);
		expect(view.y).toBeCloseTo(16);
		const padded = fitView({ width: 800, height: 800 }, { width: 816, height: 816 }, 8, { x: 200, y: 0 });
		expect(padded).toEqual({ scale: 1, x: 8 + 200, y: 8 });
	});

	it('zooms around a point and pans', () => {
		const view = { scale: 1, x: 100, y: 50 };
		const anchor = { x: 300, y: 250 };
		const zoomed = zoomView(view, 2, anchor);
		// The picture point under the anchor stays under it.
		expect(toPicture(zoomed, anchor)).toEqual(toPicture(view, anchor));
		expect(zoomed.scale).toBe(2);
		expect(zoomView({ ...view, scale: ZOOM.max }, 2, anchor).scale).toBe(ZOOM.max);
		expect(panView(view, 10, -5)).toEqual({ scale: 1, x: 110, y: 45 });
		expect(toViewport(view, toPicture(view, { x: 42, y: 24 }))).toEqual({ x: 42, y: 24 });
	});
});
