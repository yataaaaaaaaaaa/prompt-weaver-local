// Action area of a version, on its result card and in the detail panel, chosen by the version status (useVersionStatus
// of the catalog store):
// remote -> 'Download and use'; on_disk / in_library -> 'Use' (+ 'Copy prompt token' for local embeddings);
// installing -> progress + Cancel; failed -> error with Retry / Dismiss; unavailable -> disabled with the reason.
// The first three are the everyday actions (isEverydayStatus): a result tile shows them over its preview, revealed on
// hover or focus (`onPicture`: buttons that read on any picture); the others are states and stay in view (a tile
// leaves out a version that cannot be installed: its status badge says why, in its tooltip).
// Every action is a catalog store action (install also registers and selects the model).
import { Button, Caption1, makeStyles, mergeClasses, MessageBar, MessageBarActions, MessageBarBody, MessageBarTitle, tokens } from '@fluentui/react-components';
import { ArrowClockwiseRegular, ArrowDownloadRegular, CheckmarkRegular, CopyRegular } from '@fluentui/react-icons';
import type { RemoteModel, RemoteModelVersion } from '../../api/types';
import { installFile } from '../../domain/modelCatalog';
import { useModelCatalogStore, type VersionStatus } from '../../stores/modelCatalogStore';
import { elevation } from '../../ui/design';
import { InstallProgress } from './InstallProgress';

const useStyles = makeStyles({
	row: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: tokens.spacingHorizontalS,
	},
	column: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'flex-start',
		gap: tokens.spacingVerticalXS,
	},
	reason: {
		color: tokens.colorNeutralForeground3,
		overflowWrap: 'anywhere',
	},
	// A secondary button over a picture: an opaque surface, lifted.
	onPicture: {
		backgroundColor: tokens.colorNeutralBackground1,
		boxShadow: elevation.raised,
		':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
	},
});

/** The statuses whose action is an everyday one (Download and use, Use): no state to show, only the action. */
export function isEverydayStatus(status: VersionStatus): boolean {
	return status.kind === 'remote' || status.kind === 'on_disk' || status.kind === 'in_library';
}

export type InstallActionProps = {
	model: RemoteModel;
	version: RemoteModelVersion;
	status: VersionStatus;
	/** The buttons sit over a picture (a result tile's preview). */
	onPicture?: boolean;
	/** In a result tile: no disabled button next to the reason a version cannot be installed. */
	tile?: boolean;
};

export function InstallAction({ model, version, status, onPicture = false, tile = false }: InstallActionProps): JSX.Element | null {
	const styles = useStyles();
	const install = useModelCatalogStore((state) => state.install);
	const dismissInstallError = useModelCatalogStore((state) => state.dismissInstallError);
	const copyEmbeddingToken = useModelCatalogStore((state) => state.copyEmbeddingToken);
	const runInstall = () => void install(model, version);

	switch (status.kind) {
		case 'remote':
			return (
				<div className={styles.row}>
					<Button appearance="primary" icon={<ArrowDownloadRegular />} onClick={runInstall}>
						Download and use
					</Button>
				</div>
			);
		case 'on_disk':
		case 'in_library': {
			const localPath = model.kind === 'embedding' ? (installFile(version)?.local_path ?? null) : null;
			return (
				<div className={styles.row}>
					<Button appearance="primary" icon={<CheckmarkRegular />} onClick={runInstall}>
						Use
					</Button>
					{localPath ? (
						<Button className={mergeClasses(onPicture && styles.onPicture)} icon={<CopyRegular />} onClick={() => void copyEmbeddingToken(localPath)}>
							Copy prompt token
						</Button>
					) : null}
				</div>
			);
		}
		case 'installing':
		case 'verifying':
			return status.install ? <InstallProgress install={status.install} progress={status.progress} title={status.progress?.title || model.name} /> : null;
		case 'failed':
			return (
				<MessageBar intent="error" layout="multiline">
					<MessageBarBody>
						<MessageBarTitle>Install failed</MessageBarTitle>
						{status.reason}
					</MessageBarBody>
					<MessageBarActions>
						<Button size="small" icon={<ArrowClockwiseRegular />} onClick={runInstall}>
							Retry
						</Button>
						<Button size="small" appearance="subtle" onClick={() => dismissInstallError(status.installKey)}>
							Dismiss
						</Button>
					</MessageBarActions>
				</MessageBar>
			);
		case 'unavailable':
			return tile ? (
				<Caption1 className={styles.reason}>{status.reason}</Caption1>
			) : (
				<div className={styles.column}>
					<Button appearance="primary" icon={<ArrowDownloadRegular />} disabled>
						Download and use
					</Button>
					<Caption1 className={styles.reason}>{status.reason}</Caption1>
				</div>
			);
	}
}
