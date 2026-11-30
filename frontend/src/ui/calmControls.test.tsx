// The calm look of Fluent's controls (src/ui/calmControls.ts, applied by the app's FluentProvider custom style hooks)
// inside the app's real providers: an outline text field, dropdown or spin button gets the soft fill and keeps only
// its bottom stroke; an invalid or a disabled one keeps Fluent's look; a secondary button gets the soft fill without a
// frame unless it shows a semantic state; an inline message bar loses its frame, a toast keeps it.
import { Button, Dropdown, Field, Input, MessageBar, MessageBarBody, Option, SpinButton, Textarea } from '@fluentui/react-components';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/render';
import { TOAST_ATTRIBUTE } from './calmControls';

/** Every declaration of the app's style sheets that applies to the element without a pseudo state (jsdom). */
function restingDeclarations(element: Element): string {
	return Array.from(document.styleSheets)
		.flatMap((sheet) => Array.from(sheet.cssRules))
		.filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && !rule.selectorText.includes(':') && element.matches(rule.selectorText))
		.map((rule) => rule.style.cssText)
		.join(' ');
}

/** The value the last applying rule gives a property (the atomic class merged last wins: one rule per property). */
function restingValue(element: Element, property: string): string | null {
	const rules = Array.from(document.styleSheets)
		.flatMap((sheet) => Array.from(sheet.cssRules))
		.filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && !rule.selectorText.includes(':') && element.matches(rule.selectorText))
		.filter((rule) => rule.style.getPropertyValue(property) !== '');
	return rules.length > 0 ? rules[rules.length - 1].style.getPropertyValue(property) : null;
}

const rootOf = (control: HTMLElement) => control.closest('.fui-Input, .fui-Textarea, .fui-SpinButton, .fui-Dropdown') as HTMLElement;

describe('calm controls', () => {
	it('gives outline fields the soft control fill and transparent sides, keeping the bottom stroke', () => {
		renderWithProviders(
			<>
				<Input aria-label="Seed" />
				<Textarea aria-label="Negative prompt" />
				<SpinButton aria-label="Steps" />
			</>,
		);

		for (const control of [screen.getByRole('textbox', { name: 'Seed' }), screen.getByRole('textbox', { name: 'Negative prompt' })]) {
			const root = rootOf(control);
			expect(restingDeclarations(root)).toContain('background-color: var(--calmControl)');
			expect(restingValue(root, 'border-top-color')).toBe('transparent');
			expect(restingValue(root, 'border-left-color')).toBe('transparent');
			expect(restingValue(root, 'border-bottom-color')).not.toBe('transparent');
		}
		expect(restingDeclarations(rootOf(screen.getByRole('spinbutton', { name: 'Steps' })))).toContain('background-color: var(--calmControl)');
	});

	it('gives dropdowns the same fill', () => {
		renderWithProviders(
			<Dropdown aria-label="Sort by" value="Newest">
				<Option value="newest">Newest</Option>
			</Dropdown>,
		);

		expect(restingDeclarations(rootOf(screen.getByRole('combobox', { name: 'Sort by' })))).toContain('background-color: var(--calmControl)');
	});

	it('leaves invalid and disabled fields their Fluent look', () => {
		renderWithProviders(
			<>
				<Field validationState="error" validationMessage="Not a number">
					<Input aria-label="Invalid seed" />
				</Field>
				<Input aria-label="Disabled seed" disabled />
			</>,
		);

		for (const name of ['Invalid seed', 'Disabled seed']) {
			expect(restingDeclarations(rootOf(screen.getByRole('textbox', { name })))).not.toContain('var(--calmControl)');
		}
	});

	it('gives secondary buttons a soft fill without a frame, except buttons showing a state and disabled ones', () => {
		renderWithProviders(
			<>
				<Button>Plain</Button>
				<Button data-visual-state="associated">P</Button>
				<Button disabled>Off</Button>
				<Button appearance="primary">Generate</Button>
			</>,
		);

		const plain = screen.getByRole('button', { name: 'Plain' });
		expect(restingDeclarations(plain)).toContain('background-color: var(--calmControl)');
		expect(restingValue(plain, 'border-top-color')).toBe('transparent');
		for (const name of ['P', 'Off', 'Generate']) {
			expect(restingDeclarations(screen.getByRole('button', { name }))).not.toContain('var(--calmControl)');
		}
	});

	it('takes the frame off inline message bars, not off toasts', () => {
		renderWithProviders(
			<>
				<MessageBar intent="error" data-testid="inline">
					<MessageBarBody>Search failed</MessageBarBody>
				</MessageBar>
				<MessageBar intent="error" data-testid="toast" {...{ [TOAST_ATTRIBUTE]: '' }}>
					<MessageBarBody>Generation failed</MessageBarBody>
				</MessageBar>
			</>,
		);

		expect(restingValue(screen.getByTestId('inline'), 'border-top-color')).toBe('transparent');
		expect(restingValue(screen.getByTestId('toast'), 'border-top-color')).not.toBe('transparent');
	});
});
