import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../api/client';
import type { LoRASpec } from '../api/types';
import { loraPickerOptions } from '../domain/loraIndex';
import { desktop } from '../services/desktop';
import { LORA_FOLDER, loraIndex, loraIndexEntry } from '../test/modelLibraryData';
import { useLibraryStore } from './libraryStore';
import { useIsLoraFileMissing, useLoraIndexStore, useLoraPickerOptions } from './loraIndexStore';
import { useNotificationsStore } from './notificationsStore';

const store = () => useLoraIndexStore.getState();
const lora = (id: string, path: string): LoRASpec => ({ id, name: `${id}.safetensors`, path, source: null });
const MODEL = { id: 'pony', name: 'pony.safetensors', path: 'D:\\models\\checkpoints\\pony.safetensors', default_width: 1024, default_height: 1024, torch_dtype: 'float16' as const, source: null };
const LINA = loraIndexEntry('lina_portrait', { sub_folder: 'characters', architecture: 'sdxl' });
const DETAIL = loraIndexEntry('detail_tweaker', { architecture: 'sd15' });

describe('loraIndexStore', () => {
	it('scans with the library LoRA files and the selected model, and keeps the answer', async () => {
		useLibraryStore.setState({ models: [MODEL], selectedModelId: 'pony', loras: [lora('a', 'D:\\a.safetensors'), lora('b', 'E:\\b')] });
		const index = loraIndex([LINA, DETAIL], { model_architecture: 'sdxl' });
		const scan = vi.spyOn(api, 'scanLoras').mockResolvedValue(index);

		await store().refresh();

		expect(scan).toHaveBeenCalledWith({ check_paths: ['D:\\a.safetensors', 'E:\\b'], model_path: MODEL.path });
		expect(store()).toMatchObject({ index, scanning: false, error: null });
	});

	it('joins a running scan', async () => {
		let answer: (value: ReturnType<typeof loraIndex>) => void = () => {};
		const scan = vi.spyOn(api, 'scanLoras').mockReturnValue(new Promise((resolve) => (answer = resolve)));

		const first = store().refresh();
		const second = store().refresh();
		expect(store().scanning).toBe(true);
		answer(loraIndex([LINA]));
		await Promise.all([first, second]);

		expect(scan).toHaveBeenCalledTimes(1);
		expect(store().index?.entries).toEqual([LINA]);
	});

	it('keeps a failed scan in the store, without a notification, and the last index', async () => {
		vi.spyOn(api, 'scanLoras').mockResolvedValueOnce(loraIndex([LINA])).mockRejectedValueOnce(new ApiError('Backend down', 503, null));
		await store().refresh();

		await store().refresh();

		expect(store()).toMatchObject({ scanning: false, error: 'Backend down' });
		expect(store().index?.entries).toEqual([LINA]);
		expect(useNotificationsStore.getState().notifications).toEqual([]);
	});

	it('puts a picked file into the library once, and reuses a library entry', async () => {
		vi.spyOn(api, 'scanLoras').mockResolvedValue(loraIndex([LINA, DETAIL]));
		useLibraryStore.setState({ loras: [lora('detail', DETAIL.path.toUpperCase())] });
		await store().refresh();
		const [detail, lina] = loraPickerOptions(store().index, useLibraryStore.getState().loras).sort((left, right) => left.name.localeCompare(right.name));

		expect(store().pickLora(detail)).toBe('detail');
		const linaId = store().pickLora(lina);

		expect(linaId).toBe('lina-portrait');
		expect(useLibraryStore.getState().loras.map((entry) => [entry.id, entry.name, entry.path])).toEqual([
			['detail', 'detail.safetensors', DETAIL.path.toUpperCase()],
			['lina-portrait', 'lina_portrait.safetensors', LINA.path],
		]);
		// Not selected: the owner of the list adds it.
		expect(useLibraryStore.getState().selectedLoras).toEqual([]);
		expect(store().pickLora(lina)).toBe(linaId);
		expect(useLibraryStore.getState().loras).toHaveLength(2);
	});

	it('changes the user folders, then scans; a refused folder is kept for the field', async () => {
		const index = loraIndex([LINA], { folders: [{ path: LORA_FOLDER, builtin: true, exists: true, file_count: 1 }, { path: 'E:\\mine', builtin: false, exists: true, file_count: 0 }] });
		vi.spyOn(api, 'scanLoras').mockResolvedValue(index);
		const setFolders = vi.spyOn(api, 'setLoraFolders').mockResolvedValue([LORA_FOLDER, 'E:\\mine', 'F:\\more']);
		await store().refresh();

		expect(await store().addFolder('  F:\\more ')).toBe(true);
		expect(setFolders).toHaveBeenLastCalledWith(['E:\\mine', 'F:\\more']);
		expect(await store().addFolder('e:/MINE')).toBe(true); // already there
		expect(setFolders).toHaveBeenLastCalledWith(['E:\\mine']);
		expect(await store().removeFolder('e:\\mine')).toBe(true);
		expect(setFolders).toHaveBeenLastCalledWith([]);
		expect(await store().addFolder('   ')).toBe(false);
		expect(api.scanLoras).toHaveBeenCalledTimes(4);

		setFolders.mockRejectedValue(new ApiError("No folder 'Z:\\nothing' was found.", 422, null));
		expect(await store().addFolder('Z:\\nothing')).toBe(false);
		expect(store().folderError).toBe("No folder 'Z:\\nothing' was found.");
		setFolders.mockResolvedValue([LORA_FOLDER]);
		await store().setFolders([]);
		expect(store().folderError).toBeNull();
	});

	it('adds a folder from the desktop dialog, starting in the last LoRA folder', async () => {
		vi.spyOn(api, 'scanLoras').mockResolvedValue(loraIndex([]));
		const setFolders = vi.spyOn(api, 'setLoraFolders').mockResolvedValue([LORA_FOLDER, 'E:\\picked']);
		vi.spyOn(desktop, 'isAvailable').mockReturnValue(true);
		const pick = vi.spyOn(desktop, 'pickDirectory').mockResolvedValueOnce('E:\\picked').mockResolvedValueOnce(null);
		useLibraryStore.setState({ lastLoraDir: 'E:\\' });

		expect(await store().browseFolder()).toBe(true);
		expect(pick).toHaveBeenCalledWith({ defaultPath: 'E:\\', title: 'Add a LoRA folder' });
		expect(setFolders).toHaveBeenCalledWith(['E:\\picked']);
		expect(await store().browseFolder()).toBe(false); // cancelled
		expect(setFolders).toHaveBeenCalledTimes(1);
	});

	it('says that the folder dialog needs the desktop app', async () => {
		vi.spyOn(desktop, 'isAvailable').mockReturnValue(false);

		expect(await store().browseFolder()).toBe(false);

		expect(useNotificationsStore.getState().notifications.map(({ intent }) => intent)).toEqual(['warning']);
	});
});

