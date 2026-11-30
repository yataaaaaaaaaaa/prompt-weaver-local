// A quiet status in a pane: an icon in the status's color, the message, and its actions on the same line (they wrap
// under it when narrow), with no box around it. For states that are information, not alarms: something is ready, can
// be downloaded, is being installed. Errors keep Fluent's MessageBar (their tint marks them; src/ui/calmControls.ts).
// The one owner of the status-line icons and their colors (Fluent status tokens). Pure view.
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { CheckmarkCircleRegular, InfoRegular, WarningRegular, type FluentIcon } from '@fluentui/react-icons';
import type { ReactNode } from 'react';

export type StatusLineIntent = 'success' | 'warning' | 'info';

const ICONS: Readonly<Record<StatusLineIntent, FluentIcon>> = {
	success: CheckmarkCircleRegular,
	warning: WarningRegular,
	info: InfoRegular,
};

const useStyles = makeStyles({
	root: {
		display: 'flex',
		alignItems: 'flex-start',
		flexWrap: 'wrap',
		columnGap: tokens.spacingHorizontalS,
		rowGap: tokens.spacingVerticalXS,
		minWidth: 0,
	},
	message: {
		display: 'flex',
		alignItems: 'flex-start',
		gap: tokens.spacingHorizontalS,
		flex: '1 1 12em',
		minWidth: 0,
		fontSize: tokens.fontSizeBase300,
		lineHeight: tokens.lineHeightBase300,
		color: tokens.colorNeutralForeground2,
		overflowWrap: 'anywhere',
	},
	icon: {
		flexShrink: 0,
		fontSize: tokens.fontSizeBase400,
		lineHeight: tokens.lineHeightBase300,
		marginTop: '1px',
	},
	success: { color: tokens.colorStatusSuccessForeground1 },
	warning: { color: tokens.colorStatusWarningForeground3 },
	info: { color: tokens.colorBrandForeground1 },
	actions: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: tokens.spacingHorizontalXS,
		marginLeft: 'auto',
	},
});

export type StatusLineProps = {
	intent: StatusLineIntent;
	children: ReactNode;
	actions?: ReactNode;
	className?: string;
};

export function StatusLine({ intent, children, actions, className }: StatusLineProps): JSX.Element {
	const styles = useStyles();
	const Icon = ICONS[intent];
	return (
		<div className={mergeClasses(styles.root, className)} data-status-intent={intent}>
			<span className={styles.message}>
				<Icon aria-hidden className={mergeClasses(styles.icon, styles[intent])} />
				<span>{children}</span>
			</span>
			{actions ? <span className={styles.actions}>{actions}</span> : null}
		</div>
	);
}
