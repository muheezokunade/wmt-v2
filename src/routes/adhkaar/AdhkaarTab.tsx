import { useAuth } from '../../lib/auth';
import { Adhkaar } from './Adhkaar';

export default function AdhkaarTab() {
  const user = useAuth().user?.id;
  return user ? <Adhkaar user={user} /> : null;
}
