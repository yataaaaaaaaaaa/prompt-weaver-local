// Status of a downloadable file as the views show it: the single owner of the label, color and icon of every
// VersionStatusKind (src/domain/modelCatalog.ts), e.g. 'On disk' for a local copy found by the backend. Used by the
// model result cards and detail panel, the image resources (which add their own resolution states) and the IP-Adapter files of
// the characters views. StatusBadge renders a look (a quiet ghost badge: colored icon and text, no box) and forwards
// its ref and extra props, so a Tooltip can wrap it.
import { Badge, mergeClasses, type BadgeProps } from '@fluentui/react-components';
import {
	ArrowDownloadRegular,
	ArrowSyncCircleRegular,
	CheckmarkCircleRegular,
	CloudArrowDownRegular,
	ErrorCircleRegular,
	HardDriveRegular,
	WarningRegular,
	type FluentIcon,
} from '@fluentui/react-icons';
import { forwardRef } from 'react';
import type { VersionStatusKind } from '../../domain/modelCatalog';
import { useQuietBadgeStyles } from './ModelBadges';

export type StatusBadgeLook = { label: string; color: NonNullable<BadgeProps['color']>; icon: FluentIcon };

/** Look of every VersionStatusKind (exhaustive: the type-check fails when a status is added). */
export const VERSION_STATUS_BADGES: Readonly<Record<VersionStatusKind, StatusBadgeLook>> = {
	in_library: { label: 'In library', color: 'success', icon: CheckmarkCircleRegular },
	on_disk: { label: 'On disk', color: 'success', icon: HardDriveRegular },
	remote: { label: 'Available to download', color: 'informative', icon: CloudArrowDownRegular },
	installing: { label: 'Downloading', color: 'brand', icon: ArrowDownloadRegular },
	verifying: { label: 'Verifying', color: 'brand', icon: ArrowSyncCircleRegular },
	failed: { label: 'Failed', color: 'danger', icon: ErrorCircleRegular },
	unavailable: { label: 'Not supported', color: 'warning', icon: WarningRegular },
};

export type StatusBadgeProps = Omit<BadgeProps, 'color' | 'icon' | 'appearance' | 'children'> & { look: StatusBadgeLook };

/** A ghost badge with the look's icon, color and label. */
export const StatusBadge = forwardRef<HTMLDivElement, StatusBadgeProps>(function StatusBadge({ look, className, ...props }, ref) {
	const { label, color, icon: Icon } = look;
	const quiet = useQuietBadgeStyles();
	return (
		<Badge ref={ref} appearance="ghost" color={color} icon={<Icon />} {...props} className={mergeClasses(color === 'brand' && quiet.brand, className)}>
			{label}
		</Badge>
	);
});

export type VersionStatusBadgeProps = Omit<StatusBadgeProps, 'look'> & { kind: VersionStatusKind };

/** The badge of a VersionStatusKind. */
export const VersionStatusBadge = forwardRef<HTMLDivElement, VersionStatusBadgeProps>(function VersionStatusBadge({ kind, ...props }, ref) {
	return <StatusBadge ref={ref} look={VERSION_STATUS_BADGES[kind]} {...props} />;
});
