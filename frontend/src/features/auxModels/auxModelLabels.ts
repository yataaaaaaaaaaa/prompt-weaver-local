// THE UI labels of the auxiliary model files (IP-Adapters, ControlNets, annotators): shown by the IP-Adapter files of the
// Characters section and by what an edit needs in the Edit section. Pure data.
import type { AuxFileRole } from '../../api/types';

/** Every AuxFileRole with its UI label (exhaustive: the type-check fails when the backend adds one). */
export const AUX_FILE_ROLE_LABELS: Readonly<Record<AuxFileRole, string>> = {
	adapter: 'Adapter',
	image_encoder: 'Image encoder',
	controlnet: 'ControlNet',
	annotator: 'Annotator',
};
