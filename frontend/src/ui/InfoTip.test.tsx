// InfoTip, labelWithInfo and GroupHeader (src/ui/InfoTip.tsx, src/ui/GroupHeader.tsx) inside the app's real providers:
// an explanation on demand instead of a helper sentence: a small button named 'About <topic>' opens it in a popover
// (mouse or keyboard), Escape closes it and gives the focus back; a Field label with the info button keeps the field's
// name; a group header has its heading, its info button and its actions.
import { Button, Field, Input } from '@fluentui/react-components';
import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/render';
import { GroupHeader } from './GroupHeader';
import { InfoTip, infoTipLabel, labelWithInfo } from './InfoTip';

describe('InfoTip', () => {
	it('keeps the explanation out of sight until its button is used', async () => {
		const { user } = renderWithProviders(<InfoTip topic="Seeds">An empty seed is random.</InfoTip>);

		expect(screen.queryByText('An empty seed is random.')).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: infoTipLabel('Seeds') }));

		expect(await screen.findByText('An empty seed is random.')).toBeInTheDocument();
	});

	it('opens from the keyboard and closes with Escape, the focus back on its button', async () => {
		const { user } = renderWithProviders(<InfoTip topic="Seeds">An empty seed is random.</InfoTip>);
		const button = screen.getByRole('button', { name: 'About Seeds' });

		act(() => button.focus());
		await user.keyboard('{Enter}');
		await screen.findByText('An empty seed is random.');
		await user.keyboard('{Escape}');

		await waitFor(() => expect(screen.queryByText('An empty seed is random.')).not.toBeInTheDocument());
		expect(button).toHaveFocus();
	});
});

describe('labelWithInfo', () => {
	it('labels the field with its text and adds an info button with the explanation', async () => {
		const { user } = renderWithProviders(
			<Field label={labelWithInfo('Scene tags', 'Added to the prompt of this scene.')}>
				<Input />
			</Field>,
		);

		expect(screen.getByRole('textbox', { name: 'Scene tags' })).toBeInTheDocument();
		const info = screen.getAllByRole('button').find((button) => button.closest('[class*="InfoLabel"], .fui-InfoLabel'));
		expect(info).toBeDefined();
		await user.click(info!);

		expect(await screen.findByText('Added to the prompt of this scene.')).toBeInTheDocument();
	});
});

describe('GroupHeader', () => {
	it('shows its heading at the given level, its info button and its actions', () => {
		renderWithProviders(<GroupHeader title="LoRAs" level={3} info="What the LoRAs do." actions={<Button>Clear</Button>} />);

		expect(screen.getByRole('heading', { level: 3, name: 'LoRAs' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'About LoRAs' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
	});

	it('has no info button without an explanation, and names it after infoTopic when given', () => {
		const { rerender } = renderWithProviders(<GroupHeader title="Model" />);
		expect(screen.queryByRole('button')).not.toBeInTheDocument();

		rerender(<GroupHeader title="Reference images (IP-Adapter)" infoTopic="Reference images" info="Optional." />);
		expect(screen.getByRole('button', { name: 'About Reference images' })).toBeInTheDocument();
	});
});
