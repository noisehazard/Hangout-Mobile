import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { type Filters, SearchPill } from './SearchPill';

function Harness({ onChange }: { onChange: (f: Filters) => void }) {
  const [value, setValue] = useState<Filters>({ window: 'any', vibe: null });
  return (
    <SearchPill
      placeLabel="Chișinău"
      value={value}
      onChange={(f) => {
        setValue(f);
        onChange(f);
      }}
      onPlace={() => {}}
      onLocate={() => {}}
    />
  );
}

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
});
