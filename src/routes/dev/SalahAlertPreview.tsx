/**
 * SALAH-ALERTS: what the alert looks like on a phone, for Muheez (no sign-in, nothing sent). A plain drawing of a locked phone
 * with one notification; the phone draws the real one itself. ?friday shows Jumu'ah. The time is written as Today writes it
 * ("12:58pm"), or on the 24-hour clock for whoever has that set.
 */
export default function SalahAlertPreview() {
  const friday = new URLSearchParams(window.location.search).has('friday');
  return (
    <div style={{ minHeight: '100vh', background: '#20242c', color: '#fff', fontFamily: 'system-ui, sans-serif', padding: '64px 12px 24px', boxSizing: 'border-box' }}>
      <p style={{ margin: 0, textAlign: 'center', fontSize: 18, opacity: 0.85 }}>{friday ? 'Friday 1 January' : 'Thursday 31 December'}</p>
      <p style={{ margin: '4px 0 40px', textAlign: 'center', fontSize: 72, fontWeight: 300, letterSpacing: -1 }}>12:58</p>
      <div role="img" aria-label="A salah alert on a locked phone" style={{ borderRadius: 22, background: 'rgba(255,255,255,0.16)', padding: '14px 16px', backdropFilter: 'blur(8px)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, opacity: 0.85 }}>
          <img src="/icons/icon-192.png" alt="" width={20} height={20} style={{ borderRadius: 5 }} />
          <span style={{ flex: 1 }}>WMT</span>
          <span>now</span>
        </div>
        <p style={{ margin: '8px 0 2px', fontSize: 16, fontWeight: 600 }}>{friday ? 'Jumu\u2019ah or Dhuhr' : 'Dhuhr'} · 12:58pm</p>
        <p style={{ margin: 0, fontSize: 15, opacity: 0.9 }}>Tap to tick it on Today.</p>
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.18)', fontSize: 15, fontWeight: 600 }}>Turn off salah alerts</div>
      </div>
    </div>
  );
}
