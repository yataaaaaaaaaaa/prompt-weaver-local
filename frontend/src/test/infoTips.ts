// Component test helpers for the explanations on demand (src/ui/InfoTip.tsx), which replaced the helper sentences under
// titles and fields: an InfoTip (a group's or a pane's title, GroupHeader / PaneSection `info`) is a button named
// 'About <topic>' opening a popover (role group named after the topic); a field label with info (labelWithInfo, a
// Fluent InfoLabel) has an info button named '<label> information' opening a note. Both open in a portal, so their
// content is queried from the document; Escape closes them and gives the focus back to the button.
import { screen, waitFor, within } from '@testing-library/react';
import { expect } from 'vitest';
import { infoTipLabel } from '../ui/InfoTip';
import type { renderWithProviders } from './render';

type User = ReturnType<typeof renderWithProviders>['user'];

function scope(container?: HTMLElement) {
	return container ? within(container) : screen;
}

/** The info button of an InfoTip about `topic` ('About <topic>'). */
export function infoTipButton(topic: string, container?: HTMLElement): HTMLElement {
	return scope(container).getByRole('button', { name: infoTipLabel(topic) });
}

/** Opens the InfoTip about `topic` and returns its popover (the group of that name that was not there before). */
export async function openInfoTip(user: User, topic: string, container?: HTMLElement): Promise<HTMLElement> {
	const before = new Set(screen.queryAllByRole('group', { name: topic }));
	await user.click(infoTipButton(topic, container));
	return waitFor(() => {
		const popover = screen.queryAllByRole('group', { name: topic }).find((group) => !before.has(group));
		if (!popover) {
			throw new Error(`no popover about ${topic}`);
		}
		return popover;
	});
}

/** The info button of a field label with info ('<label> information'). */
export function fieldInfoButton(label: string, container?: HTMLElement): HTMLElement {
	return scope(container).getByRole('button', { name: `${label} information` });
}

/** Opens the info of the field labelled `label` and returns its note (the only one open). */
export async function openFieldInfo(user: User, label: string, container?: HTMLElement): Promise<HTMLElement> {
	const button = fieldInfoButton(label, container);
	await user.click(button);
	await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'true'));
	return screen.findByRole('note');
}

/** Closes an open info popover (an InfoTip's popover or a field's note) with Escape. */
export async function closeInfo(user: User, popover: HTMLElement): Promise<void> {
	await user.keyboard('{Escape}');
	await waitFor(() => expect(popover).not.toBeInTheDocument());
}
