// The names, hints and key of the large editor of the app's text field (src/ui/ExpandableTextarea.tsx): one place for
// the view, the unit tests and the e2e suite.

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
