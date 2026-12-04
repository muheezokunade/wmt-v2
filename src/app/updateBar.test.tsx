import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { onNewVersion } from './appUpdate';
import { UpdateBar } from './UpdateBar';

describe('UpdateBar (D-16)', () => {
  it('appears when a new version waits, with a Refresh button', () => {
    render(<UpdateBar />);
    expect(screen.queryByText('New version ready')).toBeNull();
    act(() => onNewVersion(() => undefined, () => true));
    expect(screen.getByRole('status').textContent).toContain('New version ready');
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });
});
