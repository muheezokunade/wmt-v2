import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ModerationView } from './Pages';

afterEach(cleanup);
it('lets a moderator hide a reported post',async()=>{
  const write=vi.fn(async()=>{});
  render(<MemoryRouter><ModerationView write={write} posts={[{
    id:'test',body:'A reported post',author:'Sample',anonymous:true,reasons:['Personal information'],
  }]}/></MemoryRouter>);
  expect(screen.getByText('Personal information')).toBeTruthy();
  await userEvent.click(screen.getByRole('button',{name:'Hide post'}));
  expect(write).toHaveBeenCalledWith('moderate_community_post',{p_post:'test',p_hide:true});
});
