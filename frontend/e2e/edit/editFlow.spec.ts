// The Edit section in the real browser, every operation end to end with the fake generator (which runs the runtime's
// own canvas math, so edited outputs keep the source outside their mask) and the fake annotators: Outpaint, Inpaint
// (brush, eraser, undo / redo), Expression (the face detector installed from the needs, a preset), Pose (the ControlNet
// and the pose estimator installed, a joint dragged and nudged), Angle, Variation, Upscale; the versions and the before
// / after comparison; the hand-offs from Create and Story; 1280 x 720; baselines in both themes.
import type { Page } from '@playwright/test';
import { EDIT_LABELS } from '../../src/features/edit/editLabels';
import { STORY_LABELS } from '../../src/features/story/storyLabels';
import { VIEWER_LABELS } from '../../src/features/outputs/viewerLabels';
import { SMALL_VIEWPORT } from '../support/env';
import { toast } from '../support/app';
import { expectBaseline } from '../support/baselines';
import { expect, test } from '../support/fixtures';
import { saveScreenshot } from '../support/screenshots';
import { expectNoPageOverflow } from '../support/shell';
import { assertAppVisible, expectOnTop } from '../support/visibility';
import { StoryDriver } from '../story/storyDriver';
import { backendOutput, EditDriver, outputIds } from './editDriver';

// Fast synthetic downloads and generations.
test.use({ e2eOptions: { generator: { step_delay_ms: 20 }, network: { chunk_delay_ms: 40 } } });

const SOURCE = '0000000004';

async function pressKeys(page: Page, ...keys: string[]): Promise<void> {
	for (const key of keys) {
		await page.keyboard.press(key);
	}
}

