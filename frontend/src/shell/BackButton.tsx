// Back, at the bottom of the navigation rail: returns to where the user came from (navigationStore.back: the section and
// its selected item: the output, the scene, the character...). A quiet icon button like Downloads and About, shown only
// while there is somewhere to go back to; its tooltip names the place and the shortcut (Alt+Left).
import { Button, Tooltip } from '@fluentui/react-components';
import { ArrowLeftRegular } from '@fluentui/react-icons';
import { SECTION_LABELS } from '../app/sections';
import { selectBackTarget, useNavigationStore } from '../stores/navigationStore';
import { ariaKeyShortcuts, withShortcut } from '../ui/keyboard';
import { useRailStyles } from './railStyles';

/** Accessible name of the button. */
export const BACK_LABEL = 'Back';

export function BackButton(): JSX.Element | null {
	const rail = useRailStyles();
	const target = useNavigationStore(selectBackTarget);
	const back = useNavigationStore((state) => state.back);
	if (target === null) {
		return null;
	}
	return (
		<Tooltip content={withShortcut(`Back to ${SECTION_LABELS[target.section]}`, 'back')} relationship="description" positioning="after">
			<Button
				appearance="subtle"
				className={rail.button}
				icon={{ children: <ArrowLeftRegular />, className: rail.buttonIcon }}
				aria-label={BACK_LABEL}
				aria-keyshortcuts={ariaKeyShortcuts('back')}
				onClick={back}
			/>
		</Tooltip>
	);
}
