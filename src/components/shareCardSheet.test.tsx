import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as canvas from '../lib/cardCanvas';
import * as drawing from '../lib/drawShareCard';
import { streakCard } from '../lib/shareCard';
import { ShareCardSheet } from './ShareCardSheet';

vi.mock('../lib/drawShareCard', () => ({ drawShareCard: vi.fn() }));
vi.mock('../lib/cardCanvas', async (original) => ({ ...(await original<typeof canvas>()), readPhoto: vi.fn() }));
const draw = vi.mocked(drawing.drawShareCard);
const readPhoto = vi.mocked(canvas.readPhoto);
const me = { name: 'Muheez', initials: 'MU' };
const card = streakCard(7);

beforeEach(() => {
  draw.mockReset().mockImplementation(() => Promise.resolve(new Blob(['png'], { type: 'image/png' })));
  readPhoto.mockReset();
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:card'), revokeObjectURL: vi.fn() });
});
afterEach(() => { cleanup(); localStorage.clear(); });

it('shows the card first, and shares exactly the picture it showed', async () => {
  const share = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { share, canShare: () => true });
  const onClose = vi.fn();
  render(<ShareCardSheet source={card} person={me} onClose={onClose} />);
  expect(await screen.findByRole('img', { name: 'Your card: DAY STREAK. 7. On track every day, in a row.' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Share' }));
  expect(draw).toHaveBeenCalledTimes(1);
  expect(draw).toHaveBeenCalledWith(card, { person: me, photo: null, style: 'sunrise' });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it('puts her photo behind the card, and takes it off again', async () => {
  const photo = document.createElement('canvas');
  photo.width = 400;
  readPhoto.mockResolvedValue(photo);
  render(<ShareCardSheet source={card} person={me} onClose={vi.fn()} />);
  await screen.findByRole('img');
  const file = new File(['x'], 'me.jpg', { type: 'image/jpeg' });
  await userEvent.upload(screen.getByLabelText('Your photo'), file);
  await waitFor(() => expect(draw).toHaveBeenLastCalledWith(card, { person: me, photo }));
  expect(readPhoto).toHaveBeenCalledWith(file);
  await userEvent.click(screen.getByRole('button', { name: 'Dusk' }));
  await waitFor(() => expect(draw).toHaveBeenLastCalledWith(card, { person: me, photo: null, style: 'dusk' }));
  expect(photo.width).toBe(0); // its memory is given back at once
});

it('keeps the card when a photo can’t be opened', async () => {
  readPhoto.mockRejectedValue(new Error('not a picture'));
  render(<ShareCardSheet source={card} person={me} onClose={vi.fn()} />);
  await screen.findByRole('img');
  await userEvent.upload(screen.getByLabelText('Your photo'), new File(['x'], 'me.heic', { type: 'image/heic' }));
  expect((await screen.findByRole('alert')).textContent).toBe("We couldn't open that photo. Try another one.");
  expect(screen.getByRole('img')).toBeTruthy();
});

it('waits for her name, and says so when a card can’t be made', async () => {
  const { rerender } = render(<ShareCardSheet source={card} person={null} ready={false} onClose={vi.fn()} />);
  expect(screen.getByText('Making your card…')).toBeTruthy();
  expect(screen.queryByText(/stays on your phone/)).toBeNull();
  expect(draw).not.toHaveBeenCalled();
  draw.mockRejectedValue(new Error('no_canvas'));
  rerender(<ShareCardSheet source={card} person={me} ready onClose={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toMatch(/couldn't make the card/);
});

it('makes the card from her own numbers when it opens, and saves it where pictures can’t be shared', async () => {
  Object.assign(navigator, { share: undefined, canShare: undefined });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  const source = vi.fn().mockResolvedValue(card);
  render(<ShareCardSheet source={source} person={me} onClose={vi.fn()} />);
  await screen.findByRole('img');
  expect(source).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: 'Save the picture' }));
  expect((await screen.findByText('Card saved to your device.'))).toBeTruthy();
});

const STYLES = [{ id: 'one', name: 'Sunrise', swatch: 'orange' }, { id: 'two', name: 'Night', swatch: 'navy' }];
const styled = () => render(<ShareCardSheet source={card} person={me} styles={STYLES} onClose={vi.fn()} />);
const pressed = () => screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent);

it('has a row of ready-made styles with "Add your photo" last, and opens in the one picked last on this phone', async () => {
  const view = styled();
  await screen.findByRole('img');
  expect(within(screen.getByRole('group', { name: 'Card style' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Sunrise', 'Night', 'Add your photo']);
  expect(draw).toHaveBeenLastCalledWith(card, { person: me, photo: null, style: 'one' });
  await userEvent.click(screen.getByRole('button', { name: 'Night' }));
  await waitFor(() => expect(draw).toHaveBeenLastCalledWith(card, { person: me, photo: null, style: 'two' }));
  expect(pressed()).toEqual(['Night']);
  view.unmount();
  draw.mockClear();
  styled();
  await screen.findByRole('img');
  expect(draw).toHaveBeenCalledTimes(1);
  expect(draw).toHaveBeenCalledWith(card, { person: me, photo: null, style: 'two' });
});

it('a photo wins over the style, and a style takes the photo off again', async () => {
  const photo = document.createElement('canvas');
  photo.width = 400;
  readPhoto.mockResolvedValue(photo);
  styled();
  await screen.findByRole('img');
  await userEvent.upload(screen.getByLabelText('Your photo'), new File(['x'], 'me.jpg', { type: 'image/jpeg' }));
  await waitFor(() => expect(draw).toHaveBeenLastCalledWith(card, { person: me, photo }));
  expect(screen.queryAllByRole('button', { pressed: true })).toEqual([]);
  expect(screen.getByRole('button', { name: 'Change your photo' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Sunrise' }));
  await waitFor(() => expect(draw).toHaveBeenLastCalledWith(card, { person: me, photo: null, style: 'one' }));
  expect(photo.width).toBe(0);
});

it('says her photo stays on her phone only once she goes to add one', async () => {
  styled();
  await screen.findByRole('img');
  expect(screen.queryByText(/stays on your phone/)).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Add your photo' }));
  expect(screen.getByText(/stays on your phone/)).toBeTruthy();
});

it('shows no row until there are styles, and ignores one that no longer exists', async () => {
  localStorage.setItem('wmt.card-style', 'gone');
  const view = render(<ShareCardSheet source={card} person={me} styles={[]} onClose={vi.fn()} />);
  await screen.findByRole('img');
  expect(screen.queryByRole('group', { name: 'Card style' })).toBeNull();
  view.unmount();
  styled();
  await screen.findByRole('img');
  expect(pressed()).toEqual(['Sunrise']);
});
