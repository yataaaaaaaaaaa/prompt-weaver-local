// Click-to-edit text (category name, activation text, sub-prompt text). The one inline editor of the app:
// display = a subtle Fluent Button showing the text; edit = the app's text field (src/ui/ExpandableTextarea.tsx: it
// grows with the text from minRows to maxRows lines, and Alt+Enter or its Expand button opens the large editor on the
// draft) where Enter commits, Shift+Enter inserts a newline, Escape cancels and leaving the field commits (the large
// editor is part of the field: going there and back keeps the edit open).
// Pure view: the draft is ephemeral UI state; the owner store receives the committed text through onCommit.
// Its handle (ref) lets the card focus the text or open the editor (a revealed new category is named right away).
import { Button, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ExpandableTextarea } from '../../ui/ExpandableTextarea';

export type InlineEditableTextVariant = 'title' | 'body' | 'caption';

export type InlineEditableTextProps = {
	value: string;
	/** Called with the edited text when it differs from `value` (Enter or blur). */
	onCommit: (text: string) => void;
	/** What the text is ('Category name', 'Sub-prompt', ...): accessible name of the editor and the display. */
	label: string;
	/** Shown (subtle) when the value is empty. */
	placeholder: string;
	variant?: InlineEditableTextVariant;
	/** The editor's fewest and most lines (it grows with the text in between, then scrolls). */
	minRows?: number;
	maxRows?: number;
	/** Offers the large editor (not for a name). Default true. */
	expandable?: boolean;
	/** Extra classes of the display button (row state styling: src/ui/stateStyles.tsx text classes). */
	displayClassName?: string;
	/** Accessible description of the display button (e.g. the row's visual state label). */
	description?: string;
	/** Called when an edit session ends (committed or cancelled); `restoreFocus` is true when it ended from the keyboard
	 *  (Enter, Escape: the focus goes back to the display), false when the focus left. */
	onClose?: (restoreFocus: boolean) => void;
	/** Called with true when the editor opens and false when it closes (e.g. to move what would cover it). */
	onEditingChange?: (editing: boolean) => void;
};

export type InlineEditableTextHandle = {
	/** Focuses the display (or the open editor) without scrolling any container. */
	focus: () => void;
	/** Opens the editor, focused; `selectAll` selects the text so typing replaces it (else the caret goes to the end). */
	edit: (options?: { selectAll?: boolean }) => void;
};

const useStyles = makeStyles({
	// As wide as its text (up to the whole line): a short name leaves the end of its row to what sits over it.
	display: {
		width: 'auto',
		maxWidth: '100%',
		minWidth: 0,
		justifyContent: 'flex-start',
		textAlign: 'start',
		whiteSpace: 'pre-wrap',
		overflowWrap: 'anywhere',
		paddingTop: tokens.spacingVerticalXS,
		paddingBottom: tokens.spacingVerticalXS,
		paddingLeft: tokens.spacingHorizontalS,
		paddingRight: tokens.spacingHorizontalS,
		fontWeight: tokens.fontWeightRegular,
	},
	// Typography of each variant, the same while displayed and while edited (the text does not jump on edit).
	title: {
		fontSize: tokens.fontSizeBase300,
		lineHeight: tokens.lineHeightBase300,
		fontWeight: tokens.fontWeightSemibold,
	},
	body: {
		fontSize: tokens.fontSizeBase300,
		lineHeight: tokens.lineHeightBase300,
	},
	caption: {
		fontSize: tokens.fontSizeBase200,
		lineHeight: tokens.lineHeightBase200,
	},
	captionDisplay: {
		color: tokens.colorNeutralForeground2,
	},
	placeholder: {
		color: tokens.colorNeutralForeground4,
		fontStyle: 'italic',
	},
	editor: {
		width: '100%',
	},
	// On the <textarea> itself (the element scrolled into view): its field border, its row and the list padding stay
	// visible around it.
	editorInput: {
		scrollMarginTop: tokens.spacingVerticalXL,
		scrollMarginBottom: tokens.spacingVerticalXL,
	},
});

export const InlineEditableText = forwardRef<InlineEditableTextHandle, InlineEditableTextProps>(function InlineEditableText(
	{ value, onCommit, label, placeholder, variant = 'body', minRows = 2, maxRows = 10, expandable = true, displayClassName, description, onClose, onEditingChange },
	ref,
): JSX.Element {
	const styles = useStyles();
	const [draft, setDraft] = useState<string | null>(null);
	const editorRef = useRef<HTMLTextAreaElement>(null);
	const displayRef = useRef<HTMLButtonElement>(null);
	/** True while an edit session is open: guards against a blur after Escape/Enter already closed it. */
	const sessionOpenRef = useRef(false);
	const restoreFocusRef = useRef(false);
	const selectAllRef = useRef(false);
	const editing = draft !== null;
	const editingChangeRef = useRef(onEditingChange);
	editingChangeRef.current = onEditingChange;

	useLayoutEffect(() => {
		editingChangeRef.current?.(editing);
	}, [editing]);

	useLayoutEffect(() => {
		if (editing) {
			const editor = editorRef.current;
			if (editor) {
				editor.focus({ preventScroll: true });
				if (selectAllRef.current) {
					editor.select();
				} else {
					editor.setSelectionRange(editor.value.length, editor.value.length);
				}
				selectAllRef.current = false;
				// The editor is taller than the text: keep all of it visible in its scrolling list.
				editor.scrollIntoView?.({ block: 'nearest' });
			}
		} else if (restoreFocusRef.current) {
			restoreFocusRef.current = false;
			displayRef.current?.focus({ preventScroll: true });
		}
	}, [editing]);

	function begin(selectAll = false): void {
		if (sessionOpenRef.current) {
			return;
		}
		sessionOpenRef.current = true;
		selectAllRef.current = selectAll;
		setDraft(value);
	}

	useImperativeHandle(ref, () => ({
		focus: () => (editorRef.current ?? displayRef.current)?.focus({ preventScroll: true }),
		edit: (options = {}) => begin(options.selectAll ?? false),
	}));

	function close(commit: boolean, restoreFocus: boolean): void {
		if (!sessionOpenRef.current) {
			return;
		}
		sessionOpenRef.current = false;
		restoreFocusRef.current = restoreFocus;
		const text = draft ?? value;
		setDraft(null);
		if (commit && text !== value) {
			onCommit(text);
		}
		onClose?.(restoreFocus);
	}

	function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			close(false, true);
			return;
		}
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			event.stopPropagation();
			close(true, true);
		}
	}

	if (editing) {
		return (
			<ExpandableTextarea
				ref={editorRef}
				className={styles.editor}
				textareaClassName={mergeClasses(styles[variant], styles.editorInput)}
				label={label}
				placeholder={placeholder}
				value={draft}
				minRows={minRows}
				maxRows={maxRows}
				expandable={expandable}
				onChange={(_event, data) => setDraft(data.value)}
				onKeyDown={handleKeyDown}
				onBlur={() => close(true, false)}
			/>
		);
	}

	return (
		<Button
			ref={displayRef}
			appearance="subtle"
			className={mergeClasses(
				styles.display,
				styles[variant],
				variant === 'caption' && styles.captionDisplay,
				value ? undefined : styles.placeholder,
				displayClassName,
			)}
			aria-label={`${label}: ${value || placeholder}`}
			aria-description={description}
			onClick={() => begin()}
		>
			{value || placeholder}
		</Button>
	);
});
