// THE multi-line text field of the app (sub-prompts, category names and activation texts, the bulk editor, prompts and
// negative prompts, tags, story notes, the co-writer's message): a Fluent Textarea that
// - grows with its text from `minRows` lines up to `maxRows` lines, then scrolls (CSS field-sizing: content between a
//   minimum and a maximum height counted in lines of its own line height), and takes the whole width it is given;
// - keeps its vertical grip: once dragged by hand, the height the user set wins and is no longer capped (the text stops
//   resizing the field);
// - opens a large editor on the same text (a Fluent Dialog, LargeTextEditor below): Alt+Enter in the field
//   (aria-keyshortcuts), or its Expand button over the top end corner, in a strip of the field kept for it (revealed
//   while the field is hovered or holds the focus: src/ui/HoverActions.tsx, scope 'field'; out of the tab order, so Tab
//   still leaves the field at once).
// The large editor edits the same value through the same onChange (the field follows every keystroke); Enter adds a
// line there. Ctrl+Enter or Done closes it, Escape or Cancel closes it and puts back the text it had when it opened;
// either way the focus goes back to the field, the caret (or the selection) where it was in the large editor.
// A `multiline={false}` field holds one line that wraps (tags, a logline, a flow note: what a text input held): a line
// break typed or pasted becomes a space, and Enter in its large editor is Done (Enter commits such a field inline).
// Keys and focus stay the caller's: every key but Alt+Enter reaches `onKeyDown` (the caller's Enter / Escape rules),
// and `onBlur` fires only when the focus leaves the field, its Expand button and its large editor, so opening the large
// editor never ends an inline edit. Pure view: the caller owns the value.
import {
	Button,
	Dialog,
	DialogActions,
	DialogBody,
	DialogContent,
	DialogSurface,
	DialogTitle,
	FieldContextProvider,
	makeStyles,
	mergeClasses,
	Textarea,
	tokens,
	Tooltip,
	useMergedRefs,
	type TextareaProps,
} from '@fluentui/react-components';
import { ArrowMaximizeRegular } from '@fluentui/react-icons';
import { forwardRef, useCallback, useEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';
import { HoverActions, revealHostProps } from './HoverActions';

/** The names and hints of the large editor (one place: the views, the tests and the README use them). */
export const LARGE_EDITOR_LABELS = {
	/** The Expand button of a field whose label is `label`. */
	open: (label: string) => `Open ${label} in a large editor`,
	tooltip: 'Large editor (Alt+Enter)',
	done: 'Done',
	doneHint: 'Done (Ctrl+Enter)',
	cancel: 'Cancel',
	cancelHint: 'Cancel: put the text back (Esc)',
} as const;

/** The key that opens the large editor from the field (aria-keyshortcuts syntax). */
export const LARGE_EDITOR_KEYS = 'Alt+Enter';

/** Alt+Enter alone (no Ctrl, Meta or Shift: AltGr and other shortcuts stay the caller's). */
function isOpenKey(event: KeyboardEvent): boolean {
	return event.key === 'Enter' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}

/** Ctrl+Enter (Cmd+Enter): Done in the large editor, as in the app's multi-line fields; any Enter in a one-line one. */
function isDoneKey(event: KeyboardEvent, multiline: boolean): boolean {
	return event.key === 'Enter' && !event.altKey && (!multiline || event.ctrlKey || event.metaKey);
}

/** The text of a one-line field: its line breaks become spaces (a text input drops them). */
function oneLine(text: string): string {
	return text.replace(/\r?\n/g, ' ');
}

/** The CSS variables of a field's minimum and maximum number of lines (set on its <textarea>). */
const MIN_ROWS_VARIABLE = '--text-min-rows';
const MAX_ROWS_VARIABLE = '--text-max-rows';

/** The height of `variable` lines of the field's own line height (1lh) plus the vertical padding of Fluent's medium
 *  Textarea (box-sizing: border-box). */
function linesHeight(variable: string): string {
	return `calc(var(${variable}) * 1lh + 2 * ${tokens.spacingVerticalSNudge})`;
}

/** The strip at the end of the field that holds the Expand button: a small icon button (24 px) and its margins. */
const EXPAND_STRIP = '28px';

const useStyles = makeStyles({
	root: {
		position: 'relative',
		display: 'flex',
		flexDirection: 'column',
		minWidth: 0,
	},
	field: {
		width: '100%',
		minWidth: 0,
	},
	text: {
		fieldSizing: 'content',
		width: '100%',
		minWidth: 0,
		minHeight: linesHeight(MIN_ROWS_VARIABLE),
		maxHeight: linesHeight(MAX_ROWS_VARIABLE),
	},
	// The text wraps before the strip of the Expand button (the field's fill goes on under it).
	expandable: {
		marginRight: EXPAND_STRIP,
	},
	handSized: {
		maxHeight: 'none',
	},
	// The large editor: wide, and a fixed tall text area (the dialog does not jump while typing).
	surface: {
		maxWidth: `min(1120px, calc(100vw - 2 * ${tokens.spacingHorizontalXXXL}))`,
	},
	largeField: {
		width: '100%',
	},
	largeText: {
		height: '62vh',
		minHeight: '160px',
		maxHeight: 'none',
	},
});

export type ExpandableTextareaProps = Omit<
	TextareaProps,
	'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'onFocus' | 'onKeyDown' | 'rows' | 'resize' | 'textarea' | 'size' | 'style'
> & {
	value: string;
	/** Every change of the text: typed in the field or in its large editor, or the text Cancel puts back. */
	onChange: (event: unknown, data: { value: string }) => void;
	/** What the text is ('Negative prompt', 'Sub-prompt'): the field's accessible name (a Fluent Field's label wins),
	 *  the large editor's title and the name of its Expand button. */
	label: string;
	/** The fewest lines shown (the field's height when empty or short). Default 3. */
	minRows?: number;
	/** The most lines the field grows to before it scrolls. Default 12. */
	maxRows?: number;
	/** Offers the large editor (Expand button, Alt+Enter). Default true. */
	expandable?: boolean;
	/** False: one line that wraps (line breaks become spaces; Enter is Done in the large editor). Default true. */
	multiline?: boolean;
	/** Extra classes of the <textarea> (e.g. the typography of an inline editor). */
	textareaClassName?: string;
	onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
	onFocus?: (event: FocusEvent<HTMLTextAreaElement>) => void;
	/** The focus left the field, its Expand button and its large editor. */
	onBlur?: (event: FocusEvent<HTMLElement>) => void;
};

/** Where the large editor is: closed, open, or closed with the focus on its way back to the field. */
type LargePhase = 'closed' | 'open' | 'returning';

export const ExpandableTextarea = forwardRef<HTMLTextAreaElement, ExpandableTextareaProps>(function ExpandableTextarea(
	{ value, onChange, label, minRows = 3, maxRows = 12, expandable = true, multiline = true, className, textareaClassName, onKeyDown, onFocus, onBlur, ...rest },
	ref,
) {
	const styles = useStyles();
	const change = (event: unknown, data: { value: string }) => onChange(event, multiline ? data : { value: oneLine(data.value) });
	const rootRef = useRef<HTMLDivElement>(null);
	const textareaRef = useRef<HTMLTextAreaElement>(null);
	const mergedRef = useMergedRefs(ref, textareaRef);
	const largeTextRef = useRef<HTMLTextAreaElement | null>(null);
	const [handSized, setHandSized] = useState(false);
	const [largeOpen, setLargeOpen] = useState(false);
	const phaseRef = useRef<LargePhase>('closed');
	/** The text when the large editor opened (Cancel puts it back). */
	const openedWithRef = useRef('');
	/** The caret or selection carried from the field into the large editor and back. */
	const selectionRef = useRef<[number, number]>([0, 0]);

	// A height set by hand (the grip writes the <textarea>'s inline height) is not capped by maxRows any more.
	useEffect(() => {
		const textarea = textareaRef.current;
		if (!textarea || handSized || typeof MutationObserver === 'undefined') {
			return undefined;
		}
		const observer = new MutationObserver(() => {
			if (textarea.style.height) {
				setHandSized(true);
			}
		});
		observer.observe(textarea, { attributes: true, attributeFilter: ['style'] });
		return () => observer.disconnect();
	}, [handSized]);

	// After the large editor closed (and its exit animation removed it), the focus goes back to the field, unless it
	// already did.
	useEffect(() => {
		if (largeOpen || phaseRef.current !== 'returning') {
			return undefined;
		}
		let frame = 0;
		const settle = () => {
			if (largeTextRef.current?.isConnected) {
				frame = requestAnimationFrame(settle);
				return;
			}
			if (phaseRef.current === 'returning') {
				textareaRef.current?.focus({ preventScroll: true });
			}
		};
		frame = requestAnimationFrame(settle);
		return () => cancelAnimationFrame(frame);
	}, [largeOpen]);

	function openLarge(): void {
		const textarea = textareaRef.current;
		if (!textarea || phaseRef.current === 'open') {
			return;
		}
		phaseRef.current = 'open';
		openedWithRef.current = value;
		if (textarea.ownerDocument.activeElement === textarea) {
			selectionRef.current = [textarea.selectionStart, textarea.selectionEnd];
		} else {
			// Opened from the Expand button of a field not being edited: the caret at the end of the text, and the field
			// holds the focus while the large editor is open (its caller's edit is under way).
			selectionRef.current = [value.length, value.length];
			textarea.focus({ preventScroll: true });
		}
		setLargeOpen(true);
	}

	function closeLarge(keep: boolean): void {
		if (phaseRef.current !== 'open') {
			return;
		}
		const large = largeTextRef.current;
		if (keep && large) {
			selectionRef.current = [large.selectionStart, large.selectionEnd];
		}
		if (!keep && value !== openedWithRef.current) {
			onChange(null, { value: openedWithRef.current });
		}
		phaseRef.current = 'returning';
		setLargeOpen(false);
	}

	const attachLargeText = useCallback((element: HTMLTextAreaElement | null) => {
		largeTextRef.current = element;
		if (element) {
			const [start, end] = selectionRef.current;
			element.setSelectionRange(start, end);
		}
	}, []);

	function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
		if (expandable && isOpenKey(event)) {
			event.preventDefault();
			event.stopPropagation();
			openLarge();
			return;
		}
		onKeyDown?.(event);
	}

	function handleFocus(event: FocusEvent<HTMLTextAreaElement>): void {
		if (phaseRef.current === 'returning') {
			phaseRef.current = 'closed';
			const [start, end] = selectionRef.current;
			event.currentTarget.setSelectionRange(start, end);
		}
		onFocus?.(event);
	}

	function handleBlur(event: FocusEvent<HTMLElement>): void {
		const next = event.relatedTarget;
		const staysInside = next instanceof Node && rootRef.current?.contains(next) === true;
		if (phaseRef.current === 'closed' && !staysInside) {
			onBlur?.(event);
		}
	}

	const rows = { [MIN_ROWS_VARIABLE]: minRows, [MAX_ROWS_VARIABLE]: Math.max(minRows, maxRows) } as CSSProperties;

	return (
		<div ref={rootRef} className={mergeClasses(styles.root, className)} {...(expandable ? revealHostProps('field') : {})}>
			<Textarea
				{...rest}
				ref={mergedRef}
				className={styles.field}
				textarea={{
					className: mergeClasses(styles.text, expandable && styles.expandable, handSized && styles.handSized, textareaClassName),
					style: rows,
				}}
				aria-label={label}
				aria-keyshortcuts={expandable ? LARGE_EDITOR_KEYS : undefined}
				rows={minRows}
				resize="vertical"
				value={value}
				onChange={change}
				onKeyDown={handleKeyDown}
				onFocus={handleFocus}
				onBlur={handleBlur}
			/>
			{expandable ? (
				<HoverActions scope="field" overlay={{ top: tokens.spacingVerticalXS, end: tokens.spacingHorizontalXXS }}>
					<Tooltip content={LARGE_EDITOR_LABELS.tooltip} relationship="description">
						<Button
							appearance="subtle"
							size="small"
							icon={<ArrowMaximizeRegular />}
							aria-label={LARGE_EDITOR_LABELS.open(label)}
							aria-haspopup="dialog"
							aria-keyshortcuts={LARGE_EDITOR_KEYS}
							// Out of the tab order (Tab leaves the field at once; Alt+Enter is the keyboard path), and a click
							// leaves the focus where it is.
							tabIndex={-1}
							onMouseDown={(event) => event.preventDefault()}
							onClick={openLarge}
							onBlur={handleBlur}
						/>
					</Tooltip>
				</HoverActions>
			) : null}
			{expandable ? (
				<LargeTextEditor
					open={largeOpen}
					label={label}
					value={value}
					placeholder={rest.placeholder}
					multiline={multiline}
					textRef={attachLargeText}
					onChange={change}
					onClose={closeLarge}
				/>
			) : null}
		</div>
	);
});