test('Edit from Create: outpaint by sides, saved as an output linked to its source, compared and listed', async ({ app, page, backend }, testInfo) => {
	const edit = new EditDriver(app);
	await app.open();
	await edit.openFromCreate(SOURCE);
	await expect(edit.tool('outpaint')).toBeChecked();
	await expect(edit.prompt()).toHaveValue('1girl, silver hair, red dress, neon city street, rain, puddles reflections, smiling');
	// The outpainted area around the picture, as the sides say.
	await expect(edit.canvas().locator('[data-outpaint-area]')).toBeVisible();
	await edit.settings().getByRole('button', { name: 'Top', exact: true }).click();
	await expect(edit.settings().getByRole('button', { name: 'Top', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await app.parkPointer({ blur: true });
	await assertAppVisible(page);
	await saveScreenshot(page, testInfo, 'outpaint-sides');

	const created = await edit.generate(backend);
	const record = await backendOutput(backend, created);
	expect(record.edit).toMatchObject({ source_output_id: SOURCE, root_output_id: SOURCE, operation: 'outpaint' });
	expect(record.edit?.params).toMatchObject({ operation: 'outpaint', left: 88, right: 88, top: 128, bottom: 0 });
	expect([record.width, record.height]).toEqual([350 + 176, 512 + 128]);
	// The new version is the source now, compared with the one before.
	await expect(edit.canvasControls().getByRole('button', { name: EDIT_LABELS.compare })).toHaveAttribute('aria-pressed', 'true');
	await expect(edit.canvas().getByRole('slider', { name: EDIT_LABELS.compareSlider })).toBeVisible();
	await expect(edit.version(SOURCE)).toBeVisible();
	await expect(edit.version(created)).toHaveAttribute('aria-current', 'true');
	await expect(toast(page, `Outpaint saved as #${created}.`)).toBeVisible();
	await app.parkPointer({ blur: true });
	await saveScreenshot(page, testInfo, 'outpaint-compared');

	// The slider moves with the keyboard.
	const slider = edit.canvas().getByRole('slider', { name: EDIT_LABELS.compareSlider });
	await slider.focus();
	await pressKeys(page, 'Home');
	await expect(slider).toHaveAttribute('aria-valuenow', '0');
	await pressKeys(page, 'ArrowRight', 'ArrowRight');
	await expect(slider).toHaveAttribute('aria-valuenow', '10');

	// The output is a normal output: Create lists it, and its details name the edit.
	await edit.section().getByRole('button', { name: EDIT_LABELS.useAsCurrent }).click();
	await toast(page, `#${created} is the current output in Create.`).getByRole('button', { name: 'Go to Create', exact: true }).click();
	await expect(app.createRegion('viewer').getByRole('img', { name: `Output ${created}`, exact: true })).toBeVisible();
	await app.showViewerTab('Details');
	const details = app.createRegion('viewer').locator(`dl[aria-label="${VIEWER_LABELS.detailsList}"]`);
	await expect(details).toContainText(`Outpaint of #${SOURCE}`);
});

test('Inpaint: brush, eraser, size, undo and redo with the keyboard; the brushed area is repainted', async ({ app, page, backend }, testInfo) => {
	const edit = new EditDriver(app);
	await app.open();
	await edit.openFromCreate(SOURCE);
	await edit.tool('inpaint').click();
	await expect(edit.generateButton()).toBeDisabled();
	await expect(edit.settings().getByText('Paint the area to repaint.')).toBeVisible();

	await edit.paint([0.4, 0.3], [0.6, 0.35]);
	await edit.paint([0.4, 0.6], [0.6, 0.65]);
	await expect(edit.canvas().locator('[data-mask-layer]')).toBeVisible();
	await expect(edit.generateButton()).toBeEnabled();
	// The canvas keys: E eraser, ] bigger, Ctrl+Z / Ctrl+Y undo and redo of a stroke.
	await edit.canvas().focus();
	await pressKeys(page, 'e', ']', ']');
	await expect(edit.canvasControls().getByRole('radio', { name: EDIT_LABELS.eraser })).toBeChecked();
	await expect(edit.canvasControls().getByRole('slider', { name: EDIT_LABELS.brushSize })).toHaveAttribute('aria-valuetext', '56 pixels');
	await edit.paint([0.45, 0.62], [0.5, 0.62]);
	await pressKeys(page, 'Control+z');
	await pressKeys(page, 'Control+z');
	await expect(edit.canvasControls().getByRole('button', { name: EDIT_LABELS.redo })).toBeEnabled();
	await pressKeys(page, 'Control+y');
	await pressKeys(page, 'b');
	await expect(edit.canvasControls().getByRole('radio', { name: EDIT_LABELS.brush })).toBeChecked();
	await app.parkPointer({ blur: true });
	await saveScreenshot(page, testInfo, 'inpaint-mask');

	await edit.prompt().fill('1girl, silver hair, blue dress, neon city street, rain');
	const created = await edit.generate(backend);
	const record = await backendOutput(backend, created);
	expect(record.edit?.params).toMatchObject({ operation: 'inpaint', focus_region: false });
	expect(record.edit?.params.operation === 'inpaint' && record.edit.params.strokes.map((stroke) => stroke.erase)).toEqual([false, false]);
	expect(record.prompt).toBe('resolved(1girl, silver hair, blue dress, neon city street, rain)');
	expect([record.width, record.height]).toEqual([350, 512]);
	// A new version starts with a clear mask.
	await expect(edit.canvas().locator('[data-mask-layer]')).toHaveCount(0);
});

test('Expression: the face detector installed from the needs, the face found, a preset in the prompt', async ({ app, page, backend }, testInfo) => {
	const edit = new EditDriver(app);
	await app.open();
	await edit.openFromCreate(SOURCE);
	await edit.tool('expression').click();
	await expect(edit.settings().getByText('Anime face detector (optional): not installed')).toBeVisible();
	await expect(edit.generateButton()).toBeDisabled();
	await app.parkPointer({ blur: true });
	await saveScreenshot(page, testInfo, 'expression-needs');

	await edit.installButton('Anime face detector').click();
	await expect(edit.settings().getByRole('progressbar', { name: 'Downloading Anime face detector' })).toBeVisible();
	await expect(edit.settings().getByText('Anime face detector (optional): ready')).toBeVisible({ timeout: 20_000 });
	await expect(edit.settings().getByText('Face found.')).toBeVisible();
	await expect(edit.canvas().locator('[data-face="0"]')).toBeVisible();

	await edit.settings().getByRole('button', { name: 'Surprised', exact: true }).click();
	await expect(edit.prompt()).toHaveValue('1girl, surprised, open mouth, wide-eyed, silver hair, red dress, neon city street, rain, puddles reflections');
	await app.parkPointer({ blur: true });
	await saveScreenshot(page, testInfo, 'expression-ready');

	const created = await edit.generate(backend);
	const record = await backendOutput(backend, created);
	expect(record.edit?.params).toMatchObject({ operation: 'expression', expression: 'surprised', identity: true });
	// No IP-Adapter on disk in the e2e data: the edit runs without the identity and says why.
	expect(record.edit?.identity).toMatchObject({ applied: false });
});

test('Pose: the ControlNet and the pose estimator installed, a joint dragged and nudged, regenerated with the pose', async ({ app, page, backend }, testInfo) => {
	const edit = new EditDriver(app);
	await app.open();
	await edit.openFromCreate(SOURCE);
	await edit.tool('pose').click();
	await expect(edit.settings().getByText('ControlNet OpenPose (SDXL): not installed')).toBeVisible();
	await expect(edit.generateButton()).toBeDisabled();
	await edit.installButton('ControlNet OpenPose').click();
	await edit.installButton('DWPose pose estimator').click();
	await expect(edit.settings().getByText('ControlNet OpenPose (SDXL): ready')).toBeVisible({ timeout: 20_000 });
	// Detected as soon as the estimator is ready.
	await expect(edit.joint(0, 4)).toBeVisible({ timeout: 20_000 });
	await expect(edit.joint(0, 17)).toHaveCount(0); // a hidden keypoint has no joint

	const wrist = edit.joint(0, 4);
	const box = await wrist.boundingBox();
	await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
	await page.mouse.down();
	await page.mouse.move(box!.x - 30, box!.y - 160, { steps: 6 });
	await page.mouse.up();
	await wrist.focus();
	await pressKeys(page, 'Shift+ArrowUp');
	await app.parkPointer({ blur: true });
	await saveScreenshot(page, testInfo, 'pose-moved');

	await edit.prompt().fill('1girl, silver hair, arm up, waving');
	const created = await edit.generate(backend);
	const record = await backendOutput(backend, created);
	expect(record.edit).toMatchObject({ operation: 'pose', control_model: 'xinsir-controlnet-openpose-sdxl-1.0.safetensors' });
	const params = record.edit?.params;
	expect(params?.operation).toBe('pose');
	if (params?.operation === 'pose') {
		const moved = params.figures[0].keypoints[4]!;
		// The wrist went up from where the pose estimator found it (scaled from the fake's 512 x 768 figure).
		expect(moved[1]).toBeLessThan((410 * 512) / 768 - 40);
		expect(params.figures[0].keypoints[17]).toBeNull();
	}
	await app.parkPointer({ blur: true });
	await saveScreenshot(page, testInfo, 'pose-done');
});

test.describe('with the ControlNet already on disk under another name', () => {
	// The user's ComfyUI keeps the SDXL OpenPose ControlNet as models/controlnet/xl/pose.safetensors: found by its size,
	// verified once in the background, then used: never offered for download.
	test.use({ e2eOptions: { edit_models_on_disk: { 'controlnet-openpose-sdxl-xinsir': 'controlnet/xl/pose.safetensors' } } });

	test('Pose: a renamed ControlNet in a sub-folder is found and verified, nothing to install', async ({ app, page }, testInfo) => {
		const edit = new EditDriver(app);
		await app.open();
		await edit.openFromCreate(SOURCE);
		await edit.tool('pose').click();
		await expect(edit.settings().getByText('ControlNet OpenPose (SDXL): ready')).toBeVisible({ timeout: 20_000 });
		await expect(edit.settings().getByText('ControlNet OpenPose (SDXL): not installed')).toHaveCount(0);
		await app.parkPointer({ blur: true });
		await saveScreenshot(page, testInfo, 'pose-controlnet-found-on-disk');
	});
});

test('Angle, Variation and Upscale', async ({ app, backend }) => {
	const edit = new EditDriver(app);
	await app.open();
	await edit.openFromCreate(SOURCE);

	await edit.tool('angle').click();
	await edit.settings().getByRole('button', { name: 'From above', exact: true }).click();
	await expect(edit.prompt()).toHaveValue(/^1girl, from above, silver hair/);
	const angle = await backendOutput(backend, await edit.generate(backend));
	expect(angle.edit?.params).toMatchObject({ operation: 'angle', view: 'from-above', strength: 1 });
	expect(angle.prompt).toContain('from above');

	await edit.version(SOURCE).click();
	await expect(edit.picture(SOURCE)).toBeVisible();
	await edit.tool('variation').click();
	const variation = await backendOutput(backend, await edit.generate(backend));
	expect(variation.edit).toMatchObject({ source_output_id: SOURCE, operation: 'variation' });
	expect(variation.seed).not.toBe(1234566); // a new seed

	await edit.tool('upscale').click();
	await edit.settings().getByRole('button', { name: '2×', exact: true }).click();
	const upscale = await backendOutput(backend, await edit.generate(backend));
	expect([upscale.width, upscale.height]).toEqual([2 * variation.width, 2 * variation.height]);
	// The chain: the original, the angle, the variation, then its upscale (made from the variation).
	const versions = edit.versions().getByRole('button');
	await expect(versions).toHaveCount(4);
	expect(upscale.edit).toMatchObject({ source_output_id: variation.output_id, root_output_id: SOURCE });
});

test('Story: Edit picture, then Use as scene picture makes the edit the scene picture', async ({ app, page, backend }, testInfo) => {
	const story = new StoryDriver(app);
	const edit = new EditDriver(app);
	await app.open();
	await story.open();
	const details = await story.openScene(2, 'The storm');
	await details.getByRole('button', { name: STORY_LABELS.editPicture, exact: true }).click();
	await expect(edit.section()).toBeVisible();
	await edit.tool('variation').click();
	const created = await edit.generate(backend);
	await edit.section().getByRole('button', { name: EDIT_LABELS.useAsScenePicture }).click();
	await toast(page, `#${created} is the picture of The storm.`).getByRole('button', { name: 'Go to Story', exact: true }).click();
	await expect(story.details().getByRole('img', { name: 'Illustration of The storm', exact: true })).toHaveAttribute('src', new RegExp(`${created}/image$`));
	expect((await outputIds(backend)).includes(created)).toBe(true);
	await app.parkPointer({ blur: true });
	await saveScreenshot(page, testInfo, 'scene-picture');
});

test('Ctrl+6, the tools by keyboard and Ctrl+G', async ({ app, page, backend }) => {
	const edit = new EditDriver(app);
	await app.open();
	await edit.openFromCreate(SOURCE);
	await app.goTo('create');
	await page.keyboard.press('Control+6');
	await expect(edit.section()).toBeVisible();
	await edit.tool('outpaint').focus();
	await pressKeys(page, 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter');
	await expect(edit.tool('variation')).toBeChecked();
	const before = (await outputIds(backend)).length;
	await page.keyboard.press('Control+g');
	await expect.poll(async () => (await outputIds(backend)).length, { timeout: 30_000 }).toBe(before + 1);
});

test('1280 x 720: the canvas, the tools and Generate edit fit; the toasts stay clear of Generate edit', async ({ app, page, backend }, testInfo) => {
	await page.setViewportSize(SMALL_VIEWPORT);
	const edit = new EditDriver(app);
	await app.open();
	await edit.openFromCreate(SOURCE);
	await edit.tool('pose').click();
	await expectNoPageOverflow(page);
	await expectOnTop(edit.generateButton());
	await edit.tool('variation').click();
	const created = await edit.generate(backend);
	await expect(toast(page, `Variation saved as #${created}.`)).toBeVisible();
	await expectOnTop(edit.generateButton());
	await app.parkPointer({ blur: true });
	await assertAppVisible(page);
	await saveScreenshot(page, testInfo, 'small');
});

test('Edit baselines: the empty section and a session', async ({ app, page }) => {
	const edit = new EditDriver(app);
	await app.open();
	await app.goTo('edit');
	await app.parkPointer({ blur: true });
	await expectBaseline(page, 'edit-empty.png');
	await app.goTo('create');
	await edit.openFromCreate(SOURCE);
	await edit.tool('inpaint').click();
	await edit.paint([0.4, 0.4], [0.6, 0.45]);
	await app.parkPointer({ blur: true });
	await expectBaseline(page, 'edit-inpaint.png');
});
