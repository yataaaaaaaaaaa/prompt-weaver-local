// @vitest-environment node
// The module boundaries of .dependency-cruiser.cjs, checked with the unit tests (also `npm run check:arch`): domain/ is
// pure, stores never import views, ui/ never imports features or stores, features never import the shell, and there is
// no dependency cycle anywhere (stores included). A failure lists each violation (rule, from, to).
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cruise, type ICruiseResult } from 'dependency-cruiser';
import { describe, expect, it } from 'vitest';

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('module boundaries (.dependency-cruiser.cjs)', () => {
	it('has no violation', async () => {
		const require = createRequire(import.meta.url);
		const config = require(path.join(FRONTEND, '.dependency-cruiser.cjs'));
		const cwd = process.cwd();
		process.chdir(FRONTEND);
		try {
			const result = await cruise(['src'], { ...config.options, ruleSet: { forbidden: config.forbidden }, validate: true });
			const output = result.output as ICruiseResult;
			const violations = output.summary.violations.map(
				(violation) => `${violation.rule.name}: ${violation.from} -> ${violation.to}${violation.cycle ? ` (${violation.cycle.map((step) => step.name).join(' -> ')})` : ''}`,
			);
			expect(violations).toEqual([]);
			expect(output.summary.totalCruised).toBeGreaterThan(200);
		} finally {
			process.chdir(cwd);
		}
	}, 120_000);
});
