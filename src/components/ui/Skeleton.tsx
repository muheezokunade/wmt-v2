import s from './Skeleton.module.css';

/** One shimmering block in the shape of what's coming (chip colour; still under reduced motion). */
export function Skeleton({ width, height, className = '' }: { width?: number | string; height?: number | string; className?: string }) {
  return <span className={`${s.block} ${className}`} style={{ width, height }} aria-hidden="true" />;
}

/**
 * A screen's loading state in its real layout: a hero (260px) and rows of 52px. The label is for
 * screen readers only (UI audit finding 29: never show the word Loading).
 */
export function ScreenSkeleton({ label, hero = true, rows = 6 }: { label: string; hero?: boolean; rows?: number }) {
  return (
    <div aria-busy="true" role="status">
      <span className={s.srOnly}>{label}</span>
      {hero && <Skeleton className={s.hero} />}
      <div className={s.rows}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={s.row}>
            <Skeleton className={s.line} width={`${55 + ((i * 17) % 30)}%`} />
            <Skeleton className={s.dot} />
          </div>
        ))}
      </div>
    </div>
  );
}
