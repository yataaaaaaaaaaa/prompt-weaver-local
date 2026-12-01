// Application root view: boots the session once, then shows the app shell (navigation rail + task sections), under
// the app's own title bar in the desktop app (src/shell/TitleBar.tsx). Notifications and global keyboard shortcuts
// are active in every phase.
import { makeStyles } from '@fluentui/react-components';
import { useEffect } from 'react';
import { TitleBar } from '../shell/TitleBar';
import { useSessionStore } from '../stores/sessionStore';
import { BootScreen } from '../shell/BootScreen';
import { NotificationsHost } from '../shell/NotificationsHost';
import { AppShell } from '../shell/AppShell';
import { useGlobalShortcuts } from './useGlobalShortcuts';

const useStyles = makeStyles({
	window: {
		display: 'flex',
		flexDirection: 'column',
		height: '100%',
		minHeight: 0,
	},
	content: {
		flex: 1,
		minHeight: 0,
	},
});

export function App(): JSX.Element {
	const styles = useStyles();
	useGlobalShortcuts();
	const ready = useSessionStore((state) => state.phase === 'ready');

	useEffect(() => {
		void useSessionStore.getState().start();
	}, []);

	return (
		<div className={styles.window}>
			<TitleBar />
			<div className={styles.content}>{ready ? <AppShell /> : <BootScreen />}</div>
			<NotificationsHost />
		</div>
	);
}
