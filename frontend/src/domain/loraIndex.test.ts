import { describe, expect, it } from 'vitest';
import type { LoRASpec, ModelArchitecture } from '../api/types';
import { LORA_FOLDER, loraIndex, loraIndexEntry } from '../test/modelLibraryData';
import { isLoraFileMissing, LORA_PICKER_LIMIT, loraFit, loraPickerOptions, missingPathKeys, rankLoraOptions, type LoraPickerOption } from './loraIndex';
import { pathKey } from './paths';

const lora = (id: string, path: string, name = `${id}.safetensors`): LoRASpec => ({ id, name, path, source: null });

const LINA = loraIndexEntry('lina_portrait', { sub_folder: 'characters/anime', architecture: 'sdxl' });
const DETAIL = loraIndexEntry('detail_tweaker', { architecture: 'sd15' });
const WATERCOLOR = loraIndexEntry('watercolor_wash', { sub_folder: 'styles', architecture: 'sdxl' });
const PIXEL = loraIndexEntry('pixelArt', { sub_folder: 'styles' });

const names = (options: readonly LoraPickerOption[]) => options.map((option) => option.name);

describe('loraPickerOptions', () => {
	it('proposes every indexed file, with its library entry when the library has that path', () => {
		// Stored with '/' and in another case: the same file.
		const stored = `${LORA_FOLDER.toUpperCase().replaceAll('\\', '/')}/styles/watercolor_wash.safetensors`;

		const options = loraPickerOptions(loraIndex([LINA, WATERCOLOR]), [lora('watercolor', stored, 'Watercolor Wash v1.2')]);

		expect(options).toEqual([
			{
				value: pathKey(LINA.path),
				loraId: null,
				path: LINA.path,
				name: 'lina_portrait',
				subFolder: 'characters/anime',
				outsideFolders: false,
				architecture: 'sdxl',
				useCount: 0,
				lastUsedAt: null,
			},
			expect.objectContaining({ loraId: 'watercolor', name: 'Watercolor Wash v1.2', subFolder: 'styles', outsideFolders: false }),
		]);
	});

	it('adds the library LoRAs outside the folders, but not those whose file is missing', () => {
		const library = [lora('elsewhere', 'E:\\other\\elsewhere.safetensors'), lora('gone', 'E:\\other\\gone.safetensors'), lora('dir', 'E:\\lora-dir')];

		const options = loraPickerOptions(loraIndex([DETAIL], { missing_paths: ['E:\\other\\gone.safetensors'] }), library);

		expect(options.map((option) => [option.value, option.loraId, option.outsideFolders])).toEqual([
			[pathKey(DETAIL.path), null, false],
			['library:elsewhere', 'elsewhere', true],
			['library:dir', 'dir', true],
		]);
	});

	it('proposes the library before the first scan', () => {
		expect(names(loraPickerOptions(null, [lora('a', 'D:\\a.safetensors', 'A')]))).toEqual(['A']);
	});
});

describe('rankLoraOptions', () => {
	const options = loraPickerOptions(loraIndex([PIXEL, LINA, DETAIL, WATERCOLOR]), []);
	const rank = (query: string, modelArchitecture: ModelArchitecture | null = null) => names(rankLoraOptions(options, query, { modelArchitecture }).shown);

	it('proposes everything for an empty query, by sub-folder then name', () => {
		expect(rank('')).toEqual(['detail_tweaker', 'lina_portrait', 'pixelArt', 'watercolor_wash']);
	});

	it('proposes the LoRAs made for the model family first, unknown ones next, another family last', () => {
		expect(rank('', 'sdxl')).toEqual(['lina_portrait', 'watercolor_wash', 'pixelArt', 'detail_tweaker']);
		expect(rank('', 'sd15')).toEqual(['detail_tweaker', 'pixelArt', 'lina_portrait', 'watercolor_wash']);
	});

	it('matches the name, its words and the sub-folder, best match first', () => {
		expect(rank('lina')).toEqual(['lina_portrait']);
		expect(rank('portrait')).toEqual(['lina_portrait']); // a word of the name
		expect(rank('art')).toEqual(['pixelArt']); // a word after a case change
		expect(rank('trait')).toEqual(['lina_portrait']); // anywhere in the name
		expect(rank('styles')).toEqual(['pixelArt', 'watercolor_wash']); // the sub-folder
		expect(rank('anime lina')).toEqual(['lina_portrait']); // every word, in any order
		expect(rank('anime pixel')).toEqual([]);
		expect(rank('  LINA  ')).toEqual(['lina_portrait']);
	});

	it('falls back to a fuzzy match of the name when nothing matches the words', () => {
		expect(rank('wtrclr')).toEqual(['watercolor_wash']);
		expect(rank('zzz')).toEqual([]);
		// 'water' is also in order in 'local_detail_tweaker.safetensors' (t-w-e-a-k-e-r . s-a-f-e-t-...): not proposed.
		const library = loraPickerOptions(loraIndex([WATERCOLOR]), [lora('detail', 'D:\\detail.safetensors', 'local_detail_tweaker.safetensors')]);
		expect(names(rankLoraOptions(library, 'water', { modelArchitecture: null }).shown)).toEqual(['watercolor_wash']);
	});

	it('proposes the recently used, then the most used, among equal matches', () => {
		const used = loraPickerOptions(
			loraIndex([
				loraIndexEntry('a'),
				loraIndexEntry('b', { use_count: 9, last_used_at: '2026-12-10T10:00:00Z' }),
				loraIndexEntry('c', { use_count: 2, last_used_at: '2026-12-14T10:00:00Z' }),
				loraIndexEntry('d', { use_count: 3 }),
			]),
			[],
		);

		expect(names(rankLoraOptions(used, '', { modelArchitecture: null }).shown)).toEqual(['c', 'b', 'd', 'a']);
	});

	it('shows at most the limit and counts every match', () => {
		const many = loraPickerOptions(loraIndex(Array.from({ length: 120 }, (_, index) => loraIndexEntry(`lora-${String(index).padStart(3, '0')}`))), []);

		const ranked = rankLoraOptions(many, 'lora', { modelArchitecture: null });

		expect(ranked.total).toBe(120);
		expect(ranked.shown).toHaveLength(LORA_PICKER_LIMIT);
		expect(ranked.shown[0].name).toBe('lora-000');
		// The ten names holding it (lora-011 and lora-101 only match fuzzily: not proposed).
		const narrowed = rankLoraOptions(many, 'lora-11', { modelArchitecture: null });
		expect(names(narrowed.shown)).toEqual(Array.from({ length: 10 }, (_, index) => `lora-11${index}`));
		expect(narrowed.total).toBe(10);
	});
});

describe('missing files and families', () => {
	it('flags a library LoRA whose file the scan answered missing, whatever the separators and case', () => {
		const keys = missingPathKeys(loraIndex([], { missing_paths: ['D:\\models\\loras\\Gone.safetensors'] }));

		expect(isLoraFileMissing({ path: 'd:/models/loras/gone.safetensors' }, keys)).toBe(true);
		expect(isLoraFileMissing({ path: 'd:/models/loras/kept.safetensors' }, keys)).toBe(false);
		expect(missingPathKeys(null).size).toBe(0);
	});

	it('tells how the family of a LoRA fits the model', () => {
		expect(loraFit('sdxl', 'sdxl')).toBe('fits');
		expect(loraFit('sd15', 'sdxl')).toBe('other');
		expect(loraFit(null, 'sdxl')).toBe('unknown');
		expect(loraFit('sdxl', null)).toBe('unknown');
	});
});
