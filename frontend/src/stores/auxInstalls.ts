// THE install follow-up of auxiliary model files (the IP-Adapter variants of ipAdapterStore, the edit models of
// auxModelsStore; one backend machinery, services/aux_models.py): wait for every download of an install through the
// tasks store, collect the failed files with why, and tell whether the downloads were only cancelled; the file status
// in the shared status terms; the running downloads of a set of files; the failure records kept per installed item.
// Pure helpers over the tasks store (no state of their own).
import type { AuxModelFile, AuxModelInstallResponse, TaskEvent } from '../api/types';
import { DOWNLOAD_FAILED, type VersionStatusKind } from '../domain/modelCatalog';
import { namedProblemsText, uniqueStrings } from '../domain/text';
import { downloadTitleOf, TERMINAL_TASK_STAGES, useTasksStore } from './tasksStore';

/** Item id (a variant, an auxiliary model) -> file id -> why that file's last download failed. */
export type InstallFailures = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** Why a download failed (its error event's message; DOWNLOAD_FAILED without one). */
export function downloadProblem(event: TaskEvent): string {
	return event.message || DOWNLOAD_FAILED;
}

/** `failures` with the entry of `itemId` replaced by `files`, or removed when null (the same object when nothing
 *  changes). */
export function withInstallFailures(failures: InstallFailures, itemId: string, files: Record<string, string> | null): InstallFailures {
	if (files === null) {
		if (!(itemId in failures)) {
			return failures;
		}
		const next = { ...failures };
		delete next[itemId];
		return next;
	}
	return { ...failures, [itemId]: files };
}

/** The running download task ids of `files` (AuxModelFile.task_id), minus those already ended. */
export function runningTaskIds(files: readonly AuxModelFile[]): string[] {
	const events = useTasksStore.getState().events;
	return uniqueStrings(files.flatMap((file) => (file.task_id !== null && !TERMINAL_TASK_STAGES.has(events[file.task_id]?.stage) ? [file.task_id] : [])));
}

export type InstallFollowUp = {
	/** File id -> why its download failed (only failed files). */
	failures: Record<string, string>;
	/** The failed downloads named for a notification (namedProblemsText), or null when none failed. */
	problemsText: string | null;
	/** No download failed and at least one was cancelled (the user asked for it: nothing to report). */
	cancelled: boolean;
};

/** Waits for every download of an install answer ('installed': nothing to wait for). `files`: the files being
 *  installed, read after the answer (their task_id names their download). */
export async function followInstall(response: AuxModelInstallResponse, files: readonly AuxModelFile[]): Promise<InstallFollowUp> {
	if (response.state !== 'downloading') {
		return { failures: {}, problemsText: null, cancelled: false };
	}
	const byTask = new Map(files.flatMap((file) => (file.task_id !== null ? [[file.task_id, file] as const] : [])));
	const { waitForTask } = useTasksStore.getState();
	const events = await Promise.all(response.task_ids.map((taskId) => waitForTask(taskId)));
	const failed = events.filter((event) => event.stage === 'error');
	const failures = Object.fromEntries(
		failed.flatMap((event) => {
			const file = byTask.get(event.task_id);
			return file ? [[file.id, downloadProblem(event)] as const] : [];
		}),
	);
	const problemsText = failed.length
		? namedProblemsText(failed.map((event) => ({ name: byTask.get(event.task_id)?.name ?? (downloadTitleOf(event) || event.task_id), problem: downloadProblem(event) })))
		: null;
	return { failures, problemsText, cancelled: failed.length === 0 && events.some((event) => event.stage === 'cancelled') };
}

/** The status of an auxiliary file in the shared file status terms (VersionStatusKind, labelled by
 *  features/models/VersionStatusBadge), first match wins: verifying (a file found on disk being checked:
 *  verifying_path), downloading (a task_id), on disk (a local_path), failed (its last download failed: `failure`), or to
 *  download. */
export function auxFileStatus(
	file: AuxModelFile,
	failure: string | null = null,
): Extract<VersionStatusKind, 'verifying' | 'installing' | 'on_disk' | 'failed' | 'remote'> {
	if (file.verifying_path !== null && file.task_id !== null) {
		return 'verifying';
	}
	if (file.task_id !== null) {
		return 'installing';
	}
	if (file.local_path !== null) {
		return 'on_disk';
	}
	return failure !== null ? 'failed' : 'remote';
}

/** Follows the background checks of files found on disk (AuxModelFile.verifying_path + task_id): once each one ends,
 *  `onEnded` runs (the owner reads its status again: the file is then on disk, or to download). `followed` (owned by
 *  the calling store) remembers the checks followed, so each check is followed once, however often a status names it. */
export function followVerifications(files: readonly AuxModelFile[], followed: Set<string>, onEnded: () => void): void {
	const { waitForTask } = useTasksStore.getState();
	for (const file of files) {
		const taskId = file.task_id;
		if (file.verifying_path === null || taskId === null || followed.has(taskId)) {
			continue;
		}
		followed.add(taskId); // kept: a status still naming an ended check never loops
		void waitForTask(taskId).then(onEnded);
	}
}

/** Why the last failed download of the file failed (in the failures of any item); null when none did. */
export function fileFailure(failures: InstallFailures, fileId: string): string | null {
	for (const files of Object.values(failures)) {
		if (fileId in files) {
			return files[fileId];
		}
	}
	return null;
}

/** The failed downloads of an item's last install whose files are still failed (not on disk or downloading since), as
 *  one text naming each file; null when none is. */
export function itemFailureText(failures: InstallFailures, itemId: string | null, files: readonly AuxModelFile[]): string | null {
	const itemFailures = itemId === null ? undefined : failures[itemId];
	if (!itemFailures) {
		return null;
	}
	const problems = files.flatMap((file) => {
		const failure = itemFailures[file.id];
		return failure !== undefined && auxFileStatus(file, failure) === 'failed' ? [{ name: file.name, problem: failure }] : [];
	});
	return problems.length > 0 ? namedProblemsText(problems) : null;
}
