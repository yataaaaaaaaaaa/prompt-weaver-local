// Root providers: Fluent 2 theme (following the OS color scheme, with the calm design tokens of src/ui/design.ts), the
// calm look of Fluent's controls (src/ui/calmControls.ts), document-level static styles and the root error boundary.
// Every view renders inside this: the app (main.tsx) and every component test (src/test/render.tsx, with a forced
// color scheme), so there is one provider setup.
import { FluentProvider, makeStaticStyles, makeStyles, tokens } from '@fluentui/react-components';
import type { ReactNode } from 'react';
import { CALM_STYLE_HOOKS } from '../ui/calmControls';
import { surfaces } from '../ui/design';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useAppTheme, type ColorScheme } from './theme';

const useDocumentStyles = makeStaticStyles({
	'html, body, #root': {
		margin: 0,
		height: '100%',
		overflow: 'hidden',
		// The app root paints the window canvas; over Mica (desktop app) it is transparent, so the page must be too.
		backgroundColor: 'transparent',
	},
	'*, *::before, *::after': {
		boxSizing: 'border-box',
	},
	// Quiet scrollbars: a thin thumb on no track (the panes' own fill shows through).
	'*': {
		scrollbarWidth: 'thin',
		scrollbarColor: `${tokens.colorNeutralStroke1} transparent`,
	},
});

const useStyles = makeStyles({
	root: {
		height: '100%',
		overflow: 'hidden',
		backgroundColor: surfaces.canvas,
		color: tokens.colorNeutralForeground1,
		fontFamily: tokens.fontFamilyBase,
	},
});

export type AppProvidersProps = {
	children: ReactNode;
	/** Forces the theme instead of following the OS color scheme (component tests). */
	colorScheme?: ColorScheme;
};

export function AppProviders({ children, colorScheme }: AppProvidersProps): JSX.Element {
	useDocumentStyles();
	const styles = useStyles();
	const theme = useAppTheme(colorScheme);
	// applyStylesToPortals defaults to true, which copies `styles.root` onto every portal mount node. Fluent positions
	// that node absolutely at z-index 1000000, so the full-height opaque background would cover the whole app as soon
	// as the first tooltip/menu/toast portal exists. Portals still receive the theme tokens without it.
	return (
		<FluentProvider theme={theme} className={styles.root} applyStylesToPortals={false} customStyleHooks_unstable={CALM_STYLE_HOOKS}>
			<ErrorBoundary>{children}</ErrorBoundary>
		</FluentProvider>
	);
}
