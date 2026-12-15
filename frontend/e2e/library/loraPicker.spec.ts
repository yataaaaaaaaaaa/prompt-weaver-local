// The LoRA picker in the real app, over the LoRA files of the e2e model folders (backend/tests/e2e/fixtures/models.json:
// LoRAs in nested sub-folders, each made for a family): it proposes them (the selected SDXL model's family first, with
// their sub-folder and family), typing narrows them, the keyboard picks one, which joins the library and the selection
// without any file dialog; a file dropped in a LoRA folder shows up when the picker opens again, a deleted one is marked
// File missing and stays in the library; the user's own LoRA folder (the folder field) is scanned too; a character's
// LoRAs come from the same picker; the LoRA folders in Models > Local library.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import { LORA_PICKER_LABELS } from '../../src/features/library/loraPickerLabels';
import { CharactersDriver } from '../characters/characters';
import { scrollSectionIntoView } from '../generation/generationPane';
import { openModels } from '../models/modelLibrary';
import { notifications } from '../support/app';
import type { AppDriver } from '../support/app';
import { savedStore, STORE_NAMES } from '../support/backend';
import { expect, test } from '../support/fixtures';
import { saveScreenshot } from '../support/screenshots';
import { assertAppVisible, expectOnTop } from '../support/visibility';

type LibraryState = { loras: Array<{ id: string; name: string; path: string }>; selectedLoras: Array<{ id: string; weight: number }> };

/** The list of the open picker (Fluent's combobox list; the filmstrip is a listbox too). */
function listOf(picker: Locator): Locator {
	return picker.page().locator('.fui-Combobox__listbox:visible');
}

/** Every option of the open picker, by name (the first line of each option: its name; then its sub-folder and family). */
async function optionNames(picker: Locator): Promise<string[]> {
	const texts = await listOf(picker).getByRole('option').allInnerTexts();
	return texts.map((text) => text.split('\n')[0].trim());
}

function option(picker: Locator, name: string): Locator {
	return listOf(picker).getByRole('option', { name: new RegExp(`^${name}\\b`) });
}

/** A LoRA-like safetensors file made for `family` (the header lora_family reads; sd-scripts names). */
function writeLora(file: string, family: 'sdxl' | 'sd15'): void {
	const key =
		family === 'sdxl'
			? 'lora_unet_input_blocks_4_1_transformer_blocks_0_attn2_to_k.lora_down.weight'
			: 'lora_unet_down_blocks_0_attentions_0_transformer_blocks_0_attn2_to_k.lora_down.weight';
	const header = Buffer.from(JSON.stringify({ [key]: { dtype: 'F16', shape: [4, family === 'sdxl' ? 2048 : 768], data_offsets: [0, 2] } }));
	const length = Buffer.alloc(8);
	length.writeBigUInt64LE(BigInt(header.length));
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, Buffer.concat([length, header, Buffer.alloc(2)]));
}

async function openLoras(app: AppDriver) {
	await app.open();
	const loras = await scrollSectionIntoView(app, 'LoRAs');
	return { loras, picker: loras.getByRole('combobox', { name: LORA_PICKER_LABELS.add, exact: true }) };
}

