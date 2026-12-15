// The settings of the edit ('Edit settings', the detail panel): the tool's name and what it does, its simple preset
// (Outpaint: the sides and how far, or an aspect ratio; Inpaint: the strength; Expression: the face and an expression;
// Pose: the skeleton's figures; Angle: a camera view; Variation: how much changes; Upscale: the factor), what it uses
// (EditNeeds), the prompt (prefilled from the source), the advanced drawer (strength, mask feathering, identity, the
// ControlNet scale, steps, CFG, seed, negative prompt), and the sticky actions: Generate edit (Ctrl+G) with the progress
// and Cancel, and why it cannot run yet. Thin view over the edit and generation stores.
import {
	Accordion,
	AccordionHeader,
	AccordionItem,
	AccordionPanel,
	Body1,
	Button,
	Caption1,
	Dropdown,
	Field,
	makeStyles,
	Option,
	Radio,
	RadioGroup,
	Slider,
	SpinButton,
	Switch,
	Tab,
	TabList,
	tokens,
	Tooltip,
	Spinner,
} from '@fluentui/react-components';
import { AddRegular, ArrowResetRegular, DismissRegular, PersonWalkingRegular, ScanPersonRegular, SparkleRegular } from '@fluentui/react-icons';
import { forwardRef, type CSSProperties, type ReactNode } from 'react';
import { EDIT_DEFAULTS } from '../../api/defaults.gen';
import {
	ASPECT_RATIOS,
	defaultSeedChoice,
	EDIT_OPERATION_DESCRIPTIONS,
	EDIT_OPERATION_LABELS,
	EXPRESSION_PRESETS,
	OUTPAINT_AMOUNTS,
	OUTPAINT_SIDES,
	outpaintPadding,
	paddedSize,
	VIEW_PRESETS,
	type OutpaintSide,
	type TagPreset,
} from '../../domain/edits';
import { formatWeight } from '../../domain/text';
import { selectEditBlocker, selectOperationSupport, useEditStore } from '../../stores/editStore';
import { useGenerationStore } from '../../stores/generationStore';
import { space, surfaces } from '../../ui/design';
import { ExpandableTextarea } from '../../ui/ExpandableTextarea';
import { GroupHeader } from '../../ui/GroupHeader';
import { labelWithInfo } from '../../ui/InfoTip';
import { withShortcut } from '../../ui/keyboard';
import { StatusLine } from '../../ui/StatusLine';
import { useActionClasses } from '../../ui/stateStyles';
import { useTextStyles } from '../../ui/Surface';
import { GenerationProgress } from '../generation/GenerationProgress';
import { EditNeeds } from './EditNeeds';
import { EDIT_LABELS, faceName } from './editLabels';
import { TOOL_ICONS } from './EditToolPalette';

const SIDE_LABELS: Readonly<Record<OutpaintSide, string>> = { left: 'Left', top: 'Top', right: 'Right', bottom: 'Bottom' };
const UPSCALE_FACTORS = [1.25, 1.5, 2] as const;

const useStyles = makeStyles({
	root: {
		display: 'flex',
		flexDirection: 'column',
		minHeight: '100%',
	},
	body: {
		display: 'flex',
		flexDirection: 'column',
		gap: space.groupGap,
		flex: '1 0 auto',
		padding: `${space.paneInsetY} ${space.paneInsetX}`,
		minWidth: 0,
	},
	heading: {
		display: 'flex',
		alignItems: 'center',
		gap: tokens.spacingHorizontalS,
	},
	group: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalM,
		minWidth: 0,
	},
	row: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: tokens.spacingHorizontalS,
	},
	chips: {
		display: 'flex',
		flexWrap: 'wrap',
		gap: tokens.spacingHorizontalXS,
	},
	sides: {
		display: 'grid',
		gridTemplateColumns: 'repeat(3, auto)',
		gridTemplateAreas: '". top ." "left size right" ". bottom ."',
		justifyContent: 'start',
		alignItems: 'center',
		gap: tokens.spacingHorizontalXS,
	},
	sliderRow: {
		display: 'flex',
		alignItems: 'center',
		gap: tokens.spacingHorizontalS,
		minWidth: 0,
	},
	slider: {
		flex: '1 1 auto',
		minWidth: 0,
	},
	value: {
		flexShrink: 0,
		minWidth: '3em',
		fontVariantNumeric: 'tabular-nums',
	},
	meta: {
		color: tokens.colorNeutralForeground3,
	},
	numbers: {
		display: 'grid',
		gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
		gap: tokens.spacingHorizontalM,
	},
	// Sticks to the bottom of the panel (which scrolls).
	actions: {
		position: 'sticky',
		bottom: 0,
		zIndex: 1,
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalS,
		padding: `${tokens.spacingVerticalM} ${space.paneInsetX}`,
		backgroundColor: surfaces.layer,
		backdropFilter: 'blur(12px)',
	},
	buttons: {
		display: 'flex',
		alignItems: 'center',
		gap: tokens.spacingHorizontalS,
	},
	blocker: {
		color: tokens.colorNeutralForeground3,
	},
});

