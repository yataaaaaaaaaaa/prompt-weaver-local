// The Griffel classes of the visual states (rows, chips, cards, thumbnails, text, accents, badges) and of the action
// intents (filled and subtle buttons, menu items), built from the color table; the icon of every state.
import { tokens } from '@fluentui/react-components';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../app/AppProviders';
import { ACTION_INTENTS, STATE_COLORS, VISUAL_STATES } from './stateColors';
import {
	STATE_ICONS,
	useActionClasses,
	useStateAccentClasses,
	useStateBadgeClasses,
	useStateFrameClasses,
	useStateRingClasses,
	useStateRowClasses,
	useStateSurfaceClasses,
	useStateTextClasses,
} from './stateStyles';

function wrapper({ children }: { children: ReactNode }) {
	return <AppProviders colorScheme="light">{children}</AppProviders>;
}

describe('state styles', () => {
	it('builds one non-empty class per visual state for every usage', () => {
		const { result } = renderHook(
			() => ({
				row: useStateRowClasses(),
				surface: useStateSurfaceClasses(),
				frame: useStateFrameClasses(),
				ring: useStateRingClasses(),
				text: useStateTextClasses(),
				accent: useStateAccentClasses(),
				badge: useStateBadgeClasses(),
			}),
			{ wrapper },
		);
		for (const state of VISUAL_STATES) {
			for (const classes of [
				result.current.row,
				result.current.surface,
				result.current.frame.card,
				result.current.frame.header,
				result.current.ring,
				result.current.text,
				result.current.accent,
				result.current.badge,
			]) {
				expect(classes[state]).toMatch(/\S/);
			}
		}
		expect(new Set(VISUAL_STATES.map((state) => result.current.surface[state])).size).toBe(VISUAL_STATES.length);
		expect(new Set(VISUAL_STATES.map((state) => result.current.row[state])).size).toBe(VISUAL_STATES.length);
	});

	it('shows a state on rows and cards as a start-edge bar and a tint, never as a box; on thumbnails as a ring', () => {
		const { result } = renderHook(
			() => ({ row: useStateRowClasses(), frame: useStateFrameClasses(), ring: useStateRingClasses() }),
			{ wrapper },
		);
		const css = Array.from(document.styleSheets)
			.flatMap((sheet) => Array.from(sheet.cssRules))
			.map((rule) => rule.cssText);
		const declarationsOf = (className: string) =>
			className
				.split(/\s+/)
				.filter((name) => name && !name.startsWith('___'))
				.flatMap((name) => css.filter((text) => text.includes(`.${name}`)))
				.join(' ');
		const forbiddenBar = `border-left: ${tokens.strokeWidthThicker} solid ${STATE_COLORS.forbidden.border}`;
		const row = declarationsOf(result.current.row.forbidden);
		expect(row).toContain(forbiddenBar);
		expect(row).toContain(`background-color: ${STATE_COLORS.forbidden.background}`);
		expect(row).not.toMatch(/\{ border: |border-(top|right|bottom)/);
		const card = declarationsOf(result.current.frame.card.forbidden);
		expect(card).toContain(forbiddenBar);
		expect(card).not.toMatch(/\{ border: |border-(top|right|bottom)/);
		const header = declarationsOf(result.current.frame.header.forbidden);
		expect(header).toContain(`background-color: ${STATE_COLORS.forbidden.background}`);
		expect(header).not.toContain('border');
		expect(declarationsOf(result.current.ring.current)).toContain(
			`border: ${tokens.strokeWidthThick} solid ${STATE_COLORS.current.border}`,
		);
	});

	it('builds filled, subtle and menu item classes per action intent', () => {
		const { result } = renderHook(() => useActionClasses(), { wrapper });
		for (const intent of ACTION_INTENTS) {
			expect(result.current.filled[intent]).toMatch(/\S/);
			expect(result.current.subtle[intent]).toMatch(/\S/);
			expect(result.current.menuItem[intent]).toMatch(/\S/);
		}
		expect(result.current.menuItem.danger).not.toBe(result.current.subtle.danger);
	});

	it('colors enabled buttons only: a disabled button keeps the Fluent disabled look', () => {
		const { result } = renderHook(() => useActionClasses(), { wrapper });
		const css = Array.from(document.styleSheets)
			.flatMap((sheet) => Array.from(sheet.cssRules))
			.map((rule) => rule.cssText);
		for (const variant of ['filled', 'subtle'] as const) {
			for (const intent of ACTION_INTENTS) {
				const atomic = result.current[variant][intent].split(/\s+/).filter((name) => name && !name.startsWith('___'));
				expect(atomic.length).toBeGreaterThan(0);
				for (const className of atomic) {
					const rules = css.filter((text) => text.includes(`.${className}`));
					expect(rules.length, `${variant} ${intent}: rules of .${className}`).toBeGreaterThan(0);
					for (const rule of rules) {
						expect(rule).toContain(`.${className}:not(:disabled):not([aria-disabled="true"])`);
					}
				}
			}
		}
	});

	it('has an icon for every visual state', () => {
		for (const state of VISUAL_STATES) {
			expect(STATE_ICONS[state]).toBeTruthy();
		}
	});
});
