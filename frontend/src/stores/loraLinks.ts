// The links between the LoRA library (libraryStore) and the sub-prompts that pull LoRAs in (categoriesStore
// extraLoraIds), above both stores (neither imports this module): removing a LoRA from the library also unlinks it from
// every sub-prompt, and the LoRA list rows show which LoRAs a sub-prompt links. Views use these instead of
// libraryStore.removeLora.
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { LoRASpec } from '../api/types';
import { collectLinkedLoraIds } from '../domain/categories';
import { resolveLoraSelection } from '../domain/loraSelection';
import { useCategoriesStore } from './categoriesStore';
import { selectSelectedLoras, useLibraryStore } from './libraryStore';

/** Removes a LoRA from the library and the selection, and unlinks it from every sub-prompt. */
export function removeLora(loraId: string): void {
	useLibraryStore.getState().removeLora(loraId);
	useCategoriesStore.getState().unlinkLora(loraId);
}

export type LoraRow = {
	lora: LoRASpec;
	selected: boolean;
	/** The selected weight; null when the LoRA is not selected. */
	weight: number | null;
	/** Some sub-prompt induces this LoRA through extraLoraIds. */
	promptLinked: boolean;
};

/** LoRA ids induced by some sub-prompt (categories store); stable while the set of ids is unchanged. */
function usePromptLinkedLoraIds(): string[] {
	return useCategoriesStore(useShallow((state) => collectLinkedLoraIds(state.categories)));
}

/** LoRA list rows (library + selection with weights + prompt links from the categories store). */
export function useLoraRows(): LoraRow[] {
	const loras = useLibraryStore((state) => state.loras);
	const selectedLoras = useLibraryStore(selectSelectedLoras);
	const linkedLoraIds = usePromptLinkedLoraIds();
	return useMemo(() => {
		const weights = new Map(selectedLoras.map((item) => [item.id, item.weight]));
		const linked = new Set(linkedLoraIds);
		return loras.map((lora) => {
			const weight = weights.get(lora.id) ?? null;
			return { lora, selected: weight !== null, weight, promptLinked: linked.has(lora.id) };
		});
	}, [loras, selectedLoras, linkedLoraIds]);
}

/** The library LoRAs some sub-prompt pulls in (extraLoraIds), in library order (the prompt link details). */
export function usePromptLinkedLoras(): LoRASpec[] {
	const loras = useLibraryStore((state) => state.loras);
	const linkedLoraIds = usePromptLinkedLoraIds();
	return useMemo(() => {
		const linked = new Set(linkedLoraIds);
		return loras.filter((lora) => linked.has(lora.id));
	}, [loras, linkedLoraIds]);
}

export type LoraSummary = {
	selected: number;
	promptLinked: number;
	/** |selected ∪ prompt-linked| */
	possibleActive: number;
};

export function useLoraSummary(): LoraSummary {
	const loras = useLibraryStore((state) => state.loras);
	const selectedLoras = useLibraryStore(selectSelectedLoras);
	const linkedLoraIds = usePromptLinkedLoraIds();
	return useMemo(() => {
		const resolved = resolveLoraSelection({ loras }, selectedLoras, [{ induced_lora_ids: linkedLoraIds }]);
		return { selected: resolved.selectedIds.length, promptLinked: resolved.promptLinkedIds.length, possibleActive: resolved.activeIds.length };
	}, [loras, selectedLoras, linkedLoraIds]);
}
