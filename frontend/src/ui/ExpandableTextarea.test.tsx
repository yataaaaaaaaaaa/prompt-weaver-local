// ExpandableTextarea (src/ui/ExpandableTextarea.tsx) inside the app's real providers: its name and size rules, the
// large editor (Alt+Enter or the Expand button; the same text, live; Ctrl+Enter / Done keeps it, Escape / Cancel puts
// it back; the focus and the caret come back to the field), the caller's keys and blur (Alt+Enter is never theirs,
// opening the large editor is never a blur), one-line fields, a Fluent Field around it, and a height set by hand. Its
// growth is layout: the real browser checks it (e2e/shell/textAreas.spec.ts).
import { Field } from '@fluentui/react-components';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { currentDialog, waitForDialogClose } from '../test/dialogs';
import { renderWithProviders } from '../test/render';
import { ExpandableTextarea, type ExpandableTextareaProps } from './ExpandableTextarea';
import { LARGE_EDITOR_KEYS, LARGE_EDITOR_LABELS } from './largeEditorLabels';

type HarnessProps = Partial<Omit<ExpandableTextareaProps, 'value'>> & { initial?: string; field?: boolean };

/** The keys (not the modifiers alone) a keydown handler saw, with Alt marked: ['Enter', 'Alt+Enter']. */
function keysSeen(handler: ReturnType<typeof vi.fn>): string[] {
	return handler.mock.calls
		.map(([event]) => event as KeyboardEvent)
		.filter((event) => !['Alt', 'Control', 'Shift', 'Meta'].includes(event.key))
		.map((event) => (event.altKey ? `Alt+${event.key}` : event.key));
}

/** The field over a value of its own, and a button to move the focus to. */
function Harness({ initial = '', field = false, onChange, ...props }: HarnessProps): JSX.Element {
	const [value, setValue] = useState(initial);
	const textArea = (
		<ExpandableTextarea
			label="Prompt"
			value={value}
			onChange={(event, data) => {
				setValue(data.value);
				onChange?.(event, data);
			}}
			{...props}
		/>
	);
	return (
		<>
			{field ? (
				<Field label="Prompt" hint="Comma-separated">
					{textArea}
				</Field>
			) : (
				textArea
			)}
			<button type="button">Elsewhere</button>
		</>
	);
}

function render(props: HarnessProps = {}) {
	const result = renderWithProviders(<Harness {...props} />);
	const field = screen.getByRole('textbox', { name: 'Prompt' }) as HTMLTextAreaElement;
	return { ...result, field };
}

/** The open large editor and its text area, found through the DOM and focused as a browser does (in jsdom, tabster
 *  soon hides a dialog that did not get the focus: src/test/dialogs.ts). */
async function largeEditor(): Promise<{ dialog: HTMLElement; text: HTMLTextAreaElement }> {
	const dialog = await waitFor(() => currentDialog());
	const text = dialog.querySelector('textarea') as HTMLTextAreaElement;
	act(() => text.focus());
	expect(dialog).toHaveAccessibleName('Prompt');
	expect(text).toHaveAccessibleName('Prompt');
	return { dialog, text };
}

async function waitForLargeEditorClosed(): Promise<void> {
	await waitForDialogClose();
}

