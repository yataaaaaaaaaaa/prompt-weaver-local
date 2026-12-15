// HoverActions (src/ui/HoverActions.tsx) inside the app's real providers: secondary actions are transparent at rest,
// revealed by the keyboard focus inside their host (and by hover: the CSS rules of every scope are checked, jsdom has
// no :hover state; the real browser hover is checked by the e2e suite), pressed toggles and open menus stay shown, a
// scope only answers its own host, overlay actions sit over the host and fade what they cover, and the actions stay
// named, focusable and in the accessibility tree at rest. "Revealed" = a rule of the app's style sheets that shows
// (opacity 1) matches the element (jsdom's computed styles do not follow :focus-within reliably; its selector matching
// does).
import { Button, makeStyles, ToggleButton } from '@fluentui/react-components';
import { act, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/render';
import {
	HoverActions,
	KEEP_VISIBLE_ATTRIBUTE,
	REVEAL_FADE_ATTRIBUTE,
	REVEAL_HOST_ATTRIBUTE,
	REVEAL_SCOPES,
	revealHostProps,
	useRevealFade,
} from './HoverActions';

function opacityOf(element: HTMLElement): string {
	return getComputedStyle(element).opacity;
}

/** The style rules (outside media queries) that show an element: opacity 1. */
function showingRules(): CSSStyleRule[] {
	return Array.from(document.styleSheets)
		.flatMap((sheet) => Array.from(sheet.cssRules))
		.filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.style.getPropertyValue('opacity') === '1');
}

/** Whether a showing rule matches the element (it is revealed). */
function isRevealed(element: HTMLElement): boolean {
	return showingRules().some((rule) => element.matches(rule.selectorText));
}

function Row({ always = false }: { always?: boolean }): JSX.Element {
	return (
		<div {...revealHostProps('row', always)} data-testid="row">
			<span>red hair</span>
			<HoverActions scope="row" aria-label="Row actions" role="group">
				<Button aria-label="Delete">x</Button>
				<ToggleButton aria-label="Lock" checked>
					l
				</ToggleButton>
				<Button aria-label="Pinned" {...{ [KEEP_VISIBLE_ATTRIBUTE]: '' }}>
					p
				</Button>
			</HoverActions>
		</div>
	);
}

