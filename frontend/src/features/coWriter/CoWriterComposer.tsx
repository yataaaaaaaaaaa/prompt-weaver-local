// The co-writer's message box: Enter sends (Ctrl+Enter too), Shift+Enter starts a new line (Send's tooltip says so); while Codex answers, Send
// becomes Stop (amber: it stops the answer and what it started, e.g. a scene generation) and the next message can
// already be typed. The draft lives in the co-writer store (it survives a collapsed dock or another story). The box is
// the app's text field (src/ui/ExpandableTextarea.tsx: it grows with the message, Alt+Enter opens the large editor).
import { Button, makeStyles, mergeClasses, Spinner, tokens, Tooltip } from '@fluentui/react-components';
import { SendRegular, StopRegular } from '@fluentui/react-icons';
import { useMemo, type KeyboardEvent } from 'react';
import { conversationKey } from '../../domain/coWriter';
import { selectConversation, useCodexStore } from '../../stores/codexStore';
import { ExpandableTextarea } from '../../ui/ExpandableTextarea';
import { useActionClasses } from '../../ui/stateStyles';
import { CO_WRITER_LABELS } from './coWriterLabels';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalS,
		padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalL} ${tokens.spacingVerticalL}`,
	},
	actions: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: tokens.spacingHorizontalS,
		minHeight: '32px',
	},
	send: {
		marginLeft: 'auto',
	},
});

export function CoWriterComposer({ storyId }: { storyId: string | null }): JSX.Element {
	const styles = useStyles();
	const actions = useActionClasses();
	const key = conversationKey(storyId);
	const draft = useCodexStore((state) => state.drafts[key] ?? '');
	const sending = useCodexStore((state) => state.sending[key] === true);
	const running = useCodexStore(useMemo(() => selectConversation(storyId), [storyId]))?.running ?? false;
	const setDraft = useCodexStore((state) => state.setDraft);
	const send = useCodexStore((state) => state.send);
	const stop = useCodexStore((state) => state.stop);
	const canSend = draft.trim() !== '' && !sending && !running;

	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.nativeEvent.isComposing) {
			return;
		}
		event.preventDefault();
		if (canSend) {
			void send(storyId, draft);
		}
	};

	return (
		<div className={styles.root}>
			<ExpandableTextarea
				label={CO_WRITER_LABELS.message}
				placeholder="Ask Codex to write, revise or illustrate the story…"
				value={draft}
				minRows={3}
				maxRows={8}
				onChange={(_event, data) => setDraft(storyId, data.value)}
				onKeyDown={onKeyDown}
			/>
			<div className={styles.actions}>
				{running ? <Spinner size="extra-tiny" label={CO_WRITER_LABELS.working} labelPosition="after" /> : null}
				{running ? (
					<Button className={mergeClasses(styles.send, actions.filled.warning)} icon={<StopRegular />} onClick={() => void stop(storyId)}>
						{CO_WRITER_LABELS.stop}
					</Button>
				) : (
					<Tooltip content="Enter sends · Shift+Enter: a new line" relationship="description">
						<Button className={styles.send} appearance="primary" icon={<SendRegular />} disabled={!canSend} onClick={() => void send(storyId, draft)}>
							{CO_WRITER_LABELS.send}
						</Button>
					</Tooltip>
				)}
			</div>
		</div>
	);
}
