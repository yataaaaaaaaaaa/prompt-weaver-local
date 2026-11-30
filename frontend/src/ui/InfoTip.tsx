// Explanations on demand instead of helper sentences under every field: a small quiet info button next to a title or
// a label opens a popover with the explanation. Click (or Enter / Space) opens it, Escape or a click outside closes it
// and the focus goes back to the button. The button is named after its topic ("About Seeds").
//
//   <GroupHeader title="Seeds" info="Seed behaviors apply after each generation; an empty seed is random." />
//   <InfoTip topic="Reference images">An IP-Adapter keeps the face ...</InfoTip>
//   <Field label={labelWithInfo('Image seed', 'An empty seed is random.')}>...</Field>
import { Button, InfoLabel, makeStyles, Popover, PopoverSurface, PopoverTrigger, tokens, type FieldProps } from '@fluentui/react-components';
import { InfoRegular } from '@fluentui/react-icons';
import type { ReactNode } from 'react';
import { typeRoles } from './design';

/** The accessible name of the info button about `topic`. */
export function infoTipLabel(topic: string): string {
	return `About ${topic}`;
}

const useStyles = makeStyles({
	surface: {
		maxWidth: '320px',
		...typeRoles.body,
		color: tokens.colorNeutralForeground1,
	},
	button: {
		minWidth: 'auto',
		color: tokens.colorNeutralForeground3,
	},
});

export type InfoTipProps = {
	/** What the explanation is about (the button's name: "About <topic>"). */
	topic: string;
	children: ReactNode;
};

export function InfoTip({ topic, children }: InfoTipProps): JSX.Element {
	const styles = useStyles();
	return (
		<Popover withArrow positioning="below-start">
			<PopoverTrigger disableButtonEnhancement>
				<Button appearance="transparent" size="small" icon={<InfoRegular />} aria-label={infoTipLabel(topic)} className={styles.button} />
			</PopoverTrigger>
			<PopoverSurface className={styles.surface} aria-label={topic}>
				{children}
			</PopoverSurface>
		</Popover>
	);
}

/** A Field label with Fluent's info button (InfoLabel): the label text, then an info button opening `info`. */
export function labelWithInfo(text: string, info: string | JSX.Element): FieldProps['label'] {
	return {
		children: (_: unknown, slotProps: Record<string, unknown>) => (
			<InfoLabel {...slotProps} info={info}>
				{text}
			</InfoLabel>
		),
	};
}
