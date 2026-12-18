import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

// G-15d speed (#27, 17 Dec): the reader's translation language took two Supabase reads one after the other.
const asked: string[] = [];
const answers: ((value: unknown) => void)[] = [];
const builder = (table: string) => {
  const chain = { select: () => chain, eq: () => chain,
    single: () => { asked.push(table); return new Promise((resolve) => answers.push(resolve)); },
    maybeSingle: () => { asked.push(table); return new Promise((resolve) => answers.push(resolve)); } };
  return chain;
};
vi.mock('./supabase', () => ({ supabase: () => ({ from: builder }) }));
const { useQuranLanguage } = await import('./quranAyah');

it('G-15d speed: the Space’s Qur’an setting and the member’s language are read at the same time', async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const { result } = renderHook(() => useQuranLanguage('space-fixture', 'member-fixture'), { wrapper });
  // Neither read has answered yet, and both are already out.
  await waitFor(() => expect(asked).toEqual(['space_settings', 'quran_profiles']));
  answers[1]!({ data: { translation_language: 'ha' }, error: null });
  answers[0]!({ data: { module_quran: true }, error: null });
  await waitFor(() => expect(result.current.data).toBe('ha'));
});
