import { describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../api/client';
import { auxFile, auxModel, auxStatus } from '../test/editData';
import { downloadEvent } from '../test/modelLibraryData';
import {
	selectAuxFileFailure,
	selectAuxModel,
	selectAuxModelFailure,
	selectAuxModelTaskIds,
	selectIsAuxModelInstalling,
	useAuxModelsStore,
} from './auxModelsStore';
import { auxFileStatus } from './auxInstalls';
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

	it('follows the check of a file found on disk and reads the status again when it ends', async () => {
		const VERIFYING = auxStatus([auxModel({ files: [auxFile({ task_id: 'verify-1', verifying_path: 'D:/models/onnx/face.onnx' })] })]);
		const status = vi.spyOn(api, 'auxModelStatus').mockResolvedValue(VERIFYING);
		await store().refresh();
		await store().refresh(); // read twice: the check is followed once
		expect(selectAuxModelTaskIds('face-detector-anime')(store())).toBe('verify-1');
		expect(auxFileStatus(store().status!.models[0].files[0])).toBe('verifying');
		status.mockResolvedValue(READY);
		useTasksStore.getState().applyEvent(downloadEvent('verify-1', { stage: 'verifying', current: 5, total: 10 }));
		expect(status).toHaveBeenCalledTimes(2);
		useTasksStore.getState().applyEvent(downloadEvent('verify-1', { stage: 'complete', message: 'Found on disk' }));
		await settle();
		await settle();
		expect(status).toHaveBeenCalledTimes(3);
		expect(selectAuxModel('face-detector-anime')(store())?.ready).toBe(true);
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
		expect(notifications()).toEqual([expect.objectContaining({ intent: 'success', message: 'Anime face detector is ready.' })]);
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
});
