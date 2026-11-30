// The app theme: the Fluent 2 web theme of the OS color scheme (live updates) with the calm design tokens of the window
// material added (src/ui/design.ts), one stable object per scheme and material.
import { webDarkTheme, webLightTheme } from '@fluentui/react-components';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CALM_TOKEN_NAMES, calmTokenValues } from '../ui/design';
import { DARK_COLOR_SCHEME_QUERY, themeFor, useAppTheme } from './theme';

/** A controllable MediaQueryList for (prefers-color-scheme: dark). */
function installColorScheme(initiallyDark: boolean) {
	const listeners = new Set<(event: MediaQueryListEvent) => void>();
	const query = {
		matches: initiallyDark,
		media: DARK_COLOR_SCHEME_QUERY,
		onchange: null,
		addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener)),
		removeEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener)),
		addListener: () => undefined,
		removeListener: () => undefined,
		dispatchEvent: () => false,
	};
	const matchMedia = vi.fn(() => query as unknown as MediaQueryList);
	vi.stubGlobal('matchMedia', matchMedia);
	return {
		query,
		matchMedia,
		listeners,
		setDark(dark: boolean) {
			query.matches = dark;
			listeners.forEach((listener) => listener({ matches: dark } as MediaQueryListEvent));
		},
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('themeFor', () => {
	it('is the Fluent web theme of the scheme with the calm tokens of the material', () => {
		expect(themeFor(true)).toEqual({ ...webDarkTheme, ...calmTokenValues(true, 'none') });
		expect(themeFor(false)).toEqual({ ...webLightTheme, ...calmTokenValues(false, 'none') });
		expect(themeFor(true, 'mica')).toEqual({ ...webDarkTheme, ...calmTokenValues(true, 'mica') });
		expect(themeFor(false, 'mica')).toEqual({ ...webLightTheme, ...calmTokenValues(false, 'mica') });
	});

	it('keeps every Fluent token and adds every calm token', () => {
		const theme = themeFor(true);
		expect(theme.colorBrandBackground).toBe(webDarkTheme.colorBrandBackground);
		expect(theme.colorNeutralForeground1).toBe(webDarkTheme.colorNeutralForeground1);
		for (const name of CALM_TOKEN_NAMES) {
			expect(theme[name], name).toBeTruthy();
		}
		expect(themeFor(false).calmCanvas).not.toBe(themeFor(true).calmCanvas);
	});

	it('paints a transparent canvas over Mica and a solid one without', () => {
		expect(themeFor(true, 'mica').calmCanvas).toBe('transparent');
		expect(themeFor(false, 'mica').calmCanvas).toBe('transparent');
		expect(themeFor(true, 'none').calmCanvas).toBe(webDarkTheme.colorNeutralBackground2);
		expect(themeFor(false, 'none').calmCanvas).toBe(webLightTheme.colorNeutralBackground4);
	});

	it('returns the same object for the same scheme and material (no needless provider re-render)', () => {
		expect(themeFor(true)).toBe(themeFor(true, 'none'));
		expect(themeFor(false, 'mica')).toBe(themeFor(false, 'mica'));
		expect(themeFor(true, 'mica')).not.toBe(themeFor(true, 'none'));
		expect(themeFor(true)).not.toBe(themeFor(false));
	});

	it('leaves the Fluent web themes untouched', () => {
		themeFor(true, 'mica');
		expect('calmCanvas' in webDarkTheme).toBe(false);
		expect('calmCanvas' in webLightTheme).toBe(false);
	});
});

describe('useAppTheme', () => {
	it('uses the Fluent web light theme when the OS prefers light', () => {
		const scheme = installColorScheme(false);
		const { result } = renderHook(() => useAppTheme());
		expect(result.current).toBe(themeFor(false));
		expect(result.current.colorNeutralBackground1).toBe(webLightTheme.colorNeutralBackground1);
		expect(scheme.matchMedia).toHaveBeenCalledWith(DARK_COLOR_SCHEME_QUERY);
	});

	it('uses the Fluent web dark theme when the OS prefers dark', () => {
		installColorScheme(true);
		const { result } = renderHook(() => useAppTheme());
		expect(result.current).toBe(themeFor(true));
		expect(result.current.colorNeutralBackground1).toBe(webDarkTheme.colorNeutralBackground1);
	});

	it('follows live color scheme changes and unsubscribes on unmount', () => {
		const scheme = installColorScheme(false);
		const { result, unmount } = renderHook(() => useAppTheme());

		act(() => scheme.setDark(true));
		expect(result.current).toBe(themeFor(true));

		act(() => scheme.setDark(false));
		expect(result.current).toBe(themeFor(false));

		unmount();
		expect(scheme.listeners.size).toBe(0);
	});

	it('renders a forced scheme whatever the OS prefers', () => {
		installColorScheme(false);
		const { result } = renderHook(() => useAppTheme('dark'));
		expect(result.current).toBe(themeFor(true));
	});

	it('uses the calm tokens of the window material of the desktop app', () => {
		installColorScheme(true);
		vi.stubGlobal('promptWeaverDesktop', { platform: 'win32', windowChrome: { material: 'mica', titleBar: 'overlay' } });
		const { result } = renderHook(() => useAppTheme());
		expect(result.current).toBe(themeFor(true, 'mica'));
		expect(result.current.calmCanvas).toBe('transparent');
	});
});
