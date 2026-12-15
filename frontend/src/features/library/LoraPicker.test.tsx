import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../../api/client';
import type { LoRASpec } from '../../api/types';
import { useLibraryStore } from '../../stores/libraryStore';
import { useLoraIndexStore } from '../../stores/loraIndexStore';
import { LORA_FOLDER, loraIndex, loraIndexEntry } from '../../test/modelLibraryData';
import { renderWithProviders } from '../../test/render';
import { hasActionIntent } from '../../test/stateClasses';
import { LoraFileMissingMark } from './LoraFileMissingMark';
import { LoraFoldersField } from './LoraFoldersField';
import { LoraPicker } from './LoraPicker';
import { LORA_PICKER_LABELS, removeFolderLabel } from './loraPickerLabels';

const LINA = loraIndexEntry('lina_portrait', { sub_folder: 'characters/anime', architecture: 'sdxl' });
const DETAIL = loraIndexEntry('detail_tweaker', { architecture: 'sd15' });
const WATERCOLOR = loraIndexEntry('watercolor_wash', { sub_folder: 'styles', architecture: 'sdxl' });
const INDEX = loraIndex([DETAIL, LINA, WATERCOLOR], { model_architecture: 'sdxl' });

const optionTexts = () => within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);

function renderPicker(pickedIds: string[] = []) {
	const onPick = vi.fn();
	const view = renderWithProviders(<LoraPicker pickedIds={pickedIds} onPick={onPick} />);
	return { ...view, onPick, combobox: screen.getByRole('combobox', { name: LORA_PICKER_LABELS.add }) };
}

describe('LoraPicker', () => {
	it('scans when it opens and proposes the indexed LoRAs, the model family first, with their sub-folder and family', async () => {
		const scan = vi.spyOn(api, 'scanLoras').mockResolvedValue(INDEX);
		const { user, combobox } = renderPicker();
		expect(combobox).toHaveAttribute('placeholder', LORA_PICKER_LABELS.placeholder);

		await user.click(combobox);

		await waitFor(() => expect(optionTexts()).toEqual(['lina_portraitcharacters/animeSDXL', 'watercolor_washstylesSDXL', 'detail_tweakerSD 1.5']));
		expect(scan).toHaveBeenCalledTimes(1);
	});

	it('narrows the list as you type and picks with the keyboard: the file goes into the library, no dialog', async () => {
		vi.spyOn(api, 'scanLoras').mockResolvedValue(INDEX);
		const { user, combobox, onPick } = renderPicker();
		await user.click(combobox);
		await waitFor(() => expect(optionTexts()).toHaveLength(3));

		await user.type(combobox, 'anime');
		expect(optionTexts()).toEqual(['lina_portraitcharacters/animeSDXL']);
		await user.keyboard('{ArrowDown}{Enter}');

		expect(onPick).toHaveBeenCalledWith('lina-portrait');
		expect(useLibraryStore.getState().loras).toEqual([{ id: 'lina-portrait', name: 'lina_portrait.safetensors', path: LINA.path, source: null }]);
		expect(combobox).toHaveValue('');
	});

	it('reuses the library entry of a file and shows the LoRAs already listed as not pickable', async () => {
		const detail: LoRASpec = { id: 'detail', name: 'Detail Tweaker', path: DETAIL.path, source: null };
		useLibraryStore.setState({ loras: [detail] });
		vi.spyOn(api, 'scanLoras').mockResolvedValue(INDEX);
		const { user, combobox, onPick } = renderPicker(['detail']);
		await user.click(combobox);

		await waitFor(() => expect(screen.getByRole('option', { name: /^Detail Tweaker/ })).toHaveAttribute('aria-disabled', 'true'));
		await user.click(screen.getByRole('option', { name: /^watercolor_wash/ }));

		expect(onPick).toHaveBeenCalledWith('watercolor-wash');
		expect(useLibraryStore.getState().loras.map((lora) => lora.id)).toEqual(['detail', 'watercolor-wash']);
	});

	it('says why nothing shows: no match, no LoRA yet, a failed scan', async () => {
		const scan = vi.spyOn(api, 'scanLoras').mockResolvedValue(INDEX);
		const { user, combobox } = renderPicker();
		await user.click(combobox);
		await user.type(combobox, 'zzz');
		expect(optionTexts()).toEqual(['No LoRA matches.']);
		expect(screen.getByRole('option', { name: 'No LoRA matches.' })).toHaveAttribute('aria-disabled', 'true');

		await user.clear(combobox);
		scan.mockResolvedValue(loraIndex([]));
		await act(() => useLoraIndexStore.getState().refresh());
		expect(optionTexts()).toEqual(['No LoRA in your LoRA folders yet: add a folder with LoRA folders.']);

		scan.mockRejectedValue(new ApiError('Backend down', 503, null));
		await act(() => useLoraIndexStore.getState().refresh());
		expect(optionTexts()).toEqual(['The LoRA folders could not be scanned: Backend down']);
	});

	it('shows at most 50 and says how many more match', async () => {
		vi.spyOn(api, 'scanLoras').mockResolvedValue(loraIndex(Array.from({ length: 70 }, (_, index) => loraIndexEntry(`pack-${String(index).padStart(2, '0')}`))));
		const { user, combobox } = renderPicker();
		await user.click(combobox);

		await waitFor(() => expect(optionTexts()).toHaveLength(51));
		expect(optionTexts().at(-1)).toBe('20 more: type to narrow the list');
		// The ten names holding it first, then the fuzzy matches (pack-06, pack-16...).
		await user.type(combobox, 'pack-6');
		expect(optionTexts().slice(0, 10)).toEqual(Array.from({ length: 10 }, (_, index) => `pack-6${index}`));
	});

	it('rescans with Rescan and opens the LoRA folders', async () => {
		const scan = vi.spyOn(api, 'scanLoras').mockResolvedValue(INDEX);
		const { user } = renderPicker();

		await user.click(screen.getByRole('button', { name: LORA_PICKER_LABELS.rescan }));
		expect(scan).toHaveBeenCalledTimes(1);
		const folders = screen.getByRole('button', { name: LORA_PICKER_LABELS.folders });
		await user.click(folders);

		// The popover holds LoraFoldersField (tested below).
		expect(folders).toHaveAttribute('aria-expanded', 'true');
	});
});

