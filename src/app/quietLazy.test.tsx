import { act, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { quietLazy } from './quietLazy';

describe('quietLazy (Today size, #27)', () => {
  it('a file that can’t come shows its stand-in, never an error, and comes when the line is back', async () => {
    const get = vi.fn<() => Promise<ComponentType<{ word: string }>>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
      .mockResolvedValue(({ word }: { word: string }) => <p>{word}</p>);
    const Part = quietLazy(get, ({ failed }) => (failed ? <p>No line</p> : null));
    render(<Part word="Here" />);
    expect(await screen.findByText('No line')).toBeTruthy();
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(screen.getByText('No line')).toBeTruthy(); // refused twice
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(await screen.findByText('Here')).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('with no stand-in it shows nothing meanwhile, and load() fetches it early', async () => {
    const get = vi.fn().mockResolvedValue(() => <p>Sheet</p>);
    const Part = quietLazy(get);
    await Part.load();
    render(<Part />);
    expect(screen.getByText('Sheet')).toBeTruthy(); // already there: no wait
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('nothing shows while it is still being fetched', () => {
    const Part = quietLazy(() => new Promise<ComponentType<object>>(() => undefined));
    const { container } = render(<Part />);
    expect(container.textContent).toBe('');
  });
});
