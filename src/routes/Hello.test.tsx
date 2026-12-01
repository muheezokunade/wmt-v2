import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Hello } from './Hello';

describe('Hello', () => {
  it('renders the hello page heading', () => {
    render(<Hello />);
    expect(screen.getByRole('heading', { level: 1, name: 'Hello' })).toBeTruthy();
  });
});
