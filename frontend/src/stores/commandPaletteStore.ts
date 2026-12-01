// Command palette store: whether the palette (Ctrl+K) is open and what is typed in it. Its entries are read from the
// owning stores when it is shown (src/app/commandPalette.ts) and searched by src/domain/commandPalette.ts: nothing else
// is kept here. Not persisted.
import { create } from 'zustand';

export type CommandPaletteState = {
	open: boolean;
	query: string;
};

export type CommandPaletteActions = {
	/** Opens the palette with an empty query (Ctrl+K). */
	openPalette: () => void;
	close: () => void;
	setQuery: (query: string) => void;
};

export const useCommandPaletteStore = create<CommandPaletteState & CommandPaletteActions>()((set) => ({
	open: false,
	query: '',
	openPalette: () => set({ open: true, query: '' }),
	close: () => set({ open: false }),
	setQuery: (query) => set({ query }),
}));
