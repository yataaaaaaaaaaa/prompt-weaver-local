// Negative prompt of the generation settings store.
import { useGenerationSettingsStore } from '../../stores/generationSettingsStore';
import { ExpandableTextarea } from '../../ui/ExpandableTextarea';
import { PaneSection } from '../../ui/PaneLayout';

export function NegativePromptSection(): JSX.Element {
	const negativePrompt = useGenerationSettingsStore((state) => state.negativePrompt);
	const setNegativePrompt = useGenerationSettingsStore((state) => state.setNegativePrompt);

	return (
		<PaneSection title="Negative prompt">
			<ExpandableTextarea
				label="Negative prompt"
				minRows={3}
				maxRows={12}
				value={negativePrompt}
				onChange={(_event, data) => setNegativePrompt(data.value)}
			/>
		</PaneSection>
	);
}
