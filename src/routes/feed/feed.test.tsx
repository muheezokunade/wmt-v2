import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { communitySession } from '../../lib/community';
import { ModerationView, NewPostView } from './Pages';

afterEach(cleanup);
it('lets a moderator hide a reported post',async()=>{
  const write=vi.fn(async()=>{});
  render(<MemoryRouter><ModerationView write={write} posts={[{
    id:'test',body:'A reported post',author:'Sample',anonymous:true,reasons:['Personal information'],
  }]}/></MemoryRouter>);
  expect(screen.getByText('Personal information')).toBeTruthy();
  expect(screen.getByText('Reported by 1 person')).toBeTruthy();
  await userEvent.click(screen.getByRole('button',{name:'Hide post'}));
  expect(write).toHaveBeenCalledWith('moderate_message',{p_what:'post',p_id:'test',p_do:'hide'});
});

it('N-49: a reported post says how many people reported it, when, and what they said', () => {
  render(<MemoryRouter><ModerationView write={vi.fn()} posts={[{
    id: 'test', body: 'A reported post', author: 'Sample', anonymous: false, reasons: ['Personal details', 'Unkind'], newest: '2026-12-20T10:00:00Z',
  }]} /></MemoryRouter>);
  expect(screen.getByText('Reported by 2 people, last on Sun 20 Dec')).toBeTruthy();
  expect(screen.getByRole('list', { name: 'What they said' }).textContent).toBe('Personal detailsUnkind');
});

it.each([[true, 'Announcement'], [false, null]])(
  'opens the announcements composer for authorised members (%s)',
  (canModerate, picked) => {
    render(
      <MemoryRouter initialEntries={['/community/new?kind=announcement']}>
        <NewPostView space="test" canModerate={canModerate} save={vi.fn()} />
      </MemoryRouter>,
    );
    const kinds = screen.getAllByRole('radio').filter((r) => r.getAttribute('name') === 'kind') as HTMLInputElement[];
    expect(kinds.find((r) => r.checked) ?? null).toBe(picked && screen.getByRole('radio', { name: picked }));
    expect(screen.queryAllByRole('radio', { name: 'Announcement' })).toHaveLength(canModerate ? 1 : 0);
    expect(screen.getByRole('button', { name: canModerate ? 'Publish announcement' : 'Publish' })).toHaveProperty('disabled', true);
  },
);

it('keeps the same prompt seed when Community reopens in the same tab', () => {
  const first = communitySession();
  expect(communitySession()).toBe(first);
});
