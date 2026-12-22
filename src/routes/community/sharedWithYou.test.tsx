import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { fileLink } from '../../lib/files';
import { sharedBy, sharedWithMeKey, type SharedEntry } from '../../lib/journal';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/files', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/files')>()), fileLink: vi.fn(async () => 'https://files.example.test/v1') }));

const entry = (id: string, first_name: string | null, extra: Partial<SharedEntry> = {}): SharedEntry => ({
  id, user_id: `u-${first_name}`, first_name, day: '2026-12-21', mood: 4, gratitude: null, reflection: null, voice_file_id: null, prompt: null, share_with: ['family'], voice: null, ...extra,
});
const FAMILY = { id: 'f', name: 'Ihsan', members: [{ userId: TEST_USER.id, firstName: 'Amina', gender: 'sister' }], pairs: [] };

function open(path: string, entries: SharedEntry[] | undefined, family: unknown = FAMILY) {
  const view = renderApp(path);
  view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], family);
  view.queryClient.setQueryData(['family-space', TEST_SPACE.id, TEST_USER.id], { id: 'f', name: 'Ihsan', target: 80, week_pct: 70, members: [] });
  view.queryClient.setQueryData(['family-thread', 'f'], []);
  if (entries) view.queryClient.setQueryData(sharedWithMeKey(TEST_SPACE.id, TEST_USER.id), entries);
  return view;
}

it('the Family page leads to what was shared, and names who shared it', async () => {
  open('/community/family', [entry('1', 'Halimah'), entry('2', 'Halimah', { day: '2026-12-20' }), entry('3', 'Yusuf')]);
  const row = await screen.findByRole('link', { name: /Shared with you/ });
  expect(row.getAttribute('href')).toBe('/community/shared');
  expect(row.textContent).toContain('From Halimah and Yusuf');
});

it('a mentor with no family of their own still gets there', async () => {
  open('/community/family', [entry('1', 'Tunde', { share_with: ['mentor'] })], null);
  expect((await screen.findByRole('link', { name: /Shared with you/ })).textContent).toContain('From Tunde');
});

it.each([['nothing was shared', []], ['it couldn’t be read', undefined]])('there is no row when %s', async (_, entries) => {
  open('/community/family', entries as SharedEntry[] | undefined);
  expect(await screen.findByText('Family target 80%')).toBeTruthy();
  expect(screen.queryByText('Shared with you')).toBeNull();
});

it('shows each entry with its writer, and plays their voice note', async () => {
  const user = userEvent.setup();
  const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue();
  open('/community/shared', [
    entry('1', 'Halimah', { gratitude: 'Rain', reflection: 'A good day' }),
    entry('2', 'Yusuf', { voice_file_id: 'v1', voice: { duration_seconds: 42 } }),
  ]);
  const [first, second] = (await screen.findAllByRole('listitem')).map((li) => within(li));
  expect(first!.getByText('Halimah · Mon 21 Dec')).toBeTruthy();
  expect(first!.getByText('A good day')).toBeTruthy();
  expect(screen.queryByText(/^Private$|^Shared with your/)).toBeNull(); // that line is for your own entries
  await user.click(second!.getByRole('button', { name: /Play voice note from Yusuf/ }));
  expect(fileLink).toHaveBeenCalledWith('v1');
  play.mockRestore();
});

it('says what will be here when nothing is yet', async () => {
  open('/community/shared', []);
  expect(await screen.findByText(/Nothing in the last 14 days\. When someone shares their day with you/)).toBeTruthy();
});

it('names two people, then counts', () => {
  expect(sharedBy([entry('1', 'Halimah'), entry('2', 'Yusuf'), entry('3', 'Aisha')])).toBe('Halimah, Yusuf and 1 other');
  expect(sharedBy([entry('1', null)])).toBe('A member');
});

it.each<[SharedEntry['share_with'], string]>([
  [['family'], 'Shared with the whole family'],
  [['buddy', 'family'], 'Shared with the whole family'],
  [['buddy'], 'Shared only with you'],
  [['mentor'], 'Shared only with you'],
  [['buddy', 'mentor'], 'Shared with their buddy and mentor only'],
])('says who else can read an entry shared with %j', async (share_with, words) => {
  open('/community/shared', [entry('1', 'Halimah', { gratitude: 'Rain', share_with })]);
  expect(await screen.findByText(words)).toBeTruthy();
});