test('the picker proposes the LoRAs of the LoRA folders, the model family first; typing narrows them; Enter selects one, no file dialog', async ({ app, page }, testInfo) => {
	const { loras, picker } = await openLoras(app);
	await expect(picker).toHaveAttribute('placeholder', LORA_PICKER_LABELS.placeholder);

	await picker.click();
	// The selected checkpoint is SDXL: the SDXL LoRAs first (by sub-folder), then those of unknown family, then SD 1.5.
	await expect
		.poll(() => optionNames(picker))
		.toEqual([
			'lina_portrait',
			'mira_hood',
			'rainy_night',
			'pixel_art_xl',
			'local_detail_tweaker.safetensors',
			'neon_rim_light',
			'sharp_lineart.safetensors',
			'Watercolor Wash v1.2',
			'ink_wash',
		]);
	await expect(option(picker, 'lina_portrait')).toContainText('characters/anime');
	await expect(option(picker, 'lina_portrait')).toContainText('SDXL');
	await expect(option(picker, 'ink_wash')).toContainText('SD 1.5');
	// Already selected: shown, not pickable.
	await expect(option(picker, 'Watercolor Wash v1.2')).toHaveAttribute('aria-disabled', 'true');
	await expectOnTop(option(picker, 'lina_portrait'));
	await assertAppVisible(page, { allowOverlays: true });
	await saveScreenshot(page, testInfo, 'lora-picker-open');

	await picker.pressSequentially('anime');
	await expect.poll(() => optionNames(picker)).toEqual(['lina_portrait', 'mira_hood']);
	await saveScreenshot(page, testInfo, 'lora-picker-typed');
	const saved = savedStore<LibraryState>(page, STORE_NAMES.library, (state) => state.selectedLoras.some((item) => item.id === 'lina-portrait'));
	// The best match is active as soon as you type: Enter picks it.
	await expect(picker).toHaveAttribute('aria-activedescendant', (await option(picker, 'lina_portrait').getAttribute('id')) ?? 'lina_portrait');
	await picker.press('Enter');

	const library = await saved;
	expect(library.loras.find((lora) => lora.id === 'lina-portrait')).toMatchObject({ name: 'lina_portrait.safetensors' });
	expect(library.loras.find((lora) => lora.id === 'lina-portrait')?.path).toMatch(/[\\/]loras[\\/]characters[\\/]anime[\\/]lina_portrait\.safetensors$/);
	expect(library.selectedLoras.at(-1)).toEqual({ id: 'lina-portrait', weight: 1 });
	await expect(loras.getByRole('checkbox', { name: 'lina_portrait.safetensors', exact: true })).toBeChecked();
	await expect(loras.getByRole('spinbutton', { name: 'Weight of lina_portrait.safetensors', exact: true })).toHaveValue('1');
	await expect(picker).toHaveValue('');
	// No file dialog was asked for (in the browser it would have said that dialogs need the desktop app).
	await expect(notifications(page)).toHaveCount(0);
	await app.parkPointer({ blur: true });
	await assertAppVisible(page);
	await saveScreenshot(loras, testInfo, 'lora-picked');
});

test('a file dropped in a LoRA folder is proposed when the picker opens again; a deleted one is marked missing and stays', async ({ app, page, backend }, testInfo) => {
	const { models_root: modelsRoot } = await backend.state();
	const { loras, picker } = await openLoras(app);
	const lineartRow = loras.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: 'sharp_lineart.safetensors', exact: true }) });
	await picker.click();
	await expect(option(picker, 'lina_portrait')).toBeVisible();
	await picker.press('Escape');

	writeLora(path.join(modelsRoot, 'loras', 'new drops', 'fresh_style.safetensors'), 'sdxl');
	await picker.click();
	await expect(option(picker, 'fresh_style')).toBeVisible();
	await expect(option(picker, 'fresh_style')).toContainText('new drops');
	await picker.press('Escape');

	rmSync(path.join(modelsRoot, 'loras', 'sharp_lineart.safetensors'));
	await expect(lineartRow.getByText(LORA_PICKER_LABELS.fileMissing)).toHaveCount(0);
	await loras.getByRole('button', { name: LORA_PICKER_LABELS.rescan, exact: true }).click();

	await expect(lineartRow.getByText(LORA_PICKER_LABELS.fileMissing)).toBeVisible();
	// Still in the library and in the list: nothing drops it.
	await expect(loras.getByRole('checkbox', { name: 'sharp_lineart.safetensors', exact: true })).toBeVisible();
	const library = await backend.storedState<LibraryState>(STORE_NAMES.library);
	expect(library.loras.map((lora) => lora.id)).toContain('sharp-lineart-safetensors');
	// The picker no longer proposes its file.
	await picker.click();
	await expect(option(picker, 'fresh_style')).toBeVisible();
	await expect(option(picker, 'sharp_lineart')).toHaveCount(0);
	await picker.press('Escape');
	await app.parkPointer({ blur: true });
	await assertAppVisible(page);
	await saveScreenshot(loras, testInfo, 'lora-file-missing');
});

