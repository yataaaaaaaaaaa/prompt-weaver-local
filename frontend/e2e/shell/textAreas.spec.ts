// The app's text field (src/ui/ExpandableTextarea.tsx) in the real browser, dark and light: it grows with its text from
// its fewest to its most lines and then scrolls; the sub-prompt being edited is neither covered nor faded by its row's
// actions; caret keys, selection and undo stay the text's (the output arrows never fire from it); the large editor
// (Alt+Enter, or the Expand button revealed on hover) edits the same text, Ctrl+Enter / Done keeps it and goes back to
// the inline edit (which Enter then saves), Escape puts it back; a height dragged by hand goes past the maximum; a
// one-line field (scene tags) wraps its text, and Enter is Done in its large editor; the bulk editor's card grows with it.
import type { Locator, Page } from '@playwright/test';
import { STORE_NAMES } from '../../src/persistence/storeNames';
import { STORY_LABELS } from '../../src/features/story/storyLabels';
import { LARGE_EDITOR_LABELS } from '../../src/ui/largeEditorLabels';
import { savedStore } from '../support/backend';
import { expect, test } from '../support/fixtures';
import { saveScreenshot } from '../support/screenshots';
import { assertAppVisible, expectOnTop } from '../support/visibility';
import { cardMenuItem, categoriesWritten, storedCategories, subPromptText } from '../categories/categoryDriver';
import { expectCurrentOutput } from '../outputs/outputBrowser';
import { LIGHTHOUSE, StoryDriver } from '../story/storyDriver';

/** A long multi-line prompt: `lines` lines of comma-separated tags. */
function longPrompt(lines: number): string {
	return Array.from({ length: lines }, (_, index) => `line ${index + 1}: masterpiece, best quality, soft light, detailed background`).join('\n');
}

type Metrics = { height: number; lineHeight: number; padding: number; scrollHeight: number; clientHeight: number; width: number };

async function metrics(field: Locator): Promise<Metrics> {
	return field.evaluate((element) => {
		const style = getComputedStyle(element);
		return {
			height: element.getBoundingClientRect().height,
			lineHeight: parseFloat(style.lineHeight),
			padding: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom),
			scrollHeight: element.scrollHeight,
			clientHeight: element.clientHeight,
			width: element.getBoundingClientRect().width,
		};
	});
}

/** The field is `lines` lines tall (its padding included). */
async function expectLines(field: Locator, lines: number): Promise<void> {
	await expect
		.poll(async () => {
			const { height, lineHeight, padding } = await metrics(field);
			return Math.round((height - padding) / lineHeight);
		})
		.toBe(lines);
}

async function selection(field: Locator): Promise<[number, number]> {
	return field.evaluate((element) => [(element as HTMLTextAreaElement).selectionStart, (element as HTMLTextAreaElement).selectionEnd]);
}

/** The open large editor of the field labelled `label`, and its text area. */
function largeEditor(page: Page, label: string): { dialog: Locator; text: Locator } {
	const dialog = page.getByRole('dialog', { name: label, exact: true });
	return { dialog, text: dialog.getByRole('textbox', { name: label, exact: true }) };
}

