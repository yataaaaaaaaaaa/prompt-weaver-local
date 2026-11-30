// How the desktop window is drawn, Windows 11 style (README "Calm design"):
//
// - Material: on Windows 11 22H2 and later (build 22621+, the first with system backdrop materials) the window gets the
//   Mica backdrop (BrowserWindow backgroundMaterial 'mica') behind a transparent page: the renderer then paints its
//   canvas transparent and its panes translucent (src/ui/design.ts). Elsewhere the window background is the solid
//   canvas color of the theme (windowTheme.cjs).
// - Title bar: on Windows the app draws its own title bar (titleBarStyle 'hidden'); the system keeps drawing the
//   minimize / maximize / close buttons over it (titleBarOverlay, in the theme's colors, transparent over Mica), and
//   the renderer leaves room for them and makes its title bar draggable (src/shell/TitleBar.tsx). Other systems keep
//   their native frame.
// - PROMPT_WEAVER_WINDOW_CHROME=native turns both off (the classic framed window).
//
// The renderer learns the chrome from one command line argument of its process (rendererArguments ->
// preload.cjs -> window.promptWeaverDesktop.windowChrome).
const { windowBackgroundColor, windowForegroundColor } = require('./windowTheme.cjs');

/** Height of the title bar area (the window controls overlay and the renderer's title bar). */
const TITLE_BAR_HEIGHT = 40;
/** Windows 11 22H2: the first build with system backdrop materials. */
const MICA_MIN_BUILD = 22621;
const TRANSPARENT = '#00000000';
const ARGUMENT_PREFIX = '--prompt-weaver-window-chrome=';
const CHROME_ENV = 'PROMPT_WEAVER_WINDOW_CHROME';

/** @typedef {{ material: 'mica' | 'none', titleBar: 'overlay' | 'native' }} WindowChrome */

/** @type {WindowChrome} */
const NATIVE_CHROME = { material: 'none', titleBar: 'native' };

/** The build number of a Windows release string ('10.0.22631' -> 22631; 0 when unknown). */
function windowsBuild(release) {
	const build = Number(String(release ?? '').split('.')[2]);
	return Number.isInteger(build) ? build : 0;
}

/**
 * The chrome of the window on this system.
 * @param {string} platform process.platform
 * @param {string} release os.release()
 * @param {Record<string, string | undefined>} env process.env
 * @returns {WindowChrome}
 */
function windowChrome(platform, release, env = {}) {
	if (platform !== 'win32' || env[CHROME_ENV] === 'native') {
		return NATIVE_CHROME;
	}
	return { material: windowsBuild(release) >= MICA_MIN_BUILD ? 'mica' : 'none', titleBar: 'overlay' };
}

/** The window controls overlay (system caption buttons) of a chrome and scheme. */
function titleBarOverlay(chrome, dark) {
	return {
		color: chrome.material === 'mica' ? TRANSPARENT : windowBackgroundColor(dark),
		symbolColor: windowForegroundColor(dark),
		height: TITLE_BAR_HEIGHT,
	};
}

/** The BrowserWindow options of a chrome and scheme (background, material, title bar). */
function browserWindowOptions(chrome, dark) {
	const options = { backgroundColor: chrome.material === 'mica' ? TRANSPARENT : windowBackgroundColor(dark) };
	if (chrome.material === 'mica') {
		options.backgroundMaterial = 'mica';
	}
	if (chrome.titleBar === 'overlay') {
		options.titleBarStyle = 'hidden';
		options.titleBarOverlay = titleBarOverlay(chrome, dark);
	}
	return options;
}

/** Applies a color scheme change to an open window (its background without Mica, its caption buttons). */
function applyScheme(window, chrome, dark) {
	if (chrome.material !== 'mica') {
		window.setBackgroundColor(windowBackgroundColor(dark));
	}
	if (chrome.titleBar === 'overlay') {
		window.setTitleBarOverlay(titleBarOverlay(chrome, dark));
	}
}

/** webPreferences.additionalArguments telling the renderer its chrome. */
function rendererArguments(chrome) {
	return [`${ARGUMENT_PREFIX}${chrome.material},${chrome.titleBar}`];
}

/** The chrome named by the renderer's command line (the native chrome when absent or unknown). */
function parseRendererArguments(argv) {
	const argument = (argv ?? []).find((value) => typeof value === 'string' && value.startsWith(ARGUMENT_PREFIX));
	if (!argument) {
		return NATIVE_CHROME;
	}
	const [material, titleBar] = argument.slice(ARGUMENT_PREFIX.length).split(',');
	return {
		material: material === 'mica' ? 'mica' : 'none',
		titleBar: titleBar === 'overlay' ? 'overlay' : 'native',
	};
}

module.exports = {
	TITLE_BAR_HEIGHT,
	MICA_MIN_BUILD,
	CHROME_ENV,
	windowsBuild,
	windowChrome,
	titleBarOverlay,
	browserWindowOptions,
	applyScheme,
	rendererArguments,
	parseRendererArguments,
};
