// HOWTO-VIDEOS (#27, Reviewer 19 Dec): the player, the "Watch how" links and You › How-to videos.
import { readFileSync } from 'node:fs';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TEST_SPACE, renderApp } from '../test/renderApp';
import { HOWTO_SECTIONS } from '../lib/howto';
import { SleptOffSheet } from '../routes/today/SleptOffSheet';

describe('HOWTO-VIDEOS', () => {
  it('You has a How-to videos row, first under Help and settings (YOU-LOOK)', async () => {
    renderApp('/you');
    const help = await screen.findByRole('region', { name: 'Help and settings' });
    const first = help.querySelector('a')!;
    expect(first.textContent).toMatch(/^How-to videos/);
    expect(first.getAttribute('href')).toBe('/you/how-to');
  });

  it('plays a video in a sheet: inline, with controls, nothing loaded until play, poster, subtitles on, no autoplay', async () => {
    renderApp('/you/how-to');
    await userEvent.click(await screen.findByRole('button', { name: /Your day on Today/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Your day on Today' });
    const video = dialog.querySelector('video')!;
    expect(video.getAttribute('src')).toBe('/howto/07-your-day-on-today.mp4');
    expect(video.getAttribute('poster')).toBe('/howto/07-your-day-on-today.jpg');
    expect(video.hasAttribute('controls')).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
    expect(video.getAttribute('preload')).toBe('none');
    expect(video.hasAttribute('autoplay')).toBe(false);
    const track = video.querySelector('track')!;
    expect(track.getAttribute('kind')).toBe('subtitles');
    expect(track.getAttribute('src')).toBe('/howto/07-your-day-on-today.vtt');
    expect(track.getAttribute('srclang')).toBe('en');
    expect(track.hasAttribute('default')).toBe(true);
    expect(within(dialog).getByText('47s · subtitles on')).toBeTruthy();
  });

  it('closes on Escape, and on Close', async () => {
    renderApp('/you/how-to');
    await userEvent.click(await screen.findByRole('button', { name: /Set a goal that sticks/ }));
    await screen.findByRole('dialog', { name: 'Set a goal that sticks' });
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^You missed a day/ }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'You missed a day' })).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens straight from a link with ?video=, as the back gesture leaves it', async () => {
    renderApp('/you/how-to?video=16-your-family');
    expect(await screen.findByRole('dialog', { name: 'Your family' })).toBeTruthy();
  });

  it("NEW-GUIDE: a first video's link opens the film that took its place", async () => {
    renderApp('/you/how-to?video=02-today');
    const dialog = await screen.findByRole('dialog', { name: 'Your day on Today' });
    expect(dialog.querySelector('video')!.getAttribute('src')).toBe('/howto/07-your-day-on-today.mp4');
  });

  it('NEW-GUIDE: a heading for each part of WMT, with its films under it in order', async () => {
    renderApp('/you/how-to');
    const start = await screen.findByRole('list', { name: 'Start here' });
    expect(within(start).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Join and sign in54 secWatch', 'Your first ten minutes2 min 28 secWatch', 'Our manifesto1 min 32 secWatch',
      'Put WMT on your phone36 secWatch', 'Find your way around38 secWatch',
    ]);
    for (const section of HOWTO_SECTIONS) {
      expect(screen.getByRole('heading', { name: section })).toBeTruthy();
      expect(within(screen.getByRole('list', { name: section })).getAllByRole('listitem').length, section).toBeGreaterThan(2);
    }
  });

  it('hides the admin videos from a member, and shows them to an admin', async () => {
    const member = renderApp('/you/how-to');
    await screen.findByRole('button', { name: /Join and sign in/ });
    expect(screen.queryByRole('button', { name: /daily round/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'For admins' })).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(32);
    // N-81: each row says how long, in words, and has a play mark and "Watch".
    expect(screen.getByRole('button', { name: /^Join and sign in ?54 sec/ })).toBeTruthy();
    member.unmount();
    renderApp('/you/how-to', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    // P-42: the admin videos under their own heading, last, without "Admin:" in front.
    const admins = await screen.findByRole('list', { name: 'How-to videos for admins' });
    expect(within(admins).getAllByRole('button').map((b) => b.textContent)).toEqual(['The daily round47 secWatch', 'Managing members37 secWatch']);
    expect(screen.getByRole('heading', { name: 'For admins' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Every day' })).queryByRole('button', { name: /daily round/ })).toBeNull();
  });

  it("an admin video opened by link stays closed for a member", async () => {
    renderApp('/you/how-to?video=07-admin-daily-round');
    await screen.findByRole('button', { name: /Join and sign in/ });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the admin home has the two admin videos, for admins only', async () => {
    const moderator = renderApp('/admin', { spaces: [{ ...TEST_SPACE, role: 'moderator' }] });
    await screen.findByRole('region', { name: 'Community' });
    expect(screen.queryByRole('button', { name: /Watch: the daily round/ })).toBeNull();
    moderator.unmount();
    renderApp('/admin', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    await userEvent.click(await screen.findByRole('button', { name: 'Watch: the daily round (47s)' }));
    expect(await screen.findByRole('dialog', { name: 'Admin: the daily round' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Watch: managing members (37s)' })).toBeTruthy();
  });

  it('sign-in offers the signing-in video, signed out', async () => {
    renderApp('/signin', { auth: { status: 'signed-out', user: null } });
    await userEvent.click(await screen.findByRole('button', { name: 'Watch: signing in (54s)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Join and sign in' });
    expect(dialog.querySelector('video')!.getAttribute('src')).toBe('/howto/02-join-and-sign-in.mp4');
  });

  it('the I slept off sheet offers its video; closing the video leaves the sheet open, and focus still starts on Yes', async () => {
    let no = 0;
    render(
      <MemoryRouter initialEntries={['/today/slept-off/2026-12-18']}>
        <Routes>
          <Route path="*" element={<SleptOffSheet dayName="Friday" onYes={() => undefined} onNo={() => { no += 1; }} />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(document.activeElement?.textContent).toBe('Yes, I genuinely slept off');
    await userEvent.click(screen.getByRole('button', { name: 'Watch how (41s)' }));
    const video = await screen.findByRole('dialog', { name: 'I slept off' });
    expect(video.querySelector('video')!.getAttribute('src')).toBe('/howto/23-i-slept-off.mp4');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'I slept off' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Did you genuinely sleep off?' })).toBeTruthy();
    expect(no).toBe(0);
  });

  it("Today's missed-day card offers You missed a day", async () => {
    // The card text and its link come from Today; here only the link's wiring to the video.
    renderApp('/you/how-to?video=21-you-missed-a-day');
    expect((await screen.findByRole('dialog', { name: 'You missed a day' })).querySelector('track')!.getAttribute('src')).toBe('/howto/21-you-missed-a-day.vtt');
  });

  it('the link uses the darker teal made for small text, so it reads on Dawn’s sky and cards', () => {
    const rule = readFileSync('src/components/HowTo.module.css', 'utf8').split('\n.watch {')[1]?.split('}')[0] ?? '';
    expect(rule).toMatch(/[^-]color: var\(--look-accent-text, var\(--accent\)\);/);
  });
});
