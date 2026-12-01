// THE picture actions menu: one quiet ⋯ button (src/ui/OverflowMenu.tsx) with every action a picture offers, in THE
// order, wording and icons of src/domain/pictureActions.ts, wherever a picture appears (Create's viewer and filmstrip,
// the output details, a story scene's picture and variants, an online image, a character's reference images, the Edit
// versions). Add to story and Use as character reference open a submenu (New story and the stories; the characters).
// The actions run through src/stores/pictureActions.ts. Thin view over the story and characters stores (the targets).
import { Menu, MenuPopover, MenuTrigger, type ButtonProps, type MenuProps } from '@fluentui/react-components';
import { BookAddRegular, BookOpenRegular, PersonRegular } from '@fluentui/react-icons';
import { forwardRef, useMemo, type ReactElement } from 'react';
import { PICTURE_ACTIONS, pictureActionIds, type PictureActionId, type PictureRef } from '../../domain/pictureActions';
import { useCharactersStore } from '../../stores/charactersStore';
import { runPictureAction } from '../../stores/pictureActions';
import { useStoryStore } from '../../stores/storyStore';
import { OverflowItems, OverflowMenu, type OverflowAction } from '../../ui/OverflowMenu';
import { STORY_LABELS } from '../story/storyLabels';
import { PICTURE_ACTION_ICONS } from './pictureActionIcons';

/** The accessible name of a picture's menu: 'Actions for #0000000004', 'Actions for this image'. */
export function pictureMenuLabel(picture: PictureRef): string {
	switch (picture.kind) {
		case 'output':
			return `Actions for #${picture.outputId}`;
		case 'online':
			return 'Actions for this image';
		case 'character-image':
			return `Actions for this reference image of ${picture.name}`;
	}
}

/** The menu items of `picture` (THE order), its submenus filled from the stories and the characters. */
export function usePictureActionItems(picture: PictureRef | null, except: readonly PictureActionId[] = []): OverflowAction[] {
	const stories = useStoryStore((state) => state.stories);
	const characters = useCharactersStore((state) => state.characters);
	return useMemo(() => {
		if (picture === null) {
			return [];
		}
		return pictureActionIds(picture, except).map((id): OverflowAction => {
			const spec = PICTURE_ACTIONS[id];
			const Icon = PICTURE_ACTION_ICONS[id];
			const base = { key: id, label: spec.label, icon: <Icon />, dividerBefore: id === 'trash' };
			if (spec.target === 'story') {
				return {
					...base,
					itemsHeader: 'Add a scene to',
					items: [
						{ key: 'new', label: STORY_LABELS.addToNewStory, icon: <BookAddRegular />, onClick: () => void runPictureAction(id, picture, null) },
						...stories.map((story, index) => ({
							key: story.id,
							label: story.title,
							icon: <BookOpenRegular />,
							dividerBefore: index === 0,
							onClick: () => void runPictureAction(id, picture, story.id),
						})),
					],
				};
			}
			if (spec.target === 'character') {
				return {
					...base,
					disabled: characters.length === 0,
					items: characters.map((character) => ({ key: character.id, label: character.name, icon: <PersonRegular />, onClick: () => void runPictureAction(id, picture, character.id) })),
				};
			}
			return { ...base, intent: spec.danger ? 'danger' : undefined, onClick: () => void runPictureAction(id, picture) };
		});
		// `except` is a constant array of each place: compared by content.
	}, [picture, except.join(' '), stories, characters]);
}

export type PictureActionsMenuProps = {
	picture: PictureRef;
	/** The actions the place already is (Show in Create inside Create...). */
	except?: readonly PictureActionId[];
	/** The trigger's name (default pictureMenuLabel). */
	label?: string;
	size?: ButtonProps['size'];
	className?: string;
	positioning?: MenuProps['positioning'];
};

/** A ⋯ button with the picture's actions. */
export const PictureActionsMenu = forwardRef<HTMLButtonElement, PictureActionsMenuProps>(function PictureActionsMenu(
	{ picture, except = [], label, size, className, positioning },
	ref,
) {
	const actions = usePictureActionItems(picture, except);
	return <OverflowMenu ref={ref} label={label ?? pictureMenuLabel(picture)} actions={actions} size={size} className={className} positioning={positioning} />;
});

export type PictureContextMenuProps = {
	picture: PictureRef;
	except?: readonly PictureActionId[];
	/** The picture's element (a thumbnail): its context menu (right click, Shift+F10, the Menu key) is the picture's
	 *  actions. */
	children: ReactElement;
};

/** The same actions as the context menu of a picture element (filmstrip thumbnails, variants, versions, reference
 *  images), where a ⋯ button per picture would crowd the strip. */
export function PictureContextMenu({ picture, except = [], children }: PictureContextMenuProps): JSX.Element {
	const actions = usePictureActionItems(picture, except);
	return (
		<Menu openOnContext hasIcons>
			<MenuTrigger disableButtonEnhancement>{children}</MenuTrigger>
			<MenuPopover aria-label={pictureMenuLabel(picture)}>
				<OverflowItems actions={actions} />
			</MenuPopover>
		</Menu>
	);
}
