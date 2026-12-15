// The mark of a library LoRA whose file the last scan of the LoRA folders did not find (moved or deleted): a quiet
// warning badge with the path in its tooltip. The LoRA stays wherever it is used (nothing drops it); the mark says why
// it will not load. Nothing when the file is there (or unknown). Pure view over useIsLoraFileMissing.
import { Tooltip } from '@fluentui/react-components';
import { useLibraryStore } from '../../stores/libraryStore';
import { useIsLoraFileMissing } from '../../stores/loraIndexStore';
import { FileMissingBadge } from '../models/ModelBadges';

export function LoraFileMissingMark({ loraId }: { loraId: string }): JSX.Element | null {
	const missing = useIsLoraFileMissing(loraId);
	const path = useLibraryStore((state) => state.loras.find((lora) => lora.id === loraId)?.path ?? '');
	if (!missing) {
		return null;
	}
	return (
		<Tooltip content={`Not found at ${path} (moved or deleted). Pick it again from the LoRA picker, or remove it.`} relationship="description">
			<span>
				<FileMissingBadge />
			</span>
		</Tooltip>
	);
}
