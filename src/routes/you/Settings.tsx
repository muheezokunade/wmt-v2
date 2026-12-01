import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Chip, ChipGroup, SubHeader, Toggle } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { rememberSpace, useMySpaces } from '../../lib/spaces';
import { buildMyDataZip, profileKey, setFamilySharing, updateProfile, useProfile } from '../../lib/you';
import s from './You.module.css';

/**
 * Settings and covenant (/you/settings; 07 C18): profile, Space switcher, family sharing
 * (DEC-15), download my data, delete account. Reminders, prayer city, leaderboard opt-out and
 * the covenant come with their own tasks (D-08, G-17, G-02, D-11).
 */
export function Component() {
  const auth = useAuth();
  const space = useSpace();
  const queryClient = useQueryClient();
  const userId = auth.user?.id ?? null;
  const profile = useProfile(userId);
  const spaces = useMySpaces(userId);

  const [firstName, setFirstName] = useState('');
  const [gender, setGender] = useState<'brother' | 'sister' | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  useEffect(() => {
    if (profile.data) {
      setFirstName(profile.data.first_name ?? '');
      setGender(profile.data.gender);
    }
  }, [profile.data]);

  async function run(name: string, action: () => Promise<void>, done?: string) {
    if (!userId) return;
    setBusy(name);
    setError(null);
    setSaved(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: profileKey(userId) });
      if (done) setSaved(done);
    } catch {
      setError('Something went wrong on our side. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function download() {
    setBusy('download');
    setError(null);
    setSaved(null);
    try {
      const { blob, missing } = await buildMyDataZip((done, total) => setProgress(total ? `Adding your files: ${done} of ${total}` : null));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wmt-my-data-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setSaved(missing ? `Downloaded. ${missing} file(s) couldn't be added; try again later.` : 'Downloaded.');
    } catch {
      setError("We couldn't build your download. Check your connection and try again.");
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  const sharing = Boolean(profile.data?.family_visibility_at);

  return (
    <>
      <SubHeader title="Settings" subline="Profile, privacy and your data" backTo="/you" />
      <div className={s.body}>
        <section className={s.section} aria-labelledby="profile-h">
          <h2 id="profile-h">Profile</h2>
          <label className={s.label} htmlFor="first-name">
            First name
          </label>
          <input id="first-name" className={s.input} maxLength={40} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          <span className={s.label}>Brother or sister</span>
          <ChipGroup label="Brother or sister" single>
            <Chip mode="radio" selected={gender === 'brother'} onClick={() => setGender('brother')}>
              Brother
            </Chip>
            <Chip mode="radio" selected={gender === 'sister'} onClick={() => setGender('sister')}>
              Sister
            </Chip>
          </ChipGroup>
          <p className={s.help}>Used to pair you with a buddy of the same gender.</p>
          <div className={s.actions}>
            <Button
              disabled={busy !== null || firstName.trim().length < 1}
              onClick={() => void run('profile', () => updateProfile(userId as string, { first_name: firstName.trim(), gender }), 'Saved.')}
            >
              Save
            </Button>
          </div>
        </section>

        {(spaces.data?.length ?? 0) > 1 && (
          <section className={s.section} aria-labelledby="spaces-h">
            <h2 id="spaces-h">Your Spaces</h2>
            {spaces.data?.map((sp) => (
              <div key={sp.id} className={s.spaceRow}>
                <span>{sp.name}</span>
                {sp.id === space.id ? (
                  <span className={s.help}>Open now</span>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      rememberSpace(sp.id);
                      window.location.assign('/today');
                    }}
                  >
                    Switch
                  </Button>
                )}
              </div>
            ))}
          </section>
        )}

        <section className={s.section} aria-labelledby="privacy-h">
          <h2 id="privacy-h">Privacy</h2>
          <Toggle
            title="Family sharing"
            subline="Your Buddy Family sees your goals, daily tasks and day results."
            checked={sharing}
            disabled={busy !== null || !profile.data}
            onChange={(on) => void run('sharing', () => setFamilySharing(userId as string, on))}
          />
        </section>

        <section className={s.section} aria-labelledby="data-h">
          <h2 id="data-h">Your data</h2>
          <p className={s.help}>A zip of everything WMT keeps about you, with your voice notes and proofs.</p>
          <div className={s.actions}>
            <Button variant="secondary" disabled={busy !== null} onClick={() => void download()}>
              {busy === 'download' ? 'Preparing…' : 'Download my data'}
            </Button>
          </div>
          {progress && <p className={s.notice}>{progress}</p>}
        </section>

        <section className={s.section} aria-labelledby="account-h">
          <h2 id="account-h">Account</h2>
          <Link to="/you/delete" className={`${s.help} ${s.dangerLink}`}>
            Delete my account
          </Link>
        </section>

        {saved && (
          <p className={s.notice} role="status">
            {saved}
          </p>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </>
  );
}
