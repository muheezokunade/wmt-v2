/**
 * SALAH-ALERTS: what the alert looks like on a phone, for Muheez (no sign-in, nothing sent). A plain drawing of a locked phone
 * with one notification; the phone draws the real one itself. No action button: Safari ignores `actions` on web push. ?friday shows Jumu'ah. The time is written as Today writes it
 * ("12:58pm"), or on the 24-hour clock for whoever has that set. ?android draws the same alert the way an Android lock screen
 * lays it out (clock at the top left, the action as a pill), with no maker's marks.
 */
export default function SalahAlertPreview() {
  const params = new URLSearchParams(window.location.search);
  const friday = params.has('friday');
  if (params.has('android')) return <AndroidLock friday={friday} />;
  return (
    <div style={{ minHeight: '100vh', background: '#20242c', color: '#fff', fontFamily: 'system-ui, sans-serif', padding: '64px 12px 24px', boxSizing: 'border-box' }}>
      <p style={{ margin: 0, textAlign: 'center', fontSize: 18, opacity: 0.85 }}>{friday ? 'Friday 1 January' : 'Thursday 31 December'}</p>
      <p style={{ margin: '4px 0 40px', textAlign: 'center', fontSize: 72, fontWeight: 300, letterSpacing: -1 }}>12:58</p>
      <div role="img" aria-label="A Salah alert on a locked phone" style={{ borderRadius: 22, background: 'rgba(255,255,255,0.16)', padding: '14px 16px', backdropFilter: 'blur(8px)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, opacity: 0.85 }}>
          <img src="/icons/icon-192.png" alt="" width={20} height={20} style={{ borderRadius: 5 }} />
          <span style={{ flex: 1 }}>WMT</span>
          <span>now</span>
        </div>
        <p style={{ margin: '8px 0 2px', fontSize: 16, fontWeight: 600 }}>{friday ? 'Jumu\u2019ah or Dhuhr' : 'Dhuhr'} · 12:58pm</p>
        <p style={{ margin: 0, fontSize: 15, opacity: 0.9 }}>It’s time to pray. Tick it when you’ve prayed.</p>
        {/* No button here: Safari shows no notification actions on web push (Reviewer 20:20); Settings and Today turn them off. */}
      </div>
    </div>
  );
}

/** SALAH-ALERTS: the same alert as an Android lock screen lays it out. A drawing only; the phone draws the real one. */
function AndroidLock({ friday }: { friday: boolean }) {
  return (
    <div style={{ minHeight: '100vh', background: '#1b1f26', color: '#fff', fontFamily: 'system-ui, sans-serif', padding: '56px 16px 24px', boxSizing: 'border-box' }}>
      <p style={{ margin: 0, fontSize: 96, fontWeight: 300, lineHeight: 0.95, letterSpacing: -2 }}>12<br />58</p>
      <p style={{ margin: '12px 0 40px', fontSize: 16, opacity: 0.85 }}>{friday ? 'Fri, 1 Jan' : 'Thu, 31 Dec'}</p>
      <div role="img" aria-label="A Salah alert on a locked Android phone" style={{ borderRadius: 24, background: 'rgba(255,255,255,0.12)', padding: '14px 16px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, opacity: 0.8 }}>
          <img src="/icons/icon-192.png" alt="" width={18} height={18} style={{ borderRadius: 9 }} />
          <span>WMT • now</span>
        </div>
        <p style={{ margin: '8px 0 2px', fontSize: 15, fontWeight: 600 }}>{friday ? 'Jumu\u2019ah or Dhuhr' : 'Dhuhr'} · 12:58pm</p>
        <p style={{ margin: 0, fontSize: 14, opacity: 0.85 }}>It’s time to pray. Tick it when you’ve prayed.</p>
        <div style={{ display: 'flex', marginTop: 12 }}>
          <span style={{ padding: '8px 14px', borderRadius: 18, background: 'rgba(255,255,255,0.14)', fontSize: 14, fontWeight: 600 }}>Turn off Salah alerts</span>
        </div>
      </div>
    </div>
  );
}
