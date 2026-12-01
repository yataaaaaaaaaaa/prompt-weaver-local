// The canvas of the Edit section: the picture being edited on the stage, zoomed and panned (the wheel zooms around the
// pointer, a drag with the middle button, or with the left one where nothing is painted or moved, pans; `+` / `-` /
// `0` zoom and fit, the arrows pan), and over it what the tool edits, in picture pixels:
// - the mask (Inpaint, Expression): brushed with the left button (B brush, E eraser, `[` / `]` size), shown as a
//   translucent brand layer, with the brush outline under the pointer;
// - the face (Expression): the face found, as an ellipse;
// - the skeleton (Pose): the OpenPose figures in the ControlNet's colors; a joint is dragged with the pointer, or focused
//   (Tab) and moved with the arrows (Shift: 4x);
// - the outpainted canvas (Outpaint): the area added around the picture, dashed;
// - the before / after comparison: the version it was made from under it, revealed left of a slider.
// The view (zoom and pan) and a stroke being drawn are ephemeral view state; everything else is the edit store's.
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject, type WheelEvent } from 'react';
import { outputImageUrl } from '../../api/config';
import type { MaskStrokeInput } from '../../api/types';
import { OWNS_KEYS_ATTRIBUTE } from '../../app/commands';
import {
	beforeBox,
	extendStroke,
	faceEllipse,
	fitView,
	limbSegments,
	nearestJoint,
	panView,
	SKELETON_COLORS,
	startStroke,
	strokePath,
	toPicture,
	ZOOM,
	zoomView,
	type CanvasView,
	type JointRef,
	type Point,
} from '../../domain/editCanvas';
import { EDIT_CANVAS_MODES, NO_PADDING, outpaintPadding, paddedSize } from '../../domain/edits';
import { selectFace, useEditStore } from '../../stores/editStore';
import { radius, surfaces } from '../../ui/design';
import { editPictureName, EDIT_LABELS, faceName, jointName } from './editLabels';

const JOINT_HIT_PIXELS = 14;
const ARROW_PAN = 48;
const JOINT_STEP = 2;

const useStyles = makeStyles({
	stage: {
		position: 'absolute',
		inset: 0,
		overflow: 'hidden',
		borderRadius: radius.card,
		backgroundColor: surfaces.stage,
		touchAction: 'none',
		outlineStyle: 'none',
		':focus-visible': {
			outline: `${tokens.strokeWidthThick} solid ${tokens.colorStrokeFocus2}`,
			outlineOffset: `calc(-1 * ${tokens.strokeWidthThick})`,
		},
	},
	panning: {
		cursor: 'grabbing',
	},
	painting: {
		cursor: 'none',
	},
	content: {
		position: 'absolute',
		left: 0,
		top: 0,
		transformOrigin: '0 0',
	},
	picture: {
		position: 'absolute',
		display: 'block',
		userSelect: 'none',
		pointerEvents: 'none',
	},
	overlay: {
		position: 'absolute',
		left: 0,
		top: 0,
		overflow: 'visible',
		pointerEvents: 'none',
	},
	joint: {
		pointerEvents: 'auto',
		cursor: 'grab',
		outlineStyle: 'none',
		':focus-visible': {
			stroke: tokens.colorStrokeFocus2,
		},
	},
	sliderHandle: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		width: '2px',
		marginLeft: '-1px',
		backgroundColor: tokens.colorNeutralForegroundOnBrand,
		boxShadow: tokens.shadow4,
		cursor: 'ew-resize',
		outlineStyle: 'none',
		'::after': {
			content: '""',
			position: 'absolute',
			top: '50%',
			left: '-10px',
			width: '20px',
			height: '20px',
			marginTop: '-10px',
			borderRadius: tokens.borderRadiusCircular,
			backgroundColor: tokens.colorNeutralForegroundOnBrand,
			boxShadow: tokens.shadow8,
		},
		':focus-visible::after': {
			outline: `${tokens.strokeWidthThick} solid ${tokens.colorStrokeFocus2}`,
		},
	},
});