describe('ExpandableTextarea', () => {
	it('is a text box named by its label, from minRows to maxRows lines, with its large editor key', () => {
		const { field } = render({ minRows: 2, maxRows: 9 });

		expect(field.tagName).toBe('TEXTAREA');
		expect(field).toHaveAttribute('rows', '2');
		expect(field.style.getPropertyValue('--text-min-rows')).toBe('2');
		expect(field.style.getPropertyValue('--text-max-rows')).toBe('9');
		expect(getComputedStyle(field).minHeight).toContain('var(--text-min-rows)');
		expect(getComputedStyle(field).maxHeight).toContain('var(--text-max-rows)');
		expect(field).toHaveAttribute('aria-keyshortcuts', LARGE_EDITOR_KEYS);
	});

	it('never gets fewer most lines than fewest lines', () => {
		const { field } = render({ minRows: 6, maxRows: 2 });
		expect(field.style.getPropertyValue('--text-max-rows')).toBe('6');
	});

	it('has an Expand button out of the tab order (Tab leaves the field at once)', async () => {
		const { field, user } = render();
		const expand = screen.getByRole('button', { name: LARGE_EDITOR_LABELS.open('Prompt') });
		expect(expand).toHaveAttribute('tabindex', '-1');
		expect(expand).toHaveAttribute('aria-haspopup', 'dialog');

		await user.click(field);
		await user.tab();
		expect(field).not.toHaveFocus();
		expect(expand).not.toHaveFocus();
	});

	it('opens the large editor with Alt+Enter on the same text, the caret where it was, and keeps Alt+Enter from the caller', async () => {
		const onKeyDown = vi.fn();
		const { field, user } = render({ initial: 'red hair, smile', onKeyDown });
		await user.click(field);
		act(() => field.setSelectionRange(4, 8));

		await user.keyboard('{Alt>}{Enter}{/Alt}');

		const { dialog, text } = await largeEditor();
		expect(dialog.querySelector('h2')).toHaveTextContent('Prompt');
		expect(text).toHaveValue('red hair, smile');
		expect([text.selectionStart, text.selectionEnd]).toEqual([4, 8]);
		expect(keysSeen(onKeyDown)).toEqual([]);

		// The large editor's keys are its own.
		await user.keyboard('{Enter}');
		expect(keysSeen(onKeyDown)).toEqual([]);
	});

	it('passes every other key to the caller', async () => {
		const onKeyDown = vi.fn();
		const { field, user } = render({ onKeyDown });
		await user.click(field);
		await user.keyboard('{Enter}{Escape}{Control>}{Enter}{/Control}');
		expect(keysSeen(onKeyDown)).toEqual(['Enter', 'Escape', 'Enter']);
		expect(document.querySelector('[role="dialog"]')).toBeNull();
	});

	it('edits the same value live; Ctrl+Enter closes it keeping the text and gives the focus and the caret back to the field', async () => {
		const onChange = vi.fn();
		const { field, user } = render({ initial: 'one', onChange });
		await user.click(field);
		await user.keyboard('{Alt>}{Enter}{/Alt}');
		const { text } = await largeEditor();

		await user.keyboard('{Enter}two');
		expect(field).toHaveValue('one\ntwo');
		expect(onChange).toHaveBeenLastCalledWith(expect.anything(), { value: 'one\ntwo' });
		act(() => text.setSelectionRange(1, 1));

		await user.keyboard('{Control>}{Enter}{/Control}');

		await waitForLargeEditorClosed();
		await waitFor(() => expect(field).toHaveFocus());
		expect(field).toHaveValue('one\ntwo');
		expect([field.selectionStart, field.selectionEnd]).toEqual([1, 1]);
	});

	it('Escape closes it and puts back the text it had when it opened', async () => {
		const { field, user } = render({ initial: 'keep me' });
		await user.click(field);
		await user.keyboard('{Alt>}{Enter}{/Alt}');
		await largeEditor();
		await user.keyboard(' and not this');
		expect(field).toHaveValue('keep me and not this');

		await user.keyboard('{Escape}');

		await waitForLargeEditorClosed();
		expect(field).toHaveValue('keep me');
		await waitFor(() => expect(field).toHaveFocus());
	});

	it('Done and Cancel do the same with the pointer; the Expand button opens it, the caret at the end', async () => {
		const { field, user } = render({ initial: 'a' });
		await user.click(screen.getByRole('button', { name: LARGE_EDITOR_LABELS.open('Prompt') }));
		let { dialog } = await largeEditor();
		await user.keyboard('b');
		await user.click(within(dialog).getByText(LARGE_EDITOR_LABELS.done));
		await waitForLargeEditorClosed();
		expect(field).toHaveValue('ab');

		await user.click(screen.getByRole('button', { name: LARGE_EDITOR_LABELS.open('Prompt') }));
		({ dialog } = await largeEditor());
		await user.keyboard('c');
		await user.click(within(dialog).getByText(LARGE_EDITOR_LABELS.cancel));
		await waitForLargeEditorClosed();
		expect(field).toHaveValue('ab');
	});

	it('calls onBlur only when the focus leaves the field and its large editor', async () => {
		const onBlur = vi.fn();
		const onFocus = vi.fn();
		const { field, user } = render({ initial: 'text', onBlur, onFocus });
		await user.click(field);
		expect(onFocus).toHaveBeenCalledTimes(1);

		await user.keyboard('{Alt>}{Enter}{/Alt}');
		await largeEditor();
		await user.keyboard('!');
		await user.keyboard('{Control>}{Enter}{/Control}');
		await waitForLargeEditorClosed();
		await waitFor(() => expect(field).toHaveFocus());
		expect(onBlur).not.toHaveBeenCalled();

		await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
		expect(onBlur).toHaveBeenCalledTimes(1);
	});

	it('a click on the Expand button never blurs the field', async () => {
		const onBlur = vi.fn();
		const { field, user } = render({ onBlur });
		await user.click(field);
		await user.click(screen.getByRole('button', { name: LARGE_EDITOR_LABELS.open('Prompt') }));
		await largeEditor();
		expect(onBlur).not.toHaveBeenCalled();
	});

	it('inside a Fluent Field: labelled by it, and its large editor is not that Field\'s control', async () => {
		const { field, user } = render({ field: true });
		expect(field).toHaveAccessibleName('Prompt');
		expect(field).toHaveAccessibleDescription('Comma-separated');

		await user.click(field);
		await user.keyboard('{Alt>}{Enter}{/Alt}');
		const { text } = await largeEditor();
		expect(text.id).not.toBe(field.id);
		expect(text).not.toHaveAttribute('aria-describedby');
	});

	it('a one-line field turns line breaks into spaces, and Enter is Done in its large editor', async () => {
		const { field, user } = render({ multiline: false, initial: 'storm' });
		await user.click(field);
		fireEvent.change(field, { target: { value: 'storm,\nnight' } });
		expect(field).toHaveValue('storm, night');

		await user.keyboard('{Alt>}{Enter}{/Alt}');
		await largeEditor();
		await user.keyboard(', rain{Enter}');
		await waitForLargeEditorClosed();
		expect(field).toHaveValue('storm, night, rain');
	});

	it('without the large editor: no Expand button, and Alt+Enter is the caller\'s', async () => {
		const onKeyDown = vi.fn();
		const { field, user } = render({ expandable: false, onKeyDown });
		expect(screen.queryByRole('button', { name: LARGE_EDITOR_LABELS.open('Prompt') })).toBeNull();
		expect(field).not.toHaveAttribute('aria-keyshortcuts');

		await user.click(field);
		await user.keyboard('{Alt>}{Enter}{/Alt}');
		expect(keysSeen(onKeyDown)).toEqual(['Alt+Enter']);
		expect(document.querySelector('[role="dialog"]')).toBeNull();
	});

	it('a height set by hand (the grip) is not capped by maxRows any more', async () => {
		const { field } = render();
		expect(getComputedStyle(field).maxHeight).toContain('var(--text-max-rows)');

		act(() => {
			field.style.height = '640px';
		});

		await waitFor(() => expect(getComputedStyle(field).maxHeight).toBe('none'));
	});
});
