import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NoLine, quietLazy } from './quietLazy';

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

  describe('SAFARI-LATE: "Try again", for a file Safari never asks for twice', () => {
    const real = window.location;
    const reload = vi.fn();
    const refused = () => Promise.reject(new TypeError('Importing a module script failed.'));
    const answers = (how: () => Promise<{ ok: boolean }>) => vi.stubGlobal('fetch', vi.fn(how));
    const open = async (get: () => Promise<ComponentType<object>>) => {
      Object.defineProperty(window, 'location', { configurable: true, value: { ...real, reload } });
      render(<>{(() => { const Part = quietLazy(get, NoLine); return <Part />; })()}</>);
      await screen.findByRole('heading', { name: 'Reconnecting…' });
      expect(reload, 'never by itself').not.toHaveBeenCalled();
      await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    };
    afterEach(() => { Object.defineProperty(window, 'location', { configurable: true, value: real }); vi.unstubAllGlobals(); reload.mockClear(); });

    it('opens the page afresh when the file still fails and WMT answers', async () => {
      answers(async () => ({ ok: true }));
      await open(refused);
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    });

    it('stays, and can be tapped again, with no line or no answer from WMT', async () => {
      answers(async () => { throw new TypeError('Load failed'); });
      await open(refused);
      const button = () => screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement;
      await waitFor(() => expect(button().disabled).toBe(false));
      answers(async () => ({ ok: false }));
      await userEvent.setup().click(button());
      await waitFor(() => expect(button().disabled).toBe(false));
      expect(reload).not.toHaveBeenCalled();
    });

    it('shows the part without opening anything afresh when the file comes this time', async () => {
      const get = vi.fn<() => Promise<ComponentType<object>>>().mockImplementationOnce(refused).mockResolvedValue(() => <p>Here</p>);
      await open(get);
      expect(await screen.findByText('Here')).toBeTruthy();
      expect(reload).not.toHaveBeenCalled();
    });
  });
});
