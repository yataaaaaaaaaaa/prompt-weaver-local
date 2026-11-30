// How "charged" a screen looks, measured in the real browser: what the user sees at rest (pointer parked, nothing
// focused) in the viewport, counted the same way on every screen and every version of the app, so a redesign can show
// that a screen became calmer (README: "Calm design: before / after").
//
// - boxes: visible elements drawn as a bordered box: a border on all four sides (any width, a style other than none /
//   hidden, a color that is not fully transparent), or a box-shadow ring (no offset, no blur, a spread: a border
//   drawn another way), on the element or on its ::before / ::after. Fills and soft shadows are not boxes.
// - buttons: visible <button> and role="button" elements (icon buttons, toggles, tabs, dropdowns, rail items...).
//   An element hidden by opacity 0 (secondary actions shown on hover or focus) is not visible at rest.
// - helperChars: the characters of visible prose: text nodes of at least three words outside controls, form fields,
//   labels and headings (helper sentences, hints, empty-state explanations, descriptions, statuses; long user
//   content shown as text counts too).
//
// "Visible": rendered (checkVisibility with opacity and visibility), at least 4 x 4 px, and at least partly inside the
// viewport and inside every scrolling or clipping ancestor (content scrolled out of view does not count).
import type { Locator, Page } from '@playwright/test';

export type ClutterMetrics = {
	boxes: number;
	buttons: number;
	helperChars: number;
};

/** Measures the clutter of what `scope` (default: the whole page) shows in the viewport. */
export async function measureClutter(page: Page, scope?: Locator): Promise<ClutterMetrics> {
	const root = scope ? await scope.elementHandle() : null;
	return page.evaluate((scopeElement) => {
		const MIN_SIZE = 4;
		const CONTROL_SELECTOR = [
			'button',
			'a[href]',
			'input',
			'textarea',
			'select',
			'label',
			'legend',
			'h1',
			'h2',
			'h3',
			'h4',
			'h5',
			'h6',
			'[role="button"]',
			'[role="option"]',
			'[role="menuitem"]',
			'[role="menuitemcheckbox"]',
			'[role="menuitemradio"]',
			'[role="tab"]',
			'[role="switch"]',
			'[role="checkbox"]',
			'[role="radio"]',
			'[role="combobox"]',
			'[role="spinbutton"]',
			'[role="textbox"]',
			'[role="searchbox"]',
			'[role="heading"]',
			'[role="slider"]',
			'[role="tooltip"]',
		].join(',');

		const visibleRect = (element: Element): DOMRect | null => {
			if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
				return null;
			}
			const rect = element.getBoundingClientRect();
			if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) {
				return null;
			}
			let top = Math.max(rect.top, 0);
			let left = Math.max(rect.left, 0);
			let bottom = Math.min(rect.bottom, window.innerHeight);
			let right = Math.min(rect.right, window.innerWidth);
			for (let parent = element.parentElement; parent; parent = parent.parentElement) {
				const style = getComputedStyle(parent);
				if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
					const clip = parent.getBoundingClientRect();
					top = Math.max(top, clip.top);
					left = Math.max(left, clip.left);
					bottom = Math.min(bottom, clip.bottom);
					right = Math.min(right, clip.right);
				}
			}
			return bottom - top >= 1 && right - left >= 1 ? rect : null;
		};

		const alpha = (color: string): number => {
			const match = /rgba?\(([^)]+)\)/.exec(color);
			if (!match) {
				return color === 'transparent' ? 0 : 1;
			}
			const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
			return parts.length > 3 ? parts[3] : 1;
		};

		const sideDrawn = (style: CSSStyleDeclaration, side: 'top' | 'right' | 'bottom' | 'left'): boolean => {
			const width = parseFloat(style.getPropertyValue(`border-${side}-width`));
			const lineStyle = style.getPropertyValue(`border-${side}-style`);
			const color = style.getPropertyValue(`border-${side}-color`);
			return width > 0 && lineStyle !== 'none' && lineStyle !== 'hidden' && alpha(color) > 0;
		};

		// A ring: "<color> 0px 0px 0px <spread>px" (inset or not), the computed form of a box-shadow drawn as a border.
		const hasShadowRing = (style: CSSStyleDeclaration): boolean => {
			const shadow = style.boxShadow;
			if (!shadow || shadow === 'none') {
				return false;
			}
			const layers = shadow.split(/,(?![^(]*\))/);
			return layers.some((layer) => {
				const color = /rgba?\([^)]+\)/.exec(layer)?.[0] ?? 'rgb(0, 0, 0)';
				const lengths = layer
					.replace(/rgba?\([^)]+\)/, '')
					.replace('inset', '')
					.trim()
					.split(/\s+/)
					.map((part) => parseFloat(part));
				const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
				return x === 0 && y === 0 && blur === 0 && spread > 0 && alpha(color) > 0;
			});
		};

		const scopeRoot: Element = scopeElement ?? document.body;
		const elements = [scopeRoot, ...Array.from(scopeRoot.querySelectorAll('*'))];
		let boxes = 0;
		let buttons = 0;
		for (const element of elements) {
			const rect = visibleRect(element);
			if (!rect) {
				continue;
			}
			// The element itself, or one of its pseudo-elements drawn as a frame (a border can be drawn on ::before / ::after).
			const framed = [null, '::before', '::after'].some((pseudo) => {
				const style = getComputedStyle(element, pseudo);
				if (pseudo !== null && (style.content === 'none' || style.content === 'normal' || style.display === 'none')) {
					return false;
				}
				return (['top', 'right', 'bottom', 'left'] as const).every((side) => sideDrawn(style, side)) || hasShadowRing(style);
			});
			if (framed) {
				boxes += 1;
			}
			if (element.matches('button, [role="button"]')) {
				buttons += 1;
			}
		}

		let helperChars = 0;
		const walker = document.createTreeWalker(scopeRoot, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
			if (text.split(' ').length < 3) {
				continue;
			}
			const parent = node.parentElement;
			if (!parent || parent.closest(CONTROL_SELECTOR) || parent.closest('script, style, noscript')) {
				continue;
			}
			if (visibleRect(parent)) {
				helperChars += text.length;
			}
		}
		return { boxes, buttons, helperChars };
	}, root);
}
