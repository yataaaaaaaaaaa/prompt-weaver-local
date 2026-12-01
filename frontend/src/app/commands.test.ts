import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCategoriesStore } from '../stores/categoriesStore';
import { useCommandPaletteStore } from '../stores/commandPaletteStore';
import { useEditStore } from '../stores/editStore';
import { useGenerationStore } from '../stores/generationStore';
import { useNotificationsStore } from '../stores/notificationsStore';
import { useOutputsStore } from '../stores/outputsStore';
import { useUndoStore } from '../stores/undoStore';
import { useLayoutStore } from '../stores/layoutStore';
import { useNavigationStore } from '../stores/navigationStore';
import {
	APP_COMMANDS,
	COMMAND_DEDUPE_MS,
	commandForKeyEvent,
	isAppCommand,
	isEditableTarget,
	isKeyOwnedByFocusedWidget,
	KEY_BINDINGS,
	keyEventToCommand,
	OWNS_KEYS_ATTRIBUTE,
	parseAccelerator,
	resetCommandsForTests,
	runCommand,
	type AppCommand,
	type KeyLike,
} from './commands';
import { SECTION_COMMANDS } from './sections';

const key = (value: string, modifiers: Partial<Omit<KeyLike, 'key'>> = {}): KeyLike => ({
	key: value,
	ctrlKey: false,
	metaKey: false,
	altKey: false,
	shiftKey: false,
	...modifiers,
});

describe('keymap.json', () => {
	it('binds only known commands and every command has a binding', () => {
		for (const binding of KEY_BINDINGS) {
			expect(isAppCommand(binding.command), binding.command).toBe(true);
		}
		for (const command of APP_COMMANDS) {
			expect(KEY_BINDINGS.some((binding) => binding.command === command), command).toBe(true);
		}
	});

	it('has a command showing every section', () => {
		for (const command of Object.values(SECTION_COMMANDS)) {
			expect(isAppCommand(command), command).toBe(true);
		}
	});

	it('has no two bindings on the same accelerator', () => {
		const accelerators = KEY_BINDINGS.map((binding) => JSON.stringify(parseAccelerator(binding.accelerator)));
		expect(new Set(accelerators).size).toBe(accelerators.length);
	});
});

describe('parseAccelerator', () => {
	it('understands Electron accelerators', () => {
		expect(parseAccelerator('CommandOrControl+G')).toEqual({ key: 'g', keyName: 'G', commandOrControl: true, shift: false, alt: false });
		expect(parseAccelerator('CmdOrCtrl+Shift+Z')).toEqual({ key: 'z', keyName: 'Z', commandOrControl: true, shift: true, alt: false });
		expect(parseAccelerator('ArrowLeft')).toEqual({ key: 'arrowleft', keyName: 'ArrowLeft', commandOrControl: false, shift: false, alt: false });
		expect(parseAccelerator('Left').key).toBe('arrowleft');
		expect(parseAccelerator('Alt+Space')).toEqual({ key: ' ', keyName: 'Space', commandOrControl: false, shift: false, alt: true });
		expect(parseAccelerator('CommandOrControl++').key).toBe('+');
	});
});

describe('keyEventToCommand', () => {
	const table: [KeyLike, boolean, AppCommand | null][] = [
		[key('g', { ctrlKey: true }), false, 'generate'],
		[key('G', { ctrlKey: true }), false, 'generate'],
		[key('g', { metaKey: true }), false, 'generate'],
		[key('g', { ctrlKey: true }), true, 'generate'],
		[key('t', { ctrlKey: true }), true, 'toggle-continuous-generate'],
		[key('h', { ctrlKey: true }), false, 'cycle-create-layout'],
		[key('h', { ctrlKey: true }), true, null],
		[key('o', { ctrlKey: true }), false, 'sort-categories'],
		[key('z', { ctrlKey: true }), false, 'undo'],
		[key('z', { ctrlKey: true }), true, null],
		[key('z', { ctrlKey: true, shiftKey: true }), false, null],
		[key('ArrowLeft'), false, 'output-previous'],
		[key('ArrowUp'), false, 'output-previous'],
		[key('ArrowRight'), false, 'output-next'],
		[key('ArrowDown'), false, 'output-next'],
		[key('ArrowLeft'), true, null],
		[key('ArrowLeft', { ctrlKey: true }), false, null],
		[key('g'), false, null],
		[key('g', { ctrlKey: true, altKey: true }), false, null],
		[key('ArrowRight', { altKey: true }), false, null],
		// Back: Alt+Left (never AltGr, which is Ctrl+Alt; never in a text field, where it moves the caret).
		[key('ArrowLeft', { altKey: true }), false, 'back'],
		[key('ArrowLeft', { altKey: true, ctrlKey: true }), false, null],
		[key('ArrowLeft', { altKey: true }), true, null],
		[key('x', { ctrlKey: true }), false, null],
	];

	it.each(table)('%o (editable: %s) -> %s', (event, editable, expected) => {
		expect(keyEventToCommand(event, editable)).toBe(expected);
	});
});

