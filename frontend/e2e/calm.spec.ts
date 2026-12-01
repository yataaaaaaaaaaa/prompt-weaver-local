// "Less charged": every screen at rest (pointer parked, nothing focused) at the desktop size, measured with the clutter
// metric (support/clutter.ts: bordered boxes, buttons, helper text characters) and held to a budget, so a change that
// makes a screen busier again fails here (README "Calm design": the numbers before and after the redesign). The numbers
// are written to e2e/.screens/<project>/clutter.json and printed, with a screenshot of each screen to look at.
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import type { SectionId } from '../src/app/sections';
import { EDIT_LABELS } from '../src/features/edit/editLabels';
import type { AppDriver } from './support/app';
import { measureClutter, type ClutterMetrics } from './support/clutter';
import { SCREENS_DIR } from './support/env';
import { expect, test } from './support/fixtures';
import { saveScreenshot } from './support/screenshots';

type Screen = {
	id: string;
	section: SectionId;
	/** The most the screen may show at rest (the calm redesign's numbers, with a little room). */
	budget: ClutterMetrics;
	/** Opens what the screen shows once the section is shown (an item in the detail panel). */
	open?: (section: Locator) => Promise<void>;
};

const SCREENS: readonly Screen[] = [
	{ id: 'create', section: 'create', budget: { boxes: 6, buttons: 85, helperChars: 200 } },
	{ id: 'models', section: 'models', budget: { boxes: 2, buttons: 26, helperChars: 60 } },
	{
		id: 'models-detail',
		budget: { boxes: 2, buttons: 30, helperChars: 80 },
		section: 'models',
		open: async (section) => {
			await section.getByRole('list', { name: 'Search results' }).getByRole('button', { name: 'Aurora XL', exact: true }).click();
			await expect(section.getByRole('heading', { level: 2, name: 'Aurora XL', exact: true })).toBeVisible();
		},
	},
	{ id: 'images', section: 'images', budget: { boxes: 2, buttons: 33, helperChars: 40 } },
	{
		id: 'images-detail',
		budget: { boxes: 2, buttons: 44, helperChars: 40 },
		section: 'images',
		open: async (section) => {
			await section.getByRole('list', { name: 'Search results' }).getByRole('button', { name: 'Image by aquarelle', exact: true }).click();
			const detail = section.getByRole('complementary', { name: 'Image details', exact: true });
			await expect(detail.getByText('Watercolor Wash', { exact: false }).first()).toBeVisible();
		},
	},
	{ id: 'characters', section: 'characters', budget: { boxes: 4, buttons: 17, helperChars: 330 } },
	{
		id: 'characters-detail',
		budget: { boxes: 4, buttons: 23, helperChars: 420 },
		section: 'characters',
		open: async (section) => {
			await section.getByRole('region', { name: 'Character gallery', exact: true }).getByRole('button', { name: 'Mira', exact: true }).click();
			await expect(section.getByRole('complementary', { name: 'Character details', exact: true }).getByRole('region', { name: 'Mira', exact: true })).toBeVisible();
		},
	},
	{ id: 'story', section: 'story', budget: { boxes: 2, buttons: 28, helperChars: 470 } },
	{
		id: 'story-scene',
		budget: { boxes: 4, buttons: 38, helperChars: 470 },
		section: 'story',
		open: async (section) => {
			await section.getByRole('button', { name: 'The storm', exact: true }).click();
			await expect(section.getByRole('heading', { level: 2, name: 'The storm', exact: true })).toBeVisible();
		},
	},
	{ id: 'edit', section: 'edit', budget: { boxes: 1, buttons: 12, helperChars: 210 } },
	{
		id: 'edit-session',
		budget: { boxes: 2, buttons: 34, helperChars: 80 },
		section: 'edit',
		open: async (section) => {
			await section.getByRole('button', { name: /^Edit the current output/ }).click();
			await expect(section.getByRole('application', { name: EDIT_LABELS.canvas, exact: true })).toBeVisible();
		},
	},
];

async function showScreen(app: AppDriver, screen: Screen): Promise<void> {
	const section = await app.goTo(screen.section);
	if (screen.open) {
		await screen.open(section);
	}
	await app.parkPointer({ blur: true });
	await app.settle();
}

test('every screen at rest stays within its budget of bordered boxes, buttons and helper text', async ({ app, page }, testInfo) => {
	test.setTimeout(120_000);
	const report: Record<string, ClutterMetrics> = {};
	for (const screen of SCREENS) {
		await app.open();
		await showScreen(app, screen);
		report[screen.id] = await measureClutter(page);
		await saveScreenshot(page, testInfo, screen.id);
	}
	for (const screen of SCREENS) {
		const measured = report[screen.id];
		expect.soft(measured.boxes, `${screen.id}: bordered boxes`).toBeLessThanOrEqual(screen.budget.boxes);
		expect.soft(measured.buttons, `${screen.id}: visible buttons`).toBeLessThanOrEqual(screen.budget.buttons);
		expect.soft(measured.helperChars, `${screen.id}: helper text characters`).toBeLessThanOrEqual(screen.budget.helperChars);
	}
	const file = path.join(SCREENS_DIR, testInfo.project.name, 'clutter.json');
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
	console.log(`[clutter] ${file}\n${JSON.stringify(report, null, 2)}`);
});