test('a sub-prompt being edited grows with its text up to its maximum, uncovered; the keys stay the text\'s', async ({ app, page }, testInfo) => {
	await app.open();
	const mood = app.categoryCard('Mood');
	await subPromptText(mood, 'smiling').click();
	const editor = mood.getByRole('textbox', { name: 'Sub-prompt' });
	await expect(editor).toBeFocused();

	// 3 lines at least, then as many as the text has, at most 10; then it scrolls.
	await expectLines(editor, 3);
	await editor.fill('one\ntwo\nthree\nfour\nfive\nsix');
	await expectLines(editor, 6);
	await editor.fill(longPrompt(12));
	await expectLines(editor, 10);
	const long = await metrics(editor);
	expect(long.scrollHeight).toBeGreaterThan(long.clientHeight);
	// The row's width, and nothing over it: its Skip, Lock and Delete step aside and nothing fades.
	const row = mood.getByRole('listitem').filter({ has: page.getByRole('textbox', { name: 'Sub-prompt' }) });
	expect(long.width).toBeGreaterThan(0.7 * (await row.evaluate((element) => element.getBoundingClientRect().width)));
	await expect(row.getByRole('button', { name: 'Delete sub-prompt' })).toBeHidden();
	expect(await editor.evaluate((element) => getComputedStyle(element.closest('[data-reveal-fade]') as HTMLElement).maskImage)).toBe('none');
	await expectOnTop(editor);

	// Caret keys, selection and undo are the text's; the output arrows never fire from it.
	await editor.press('Control+Home');
	expect(await selection(editor)).toEqual([0, 0]);
	await editor.press('ArrowDown');
	await editor.press('End');
	await editor.press('Shift+Home');
	const [start, end] = await selection(editor);
	expect(end).toBeGreaterThan(start);
	await editor.press('Control+End');
	const length = (await editor.inputValue()).length;
	expect(await selection(editor)).toEqual([length, length]);
	await editor.press('ArrowLeft');
	await editor.press('ArrowUp');
	await expectCurrentOutput(app, '0000000004', '4 / 4');
	await editor.press('Control+End');
	await page.keyboard.type(' typo');
	await editor.press('Control+Z');
	await expect(editor).not.toHaveValue(/ typo$/);

	await app.parkPointer();
	await saveScreenshot(mood, testInfo, 'long-sub-prompt');
	await assertAppVisible(page);
});

test('the large editor: Alt+Enter opens it on the draft, Ctrl+Enter keeps the text for Enter to save, Escape puts it back', async ({ app, page, backend }, testInfo) => {
	await app.open();
	const mood = app.categoryCard('Mood');
	await subPromptText(mood, 'smiling').click();
	const editor = mood.getByRole('textbox', { name: 'Sub-prompt' });
	await editor.fill('smiling, happy');

	await editor.press('Alt+Enter');
	const { dialog, text } = largeEditor(page, 'Sub-prompt');
	await expect(dialog).toBeVisible();
	await expect(text).toBeFocused();
	await expect(text).toHaveValue('smiling, happy');
	const box = await text.boundingBox();
	expect(box?.height ?? 0).toBeGreaterThan(400);
	expect(box?.width ?? 0).toBeGreaterThan(800);
	await page.keyboard.type('\nopen mouth');
	await text.press('Control+Home');
	expect(await selection(text)).toEqual([0, 0]);
	await page.waitForTimeout(300); // the dialog's entrance animation
	await saveScreenshot(page, testInfo, 'large-editor');
	await assertAppVisible(page, { allowOverlays: true });

	// Done keeps the text in the inline edit, still open (nothing saved yet); Enter there saves it.
	await text.press('Control+Enter');
	await expect(dialog).toHaveCount(0);
	await expect(editor).toBeFocused();
	await expect(editor).toHaveValue('smiling, happy\nopen mouth');
	expect((await storedCategories(backend)).find((category) => category.text === 'Mood')?.subPrompts.map((item) => item.text)).toContain('smiling');
	const saved = categoriesWritten(page, (categories) => categories.some((category) => category.subPrompts.some((item) => item.text === 'smiling, happy\nopen mouth')));
	await editor.press('Enter');
	await saved;

	// Escape in the large editor puts back the text it opened with; Escape again ends the inline edit.
	await subPromptText(mood, 'smiling, happy\nopen mouth').click();
	await editor.press('Alt+Enter');
	await expect(text).toBeFocused();
	await page.keyboard.type(' and this is discarded');
	await text.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(editor).toBeFocused();
	await expect(editor).toHaveValue('smiling, happy\nopen mouth');
	await editor.press('Escape');
	await expect(subPromptText(mood, 'smiling, happy\nopen mouth')).toBeFocused();
});

