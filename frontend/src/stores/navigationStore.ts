// Navigation store: single truth holder of which task section is shown (Create, Models, Images, Characters, Story; ids and
// names in src/app/sections.ts), of the sections visited so far (a section view mounts on its first visit and then
// stays mounted, hidden, so its scroll position and focus survive) and of the keyboard focus requests the shell turns
// into DOM focus: F6 / Shift+F6 region cycling, Ctrl+F (focus the shown section's search box) and the focus move of a
// section shown from the keyboard (Ctrl+1..5: the section's first region; a rail click keeps the focus on the rail).
// Not persisted: the app always starts on DEFAULT_SECTION.
//
// Cross-store hand-offs go through here: "Create character" opens the Characters section
// (charactersStore -> showSection('characters')), and success notifications offer `goToSectionAction('create')`.
//
// History: every section change remembers where the user was (the section and its selected item: the output shown in
// Create, the story and scene, the character, the image, the model, the edited picture), so Back (Alt+Left, the rail's
// Back button) returns there, the item selected again. The selection belongs to each section's store: the store
// registers how to read and restore it (registerSectionLocation), so this store imports none of them.
import { create } from 'zustand';
import { DEFAULT_SECTION, SECTION_LABELS, type CreateRegionId, type SectionId } from '../app/sections';
import { useLayoutStore } from './layoutStore';
import type { NotificationAction } from './notificationsStore';

/** A focus request: the shell moves the DOM focus when its serial changes (a new request for the same thing is a new
 *  value). */
export type FocusRequest<T> = { value: T; serial: number };

export type RegionCycleDirection = 1 | -1;

export type NavigationState = {
	section: SectionId;
	/** Sections shown at least once since startup (their views stay mounted). */
	visited: Readonly<Partial<Record<SectionId, true>>>;
	/** The last F6 (1) / Shift+F6 (-1) press; the shell focuses the next / previous region landmark. */
	regionCycle: FocusRequest<RegionCycleDirection> | null;
	/** The last Ctrl+F press; the shell focuses the shown section's search box (SECTION_SEARCH_ATTRIBUTE). */
	searchFocus: FocusRequest<SectionId> | null;
	/** The last section shown with `{ focus: true }` (Ctrl+1..5, the Electron menu); the shell focuses its first region
	 *  (F6_REGION_ATTRIBUTE). */
	sectionFocus: FocusRequest<SectionId> | null;
	/** Where the user was before each section change, oldest first (at most HISTORY_LIMIT): Back returns to the last. */
	history: readonly SectionLocation[];
};

/** A place in the app: a section and its selected item (the section store's own id, see registerSectionLocation). */
export type SectionLocation = { section: SectionId; item: string | null };

/** How a section's store reads and restores its selected item (the output shown, the scene, the character...). */
export type SectionLocationProvider = {
	capture: () => string | null;
	restore: (item: string | null) => void;
};

export const HISTORY_LIMIT = 30;

const LOCATION_PROVIDERS: Partial<Record<SectionId, SectionLocationProvider>> = {};

/** Called once by a section's store at load: how its selected item is read and restored for Back. */
export function registerSectionLocation(section: SectionId, provider: SectionLocationProvider): void {
	LOCATION_PROVIDERS[section] = provider;
}

export type ShowSectionOptions = {
	/** Also move the keyboard focus to the section's first region (keyboard and menu commands), even when the section is
	 *  already shown. Pointer navigation (a rail click) leaves the focus where it is. */
	focus?: boolean;
};

export type NavigationActions = {
	/** Shows a section (and marks it visited). No-op when it is already shown, unless `focus` is asked. */
	showSection: (section: SectionId, options?: ShowSectionOptions) => void;
	/** Back (Alt+Left): shows the section the user came from, its item selected again. No-op without history. */
	back: () => void;
	/** F6 / Shift+F6: asks the shell to move the focus to the next / previous region. */
	cycleRegion: (direction: RegionCycleDirection) => void;
	/** Ctrl+F: asks the shell to focus the search box of the shown section. In Create that is the prompt board's
	 *  search (CREATE_SEARCH_REGION): a collapsed board is expanded first. */
	focusSearch: () => void;
};

export type NavigationStore = NavigationState & NavigationActions;

const nextSerial = (request: FocusRequest<unknown> | null): number => (request?.serial ?? 0) + 1;

/** The Create region holding the section's search box (the prompt board's search and filter). */
export const CREATE_SEARCH_REGION: CreateRegionId = 'board';

export const useNavigationStore = create<NavigationStore>()((set, get) => ({
	section: DEFAULT_SECTION,
	visited: { [DEFAULT_SECTION]: true },
	regionCycle: null,
	searchFocus: null,
	sectionFocus: null,
	history: [],

	showSection: (section, { focus = false } = {}) => {
		if (get().section !== section) {
			const from = get().section;
			const here: SectionLocation = { section: from, item: LOCATION_PROVIDERS[from]?.capture() ?? null };
			set((state) => ({
				section,
				visited: state.visited[section] ? state.visited : { ...state.visited, [section]: true },
				history: [...state.history, here].slice(-HISTORY_LIMIT),
			}));
		}
		if (focus) {
			set((state) => ({ sectionFocus: { value: section, serial: nextSerial(state.sectionFocus) } }));
		}
	},
	back: () => {
		const history = get().history;
		const target = history[history.length - 1];
		if (!target) {
			return;
		}
		set((state) => ({
			section: target.section,
			visited: state.visited[target.section] ? state.visited : { ...state.visited, [target.section]: true },
			history: history.slice(0, -1),
		}));
		LOCATION_PROVIDERS[target.section]?.restore(target.item);
	},
	cycleRegion: (direction) => set((state) => ({ regionCycle: { value: direction, serial: nextSerial(state.regionCycle) } })),
	focusSearch: () => {
		if (get().section === 'create') {
			useLayoutStore.getState().setRegionCollapsed(CREATE_SEARCH_REGION, false);
		}
		set((state) => ({ searchFocus: { value: state.section, serial: nextSerial(state.searchFocus) } }));
	},
}));

// ---------------------------------------------------------------------------
// Selectors / hooks / helpers
// ---------------------------------------------------------------------------

export const selectSection = (state: NavigationState): SectionId => state.section;

/** Where Back goes (null without history). */
export const selectBackTarget = (state: NavigationState): SectionLocation | null => state.history[state.history.length - 1] ?? null;

export function useIsSectionShown(section: SectionId): boolean {
	return useNavigationStore((state) => state.section === section);
}

export function useIsSectionVisited(section: SectionId): boolean {
	return useNavigationStore((state) => state.visited[section] === true);
}

/** The one-click follow-up of a hand-off notification: 'Go to <section>' (e.g. after "Use these LoRAs" in Images). */
export function goToSectionAction(section: SectionId): NotificationAction {
	return {
		label: `Go to ${SECTION_LABELS[section]}`,
		run: () => useNavigationStore.getState().showSection(section),
		section,
	};
}

/** Whether a notification's action is worth offering while `shown` is the shown section: a 'Go to <section>' action is
 *  not while that section is already shown (e.g. a download that completes while the user composes in Create). */
export function isActionApplicable(action: NotificationAction, shown: SectionId): boolean {
	return action.section !== shown;
}

/** The action of a notification to offer now (null when it has none or it only shows the shown section). */
export function useApplicableAction(action: NotificationAction | null): NotificationAction | null {
	const applicable = useNavigationStore((state) => action !== null && isActionApplicable(action, state.section));
	return applicable ? action : null;
}
