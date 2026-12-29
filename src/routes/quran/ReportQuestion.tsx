/**
 * QUESTION-REPORT (Reviewer #830 23:05 and 29 Dec 09:32): "Something wrong with this question?", a quiet link under an
 * answered question. The sheet: three choices and a note of up to 500 characters. Nothing changes the member's score or
 * returns; the quiz or game carries on where it was.
 */
import { createContext, useContext, useState } from 'react';
import { Button, Chip, ChipGroup, Sheet, TextButton } from '../../components/ui';
import { SpaceContext } from '../../app/space';
import type { SurahQuestion } from '../../lib/knowASurah';
import { NOTE_MAX, REPORT_ALREADY, REPORT_CHOICES, REPORT_LIMIT, REPORT_SENT, reportQuestion, type ReportChoice } from '../../lib/questionReports';
import s from './ReportQuestion.module.css';

type Send = typeof reportQuestion;
/** Who sends a report: the database in the app; a stand-in in the previews and tests. */
export const ReportSendContext = createContext<Send>(reportQuestion);

export function ReportQuestion({ surah, q }: { surah: number; q: SurahQuestion }) {
  const space = useContext(SpaceContext)?.id ?? '';
  const send = useContext(ReportSendContext);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<ReportChoice | null>(null);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'already' | 'limit' | 'failed'>('idle');
  const done = state === 'sent' || state === 'already' || state === 'limit';
  const close = () => { setOpen(false); if (done) return; setState('idle'); };
  return <>
    <TextButton className={s.link} onClick={() => setOpen(true)}>Something wrong with this question?</TextButton>
    {open && <Sheet title="Something wrong with this question?" onClose={close} closeLabel={done ? 'Done' : 'Cancel'}>
      {done ? <p className={s.thanks} role="status">{state === 'sent' ? REPORT_SENT : state === 'limit' ? REPORT_LIMIT : REPORT_ALREADY}</p> : <>
        <p className={s.question}>{q.question}</p>
        <ChipGroup label="What’s wrong" single>
          {REPORT_CHOICES.map((c) => <Chip key={c.value} mode="radio" selected={choice === c.value} onClick={() => setChoice(c.value)}>{c.label}</Chip>)}
        </ChipGroup>
        <label className={s.label} htmlFor="report-note">A note, if you like</label>
        <textarea id="report-note" className={s.note} maxLength={NOTE_MAX} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        <p className={s.count} aria-live="polite">{note.length} of {NOTE_MAX}</p>
        {state === 'failed' && <p className={s.failed} role="alert">That didn’t send. Your words are still here. Try again.</p>}
        <Button block disabled={!choice || state === 'sending'} onClick={() => {
          if (!choice) return;
          setState('sending');
          send(space, surah, q, choice, note).then((r) => setState(r), () => setState('failed'));
        }}>{state === 'sending' ? 'Sending…' : 'Send'}</Button>
      </>}
    </Sheet>}
  </>;
}
