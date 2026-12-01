// The Edit section's page helpers (built on the AppDriver): its landmarks, tools, canvas, settings, needs and versions,
// found by the names of src/features/edit/editLabels.ts; and the backend reads the edit specs check.
import type { Locator, Page } from '@playwright/test';
import { EDIT_OPERATION_LABELS } from '../../src/domain/edits';
import { EDIT_LABELS, editPictureName, jointName, versionName } from '../../src/features/edit/editLabels';
import { VIEWER_LABELS } from '../../src/features/outputs/viewerLabels';
import type { EditOperation, OutputRecord } from '../../src/api/types';
import type { AppDriver } from '../support/app';
import { expect } from '../support/fixtures';
import type { E2EBackend } from '../support/backend';

export class EditDriver {
	constructor(readonly app: AppDriver) {}

	get page(): Page {
		return this.app.page;
	}

	section(): Locator {
		return this.app.section('edit');
	}

	canvasRegion(): Locator {
		return this.section().getByRole('region', { name: EDIT_LABELS.canvasRegion, exact: true });
	}

	settings(): Locator {
		return this.section().getByRole('complementary', { name: EDIT_LABELS.settings, exact: true });
	}

	tools(): Locator {
		return this.section().getByRole('toolbar', { name: EDIT_LABELS.tools, exact: true });
	}

	tool(operation: EditOperation): Locator {
		return this.tools().getByRole('radio', { name: EDIT_OPERATION_LABELS[operation], exact: true });
	}

	canvas(): Locator {
		return this.section().getByRole('application', { name: EDIT_LABELS.canvas, exact: true });
	}

	canvasControls(): Locator {
		return this.section().getByRole('toolbar', { name: EDIT_LABELS.canvasControls, exact: true });
	}

	picture(outputId: string): Locator {
		return this.canvas().getByRole('img', { name: editPictureName(outputId), exact: true });
	}

	versions(): Locator {
		return this.section().getByRole('list', { name: EDIT_LABELS.versions, exact: true });
	}

	version(outputId: string): Locator {
		return this.versions().getByRole('button', { name: versionName(outputId), exact: true });
	}

	joint(figure: number, keypoint: number): Locator {
		return this.canvas().getByRole('button', { name: jointName(figure, keypoint), exact: true });
	}

	generateButton(): Locator {
		return this.settings().getByRole('button', { name: EDIT_LABELS.generate, exact: true });
	}

	prompt(): Locator {
		return this.settings().getByRole('textbox', { name: EDIT_LABELS.prompt, exact: true });
	}

	/** The Install button of what the edit uses, by the need's label ('Anime face detector', ...). */
	installButton(label: string | RegExp): Locator {
		return this.settings().getByRole('listitem').filter({ hasText: label }).getByRole('button', { name: /^Install/ });
	}

	/** Opens the output shown in Create in the Edit section (Edit in the viewer's output actions). */
	async openFromCreate(outputId: string): Promise<void> {
		const viewer = this.app.createRegion('viewer');
		await viewer.hover();
		await viewer.getByRole('toolbar', { name: VIEWER_LABELS.outputActions }).getByRole('button', { name: VIEWER_LABELS.edit, exact: true }).click();
		await expect(this.section()).toBeVisible();
		await expect(this.picture(outputId)).toBeVisible();
		await this.app.settle();
	}

	/** Paints a stroke on the canvas from `from` to `to` (fractions of the canvas box). */
	async paint(from: [number, number], to: [number, number]): Promise<void> {
		const box = await this.canvas().boundingBox();
		if (!box) {
			throw new Error('The canvas has no box');
		}
		const at = ([x, y]: [number, number]) => [box.x + box.width * x, box.y + box.height * y] as const;
		await this.page.mouse.move(...at(from));
		await this.page.mouse.down();
		for (let step = 1; step <= 8; step += 1) {
			const t = step / 8;
			await this.page.mouse.move(box.x + box.width * (from[0] + (to[0] - from[0]) * t), box.y + box.height * (from[1] + (to[1] - from[1]) * t));
		}
		await this.page.mouse.up();
	}

	/** Runs Generate edit and waits for the new version to be the picture; returns its output id. */
	async generate(backend: E2EBackend): Promise<string> {
		const before = await outputIds(backend);
		await this.generateButton().click();
		let created = '';
		await expect
			.poll(async () => {
				const ids = await outputIds(backend);
				created = ids.find((id) => !before.includes(id)) ?? '';
				return created;
			}, { timeout: 30_000 })
			.not.toBe('');
		await expect(this.picture(created)).toBeVisible({ timeout: 30_000 });
		// The edit has ended (Cancel shows while it runs).
		await expect(this.settings().getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
		return created;
	}
}

export async function backendOutput(backend: E2EBackend, outputId: string): Promise<OutputRecord> {
	return backend.get<OutputRecord>(`/api/outputs/${outputId}`);
}

export async function outputIds(backend: E2EBackend): Promise<string[]> {
	return (await backend.get<{ ids: string[] }>('/api/outputs')).ids;
}
