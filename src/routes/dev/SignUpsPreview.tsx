import { useState } from 'react';
import { SubHeader } from '../../components/ui';
import { SignUps } from '../admin/SignUps';
import s from '../admin/Admin.module.css';

/** /dev/admin-sign-ups (JOIN-SWITCH): the owner's switch; changes stay on this page. */
export function Component() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SubHeader title="Sign-ups" subline="WMT 2027" backTo="/you" />
      <div className={s.body}><SignUps open={open} change={async (next) => { setOpen(next); }} /></div>
    </>
  );
}
