import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Comment } from './PostCard';

it('a comment shows the same two letters as everywhere else', () => {
  const face = (name: string) => render(<Comment name={name} text="Aameen" />).container.querySelector('[aria-hidden="true"]')!.textContent;
  expect(face('Qudus')).toBe('QU');
  expect(face('Aisha Bello')).toBe('AB');
});
