import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui';
import { useQuran, useQuranCircle, writeQuran, type QuranWrite } from '../../lib/quran';
import { CircleList, CircleWorkspace } from './Circle';
import { QuranPersonal } from './Personal';
import s from './Quran.module.css';

const SPACE_ACTIONS = new Set(['save_quran_profile', 'log_quran_pages', 'log_quran_hifdh', 'create_quran_circle']);

export function Quran() {
  const quran = useQuran();
  const client = useQueryClient();
  const [selected, setSelected] = useState<string>();
  const [browse, setBrowse] = useState(false);
  const circle = quran.data?.circles.find((item) => item.id === selected && item.status === 'active')
    ?? quran.data?.circles.find((item) => item.status === 'active');
  const details = useQuranCircle(circle?.id, quran.user);

  const save: QuranWrite = async (action, args) => {
    const data = await writeQuran(action, SPACE_ACTIONS.has(action) ? { ...args, p_space: quran.space } : args);
    await Promise.all([
      client.invalidateQueries({ queryKey: ['quran', quran.space, quran.user] }),
      client.invalidateQueries({ queryKey: ['quran-circle', circle?.id, quran.user] }),
    ]);
    return data;
  };
  const select = (id: string) => { setSelected(id); setBrowse(false); };
  if (quran.isError) return <p className={s.body} role="alert">Could not load your Qur’an progress.</p>;
  if (quran.isPending) return <p className={s.body} role="status">Loading Qur’an progress…</p>;
  if (!quran.data) return <p className={s.body}>Qur’an is unavailable in this Space.</p>;

  return (
    <div className={s.body}>
      <QuranPersonal progress={quran.data.progress} logs={quran.data.logs} save={save} />
      <section className={s.block}>
        <h2>Qur’an Circle</h2>
        {circle && !browse ? <>
          {details.isError && <p role="alert">Could not load this circle.</p>}
          {details.isPending && <p role="status">Loading the circle…</p>}
          {details.data && <CircleWorkspace key={circle.id} circle={circle} details={details.data} user={quran.user} save={save} />}
          <div><Button variant="secondary" onClick={() => setBrowse(true)}>Browse circles</Button></div>
        </> : <>
          <p className={s.muted}>Join when you’re ready to practise with others. Members can see your weekly page total once you join.</p>
          <CircleList circles={quran.data.circles} onSelect={select} save={save} />
        </>}
      </section>
    </div>
  );
}