function SliderField({
	label,
	info,
	min,
	max,
	step,
	value,
	onChange,
	format = formatWeight,
}: {
	label: string;
	info?: string;
	min: number;
	max: number;
	step: number;
	value: number;
	onChange: (value: number) => void;
	format?: (value: number) => string;
}): JSX.Element {
	const styles = useStyles();
	const text = format(value);
	return (
		<Field label={info ? labelWithInfo(label, info) : label}>
			{(fieldProps) => (
				<div className={styles.sliderRow}>
					<Slider
						{...fieldProps}
						className={styles.slider}
						min={min}
						max={max}
						step={step}
						value={value}
						aria-valuetext={text}
						onChange={(_event, data) => onChange(data.value)}
					/>
					<Body1 className={styles.value} aria-hidden>
						{text}
					</Body1>
				</div>
			)}
		</Field>
	);
}

const STRENGTH_INFO = 'How much of the picture is repainted: low keeps it close to the source, 1 paints the area anew.';

/** A choice shown as a button: pressed, it is the brand primary (the selection); otherwise a quiet calm button (no
 *  frame). Pressed state for assistive technology (aria-pressed). Forwards its ref (tooltips anchor on it). */
type ChoiceButtonProps = { pressed: boolean; onClick: () => void; children: ReactNode; shape?: 'circular'; style?: CSSProperties };

const ChoiceButton = forwardRef<HTMLButtonElement, ChoiceButtonProps>(function ChoiceButton({ pressed, onClick, children, shape, style }, ref) {
	return (
		<Button ref={ref} size="small" shape={shape} style={style} appearance={pressed ? 'primary' : 'secondary'} aria-pressed={pressed} onClick={onClick}>
			{children}
		</Button>
	);
});

function PresetChips({ label, presets, selected, onSelect }: { label: string; presets: readonly TagPreset[]; selected: string | null; onSelect: (id: string | null) => void }): JSX.Element {
	const styles = useStyles();
	return (
		<div className={styles.group}>
			<Body1 id={`edit-presets-${label}`}>{label}</Body1>
			<div className={styles.chips} role="group" aria-labelledby={`edit-presets-${label}`}>
				{presets.map((preset) => {
					const checked = preset.id === selected;
					return (
						<Tooltip key={preset.id} content={preset.tags.join(', ')} relationship="description">
							<ChoiceButton shape="circular" pressed={checked} onClick={() => onSelect(checked ? null : preset.id)}>
								{preset.label}
							</ChoiceButton>
						</Tooltip>
					);
				})}
			</div>
		</div>
	);
}

