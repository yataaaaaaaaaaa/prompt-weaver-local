// Theme: the Fluent 2 web themes, chosen from the OS color scheme with live updates, plus the calm design tokens
// (src/ui/design.ts: surfaces for the window material). Single owner of the app theme choice (the Electron window
// background reads the same Fluent themes: electron/windowChrome.cjs).
//
// The calm tokens are extra keys of the theme object: FluentProvider writes every key of its theme as a CSS variable
// on the app root and on its portals, so `surfaces.layer` (var(--calmLayer)) resolves everywhere, menus included.
import { webDarkTheme, webLightTheme, type Theme } from '@fluentui/react-components';
import { useSyncExternalStore } from 'react';
import { desktop } from '../services/desktop';
import { calmTokenValues, type CalmTokens, type WindowMaterial } from '../ui/design';

export const DARK_COLOR_SCHEME_QUERY = '(prefers-color-scheme: dark)';

function darkSchemeQuery(): MediaQueryList | null {
	return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(DARK_COLOR_SCHEME_QUERY) : null;
}

function subscribe(onChange: () => void): () => void {
	const query = darkSchemeQuery();
	if (!query) {
		return () => undefined;
	}
	query.addEventListener('change', onChange);
	return () => query.removeEventListener('change', onChange);
}

function prefersDark(): boolean {
	return darkSchemeQuery()?.matches ?? false;
}

/** True while the OS asks for a dark color scheme (updates live). */
export function usePrefersDarkColorScheme(): boolean {
	return useSyncExternalStore(subscribe, prefersDark, () => false);
}

/** A Fluent theme with the calm design tokens. */
export type AppTheme = Theme & CalmTokens;

const THEMES = new Map<string, AppTheme>();

/** The Fluent 2 web theme of a color scheme with the calm tokens of the window material (one object per pair: the
 *  provider re-renders its CSS variables only when the theme object changes). */
export function themeFor(dark: boolean, material: WindowMaterial = 'none'): AppTheme {
	const key = `${dark ? 'dark' : 'light'}-${material}`;
	let theme = THEMES.get(key);
	if (!theme) {
		theme = { ...(dark ? webDarkTheme : webLightTheme), ...calmTokenValues(dark, material) };
		THEMES.set(key, theme);
	}
	return theme;
}

export type ColorScheme = 'light' | 'dark';

/** The window material the desktop app draws behind the page ('none' in the browser). */
export function windowMaterial(): WindowMaterial {
	return desktop.windowChrome().material;
}

/** The app theme matching the OS color scheme, or `forced` (component tests render a fixed theme). */
export function useAppTheme(forced?: ColorScheme): AppTheme {
	const prefersDark = usePrefersDarkColorScheme();
	return themeFor(forced === undefined ? prefersDark : forced === 'dark', windowMaterial());
}
