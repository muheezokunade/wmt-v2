/** Shown before the app's own styles load, so it carries its own (Dawn colours). */
export function BootNotice({ title, lead, busy = false }: { title: string; lead: string; busy?: boolean }) {
  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '2rem', background: '#f7f1e8', color: '#1f2328', fontFamily: 'system-ui, -apple-system, sans-serif', textAlign: 'center' }}>
      <div style={{ maxWidth: 320 }}>
        <h1 style={{ fontSize: '1.4rem', margin: '0 0 .5rem' }}>{title}</h1>
        <p role="status" style={{ margin: '0 0 1.25rem', color: '#555b63' }}>{busy ? `${lead} Refreshing by itself…` : lead}</p>
        <button type="button" onClick={() => window.location.reload()} style={{ font: 'inherit', fontWeight: 600, padding: '.75rem 1.5rem', borderRadius: 999, border: 0, background: '#171a20', color: '#fff' }}>
          Try again now
        </button>
      </div>
    </main>
  );
}
