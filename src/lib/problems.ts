import { appRelease } from './release';
import { useQuery } from '@tanstack/react-query';
import { loadPeople } from './people';
import { supabase } from './supabase';

/**
 * Dec-58: "Report a problem" (You → Settings). The member's message, the screen they came from and
 * the app version; admins read them in Admin → Problems. Nothing about the device or browser.
 */
export type ProblemReport = {
  id: string;
  user_id: string;
  message: string;
  screen: string | null;
  app_version: string | null;
  created_at: string;
  handled_at: string | null;
  member: { first_name: string | null } | null;
};

const LAST_SCREEN = 'wmt.lastScreen';

/** AppShell records the last screen that isn't Settings, so a report says where the problem was. */
export function rememberScreen(pathname: string) {
  if (pathname.startsWith('/you/settings')) return;
  try {
    sessionStorage.setItem(LAST_SCREEN, pathname);
  } catch {
    // Private mode without storage: the report goes without a screen.
  }
}
export function lastScreen(): string | null {
  try {
    return sessionStorage.getItem(LAST_SCREEN);
  } catch {
    return null;
  }
}

/** The build's commit (index.html's wmt-release, as Sentry uses), shortened; "local" in development. */
export const appVersion = () => (appRelease() ?? 'local').slice(0, 12);

export async function reportProblem(spaceId: string, message: string, screen: string | null) {
  const { error } = await supabase().rpc('report_problem', {
    p_space: spaceId,
    p_message: message,
    p_screen: screen,
    p_version: appVersion(),
  });
  if (error) throw new Error(error.message);
}

export function problemMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (message.includes('too many reports')) return "You've sent 10 reports today. Please message an admin for anything more.";
  if (message.includes('a few words')) return 'Write a few words about what went wrong.';
  return "Couldn't send that. Check your connection and try again.";
}

export const problemsKey = (spaceId: string) => ['problem-reports', spaceId] as const;

export function useProblemReports(spaceId: string, enabled = true) {
  return useQuery({
    queryKey: problemsKey(spaceId),
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase()
        .from('problem_reports')
        .select('id, user_id, message, screen, app_version, created_at, handled_at')
        .eq('space_id', spaceId)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      const rows = (data ?? []) as Array<Omit<ProblemReport, 'member'>>;
      const people = await loadPeople(rows.map((r) => r.user_id));
      return rows.map((r): ProblemReport => ({ ...r, member: people.get(r.user_id) ?? null }));
    },
  });
}

export async function handleProblem(id: string, handled: boolean) {
  const { error } = await supabase().rpc('handle_problem_report', { p_id: id, p_handled: handled });
  if (error) throw new Error(error.message);
}
