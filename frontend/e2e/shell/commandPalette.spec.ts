// The command palette (Ctrl+K) in the real browser: it opens with the focus in its search box, finds a scene by its
// title and opens it in Story, finds an output by its number and shows it in Create, runs a command; Escape closes it
// and gives the focus back. Screenshots of the open palette.
import { COMMAND_PALETTE_LABELS } from '../../src/shell/commandPaletteLabels';
import { expect, test } from '../support/fixtures';
import { saveScreenshot } from '../support/screenshots';
import { assertAppVisible } from '../support/visibility';
import { LIGHTHOUSE, StoryDriver } from '../story/storyDriver';

test('Ctrl+K goes to a scene, an output by its number, and runs a command', async ({ app, page }, testInfo) => {
	await app.open();
	await page.keyboard.press('Control+K');
	const dialog = page.getByRole('dialog', { name: COMMAND_PALETTE_LABELS.dialog });
	const search = dialog.getByRole('combobox', { name: COMMAND_PALETTE_LABELS.search });
	await expect(search).toBeFocused();
	await search.fill('storm');
	await expect(dialog.getByRole('option').first()).toContainText(LIGHTHOUSE.scenes[1]);
	await saveScreenshot(page, testInfo, 'command-palette');
	await page.keyboard.press('Enter');
	await expect(dialog).toBeHidden();
	const story = new StoryDriver(app);
	await expect(story.details().getByRole('heading', { level: 2, name: LIGHTHOUSE.scenes[1], exact: true })).toBeVisible();

	await page.keyboard.press('Control+K');
	await search.fill('#3');
	await page.keyboard.press('Enter');
	await expect(app.section('create')).toBeVisible();
	await expect(app.createRegion('viewer').getByRole('img', { name: 'Output 0000000003' })).toBeVisible();

	await page.keyboard.press('Control+K');
	await search.fill('images');
	await page.keyboard.press('Enter');
	await expect(app.section('images')).toBeVisible();

	await page.keyboard.press('Control+K');
	await expect(search).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await assertAppVisible(page);
});
