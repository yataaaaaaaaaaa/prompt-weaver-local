// Bulk editor of a category's sub-prompts (entries separated by '\n|\n', the format of useBulkText).
// Ctrl/Cmd+Enter or leaving the field applies the text through applyBulkText; Escape cancels. The field is the app's
// text field (src/ui/ExpandableTextarea.tsx): it grows with the text (the card grows with it while the editor is open)
// and Alt+Enter or its Expand button opens the large editor on the draft.
import { Field, makeStyles, tokens } from '@fluentui/react-components';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { CategoryKey } from '../../domain/categories';
import { useBulkText, useCategoriesStore } from '../../stores/categoriesStore';
import { ExpandableTextarea } from '../../ui/ExpandableTextarea';

/** The label of the bulk editor (its field and its large editor). */
const BULK_LABEL = 'All sub-prompts';

const useStyles = makeStyles({
	root: {
		paddingTop: tokens.spacingVerticalS,
		paddingBottom: tokens.spacingVerticalS,
		paddingLeft: tokens.spacingHorizontalS,
		paddingRight: tokens.spacingHorizontalS,
	},
});

export type BulkSubPromptEditorProps = {
	categoryKey: CategoryKey;
	onClose: () => void;
};

export function BulkSubPromptEditor({ categoryKey, onClose }: BulkSubPromptEditorProps): JSX.Element {
	const styles = useStyles();
	const bulkText = useBulkText(categoryKey);
	const applyBulkText = useCategoriesStore((state) => state.applyBulkText);
	// Seeded once when the editor opens; later store changes do not overwrite the draft.
	const [initialText] = useState(bulkText);
	const [draft, setDraft] = useState(bulkText);
	const closedRef = useRef(false);
	const textareaRef = useRef<HTMLTextAreaElement>(null);

	useLayoutEffect(() => {
		textareaRef.current?.focus();
	}, []);

	function close(commit: boolean): void {
		if (closedRef.current) {
			return;
		}
		closedRef.current = true;
		if (commit && draft !== initialText) {
			applyBulkText(categoryKey, draft);
		}
		onClose();
	}

	function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			close(false);
			return;
		}
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			event.stopPropagation();
			close(true);
		}
	}

	return (
		<div className={styles.root}>
			<Field label={BULK_LABEL} hint="Separate sub-prompts with a line containing only '|'. Ctrl+Enter applies, Escape cancels.">
				<ExpandableTextarea
					ref={textareaRef}
					label={BULK_LABEL}
					minRows={8}
					maxRows={18}
					value={draft}
					onChange={(_event, data) => setDraft(data.value)}
					onKeyDown={handleKeyDown}
					onBlur={() => close(true)}
				/>
			</Field>
		</div>
	);
}
