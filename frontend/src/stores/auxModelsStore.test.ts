import { describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../api/client';
import { auxFile, auxModel, auxStatus } from '../test/editData';
import { downloadEvent } from '../test/modelLibraryData';
import {
	installSizeText,
	selectAuxFileFailure,
	selectAuxModel,
	selectAuxModelFailure,
	selectAuxModelTaskIds,
	selectIsAuxModelInstalling,
	useAuxModelsStore,
} from './auxModelsStore';
import { useNotificationsStore } from './notificationsStore';
import { useTasksStore } from './tasksStore';

const store = () => useAuxModelsStore.getState();
const notifications = () => useNotificationsStore.getState().notifications.map(({ intent, title, message }) => ({ intent, title, message }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const DOWNLOADING = auxStatus([auxModel({ files: [auxFile({ task_id: 'task-1' })] })]);
const READY = auxStatus([auxModel({ files: [auxFile({ local_path: 'D:/models/onnx/anime_face_detect_v1.4_s.onnx' })], ready: true })]);

describe('auxModelsStore', () => {
	it('reads the status', async () => {
		vi.spyOn(api, 'auxModelStatus').mockResolvedValue(READY);
		await store().refresh();
		expect(store()).toMatchObject({ status: READY, loadStatus: 'ready' });
		expect(selectAuxModel('face-detector-anime')(store())?.ready).toBe(true);
		expect(selectAuxModel('unknown')(store())).toBeNull();
	});

	it('reports a failed read on the store only', async () => {
		vi.spyOn(api, 'auxModelStatus').mockRejectedValue(new ApiError('Backend down', 503, null));
		await store().refresh();
		expect(store()).toMatchObject({ loadStatus: 'failed', loadError: 'Backend down' });
		expect(notifications()).toEqual([]);
	});

	it('installs a model already on disk', async () => {
		vi.spyOn(api, 'installAuxModel').mockResolvedValue({ state: 'installed', task_ids: [] });
		vi.spyOn(api, 'auxModelStatus').mockResolvedValue(READY);
		expect(await store().install('face-detector-anime')).toBe(true);
		expect(notifications()).toEqual([{ intent: 'success', title: undefined, message: 'Anime face detector is ready.' }].map((item) => expect.objectContaining({ intent: item.intent, message: item.message })));
	});

	it('follows the downloads of an install, through the tasks store', async () => {
		vi.spyOn(api, 'installAuxModel').mockResolvedValue({ state: 'downloading', task_ids: ['task-1'] });
		const status = vi.spyOn(api, 'auxModelStatus').mockResolvedValue(DOWNLOADING);
		const installing = store().install('face-detector-anime');
		await settle();
		expect(selectIsAuxModelInstalling('face-detector-anime')(store())).toBe(true);
		useTasksStore.getState().applyEvent(downloadEvent('task-1', { stage: 'downloading', current: 10, total: 100 }));
		expect(selectAuxModelTaskIds('face-detector-anime')(store())).toBe('task-1');

		status.mockResolvedValue(READY);
		useTasksStore.getState().applyEvent(downloadEvent('task-1', { stage: 'complete', current: 100, total: 100 }));
		expect(await installing).toBe(true);
		expect(selectIsAuxModelInstalling('face-detector-anime')(store())).toBe(false);
		expect(notifications()).toContainEqual(expect.objectContaining({ intent: 'success', message: 'Anime face detector is ready.' }));
	});

	it('keeps the failed downloads and names them', async () => {
		vi.spyOn(api, 'installAuxModel').mockResolvedValue({ state: 'downloading', task_ids: ['task-1'] });
		const status = vi.spyOn(api, 'auxModelStatus').mockResolvedValue(DOWNLOADING);
		const installing = store().install('face-detector-anime');
		await settle();
		status.mockResolvedValue(auxStatus());
		useTasksStore.getState().applyEvent(downloadEvent('task-1', { stage: 'error', message: 'SHA-256 mismatch.' }));
		expect(await installing).toBe(false);
		expect(selectAuxModelFailure('face-detector-anime')(store())).toBe('anime_face_detect_v1.4_s.onnx: SHA-256 mismatch.');
		expect(selectAuxFileFailure('anime-face-detector-v1.4-s')(store())).toBe('SHA-256 mismatch.');
		expect(notifications()).toContainEqual(expect.objectContaining({ intent: 'error', title: 'Anime face detector could not be installed' }));
	});

	it('cancels the running downloads, and says nothing of a cancelled install', async () => {
		vi.spyOn(api, 'installAuxModel').mockResolvedValue({ state: 'downloading', task_ids: ['task-1'] });
		vi.spyOn(api, 'auxModelStatus').mockResolvedValue(DOWNLOADING);
		const cancel = vi.spyOn(api, 'cancelDownload').mockResolvedValue(undefined);
		const installing = store().install('face-detector-anime');
		await settle();
		await store().cancelInstall('face-detector-anime');
		expect(cancel).toHaveBeenCalledWith('task-1');
		useTasksStore.getState().applyEvent(downloadEvent('task-1', { stage: 'cancelled' }));
		expect(await installing).toBe(false);
		expect(notifications()).toEqual([]);
	});

	it('words an install size', () => {
		expect(installSizeText('ControlNet OpenPose (SDXL)', 2502139104)).toBe('ControlNet OpenPose (SDXL), 2.3 GB');
		expect(installSizeText('Face detector', 0)).toBe('Face detector');
	});
});
