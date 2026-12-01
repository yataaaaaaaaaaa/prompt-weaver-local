// The tool palette of the Edit section ('Edit tools'): one radio button per operation (Outpaint, Inpaint, Expression,
// Pose, Angle, Variation, Upscale), named by the tool, with what it does in its tooltip. Arrow keys move between them
// (a Fluent toolbar). A tool whose required model is not on disk still opens (its settings say what to install).
// Thin view over the edit store.
import { makeStyles, Toolbar, ToolbarRadioButton, ToolbarRadioGroup, tokens, Tooltip } from '@fluentui/react-components';
import {
	ArrowExpand20Regular,
	ArrowRepeatAll20Regular,
	CameraSwitch20Regular,
	EmojiLaugh20Regular,
	PaintBrush20Regular,
	PersonWalking20Regular,
	ResizeImage20Regular,
	type FluentIcon,
} from '@fluentui/react-icons';
import type { EditOperation } from '../../api/types';
import { EDIT_OPERATION_DESCRIPTIONS, EDIT_OPERATIONS } from '../../domain/edits';
import { useEditStore } from '../../stores/editStore';
import { EDIT_LABELS, toolLabel } from './editLabels';

/** The icon of every tool (exhaustive). */
export const TOOL_ICONS: Readonly<Record<EditOperation, FluentIcon>> = {
	outpaint: ArrowExpand20Regular,
	inpaint: PaintBrush20Regular,
	expression: EmojiLaugh20Regular,
	pose: PersonWalking20Regular,
	angle: CameraSwitch20Regular,
	variation: ArrowRepeatAll20Regular,
	upscale: ResizeImage20Regular,
};

const useStyles = makeStyles({
	toolbar: {
		flexWrap: 'wrap',
		rowGap: tokens.spacingVerticalXXS,
		minWidth: 0,
		padding: 0,
	},
});

export function EditToolPalette({ disabled }: { disabled: boolean }): JSX.Element {
	const styles = useStyles();
	const tool = useEditStore((state) => state.tool);
	const setTool = useEditStore((state) => state.setTool);
	return (
		<Toolbar
			aria-label={EDIT_LABELS.tools}
			className={styles.toolbar}
			checkedValues={{ tool: [tool] }}
			onCheckedValueChange={(_event, data) => {
				const next = data.checkedItems[0] as EditOperation | undefined;
				if (data.name === 'tool' && next) {
					setTool(next);
				}
			}}
		>
			<ToolbarRadioGroup>
				{EDIT_OPERATIONS.map((operation) => {
					const Icon = TOOL_ICONS[operation];
					return (
						<Tooltip key={operation} content={EDIT_OPERATION_DESCRIPTIONS[operation]} relationship="description">
							<ToolbarRadioButton appearance="subtle" name="tool" value={operation} icon={<Icon />} disabled={disabled}>
								{toolLabel(operation)}
							</ToolbarRadioButton>
						</Tooltip>
					);
				})}
			</ToolbarRadioGroup>
		</Toolbar>
	);
}