type LargeTextEditorProps = {
	open: boolean;
	label: string;
	value: string;
	placeholder?: string;
	multiline: boolean;
	textRef: (element: HTMLTextAreaElement | null) => void;
	onChange: (event: unknown, data: { value: string }) => void;
	/** Closes it: `keep` false puts the text back (Escape, Cancel). */
	onClose: (keep: boolean) => void;
};

/** The large editor of a field: its label as the title, a tall text area over most of the window, Cancel and Done. A
 *  click outside keeps the text, like leaving an inline field. */
function LargeTextEditor({ open, label, value, placeholder, multiline, textRef, onChange, onClose }: LargeTextEditorProps): JSX.Element {
	const styles = useStyles();
	return (
		// Not the control of the Fluent Field the field may sit in (that Field labels the field, not this one).
		<FieldContextProvider value={undefined}>
			<Dialog
				open={open}
				onOpenChange={(_event, data) => {
					if (!data.open) {
						onClose(data.type !== 'escapeKeyDown');
					}
				}}
			>
				{/* Its keys stay its own: they never reach the field's ancestors (React events bubble through portals). */}
				<DialogSurface className={styles.surface} onKeyDown={(event) => event.stopPropagation()}>
					<DialogBody>
						<DialogTitle>{label}</DialogTitle>
						<DialogContent>
							<Textarea
								ref={textRef}
								className={styles.largeField}
								textarea={{ className: styles.largeText }}
								size="large"
								resize="none"
								aria-label={label}
								placeholder={placeholder}
								value={value}
								onChange={onChange}
								onKeyDown={(event) => {
									if (isDoneKey(event, multiline)) {
										event.preventDefault();
										onClose(true);
									}
								}}
							/>
						</DialogContent>
						<DialogActions>
							<Tooltip content={LARGE_EDITOR_LABELS.cancelHint} relationship="description">
								<Button aria-keyshortcuts="Escape" onClick={() => onClose(false)}>
									{LARGE_EDITOR_LABELS.cancel}
								</Button>
							</Tooltip>
							<Tooltip content={LARGE_EDITOR_LABELS.doneHint} relationship="description">
								<Button appearance="primary" aria-keyshortcuts="Control+Enter" onClick={() => onClose(true)}>
									{LARGE_EDITOR_LABELS.done}
								</Button>
							</Tooltip>
						</DialogActions>
					</DialogBody>
				</DialogSurface>
			</Dialog>
		</FieldContextProvider>
	);
}