describe('isEditableTarget', () => {
	function element(html: string): Element {
		const container = document.createElement('div');
		container.innerHTML = html;
		document.body.append(container);
		return container.querySelector('[data-target]') ?? container.firstElementChild!;
	}

	afterEach(() => {
		document.body.innerHTML = '';
	});

	it.each([
		['<input data-target />', true],
		['<input type="text" data-target />', true],
		['<input type="number" data-target />', true],
		['<input type="range" data-target />', true],
		['<input type="button" data-target />', false],
		['<input type="submit" data-target />', false],
		['<input type="checkbox" data-target />', false],
		['<input type="radio" data-target />', false],
		['<textarea data-target></textarea>', true],
		['<select data-target></select>', true],
		['<div contenteditable="true" data-target></div>', true],
		['<div contenteditable=""><span data-target>x</span></div>', true],
		['<div contenteditable="false" data-target></div>', false],
		['<input role="combobox" data-target />', true],
		['<button data-target>Next</button>', false],
		['<div data-target></div>', false],
	])('%s -> %s', (html, expected) => {
		expect(isEditableTarget(element(html))).toBe(expected);
	});

	it('handles non-element targets', () => {
		expect(isEditableTarget(null)).toBe(false);
		expect(isEditableTarget(window)).toBe(false);
		expect(isEditableTarget(document)).toBe(false);
	});
});

describe('isKeyOwnedByFocusedWidget', () => {
	function keyFrom(target: Element, modifiers: Partial<Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey'>> = {}) {
		return { target, ctrlKey: false, metaKey: false, altKey: false, ...modifiers };
	}

	it('gives plain keys to elements marked as key owners and to composite widgets', () => {
		const handle = document.createElement('button');
		handle.setAttribute(OWNS_KEYS_ATTRIBUTE, '');
		const toolbar = document.createElement('div');
		toolbar.setAttribute('role', 'toolbar');
		const toolbarButton = document.createElement('button');
		toolbar.appendChild(toolbarButton);

		expect(isKeyOwnedByFocusedWidget(keyFrom(handle))).toBe(true);
		expect(isKeyOwnedByFocusedWidget(keyFrom(toolbarButton))).toBe(true);
	});

	it('leaves other targets and modified keys to the global shortcuts', () => {
		const button = document.createElement('button');
		const menuItem = document.createElement('div');
		const menu = document.createElement('div');
		menu.setAttribute('role', 'menu');
		menu.appendChild(menuItem);

		expect(isKeyOwnedByFocusedWidget(keyFrom(button))).toBe(false);
		expect(isKeyOwnedByFocusedWidget(keyFrom(menuItem, { ctrlKey: true }))).toBe(false);
		expect(isKeyOwnedByFocusedWidget({ target: null, ctrlKey: false, metaKey: false, altKey: false })).toBe(false);
	});

	it('never gives function keys to a widget: F6 cycles the regions from a toolbar or a splitter too', () => {
		const toolbar = document.createElement('div');
		toolbar.setAttribute('role', 'toolbar');
		const toolbarButton = document.createElement('button');
		toolbar.appendChild(toolbarButton);
		const splitter = document.createElement('div');
		splitter.setAttribute(OWNS_KEYS_ATTRIBUTE, '');

		expect(isKeyOwnedByFocusedWidget({ ...keyFrom(toolbarButton), key: 'F6' })).toBe(false);
		expect(isKeyOwnedByFocusedWidget({ ...keyFrom(splitter), key: 'F6' })).toBe(false);
		expect(isKeyOwnedByFocusedWidget({ ...keyFrom(splitter), key: 'ArrowLeft' })).toBe(true);
		expect(commandForKeyEvent({ ...key('F6', { shiftKey: true }), target: toolbarButton })).toBe('previous-region');
		expect(commandForKeyEvent({ ...key('F6'), target: splitter })).toBe('next-region');
	});
});

