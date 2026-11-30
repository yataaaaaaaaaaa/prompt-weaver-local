// Layout primitives of the tool panels (generation panel, detail panels; their scrolling body has no padding):
// PaneContent = padded column; PaneSection = a titled group (src/ui/GroupHeader.tsx: heading, an optional InfoTip
// instead of a helper sentence, optional header actions) set apart from the previous one by space, not by a line;
// PaneGrid = two-column field grid. Shared by every panel view.
import { makeStyles, mergeClasses, tokens, useId } from '@fluentui/react-components';
import type { CSSProperties, ReactNode } from 'react';
import { space } from './design';
import { GroupHeader } from './GroupHeader';

const useStyles = makeStyles({
	content: {
		display: 'flex',
		flexDirection: 'column',
		gap: space.stack,
		paddingTop: space.paneInsetY,
		paddingBottom: tokens.spacingVerticalXXL,
		paddingLeft: space.paneInsetX,
		paddingRight: space.paneInsetX,
		boxSizing: 'border-box',
		minWidth: 0,
	},
	section: {
		display: 'flex',
		flexDirection: 'column',
		gap: tokens.spacingVerticalS,
		minWidth: 0,
		':not(:first-child)': {
			paddingTop: `calc(${space.groupGap} - ${space.stack})`,
		},
	},
	// Fields keep their own height: a hint under one field never stretches the field next to it.
	grid: {
		display: 'grid',
		gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
		alignItems: 'start',
		columnGap: tokens.spacingHorizontalM,
		rowGap: tokens.spacingVerticalS,
	},
	// Two columns while each gets at least --pane-grid-min-column, else one (never more than two).
	responsive: {
		gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, max(var(--pane-grid-min-column), calc((100% - ${tokens.spacingHorizontalM}) / 2))), 1fr))`,
	},
});

export function PaneContent({ children }: { children: ReactNode }): JSX.Element {
	const styles = useStyles();
	return <div className={styles.content}>{children}</div>;
}

export type PaneSectionProps = {
	title: string;
	/** Heading level of the title: 3 by default (a part of a panel under its region's or item's h2); 2 for a part of a
	 *  full-page section's detail panel that has no item heading of its own (under the section's h1). */
	level?: 2 | 3;
	/** Buttons shown on the right of the heading. */
	actions?: ReactNode;
	/** An explanation behind the heading's info button ("About <title>"), instead of a sentence in the section. */
	info?: ReactNode;
	/** The info button's topic when it differs from the title ("About <infoTopic>"). */
	infoTopic?: string;
	children?: ReactNode;
};

export function PaneSection({ title, level = 3, actions, info, infoTopic, children }: PaneSectionProps): JSX.Element {
	const styles = useStyles();
	const headingId = useId('pane-section-');
	return (
		<section className={styles.section} aria-labelledby={headingId}>
			<GroupHeader title={title} level={level} id={headingId} info={info} infoTopic={infoTopic} actions={actions} />
			{children}
		</section>
	);
}

export type PaneGridProps = {
	children: ReactNode;
	/** Narrowest column (CSS length, e.g. '160px'): below two of these the fields stack in one column, so labels and
	 *  values never wrap or get cut in a narrow pane. Without it the grid always has two columns. */
	minColumnWidth?: string;
};

/** Two equal columns of form fields (one in a narrow pane when `minColumnWidth` is given). */
export function PaneGrid({ children, minColumnWidth }: PaneGridProps): JSX.Element {
	const styles = useStyles();
	return (
		<div
			className={mergeClasses(styles.grid, minColumnWidth !== undefined && styles.responsive)}
			style={minColumnWidth !== undefined ? ({ '--pane-grid-min-column': minColumnWidth } as CSSProperties) : undefined}
		>
			{children}
		</div>
	);
}