type Drag =
	| { kind: 'pan'; pointerId: number; last: Point }
	| { kind: 'paint'; pointerId: number; stroke: MaskStrokeInput }
	| { kind: 'joint'; pointerId: number; joint: JointRef };

/** The measured size of the canvas's frame (ResizeObserver; sizes of 0, a hidden section, are skipped). */
export function useViewportSize(ref: RefObject<HTMLElement>): { width: number; height: number } | null {
	const [size, setSize] = useState<{ width: number; height: number } | null>(null);
	useLayoutEffect(() => {
		const element = ref.current;
		if (!element) {
			return undefined;
		}
		const update = (width: number, height: number) => {
			if (width > 0 && height > 0) {
				setSize((current) => (current && current.width === width && current.height === height ? current : { width, height }));
			}
		};
		const rect = element.getBoundingClientRect();
		update(rect.width, rect.height);
		const observer = new ResizeObserver((entries) => entries.forEach((entry) => update(entry.contentRect.width, entry.contentRect.height)));
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref]);
	return size;
}

/** The view state of the canvas (zoom and pan), fitted again when the picture, the outpainted canvas or the viewport
 *  changes; `fitToView` refits on demand (the Fit button). */
export type CanvasViewControls = { view: CanvasView | null; setView: (view: CanvasView) => void; fitToView: () => void };

export function useCanvasView(viewport: { width: number; height: number } | null): CanvasViewControls {
	const session = useEditStore((state) => state.session);
	const tool = useEditStore((state) => state.tool);
	const outpaint = useEditStore((state) => state.drafts.outpaint);
	const size = session?.size ?? null;
	const padding = size && tool === 'outpaint' ? outpaintPadding(size, outpaint) : NO_PADDING;
	const fitKey = size && viewport ? `${session?.sourceId}:${tool === 'outpaint' ? JSON.stringify(padding) : ''}:${viewport.width}x${viewport.height}` : '';
	const [state, setState] = useState<{ key: string; view: CanvasView } | null>(null);
	const fitted = size && viewport ? fitView(paddedSize(size, padding), viewport, 16, { x: padding.left, y: padding.top }) : null;
	const view = state && state.key === fitKey ? state.view : fitted;
	return {
		view,
		setView: (next) => setState({ key: fitKey, view: next }),
		fitToView: () => setState(null),
	};
}

