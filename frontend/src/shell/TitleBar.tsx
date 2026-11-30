// The app's own title bar in the desktop app on Windows (electron/windowChrome.cjs: titleBarStyle 'hidden'): a
// draggable strip on the window canvas (Mica) with the app's mark and name, under which the system draws the minimize /
// maximize / close buttons (the window controls overlay; its area is kept free). Shown during boot too, so the
// window can always be moved. In the browser, and with the native frame, there is none.
import { makeStyles, tokens } from '@fluentui/react-components';
import { SparkleRegular } from '@fluentui/react-icons';
import type { CSSProperties } from 'react';
import { desktop } from '../services/desktop';
import { textColors, typeRoles } from '../ui/design';
import { RAIL_WIDTH } from './railStyles';

/** The app name in the title bar (the window title). */
export const APP_TITLE = 'Prompt Weaver Local';

/** Title bar height without the overlay geometry (env() fallback): electron/windowChrome.cjs TITLE_BAR_HEIGHT. */
const FALLBACK_HEIGHT = '40px';

const useStyles = makeStyles({
	root: {
		display: 'flex',
		alignItems: 'center',
		flexShrink: 0,
		height: `env(titlebar-area-height, ${FALLBACK_HEIGHT})`,
		// Keep clear of the system caption buttons at the end (the overlay's area is outside titlebar-area-*).
		paddingRight: `calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw))`,
		userSelect: 'none',
		color: textColors.secondary,
		...typeRoles.meta,
	},
	mark: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		width: RAIL_WIDTH,
		flexShrink: 0,
		color: tokens.colorBrandForeground1,
		fontSize: tokens.fontSizeBase400,
	},
});

/** Electron's drag region (not a typed CSS property). */
const DRAG_REGION = { WebkitAppRegion: 'drag' } as CSSProperties;

export function TitleBar(): JSX.Element | null {
	const styles = useStyles();
	if (desktop.windowChrome().titleBar !== 'overlay') {
		return null;
	}
	return (
		<div className={styles.root} style={DRAG_REGION} data-title-bar="">
			<span className={styles.mark} aria-hidden>
				<SparkleRegular />
			</span>
			<span>{APP_TITLE}</span>
		</div>
	);
}
