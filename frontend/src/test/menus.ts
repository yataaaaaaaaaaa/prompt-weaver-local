// Component test helpers for Fluent menus (src/ui/OverflowMenu.tsx, "More actions" menus) in jsdom: a menu opens in a
// portal when its trigger is clicked, so its items are queried from `screen` (or inside the returned menu element).
// An item's accessible name includes its secondary content (a shortcut hint): menuItemNames and menuItemShortcut read
// the two slots (Fluent's fui-MenuItem*__content / __secondaryContent classes) apart.
import { screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';
import type { renderWithProviders } from './render';

type User = ReturnType<typeof renderWithProviders>['user'];

const ITEM_ROLES = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';

/** Clicks `trigger` and returns the menu it opened (role menu). */
export async function openMenu(user: User, trigger: HTMLElement): Promise<HTMLElement> {
	await user.click(trigger);
	return screen.findByRole('menu', {}, { timeout: 5000 });
}

/** Waits until no menu is open any more. */
export async function waitForMenuClose(): Promise<void> {
	await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
}

/** The labels of a menu's items (menuitem, menuitemcheckbox and menuitemradio), in order, without their shortcuts. */
export function menuItemNames(menu: HTMLElement): string[] {
	return Array.from(menu.querySelectorAll(ITEM_ROLES)).map((item) => (item.querySelector('[class*="__content"]') ?? item).textContent ?? '');
}

/** The shortcut hint shown at the end of a menu item (its secondary content), null without one. */
export function menuItemShortcut(item: HTMLElement): string | null {
	return item.querySelector('[class*="__secondaryContent"]')?.textContent ?? null;
}
