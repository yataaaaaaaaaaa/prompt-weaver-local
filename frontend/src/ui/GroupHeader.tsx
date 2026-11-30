// The header of a group inside a pane (Model, LoRAs, Seeds in the generation panel; Tags, LoRAs in an image's
// details...): its title, an optional InfoTip with the explanation that used to be a helper sentence, and the group's
// own actions at the end (quiet buttons). One look for every group of every pane.
import { makeStyles, mergeClasses } from '@fluentui/react-components';
import { createElement, type ReactNode } from 'react';
import { space } from './design';
import { InfoTip } from './InfoTip';
import { useTextStyles } from './Surface';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		alignItems: 'center',
		gap: space.inline,
		minHeight: '32px',
		minWidth: 0,
	},
	title: {
		display: 'flex',
		alignItems: 'center',
		gap: '2px',
		flex: '1 1 auto',
		minWidth: 0,
	},
	actions: {
		display: 'flex',
		alignItems: 'center',
		gap: '2px',
		flexShrink: 0,
	},
});

export type GroupHeaderProps = {
	title: ReactNode;
	/** Heading level of the title (default 3). */
	level?: 2 | 3 | 4;
	/** Id of the heading (aria-labelledby of the group). */
	id?: string;
	/** The explanation, behind an info button named "About <infoTopic ?? title>". */
	info?: ReactNode;
	/** The InfoTip's topic when the title is not a plain string. */
	infoTopic?: string;
	/** The group's actions, at the end. */
	actions?: ReactNode;
	className?: string;
};

export function GroupHeader({ title, level = 3, id, info, infoTopic, actions, className }: GroupHeaderProps): JSX.Element {
	const styles = useStyles();
	const text = useTextStyles();
	const topic = infoTopic ?? (typeof title === 'string' ? title : '');
	return (
		<div className={mergeClasses(styles.root, className)}>
			<div className={styles.title}>
				{createElement(`h${level}`, { id, className: mergeClasses(text.groupTitle, text.truncate) }, title)}
				{info ? <InfoTip topic={topic}>{info}</InfoTip> : null}
			</div>
			{actions ? <div className={styles.actions}>{actions}</div> : null}
		</div>
	);
}
