import { useEffect } from 'react';
import { adhkaarOpenedHere } from '../../lib/adhkaarOpen';
import { useAuth } from '../../lib/auth';
import { Adhkaar } from './Adhkaar';

export default function AdhkaarTab() {
  const user = useAuth().user?.id;
  useEffect(() => { if (user) adhkaarOpenedHere(user); }, [user]);
  return user ? <Adhkaar user={user} /> : null;
}
