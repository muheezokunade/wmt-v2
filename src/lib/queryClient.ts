import { QueryClient } from '@tanstack/react-query';
import { watchSlowReads } from './slowReads';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // One bootstrap call, then cached (01 Engineering Design 6 and 12).
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

watchSlowReads(queryClient);