test('the user adds their own LoRA folder with the folder field: its LoRAs are proposed by sub-folder', async ({ app, page, diagnostics }, testInfo) => {
	// The folder that does not exist is refused (HTTP 422).
	diagnostics.allow(/status of 422/);
	const mine = mkdtempSync(path.join(tmpdir(), 'pwl-e2e-my-loras-'));
	try {
		writeLora(path.join(mine, 'favorites', 'my_watercolor.safetensors'), 'sd15');
		const { loras, picker } = await openLoras(app);
		await picker.focus(); // reveals Rescan and LoRA folders
		await loras.getByRole('button', { name: LORA_PICKER_LABELS.folders, exact: true }).click();
		const dialog = page.getByRole('dialog', { name: LORA_PICKER_LABELS.folders });
		const folders = dialog.getByRole('list', { name: LORA_PICKER_LABELS.folders });
		await expect(folders.getByRole('listitem')).toHaveCount(1);
		await expect(folders.getByRole('listitem')).toContainText('App folder (downloads land here) · 9 LoRAs');

		const field = dialog.getByRole('textbox', { name: LORA_PICKER_LABELS.folderInput });
		await field.fill(path.join(mine, 'nothing here'));
		await field.press('Enter');
		await expect(dialog.getByText(/No folder '.*nothing here' was found\./)).toBeVisible();
		await field.fill(mine);
		await field.press('Enter');

		await expect(folders.getByRole('listitem')).toHaveCount(2);
		await expect(folders.getByRole('listitem').nth(1)).toContainText('1 LoRA');
		await expect(field).toHaveValue('');
		await assertAppVisible(page, { allowOverlays: true });
		await saveScreenshot(page, testInfo, 'lora-folders');
		await page.keyboard.press('Escape');

		await picker.click();
		await picker.pressSequentially('my_water');
		await expect.poll(() => optionNames(picker)).toEqual(['my_watercolor']);
		await expect(option(picker, 'my_watercolor')).toContainText('favorites');
		await picker.press('Enter');
		await expect(loras.getByRole('checkbox', { name: 'my_watercolor.safetensors', exact: true })).toBeChecked();
	} finally {
		rmSync(mine, { recursive: true, force: true });
	}
});

test("a character's LoRAs come from the same picker; Models > Local library shows the LoRA folders", async ({ app, page }, testInfo) => {
	await app.open();
	const characters = new CharactersDriver(app);
	await app.goTo('characters');
	await characters.newCharacter().click();
	const editor = characters.editor('New character');
	const group = editor.getByRole('group', { name: 'LoRAs', exact: true });
	const picker = group.getByRole('combobox', { name: LORA_PICKER_LABELS.add, exact: true });

	await picker.click();
	await picker.pressSequentially('ink');
	await expect.poll(() => optionNames(picker)).toEqual(['ink_wash']);
	await picker.press('Enter');

	const list = group.getByRole('list', { name: 'Character LoRAs', exact: true });
	await expect(list.getByRole('listitem')).toHaveCount(1);
	await expect(list.getByRole('spinbutton', { name: 'Weight of ink_wash.safetensors', exact: true })).toHaveValue('1');
	await app.parkPointer({ blur: true });
	await saveScreenshot(group, testInfo, 'character-loras');

	const section = await openModels(app);
	await section.getByRole('tab', { name: 'Local library' }).click();
	const folderPanel = section.getByRole('complementary', { name: 'Model folders', exact: true });
	await expect(folderPanel.getByRole('heading', { name: LORA_PICKER_LABELS.folders })).toBeVisible();
	await expect(folderPanel.getByRole('list', { name: LORA_PICKER_LABELS.folders }).getByRole('listitem')).toContainText('App folder (downloads land here) · 9 LoRAs');
	await expect(section.getByRole('list', { name: 'LoRAs', exact: true })).toContainText('ink_wash.safetensors');
	await app.parkPointer({ blur: true });
	await assertAppVisible(page);
	await saveScreenshot(folderPanel, testInfo, 'models-lora-folders');
});
