// The toolbar of the canvas ('Canvas tools'): zoom out / in / fit, then for the mask tools the brush and the eraser
// (B / E), the brush size and Clear mask, Undo / Redo of the canvas (mask strokes, skeleton moves; Ctrl+Z / Ctrl+Y)
// and the before / after comparison of a version with the one it was made from. Quiet icon buttons with tooltips;
// thin view over the edit store and the canvas view.
import { Caption1, makeStyles, Slider, Toolbar, ToolbarButton, ToolbarDivider, ToolbarRadioButton, ToolbarRadioGroup, ToolbarToggleButton, tokens, Tooltip } from '@fluentui/react-components';
import {
	ArrowRedo20Regular,
	ArrowUndo20Regular,
	Delete20Regular,
	Eraser20Regular,
	ImageSplit20Regular,
	PaintBrush20Regular,
	ZoomFit20Regular,
	ZoomIn20Regular,
	ZoomOut20Regular,
} from '@fluentui/react-icons';
import { BRUSH_RADIUS, ZOOM, zoomView } from '../../domain/editCanvas';
import { EDIT_CANVAS_MODES } from '../../domain/edits';
import { selectCanRedo, selectCanUndo, useEditStore } from '../../stores/editStore';
import { useActionClasses } from '../../ui/stateStyles';
import type { CanvasViewControls } from './EditCanvas';
import { EDIT_LABELS } from './editLabels';

const COMPARE = { name: 'view', value: 'compare' } as const;

const useStyles = makeStyles({
	toolbar: {
		flexWrap: 'wrap',
		rowGap: tokens.spacingVerticalXXS,
		minWidth: 0,
	},
	size: {
		display: 'flex',
		alignItems: 'center',
		flexShrink: 0,
		gap: tokens.spacingHorizontalXS,
		paddingLeft: tokens.spacingHorizontalS,
		paddingRight: tokens.spacingHorizontalS,
	},
	slider: {
		width: '128px',
		minWidth: '128px',
	},
	value: {
		minWidth: '3.5em',
		color: tokens.colorNeutralForeground3,
		fontVariantNumeric: 'tabular-nums',
	},
	end: {
		marginLeft: 'auto',
	},
});

function IconButton({ label, hint, icon, disabled, onClick, className }: { label: string; hint?: string; icon: JSX.Element; disabled?: boolean; onClick: () => void; className?: string }): JSX.Element {
	return (
		<Tooltip content={hint ?? label} relationship={hint ? 'description' : 'inaccessible'}>
			<ToolbarButton aria-label={label} appearance="subtle" icon={icon} disabled={disabled} onClick={onClick} className={className} />
		</Tooltip>
	);
}

