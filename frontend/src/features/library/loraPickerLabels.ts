// The names of the LoRA picker and the LoRA folders that views render and tests look up (src/features/library/
// LoraPicker.tsx, LoraFoldersField.tsx, LoraFileMissingMark.tsx; the e2e suite).
export const LORA_PICKER_LABELS = {
	/** The picker (a combobox). */
	add: 'Add a LoRA',
	placeholder: 'Add a LoRA: type to search your LoRA folders',
	rescan: 'Rescan the LoRA folders',
	/** The folders button, its popover and the folder list. */
	folders: 'LoRA folders',
	folderInput: 'Add a LoRA folder',
	addFolder: 'Add folder',
	browse: 'Browse…',
	fileMissing: 'File missing',
} as const;

/** The Remove button of one of the user's LoRA folders. */
export function removeFolderLabel(folder: string): string {
	return `Remove the LoRA folder ${folder}`;
}