describe('HoverActions', () => {
	it('hides its actions at rest but keeps them named, focusable and in the accessibility tree', () => {
		renderWithProviders(<Row />);

		const remove = screen.getByRole('button', { name: 'Delete' });
		expect(opacityOf(remove)).toBe('0');
		expect(isRevealed(remove)).toBe(false);
		expect(remove).not.toHaveAttribute('aria-hidden');
		expect(remove.tabIndex).toBe(0);
		expect(screen.getByRole('group', { name: 'Row actions' })).toContainElement(remove);
	});

	it('keeps a pressed toggle and a child marked to stay visible shown at rest', () => {
		renderWithProviders(<Row />);

		expect(screen.getByRole('button', { name: 'Lock' })).toHaveAttribute('aria-pressed', 'true');
		expect(isRevealed(screen.getByRole('button', { name: 'Lock' }))).toBe(true);
		expect(isRevealed(screen.getByRole('button', { name: 'Pinned' }))).toBe(true);
	});

	it('reveals every action while the keyboard focus is inside the host', () => {
		renderWithProviders(<Row />);
		const remove = screen.getByRole('button', { name: 'Delete' });

		act(() => remove.focus());

		expect(isRevealed(remove)).toBe(true);
		act(() => remove.blur());
		expect(isRevealed(remove)).toBe(false);
	});

	it('reveals them permanently on a host that asks for it (the selected card)', () => {
		renderWithProviders(<Row always />);

		expect(isRevealed(screen.getByRole('button', { name: 'Delete' }))).toBe(true);
	});

	it('answers only the host of its own scope: a card focus does not reveal the actions of its rows', () => {
		renderWithProviders(
			<article {...revealHostProps('card')}>
				<HoverActions scope="card">
					<Button aria-label="Card action">c</Button>
				</HoverActions>
				<div {...revealHostProps('row')}>
					<HoverActions scope="row">
						<Button aria-label="Row action">r</Button>
					</HoverActions>
				</div>
			</article>,
		);

		act(() => screen.getByRole('button', { name: 'Card action' }).focus());

		expect(isRevealed(screen.getByRole('button', { name: 'Card action' }))).toBe(true);
		expect(isRevealed(screen.getByRole('button', { name: 'Row action' }))).toBe(false);
	});

	it('has a hover rule and a focus rule for every scope, and shows everything without hover (touch screens)', () => {
		renderWithProviders(<Row />);
		const css = Array.from(document.styleSheets)
			.flatMap((sheet) => Array.from(sheet.cssRules))
			.map((rule) => rule.cssText)
			.join('\n');

		for (const scope of REVEAL_SCOPES) {
			expect(css).toContain(`[${REVEAL_HOST_ATTRIBUTE}="${scope}"]:hover .`);
			expect(css).toContain(`[${REVEAL_HOST_ATTRIBUTE}="${scope}"]:focus-within .`);
		}
		expect(css).toMatch(/@media \(hover: ?none\)/);
	});

	it('overlay actions sit over the host and hide even a pressed toggle at rest; the content under them fades while they show', () => {
		function Faded(): JSX.Element {
			const fade = useRevealFade('row', '84px');
			return (
				<span {...fade} data-testid="text">
					a long sub-prompt
				</span>
			);
		}
		renderWithProviders(
			<div {...revealHostProps('row')} style={{ position: 'relative' }}>
				<Faded />
				<HoverActions scope="row" overlay={{ top: '2px', end: '4px' }} data-testid="actions">
					<ToggleButton aria-label="Skip" checked>
						s
					</ToggleButton>
				</HoverActions>
			</div>,
		);
		const actions = screen.getByTestId('actions');
		const text = screen.getByTestId('text');

		expect(getComputedStyle(actions).position).toBe('absolute');
		expect(actions.style.getPropertyValue('--calm-reveal-top')).toBe('2px');
		expect(actions.style.getPropertyValue('--calm-reveal-end')).toBe('4px');
		expect(opacityOf(screen.getByRole('button', { name: 'Skip' }))).toBe('0');
		expect(isRevealed(screen.getByRole('button', { name: 'Skip' }))).toBe(false);
		expect(text).toHaveAttribute(REVEAL_FADE_ATTRIBUTE, 'row');
		expect(text.style.getPropertyValue('--calm-reveal-width')).toBe('84px');
		const fades = () =>
			Array.from(document.styleSheets)
				.flatMap((sheet) => Array.from(sheet.cssRules))
				.filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.style.getPropertyValue('mask-image') !== '')
				.some((rule) => text.matches(rule.selectorText));
		expect(fades()).toBe(false);

		act(() => screen.getByRole('button', { name: 'Skip' }).focus());

		expect(isRevealed(screen.getByRole('button', { name: 'Skip' }))).toBe(true);
		expect(fades()).toBe(true);
	});

	it('hidden actions are not there whatever their own classes, and the content they would cover does not fade', () => {
		const useOwnStyles = makeStyles({ actions: { display: 'flex' } });
		function EditedRow(): JSX.Element {
			const own = useOwnStyles();
			const fade = useRevealFade('row', '84px', { hidden: true });
			return (
				<div {...revealHostProps('row')} style={{ position: 'relative' }}>
					<input {...fade} aria-label="Sub-prompt" />
					<HoverActions scope="row" overlay={{}} className={own.actions} hidden data-testid="actions">
						<Button aria-label="Delete">x</Button>
					</HoverActions>
				</div>
			);
		}
		renderWithProviders(<EditedRow />);
		const editor = screen.getByRole('textbox', { name: 'Sub-prompt' });

		act(() => editor.focus());

		expect(getComputedStyle(screen.getByTestId('actions')).display).toBe('none');
		const masks = Array.from(document.styleSheets)
			.flatMap((sheet) => Array.from(sheet.cssRules))
			.filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.style.getPropertyValue('mask-image') !== '');
		expect(masks.some((rule) => editor.matches(rule.selectorText))).toBe(false);
	});
});