export function EditCanvas({ controls }: { controls: CanvasViewControls }): JSX.Element | null {
	const styles = useStyles();
	const viewportRef = useRef<HTMLDivElement>(null);
	const session = useEditStore((state) => state.session);
	const tool = useEditStore((state) => state.tool);
	const strokes = useEditStore((state) => state.mask.done);
	const brush = useEditStore((state) => state.brush);
	const figures = useEditStore((state) => state.figures);
	const faces = useEditStore((state) => state.faces.items);
	const face = useEditStore(selectFace);
	const compare = useEditStore((state) => state.compare);
	const outpaint = useEditStore((state) => state.drafts.outpaint);
	const addStroke = useEditStore((state) => state.addStroke);
	const beginJointMove = useEditStore((state) => state.beginJointMove);
	const moveJoint = useEditStore((state) => state.moveJoint);
	const nudgeJoint = useEditStore((state) => state.nudgeJoint);
	const stepBrush = useEditStore((state) => state.stepBrush);
	const setEraser = useEditStore((state) => state.setEraser);
	const setPictureSize = useEditStore((state) => state.setPictureSize);
	const { view, setView, fitToView } = controls;
	const [drag, setDrag] = useState<Drag | null>(null);
	const [pointer, setPointer] = useState<Point | null>(null);
	const [split, setSplit] = useState(0.5);
	const mode = EDIT_CANVAS_MODES[tool];
	const paints = mode === 'mask' || mode === 'face';

	const pictureSize = session?.size ?? null;
	const padding = pictureSize && mode === 'outpaint' ? outpaintPadding(pictureSize, outpaint) : NO_PADDING;

	const localPoint = useCallback(
		(event: { clientX: number; clientY: number }): Point => {
			const rect = viewportRef.current?.getBoundingClientRect();
			return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
		},
		[viewportRef],
	);

	if (!session || !view || !pictureSize) {
		return null;
	}
	const { record, sourceId, beforeId } = session;
	const comparing = compare && beforeId !== null;
	const before = comparing ? beforeBox(record) : null;

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		viewportRef.current?.focus({ preventScroll: true });
		const local = localPoint(event);
		const picturePoint = toPicture(view, local);
		event.currentTarget.setPointerCapture(event.pointerId);
		if (event.button === 1 || event.button === 2) {
			setDrag({ kind: 'pan', pointerId: event.pointerId, last: local });
			return;
		}
		if (event.button !== 0) {
			return;
		}
		if (mode === 'pose' && figures) {
			const joint = nearestJoint(figures, picturePoint, JOINT_HIT_PIXELS / view.scale);
			if (joint) {
				beginJointMove();
				setDrag({ kind: 'joint', pointerId: event.pointerId, joint });
				return;
			}
		}
		if (paints) {
			setDrag({ kind: 'paint', pointerId: event.pointerId, stroke: startStroke(picturePoint, brush.radius, brush.erase) });
			return;
		}
		setDrag({ kind: 'pan', pointerId: event.pointerId, last: local });
	};

	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const local = localPoint(event);
		setPointer(local);
		if (!drag || drag.pointerId !== event.pointerId) {
			return;
		}
		if (drag.kind === 'pan') {
			setView(panView(view, local.x - drag.last.x, local.y - drag.last.y));
			setDrag({ ...drag, last: local });
		} else if (drag.kind === 'paint') {
			const next = extendStroke(drag.stroke, toPicture(view, local));
			if (next !== drag.stroke) {
				setDrag({ ...drag, stroke: next });
			}
		} else {
			moveJoint(drag.joint, toPicture(view, local));
		}
	};

	const endDrag = (event: PointerEvent<HTMLDivElement>) => {
		if (drag && drag.pointerId === event.pointerId) {
			if (drag.kind === 'paint') {
				addStroke(drag.stroke);
			}
			setDrag(null);
		}
	};

	const onWheel = (event: WheelEvent<HTMLDivElement>) => {
		const factor = event.deltaY < 0 ? ZOOM.step : 1 / ZOOM.step;
		setView(zoomView(view, factor, localPoint(event)));
	};

	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.ctrlKey || event.metaKey || event.altKey || event.target !== event.currentTarget) {
			return;
		}
		const center = { x: (viewportRef.current?.clientWidth ?? 0) / 2, y: (viewportRef.current?.clientHeight ?? 0) / 2 };
		const handled = (() => {
			switch (event.key) {
				case '+':
				case '=':
					setView(zoomView(view, ZOOM.step, center));
					return true;
				case '-':
					setView(zoomView(view, 1 / ZOOM.step, center));
					return true;
				case '0':
					fitToView();
					return true;
				case 'ArrowLeft':
					setView(panView(view, ARROW_PAN, 0));
					return true;
				case 'ArrowRight':
					setView(panView(view, -ARROW_PAN, 0));
					return true;
				case 'ArrowUp':
					setView(panView(view, 0, ARROW_PAN));
					return true;
				case 'ArrowDown':
					setView(panView(view, 0, -ARROW_PAN));
					return true;
				case '[':
					stepBrush(-1);
					return paints;
				case ']':
					stepBrush(1);
					return paints;
				case 'e':
				case 'E':
					setEraser(!brush.erase);
					return paints;
				case 'b':
				case 'B':
					setEraser(false);
					return paints;
				default:
					return false;
			}
		})();
		if (handled) {
			event.preventDefault();
		}
	};

	const onJointKeyDown = (event: KeyboardEvent<SVGCircleElement>, joint: JointRef) => {
		const step = JOINT_STEP * (event.shiftKey ? 4 : 1) * Math.max(1, 1 / view.scale);
		const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
		const move = moves[event.key];
		if (move) {
			event.preventDefault();
			event.stopPropagation();
			nudgeJoint(joint, move[0], move[1]);
		}
	};

	const width = pictureSize.width;
	const height = pictureSize.height;
	const liveStroke = drag?.kind === 'paint' ? drag.stroke : null;
	const shownStrokes = liveStroke ? [...strokes, liveStroke] : strokes;
	const maskId = `edit-mask-${sourceId}`;
	const strokeWidth = (radiusValue: number) => radiusValue * 2;
	const brushOutline = paints && pointer && !drag ? pointer : drag?.kind === 'paint' && pointer ? pointer : null;

	return (
		<div
			ref={viewportRef}
			className={mergeClasses(styles.stage, drag?.kind === 'pan' && styles.panning, paints && styles.painting)}
			role="application"
			aria-label={EDIT_LABELS.canvas}
			aria-roledescription="canvas"
			aria-describedby="edit-canvas-help"
			tabIndex={0}
			{...{ [OWNS_KEYS_ATTRIBUTE]: '' }}
			data-edit-tool={tool}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={endDrag}
			onPointerCancel={endDrag}
			onPointerLeave={() => setPointer(null)}
			onContextMenu={(event) => event.preventDefault()}
			onWheel={onWheel}
			onKeyDown={onKeyDown}
		>
			<span id="edit-canvas-help" hidden>
				{paints
					? 'Paint with the left button: B brush, E eraser, [ and ] size. The wheel zooms, the middle button pans.'
					: mode === 'pose'
						? 'Drag the joints, or focus one with Tab and move it with the arrow keys. The wheel zooms, a drag pans.'
						: 'The wheel zooms, a drag pans; + and - zoom, 0 fits.'}
			</span>
			<div className={styles.content} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, width, height }}>
				{mode === 'outpaint' && (padding.left || padding.top || padding.right || padding.bottom) ? (
					<svg className={styles.overlay} width={width} height={height} aria-hidden>
						<rect
							x={-padding.left}
							y={-padding.top}
							width={width + padding.left + padding.right}
							height={height + padding.top + padding.bottom}
							fill={tokens.colorBrandBackground2}
							fillOpacity={0.35}
							stroke={tokens.colorBrandStroke1}
							strokeWidth={2 / view.scale}
							strokeDasharray={`${8 / view.scale} ${6 / view.scale}`}
							data-outpaint-area=""
						/>
					</svg>
				) : null}
				{before ? (
					<img
						className={styles.picture}
						src={outputImageUrl(beforeId!)}
						alt=""
						draggable={false}
						style={{ left: before.x, top: before.y, width: before.width, height: before.height }}
					/>
				) : null}
				<img
					className={styles.picture}
					src={outputImageUrl(sourceId)}
					alt={editPictureName(sourceId)}
					draggable={false}
					style={{ left: 0, top: 0, width, height, clipPath: comparing ? `inset(0 0 0 ${split * 100}%)` : undefined }}
					onLoad={(event) => setPictureSize(sourceId, { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
				/>
				<svg className={styles.overlay} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden={mode !== 'pose'}>
					{paints && shownStrokes.length ? (
						<>
							<mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
								<rect x={0} y={0} width={width} height={height} fill="black" />
								{shownStrokes.map((stroke, index) => (
									<path
										key={index}
										d={strokePath(stroke)}
										fill="none"
										stroke={stroke.erase ? 'black' : 'white'}
										strokeWidth={strokeWidth(stroke.radius)}
										strokeLinecap="round"
										strokeLinejoin="round"
									/>
								))}
							</mask>
							<rect x={0} y={0} width={width} height={height} fill={tokens.colorBrandBackground} fillOpacity={0.45} mask={`url(#${maskId})`} data-mask-layer="" />
						</>
					) : null}
					{mode === 'face'
						? faces.map((item, index) => {
								const ellipse = faceEllipse(item);
								const selected = face === item;
								return (
									<ellipse
										key={index}
										cx={ellipse.cx}
										cy={ellipse.cy}
										rx={ellipse.rx}
										ry={ellipse.ry}
										fill={selected ? tokens.colorBrandBackground : 'none'}
										fillOpacity={selected ? 0.25 : 0}
										stroke={selected ? tokens.colorBrandStroke1 : tokens.colorNeutralStrokeOnBrand2}
										strokeWidth={2 / view.scale}
										strokeDasharray={selected ? undefined : `${6 / view.scale} ${4 / view.scale}`}
										data-face={index}
									>
										<title>{faceName(index)}</title>
									</ellipse>
								);
							})
						: null}
					{mode === 'pose' && figures
						? figures.map((figure, figureIndex) => (
								<g key={figureIndex} data-figure={figureIndex}>
									{limbSegments(figure).map((segment) => (
										<line
											key={segment.limb}
											x1={segment.from.x}
											y1={segment.from.y}
											x2={segment.to.x}
											y2={segment.to.y}
											stroke={segment.color}
											strokeOpacity={0.85}
											strokeWidth={Math.max(3, 6 / view.scale)}
											strokeLinecap="round"
										/>
									))}
									{figure.keypoints.map((keypoint, keypointIndex) =>
										keypoint ? (
											<circle
												key={keypointIndex}
												className={styles.joint}
												cx={keypoint[0]}
												cy={keypoint[1]}
												r={Math.max(4, 7 / view.scale)}
												fill={SKELETON_COLORS[keypointIndex]}
												stroke="white"
												strokeWidth={Math.max(1, 2 / view.scale)}
												tabIndex={0}
												role="button"
												aria-label={jointName(figureIndex, keypointIndex)}
												aria-roledescription="joint"
												data-joint={`${figureIndex}:${keypointIndex}`}
												onKeyDown={(event) => onJointKeyDown(event, { figure: figureIndex, keypoint: keypointIndex })}
											/>
										) : null,
									)}
								</g>
							))
						: null}
				</svg>
			</div>
			{comparing ? (
				<CompareHandle view={view} width={width} split={split} onSplit={setSplit} />
			) : null}
			{brushOutline ? (
				<svg className={styles.overlay} width="100%" height="100%" aria-hidden>
					<circle
						cx={brushOutline.x}
						cy={brushOutline.y}
						r={brush.radius * view.scale}
						fill="none"
						stroke={brush.erase ? tokens.colorPaletteDarkOrangeBorderActive : 'white'}
						strokeWidth={1.5}
						strokeDasharray={brush.erase ? '4 3' : undefined}
						style={{ mixBlendMode: 'difference' }}
					/>
				</svg>
			) : null}
		</div>
	);
}

/** The before / after slider: the 'after' picture is shown right of it. A slider for assistive technology (arrows,
 *  Home, End). */
function CompareHandle({ view, width, split, onSplit }: { view: CanvasView; width: number; split: number; onSplit: (value: number) => void }): JSX.Element {
	const styles = useStyles();
	const [dragging, setDragging] = useState(false);
	const left = view.x + width * view.scale * split;
	const toSplit = (clientX: number, element: HTMLElement) => {
		const rect = element.parentElement?.getBoundingClientRect();
		const x = clientX - (rect?.left ?? 0);
		onSplit(Math.min(1, Math.max(0, (x - view.x) / (width * view.scale))));
	};
	return (
		<div
			className={styles.sliderHandle}
			style={{ left }}
			role="slider"
			tabIndex={0}
			aria-label={EDIT_LABELS.compareSlider}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(split * 100)}
			aria-valuetext={`${Math.round(split * 100)}% before`}
			data-compare-slider=""
			onPointerDown={(event) => {
				event.stopPropagation();
				event.currentTarget.setPointerCapture(event.pointerId);
				setDragging(true);
			}}
			onPointerMove={(event) => {
				if (dragging) {
					event.stopPropagation();
					toSplit(event.clientX, event.currentTarget);
				}
			}}
			onPointerUp={(event) => {
				event.stopPropagation();
				setDragging(false);
			}}
			onKeyDown={(event) => {
				const steps: Record<string, number> = { ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 };
				if (event.key in steps) {
					onSplit(Math.min(1, Math.max(0, split + steps[event.key])));
				} else if (event.key === 'Home') {
					onSplit(0);
				} else if (event.key === 'End') {
					onSplit(1);
				} else {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
			}}
		/>
	);
}

