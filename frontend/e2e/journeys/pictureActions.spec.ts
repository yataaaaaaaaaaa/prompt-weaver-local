// THE picture actions in the real app: one menu, the same order and wording wherever a picture appears. Create's viewer
// (its ⋯) remixes the output shown into Create; a filmstrip thumbnail's context menu uses its LoRAs; a story variant's
// context menu shows it in Create, which lands there with the output shown. Screenshots of the open menus.
import { sceneVariantName } from '../../src/features/story/storyLabels';
import { toast } from '../support/app';
import { expect, test } from '../support/fixtures';
import { saveScreenshot } from '../support/screenshots';
import { LIGHTHOUSE, StoryDriver } from '../story/storyDriver';

const ORDER = ['Edit', 'Add to story', 'Create character', 'Use as character reference', 'Remix', 'Use these LoRAs', 'Copy prompt', 'Export picture', 'Move to trash'];

test("Create: the viewer's menu remixes the output shown; a thumbnail's context menu uses its LoRAs", async ({ app, page }, testInfo) => {
	await app.open();
	const viewer = app.createRegion('viewer');
	await viewer.hover();
	const trigger = viewer.getByRole('button', { name: /^Actions for #\d{10}$/ });
	await trigger.click();
	const menu = page.getByRole('menu');
	await expect(menu.getByRole('menuitem')).toHaveText(ORDER);
	await saveScreenshot(page, testInfo, 'viewer-picture-actions');
	await menu.getByRole('menuitem', { name: 'Remix', exact: true }).click();
	await expect(toast(page, /^Remixing #\d{10}: /)).toBeVisible();

	const thumbnail = app.createRegion('viewer').getByRole('listbox', { name: 'Outputs' }).getByRole('option').first();
	await thumbnail.click({ button: 'right' });
	const context = page.getByRole('menu');
	await expect(context.getByRole('menuitem')).toHaveText(ORDER);
	await context.getByRole('menuitem', { name: 'Use these LoRAs', exact: true }).click();
	await expect(toast(page, /^The LoRA selection is the \d+ LoRAs? of #\d{10}\.$/)).toBeVisible();
});

test("Story: a variant's context menu shows it in Create", async ({ app, page }, testInfo) => {
	const story = new StoryDriver(app);
	await app.open();
	await story.open();
	const details = await story.openScene(2, LIGHTHOUSE.scenes[1]);
	await details.getByRole('button', { name: sceneVariantName('0000000003'), exact: true }).click({ button: 'right' });
	const menu = page.getByRole('menu');
	// A scene's pictures stay its pictures: no Move to trash here.
	await expect(menu.getByRole('menuitem')).toHaveText([...ORDER.slice(0, 7), 'Show in Create', 'Export picture']);
	await saveScreenshot(page, testInfo, 'variant-picture-actions');
	await menu.getByRole('menuitem', { name: 'Show in Create', exact: true }).click();
	await expect(app.section('create')).toBeVisible();
	await expect(app.createRegion('viewer').getByRole('img', { name: 'Output 0000000003' })).toBeVisible();
});