describe('hooks', () => {
	it('flag a library LoRA whose file the last scan found missing', async () => {
		useLibraryStore.setState({ loras: [lora('kept', 'D:\\kept.safetensors'), lora('gone', 'D:\\gone.safetensors')] });
		const kept = renderHook(() => useIsLoraFileMissing('kept'));
		const gone = renderHook(() => useIsLoraFileMissing('gone'));
		const unknown = renderHook(() => useIsLoraFileMissing('unknown'));
		expect(gone.result.current).toBe(false); // nothing is known before the first scan

		vi.spyOn(api, 'scanLoras').mockResolvedValue(loraIndex([], { missing_paths: ['D:\\gone.safetensors'] }));
		await act(() => store().refresh());

		expect([kept.result.current, gone.result.current, unknown.result.current]).toEqual([false, true, false]);
	});

	it('propose the indexed LoRAs ranked for the query and the model family', async () => {
		vi.spyOn(api, 'scanLoras').mockResolvedValue(loraIndex([DETAIL, LINA], { model_architecture: 'sdxl' }));
		await store().refresh();

		const { result, rerender } = renderHook(({ query }) => useLoraPickerOptions(query), { initialProps: { query: '' } });
		expect(result.current.shown.map((option) => option.name)).toEqual(['lina_portrait', 'detail_tweaker']);
		rerender({ query: 'detail' });
		expect(result.current).toMatchObject({ total: 1, shown: [expect.objectContaining({ name: 'detail_tweaker' })] });
	});
});