describe('commandForKeyEvent', () => {
	const event = (target: Element, value: string, modifiers: Partial<Omit<KeyLike, 'key'>> = {}) => ({ ...key(value, modifiers), target });

	it('combines key ownership, editable targets and the bindings', () => {
		const handle = document.createElement('button');
		handle.setAttribute(OWNS_KEYS_ATTRIBUTE, '');
		const input = document.createElement('input');
		const plain = document.createElement('div');

		expect(commandForKeyEvent(event(plain, 'ArrowRight'))).toBe('output-next');
		expect(commandForKeyEvent(event(handle, 'ArrowRight'))).toBeNull();
		expect(commandForKeyEvent(event(handle, 'g', { ctrlKey: true }))).toBe('generate');
		expect(commandForKeyEvent(event(input, 'ArrowRight'))).toBeNull();
		expect(commandForKeyEvent(event(input, 'g', { ctrlKey: true }))).toBe('generate');
		expect(commandForKeyEvent(event(input, 'o', { ctrlKey: true }))).toBeNull();
	});
});

describe('runCommand', () => {
	beforeEach(() => {
		resetCommandsForTests();
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	function stubActions() {
		const spies = {
			generate: vi.fn(async () => undefined),
			toggleContinuous: vi.fn(async () => undefined),
			cycleFocusLayout: vi.fn(),
			showSection: vi.fn(),
			cycleRegion: vi.fn(),
			focusSearch: vi.fn(),
			back: vi.fn(),
			openPalette: vi.fn(),
			reorganize: vi.fn(),
			undo: vi.fn(async () => undefined),
			previous: vi.fn(async () => undefined),
			next: vi.fn(async () => undefined),
		};
		useGenerationStore.setState({ generate: spies.generate, toggleContinuous: spies.toggleContinuous });
		useLayoutStore.setState({ cycleFocusLayout: spies.cycleFocusLayout });
		useNavigationStore.setState({ showSection: spies.showSection, cycleRegion: spies.cycleRegion, focusSearch: spies.focusSearch, back: spies.back });
		useCategoriesStore.setState({ reorganize: spies.reorganize });
		useCommandPaletteStore.setState({ openPalette: spies.openPalette });
		useUndoStore.setState({ undo: spies.undo });
		useOutputsStore.setState({ previous: spies.previous, next: spies.next });
		return spies;
	}

	it('dispatches every command to its store action', () => {
		const spies = stubActions();
		const expected: Record<AppCommand, [ReturnType<typeof vi.fn>, unknown[]]> = {
			generate: [spies.generate, []],
			'toggle-continuous-generate': [spies.toggleContinuous, []],
			'show-create': [spies.showSection, ['create', { focus: true }]],
			'show-models': [spies.showSection, ['models', { focus: true }]],
			'show-images': [spies.showSection, ['images', { focus: true }]],
			'show-characters': [spies.showSection, ['characters', { focus: true }]],
			'show-story': [spies.showSection, ['story', { focus: true }]],
			'show-edit': [spies.showSection, ['edit', { focus: true }]],
			'next-region': [spies.cycleRegion, [1]],
			'previous-region': [spies.cycleRegion, [-1]],
			find: [spies.focusSearch, []],
			back: [spies.back, []],
			'command-palette': [spies.openPalette, []],
			'cycle-create-layout': [spies.cycleFocusLayout, []],
			'sort-categories': [spies.reorganize, []],
			undo: [spies.undo, []],
			// Redo only applies to the Edit section's canvas (see below).
			redo: [vi.fn(), []],
			'output-previous': [spies.previous, []],
			'output-next': [spies.next, []],
		};
		for (const command of APP_COMMANDS.filter((item) => item !== 'redo')) {
			const [spy, args] = expected[command];
			spy.mockClear();
			resetCommandsForTests();
			runCommand(command);
			expect(spy, command).toHaveBeenCalledTimes(1);
			expect(spy, command).toHaveBeenCalledWith(...args);
		}
	});

	it('browses outputs and cycles the Create layout only while Create is shown (else Ctrl+H shows it)', () => {
		const spies = stubActions();
		useNavigationStore.setState({ section: 'models' });

		runCommand('output-next');
		runCommand('output-previous');
		runCommand('cycle-create-layout');

		expect(spies.next).not.toHaveBeenCalled();
		expect(spies.previous).not.toHaveBeenCalled();
		expect(spies.cycleFocusLayout).not.toHaveBeenCalled();
		expect(spies.showSection).toHaveBeenCalledWith('create');
	});

	it('runs Generate, Undo and Redo on the edit while the Edit section is shown', () => {
		const spies = stubActions();
		const edit = { generate: vi.fn(async () => undefined), undo: vi.fn(), redo: vi.fn() };
		useEditStore.setState(edit);
		useNavigationStore.setState({ section: 'edit' });

		for (const command of ['generate', 'undo', 'redo'] as const) {
			resetCommandsForTests();
			runCommand(command);
		}

		expect(edit.generate).toHaveBeenCalledTimes(1);
		expect(edit.undo).toHaveBeenCalledTimes(1);
		expect(edit.redo).toHaveBeenCalledTimes(1);
		expect(spies.generate).not.toHaveBeenCalled();
		expect(spies.undo).not.toHaveBeenCalled();

		useNavigationStore.setState({ section: 'create' });
		resetCommandsForTests();
		runCommand('redo');
		expect(edit.redo).toHaveBeenCalledTimes(1);
	});

	it('ignores the echo of a key press from the other source (keydown + Electron menu) within 200 ms', () => {
		const spies = stubActions();
		runCommand('generate', 'keyboard');
		vi.advanceTimersByTime(COMMAND_DEDUPE_MS - 1);
		runCommand('generate', 'menu');
		expect(spies.generate).toHaveBeenCalledTimes(1);

		// The menu first, then the keydown echo.
		vi.advanceTimersByTime(COMMAND_DEDUPE_MS);
		runCommand('generate', 'menu');
		runCommand('generate', 'keyboard');
		expect(spies.generate).toHaveBeenCalledTimes(2);

		// Another command in between: not an echo.
		vi.advanceTimersByTime(COMMAND_DEDUPE_MS);
		runCommand('generate', 'keyboard');
		runCommand('output-next', 'keyboard');
		runCommand('generate', 'menu');
		expect(spies.generate).toHaveBeenCalledTimes(4);

		// Later than 200 ms: a new press.
		vi.advanceTimersByTime(COMMAND_DEDUPE_MS);
		runCommand('generate', 'keyboard');
		expect(spies.generate).toHaveBeenCalledTimes(5);
	});

	it('runs every press from the same source, however fast (Ctrl+H twice, a held arrow key)', () => {
		const spies = stubActions();
		runCommand('cycle-create-layout', 'keyboard');
		runCommand('cycle-create-layout', 'keyboard');
		expect(spies.cycleFocusLayout).toHaveBeenCalledTimes(2);

		runCommand('output-next');
		runCommand('output-next');
		runCommand('output-next');
		expect(spies.next).toHaveBeenCalledTimes(3);

		runCommand('sort-categories', 'menu');
		runCommand('sort-categories', 'menu');
		expect(spies.reorganize).toHaveBeenCalledTimes(2);
	});

	it('counts an ignored echo as nothing: the next press of the first source still runs', () => {
		const spies = stubActions();
		runCommand('cycle-create-layout', 'keyboard');
		runCommand('cycle-create-layout', 'menu');
		runCommand('cycle-create-layout', 'keyboard');
		runCommand('cycle-create-layout', 'menu');
		expect(spies.cycleFocusLayout).toHaveBeenCalledTimes(2);
	});

	it('reports failing commands', async () => {
		useCategoriesStore.setState({
			reorganize: () => {
				throw new Error('nope');
			},
		});
		useUndoStore.setState({ undo: () => Promise.reject(new Error('async nope')) });

		runCommand('sort-categories');
		runCommand('undo');
		await vi.runAllTimersAsync();

		expect(useNotificationsStore.getState().notifications.map((item) => item.message)).toEqual(['nope', 'async nope']);
	});
});
