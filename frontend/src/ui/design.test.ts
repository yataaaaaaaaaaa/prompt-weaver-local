// The calm design system's tokens (src/ui/design.ts, src/ui/calmTokens.ts): every token has a value in every theme
// and window material; the solid canvas is the Fluent token named in windowCanvas.json (shared with the Electron
// window background); over Mica the canvas is transparent and the layers translucent; the layers step up from the
// canvas; the references are CSS variables of the theme.
import { webDarkTheme, webLightTheme } from '@fluentui/react-components';
import { describe, expect, it } from 'vitest';
import { CALM_TOKEN_NAMES, surfaces } from './calmTokens';
import { CALM_TOKEN_VALUES, calmTokenValues } from './design';
import windowCanvas from './windowCanvas.json';

describe('calm tokens', () => {
	it('has a value for every token in every theme and window material', () => {
		for (const scheme of ['dark', 'light'] as const) {
			for (const material of ['none', 'mica'] as const) {
				const values = CALM_TOKEN_VALUES[scheme][material];
				expect(Object.keys(values).sort()).toEqual([...CALM_TOKEN_NAMES].sort());
				for (const name of CALM_TOKEN_NAMES) {
					expect(values[name], `${scheme} ${material} ${name}`).toMatch(/\S/);
				}
			}
		}
	});

	it('paints the solid canvas with the Fluent token windowCanvas.json names (the Electron window background too)', () => {
		expect(calmTokenValues(true, 'none').calmCanvas).toBe(webDarkTheme[windowCanvas.dark.background as keyof typeof webDarkTheme]);
		expect(calmTokenValues(false, 'none').calmCanvas).toBe(webLightTheme[windowCanvas.light.background as keyof typeof webLightTheme]);
	});

	it('lets Mica show through: a transparent canvas and translucent layers and cards', () => {
		for (const dark of [true, false]) {
			const mica = calmTokenValues(dark, 'mica');
			expect(mica.calmCanvas).toBe('transparent');
			expect(mica.calmLayer).toMatch(/^rgba\(/);
			expect(mica.calmCard).toMatch(/^rgba\(/);
		}
	});

	it('steps the solid layers up from the canvas (no two levels alike)', () => {
		for (const dark of [true, false]) {
			const values = calmTokenValues(dark, 'none');
			expect(new Set([values.calmCanvas, values.calmLayer, values.calmStage]).size).toBe(3);
			expect(values.calmCard).not.toBe(values.calmLayer);
		}
	});

	it('refers to the theme CSS variables of the tokens', () => {
		expect(surfaces.layer).toBe('var(--calmLayer)');
		expect(surfaces.card).toBe('var(--calmCard)');
		expect(surfaces.canvas).toBe('var(--calmCanvas)');
	});
});
