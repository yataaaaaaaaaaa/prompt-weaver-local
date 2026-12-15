// The Story section's detail panel ('Scene details'): the selected scene in the shared DetailPanel frame (its title as
// the heading, Close / Escape back to its card) with, top to bottom, its picture and variants (SceneIllustration), its
// title and text (saved when the edit is done), its flow notes (beat, shot, setting, mood: plan the story, never part
// of the prompt), its prompt (ScenePromptFields), then Duplicate and Delete. With nothing selected it says what to do.
// Thin view over the story store; the drafts of the fields are the only local state. The text and the flow notes are
// the app's text field (src/ui/ExpandableTextarea.tsx: they grow with their text; a flow note is one line that wraps).
import { Field, Input, makeStyles, tokens } from '@fluentui/react-components';
import type { ScenePatch } from '../../api/types';
import { BookOpenRegular, CursorClickRegular } from '@fluentui/react-icons';
import type { Scene, Story } from '../../api/types';
import { selectSelectedScene, selectSelectedStory, useStoryStore } from '../../stores/storyStore';
import { DetailPanel } from '../../ui/DetailPanel';
import { EmptyState } from '../../ui/EmptyState';
import { ExpandableTextarea } from '../../ui/ExpandableTextarea';
import { PaneSection } from '../../ui/PaneLayout';
import { DeleteSceneButton, DuplicateSceneButton } from './SceneActions';
import { SceneIllustration } from './SceneIllustration';
import { ScenePromptFields } from './ScenePromptFields';
import { STORY_LABELS } from './storyLabels';
import { useCommitField } from './useCommitField';

const useStyles = makeStyles({
	footer: {
		display: 'flex',
		gap: tokens.spacingHorizontalS,
	},
});

type FlowField = 'beat' | 'shot' | 'setting' | 'mood';

const FLOW_FIELDS: readonly { field: FlowField; label: string; placeholder: string }[] = [
	{ field: 'beat', label: STORY_LABELS.beat, placeholder: 'What happens, and why it matters' },
	{ field: 'shot', label: STORY_LABELS.shot, placeholder: 'e.g. wide shot, low angle' },
	{ field: 'setting', label: STORY_LABELS.setting, placeholder: 'Place and time' },
	{ field: 'mood', label: STORY_LABELS.mood, placeholder: 'e.g. quiet hope' },
];

function FlowNote({ story, scene, field, label, placeholder }: { story: Story; scene: Scene; field: FlowField; label: string; placeholder: string }): JSX.Element {
	const updateScene = useStoryStore((state) => state.updateScene);
	const props = useCommitField(scene[field], (draft) => {
		const next = draft.trim();
		if (next === scene[field]) {
			return false; // nothing to save: the field shows the saved text again
		}
		const patch: ScenePatch = { [field]: next };
		void updateScene(story.id, scene.id, patch);
		return true;
	});
	return (
		<Field label={label}>
			<ExpandableTextarea {...props} label={label} multiline={false} minRows={1} maxRows={6} placeholder={placeholder} />
		</Field>
	);
}

function SceneEditor({ story, scene }: { story: Story; scene: Scene }): JSX.Element {
	const styles = useStyles();
	const updateScene = useStoryStore((state) => state.updateScene);
	const title = useCommitField(scene.title, (draft) => {
		const next = draft.trim();
		if (!next) {
			return false;
		}
		void updateScene(story.id, scene.id, { title: next });
		return true;
	});
	const text = useCommitField(
		scene.text,
		(draft) => {
			void updateScene(story.id, scene.id, { text: draft });
		},
		{ multiline: true },
	);
	return (
		<>
			<SceneIllustration storyId={story.id} scene={scene} />
			<PaneSection title="Text">
				<Field label={STORY_LABELS.sceneTitle}>
					<Input {...title} />
				</Field>
				<Field label={STORY_LABELS.sceneText}>
					<ExpandableTextarea {...text} label={STORY_LABELS.sceneText} minRows={6} maxRows={20} placeholder="What happens in this scene?" />
				</Field>
			</PaneSection>
			<PaneSection title={STORY_LABELS.flow}>
				{FLOW_FIELDS.map((item) => (
					<FlowNote key={item.field} story={story} scene={scene} {...item} />
				))}
			</PaneSection>
			<PaneSection title="Prompt">
				<ScenePromptFields story={story} scene={scene} />
			</PaneSection>
			<PaneSection title="Scene">
				<div className={styles.footer}>
					<DuplicateSceneButton storyId={story.id} scene={scene} size="medium" labeled />
					<DeleteSceneButton storyId={story.id} scene={scene} size="medium" labeled />
				</div>
			</PaneSection>
		</>
	);
}

export function SceneDetail(): JSX.Element {
	const story = useStoryStore(selectSelectedStory);
	const scene = useStoryStore(selectSelectedScene);
	const selectScene = useStoryStore((state) => state.selectScene);
	if (!story) {
		return (
			<EmptyState icon={BookOpenRegular} title="No story selected" size="small" />
		);
	}
	if (!scene) {
		return (
			<EmptyState
				icon={CursorClickRegular}
				title={story.scenes.length > 0 ? 'Select a scene to edit it' : 'Add a scene to start the story'}
				size="small"
			/>
		);
	}
	return (
		<DetailPanel itemKey={scene.id} title={scene.title} onClose={() => selectScene(null)}>
			<SceneEditor key={scene.id} story={story} scene={scene} />
		</DetailPanel>
	);
}
