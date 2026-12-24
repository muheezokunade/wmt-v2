import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { isPublicLookRoute } from '../../lib/looks';
import * as push from '../../lib/push';
import * as you from '../../lib/you';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';
import * as onb from '../../lib/onboarding';

vi.mock('../../lib/push', () => ({
  pushState: vi.fn(), turnOnPush: vi.fn(), turnOffPush: vi.fn(), sendTestPush: vi.fn(), testPushAvailable: vi.fn(() => true),
}));

// MAN-01: the text members read stays word for word as agreed on #27.
const WORD_FOR_WORD = [
  "Having a valid reason for not doing something doesn't change the consequences of not doing it.",
  "That is hard to accept, because sometimes the reasons are completely real. The economy is hard. You didn't have the support other people had. You carried things, and trauma, that others never had to carry.",
  "Life doesn't adjust its consequences based on the quality of your excuses.",
  'You can have every reason in the world for neglecting your health and still end up in the body you neglected. You can have a very good reason for putting something off for ten years and still be ten years behind where you wanted to be.',
  "We are not asking you to pretend your circumstances don't matter. They matter deeply.",
  "We are asking you to recognise that being justified in your behaviour doesn't protect you from the outcome of it.",
  '"Indeed, Allah will not change the condition of a people until they change what is in themselves."',
  "(Qur'an 13:11, Sahih International)",
  'A man asked the Prophet ﷺ whether he should leave his camel untied and trust in Allaah. He said: "Tie it, and trust in Allaah."',
  '(Tirmidhi)',
  'Tawakkul is not a reason to sit still. We do our part, then we leave the result to Allaah.',
  "We don't want to spend the rest of our lives with a perfectly reasonable explanation for why we're living lives we don't want.",
  'At some point, we have to care more about changing the outcome than defending how we got there.',
];
const HEADINGS = [
  "Reasons don't change results", "Life doesn't grade excuses", 'Your circumstances matter', 'Rooted in our deen',
  'What we choose', 'So at WMT',
];
const AT_WMT = [
  'We name the reason, then we move anyway.',
  'We measure what we did, not what we meant to do.',
  'When we miss, we own it: the voice note, the reflection, the plan. Not the excuse.',
  'We show each other mercy (Rahmah) and still hold each other to the standard.',
  'We choose progress over perfection.',
];

describe('MAN-01: our manifesto', () => {
  it('MAN-01: the website page shows the manifesto word for word, with the sources under the quotes', async () => {
    renderApp('/manifesto', { auth: { status: 'signed-out', user: null } });
    expect(await screen.findByRole('heading', { level: 1, name: 'The WMT Manifesto' })).toBeTruthy();
    for (const h of HEADINGS) expect(screen.getByRole('heading', { level: 2, name: h })).toBeTruthy();
    for (const line of WORD_FOR_WORD) expect(within(screen.getByRole('article')).getByText(line)).toBeTruthy();
    const article = screen.getByRole('article');
    expect(within(article).getAllByText('We move tomorrow, but we act today.')).toHaveLength(2);
    expect(within(article).getByText('One day. One goal. One another.').tagName).toBe('STRONG');
    const list = within(screen.getByRole('article')).getByRole('list');
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(AT_WMT);
    expect(screen.getByText("(Qur'an 13:11, Sahih International)").tagName).toBe('FIGCAPTION');
    expect(screen.getByText('(Tirmidhi)').tagName).toBe('FIGCAPTION');
    expect(isPublicLookRoute('/manifesto')).toBe(true);
  });

  it("MAN-01: the website's About page links to the manifesto", async () => {
    renderApp('/about', { auth: { status: 'signed-out', user: null } });
    const link = await screen.findByRole('link', { name: 'Read our manifesto' });
    expect(link.getAttribute('href')).toBe('/manifesto');
  });

  it('MAN-01: You → Settings → About opens Our manifesto', async () => {
    vi.mocked(push.pushState).mockResolvedValue('off');
    const view = renderApp('/you/settings');
    view.queryClient.setQueryData(onb.onboardingKey(TEST_SPACE.id, TEST_USER.id), { step: 6, focus: [], blockers: [], completed_at: '2027-03-10T10:00:00Z' });
    view.queryClient.setQueryData(you.profileKey(TEST_USER.id), {
      id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
      deletion_requested_at: null, created_at: '2026-11-03T09:00:00Z',
    } satisfies you.Profile);
    const about = await screen.findByRole('heading', { level: 3, name: 'About' }, { timeout: 5_000 });
    await userEvent.setup().click(within(about.closest('section') as HTMLElement).getByRole('link', { name: 'Our manifesto' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/you/manifesto'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Our manifesto' }, { timeout: 5_000 })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'The WMT Manifesto' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'So at WMT' })).toBeTruthy();
  });
});