test('the negative prompt: the Expand button shows on hover, Done keeps the text, a dragged height goes past the maximum', async ({ app, page }, testInfo) => {
	await app.open();
	const generation = app.createRegion('generation');
	const negative = generation.getByRole('textbox', { name: 'Negative prompt', exact: true });
	const expand = generation.getByRole('button', { name: LARGE_EDITOR_LABELS.open('Negative prompt'), exact: true });
	await negative.scrollIntoViewIfNeeded();
	await app.parkPointer();
	await expect(expand).toHaveCSS('opacity', '0');
	await negative.hover();
	await expect(expand).toHaveCSS('opacity', '1');

	await expand.click();
	const { dialog, text } = largeEditor(page, 'Negative prompt');
	await expect(text).toBeFocused();
	await page.keyboard.type(', blurry');
	const written = savedStore<{ negativePrompt: string }>(page, STORE_NAMES.generationSettings, (state) => state.negativePrompt.endsWith(', blurry'));
	await dialog.getByRole('button', { name: LARGE_EDITOR_LABELS.done, exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await expect(negative).toBeFocused();
	await expect(negative).toHaveValue(/, blurry$/);
	await written;

	// 12 lines at most, then it scrolls; the grip (bottom end corner) drags it taller.
	await negative.fill(longPrompt(20));
	await expectLines(negative, 12);
	const before = await metrics(negative);
	const field = await negative.boundingBox();
	if (!field) {
		throw new Error('The negative prompt has no box');
	}
	await page.mouse.move(field.x + field.width - 3, field.y + field.height - 3);
	await page.mouse.down();
	await page.mouse.move(field.x + field.width - 3, field.y + field.height + 160, { steps: 8 });
	await page.mouse.up();
	expect((await metrics(negative)).height).toBeGreaterThan(before.height + 100);
	await app.parkPointer();
	await saveScreenshot(generation, testInfo, 'negative-prompt-dragged');
});

test('a one-line field (scene tags) wraps its tags; Enter saves it, and Enter is Done in its large editor', async ({ app, page }, testInfo) => {
	const story = new StoryDriver(app);
	await app.open();
	await story.open();
	const details = await story.openScene(1, LIGHTHOUSE.scenes[0]);
	const tags = details.getByRole('textbox', { name: STORY_LABELS.extraTags, exact: true });
	const tagList = Array.from({ length: 24 }, (_, index) => `tag number ${index + 1}`).join(', ');

	await tags.fill(`${tagList},\nlast tag`);
	await expect(tags).toHaveValue(`${tagList}, last tag`);
	expect((await metrics(tags)).height).toBeGreaterThan(2 * (await metrics(tags)).lineHeight);
	const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().includes('/api/stories/'));
	await tags.press('Enter');
	expect((await saved).ok()).toBe(true);

	await tags.press('Alt+Enter');
	const { dialog, text } = largeEditor(page, STORY_LABELS.extraTags);
	await expect(text).toBeFocused();
	await page.keyboard.type(', fog');
	await text.press('Enter');
	await expect(dialog).toHaveCount(0);
	await expect(tags).toBeFocused();
	await expect(tags).toHaveValue(/, last tag, fog$/);
	await app.parkPointer();
	await saveScreenshot(details, testInfo, 'scene-tags');
});

test('the bulk editor grows with its text, and its card with it', async ({ app }, testInfo) => {
	await app.open();
	const weather = app.categoryCard('Weather effects');
	await (await cardMenuItem(weather, 'Weather effects', 'Edit all sub-prompts')).click();
	const bulk = weather.getByRole('textbox', { name: 'All sub-prompts', exact: true });
	await expect(bulk).toBeFocused();
	await expectLines(bulk, 8);

	await bulk.fill(Array.from({ length: 15 }, (_, index) => `entry ${index + 1}`).join('\n|\n'));
	await expectLines(bulk, 18);
	expect((await weather.boundingBox())?.height ?? 0).toBeGreaterThan(400);
	await expectOnTop(bulk);
	await saveScreenshot(weather, testInfo, 'bulk-editor');
});