function OutpaintSettings(): JSX.Element {
	const styles = useStyles();
	const draft = useEditStore((state) => state.drafts.outpaint);
	const size = useEditStore((state) => state.session?.size ?? { width: 1, height: 1 });
	const setDraft = useEditStore((state) => state.setDraft);
	const result = paddedSize(size, outpaintPadding(size, draft));
	return (
		<div className={styles.group}>
			<TabList size="small" aria-label="Extend by" selectedValue={draft.mode} onTabSelect={(_event, data) => setDraft('outpaint', { mode: data.value === 'aspect' ? 'aspect' : 'sides' })}>
				<Tab value="sides">Sides</Tab>
				<Tab value="aspect">Aspect ratio</Tab>
			</TabList>
			{draft.mode === 'sides' ? (
				<>
					<div className={styles.sides} role="group" aria-label="Sides to extend">
						{OUTPAINT_SIDES.map((side) => (
							<ChoiceButton
								key={side}
								style={{ gridArea: side }}
								pressed={draft.sides[side]}
								onClick={() => setDraft('outpaint', { sides: { ...draft.sides, [side]: !draft.sides[side] } })}
							>
								{SIDE_LABELS[side]}
							</ChoiceButton>
						))}
						<Caption1 className={styles.meta} style={{ gridArea: 'size', textAlign: 'center' }} aria-live="polite">
							{result.width} × {result.height}
						</Caption1>
					</div>
					<Field label="How far">
						<Dropdown
							value={OUTPAINT_AMOUNTS.find((amount) => amount.value === draft.amount)?.label ?? ''}
							selectedOptions={[String(draft.amount)]}
							onOptionSelect={(_event, data) => data.optionValue && setDraft('outpaint', { amount: Number(data.optionValue) })}
						>
							{OUTPAINT_AMOUNTS.map((amount) => (
								<Option key={amount.value} value={String(amount.value)} text={amount.label}>
									{`${amount.label} (${Math.round(amount.value * 100)}% of the side)`}
								</Option>
							))}
						</Dropdown>
					</Field>
				</>
			) : (
				<Field label="Aspect ratio" hint={`${result.width} × ${result.height}, the picture centered`}>
					<Dropdown
						value={ASPECT_RATIOS.find((ratio) => ratio.id === draft.aspect)?.label ?? ''}
						selectedOptions={[draft.aspect]}
						onOptionSelect={(_event, data) => data.optionValue && setDraft('outpaint', { aspect: data.optionValue })}
					>
						{ASPECT_RATIOS.map((ratio) => (
							<Option key={ratio.id} value={ratio.id}>
								{ratio.label}
							</Option>
						))}
					</Dropdown>
				</Field>
			)}
		</div>
	);
}

function InpaintSettings(): JSX.Element {
	const draft = useEditStore((state) => state.drafts.inpaint);
	const setDraft = useEditStore((state) => state.setDraft);
	const hasMask = useEditStore((state) => state.mask.done.some((stroke) => !stroke.erase));
	return (
		<>
			{hasMask ? null : <StatusLine intent="info">Paint the area to repaint on the picture, then describe it in the prompt.</StatusLine>}
			<SliderField label={EDIT_LABELS.strength} info={STRENGTH_INFO} min={0.1} max={1} step={0.05} value={draft.strength} onChange={(strength) => setDraft('inpaint', { strength })} />
		</>
	);
}

function ExpressionSettings(): JSX.Element {
	const styles = useStyles();
	const draft = useEditStore((state) => state.drafts.expression);
	const faces = useEditStore((state) => state.faces);
	const faceIndex = useEditStore((state) => state.faceIndex);
	const detectorReady = useEditStore((state) => selectOperationSupport('expression')(state)?.needs.find((need) => need.purpose === 'face_detector')?.ready ?? false);
	const detectFaces = useEditStore((state) => state.detectFaces);
	const selectFace = useEditStore((state) => state.selectFace);
	const setExpressionPreset = useEditStore((state) => state.setExpressionPreset);
	const setDraft = useEditStore((state) => state.setDraft);
	const status =
		faces.status === 'detecting'
			? 'Looking for the face…'
			: faces.status === 'failed'
				? `The face could not be found: ${faces.error ?? ''}`
				: faces.status === 'ready'
					? faces.items.length === 0
						? 'No face found: paint the face with the brush.'
						: faces.items.length === 1
							? 'Face found.'
							: `${faces.items.length} faces found: pick one.`
					: detectorReady
						? null
						: 'Install the face detector, or paint the face with the brush.';
	return (
		<>
			<div className={styles.group}>
				<div className={styles.row}>
					<Button
						size="small"
						icon={faces.status === 'detecting' ? <Spinner size="extra-tiny" /> : <ScanPersonRegular />}
						disabled={!detectorReady || faces.status === 'detecting'}
						onClick={() => void detectFaces()}
					>
						{EDIT_LABELS.findFace}
					</Button>
					{faces.items.length > 1
						? faces.items.map((_face, index) => (
								<ChoiceButton key={index} pressed={faceIndex === index} onClick={() => selectFace(faceIndex === index ? null : index)}>
									{faceName(index)}
								</ChoiceButton>
							))
						: null}
				</div>
				{status ? <Caption1 className={styles.meta}>{status}</Caption1> : null}
			</div>
			<PresetChips label={EDIT_LABELS.expressions} presets={EXPRESSION_PRESETS} selected={draft.preset} onSelect={setExpressionPreset} />
			<SliderField label={EDIT_LABELS.strength} info={STRENGTH_INFO} min={0.1} max={1} step={0.05} value={draft.strength} onChange={(strength) => setDraft('expression', { strength })} />
		</>
	);
}

