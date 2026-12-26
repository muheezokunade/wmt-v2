import { expect, it } from 'vitest';
import { rangeOf } from './qf-tafsir-range-check.mjs';

it('QURAN-105: a passage’s range, in ayah order, from its own list of ayat', () => {
  expect(rangeOf({ '105:1': {}, '104:9': {}, '104:1': {}, '104:10': {} })).toEqual({ from: '104:1', to: '105:1', count: 4 });
  expect(rangeOf(undefined)).toBeNull();
  expect(rangeOf({ text: {} })).toBeNull();
});
