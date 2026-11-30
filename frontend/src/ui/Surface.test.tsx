// The calm surfaces and quiet statuses (src/ui/Surface.tsx, src/ui/StatusLine.tsx) inside the app's real providers: a
// Surface renders the element asked for with its level's classes, never a frame (no border declared), the selected
// one a brand ring, the interactive one a hover fill; a StatusLine shows its message with the icon of its intent and
// its actions, without a box.
import { Button } from '@fluentui/react-components';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/render';
import { StatusLine } from './StatusLine';
import { Surface } from './Surface';

/** The CSS declarations that apply to an element (jsdom matching over the app's style sheets). */
function declarationsOf(element: HTMLElement): string {
	return Array.from(document.styleSheets)
		.flatMap((sheet) => Array.from(sheet.cssRules))
		.filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && !rule.selectorText.includes(':') && element.matches(rule.selectorText))
		.map((rule) => rule.style.cssText)
		.join(' ');
}

describe('Surface', () => {
	it('renders the element asked for, filled at its level, rounded and without a frame', () => {
		renderWithProviders(
			<Surface as="article" level="card" aria-label="Subject category">
				content
			</Surface>,
		);

		const card = screen.getByRole('article', { name: 'Subject category' });
		const declarations = declarationsOf(card);
		expect(declarations).toContain('background-color: var(--calmCard)');
		expect(declarations).toContain('box-shadow: var(--calmCardShadow)');
		expect(declarations).toMatch(/border-(top-left-)?radius/);
		expect(declarations).not.toMatch(/border-(top|right|bottom|left)-(style|width|color)/);
	});

	it('uses the layer and stage fills, the brand ring when selected and the pane inset', () => {
		renderWithProviders(
			<>
				<Surface level="layer" inset="pane" data-testid="layer" />
				<Surface level="stage" data-testid="stage" />
				<Surface level="card" selected data-testid="selected" />
			</>,
		);

		expect(declarationsOf(screen.getByTestId('layer'))).toContain('background-color: var(--calmLayer)');
		expect(declarationsOf(screen.getByTestId('layer'))).toMatch(/padding/);
		expect(declarationsOf(screen.getByTestId('stage'))).toContain('background-color: var(--calmStage)');
		expect(declarationsOf(screen.getByTestId('selected'))).toContain('var(--colorBrandStroke1)');
	});
});

describe('StatusLine', () => {
	it('shows its message with the icon of its intent and its actions, without a box', () => {
		renderWithProviders(
			<StatusLine intent="warning" actions={<Button>Download</Button>}>
				Download the IP-Adapter to use reference images.
			</StatusLine>,
		);

		const line = screen.getByText('Download the IP-Adapter to use reference images.').closest('[data-status-intent]') as HTMLElement;
		expect(line).toHaveAttribute('data-status-intent', 'warning');
		expect(line.querySelector('svg')).not.toBeNull();
		expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
		expect(declarationsOf(line)).not.toMatch(/border-(top|right|bottom|left)-(style|width|color)/);
	});
});
