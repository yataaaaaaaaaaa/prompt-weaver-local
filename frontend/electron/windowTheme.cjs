// Colors of the Electron window: its background is the window canvas of the calm design system (src/ui/design.ts,
// the canvas token of each color scheme named in src/ui/windowCanvas.json) of the Fluent 2 web theme matching the OS
// scheme, so the window never flashes another color while loading; the title bar buttons (window controls overlay)
// are drawn in the theme's text color. @fluentui/react-theme is the package @fluentui/react-components re-exports its
// themes from; requiring it directly avoids loading every component in the main process.
const { webDarkTheme, webLightTheme } = require('@fluentui/react-theme');
const canvas = require('../src/ui/windowCanvas.json');

/** @param {boolean} dark */
function schemeOf(dark) {
	return { theme: dark ? webDarkTheme : webLightTheme, tokens: dark ? canvas.dark : canvas.light };
}

/** @param {boolean} dark */
function windowBackgroundColor(dark) {
	const { theme, tokens } = schemeOf(dark);
	return theme[tokens.background];
}

/** @param {boolean} dark */
function windowForegroundColor(dark) {
	const { theme, tokens } = schemeOf(dark);
	return theme[tokens.foreground];
}

module.exports = { windowBackgroundColor, windowForegroundColor };
