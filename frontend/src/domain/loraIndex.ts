// The LoRA picker's proposals: the LoRA files of the LoRA index (the backend scans the LoRA folders:
// backend/app/services/lora_index.py) and the library LoRAs outside them, as one list of options, ranked for what is
// typed and for the selected model; and which library LoRAs name a file that is no longer on disk. Pure; the index
// lives in src/stores/loraIndexStore.ts, the library in src/stores/libraryStore.ts.
import type { LoraFolder, LoraIndex, LoraIndexEntry, LoRASpec, ModelArchitecture } from '../api/types';
import { pathKey } from './paths';
import { FUZZY_MATCH_RANK, normalizeTextForMatch, rankTextMatch } from './text';

/** At most this many options are shown: typing narrows the rest (thousands of LoRAs stay fast). */
export const LORA_PICKER_LIMIT = 50;

export type LoraPickerOption = {
	/** Unique in the list: the file's path key, or 'library:<id>' for a library LoRA outside the LoRA folders. */
	value: string;
	/** The library entry of this file (picking it reuses it); null: picking puts the file into the library. */
	loraId: string | null;
	path: string;
	/** The library entry's name, else the file name without its extension. */
	name: string;
	/** Its folder inside its LoRA folder, '/'-separated ('' at the top): the grouping hint, also searched. */
	subFolder: string;
	/** Outside every LoRA folder (a library LoRA added from elsewhere, a LoRA folder entry). */
	outsideFolders: boolean;
	architecture: ModelArchitecture | null;
	useCount: number;
	lastUsedAt: string | null;
};

/** How a LoRA's family fits the selected model: made for it, for another family, or unknown (either is unknown). */
export type LoraFit = 'fits' | 'other' | 'unknown';

export function loraFit(architecture: ModelArchitecture | null, modelArchitecture: ModelArchitecture | null): LoraFit {
	if (architecture === null || modelArchitecture === null) {
		return 'unknown';
	}
	return architecture === modelArchitecture ? 'fits' : 'other';
}

/** The path keys of the files the last scan answered missing (an empty set before the first scan). */
export function missingPathKeys(index: Pick<LoraIndex, 'missing_paths'> | null): Set<string> {
	return new Set((index?.missing_paths ?? []).map(pathKey));
}

/** The library LoRA names a file the last scan found missing (moved or deleted; never removed for it). */
export function isLoraFileMissing(lora: Pick<LoRASpec, 'path'>, missingKeys: ReadonlySet<string>): boolean {
	return missingKeys.has(pathKey(lora.path));
}

function entryOption(entry: LoraIndexEntry, libraryByPath: ReadonlyMap<string, LoRASpec>): LoraPickerOption {
	const key = pathKey(entry.path);
	const lora = libraryByPath.get(key);
	return {
		value: key,
		loraId: lora?.id ?? null,
		path: entry.path,
		name: lora?.name ?? entry.name,
		subFolder: entry.sub_folder,
		outsideFolders: false,
		architecture: entry.architecture,
		useCount: entry.use_count,
		lastUsedAt: entry.last_used_at,
	};
}

/** Every LoRA the picker can propose: each indexed file (with its library entry when the library has that path), then
 *  the library LoRAs whose path no scan found (outside the LoRA folders, or before the first scan) unless the last scan
 *  found them missing. */
export function loraPickerOptions(index: Pick<LoraIndex, 'entries' | 'missing_paths'> | null, loras: readonly LoRASpec[]): LoraPickerOption[] {
	const libraryByPath = new Map<string, LoRASpec>();
	for (const lora of loras) {
		const key = pathKey(lora.path);
		if (!libraryByPath.has(key)) {
			libraryByPath.set(key, lora);
		}
	}
	const options = (index?.entries ?? []).map((entry) => entryOption(entry, libraryByPath));
	const indexed = new Set(options.map((option) => option.value));
	const missing = missingPathKeys(index);
	const outside = loras
		.filter((lora) => !indexed.has(pathKey(lora.path)) && !missing.has(pathKey(lora.path)))
		.map(
			(lora): LoraPickerOption => ({
				value: `library:${lora.id}`,
				loraId: lora.id,
				path: lora.path,
				name: lora.name,
				subFolder: '',
				outsideFolders: true,
				architecture: null,
				useCount: 0,
				lastUsedAt: null,
			}),
		);
	return [...options, ...outside];
}

const FIT_ORDER: Readonly<Record<LoraFit, number>> = { fits: 0, unknown: 1, other: 2 };

/** The match rank of an option for the typed words: every word must match its name or its sub-folder
 *  (rankTextMatch, fuzzy), the worst word's rank counts; null when a word matches nothing. */
function matchRank(option: LoraPickerOption, words: readonly string[]): number | null {
	let worst = 0;
	for (const word of words) {
		const rank = rankTextMatch(option.name, option.subFolder, word, { fuzzy: true });
		if (rank === null) {
			return null;
		}
		worst = Math.max(worst, rank);
	}
	return worst;
}

export type RankedLoraOptions = {
	/** The options to show, best first, at most `limit`. */
	shown: LoraPickerOption[];
	/** How many options match in all (more than `shown` when the limit cut the list). */
	total: number;
};

/** The options matching `query` (its words, in any order, in the name or the sub-folder; fuzzy matches only when no
 *  option matches the words themselves), best first: the best match, then the LoRAs made for the model's family (unknown
 *  ones next, another family's last), then the recently used, the most used, then by sub-folder and name. An empty query
 *  proposes every option in that order. */
export function rankLoraOptions(
	options: readonly LoraPickerOption[],
	query: string,
	{ modelArchitecture, limit = LORA_PICKER_LIMIT }: { modelArchitecture: ModelArchitecture | null; limit?: number },
): RankedLoraOptions {
	const words = normalizeTextForMatch(query).split(' ').filter(Boolean);
	const matches = options.flatMap((option) => {
		const rank = matchRank(option, words);
		return rank === null ? [] : [{ option, rank, fit: FIT_ORDER[loraFit(option.architecture, modelArchitecture)] }];
	});
	const exact = matches.filter((item) => item.rank < FUZZY_MATCH_RANK);
	const ranked = exact.length > 0 ? exact : matches;
	ranked.sort(
		(left, right) =>
			left.rank - right.rank ||
			left.fit - right.fit ||
			(right.option.lastUsedAt ?? '').localeCompare(left.option.lastUsedAt ?? '') ||
			right.option.useCount - left.option.useCount ||
			left.option.subFolder.localeCompare(right.option.subFolder, undefined, { sensitivity: 'base' }) ||
			left.option.name.localeCompare(right.option.name, undefined, { sensitivity: 'base' }),
	);
	return { shown: ranked.slice(0, limit).map((item) => item.option), total: ranked.length };
}

/** The detail line of an option: its sub-folder ('' at the top of its LoRA folder), 'Library' outside the folders. */
export function loraOptionDetail(option: Pick<LoraPickerOption, 'subFolder' | 'outsideFolders'>): string {
	return option.outsideFolders ? 'Library' : option.subFolder;
}

/** What a LoRA folder holds: how many LoRAs, or that it was not found; the app's own folder says so. */
export function loraFolderSummary(folder: Pick<LoraFolder, 'builtin' | 'exists' | 'file_count'>): string {
	const content = folder.exists ? `${folder.file_count} ${folder.file_count === 1 ? 'LoRA' : 'LoRAs'}` : 'Not found';
	return folder.builtin ? `App folder (downloads land here) · ${content}` : content;
}