export function CanvasControls({ controls, viewport }: { controls: CanvasViewControls; viewport: { width: number; height: number } | null }): JSX.Element {
	const styles = useStyles();
	const actions = useActionClasses();
	const tool = useEditStore((state) => state.tool);
	const brush = useEditStore((state) => state.brush);
	const hasStrokes = useEditStore((state) => state.mask.done.length > 0);
	const canUndo = useEditStore(selectCanUndo);
	const canRedo = useEditStore(selectCanRedo);
	const compare = useEditStore((state) => state.compare);
	const canCompare = useEditStore((state) => state.session?.beforeId != null);
	const setEraser = useEditStore((state) => state.setEraser);
	const setBrushRadius = useEditStore((state) => state.setBrushRadius);
	const clearMask = useEditStore((state) => state.clearMask);
	const undo = useEditStore((state) => state.undo);
	const redo = useEditStore((state) => state.redo);
	const setCompare = useEditStore((state) => state.setCompare);
	const { view, setView, fitToView } = controls;
	const mode = EDIT_CANVAS_MODES[tool];
	const paints = mode === 'mask' || mode === 'face';
	const zoom = (factor: number) => {
		if (view && viewport) {
			setView(zoomView(view, factor, { x: viewport.width / 2, y: viewport.height / 2 }));
		}
	};

	return (
		<Toolbar
			aria-label={EDIT_LABELS.canvasControls}
			size="small"
			className={styles.toolbar}
			checkedValues={{ brush: [brush.erase ? 'eraser' : 'brush'], [COMPARE.name]: compare ? [COMPARE.value] : [] }}
			onCheckedValueChange={(_event, data) => {
				if (data.name === 'brush') {
					setEraser(data.checkedItems.includes('eraser'));
				} else if (data.name === COMPARE.name) {
					setCompare(data.checkedItems.includes(COMPARE.value));
				}
			}}
		>
			<IconButton label={EDIT_LABELS.zoomOut} hint="Zoom out (-)" icon={<ZoomOut20Regular />} disabled={!view || view.scale <= ZOOM.min} onClick={() => zoom(1 / ZOOM.step)} />
			<IconButton label={EDIT_LABELS.zoomIn} hint="Zoom in (+)" icon={<ZoomIn20Regular />} disabled={!view || view.scale >= ZOOM.max} onClick={() => zoom(ZOOM.step)} />
			<IconButton label={EDIT_LABELS.fit} hint="Fit to view (0)" icon={<ZoomFit20Regular />} disabled={!view} onClick={fitToView} />
			<Caption1 className={styles.value} aria-label="Zoom">
				{view ? `${Math.round(view.scale * 100)}%` : ''}
			</Caption1>
			{paints ? (
				<>
					<ToolbarDivider />
					<ToolbarRadioGroup aria-label="Brush or eraser">
						<Tooltip content="Brush: paint the area to repaint (B)" relationship="description">
							<ToolbarRadioButton aria-label={EDIT_LABELS.brush} appearance="subtle" name="brush" value="brush" icon={<PaintBrush20Regular />} />
						</Tooltip>
						<Tooltip content="Eraser: take an area out of the mask (E)" relationship="description">
							<ToolbarRadioButton aria-label={EDIT_LABELS.eraser} appearance="subtle" name="brush" value="eraser" icon={<Eraser20Regular />} />
						</Tooltip>
					</ToolbarRadioGroup>
					<div className={styles.size}>
						<Slider
							className={styles.slider}
							size="small"
							min={BRUSH_RADIUS.min}
							max={BRUSH_RADIUS.max}
							step={1}
							value={brush.radius}
							aria-label={EDIT_LABELS.brushSize}
							aria-valuetext={`${brush.radius} pixels`}
							onChange={(_event, data) => setBrushRadius(data.value)}
						/>
						<Caption1 className={styles.value} aria-hidden>
							{brush.radius} px
						</Caption1>
					</div>
					<IconButton
						label={EDIT_LABELS.clearMask}
						hint="Clear the mask"
						icon={<Delete20Regular />}
						disabled={!hasStrokes}
						onClick={clearMask}
						className={actions.subtle.warning}
					/>
				</>
			) : null}
			{paints || mode === 'pose' ? (
				<>
					<ToolbarDivider />
					<IconButton label={EDIT_LABELS.undo} hint="Undo (Ctrl+Z)" icon={<ArrowUndo20Regular />} disabled={!canUndo} onClick={undo} />
					<IconButton label={EDIT_LABELS.redo} hint="Redo (Ctrl+Y)" icon={<ArrowRedo20Regular />} disabled={!canRedo} onClick={redo} />
				</>
			) : null}
			<div className={styles.end}>
				<Tooltip content={canCompare ? 'Compare with the version it was made from' : 'Only edited versions have a version before them'} relationship="description">
					<ToolbarToggleButton
						aria-label={EDIT_LABELS.compare}
						appearance="subtle"
						icon={<ImageSplit20Regular />}
						name={COMPARE.name}
						value={COMPARE.value}
						disabled={!canCompare}
					/>
				</Tooltip>
			</div>
		</Toolbar>
	);
}
