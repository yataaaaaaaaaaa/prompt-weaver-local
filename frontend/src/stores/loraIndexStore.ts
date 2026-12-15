// LoRA index store: the frontend copy of the backend's LoRA index (the LoRA files of the LoRA folders, which of the
// library's LoRA files are missing, the selected model's family; backend/app/services/lora_index.py), the scans and the
// user's own LoRA folders. The LoRA picker's options and ranking are src/domain/loraIndex.ts; picking puts the file into
// the library (libraryStore.addLoraFile). Not persisted: the backend keeps the index.
//
// When it scans: at startup (sessionStore, in the background), when a LoRA picker opens, on Rescan and after the folders
// change. A scan only stats unchanged files (the backend reads new or changed ones), so it is cheap to repeat.
import { useMemo } from 'react';
import { create } from 'zustand';
import { api } from '../api/client';
import type { LoraIndex } from '../api/types';
import { isLoraFileMissing, loraPickerOptions, missingPathKeys, rankLoraOptions, type LoraPickerOption, type RankedLoraOptions } from '../domain/loraIndex';
import { samePath } from '../domain/paths';
import { desktop } from '../services/desktop';
import { DESKTOP_DIALOGS_UNAVAILABLE, selectSelectedModel, useLibraryStore } from './libraryStore';
import { describeError, useNotificationsStore } from './notificationsStore';

export type LoraIndexState = {
	/** The last scan's answer; null before the first one. */
	index: LoraIndex | null;
	/** A scan is running. */
	scanning: boolean;
	/** Why the last scan failed (the picker says so); null after a success. */
	error: string | null;
	/** Why the last change of the folders was refused (the folder field shows it); null otherwise. */
	folderError: string | null;
};

export type LoraIndexActions = {
	/** Scans the LoRA folders, checking the library's LoRA files and the selected model's family. A call while a scan
	 *  runs joins it. Never rejects: a failure is kept in `error`. */
	refresh: () => Promise<void>;
	/** Sets the user's own LoRA folders (the backend checks each exists), then scans. False when refused (folderError). */
	setFolders: (folders: readonly string[]) => Promise<boolean>;
	/** Adds a folder to the user's LoRA folders (setFolders). */
	addFolder: (folder: string) => Promise<boolean>;
	/** Removes one of the user's LoRA folders (setFolders). */
	removeFolder: (folder: string) => Promise<boolean>;
	/** Desktop folder dialog (starting in the library's last LoRA folder), then addFolder. False when cancelled. */
	browseFolder: () => Promise<boolean>;
	/** The library entry of a picked option: its own, else the file put into the library (libraryStore.addLoraFile). */
	pickLora: (option: LoraPickerOption) => string;
};

export type LoraIndexStore = LoraIndexState & LoraIndexActions;

/** The user's own folders of an index (the app's LoRA folder is always scanned and never listed in a change). */
function userFolders(index: LoraIndex | null): string[] {
	return (index?.folders ?? []).filter((folder) => !folder.builtin).map((folder) => folder.path);
}

export const useLoraIndexStore = create<LoraIndexStore>()((set, get) => {
	let running: Promise<void> | null = null;

	const scan = async (): Promise<void> => {
		const library = useLibraryStore.getState();
		set({ scanning: true });
		try {
			const index = await api.scanLoras({
				check_paths: library.loras.map((lora) => lora.path),
				model_path: selectSelectedModel(library)?.path ?? null,
			});
			set({ index, scanning: false, error: null });
		} catch (error) {
			set({ scanning: false, error: describeError(error) });
		}
	};

	return {
		index: null,
		scanning: false,
		error: null,
		folderError: null,
		refresh: () => {
			running ??= scan().finally(() => {
				running = null;
			});
			return running;
		},
		setFolders: async (folders) => {
			try {
				await api.setLoraFolders([...folders]);
			} catch (error) {
				set({ folderError: describeError(error) });
				return false;
			}
			set({ folderError: null });
			await running;
			await get().refresh();
			return true;
		},
		addFolder: (folder) => {
			const current = userFolders(get().index);
			const trimmed = folder.trim();
			if (!trimmed) {
				return Promise.resolve(false);
			}
			return get().setFolders(current.some((known) => samePath(known, trimmed)) ? current : [...current, trimmed]);
		},
		removeFolder: (folder) => get().setFolders(userFolders(get().index).filter((known) => !samePath(known, folder))),
		browseFolder: async () => {
			if (!desktop.isAvailable()) {
				useNotificationsStore.getState().notify('warning', DESKTOP_DIALOGS_UNAVAILABLE);
				return false;
			}
			const folder = await desktop.pickDirectory({ defaultPath: useLibraryStore.getState().lastLoraDir, title: 'Add a LoRA folder' });
			return folder ? get().addFolder(folder) : false;
		},
		pickLora: (option) => option.loraId ?? useLibraryStore.getState().addLoraFile(option.path),
	};
});

// ---------------------------------------------------------------------------
// Selectors / hooks
// ---------------------------------------------------------------------------

/** The path keys of the files the current index answered missing: one set per index, shared by every row. */
let missingOf: { index: LoraIndex | null; keys: ReadonlySet<string> } = { index: null, keys: missingPathKeys(null) };
const selectMissingKeys = (state: LoraIndexState): ReadonlySet<string> => {
	if (missingOf.index !== state.index) {
		missingOf = { index: state.index, keys: missingPathKeys(state.index) };
	}
	return missingOf.keys;
};

/** The library LoRA's file was missing at the last scan (moved or deleted). False for an unknown id. */
export function useIsLoraFileMissing(loraId: string): boolean {
	const missingKeys = useLoraIndexStore(selectMissingKeys);
	const path = useLibraryStore((state) => state.loras.find((lora) => lora.id === loraId)?.path ?? null);
	return path !== null && isLoraFileMissing({ path }, missingKeys);
}

/** What the LoRA picker shows for `query` (src/domain/loraIndex.ts rankLoraOptions over loraPickerOptions: the indexed
 *  files and the library LoRAs outside the folders, the selected model's family first). */
export function useLoraPickerOptions(query: string): RankedLoraOptions {
	const index = useLoraIndexStore((state) => state.index);
	const loras = useLibraryStore((state) => state.loras);
	const options = useMemo(() => loraPickerOptions(index, loras), [index, loras]);
	const modelArchitecture = index?.model_architecture ?? null;
	return useMemo(() => rankLoraOptions(options, query, { modelArchitecture }), [options, query, modelArchitecture]);
}