function PoseSettings(): JSX.Element {
	const styles = useStyles();
	const figures = useEditStore((state) => state.figures);
	const detection = useEditStore((state) => state.poseDetection);
	const estimatorReady = useEditStore((state) => selectOperationSupport('pose')(state)?.needs.find((need) => need.purpose === 'pose_estimator')?.ready ?? false);
	const detectPose = useEditStore((state) => state.detectPose);
	const addFigure = useEditStore((state) => state.addFigure);
	const resetPose = useEditStore((state) => state.resetPose);
	const status =
		detection.status === 'detecting'
			? 'Finding the pose…'
			: detection.status === 'failed'
				? `The pose could not be found: ${detection.error ?? ''}`
				: figures && figures.length
					? 'Drag the joints to the new pose (or focus one and use the arrow keys).'
					: detection.status === 'ready'
						? 'No person found: add a figure and pose it.'
						: estimatorReady
							? null
							: 'Install the pose estimator, or add a figure and pose it by hand.';
	return (
		<div className={styles.group}>
			<div className={styles.row}>
				<Button
					size="small"
					icon={detection.status === 'detecting' ? <Spinner size="extra-tiny" /> : <PersonWalkingRegular />}
					disabled={!estimatorReady || detection.status === 'detecting'}
					onClick={() => void detectPose()}
				>
					{EDIT_LABELS.detectPose}
				</Button>
				<Button size="small" appearance="subtle" icon={<AddRegular />} onClick={addFigure}>
					{EDIT_LABELS.addFigure}
				</Button>
				<Button size="small" appearance="subtle" icon={<ArrowResetRegular />} disabled={!figures} onClick={resetPose}>
					{EDIT_LABELS.resetPose}
				</Button>
			</div>
			{status ? <Caption1 className={styles.meta}>{status}</Caption1> : null}
		</div>
	);
}

function AngleSettings(): JSX.Element {
	const draft = useEditStore((state) => state.drafts.angle);
	const setViewPreset = useEditStore((state) => state.setViewPreset);
	return <PresetChips label={EDIT_LABELS.views} presets={VIEW_PRESETS} selected={draft.preset} onSelect={setViewPreset} />;
}

function VariationSettings(): JSX.Element {
	const draft = useEditStore((state) => state.drafts.variation);
	const setDraft = useEditStore((state) => state.setDraft);
	return (
		<SliderField
			label="How much changes"
			info="The strength of the variation: low keeps the picture, high changes its details and composition."
			min={0.1}
			max={1}
			step={0.05}
			value={draft.strength}
			onChange={(strength) => setDraft('variation', { strength })}
		/>
	);
}

function UpscaleSettings(): JSX.Element {
	const styles = useStyles();
	const draft = useEditStore((state) => state.drafts.upscale);
	const size = useEditStore((state) => state.session?.size ?? null);
	const setDraft = useEditStore((state) => state.setDraft);
	return (
		<div className={styles.group}>
			<div className={styles.chips} role="group" aria-label="Upscale by">
				{UPSCALE_FACTORS.map((factor) => (
					<ChoiceButton key={factor} pressed={draft.scale === factor} onClick={() => setDraft('upscale', { scale: factor })}>
						{`${factor}×`}
					</ChoiceButton>
				))}
			</div>
			{size ? (
				<Caption1 className={styles.meta}>
					{Math.round(size.width * draft.scale)} × {Math.round(size.height * draft.scale)}
				</Caption1>
			) : null}
			<SliderField
				label="Added detail"
				info="The strength of the pass over the enlarged picture: low only sharpens, high redraws details."
				min={0.1}
				max={0.7}
				step={0.05}
				value={draft.strength}
				onChange={(strength) => setDraft('upscale', { strength })}
			/>
		</div>
	);
}

const TOOL_SETTINGS = {
	outpaint: OutpaintSettings,
	inpaint: InpaintSettings,
	expression: ExpressionSettings,
	pose: PoseSettings,
	angle: AngleSettings,
	variation: VariationSettings,
	upscale: UpscaleSettings,
} as const;

