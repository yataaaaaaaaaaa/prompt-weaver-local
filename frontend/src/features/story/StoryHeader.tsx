// The settings of the selected story, above its scenes: its title (saved when the edit is done; a blank title is
// refused), its characters (CastPicker: applied to every scene that does not name its own), its flow (the logline,
// and in a disclosure the synopsis and the style and tone notes: they plan the story, never part of a prompt), how far
// and Delete story (red, after a confirmation; its outputs are kept; over the settings' top end corner, revealed while
// they are hovered or focused; how far the story is illustrated is in the list of stories). A calm card surface. Thin
// view over the story store; the disclosure's open state is local. The flow notes are the app's text field
// (src/ui/ExpandableTextarea.tsx: they grow with their text; the logline is one line that wraps).
import {
	Accordion,
	AccordionHeader,
	AccordionItem,
	AccordionPanel,
	Button,
	Field,
	Input,
	makeStyles,
	mergeClasses,
	tokens,
	Tooltip,
	useRestoreFocusTarget,
} from '@fluentui/react-components';
import { DeleteRegular } from '@fluentui/react-icons';
import { useState } from 'react';
import type { Story, StoryPatch } from '../../api/types';
import { useStoryStore } from '../../stores/storyStore';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { ExpandableTextarea } from '../../ui/ExpandableTextarea';
import { useActionClasses } from '../../ui/stateStyles';
import { CastPicker } from './CastPicker';
import { STORY_LABELS } from './storyLabels';
import { useCommitField } from './useCommitField';
import { HoverActions, revealHostProps } from '../../ui/HoverActions';
import { useSurfaceStyles } from '../../ui/Surface';

const useStyles = makeStyles({
	root: {
		position: 'relative',
		display: 'flex',
		flexWrap: 'wrap',
		alignItems: 'flex-start',
		columnGap: tokens.spacingHorizontalL,
		rowGap: tokens.spacingVerticalM,
		padding: `${tokens.spacingVerticalL} ${tokens.spacingHorizontalL}`,
		marginBottom: tokens.spacingVerticalL,
	},
	field: {
		flex: '1 1 240px',
		minWidth: 0,
	},
	wide: {
		flexBasis: '100%',
		minWidth: 0,
	},
	flowPanel: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalS,
		paddingBottom: tokens.spacingVerticalS,
	},
});

type FlowNote = 'logline' | 'synopsis' | 'style_notes';

/** Commit-field props of one flow note of the story (saved trimmed when the edit is done). */
function useFlowNote(story: Story, field: FlowNote, multiline = false) {
	const updateStory = useStoryStore((state) => state.updateStory);
	return useCommitField(
		story[field],
		(draft) => {
			const next = draft.trim();
			if (next === story[field]) {
				return false; // nothing to save: the field shows the saved text again
			}
			const patch: StoryPatch = { [field]: next };
			void updateStory(story.id, patch);
			return true;
		},
		{ multiline },
	);
}

function StoryFlow({ story }: { story: Story }): JSX.Element {
	const styles = useStyles();
	const logline = useFlowNote(story, 'logline');
	const synopsis = useFlowNote(story, 'synopsis', true);
	const styleNotes = useFlowNote(story, 'style_notes', true);
	const filled = [story.synopsis, story.style_notes].filter((note) => note.trim()).length;
	return (
		<>
			<Field label={STORY_LABELS.logline} className={styles.wide}>
				<ExpandableTextarea {...logline} label={STORY_LABELS.logline} multiline={false} minRows={1} maxRows={4} placeholder="The story in one sentence" />
			</Field>
			<Accordion collapsible className={styles.wide}>
				<AccordionItem value="flow">
					<AccordionHeader size="small">
						{STORY_LABELS.storyFlow}
						{filled > 0 ? ` (${filled} of 2)` : ''}
					</AccordionHeader>
					<AccordionPanel className={styles.flowPanel}>
						<Field label={STORY_LABELS.synopsis}>
							<ExpandableTextarea {...synopsis} label={STORY_LABELS.synopsis} minRows={3} maxRows={12} placeholder="What happens in the story" />
						</Field>
						<Field label={STORY_LABELS.styleNotes}>
							<ExpandableTextarea
								{...styleNotes}
								label={STORY_LABELS.styleNotes}
								minRows={3}
								maxRows={12}
								placeholder="e.g. soft watercolor, warm light, for children"
							/>
						</Field>
					</AccordionPanel>
				</AccordionItem>
			</Accordion>
		</>
	);
}

function DeleteStoryButton({ story }: { story: Story }): JSX.Element {
	const actions = useActionClasses();
	const deleteStory = useStoryStore((state) => state.deleteStory);
	const [confirming, setConfirming] = useState(false);
	const restoreFocusTarget = useRestoreFocusTarget();
	return (
		<>
			<HoverActions scope="card" overlay={{ top: tokens.spacingVerticalS, end: tokens.spacingHorizontalS }}>
				<Tooltip content={STORY_LABELS.deleteStory} relationship="label">
					<Button
						appearance="subtle"
						className={actions.subtle.danger}
						icon={<DeleteRegular />}
						aria-label={STORY_LABELS.deleteStory}
						onClick={() => setConfirming(true)}
						{...restoreFocusTarget}
					/>
				</Tooltip>
			</HoverActions>
			<ConfirmDialog
				open={confirming}
				title={`Delete story '${story.title}'?`}
				confirmLabel="Delete"
				onConfirm={() => {
					setConfirming(false);
					void deleteStory(story.id);
				}}
				onDismiss={() => setConfirming(false)}
			>
				Its scenes and their texts are deleted. The pictures stay in your outputs.
			</ConfirmDialog>
		</>
	);
}

export function StoryHeader({ story }: { story: Story }): JSX.Element {
	const styles = useStyles();
	const surface = useSurfaceStyles();
	const updateStory = useStoryStore((state) => state.updateStory);
	const title = useCommitField(story.title, (draft) => {
		const next = draft.trim();
		if (!next) {
			return false;
		}
		void updateStory(story.id, { title: next });
		return true;
	});
	return (
		<section className={mergeClasses(surface.card, styles.root)} aria-label={`${story.title} settings`} {...revealHostProps('card')}>
			<Field label={STORY_LABELS.storyTitle} className={styles.field}>
				<Input {...title} />
			</Field>
			<div className={styles.field}>
				<CastPicker
					label={STORY_LABELS.storyCharacters}
					selectedIds={story.character_ids}
					onChange={(ids) => void updateStory(story.id, { character_ids: ids })}
					info="In every scene without its own characters (none: the active character)"
				/>
			</div>
			<StoryFlow story={story} />
			<DeleteStoryButton story={story} />
		</section>
	);
}
