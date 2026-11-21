import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const searchPlaces = vi.fn();
vi.mock('@/lib/geocode', () => ({ searchPlaces: (q: string, s?: AbortSignal) => searchPlaces(q, s) }));

import { type Filters, SearchPill } from './SearchPill';

function Harness({ onChange = () => {}, onPlace = () => {} }: { onChange?: (f: Filters) => void; onPlace?: (p: unknown) => void }) {
  const [value, setValue] = useState<Filters>({ window: 'any', vibe: null });
  return (
    <SearchPill
      placeLabel="Chișinău"
      value={value}
      onChange={(f) => {
        setValue(f);
        onChange(f);
      }}
      onPlace={onPlace}
      onLocate={() => {}}
    />
  );
}

const balti = { name: 'Bălți, Moldova', shortName: 'Bălți', latitude: 47.76, longitude: 27.93 };

beforeEach(() => {
  searchPlaces.mockResolvedValue({ ok: true, places: [balti] });
});

describe('SearchPill', () => {
  it('reports the chosen time and vibe together', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /^When/ }));
    await user.click(screen.getByRole('button', { name: 'This weekend' }));
    await user.click(screen.getByRole('button', { name: /^Vibe/ }));
    await user.click(screen.getByRole('button', { name: /Coffee/ }));

    expect(onChange).toHaveBeenLastCalledWith({ window: 'weekend', vibe: 'Coffee' });
    expect(screen.getByRole('button', { name: /^When/ })).toHaveTextContent('This weekend');
  });

  it('searches places only on Enter, not while typing', async () => {
    const user = userEvent.setup();
    const onPlace = vi.fn();
    render(<Harness onPlace={onPlace} />);

    await user.click(screen.getByRole('button', { name: /^Where/ }));
    await user.type(screen.getByLabelText('Search a city or area'), 'Balti');
    await new Promise((r) => setTimeout(r, 700)); // longer than any old debounce
    expect(searchPlaces).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    expect(searchPlaces).toHaveBeenCalledTimes(1);
    expect(searchPlaces.mock.calls[0][0]).toBe('Balti');
    await user.click(await screen.findByRole('button', { name: /Bălți, Moldova/ }));
    expect(onPlace).toHaveBeenCalledWith(balti);
  });

  it('says so when place search fails, distinct from no results', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: /^Where/ }));

    searchPlaces.mockResolvedValueOnce({ ok: true, places: [] });
    await user.type(screen.getByLabelText('Search a city or area'), 'zzzz{Enter}');
    expect(await screen.findByText('No places found.')).toBeInTheDocument();

    searchPlaces.mockResolvedValueOnce({ ok: false });
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Place search is unavailable right now')).toBeInTheDocument();
    expect(screen.queryByText('No places found.')).toBeNull();
    expect(screen.getByRole('link', { name: 'OpenStreetMap contributors' }).closest('p')).toHaveTextContent(
      'Search © OpenStreetMap contributors',
    );
  });
});
