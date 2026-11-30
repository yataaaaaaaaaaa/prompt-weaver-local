// @vitest-environment node
// Colors of the Electron window: the background is the window canvas of the calm design system (the Fluent token named
// in src/ui/windowCanvas.json, the same value the renderer paints as surfaces.canvas without Mica), and the title bar
// buttons are drawn in the theme's text color.
import { webDarkTheme, webLightTheme } from '@fluentui/react-components';
import { describe, expect, it } from 'vitest';
import { calmTokenValues } from '../src/ui/design';
import windowCanvas from '../src/ui/windowCanvas.json';
import windowTheme from './windowTheme.cjs';

describe('Electron window background', () => {
	it('is the window canvas token of the matching Fluent theme', () => {
		expect(windowCanvas.dark.background).toBe('colorNeutralBackground2');
		expect(windowCanvas.light.background).toBe('colorNeutralBackground4');
		expect(windowTheme.windowBackgroundColor(true)).toBe(webDarkTheme.colorNeutralBackground2);
		expect(windowTheme.windowBackgroundColor(false)).toBe(webLightTheme.colorNeutralBackground4);
	});

	it('is the canvas the renderer paints without Mica, so the window never flashes another color', () => {
		expect(windowTheme.windowBackgroundColor(true)).toBe(calmTokenValues(true, 'none').calmCanvas);
		expect(windowTheme.windowBackgroundColor(false)).toBe(calmTokenValues(false, 'none').calmCanvas);
	});
});

describe('Electron window foreground', () => {
	it('is the primary text color of the matching Fluent theme (the title bar buttons)', () => {
		expect(windowTheme.windowForegroundColor(true)).toBe(webDarkTheme.colorNeutralForeground1);
		expect(windowTheme.windowForegroundColor(false)).toBe(webLightTheme.colorNeutralForeground1);
		expect(windowTheme.windowForegroundColor(true)).not.toBe(windowTheme.windowForegroundColor(false));
	});
});
