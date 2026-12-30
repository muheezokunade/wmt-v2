import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, SubHeader } from '../../components/ui';
import { screenName } from '../../app/screenName';
import { StillTaps } from '../../components/StillTaps';
import { useSpace } from '../../app/space';
import { handleProblem, problemsKey, useProblemReports, type ProblemReport } from '../../lib/problems';
import { formatDateTimeIn } from '../../lib/time';
import { useCoachAnswers } from '../../lib/coachAnswers';
import { CoachAnswers } from './CoachAnswers';
import { Fold } from '../../components/ui/Fold';
import s from './Admin.module.css';

// N-119: "Mon 21 Dec, 9:10pm", as Missed days, Extensions and Payments write it.
const when = (iso: string) => formatDateTimeIn(new Date(iso), 'Africa/Lagos');

/**
 * /admin/problems (Dec-58): what members reported from You → Settings → Report a problem, newest
 * first, with the screen, app version and time. Owners and admins mark each one handled (audited).
 */
export function Component() {
  const space = useSpace();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const reports = useProblemReports(space.id, allowed);
  const coach = useCoachAnswers(space.id, space.role === 'owner');
  const queryClient = useQueryClient();
  const [show, setShow] = useState<'open' | 'handled'>('open');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!allowed) {
    return (
      <>
        <SubHeader title="Problems" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>
          Only the group owner and admins can read problem reports.
        </p>
      </>
    );
  }

  async function mark(r: ProblemReport, handled: boolean) {
    setBusy(r.id);
    setError(null);
    try {
      await handleProblem(r.id, handled);
      await queryClient.invalidateQueries({ queryKey: problemsKey(space.id) });
    } catch {
      setError("Couldn't save that. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  const all = reports.data ?? [];
  const open = all.filter((r) => !r.handled_at);
  const list = show === 'open' ? open : all.filter((r) => r.handled_at);
  const answers = space.role === 'owner' ? coach.data ?? [] : [];
  const coachOpen = answers.filter((r) => !r.handled).length;
  const coachShown = show === 'open' ? coachOpen : answers.length - coachOpen;

  return (
    <>
      <SubHeader title="Problems" subline="What members reported from Settings" backTo="/you" />
      <div className={`${s.body} ${s.wide}`}>
        <div className={s.filters} role="group" aria-label="Show">
          <button type="button" className={`${s.filter} ${show === 'open' ? s.filterOn : ''}`} aria-pressed={show === 'open'} onClick={() => setShow('open')}>
            To look at {open.length + coachOpen}
          </button>
          <button type="button" className={`${s.filter} ${show === 'handled' ? s.filterOn : ''}`} aria-pressed={show === 'handled'} onClick={() => setShow('handled')}>
            Handled
          </button>
        </div>
        {error && (
          <p className={s.errors} role="alert">
            {error}
          </p>
        )}
        {!reports.data && !notLoaded(reports) && <p className={s.empty}>Loading…</p>}
        {notLoaded(reports) && <LoadError what="the reports" reads={[reports]} />}
        {reports.data && list.length === 0 && coachShown === 0 && (
          <p className={s.empty}>{show === 'open' ? 'Nothing to look at. Members send these from Settings.' : 'Nothing handled yet.'}</p>
        )}
        <StillTaps of={open.map((r) => r.id).join()}><ul className={s.stack} style={{ listStyle: 'none', padding: 0 }}>
          {list.map((r) => (
            <li key={r.id} className={s.tile}>
              <p className={s.itemName}>
                {/* N-119: the name opens that member in Members. */}
                {r.user_id ? <Link className={s.tapName} to={'/admin/members?member=' + encodeURIComponent(r.user_id)}>{r.member?.first_name ?? 'A member'}</Link> : (r.member?.first_name ?? 'A member')}
                {' · '}{when(r.created_at)}
              </p>
              {/* N-119: a long report wraps at a readable width on a laptop. */}
              <p style={{ margin: '6px 0', maxWidth: '680px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><Fold>{r.message}</Fold></p>
              {r.screen && <p className={s.itemLine}>On: {screenName(r.screen)}</p>}
              <details className={s.quiet}>
                <summary>Details</summary>
                <p className={s.itemLine} style={{ overflowWrap: 'anywhere' }}>
                  For whoever fixes it: {r.screen ? `page ${r.screen}, ` : ''}app version {r.app_version ?? 'not known'}
                </p>
              </details>
              <div style={{ marginTop: 10 }}>
                <Button variant="secondary" disabled={busy === r.id} onClick={() => void mark(r, !r.handled_at)}>
                  {r.handled_at ? 'Move back to look at' : 'Mark handled'}
                </Button>
              </div>
            </li>
          ))}
        </ul></StillTaps>
        {space.role === 'owner' && <CoachAnswers spaceId={space.id} reports={coach} show={show} />}
      </div>
    </>
  );
}
