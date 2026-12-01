// The calm look of Fluent's controls, applied once for the whole app through FluentProvider's custom style hooks
// (src/app/AppProviders.tsx), so views keep using plain Fluent components:
//
// - Text fields, search boxes, text areas, spin buttons, dropdowns and comboboxes (the default 'outline' appearance):
//   a soft fill (surfaces.control) instead of a box, keeping the accessible bottom stroke (the field's boundary, 3:1)
//   and Fluent's focus underline. Invalid and disabled fields keep Fluent's look (the red box of an invalid field is a
//   cue to keep).
// - Secondary buttons: a soft fill instead of an outline (Windows 11 standard buttons). Buttons that show a semantic
//   state (data-visual-state, src/ui/stateStyles.tsx) and disabled buttons keep their own borders.
// - Message bars in the panes (a search error, an install failure, a reference support warning): their intent's tint
//   without a frame. Toasts (data-toast, src/shell/NotificationsHost.tsx) keep theirs: they float over the app.
//
// A custom style hook runs after the component's own styles: its classes are merged last. Each override uses the same
// selector keys as Fluent's style rules it replaces (copied from the component's styles), so mergeClasses replaces
// those rules instead of competing with them.
import { makeStyles, mergeClasses, type GriffelStyle } from '@fluentui/react-components';
import { surfaces } from './design';

const TRANSPARENT = 'transparent';

/** Top, end and start border colors transparent: the bottom stroke stays. */
const sidesTransparent: GriffelStyle = {
	borderTopColor: TRANSPARENT,
	borderRightColor: TRANSPARENT,
	borderLeftColor: TRANSPARENT,
};

const useInputStyles = makeStyles({
	root: {
		backgroundColor: surfaces.control,
		...sidesTransparent,
		':hover': { ...sidesTransparent, backgroundColor: surfaces.controlHover },
		':active,:focus-within': { ...sidesTransparent, backgroundColor: surfaces.controlFocus },
	},
});

const useTextareaStyles = makeStyles({
	root: {
		backgroundColor: surfaces.control,
		...sidesTransparent,
		':hover': { ...sidesTransparent, backgroundColor: surfaces.controlHover },
		':active': { ...sidesTransparent },
		':focus-within': { ...sidesTransparent, backgroundColor: surfaces.controlFocus },
	},
});

const useSpinButtonStyles = makeStyles({
	root: {
		backgroundColor: surfaces.control,
		'::before': { ...sidesTransparent },
		':hover::before': { ...sidesTransparent },
		':hover': { backgroundColor: surfaces.controlHover },
		':active,:focus-within': { '::before': { ...sidesTransparent }, backgroundColor: surfaces.controlFocus },
	},
});

const usePickerStyles = makeStyles({
	root: {
		backgroundColor: surfaces.control,
		...sidesTransparent,
		'&:hover': { ...sidesTransparent, backgroundColor: surfaces.controlHover },
		'&:active': { ...sidesTransparent },
		'&:focus-within': { ...sidesTransparent, backgroundColor: surfaces.controlFocus },
	},
});

const useButtonStyles = makeStyles({
	secondary: {
		backgroundColor: surfaces.control,
		borderTopColor: TRANSPARENT,
		borderRightColor: TRANSPARENT,
		borderBottomColor: TRANSPARENT,
		borderLeftColor: TRANSPARENT,
		':hover': {
			backgroundColor: surfaces.controlHover,
			borderTopColor: TRANSPARENT,
			borderRightColor: TRANSPARENT,
			borderBottomColor: TRANSPARENT,
			borderLeftColor: TRANSPARENT,
		},
	},
});

const useMessageBarStyles = makeStyles({
	inline: {
		borderTopColor: TRANSPARENT,
		borderRightColor: TRANSPARENT,
		borderBottomColor: TRANSPARENT,
		borderLeftColor: TRANSPARENT,
	},
});

/** Marks a message bar that floats over the app (a toast): it keeps its frame. */
export const TOAST_ATTRIBUTE = 'data-toast';

type Slot = { className?: string; disabled?: boolean } & Record<string, unknown>;

type FieldState = {
	appearance?: string;
	disabled?: boolean;
	root: Slot;
	input?: Slot;
	textarea?: Slot;
	button?: Slot;
};

/** A field whose look is the default outline, enabled and valid. */
function isCalmField(state: FieldState): boolean {
	const control = state.input ?? state.textarea ?? state.button ?? state.root;
	const invalid = `${control['aria-invalid'] ?? state.root['aria-invalid'] ?? ''}` === 'true';
	const disabled = Boolean(state.disabled ?? control.disabled ?? state.root.disabled);
	return (state.appearance ?? 'outline') === 'outline' && !invalid && !disabled;
}

function fieldHook(useStyles: () => { root: string }): (state: unknown) => void {
	return (state) => {
		// Hooks run unconditionally (rules of hooks); the classes apply to calm fields only.
		const styles = useStyles();
		const field = state as FieldState;
		if (isCalmField(field)) {
			field.root.className = mergeClasses(field.root.className, styles.root);
		}
	};
}

type ButtonState = {
	appearance?: string;
	disabled?: boolean;
	disabledFocusable?: boolean;
	root: Slot;
};

function useCalmButtonStyles(state: unknown): void {
	const styles = useButtonStyles();
	const button = state as ButtonState;
	const plain = (button.appearance ?? 'secondary') === 'secondary' && !button.disabled && !button.disabledFocusable;
	if (plain && button.root['data-visual-state'] === undefined) {
		button.root.className = mergeClasses(button.root.className, styles.secondary);
	}
}

function useCalmMessageBarStyles(state: unknown): void {
	const styles = useMessageBarStyles();
	const bar = state as { root: Slot };
	if (bar.root[TOAST_ATTRIBUTE] === undefined) {
		bar.root.className = mergeClasses(bar.root.className, styles.inline);
	}
}

/** FluentProvider customStyleHooks_unstable: the calm look of the controls (see above). */
export const CALM_STYLE_HOOKS = {
	useInputStyles_unstable: fieldHook(useInputStyles),
	useSearchBoxStyles_unstable: fieldHook(useInputStyles),
	useTextareaStyles_unstable: fieldHook(useTextareaStyles),
	useSpinButtonStyles_unstable: fieldHook(useSpinButtonStyles),
	useDropdownStyles_unstable: fieldHook(usePickerStyles),
	useComboboxStyles_unstable: fieldHook(usePickerStyles),
	useButtonStyles_unstable: useCalmButtonStyles,
	useMenuButtonStyles_unstable: useCalmButtonStyles,
	useMessageBarStyles_unstable: useCalmMessageBarStyles,
};
