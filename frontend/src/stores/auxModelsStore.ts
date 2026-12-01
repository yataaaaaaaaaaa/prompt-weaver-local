// Auxiliary models store: single truth holder, in the frontend, of the auxiliary model files (GET /api/aux-models: the
// IP-Adapters, the ControlNets, the pose estimator and the face detector, their files on disk or downloading) and of
// their installs (POST /api/aux-models/{id}/install, through the backend's download manager, after the user asked for
// it). Not persisted. The backend owns the catalog and which model an edit needs (EditRequirements, editStore); this
// store only reads AuxModelStatus. The install follow-up (waiting for the downloads, the failed files) is the shared one
// of src/stores/auxInstalls.ts (ipAdapterStore uses it too); progress is read by the views from the tasks store
// (useDownloadProgress of AuxModelFile.task_id). Rule: never read another store at module top level.
import { create } from 'zustand';
import { ApiError, api } from '../api/client';
import type { AuxModel, AuxModelStatus } from '../api/types';
import { fileFailure, followInstall, followVerifications, itemFailureText, runningTaskIds, withInstallFailures, type InstallFailures } from './auxInstalls';
import { withFlag } from './flags';
import { describeError, reportError, useNotificationsStore } from './notificationsStore';
import type { LoadStatus } from './pagedSearch';

export type AuxModelsState = {
	status: AuxModelStatus | null;
	loadStatus: LoadStatus;
	loadError: string | null;
	/** Model ids whose install runs (from the install request until every download ended). */
	installing: Record<string, true>;
	/** Model id -> file id -> why that file's last download failed (removed when the model is installed again). */
	installFailures: InstallFailures;
};

export type AuxModelsActions = {
	/** Reads the status (api.auxModelStatus); the answer of an older request is ignored. A file found on disk and
	 *  being checked (verifying_path) is followed: the status is read again when its check ends. Failures: loadStatus
	 *  'failed' + loadError, no notification. Never rejects. */
	refresh: () => Promise<void>;
	/** api.installAuxModel (the model's previous failures are removed first), then: 'installed' -> refresh + success
	 *  notification; 'downloading' -> refresh (files show their task_id), waits for every download, keeps the failed
	 *  ones, refreshes again, then a success notification, an error one naming the failed downloads, or nothing when the
	 *  downloads were only cancelled. Resolves true when the model ended installed. No-op (false) while it installs.
	 *  `announce: false` leaves the success notification to the caller (it first updates what depends on the model).
	 *  Never rejects. */
	install: (modelId: string, options?: { announce?: boolean }) => Promise<boolean>;
	/** Cancels the running downloads of the model's files. Never rejects. */
	cancelInstall: (modelId: string) => Promise<void>;
};

export type AuxModelsStore = AuxModelsState & AuxModelsActions;

export const useAuxModelsStore = create<AuxModelsStore>()((set, get) => {
	let requestToken = 0;
	const verifications = new Set<string>();
	const setInstalling = (modelId: string, on: boolean) => set((state) => ({ installing: withFlag(state.installing, modelId, on) }));

	return {
		status: null,
		loadStatus: 'idle',
		loadError: null,
		installing: {},
		installFailures: {},

		refresh: async () => {
			const token = ++requestToken;
			set({ loadStatus: 'loading', loadError: null });
			try {
				const status = await api.auxModelStatus();
				if (token === requestToken) {
					set({ status, loadStatus: 'ready' });
					followVerifications(
						status.models.flatMap((model) => model.files),
						verifications,
						() => void get().refresh(),
					);
				}
			} catch (error) {
				if (token === requestToken) {
					set({ loadStatus: 'failed', loadError: describeError(error) });
				}
			}
		},

		install: async (modelId, { announce = true } = {}) => {
			if (get().installing[modelId]) {
				return false;
			}
			setInstalling(modelId, true);
			set((state) => ({ installFailures: withInstallFailures(state.installFailures, modelId, null) }));
			const { notify } = useNotificationsStore.getState();
			const labelOf = () => selectAuxModel(modelId)(get())?.label ?? modelId;
			try {
				const response = await api.installAuxModel(modelId);
				await get().refresh();
				if (response.state === 'downloading') {
					const outcome = await followInstall(response, selectAuxModel(modelId)(get())?.files ?? []);
					if (Object.keys(outcome.failures).length) {
						set((state) => ({ installFailures: withInstallFailures(state.installFailures, modelId, outcome.failures) }));
					}
					await get().refresh();
					if (outcome.problemsText !== null) {
						notify('error', outcome.problemsText, { title: `${labelOf()} could not be installed` });
						return false;
					}
					if (outcome.cancelled) {
						return false;
					}
				}
				if (announce) {
					notify('success', `${labelOf()} is ready.`);
				}
				return true;
			} catch (error) {
				reportError(error, `Could not install ${labelOf()}`);
				return false;
			} finally {
				setInstalling(modelId, false);
			}
		},

		cancelInstall: async (modelId) => {
			const taskIds = runningTaskIds(selectAuxModel(modelId)(get())?.files ?? []);
			await Promise.all(
				taskIds.map(async (taskId) => {
					try {
						await api.cancelDownload(taskId);
					} catch (error) {
						if (!(error instanceof ApiError && error.status === 404)) {
							reportError(error, 'Could not cancel the download');
						}
					}
				}),
			);
		},
	};
});

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

export const selectAuxModel =
	(modelId: string | null) =>
	(state: AuxModelsState): AuxModel | null =>
		modelId === null ? null : (state.status?.models.find((model) => model.id === modelId) ?? null);

export const selectIsAuxModelInstalling =
	(modelId: string | null) =>
	(state: AuxModelsState): boolean =>
		modelId !== null && state.installing[modelId] === true;

/** The running downloads of the model's files (their task ids, ended ones dropped), joined in one string so the
 *  selector result is stable ('' when none). */
export const selectAuxModelTaskIds =
	(modelId: string | null) =>
	(state: AuxModelsState): string =>
		runningTaskIds(selectAuxModel(modelId)(state)?.files ?? []).join(' ');

/** Why the model's last install failed (its files still failed), or null. */
export const selectAuxModelFailure =
	(modelId: string | null) =>
	(state: AuxModelsState): string | null =>
		itemFailureText(state.installFailures, modelId, selectAuxModel(modelId)(state)?.files ?? []);

export const selectAuxFileFailure =
	(fileId: string) =>
	(state: AuxModelsState): string | null =>
		fileFailure(state.installFailures, fileId);