function IdentityFields({ tool }: { tool: 'expression' | 'pose' | 'angle' }): JSX.Element {
	const draft = useEditStore((state) => state.drafts[tool]);
	const setDraft = useEditStore((state) => state.setDraft);
	return (
		<>
			<Switch
				label={labelWithInfo('Keep the identity', 'The picture itself guides the result through the IP-Adapter, so the character keeps its face and look.')}
				checked={draft.identity}
				onChange={(_event, data) => setDraft(tool, { identity: data.checked })}
			/>
			{draft.identity ? (
				<SliderField label="Identity strength" min={0} max={1} step={0.05} value={draft.identityStrength} onChange={(identityStrength) => setDraft(tool, { identityStrength })} />
			) : null}
		</>
	);
}

function AdvancedSettings(): JSX.Element {
	const styles = useStyles();
	const tool = useEditStore((state) => state.tool);
	const drafts = useEditStore((state) => state.drafts);
	const negativePrompt = useEditStore((state) => state.negativePrompt);
	const steps = useEditStore((state) => state.steps);
	const guidanceScale = useEditStore((state) => state.guidanceScale);
	const seedChoice = useEditStore((state) => state.seedChoice ?? defaultSeedChoice(state.tool));
	const sourceSeed = useEditStore((state) => state.session?.record.seed ?? null);
	const setDraft = useEditStore((state) => state.setDraft);
	const setNegativePrompt = useEditStore((state) => state.setNegativePrompt);
	const setSteps = useEditStore((state) => state.setSteps);
	const setGuidanceScale = useEditStore((state) => state.setGuidanceScale);
	const setSeedChoice = useEditStore((state) => state.setSeedChoice);
	const resetPrompt = useEditStore((state) => state.resetPrompt);
	const fields: ReactNode[] = [];
	if (tool === 'outpaint') {
		fields.push(
			<SliderField key="strength" label={EDIT_LABELS.strength} info={STRENGTH_INFO} min={0.3} max={1} step={0.05} value={drafts.outpaint.strength} onChange={(strength) => setDraft('outpaint', { strength })} />,
		);
	}
	if (tool === 'inpaint') {
		fields.push(
			<Switch
				key="focus"
				label={labelWithInfo('Focus on the area', 'Repaint only the box around the mask, at the full resolution: more detail for small areas (hands, a face). Describe only that area in the prompt.')}
				checked={drafts.inpaint.focusRegion}
				onChange={(_event, data) => setDraft('inpaint', { focusRegion: data.checked })}
			/>,
			<SliderField key="feather" label="Edge softness" min={0} max={EDIT_DEFAULTS.max_mask_feather} step={2} value={drafts.inpaint.feather} format={(value) => `${value} px`} onChange={(feather) => setDraft('inpaint', { feather })} />,
		);
	}
	if (tool === 'expression') {
		fields.push(
			<SliderField key="feather" label="Edge softness" min={0} max={EDIT_DEFAULTS.max_mask_feather} step={2} value={drafts.expression.feather} format={(value) => `${value} px`} onChange={(feather) => setDraft('expression', { feather })} />,
		);
	}
	if (tool === 'pose') {
		fields.push(
			<SliderField
				key="control"
				label="Pose guidance"
				info="How strictly the picture follows the skeleton (ControlNet scale)."
				min={0}
				max={1.5}
				step={0.05}
				value={drafts.pose.controlScale}
				onChange={(controlScale) => setDraft('pose', { controlScale })}
			/>,
			<SliderField key="strength" label={EDIT_LABELS.strength} info="1 draws the new pose from scratch; lower starts from the picture." min={0.3} max={1} step={0.05} value={drafts.pose.strength} onChange={(strength) => setDraft('pose', { strength })} />,
		);
	}
	if (tool === 'angle') {
		fields.push(
			<SliderField key="strength" label={EDIT_LABELS.strength} info="1 draws the new view from scratch; lower starts from the picture." min={0.3} max={1} step={0.05} value={drafts.angle.strength} onChange={(strength) => setDraft('angle', { strength })} />,
		);
	}
	if (tool === 'expression' || tool === 'pose' || tool === 'angle') {
		fields.push(<IdentityFields key="identity" tool={tool} />);
	}
	return (
		<Accordion collapsible>
			<AccordionItem value="advanced">
				<AccordionHeader as="h3" size="small">
					{EDIT_LABELS.advanced}
				</AccordionHeader>
				<AccordionPanel>
					<div className={styles.group}>
						{fields}
						<div className={styles.numbers}>
							<Field label="Steps">
								<SpinButton min={1} max={150} value={steps} onChange={(_event, data) => setSteps(Math.max(1, Math.round(data.value ?? Number(data.displayValue) ?? steps)))} />
							</Field>
							<Field label="CFG">
								<SpinButton
									min={0}
									max={30}
									step={0.5}
									value={guidanceScale}
									onChange={(_event, data) => setGuidanceScale(Math.max(0, data.value ?? Number(data.displayValue) ?? guidanceScale))}
								/>
							</Field>
						</div>
						<RadioGroup aria-label="Seed" value={seedChoice} onChange={(_event, data) => setSeedChoice(data.value as 'source' | 'random')}>
							<Radio value="source" label={sourceSeed === null ? 'Same seed as the picture' : `Same seed as the picture (${sourceSeed})`} />
							<Radio value="random" label="A new seed" />
						</RadioGroup>
						<Field label={EDIT_LABELS.negativePrompt}>
							<ExpandableTextarea
								label={EDIT_LABELS.negativePrompt}
								minRows={2}
								maxRows={10}
								value={negativePrompt}
								onChange={(_event, data) => setNegativePrompt(data.value)}
							/>
						</Field>
						<div>
							<Button size="small" appearance="subtle" icon={<ArrowResetRegular />} onClick={resetPrompt}>
								Use the picture's prompt and settings again
							</Button>
						</div>
					</div>
				</AccordionPanel>
			</AccordionItem>
		</Accordion>
	);
}

