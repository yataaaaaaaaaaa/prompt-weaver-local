// Electron preload bridge (frontend/electron/preload.cjs exposes window.promptWeaverDesktop).
// Single owner of the bridge type. Absent in the browser (`launcher --web`): pickers resolve to
// null/[] and `isAvailable()` is false, so stores can tell the user dialogs need the desktop app (or, to save a file,
// download it instead: src/services/download.ts).

export type FileFilter = { name: string; extensions: string[] };

export type PickOptions = {
	defaultPath?: string | null;
	title?: string;
	filters?: FileFilter[];
};

export type SaveTextOptions = PickOptions & {
	/** The text written to the picked file (UTF-8). */
	content: string;
};

/** How the desktop window is drawn (frontend/electron/windowChrome.cjs): the backdrop material behind the page
 *  ('mica': Windows 11 Mica, the page's canvas is transparent) and the title bar ('overlay': the app draws its own
 *  title bar under the window controls; 'native': the system draws it). */
export type WindowChrome = {
	material: 'mica' | 'none';
	titleBar: 'overlay' | 'native';
};

/** The browser (no desktop app): no backdrop material, the browser's own frame. */
export const BROWSER_WINDOW_CHROME: WindowChrome = { material: 'none', titleBar: 'native' };

export type DesktopBridge = {
	platform: string;
	/** Absent in desktop apps older than the window chrome (treated as BROWSER_WINDOW_CHROME). */
	windowChrome?: WindowChrome;
	pickDirectory: (options?: PickOptions) => Promise<string | null>;
	pickFile: (options?: PickOptions) => Promise<string | null>;
	pickFiles: (options?: PickOptions) => Promise<string[]>;
	/** Save dialog, then writes `content` there (frontend/electron/saveTextFile.cjs); null when cancelled. */
	saveTextFile?: (options: SaveTextOptions) => Promise<string | null>;
	/** Electron menu commands (ids from src/app/keymap.json). Returns an unsubscribe function. */
	onCommand?: (callback: (command: string) => void) => (() => void) | void;
};

function bridge(): DesktopBridge | null {
	if (typeof window === 'undefined') {
		return null;
	}
	return (window as unknown as { promptWeaverDesktop?: DesktopBridge }).promptWeaverDesktop ?? null;
}

export const desktop = {
	isAvailable: (): boolean => bridge() != null,
	/** How the window is drawn (fixed for the window's life). */
	windowChrome: (): WindowChrome => bridge()?.windowChrome ?? BROWSER_WINDOW_CHROME,
	pickDirectory: async (options?: PickOptions): Promise<string | null> => (await bridge()?.pickDirectory(options)) ?? null,
	pickFile: async (options?: PickOptions): Promise<string | null> => (await bridge()?.pickFile(options)) ?? null,
	pickFiles: async (options?: PickOptions): Promise<string[]> => (await bridge()?.pickFiles(options)) ?? [],
	/** Opens a web page outside the app: the system browser in the desktop app (electron/externalLinks.cjs), a new tab
	 *  in a browser. */
	openLink: (url: string): void => {
		window.open(url, '_blank', 'noopener,noreferrer');
	},
	/** The path written, null when cancelled (or without the desktop app). */
	saveTextFile: async (options: SaveTextOptions): Promise<string | null> => (await bridge()?.saveTextFile?.(options)) ?? null,
	onCommand: (callback: (command: string) => void): (() => void) => {
		const unsubscribe = bridge()?.onCommand?.(callback);
		return typeof unsubscribe === 'function' ? unsubscribe : () => undefined;
	},
};
