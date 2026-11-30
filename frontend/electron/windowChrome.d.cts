type WindowChrome = { material: 'mica' | 'none'; titleBar: 'overlay' | 'native' };
type TitleBarOverlay = { color: string; symbolColor: string; height: number };
type WindowLike = { setBackgroundColor(color: string): void; setTitleBarOverlay(overlay: TitleBarOverlay): void };
declare const windowChrome: {
	TITLE_BAR_HEIGHT: number;
	MICA_MIN_BUILD: number;
	CHROME_ENV: string;
	windowsBuild(release: string | undefined): number;
	windowChrome(platform: string, release: string, env?: Record<string, string | undefined>): WindowChrome;
	titleBarOverlay(chrome: WindowChrome, dark: boolean): TitleBarOverlay;
	browserWindowOptions(
		chrome: WindowChrome,
		dark: boolean,
	): { backgroundColor: string; backgroundMaterial?: 'mica'; titleBarStyle?: 'hidden'; titleBarOverlay?: TitleBarOverlay };
	applyScheme(window: WindowLike, chrome: WindowChrome, dark: boolean): void;
	rendererArguments(chrome: WindowChrome): string[];
	parseRendererArguments(argv: readonly unknown[] | undefined): WindowChrome;
};
export = windowChrome;
