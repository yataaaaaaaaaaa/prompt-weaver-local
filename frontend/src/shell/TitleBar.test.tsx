// The app's own title bar (src/shell/TitleBar.tsx): drawn only when the desktop app hides the system title bar
// (window chrome 'overlay'), as a drag region with the app's name; nothing in the browser or with the native frame.
// The theme follows the window material too: transparent canvas over Mica.
import { renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { themeFor, useAppTheme } from '../app/theme';
import type { DesktopBridge, WindowChrome } from '../services/desktop';
import { renderWithProviders } from '../test/render';
import { APP_TITLE, TitleBar } from './TitleBar';

function installBridge(windowChrome: WindowChrome | undefined): void {
	const bridge: DesktopBridge = {
		platform: 'win32',
		windowChrome,
		pickDirectory: async () => null,
		pickFile: async () => null,
		pickFiles: async () => [],
	};
	vi.stubGlobal('promptWeaverDesktop', bridge);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('TitleBar', () => {
	it('is not drawn in the browser', () => {
		const { container } = renderWithProviders(<TitleBar />);

		expect(container.querySelector('[data-title-bar]')).toBeNull();
	});

	it('is not drawn with the native frame, nor by a desktop app that does not say how its window is drawn', () => {
		installBridge({ material: 'mica', titleBar: 'native' });
		const { container, rerender } = renderWithProviders(<TitleBar />);
		expect(container.querySelector('[data-title-bar]')).toBeNull();

		installBridge(undefined);
		rerender(<TitleBar />);
		expect(container.querySelector('[data-title-bar]')).toBeNull();
	});

	it('is a drag region with the app name when the window controls overlay is used', () => {
		installBridge({ material: 'mica', titleBar: 'overlay' });
		const { container } = renderWithProviders(<TitleBar />);

		const bar = container.querySelector<HTMLElement>('[data-title-bar]');
		expect(bar).not.toBeNull();
		expect(bar!.style.getPropertyValue('-webkit-app-region') || (bar!.style as unknown as Record<string, string>).WebkitAppRegion).toBe('drag');
		expect(screen.getByText(APP_TITLE)).toBeInTheDocument();
	});
});

describe('the theme and the window material', () => {
	it('uses a transparent canvas over Mica and the solid one elsewhere', () => {
		installBridge({ material: 'mica', titleBar: 'overlay' });
		const { result } = renderHook(() => useAppTheme('dark'));
		expect(result.current).toBe(themeFor(true, 'mica'));
		expect(result.current.calmCanvas).toBe('transparent');

		vi.unstubAllGlobals();
		const { result: browser } = renderHook(() => useAppTheme('dark'));
		expect(browser.current).toBe(themeFor(true, 'none'));
		expect(browser.current.calmCanvas).not.toBe('transparent');
	});
});
