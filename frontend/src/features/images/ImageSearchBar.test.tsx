// The image search controls of the Images toolbar: the search box, then the filters (Sort by and Period dropdowns
// named by their aria-label, no visible field labels; the 'ignored' hint next to Period only while a keyword is
// typed; the NSFW and usable-models switches), all through the image library store.
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ImageFilters } from '../../domain/imageLibrary';
import { useImageLibraryStore } from '../../stores/imageLibraryStore';
import { renderWithProviders } from '../../test/render';
import { SECTION_SEARCH_ATTRIBUTE } from '../../app/sections';
import { ImageSearchBox, ImageSearchFilters, PERIOD_HINTS } from './ImageSearchBar';

/** The search controls as the Images section toolbar lays them out. */
function ImageSearchBar(): JSX.Element {
	return (
		<>
			<ImageSearchBox />
			<ImageSearchFilters />
		</>
	);
}

/** Filter actions that also update the filters (like the store does), so controlled inputs follow. */
function seedActions() {
	const updateFilters = (patch: Partial<ImageFilters>) => useImageLibraryStore.setState((state) => ({ filters: { ...state.filters, ...patch } }));
	const actions = {
		setQuery: vi.fn((query: string) => updateFilters({ query })),
		setSort: vi.fn(),
		setPeriod: vi.fn(),
		setNsfw: vi.fn(),
		setUsableOnly: vi.fn(),
	};
	useImageLibraryStore.setState(actions);
	return actions;
}

// Fluent components render slowly on a busy machine: more than the default 5 s per test.
describe('ImageSearchBar', () => {
	it('updates the query on every keystroke (the store debounces)', async () => {
		const actions = seedActions();
		const { user } = renderWithProviders(<ImageSearchBar />);

		const box = screen.getByRole('searchbox', { name: 'Search images' });
		await user.type(box, 'castle');

		expect(actions.setQuery).toHaveBeenCalledTimes(6);
		expect(actions.setQuery).toHaveBeenLastCalledWith('castle');
		expect(box).toHaveValue('castle');
		// Ctrl+F focuses it (the shell finds the shown section's search box by this attribute).
		expect(box).toHaveAttribute(SECTION_SEARCH_ATTRIBUTE);
	});

	it('names the dropdowns by their aria-label, without visible field labels', () => {
		seedActions();
		renderWithProviders(<ImageSearchBar />);

		expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveAttribute('aria-label', 'Sort by');
		expect(screen.getByRole('combobox', { name: 'Period' })).toHaveAttribute('aria-label', 'Period');
		expect(screen.queryByText('Sort by')).not.toBeInTheDocument();
		expect(screen.queryByText('Period')).not.toBeInTheDocument();
	});

	it('changes the sort', async () => {
		const actions = seedActions();
		const { user } = renderWithProviders(<ImageSearchBar />);

		const sort = screen.getByRole('combobox', { name: 'Sort by' });
		expect(sort).toHaveTextContent('Most reactions');
		await user.click(sort);
		expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Most reactions', 'Most comments', 'Most collected', 'Newest']);
		await user.click(screen.getByRole('option', { name: 'Newest' }));

		expect(actions.setSort).toHaveBeenCalledWith('newest');
	});

	it('does not search again when the current sort is picked', async () => {
		const actions = seedActions();
		const { user } = renderWithProviders(<ImageSearchBar />);

		await user.click(screen.getByRole('combobox', { name: 'Sort by' }));
		await user.click(screen.getByRole('option', { name: 'Most reactions' }));

		expect(actions.setSort).not.toHaveBeenCalled();
	});

	it('changes the period of the feed', async () => {
		const actions = seedActions();
		const { user } = renderWithProviders(<ImageSearchBar />);

		const period = screen.getByRole('combobox', { name: 'Period' });
		expect(period).toBeEnabled();
		expect(period).toHaveTextContent('Week');
		// Nothing to explain while the period applies.
		expect(screen.queryByText(PERIOD_HINTS.ignored)).not.toBeInTheDocument();
		await user.click(period);
		await user.click(screen.getByRole('option', { name: 'All time' }));

		expect(actions.setPeriod).toHaveBeenCalledWith('all_time');
	});

	it('disables the period with a hint next to it while a keyword is set', async () => {
		seedActions();
		const { user } = renderWithProviders(<ImageSearchBar />);
		const box = screen.getByRole('searchbox', { name: 'Search images' });

		await user.type(box, 'detail');

		const period = screen.getByRole('combobox', { name: 'Period' });
		expect(period).toBeDisabled();
		expect(PERIOD_HINTS).toEqual({ ignored: 'Keyword searches ignore the period.' });
		expect(screen.getByText(PERIOD_HINTS.ignored)).toBeInTheDocument();

		await user.clear(box);
		expect(period).toBeEnabled();
		expect(screen.queryByText(PERIOD_HINTS.ignored)).not.toBeInTheDocument();
	});

	it('keeps the period applicable for a blank keyword', () => {
		seedActions();
		useImageLibraryStore.setState((state) => ({ filters: { ...state.filters, query: '   ' } }));
		renderWithProviders(<ImageSearchBar />);

		expect(screen.getByRole('combobox', { name: 'Period' })).toBeEnabled();
	});

	it('shows NSFW images only when switched on (off by default)', async () => {
		const actions = seedActions();
		const { user } = renderWithProviders(<ImageSearchBar />);

		const nsfw = screen.getByRole('switch', { name: 'Show NSFW' });
		expect(nsfw).not.toBeChecked();
		await user.click(nsfw);

		expect(actions.setNsfw).toHaveBeenCalledWith(true);
	});

	it('restricts the images to locally usable models (on by default)', async () => {
		const actions = seedActions();
		const { user } = renderWithProviders(<ImageSearchBar />);

		const usable = screen.getByRole('switch', { name: 'Only locally usable models' });
		expect(usable).toBeChecked();
		await user.click(usable);

		expect(actions.setUsableOnly).toHaveBeenCalledWith(false);
	});

	it('reflects the store filters', () => {
		seedActions();
		useImageLibraryStore.setState((state) => ({ filters: { ...state.filters, sort: 'newest', period: 'day', nsfw: true, usable_only: false } }));
		renderWithProviders(<ImageSearchBar />);

		expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveTextContent('Newest');
		expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Day');
		expect(screen.getByRole('switch', { name: 'Show NSFW' })).toBeChecked();
		expect(screen.getByRole('switch', { name: 'Only locally usable models' })).not.toBeChecked();
	});
});
