// @vitest-environment node
// How the desktop window is drawn: the Windows build decides the backdrop material (Mica from Windows 11 22H2), Windows
// gets the app's own title bar under the system caption buttons, other systems and PROMPT_WEAVER_WINDOW_CHROME=native
// keep the native frame; the BrowserWindow options and the live color scheme updates of each chrome; the command line
// argument that tells the renderer its chrome.
import { describe, expect, it, vi } from 'vitest';
import windowChrome from './windowChrome.cjs';
import windowTheme from './windowTheme.cjs';

const MICA = { material: 'mica', titleBar: 'overlay' } as const;
const SOLID_OVERLAY = { material: 'none', titleBar: 'overlay' } as const;
const NATIVE = { material: 'none', titleBar: 'native' } as const;
const TRANSPARENT = '#00000000';

/** A BrowserWindow stand-in recording the scheme updates. */
function fakeWindow() {
	return { setBackgroundColor: vi.fn(), setTitleBarOverlay: vi.fn() };
}

describe('windowsBuild', () => {
	it('reads the build number of a Windows release string', () => {
		expect(windowChrome.windowsBuild('10.0.22631')).toBe(22631);
		expect(windowChrome.windowsBuild('10.0.19045')).toBe(19045);
	});

	it('is 0 when the release has no build number', () => {
		expect(windowChrome.windowsBuild(undefined)).toBe(0);
		expect(windowChrome.windowsBuild('')).toBe(0);
		expect(windowChrome.windowsBuild('10.0')).toBe(0);
		expect(windowChrome.windowsBuild('10.0.beta')).toBe(0);
	});
});

describe('windowChrome', () => {
	it('draws Mica and the app title bar from Windows 11 22H2 (build 22621)', () => {
		expect(windowChrome.MICA_MIN_BUILD).toBe(22621);
		expect(windowChrome.windowChrome('win32', '10.0.22621')).toEqual(MICA);
		expect(windowChrome.windowChrome('win32', '10.0.26100')).toEqual(MICA);
	});

	it('keeps the app title bar on a solid canvas on older Windows', () => {
		expect(windowChrome.windowChrome('win32', '10.0.22000')).toEqual(SOLID_OVERLAY);
		expect(windowChrome.windowChrome('win32', '10.0.19045')).toEqual(SOLID_OVERLAY);
		expect(windowChrome.windowChrome('win32', 'unknown')).toEqual(SOLID_OVERLAY);
	});

	it('keeps the native frame on other systems', () => {
		expect(windowChrome.windowChrome('darwin', '24.1.0')).toEqual(NATIVE);
		expect(windowChrome.windowChrome('linux', '6.8.0')).toEqual(NATIVE);
	});

	it('keeps the native frame on Windows when PROMPT_WEAVER_WINDOW_CHROME=native', () => {
		expect(windowChrome.CHROME_ENV).toBe('PROMPT_WEAVER_WINDOW_CHROME');
		expect(windowChrome.windowChrome('win32', '10.0.26100', { PROMPT_WEAVER_WINDOW_CHROME: 'native' })).toEqual(NATIVE);
		expect(windowChrome.windowChrome('win32', '10.0.26100', { PROMPT_WEAVER_WINDOW_CHROME: 'other' })).toEqual(MICA);
	});
});

describe('browserWindowOptions', () => {
	it('with Mica: a transparent window with the Mica material and transparent caption buttons over the app title bar', () => {
		for (const dark of [true, false]) {
			expect(windowChrome.browserWindowOptions(MICA, dark)).toEqual({
				backgroundColor: TRANSPARENT,
				backgroundMaterial: 'mica',
				titleBarStyle: 'hidden',
				titleBarOverlay: { color: TRANSPARENT, symbolColor: windowTheme.windowForegroundColor(dark), height: 40 },
			});
		}
		expect(windowChrome.TITLE_BAR_HEIGHT).toBe(40);
	});

	it('without Mica: the solid canvas color behind the page and behind the caption buttons', () => {
		for (const dark of [true, false]) {
			const canvas = windowTheme.windowBackgroundColor(dark);
			expect(windowChrome.browserWindowOptions(SOLID_OVERLAY, dark)).toEqual({
				backgroundColor: canvas,
				titleBarStyle: 'hidden',
				titleBarOverlay: { color: canvas, symbolColor: windowTheme.windowForegroundColor(dark), height: 40 },
			});
		}
	});

	it('with the native frame: only the canvas color', () => {
		expect(windowChrome.browserWindowOptions(NATIVE, true)).toEqual({ backgroundColor: windowTheme.windowBackgroundColor(true) });
		expect(windowChrome.browserWindowOptions(NATIVE, false)).toEqual({ backgroundColor: windowTheme.windowBackgroundColor(false) });
	});
});

describe('applyScheme', () => {
	it('with Mica: recolors only the caption buttons (the backdrop follows the system)', () => {
		const window = fakeWindow();
		windowChrome.applyScheme(window, MICA, false);
		expect(window.setBackgroundColor).not.toHaveBeenCalled();
		expect(window.setTitleBarOverlay).toHaveBeenCalledWith({
			color: TRANSPARENT,
			symbolColor: windowTheme.windowForegroundColor(false),
			height: 40,
		});
	});

	it('without Mica: recolors the background and the caption buttons', () => {
		const window = fakeWindow();
		windowChrome.applyScheme(window, SOLID_OVERLAY, true);
		expect(window.setBackgroundColor).toHaveBeenCalledWith(windowTheme.windowBackgroundColor(true));
		expect(window.setTitleBarOverlay).toHaveBeenCalledWith({
			color: windowTheme.windowBackgroundColor(true),
			symbolColor: windowTheme.windowForegroundColor(true),
			height: 40,
		});
	});

	it('with the native frame: recolors only the background (there is no overlay)', () => {
		const window = fakeWindow();
		windowChrome.applyScheme(window, NATIVE, false);
		expect(window.setBackgroundColor).toHaveBeenCalledWith(windowTheme.windowBackgroundColor(false));
		expect(window.setTitleBarOverlay).not.toHaveBeenCalled();
	});
});

describe('renderer arguments', () => {
	it('round-trips every chrome through the command line of the renderer', () => {
		for (const chrome of [MICA, SOLID_OVERLAY, NATIVE]) {
			const argv = ['electron.exe', '--type=renderer', ...windowChrome.rendererArguments(chrome), '--other'];
			expect(windowChrome.parseRendererArguments(argv)).toEqual(chrome);
		}
	});

	it('passes the chrome as one argument', () => {
		expect(windowChrome.rendererArguments(MICA)).toEqual(['--prompt-weaver-window-chrome=mica,overlay']);
	});

	it('falls back to the native chrome without the argument', () => {
		expect(windowChrome.parseRendererArguments(undefined)).toEqual(NATIVE);
		expect(windowChrome.parseRendererArguments([])).toEqual(NATIVE);
		expect(windowChrome.parseRendererArguments(['electron.exe', 42, null])).toEqual(NATIVE);
	});

	it('reads unknown values of the argument as no material and the native title bar', () => {
		expect(windowChrome.parseRendererArguments(['--prompt-weaver-window-chrome=glass,floating'])).toEqual(NATIVE);
		expect(windowChrome.parseRendererArguments(['--prompt-weaver-window-chrome='])).toEqual(NATIVE);
		expect(windowChrome.parseRendererArguments(['--prompt-weaver-window-chrome=mica'])).toEqual({ material: 'mica', titleBar: 'native' });
	});
});