describe('LoraFoldersField', () => {
	const WITH_MINE = loraIndex([LINA], {
		folders: [
			{ path: LORA_FOLDER, builtin: true, exists: true, file_count: 1 },
			{ path: 'E:\\mine', builtin: false, exists: true, file_count: 0 },
			{ path: 'F:\\gone', builtin: false, exists: false, file_count: 0 },
		],
	});

	it('lists the folders with what they hold; the user folders can be removed', async () => {
		useLoraIndexStore.setState({ index: WITH_MINE });
		const setFolders = vi.spyOn(api, 'setLoraFolders').mockResolvedValue([LORA_FOLDER, 'F:\\gone']);
		vi.spyOn(api, 'scanLoras').mockResolvedValue(WITH_MINE);
		const { user } = renderWithProviders(<LoraFoldersField />);

		const items = within(screen.getByRole('list', { name: LORA_PICKER_LABELS.folders })).getAllByRole('listitem');
		expect(items.map((item) => item.textContent)).toEqual([`${LORA_FOLDER}App folder (downloads land here) · 1 LoRA`, 'E:\\mine0 LoRAs', 'F:\\goneNot found']);
		expect(within(items[0]).queryByRole('button')).toBeNull();
		const remove = screen.getByRole('button', { name: removeFolderLabel('E:\\mine') });
		expect(hasActionIntent(remove, 'subtle', 'danger')).toBe(true);

		await user.click(remove);

		expect(setFolders).toHaveBeenCalledWith(['F:\\gone']);
	});

	it('adds a typed folder with Enter, and shows why a folder is refused', async () => {
		useLoraIndexStore.setState({ index: loraIndex([]) });
		const setFolders = vi.spyOn(api, 'setLoraFolders').mockResolvedValue([LORA_FOLDER, 'E:\\new']);
		vi.spyOn(api, 'scanLoras').mockResolvedValue(loraIndex([]));
		const { user } = renderWithProviders(<LoraFoldersField />);
		const input = screen.getByRole('textbox', { name: LORA_PICKER_LABELS.folderInput });
		expect(screen.getByRole('button', { name: LORA_PICKER_LABELS.addFolder })).toBeDisabled();

		await user.type(input, 'E:\\new{Enter}');
		expect(setFolders).toHaveBeenCalledWith(['E:\\new']);
		await waitFor(() => expect(input).toHaveValue(''));

		setFolders.mockRejectedValue(new ApiError("No folder 'Z:\\nothing' was found.", 422, null));
		await user.type(input, 'Z:\\nothing');
		await user.click(screen.getByRole('button', { name: LORA_PICKER_LABELS.addFolder }));
		expect(await screen.findByText("No folder 'Z:\\nothing' was found.")).toBeInTheDocument();
		expect(input).toHaveValue('Z:\\nothing');
		expect(screen.getByRole('button', { name: LORA_PICKER_LABELS.browse })).toBeInTheDocument();
	});
});

describe('LoraFileMissingMark', () => {
	it('marks a library LoRA whose file the last scan did not find', () => {
		useLibraryStore.setState({ loras: [{ id: 'gone', name: 'Gone', path: 'D:\\loras\\gone.safetensors', source: null }, { id: 'kept', name: 'Kept', path: 'D:\\loras\\kept.safetensors', source: null }] });
		useLoraIndexStore.setState({ index: loraIndex([], { missing_paths: ['D:\\loras\\gone.safetensors'] }) });

		renderWithProviders(
			<>
				<LoraFileMissingMark loraId="gone" />
				<LoraFileMissingMark loraId="kept" />
			</>,
		);

		expect(screen.getAllByText(LORA_PICKER_LABELS.fileMissing)).toHaveLength(1);
	});
});
