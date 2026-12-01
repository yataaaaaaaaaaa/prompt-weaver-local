// The icon of every picture action (src/domain/pictureActions.ts): one icon per action, the same in every menu and
// toolbar (exhaustive: the type-check fails when an action is added without its icon).
import {
	ArrowShuffleRegular,
	BookAddRegular,
	CopyRegular,
	DeleteRegular,
	ImageArrowForwardRegular,
	ImageEditRegular,
	LayerRegular,
	OpenRegular,
	PersonAddRegular,
	PersonSquareAddRegular,
	SaveImageRegular,
	type FluentIcon,
} from '@fluentui/react-icons';
import type { PictureActionId } from '../../domain/pictureActions';

export const PICTURE_ACTION_ICONS: Readonly<Record<PictureActionId, FluentIcon>> = {
	edit: ImageEditRegular,
	'add-to-story': BookAddRegular,
	'create-character': PersonAddRegular,
	'character-reference': PersonSquareAddRegular,
	remix: ArrowShuffleRegular,
	'use-loras': LayerRegular,
	'copy-prompt': CopyRegular,
	'show-in-create': ImageArrowForwardRegular,
	'open-source': OpenRegular,
	export: SaveImageRegular,
	trash: DeleteRegular,
};
