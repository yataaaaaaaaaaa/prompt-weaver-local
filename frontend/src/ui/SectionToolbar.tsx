// Toolbar layout of the full-page library sections (Models, Images), rendered in SectionLayout's header next to the
// section title: one row that wraps when narrow: the view switch (a TabList), the search box, the filters of the shown
// view (a labelled group of quiet controls named by their aria-label, no visible labels: their values say what they
// are) and the section commands at the end. Pure layout view.
import { makeStyles, tokens } from '@fluentui/react-components';
import type { ReactNode } from 'react';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		columnGap: tokens.spacingHorizontalL,
		rowGap: tokens.spacingVerticalS,
		flex: '1 1 auto',
		minWidth: 0,
	},
	commands: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: tokens.spacingHorizontalS,
		marginLeft: 'auto',
	},
	filters: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		columnGap: tokens.spacingHorizontalS,
		rowGap: tokens.spacingVerticalS,
		minWidth: 0,
	},
});

/** Classes of the filter controls of a SectionToolbar row. */
export const useFilterStyles = makeStyles({
	search: {
		flex: '1 1 240px',
		minWidth: '200px',
		maxWidth: '420px',
	},
	dropdown: {
		minWidth: '150px',
		maxWidth: '220px',
	},
	hint: {
		color: tokens.colorNeutralForeground3,
	},
});

export type SectionToolbarProps = {
	/** The view switch (TabList). */
	views: ReactNode;
	/** The search box of the shown view (with SECTION_SEARCH_ATTRIBUTE), if it has one. */
	search?: ReactNode;
	/** Section commands, right aligned. */
	commands?: ReactNode;
	/** The filter controls of the shown view (none: no filter group). */
	filters?: ReactNode;
	/** Accessible name of the filter group (e.g. 'Model filters'). */
	filtersLabel: string;
};

export function SectionToolbar({ views, search, commands, filters, filtersLabel }: SectionToolbarProps): JSX.Element {
	const styles = useStyles();
	return (
		<div className={styles.root}>
			{views}
			{search}
			{filters ? (
				<div className={styles.filters} role="group" aria-label={filtersLabel}>
					{filters}
				</div>
			) : null}
			{commands ? <div className={styles.commands}>{commands}</div> : null}
		</div>
	);
}
