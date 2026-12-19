// SHOW-REWARDS: with medals on (MEDALS_ON in production, always in previews), certificates lead to the medal case.
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { certificatesKey } from '../../lib/certificates';
import { TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/medals', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/medals')>()), medalsEnabled: true }));

describe('SHOW-REWARDS: medals on', () => {
  it('the certificates page links to every medal', async () => {
    const view = renderApp('/you/certificates');
    view.queryClient.setQueryData(certificatesKey(TEST_USER.id), []);
    expect((await screen.findByRole('link', { name: /See every medal/ })).getAttribute('href')).toBe('/you/medals');
  });
});