function EditActions(): JSX.Element {
	const styles = useStyles();
	const actions = useActionClasses();
	const blocker = useEditStore(selectEditBlocker);
	const running = useEditStore((state) => state.running);
	const busy = useGenerationStore((state) => state.generating);
	const generate = useEditStore((state) => state.generate);
	const cancel = useEditStore((state) => state.cancel);
	const disabled = blocker !== null || busy;
	return (
		<div className={styles.actions}>
			<div className={styles.buttons}>
				<Button appearance="primary" icon={<SparkleRegular />} disabled={disabled} onClick={() => void generate()} aria-keyshortcuts="Control+G">
					{EDIT_LABELS.generate}
				</Button>
				{running ? (
					<Tooltip content="Cancel the edit" relationship="description">
						<Button appearance="subtle" className={actions.subtle.warning} icon={<DismissRegular />} onClick={() => void cancel()}>
							Cancel
						</Button>
					</Tooltip>
				) : null}
			</div>
			{running ? <GenerationProgress /> : blocker && !busy ? <Caption1 className={styles.blocker}>{blocker}</Caption1> : <Caption1 className={styles.blocker}>{withShortcut('Ready', 'generate')}</Caption1>}
		</div>
	);
}

export function EditPanel(): JSX.Element {
	const styles = useStyles();
	const text = useTextStyles();
	const tool = useEditStore((state) => state.tool);
	const prompt = useEditStore((state) => state.prompt);
	const setPrompt = useEditStore((state) => state.setPrompt);
	const Settings = TOOL_SETTINGS[tool];
	const Icon = TOOL_ICONS[tool];
	return (
		<div className={styles.root}>
			<div className={styles.body}>
				<div className={styles.group}>
					<div className={styles.heading}>
						<Icon aria-hidden />
						<h2 className={text.paneTitle} id="edit-tool-title">
							{EDIT_OPERATION_LABELS[tool]}
						</h2>
					</div>
					<Caption1 className={styles.meta}>{EDIT_OPERATION_DESCRIPTIONS[tool]}</Caption1>
					<Settings />
				</div>
				<EditNeeds />
				<div className={styles.group}>
					<GroupHeader title={EDIT_LABELS.prompt} info="Prefilled from the picture. The presets put their tags in it; edit it freely." />
					<ExpandableTextarea label={EDIT_LABELS.prompt} minRows={5} maxRows={16} value={prompt} onChange={(_event, data) => setPrompt(data.value)} />
				</div>
				<AdvancedSettings />
			</div>
			<EditActions />
		</div>
	);
}
