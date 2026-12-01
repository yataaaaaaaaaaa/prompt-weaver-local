import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SECTION } from '../app/sections';
import { useLayoutStore } from './layoutStore';
import { useNotificationsStore } from './notificationsStore';
import { goToSectionAction, HISTORY_LIMIT, isActionApplicable, selectBackTarget, useNavigationStore } from './navigationStore';

const store = () => useNavigationStore.getState();

describe('navigationStore', () => {
	it('starts on the default section, visited', () => {
		expect(store().section).toBe(DEFAULT_SECTION);
		expect(store().visited).toEqual({ [DEFAULT_SECTION]: true });
	});

	it('shows a section and remembers it was visited', () => {
		store().showSection('models');
		expect(store().section).toBe('models');
		store().showSection('create');
		expect(store().section).toBe('create');
		expect(store().visited).toEqual({ create: true, models: true });
	});

	it('keeps the same state when the shown section is shown again', () => {
		const before = store();
		store().showSection(DEFAULT_SECTION);
		expect(store()).toBe(before);
	});

	it('numbers every region cycle and search focus request', () => {
		store().cycleRegion(1);
		store().cycleRegion(1);
		expect(store().regionCycle).toEqual({ value: 1, serial: 2 });
		store().cycleRegion(-1);
		expect(store().regionCycle).toEqual({ value: -1, serial: 3 });

		store().showSection('images');
		store().focusSearch();
		expect(store().searchFocus).toEqual({ value: 'images', serial: 1 });
	});

	it('asks the shell to focus a section shown from the keyboard, even one already shown', () => {
		store().showSection('models', { focus: true });
		expect(store().section).toBe('models');
		expect(store().sectionFocus).toEqual({ value: 'models', serial: 1 });

		store().showSection('models', { focus: true });
		expect(store().sectionFocus).toEqual({ value: 'models', serial: 2 });
	});

	it('leaves the focus alone for a section shown by pointer or by a hand-off', () => {
		store().showSection('images');
		store().showSection('characters', { focus: false });

		expect(store().section).toBe('characters');
		expect(store().sectionFocus).toBeNull();
		expect(store().visited).toEqual({ create: true, images: true, characters: true });
	});

	it('expands a collapsed prompt board before searching in Create (its search box lives there)', () => {
		useLayoutStore.getState().setRegionCollapsed('board', true);

		store().focusSearch();

		expect(useLayoutStore.getState().collapsed.board).toBe(false);
		expect(store().searchFocus).toEqual({ value: 'create', serial: 1 });
	});

	it('leaves the Create layout alone when searching in another section', () => {
		useLayoutStore.getState().setRegionCollapsed('board', true);
		store().showSection('models');

		store().focusSearch();

		expect(useLayoutStore.getState().collapsed.board).toBe(true);
	});

	it('builds the "Go to <section>" action of hand-off notifications', () => {
		const id = useNotificationsStore.getState().notify('success', 'LoRAs selected.', { action: goToSectionAction('create') });
		store().showSection('images');

		expect(useNotificationsStore.getState().notifications[0].action?.label).toBe('Go to Create');
		useNotificationsStore.getState().runAction(id);

		expect(store().section).toBe('create');
	});

	it("offers a 'Go to <section>' action only while another section is shown", () => {
		const action = goToSectionAction('create');
		expect(action.section).toBe('create');
		expect(isActionApplicable(action, 'images')).toBe(true);
		expect(isActionApplicable(action, 'create')).toBe(false);
		expect(isActionApplicable({ label: 'Retry', run: () => undefined }, 'create')).toBe(true);
	});
});

describe('history (Back)', () => {
	it('remembers where the user came from, with its item, and goes back there', async () => {
		const { useOutputsStore } = await import('./outputsStore');
		const { useCharactersStore } = await import('./charactersStore');
		const { useStoryStore } = await import('./storyStore');
		const select = vi.fn(async () => undefined);
		const selectCharacter = vi.fn();
		const selectStory = vi.fn();
		const selectScene = vi.fn();
		useOutputsStore.setState({ currentId: '0000000004', select });
		useCharactersStore.setState({ selectedId: 'chr-1', select: selectCharacter });
		useStoryStore.setState({ selectedStoryId: 'sty-1', selectedSceneId: 'scn-2', selectStory, selectScene });
		const navigation = () => useNavigationStore.getState();

		navigation().showSection('story');
		navigation().showSection('characters');
		navigation().showSection('characters'); // already shown: no new place
		expect(navigation().history).toEqual([
			{ section: 'create', item: '0000000004' },
			{ section: 'story', item: 'sty-1 scn-2' },
		]);
		expect(selectBackTarget(navigation())).toEqual({ section: 'story', item: 'sty-1 scn-2' });

		useOutputsStore.setState({ currentId: '0000000001' });
		navigation().back();
		expect(navigation().section).toBe('story');
		expect(selectStory).toHaveBeenCalledWith('sty-1');
		expect(selectScene).toHaveBeenCalledWith('scn-2');
		navigation().back();
		expect(navigation().section).toBe('create');
		expect(select).toHaveBeenCalledWith('0000000004');
		expect(selectBackTarget(navigation())).toBeNull();
		navigation().back(); // nothing left: no-op
		expect(navigation().section).toBe('create');
	});

	it('keeps at most HISTORY_LIMIT places', () => {
		for (let index = 0; index < HISTORY_LIMIT + 5; index++) {
			useNavigationStore.getState().showSection(index % 2 ? 'create' : 'models');
		}
		expect(useNavigationStore.getState().history).toHaveLength(HISTORY_LIMIT);
	});
});
