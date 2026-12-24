import { expect, it } from 'vitest';
import { placedAyahs } from './quranReaderPlace';

it('opens a saved ayah on the page that prints it, whatever page was saved with it', () => {
  expect(placedAyahs({ reader_page: 597, reader_ayah: '96:13', reader_bookmarks: { '96:19': 597, '2:255': 42 } }))
    .toEqual({ reader_page: 598, reader_ayah: '96:13', reader_bookmarks: { '96:19': 598, '2:255': 42 } });
  // A page saved without an ayah stays as it is.
  expect(placedAyahs({ reader_page: 597, reader_ayah: null, reader_bookmarks: {} }).reader_page).toBe(597);
});
